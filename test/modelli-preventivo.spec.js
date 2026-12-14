#!/usr/bin/env node
// F16.20 (js/159, sql/319): modelli di preventivo in tabella e valutatore
// sicuro delle formule. Chrome headless con puppeteer-core, SOLO DATABASE
// LOCALE (una COPIA: SMOKE_REST_URL di un PostgREST sulla copia e
// SMOKE_DB_NAME=<copia>) e il sito di prima in MODELLI_SITO_PRIMA (git
// archive HEAD).
//  1. Ingegnere: Verifiche tecniche → «🧮 Modelli di preventivo»; nuovo
//     modello porte REI in bozza; riga con un campo che non c'è e riga con
//     eval(...): errore sotto la riga, modello NON salvato; corrette:
//     salvate (2 righe); «🧪 Prova su una posizione» con quantita 3,
//     larghezza 130, maniglione Sì → 3 e 6; maniglione No → «non vale».
//     Nessun «✅ Attiva»; da console: attivare 42501, formula con eval o con
//     un campo sbagliato 22023 (il database la rifiuta anche senza il sito).
//  2. Titolare: Impostazioni «🧮 Modelli di preventivo», ✅ Attiva (confirm),
//     il modello attivo si vede ma non si cambia; 📄 Nuova versione = bozza
//     versione 2; attivata: la versione 1 passa a ritirato.
//  3. Acquisti, tecnico, rappresentante da console (REST): 0 modelli,
//     inserimento rifiutato (42501). Con sql/323 (F16.24) Acquisti scrive le
//     bozze: la sua prova è in editor-modelli.spec.js.
// Con MODELLI_SENZA_SQL=1 (dopo il ROLLBACK di sql/319): Verifiche tecniche
// e Impostazioni identiche al sito di prima, nessun bottone né riquadro,
// nessun errore (solo il 404 di modelli_preventivo_attivi).
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... MODELLI_SITO_PRIMA=... node modelli-preventivo.spec.js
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
const CARTELLA_OUT = CONF.MODELLI_RISULTATI || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-modelli-preventivo');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/319';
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




