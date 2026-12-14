#!/usr/bin/env node
// F16.24 (js/163, sql/323): editor dei modelli di preventivo. Chrome
// headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA con 316-322 e
// 323: SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>) e
// il sito di prima in EDITOR_SITO_PRIMA (git archive HEAD).
//  1. Ingegnere: modello porte REI nuovo; campo della lavorazione toccato =
//     scritto nella formula; ⧉ duplica la riga; 🌳 albero (sottocomponente
//     sotto il componente); chiudere con modifiche non salvate = domanda;
//     salvata la versione 1 in bozza.
//  2. Titolare (REST) attiva la versione 1; un preventivo «fatto con la v1»
//     (modello_versione e una voce del modello).
//  3. Ingegnere: 📄 Nuova versione (copia) = v2 in bozza; formula cambiata e
//     riga nuova; 🔍 Differenze con la v1 attiva (1 nuova, 1 cambiata);
//     📂 Anteprima su un progetto (quantità v2 e v1, differenze in giallo);
//     salvata come BOZZA; nessun «✅ Attiva».
//  4. Acquisti (sql/323): bottone nel Catalogo; nessun «✅ Attiva»; non
//     cancella la bozza dell'ingegnere; modello nuovo estintori scritto da
//     lui (campo toccato, 📋 copia righe da un altro modello con gli errori
//     segnalati, righe tolte), salvato in bozza; il modello attivo: nota e
//     salva bloccati; da console attivare 42501.
//  5. Titolare: attiva la v2 dall'elenco: v1 ritirata; il preventivo resta
//     sulla v1 (modello_versione e voci identici).
// Con EDITOR_SENZA_SQL=1 (dopo il ROLLBACK di sql/323): pagina Catalogo di
// Acquisti identica al sito di prima, nessun bottone (solo il 404 di
// modelli_preventivo_acquisti_attiva); l'editor dell'ingegnere ha l'albero.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... EDITOR_SITO_PRIMA=... node editor-modelli.spec.js
'use strict';


const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const puppeteer = require('puppeteer-core');

const TEST = __dirname;
const REPO = path.resolve(TEST, '..');
const SITO = path.resolve(process.env.SMOKE_SITO_DIR || REPO);

function leggiEnv(file) {
  const p = path.isAbsolute(file) ? file : path.join(TEST, file);
  if (!fs.existsSync(p)) return {};
  const out = {};
  fs.readFileSync(p, 'utf8').split(/\r?\n/).forEach(r => {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(r);
    if (m && !r.trim().startsWith('#')) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
  return out;
}
const CONF = Object.assign({}, leggiEnv(process.env.SMOKE_ENV_FILE || '.smoke-locale.env'), process.env);
const CHROME = CONF.SMOKE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CARTELLA_OUT = CONF.EDITOR_RISULTATI || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-editor-modelli');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/323';
const SK_PROD = null;
const BACK = { rest: CONF.SMOKE_REST_URL.replace(/\/$/, ''), segreto: CONF.SMOKE_JWT_SECRET };
// ── Token di prova (solo locale) ───────────────────────────────────────
const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
function firma(payload) {
  const testa = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const corpo = b64u(JSON.stringify(payload));
  const f = crypto.createHmac('sha256', BACK.segreto).update(testa + '.' + corpo).digest();
  return testa + '.' + corpo + '.' + b64u(f);
}
function verifica(token) {
  const p = String(token || '').split('.');
  if (p.length !== 3) return null;
  const f = b64u(crypto.createHmac('sha256', BACK.segreto).update(p[0] + '.' + p[1]).digest());
  if (f !== p[2]) return null;
  try { return JSON.parse(Buffer.from(p[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString()); } catch (e) { return null; }
}
const ora = () => Math.floor(Date.now() / 1000);
const tokenAnon = () => firma({ role: 'anon', iss: 'smoke', iat: ora(), exp: ora() + 7200 });
const tokenServizio = () => firma({ role: 'service_role', iss: 'smoke', iat: ora(), exp: ora() + 7200 });
const utenteAuth = u => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date().toISOString() });
function sessione(u) {
  const access = firma({ sub: u.id, role: 'authenticated', aud: 'authenticated', email: u.email, iss: 'smoke', iat: ora(), exp: ora() + 3600 });
  return { access_token: access, token_type: 'bearer', expires_in: 3600, expires_at: ora() + 3600, refresh_token: 'smoke-' + u.id, user: utenteAuth(u) };
}

// ── Sito servito in locale (cartella del repository, solo lettura) ─────
const TIPI = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
function avviaSito(cartella) {
  const SITO_DIR = cartella || SITO;
  return new Promise(ok => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/') p = '/index.html';
      const file = path.normalize(path.join(SITO_DIR, p));
      // Niente fuori dal sito e niente cartelle private (sql/, test/, .git)
      if (!file.startsWith(SITO_DIR + path.sep) || /^\/(sql|test|\.git|gestione-task|supabase)(\/|$)/.test(p) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); return res.end();
      }
      res.writeHead(200, { 'content-type': TIPI[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => ok(srv));
  });
}

async function rest(percorso, token, opzioni) {
  opzioni = opzioni || {};
  const r = await fetch(BACK.rest + percorso, { method: opzioni.metodo || 'GET', headers: Object.assign({ Authorization: 'Bearer ' + token, Accept: 'application/json', 'Content-Type': 'application/json' }, opzioni.headers || {}), body: opzioni.corpo ? JSON.stringify(opzioni.corpo) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error('database locale: ' + r.status + ' ' + t.slice(0, 200));
  return t ? JSON.parse(t) : null;
}
const tokenDi = u => sessione(u).access_token;

// ── Instradamento delle richieste del sito (come smoke.spec.js) ────────
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-range, content-profile, preference-applied' };
// Firme in blocco (createSignedUrls, 11/11): un link per percorso
function firmeInBloccoProva(bucket, corpo) {
  let paths = [];
  try { paths = JSON.parse(corpo || '{}').paths || []; } catch (e) { paths = []; }
  return paths.map(p => ({ path: p, signedURL: '/object/sign/' + bucket + '/' + p + '?token=smoke', error: null }));
}

function json(status, corpo) { return { status, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: corpo === undefined ? '' : JSON.stringify(corpo) }; }

async function rispostaLocale(req, url, stato) {
  const metodo = req.method();
  const p = url.pathname;
  const h = req.headers();
  if (metodo === 'OPTIONS') return { status: 204, headers: CORS, body: '' };
  if (p.startsWith('/rest/v1')) {
    const auth = (h.authorization || '').replace(/^Bearer\s+/i, '');
    const intest = {};
    // F14.18: anche x-agito-come (fetch personalizzato di js/01)
    ['accept', 'content-type', 'prefer', 'range', 'range-unit', 'accept-profile', 'content-profile', 'x-agito-come'].forEach(k => { if (h[k]) intest[k] = h[k]; });
    if (h['x-agito-come']) { stato.agitoCome++; stato.agitoComeValori.add(h['x-agito-come']); }
    intest.authorization = 'Bearer ' + (verifica(auth) ? auth : tokenAnon());
    const corpo = ['GET', 'HEAD'].includes(metodo) ? undefined : req.postData();
    const r = await fetch(BACK.rest + p.slice('/rest/v1'.length) + url.search, { method: metodo, headers: intest, body: corpo });
    const testo = metodo === 'HEAD' ? '' : await r.text();
    const out = Object.assign({}, CORS);
    ['content-type', 'content-range', 'preference-applied'].forEach(k => { const x = r.headers.get(k); if (x) out[k] = x; });
    return { status: r.status, headers: out, body: testo };
  }
  if (p.startsWith('/auth/v1')) {
    if (p === '/auth/v1/token') {
      const tipo = url.searchParams.get('grant_type');
      const dati = JSON.parse(req.postData() || '{}');
      let u = null;
      if (tipo === 'password') u = BACK.perEmail[String(dati.email || '').toLowerCase()];
      if (tipo === 'refresh_token') u = BACK.perId[String(dati.refresh_token || '').replace(/^smoke-/, '')];
      if (!u || (tipo === 'password' && !dati.password)) return json(400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
      return json(200, sessione(u));
    }
    if (p === '/auth/v1/user') {
      const c = verifica((h.authorization || '').replace(/^Bearer\s+/i, ''));
      const u = c && BACK.perId[c.sub];
      return u ? json(200, utenteAuth(u)) : json(401, { msg: 'JWT non valido' });
    }
    if (p === '/auth/v1/logout') return { status: 204, headers: CORS, body: '' };
    return json(200, {});
  }
  if (p.startsWith('/storage/v1')) {
    // Locale: nessun file vero. I caricamenti riescono e si contano.
    const m = /^\/storage\/v1\/object\/(list|sign|public|authenticated|info)?\/?(.*)$/.exec(p);
    if (metodo === 'POST' && m && m[1] === 'list') return json(200, []);
    if (metodo === 'POST' && m && m[1] === 'sign') return json(200, m[2].includes('/') ? { signedURL: '/object/sign/' + m[2] + '?token=smoke' } : firmeInBloccoProva(m[2], req.postData()));
    if ((metodo === 'POST' || metodo === 'PUT') && m && !m[1]) { stato.caricamenti.push(m[2]); return json(200, { Key: m[2], Id: crypto.randomUUID() }); }
    if (metodo === 'DELETE') return json(200, []);
    return json(400, { statusCode: '404', error: 'not_found', message: 'Object not found (smoke test locale)' });
  }
  // Edge Function: nessuna serve a questa prova (404)
  if (p.startsWith('/functions/v1')) {
    stato.funzioni.push(p);
    if (p === '/functions/v1/percorso' && stato.percorso) return json(200, stato.percorso);
    return json(404, { message: 'Function not found (smoke test locale)' });
  }
  return json(404, { message: 'smoke test: percorso non gestito ' + p });
}

async function preparaPagina(contesto, stato) {
  const page = await contesto.newPage();
  await page.setViewport({ width: LARGHEZZA, height: 900 });
  const cdp = await page.target().createCDPSession();
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: path.join(CARTELLA_OUT, 'download') });
  await page.setRequestInterception(true);
  page.on('request', async req => {
    let url;
    try { url = new URL(req.url()); } catch (e) { return req.continue(); }
    const supabase = /(^|\.)supabase\.(co|in)$/.test(url.hostname);
    if (!supabase) return req.continue();
    // Ogni richiesta verso Supabase: deviata al database di prova o bloccata.
    if (url.host !== HOST_PROD) { stato.bloccate.push(url.host); return req.abort(); }
    if (false) {
      const h = Object.assign({}, req.headers());
      h.apikey = BACK.chiave;
      if (!h.authorization || h.authorization === 'Bearer ' + SK_PROD) h.authorization = 'Bearer ' + BACK.chiave;
      const nuovo = BACK.url + url.pathname + url.search;
      stato.deviate.add(req);
      return req.continue({ url: nuovo, headers: h });
    }
    stato.inCorso++;
    try {
      const x = await rispostaLocale(req, url, stato);
      if (x.status >= 400 && req.method() !== 'OPTIONS') registraErroreRete(stato, req.method(), url, x.status, x.body);
      await req.respond({ status: x.status, headers: x.headers, body: x.body });
    } catch (e) {
      registraErroreRete(stato, req.method(), url, 599, String(e.message));
      try { await req.respond(json(502, { message: 'smoke test: ' + e.message })); } catch (e2) { /* già chiusa */ }
    } finally { stato.inCorso--; stato.ultima = Date.now(); }
  });
  if (false) {
    const fine = r => { if (stato.deviate.delete(r)) stato.ultima = Date.now(); };
    page.on('requestfinished', r => { if (!stato.deviate.has(r)) return; fine(r); const s = r.response() && r.response().status(); if (s >= 400 && r.method() !== 'OPTIONS') registraErroreRete(stato, r.method(), new URL(r.url()), s, ''); });
    page.on('requestfailed', fine);
  }
  page.on('pageerror', e => stato.erroriJs.push(String(e.message).split('\n')[0].slice(0, 220)));
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/Failed to load resource/.test(t)) return;
    stato.console.push(t.slice(0, 220));
  });
  page.on('dialog', d => {
    stato.dialoghi.push(d.message());
    if (d.type() === 'confirm' && stato.rifiutaConfirm) return d.dismiss();
    if (d.type() === 'prompt' && stato.rispostaPrompt !== undefined) { const x = stato.rispostaPrompt; stato.rispostaPrompt = undefined; return d.accept(String(x)); }
    return d.accept(d.type() === 'prompt' ? (d.defaultValue() || ETICHETTA) : undefined);
  });
  return page;
}