// ── Prova F16.20 (sql/319) ─────────────────────────────────────────────
const SENZA_SQL = CONF.MODELLI_SENZA_SQL === '1';
const NOTA = 'PROVA sql/319';
const SITO_PRIMA = CONF.MODELLI_SITO_PRIMA ? path.resolve(CONF.MODELLI_SITO_PRIMA) : null;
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
// F16.21 (sql/320): le bozze di partenza restano; versioni contate da BASE (la più alta prima del test)
// F16.25: anche la bozza di partenza di sql/324 (porte, portoni e serrande) non è del test
const DI_PROVA = "coalesce(nota, '') not like 'Modello di partenza (sql/320)%' and coalesce(nota, '') not like 'Modello di partenza (sql/324)%'";
let BASE = 0;
const righeDb = lav => psql(`select coalesce(string_agg((versione - ${BASE}) || ':' || stato || ':' || jsonb_array_length(righe), ',' order by versione), '') from public.modelli_preventivo where lavorazione_id = ${lav} and ${DI_PROVA}`);

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  if (!SITO_PRIMA || !fs.existsSync(path.join(SITO_PRIMA, 'index.html'))) fermati('serve MODELLI_SITO_PRIMA=<cartella col sito di prima (git archive HEAD)>');
  const con319 = psql("select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'modelli_preventivo'") === '1';
  if (SENZA_SQL && con319) fermati('MODELLI_SENZA_SQL=1 ma sql/319 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con319) fermati('sql/319 non eseguito nel database di prova (o MODELLI_SENZA_SQL=1)');
  const lav = psql("select id from public.lavorazioni where codice = 'porte_rei'");

  const srv = await avviaSito();
  const srvPrima = await avviaSito(SITO_PRIMA);
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const urlPrima = 'http://127.0.0.1:' + srvPrima.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante'), tec = primo('tecnico'), ing = primo('ingegnere');

  // database di prova: i modelli delle porte REI si tolgono prima e alla fine
  // F16.21: le bozze di partenza di sql/320 (nota «Modello di partenza (sql/320)…») restano; si tolgono solo i modelli del test
  // F16.25: anche quella di sql/324 (porte, portoni e serrande): DI_PROVA
  const pulisci = () => { if (con319) psqlAdmin(`delete from public.modelli_preventivo where lavorazione_id = ${lav} and ${DI_PROVA}`); };
  pulisci();
  if (con319) BASE = Number(psql(`select coalesce(max(versione), 0) from public.modelli_preventivo where lavorazione_id = ${lav}`));

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) &&
      !(x.dove === '/preventivi_condizioni_diverse' && /relationship/.test(x.msg)) && !(ammessi && ammessi(x)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  try {
    if (SENZA_SQL) {
      // ── Senza sql/319: identico al sito di prima ─────────────────────
      for (const [u, pagina, id] of [[ing, 'verifiche-tecniche', 'pg-verifiche-tecniche'], [tit, 'impostazioni', 'pg-impostazioni'], [tit, 'verifiche-tecniche', 'pg-verifiche-tecniche']]) {
        const p0 = await apriSito(browser, urlPrima); sessioni.push(p0);
        await login(p0, u); await vaiA(p0, pagina);
        const prima = await testo(p0, '#' + id);
        await chiudi(p0);
        const a = await apriSito(browser, url); sessioni.push(a);
        await login(a, u); await vaiA(a, pagina);
        const ora_ = await testo(a, '#' + id);
        const bottone = await visibile(a, 'vt-modelli-prev-btn'), card = await visibile(a, 'si-modelli-prev-card');
        const rpc = a.stato.rete.filter(x => /modelli_preventivo/.test(x.dove)).map(x => x.status + ' ' + x.dove);
        if (prima !== ora_ || bottone || card) KO('senza sql/319 (' + u.ruolo + ', ' + pagina + '): ' + JSON.stringify({ uguale: prima === ora_, bottone, card, prima: prima.slice(0, 200), ora: ora_.slice(0, 200) }));
        else righe.push('senza sql/319: ' + u.ruolo + ' in ' + pagina + ' identico al sito di prima, nessun bottone né riquadro (richieste: ' + (rpc.join(', ') || 'nessuna') + ')');
        erroriJs(a, u.ruolo); erroriRete(a, u.ruolo);
        await chiudi(a);
      }
    } else {
      // ── 1. Ingegnere ──────────────────────────────────────────────────
      const g = await apriSito(browser, url); sessioni.push(g);
      await login(g, ing);
      await vaiA(g, 'verifiche-tecniche');
      if (!(await visibile(g, 'vt-modelli-prev-btn'))) KO('1. ingegnere: bottone «🧮 Modelli di preventivo» non visibile');
      await g.page.click('#vt-modelli-prev-btn');
      await attendiQuiete(g.stato, 800);
      await g.page.select('#mmp-lavorazione', lav);
      await g.page.evaluate(async () => { await nuovoModelloPreventivo(); });
      await attendiQuiete(g.stato, 800);
      await g.page.evaluate(n => { ge('mmp1-nome').value = 'Porte REI ' + n; }, NOTA);
      await g.page.click('#mmp1-aggiungi');
      await scriviRiga(g, 0, 'impianto', 'Porte');
      await scriviRiga(g, 0, 'componente', 'Maniglione antipanico');
      await scriviRiga(g, 0, 'formula', 'quantita * larghezzza');
      await g.page.click('#mmp1-aggiungi');
      await scriviRiga(g, 1, 'componente', 'Guarnizione termoespandente');
      await scriviRiga(g, 1, 'formula', 'eval(quantita)');
      const err0 = await testo(g, '#mmp1-err-0'), err1 = await testo(g, '#mmp1-err-1');
      await g.page.click('#mmp1-salva');
      await attendiQuiete(g.stato, 800);
      const toastNo = await toastTesto(g);
      const dopoNo = righeDb(lav);
      if (!/larghezzza/.test(err0) || !/eval/.test(err1) || !/non salvato/i.test(toastNo) || dopoNo !== '1:bozza:0')
        KO('1. formule sbagliate: ' + JSON.stringify({ err0, err1, toastNo, dopoNo }));
      else righe.push('1. ingegnere: campo «larghezzza» e eval(...) segnalati sotto la riga, modello NON salvato (' + toastNo + ')');
      await scriviRiga(g, 0, 'formula', 'quantita');
      await scriviRiga(g, 0, 'condizione', 'maniglione = "si"');
      await scriviRiga(g, 1, 'formula', 'se(larghezza > 120, quantita * 2, quantita)');
      await g.page.select('#mmp1-riga-1 [data-k="arrotondamento"]', 'su');
      await g.page.click('#mmp1-salva');
      await attendiQuiete(g.stato, 1000);
      const dopoSi = righeDb(lav);
      const salvate = psql(`select righe::text from public.modelli_preventivo where lavorazione_id = ${lav}`);
      if (dopoSi !== '1:bozza:2' || !/"condizione": "maniglione = \\"si\\""/.test(salvate) || !/"arrotondamento": "su"/.test(salvate))
        KO('1. formule giuste: ' + JSON.stringify({ dopoSi, salvate: salvate.slice(0, 300), toast: await toastTesto(g) }));
      else righe.push('1. formule corrette: bozza salvata con 2 righe (condizione e arrotondamento nel database)');
      // prova su una posizione
      await g.page.evaluate(() => { ge('mmp1-p-quantita').value = '3'; ge('mmp1-p-larghezza').value = '130'; ge('mmp1-p-maniglione').value = 'si'; provaModelloPreventivo(); });
      const prova1 = await testo(g, '#mmp1-risultato');
      fs.mkdirSync(CARTELLA_OUT, { recursive: true });
      await g.page.screenshot({ path: path.join(CARTELLA_OUT, 'modello-ingegnere.png') });
      await g.page.evaluate(() => ge('mmp1-risultato').scrollIntoView({ block: 'center' }));
      await g.page.screenshot({ path: path.join(CARTELLA_OUT, 'prova-ingegnere.png') });
      await g.page.evaluate(() => { ge('mmp1-p-maniglione').value = 'no'; ge('mmp1-p-larghezza').value = '90'; provaModelloPreventivo(); });
      const prova2 = await testo(g, '#mmp1-risultato');
      if (!/Maniglione antipanico 3\b/.test(prova1) || !/termoespandente 6\b/.test(prova1) || !/non vale/.test(prova2) || !/termoespandente 3\b/.test(prova2))
        KO('1. prova su una posizione: ' + JSON.stringify({ prova1, prova2 }));
      else righe.push('1. prova (quantita 3, larghezza 130, maniglione Sì): maniglione 3, guarnizione 6; con No e larghezza 90: «non vale» e 3');
      const attivaIng = await g.page.evaluate(() => /✅ Attiva/.test(ge('mmp-elenco').innerText));
      const id1 = psql(`select id from public.modelli_preventivo where lavorazione_id = ${lav} and versione = ${BASE + 1}`);
      const cons = await g.page.evaluate(async (id, l) => {
        const a = await db.from('modelli_preventivo').update({ stato: 'attivo' }).eq('id', id);
        const b = await db.from('modelli_preventivo').insert({ lavorazione_id: Number(l), righe: [{ componente: 'Porta', formula: 'eval(quantita)' }] });
        const c = await db.from('modelli_preventivo').update({ righe: [{ componente: 'Porta', formula: 'quantita * prezzo' }] }).eq('id', id);
        return [a.error && a.error.code, b.error && b.error.code, c.error && c.error.code, c.error && c.error.message];
      }, id1, lav);
      if (attivaIng || cons[0] !== '42501' || cons[1] !== '22023' || cons[2] !== '22023') KO('1. console dell\'ingegnere: ' + JSON.stringify({ attivaIng, cons }));
      else righe.push('1. ingegnere: nessun «✅ Attiva»; da console attivare 42501, eval 22023, campo «prezzo» 22023 (' + cons[3] + ')');
      erroriJs(g, 'ingegnere');
      erroriRete(g, 'ingegnere', x => x.status === 400 && /modelli_preventivo/.test(x.dove) || x.status === 403 && /modelli_preventivo/.test(x.dove));
      await chiudi(g);

      // ── 2. Titolare ──────────────────────────────────────────────────
      const t = await apriSito(browser, url); sessioni.push(t);
      await login(t, tit);
      await vaiA(t, 'impostazioni');
      const card = await visibile(t, 'si-modelli-prev-card');
      await t.page.evaluate(async () => { await apriModelliPreventivo(); });
      await attendiQuiete(t.stato, 800);
      const nDialoghi = t.stato.dialoghi.length;
      // F16.21 (sql/320): nell'elenco ci possono essere anche le bozze di partenza (estintori): si attiva la versione 1 delle porte
      await t.page.evaluate(id => { [...document.querySelectorAll('#mmp-elenco button')].find(b => /✅ Attiva/.test(b.innerText) && b.dataset.id === id).click(); }, id1);
      await attendiQuiete(t.stato, 1000);
      const attivato = psql(`select stato || ':' || (attivato_da = '${tit.id}') from public.modelli_preventivo where id = '${id1}'`);
      if (!card || attivato !== 'attivo:true' || t.stato.dialoghi.length !== nDialoghi + 1) KO('2. titolare attiva: ' + JSON.stringify({ card, attivato, dialoghi: t.stato.dialoghi.slice(nDialoghi) }));
      else righe.push('2. titolare: riquadro in Impostazioni, «✅ Attiva» con conferma → attivo');
      await t.page.evaluate(async id => { await apriModelloPreventivo(id); }, id1);
      const bloccato = await t.page.evaluate(() => ({ formula: document.querySelector('#mmp1-riga-0 [data-k="formula"]').disabled, aggiungi: ge('mmp1-aggiungi').style.display, salva: ge('mmp1-salva').textContent }));
      await t.page.evaluate(() => { ge('mmp1-p-quantita').value = '2'; ge('mmp1-p-larghezza').value = '150'; ge('mmp1-p-maniglione').value = 'si'; provaModelloPreventivo(); });
      const provaT = await testo(t, '#mmp1-risultato');
      if (!bloccato.formula || bloccato.aggiungi !== 'none' || !/nota/.test(bloccato.salva) || !/termoespandente 4\b/.test(provaT)) KO('2. modello attivo: ' + JSON.stringify({ bloccato, provaT }));
      else righe.push('2. modello attivo: righe non modificabili (solo la nota), la prova funziona (guarnizione 4)');
      await t.page.evaluate(() => closeM('m-modello-preventivo'));
      await t.page.evaluate(async id => { await nuovaVersioneModelloPreventivo(id); }, id1);
      await attendiQuiete(t.stato, 1000);
      await t.page.evaluate(() => closeM('m-modello-preventivo'));
      const id2 = psql(`select id from public.modelli_preventivo where lavorazione_id = ${lav} and versione = ${BASE + 2}`);
      await t.page.evaluate(async id => { await cambiaStatoModelloPreventivo(id, 'attivo'); }, id2);
      await attendiQuiete(t.stato, 1000);
      const versioni = righeDb(lav);
      if (versioni !== '1:ritirato:2,2:attivo:2') KO('2. nuova versione: ' + versioni);
      else righe.push('2. «📄 Nuova versione» = versione 2 in bozza con le righe; attivata: la 1 passa a ritirato (' + versioni + ')');
      erroriJs(t, 'titolare'); erroriRete(t, 'titolare');
      await chiudi(t);

      // ── 3. Ruoli non ammessi da console ─────────────────────────────
      // F16.24 (sql/323): Acquisti scrive le bozze; la prova di Acquisti è in editor-modelli.spec.js
      const con323 = psql("select count(*) from pg_proc where proname = 'modelli_preventivo_acquisti_attiva'") === '1';
      if (con323) righe.push('3. commerciale: con sql/323 scrive le bozze (vedi editor-modelli.spec.js), qui solo tecnico e rappresentante');
      for (const u of (con323 ? [tec, rap] : [com, tec, rap])) {
        // F16.21 (sql/320): Acquisti legge SOLO i modelli attivi
        const con320 = psql("select count(*) from pg_proc where proname = 'modelli_preventivo_generazione_attiva'") === '1';
        const attesi = con320 && u.ruolo === 'commerciale' ? Number(psql("select count(*) from public.modelli_preventivo where stato = 'attivo'")) : 0;
        const letti = await rest('/modelli_preventivo?select=id,stato', tokenDi(u));
        const n = { length: letti.length === attesi && letti.every(x => x.stato === 'attivo') ? 0 : letti.length };
        let rifiuto = '';
        try { await rest('/modelli_preventivo', tokenDi(u), { metodo: 'POST', corpo: { lavorazione_id: Number(lav), righe: [] } }); rifiuto = 'ACCETTATO'; }
        catch (e) { rifiuto = e.message.slice(0, 140); }
        if (n.length || !/403|42501/.test(rifiuto)) KO('3. ' + u.ruolo + ': ' + JSON.stringify({ n: n.length, rifiuto }));
        else righe.push('3. ' + u.ruolo + ' da console: ' + (attesi ? 'solo i ' + attesi + ' modelli attivi (sql/320)' : '0 modelli') + ', inserimento rifiutato (' + (/42501/.test(rifiuto) ? '42501' : '403') + ')');
      }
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