function registraErroreRete(stato, metodo, url, status, corpo) {
  let msg = '';
  try { const j = JSON.parse(corpo || '{}'); msg = j.message || j.msg || j.error_description || j.error || ''; } catch (e) { msg = String(corpo || '').slice(0, 120); }
  const dove = url.pathname.replace(/^\/(rest|auth|storage)\/v1/, '') + (url.pathname.includes('/rest/') ? '' : '');
  stato.rete.push({ metodo, dove, status, msg: String(msg).slice(0, 200) });
}

async function attendiQuiete(stato, minimo = 350, massimo = 15000) {
  const t0 = Date.now();
  await new Promise(r => setTimeout(r, minimo));
  while (Date.now() - t0 < massimo) {
    if (stato.inCorso <= 0 && stato.deviate.size === 0 && Date.now() - (stato.ultima || 0) > 400) return true;
    await new Promise(r => setTimeout(r, 100));
  }
  return false;
}

// ── Prova ──────────────────────────────────────────────────────────────
const SOLO = (CONF.SMOKE_SOLO_RUOLI || 'titolare').split(',').map(x => x.trim()).filter(Boolean);
const diProva = u => /(^|[^a-z])(prova|test|smoke)/i.test([u.nome, u.cognome, u.email].join(' '));

async function apriSito(browser, url) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], funzioni: [], percorso: null, agitoCome: 0, agitoComeValori: new Set() };
  const page = await preparaPagina(contesto, stato);
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => getComputedStyle(document.getElementById('lp')).display !== 'none', { timeout: 20000 });
  return { contesto, stato, page };
}
async function login(s, utente) {
  await s.page.type('#lem', utente.email);
  await s.page.type('#lpw', 'prova-locale');
  await s.page.click('#lbtn');
  await s.page.waitForFunction(() => typeof ROLE !== 'undefined' && ROLE && ME && document.querySelector('.page.on'), { timeout: 25000 });
  await attendiQuiete(s.stato, 1200);
}
// ── psql sul container locale (solo per preparare e controllare) ───────
const { spawnSync } = require('child_process');
const CONTAINER = CONF.SMOKE_DB_CONTAINER || 'toli-smoke-db';
function psql(sql) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', 'postgres', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}
const attendi = ms => new Promise(r => setTimeout(r, ms));


async function chiudi(s) { if (s.chiuso) return; s.chiuso = true; try { await s.contesto.close(); } catch (e) { /* già chiuso */ } }

// psql come supabase_admin solo per i dati di prova (inserimenti senza
// trigger: preventivi già accettati, come dall'editor SQL)
function psqlAdmin(sql) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}




// ── Prova F16.24 (sql/323) ──────────────────────────────────────────
const SENZA_SQL = CONF.EDITOR_SENZA_SQL === '1';
const NOTA = 'PROVA sql/323';
const SITO_PRIMA = CONF.EDITOR_SITO_PRIMA ? path.resolve(CONF.EDITOR_SITO_PRIMA) : null;
const testo = (s, sel) => s.page.evaluate(q => { const b = document.querySelector(q); return b ? b.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
const toastTesto = s => s.page.evaluate(() => (ge('toast') || {}).textContent || '');
const visibile = (s, id) => s.page.evaluate(x => { const b = ge(x); return !!b && b.style.display !== 'none' && b.offsetParent !== null; }, id);
async function vaiA(s, pagina) {
  await s.page.evaluate(p => gotoPage(p), pagina);
  await attendiQuiete(s.stato, 1500);
}
// scrive in un campo di una riga come la tastiera (evento input del sito)
async function scriviRiga(s, i, k, valore) {
  const sel = `#mmp1-riga-${i} [data-k="${k}"]`;
  await s.page.$eval(sel, el => { el.value = ''; });
  await s.page.type(sel, valore);
  await s.page.$eval(sel, el => el.dispatchEvent(new Event('change')));
}
// F16.21 (sql/320): le bozze di partenza restano; versioni contate da BASE
// F16.25: anche la bozza di partenza di sql/324 (porte, portoni e serrande) non è del test
const DI_PROVA = "coalesce(nota, '') not like 'Modello di partenza (sql/320)%' and coalesce(nota, '') not like 'Modello di partenza (sql/324)%'";
let BASE = 0;
const righeDb = lav => psql(`select coalesce(string_agg((versione - ${BASE}) || ':' || stato || ':' || jsonb_array_length(righe), ',' order by versione), '') from public.modelli_preventivo where lavorazione_id = ${lav} and ${DI_PROVA}`);
const aperta = (s, id) => s.page.evaluate(x => ge(x).classList.contains('on'), id);
async function tocca(s, sel) { await s.page.$eval(sel, el => el.scrollIntoView({ block: 'center' })); await s.page.click(sel); }
async function toccaCampo(s, i, k, codice) {
  await s.page.focus(`#mmp1-riga-${i} [data-k="${k}"]`);
  await s.page.$eval(`#mmp1-riga-${i} [data-k="${k}"]`, el => { el.setSelectionRange(el.value.length, el.value.length); });
  await tocca(s, `#mmp1-campi div[data-codice="${codice}"]`);
}

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  if (!SITO_PRIMA || !fs.existsSync(path.join(SITO_PRIMA, 'index.html'))) fermati('serve EDITOR_SITO_PRIMA=<cartella col sito di prima (git archive HEAD)>');
  const con319 = psql("select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'modelli_preventivo'") === '1';
  const con316 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'preventivi' and column_name = 'modello_versione'") === '1';
  const con323 = psql("select count(*) from pg_proc where proname = 'modelli_preventivo_acquisti_attiva'") === '1';
  if (!con319) fermati('serve sql/319 nella copia');
  if (SENZA_SQL && con323) fermati('EDITOR_SENZA_SQL=1 ma sql/323 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && (!con323 || !con316)) fermati('sql/323 (e 316) non eseguiti nel database di prova (o EDITOR_SENZA_SQL=1)');
  const lav = psql("select id from public.lavorazioni where codice = 'porte_rei'");
  const lavEst = psql("select id from public.lavorazioni where codice = 'estintori'");

  const srv = await avviaSito();
  const srvPrima = await avviaSito(SITO_PRIMA);
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const urlPrima = 'http://127.0.0.1:' + srvPrima.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante'), ing = primo('ingegnere');

  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    ${con316 ? `delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi where note = '${NOTA}';` : ''}
    delete from public.progetti_tecnici_posizioni where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo = '${NOTA}');
    delete from public.progetti_tecnici_schede where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo = '${NOTA}');
    delete from public.progetti_tecnici where titolo = '${NOTA}';
    delete from public.clienti where ragione_sociale like '${NOTA}%';
    delete from public.modelli_preventivo where (lavorazione_id = ${lav} and ${DI_PROVA}) or nota = '${NOTA}';`);
  pulisci();
  BASE = Number(psql(`select coalesce(max(versione), 0) from public.modelli_preventivo where lavorazione_id = ${lav}`));

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) &&
      !(x.dove === '/preventivi_condizioni_diverse' && /relationship/.test(x.msg)) && !(ammessi && ammessi(x)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  try {
    if (SENZA_SQL) {
      // ── Senza sql/323: Acquisti identico al sito di prima ────────────
      const p0 = await apriSito(browser, urlPrima); sessioni.push(p0);
      await login(p0, com); await vaiA(p0, 'catalogo');
      const prima = await testo(p0, '#pg-catalogo .sh');
      await chiudi(p0);
      const a = await apriSito(browser, url); sessioni.push(a);
      await login(a, com); await vaiA(a, 'catalogo');
      const ora_ = await testo(a, '#pg-catalogo .sh');
      const bottone = await visibile(a, 'btn-modelli-prev-catalogo');
      const rpc = a.stato.rete.filter(x => /modelli_preventivo/.test(x.dove)).map(x => x.status + ' ' + x.dove);
      const tutte = a.stato.rete.map(x => x.status + ' ' + x.dove);
      if (prima !== ora_ || bottone || rpc.some(x => !/^404 \/rpc\/modelli_preventivo_acquisti_attiva$/.test(x))) KO('senza sql/323 (Acquisti, Catalogo): ' + JSON.stringify({ uguale: prima === ora_, bottone, rpc, prima, ora: ora_ }));
      else righe.push('senza sql/323: Acquisti nel Catalogo identico al sito di prima, nessun bottone (richieste: ' + (rpc.join(', ') || 'nessuna') + ')');
      erroriJs(a, 'commerciale'); erroriRete(a, 'commerciale', x => x.status === 404 && x.dove === '/rpc/modelli_preventivo_acquisti_attiva');
      if (tutte.length !== rpc.length) KO('senza sql/323: altre richieste fallite ' + JSON.stringify(tutte));
      await chiudi(a);
      // l'ingegnere ha l'editor (serve solo sql/319)
      const g = await apriSito(browser, url); sessioni.push(g);
      await login(g, ing); await vaiA(g, 'verifiche-tecniche');
      await g.page.evaluate(async () => { await apriModelliPreventivo(); });
      await attendiQuiete(g.stato, 800);
      await g.page.select('#mmp-lavorazione', lav);
      await g.page.evaluate(async () => { await nuovoModelloPreventivo(); });
      await attendiQuiete(g.stato, 800);
      await g.page.click('#mmp1-aggiungi');
      await scriviRiga(g, 0, 'componente', 'Porta REI');
      await toccaCampo(g, 0, 'formula', 'quantita');
      const f = await g.page.$eval('#mmp1-riga-0 [data-k="formula"]', el => el.value);
      const albero = await g.page.$$eval('#mmp1-albero .mmp1-albero-riga', x => x.length);
      if (f !== 'quantita' || albero !== 1) KO('senza sql/323, ingegnere: ' + JSON.stringify({ f, albero }));
      else righe.push('senza sql/323: l\'ingegnere ha l\'editor (campo toccato → «quantita», albero)');
      g.stato.rifiutaConfirm = false;
      erroriJs(g, 'ingegnere'); erroriRete(g, 'ingegnere');
      await chiudi(g);
    } else {
      // ── Dati: progetto porte REI con 2 posizioni ─────────────────────
      const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
      const cli = uuid(psqlAdmin(`insert into public.clienti (ragione_sociale, citta, stato, rappresentante_id) values ('${NOTA} Cliente', 'Milano', 'attivo', '${rap.id}') returning id`));
      const prog = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato)
        values ('${cli}', '${rap.id}', '${NOTA}', 'porte_rei', 'Prova editor dei modelli', 'in_preventivazione') returning id`));
      const scheda = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati)
        values ('${prog}', 'porte_rei', 1, '{"tipo_intervento": "fornitura_e_posa", "tipologia": "battente_singolo", "maniglione": "si"}') returning id`));
      psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values
        ('${prog}', '${scheda}', 1, 'Ufficio', 1, '{"larghezza": 90}'), ('${prog}', '${scheda}', 2, 'Magazzino', 2, '{"larghezza": 160}')`);

      // ── 1. Ingegnere: modello nuovo ──────────────────────────────────
      const g = await apriSito(browser, url); sessioni.push(g);
      await login(g, ing);
      await vaiA(g, 'verifiche-tecniche');
      await g.page.click('#vt-modelli-prev-btn');
      await attendiQuiete(g.stato, 800);
      await g.page.select('#mmp-lavorazione', lav);
      await g.page.evaluate(async () => { await nuovoModelloPreventivo(); });
      await attendiQuiete(g.stato, 800);
      await g.page.evaluate(n => { ge('mmp1-nome').value = 'Porte REI ' + n; }, NOTA);
      await g.page.click('#mmp1-aggiungi');
      await scriviRiga(g, 0, 'impianto', 'Porte');
      await scriviRiga(g, 0, 'componente', 'Porta REI');
      await toccaCampo(g, 0, 'formula', 'quantita');
      const formula0 = await g.page.$eval('#mmp1-riga-0 [data-k="formula"]', el => el.value);
      await tocca(g, '#mmp1-riga-0 button[onclick^="duplicaRigaModelloPrev"]');
      await scriviRiga(g, 1, 'sottocomponente', 'Maniglione antipanico');
      await toccaCampo(g, 1, 'condizione', 'maniglione');
      await g.page.type('#mmp1-riga-1 [data-k="condizione"]', ' = "si"');
      const cond1 = await g.page.$eval('#mmp1-riga-1 [data-k="condizione"]', el => el.value);
      const albero = await g.page.evaluate(() => [...document.querySelectorAll('#mmp1-albero .mmp1-albero-riga')].map(d => d.style.paddingLeft + '|' + d.innerText.replace(/\s+/g, ' ').trim()));
      if (formula0 !== 'quantita' || cond1 !== 'maniglione = "si"' || albero.length !== 2 || !/^18px\|└ 1\. Porta REI/.test(albero[0]) || !/^36px\|└ 2\. Maniglione antipanico.*solo se maniglione = "si"/.test(albero[1]))
        KO('1. campi toccati, duplica, albero: ' + JSON.stringify({ formula0, cond1, albero }));
      else righe.push('1. ingegnere: campo toccato → formula «quantita», ⧉ duplica, condizione «maniglione = "si"»; albero: Porta REI e sotto Maniglione antipanico');
      // chiudere con modifiche non salvate: domanda (Annulla = resta aperta)
      g.stato.rifiutaConfirm = true;
      const nd = g.stato.dialoghi.length;
      await g.page.evaluate(() => chiudiModelloPreventivo());
      const resta = await aperta(g, 'm-modello-preventivo');
      g.stato.rifiutaConfirm = false;
      await g.page.click('#mmp1-salva');
      await attendiQuiete(g.stato, 1000);
      const nd2 = g.stato.dialoghi.length;
      await g.page.evaluate(() => chiudiModelloPreventivo());
      const chiusa = !(await aperta(g, 'm-modello-preventivo'));
      const v1 = righeDb(lav);
      if (!resta || g.stato.dialoghi.length !== nd2 || nd2 !== nd + 1 || !/non salvate/.test(g.stato.dialoghi[nd] || '') || !chiusa || v1 !== '1:bozza:2')
        KO('1. non salvate e salvataggio: ' + JSON.stringify({ resta, chiusa, v1, dialoghi: g.stato.dialoghi.slice(nd) }));
      else righe.push('1. chiudere con modifiche non salvate: domanda, Annulla = resta aperta; salvata la versione 1 in bozza (2 righe), poi si chiude senza domande');
      await chiudi(g);

      // ── 2. Titolare (REST) attiva la v1; preventivo fatto con la v1 ──
      const id1 = psql(`select id from public.modelli_preventivo where lavorazione_id = ${lav} and versione = ${BASE + 1}`);
      await rest('/modelli_preventivo?id=eq.' + id1, tokenDi(tit), { metodo: 'PATCH', corpo: { stato: 'attivo' }, headers: { Prefer: 'return=minimal' } });
      const versioneV1 = 'porte_rei v' + (BASE + 1);
      const prev = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.preventivi (cliente_id, commerciale_id, rappresentante_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note, data_emissione, modello_versione)
        values ('${cli}', '${com.id}', '${rap.id}', '${prog}', 'bozza', 300, 22, '${NOTA}', current_date, '${versioneV1}') returning id`));
      psqlAdmin(`set session_replication_role = replica; insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento, origine, quantita_calcolata)
        values ('${prev}', 'materiale', 'Maniglione antipanico', 'pz', 2, 50, 90, 0, 'modello', 2)`);
      const fotoPrev = () => psql(`select p.modello_versione || '|' || string_agg(v.descrizione || ':' || v.quantita || ':' || coalesce(v.quantita_calcolata::text, '-') || ':' || v.origine, ',') from public.preventivi p join public.preventivi_voci v on v.preventivo_id = p.id where p.id = '${prev}' group by p.modello_versione`);
      const prevPrima = fotoPrev();
      righe.push('2. titolare attiva la versione 1; preventivo fatto con la v1: ' + prevPrima);

      // ── 3. Ingegnere: nuova versione, differenze, anteprima ─────────
      const g2 = await apriSito(browser, url); sessioni.push(g2);
      await login(g2, ing);
      await vaiA(g2, 'verifiche-tecniche');
      await g2.page.click('#vt-modelli-prev-btn');
      await attendiQuiete(g2.stato, 800);
      await g2.page.evaluate(async id => { await nuovaVersioneModelloPreventivo(id); }, id1);
      await attendiQuiete(g2.stato, 1000);
      await scriviRiga(g2, 1, 'formula', 'se(larghezza > 120, quantita * 2, quantita)');
      await g2.page.click('#mmp1-aggiungi');
      await scriviRiga(g2, 2, 'componente', 'Posa in opera');
      await toccaCampo(g2, 2, 'formula', 'quantita');
      await g2.page.evaluate(() => { ge('mmp1-confronto-box').open = true; confrontaModelloPrev(); });
      const diff = await testo(g2, '#mmp1-differenze');
      if (!/versione 1 \(✅ Attivo\)/.test(diff.replace(/versione \d+/, m => 'versione ' + (Number(m.split(' ')[1]) - BASE))) || !/1 riga nuova, 0 tolte, 1 cambiata, 1 uguale/.test(diff) || !/Posa in opera/.test(diff) || !/formula: quantita → se\(larghezza > 120, quantita \* 2, quantita\)/.test(diff) || !/non ancora salvate/.test(diff))
        KO('3. differenze: ' + diff);
      else righe.push('3. ingegnere, versione 2 (copia): 🔍 differenze con la v1 attiva prima di salvare: ' + diff.slice(0, 160));
      await tocca(g2, '#mmp1-anteprima-box > summary');
      await attendiQuiete(g2.stato, 800);
      await g2.page.select('#mmp1-progetto', prog);
      await g2.page.evaluate(async () => { await anteprimaProgettoModelloPrev(); });
      await attendiQuiete(g2.stato, 500);
      const ant = await testo(g2, '#mmp1-anteprima');
      const gialle = await g2.page.$$eval('#mmp1-anteprima tr[style*="background"]', x => x.length);
      await g2.page.evaluate(() => ge('mmp1-anteprima').scrollIntoView({ block: 'center' }));
      await g2.page.screenshot({ path: path.join(CARTELLA_OUT, 'anteprima-ingegnere.png') });
      // P-01 Ufficio (1, larghezza 90): porta 1, maniglione 1 (uguale), posa 1 (nuova: — nella v1)
      // P-02 Magazzino (2, larghezza 160): porta 2, maniglione 4 (v1: 2), posa 2 (nuova)
      if (!/2 posizioni/.test(ant) || !/P-01 Ufficio/.test(ant) || !/P-02 Magazzino/.test(ant) || !/Porte → Porta REI → Maniglione antipanico 4 2/.test(ant) || !/Posa in opera 2 —/.test(ant) || gialle !== 3 || !/\(in giallo\): 3/.test(ant))
        KO('3. anteprima su un progetto: ' + JSON.stringify({ gialle, ant: ant.slice(0, 700) }));
      else righe.push('3. 📂 anteprima sul progetto (P-01 Ufficio, P-02 Magazzino): maniglione v2 4 contro v1 2, posa nuova; 3 quantità diverse in giallo');
      await g2.page.click('#mmp1-salva');
      await attendiQuiete(g2.stato, 1000);
      const dopo3 = righeDb(lav);
      const attivaIng = await g2.page.evaluate(() => /✅ Attiva/.test(ge('mmp-elenco').innerText));
      if (dopo3 !== '1:attivo:2,2:bozza:3' || attivaIng) KO('3. versione 2 salvata in bozza: ' + JSON.stringify({ dopo3, attivaIng }));
      else righe.push('3. versione 2 salvata come bozza dall\'ingegnere (3 righe), nessun «✅ Attiva» (' + dopo3 + ')');
      erroriJs(g2, 'ingegnere'); erroriRete(g2, 'ingegnere');
      await chiudi(g2);
      const id2 = psql(`select id from public.modelli_preventivo where lavorazione_id = ${lav} and versione = ${BASE + 2}`);

      // ── 4. Acquisti scrive un modello nuovo ─────────────────────────
      const a = await apriSito(browser, url); sessioni.push(a);
      await login(a, com);
      await vaiA(a, 'catalogo');
      const bottone = await visibile(a, 'btn-modelli-prev-catalogo');
      await a.page.click('#btn-modelli-prev-catalogo');
      await attendiQuiete(a.stato, 1000);
      const elenco = await a.page.evaluate(id2 => ({
        attiva: [...document.querySelectorAll('#mmp-elenco button')].some(b => /✅ Attiva|⏹ Ritira/.test(b.innerText) && b.offsetParent !== null),
        eliminaIng: [...document.querySelectorAll('#mmp-elenco button')].some(b => /Elimina la bozza/.test(b.innerText) && b.dataset.id === id2 && b.offsetParent !== null),
        v2: [...document.querySelectorAll('#mmp-elenco button')].some(b => b.dataset.id === id2)
      }), id2);
      await a.page.select('#mmp-lavorazione', lavEst);
      await a.page.evaluate(async () => { await nuovoModelloPreventivo(); });
      await attendiQuiete(a.stato, 1000);
      await a.page.evaluate(n => { ge('mmp1-nome').value = 'Estintori di Acquisti'; ge('mmp1-nota').value = n; }, NOTA);
      await a.page.click('#mmp1-aggiungi');
      await scriviRiga(a, 0, 'impianto', 'Estintori');
      await scriviRiga(a, 0, 'componente', 'Estintore portatile');
      await toccaCampo(a, 0, 'formula', 'numero_installare');
      // 📋 copia le righe del modello porte (v2): i campi delle porte non ci sono → errori, poi tolte
      await a.page.select('#mmp1-copia-da', id2);
      await a.page.evaluate(() => copiaRigheModelloPrev());
      const toastCopia = await toastTesto(a);
      const erroriCopia = await a.page.$$eval('[id^="mmp1-err-"]', x => x.filter(e => e.style.display !== 'none').map(e => e.textContent));
      await a.page.evaluate(() => { for (let i = MODELLI_PREV.aperto.righe.length - 1; i >= 1; i--) togliRigaModelloPrev(i); });
      await a.page.click('#mmp1-salva');
      await attendiQuiete(a.stato, 1000);
      const est = psql(`select stato || ':' || versione || ':' || jsonb_array_length(righe) || ':' || (creato_da = '${com.id}') || ':' || (righe -> 0 ->> 'formula') from public.modelli_preventivo where lavorazione_id = ${lavEst} and nota = '${NOTA}'`);
      const idEst = psql(`select id from public.modelli_preventivo where lavorazione_id = ${lavEst} and nota = '${NOTA}'`);
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, 'modello-acquisti.png') });
      await a.page.evaluate(() => closeM('m-modello-preventivo'));
      const eliminaSua = await a.page.evaluate(id => [...document.querySelectorAll('#mmp-elenco button')].some(b => /Elimina la bozza/.test(b.innerText) && b.dataset.id === id && b.offsetParent !== null), idEst);
      if (!bottone || elenco.attiva || elenco.eliminaIng || !elenco.v2 || !/3 righe copiate in fondo: \d+ da correggere/.test(toastCopia) || !erroriCopia.some(e => /larghezza|maniglione|quantita/.test(e)) ||
          !new RegExp('^bozza:\\d+:1:true:numero_installare$').test(est) || !eliminaSua)
        KO('4. Acquisti: ' + JSON.stringify({ bottone, elenco, toastCopia, erroriCopia, est, eliminaSua }));
      else righe.push('4. Acquisti: «🧮 Modelli di preventivo» nel Catalogo, nessun ✅ Attiva/⏹ Ritira, non cancella la bozza dell\'ingegnere; modello estintori nuovo (campo toccato «numero_installare»; 📋 copia dalle porte: «' + toastCopia + '», righe tolte) salvato in bozza da lui (' + est + '), «🗑️ Elimina la bozza» solo sulla sua');
      // il modello attivo: nota e salva bloccati
      await a.page.evaluate(async id => { await apriModelloPreventivo(id); }, id1);
      const attivoAcq = await a.page.evaluate(() => ({ nota: ge('mmp1-nota').disabled, salva: ge('mmp1-salva').style.display, formula: document.querySelector('#mmp1-riga-0 [data-k="formula"]').disabled, copia: ge('mmp1-copia-box').style.display }));
      await a.page.evaluate(() => closeM('m-modello-preventivo'));
      const cons = await a.page.evaluate(async id => { const r = await db.from('modelli_preventivo').update({ stato: 'attivo' }).eq('id', id); return r.error && r.error.code; }, idEst);
      if (!attivoAcq.nota || attivoAcq.salva !== 'none' || !attivoAcq.formula || attivoAcq.copia !== 'none' || cons !== '42501') KO('4. Acquisti, modello attivo e console: ' + JSON.stringify({ attivoAcq, cons }));
      else righe.push('4. Acquisti: modello attivo in sola lettura (nota e salva bloccati); da console attivare 42501');
      erroriJs(a, 'commerciale'); erroriRete(a, 'commerciale', x => x.status === 403 && /modelli_preventivo/.test(x.dove));
      await chiudi(a);

      // ── 5. Titolare attiva la v2: il preventivo resta sulla v1 ───────
      const t = await apriSito(browser, url); sessioni.push(t);
      await login(t, tit);
      await vaiA(t, 'impostazioni');
      await t.page.evaluate(async () => { await apriModelliPreventivo(); });
      await attendiQuiete(t.stato, 800);
      const vedeAcq = await t.page.evaluate(id => [...document.querySelectorAll('#mmp-elenco button')].some(b => b.dataset.id === id), idEst);
      await t.page.evaluate(async id => { await apriModelloPreventivo(id); ge('mmp1-confronto-box').open = true; confrontaModelloPrev(); }, id2);
      const diffT = await testo(t, '#mmp1-differenze');
      await t.page.evaluate(() => closeM('m-modello-preventivo'));
      await t.page.evaluate(id => { [...document.querySelectorAll('#mmp-elenco button')].find(b => /✅ Attiva/.test(b.innerText) && b.dataset.id === id).click(); }, id2);
      await attendiQuiete(t.stato, 1000);
      const dopo5 = righeDb(lav);
      const prevDopo = fotoPrev();
      if (!vedeAcq || !/1 riga nuova, 0 tolte, 1 cambiata, 1 uguale/.test(diffT) || dopo5 !== '1:ritirato:2,2:attivo:3' || prevDopo !== prevPrima)
        KO('5. titolare attiva la v2: ' + JSON.stringify({ vedeAcq, diffT, dopo5, prevPrima, prevDopo }));
      else righe.push('5. titolare vede la bozza di Acquisti e le differenze della v2, la attiva (' + dopo5 + '); il preventivo resta sulla v1: ' + prevDopo);
      erroriJs(t, 'titolare'); erroriRete(t, 'titolare');
      await chiudi(t);
    }
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close(); srvPrima.close();
    try { pulisci(); } catch (e) { KO('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
