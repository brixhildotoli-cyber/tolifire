#!/usr/bin/env node
// F16.23 (js/162, sql/322 con 316): voce fuori modello. Chrome headless con
// puppeteer-core, SOLO DATABASE LOCALE (una COPIA: SMOKE_REST_URL di un
// PostgREST sulla copia e SMOKE_DB_NAME=<copia>, con sql/316-322) e il sito
// di prima in FUORI_MODELLO_SITO_PRIMA (git archive HEAD).
//  0. Acquisti, sessione nuova, bozza vuota: 🧮 Genera → Applica, poi una
//     voce a mano: diventa fuori modello (una sola richiesta per sapere che
//     sql/322 c'è).
//  1. Acquisti (390 px): nel preventivo con voci del modello la voce nuova
//     nasce «Fuori modello (aggiunta)», riga gialla con il motivo facoltativo
//     e riquadro in testa; salvata con origine e motivo, nessuna «modifica
//     non salvata»; prima del PDF UN solo messaggio (voci obbligatorie + voci
//     fuori modello), da solo se l'avviso delle voci obbligatorie non c'è;
//     nessun blocco. Console: vista e RPC rifiutate (42501).
//  2. Titolare: «Cosa tocca a me» e Decisioni con «Voci fuori modello da
//     vedere» e «ripetute: aggiornare il modello?»; finestra con i prezzi.
//  3. Ingegnere: riga, finestra senza prezzi, «✅ Vista, va bene» (nel
//     database chi e quando); dopo la vista nessuna riga «fuori modello»
//     nell'avviso di Acquisti.
//  4. Titolare dall'editor: ✅ Vista sulla voce dell'altro preventivo.
//  5. Tecnico da console: RPC rifiutata (42501).
// Con FUORI_MODELLO_SENZA_SQL=1 (dopo il ROLLBACK di sql/322): editor (anche
// con una voce nuova), avviso del PDF e «Cosa tocca a me» identici al sito di
// prima per Acquisti, titolare e ingegnere.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... FUORI_MODELLO_SITO_PRIMA=... node voce-fuori-modello.spec.js
'use strict';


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
const CARTELLA_OUT = CONF.FUORI_MODELLO_RISULTATI || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-voce-fuori-modello');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/322';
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




const testo = (s, sel) => s.page.evaluate(q => { const b = document.querySelector(q); return b ? b.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
const toastTesto = s => s.page.evaluate(() => (ge('toast') || {}).textContent || '');
async function apriEditor(s, preventivoId) {
  await s.page.evaluate(async id => { await openPreventivoDetail(id); }, preventivoId);
  await attendiQuiete(s.stato, 1200);
  await s.page.evaluate(() => { const t = [...document.querySelectorAll('#pg-preventivo-detail .tab')].find(x => /pvd-costi/.test(x.getAttribute('onclick') || '')); if (t) t.click(); });
  await s.page.waitForSelector('#pvv-totale-vendita', { timeout: 20000 });
  await attendiQuiete(s.stato, 1500);
}
const salva = async s => { const ok = await s.page.evaluate(async () => await salvaVociPreventivo()); await attendiQuiete(s.stato, 1500); return ok; };


// ── Prova F16.23 (sql/322) ─────────────────────────────────────────────
const SENZA_SQL = CONF.FUORI_MODELLO_SENZA_SQL === '1';
const NOTA = 'PROVA sql/322';
const SITO_PRIMA = CONF.FUORI_MODELLO_SITO_PRIMA ? path.resolve(CONF.FUORI_MODELLO_SITO_PRIMA) : null;
const RIGA = '🧩 Voci fuori modello non ancora viste';
const GRIGLIA = 'Griglia di aerazione REI PROVA322';

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  if (!SITO_PRIMA || !fs.existsSync(path.join(SITO_PRIMA, 'index.html'))) fermati('serve FUORI_MODELLO_SITO_PRIMA=<cartella col sito di prima (git archive HEAD)>');
  const con322 = psql("select count(*) from pg_proc where proname = 'voci_fuori_modello_attiva'") === '1';
  const con316 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'preventivi_voci' and column_name = 'origine'") === '1';
  const con319 = psql("select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'modelli_preventivo'") === '1';
  if (!con316) fermati('serve sql/316 nel database di prova');
  if (SENZA_SQL && con322) fermati('FUORI_MODELLO_SENZA_SQL=1 ma sql/322 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con322) fermati('sql/322 non eseguito nel database di prova (o FUORI_MODELLO_SENZA_SQL=1)');

  const srv = await avviaSito();
  const srvPrima = await avviaSito(SITO_PRIMA);
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const urlPrima = 'http://127.0.0.1:' + srvPrima.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante'), ing = primo('ingegnere'), tec = primo('tecnico');

  const lavPorte = psql("select id from public.lavorazioni where codice = 'porte_rei'");
  const modelliPrima = con319 ? psql("select coalesce(string_agg(id || ':' || stato, ',' order by id), '') from public.modelli_preventivo") : '';
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi where note = '${NOTA}';
    delete from public.progetti_tecnici_schede where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo like '${NOTA}%');
    delete from public.progetti_tecnici where titolo like '${NOTA}%';
    delete from public.clienti where ragione_sociale like '${NOTA}%';
    ${con319 ? `delete from public.modelli_preventivo where nota = '${NOTA}';` : ''}`);
  pulisci();
  const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const cli = uuid(psqlAdmin(`insert into public.clienti (ragione_sociale, citta, stato, rappresentante_id) values ('${NOTA} Cliente', 'Milano', 'attivo', '${rap.id}') returning id`));
  const prog = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato)
    values ('${cli}', '${rap.id}', '${NOTA} porte', 'porte_rei', 'Prova voce fuori modello', 'in_preventivazione') returning id`));
  const campoPorte = psql(`select codice from public.lavorazioni_campi where lavorazione_id = ${lavPorte} and attivo and tipo = 'numero' order by ordine, id limit 1`);
  psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati)
    values ('${prog}', 'porte_rei', 1, '{"tipo_intervento": "fornitura_e_posa", "${campoPorte}": 2}')`);
  let ord = 0;
  const aggiungiVoci = (id, voci) => voci.forEach(v => psqlAdmin(`set session_replication_role = replica; insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento, origine)
    values ('${id}', '${v[0]}', '${v[1]}', '${v[2]}', ${v[3]}, ${v[4]}, ${v[5]}, ${ord++}, ${v[6] ? "'" + v[6] + "'" : 'null'})`));
  const nuovoPrev = voci => {
    const id = uuid(psqlAdmin(`set session_replication_role = replica;
      insert into public.preventivi (cliente_id, commerciale_id, rappresentante_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note, data_emissione)
      values ('${cli}', '${com.id}', '${rap.id}', '${prog}', 'bozza', 1000, 22, '${NOTA}', current_date) returning id`));
    aggiungiVoci(id, voci);
    return id;
  };
  const prevA = nuovoPrev([['materiale', 'Porta tagliafuoco REI 60 PROVA322', 'pz', 1, 300, 500, 'modello'], ['manodopera', 'Posa in opera porta PROVA322', 'a corpo', 1, 100, 200, 'modello']]);
  const prevV = nuovoPrev([]);   // bozza vuota: Genera → Applica → voce a mano (sessione nuova)
  const prevB = nuovoPrev([['materiale', 'Porta tagliafuoco REI 120 PROVA322', 'pz', 1, 400, 650, 'modello'], ['materiale', GRIGLIA, 'pz', 1, 40, 95, 'fuori_modello']]);
  // modello attivo per le porte (niente bollino «senza modello» nei messaggi)
  if (con319) {
    const campo = campoPorte;
    psqlAdmin(`set session_replication_role = replica;
      update public.modelli_preventivo set stato = 'ritirato' where lavorazione_id = ${lavPorte} and stato = 'attivo';
      insert into public.modelli_preventivo (lavorazione_id, versione, stato, nome, nota, righe)
      values (${lavPorte}, (select coalesce(max(versione), 0) + 1 from public.modelli_preventivo where lavorazione_id = ${lavPorte}), 'attivo', 'Modello ${NOTA}', '${NOTA}',
              '[{"componente": "Porta ${NOTA}", "formula": "${campo}"}]')`);
  }

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) &&
      !(x.dove === '/preventivi_condizioni_diverse' && /relationship/.test(x.msg)) && !(ammessi && ammessi(x)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  const entra = async (u, sito) => { const s = await apriSito(browser, sito || url); sessioni.push(s); await login(s, u); return s; };
  const fontiPagina = s => s.page.evaluate(async () => (await leggiFontiToccaAMePerPagina()).map(x => ({ id: x.f.id, n: x.r.n, nota: x.r.nota || '', livello: x.r.livello || '' })));
  const avviso = (s, id) => s.page.evaluate(async id => await avvisoVociObbligatoriePrimaInvio(id, 'pdf'), id);
  const nuovaVoce = (s, descrizione) => s.page.evaluate(desc => {
    aggiungiVocePreventivo();
    const i = vociPreventivoDati.length - 1;
    aggiornaCampoVocePreventivo(i, 'descrizione', desc);
    aggiornaCampoVocePreventivo(i, 'quantita', 2);
    aggiornaCampoVocePreventivo(i, 'costo_unitario', 40);
    aggiornaCampoVocePreventivo(i, 'prezzo_unitario', 90);
    return i;
  }, descrizione || GRIGLIA);
  try {
    if (SENZA_SQL) {
      // ── Senza sql/322: tutto identico al sito di prima ────────────────
      for (const u of [com, tit, ing]) {
        const viste = [];
        for (const sito of [urlPrima, url]) {
          const s = await entra(u, sito);
          await attendiQuiete(s.stato, 1500);
          const box = { titolare: 'tam-titolare', commerciale: 'tam-commerciale', ingegnere: 'tam-ingegnere' }[u.ruolo];
          const vista = { tam: await testo(s, '#' + box) };
          if (u.ruolo !== 'ingegnere') {
            await apriEditor(s, prevA);
            vista.editor = await testo(s, '#pvd-costi-content');
            await nuovaVoce(s);
            await attendiQuiete(s.stato, 500);
            vista.nuova = await testo(s, '#pvd-costi-content');
            vista.dati = await s.page.evaluate(() => JSON.stringify(typeof datiStrutturaVocePreventivo === 'function' ? datiStrutturaVocePreventivo(vociPreventivoDati[vociPreventivoDati.length - 1], vociPreventivoDati) : {}));
            s.stato.rifiutaConfirm = true;
            vista.avviso = String(await avviso(s, prevB)) + '|' + s.stato.dialoghi.join('#');
          }
          if (sito === url) {
            vista.righe = await s.page.evaluate(() => document.querySelectorAll('.pvv-fuori-modello, #pvv-fuori-modello-testa').length);
            vista.richieste = s.stato.rete.filter(x => /fuori_modello/.test(x.dove)).map(x => x.status + ' ' + x.dove);
            erroriJs(s, u.ruolo + ' senza sql'); erroriRete(s, u.ruolo + ' senza sql');
          }
          viste.push(vista);
          await chiudi(s);
        }
        const [a, b] = viste;
        const diversi = ['tam', 'editor', 'nuova', 'dati', 'avviso'].filter(k => a[k] !== b[k]);
        if (diversi.length || b.righe) KO('senza sql/322 (' + u.ruolo + '): diversi ' + JSON.stringify(diversi.map(k => ({ k, prima: String(a[k]).slice(0, 200), ora: String(b[k]).slice(0, 200) }))) + ' righe ' + b.righe);
        else righe.push('senza sql/322: ' + u.ruolo + ' «Cosa tocca a me»' + (u.ruolo !== 'ingegnere' ? ', editor, voce nuova (dati salvati ' + b.dati + '), avviso del PDF' : '') + ' identici al sito di prima (richieste: ' + (b.richieste.join(', ') || 'nessuna') + ')');
      }
    } else {
      // ── 0. Sessione nuova, bozza vuota: Genera → Applica → voce a mano ─
      const v = await entra(com);
      await apriEditor(v, prevV);
      const attivaPrima = await v.page.evaluate(() => FUORI_MODELLO.attiva);
      const conGenera = con319 && await v.page.evaluate(() => !!ge('pgm-bottone'));
      if (conGenera) {
        await v.page.click('#pgm-bottone');
        await v.page.waitForFunction(() => ge('m-genera-voci-modello') && ge('m-genera-voci-modello').classList.contains('on') && !ge('pgm-elenco').querySelector('.load'), { timeout: 20000 });
        await attendiQuiete(v.stato, 500);
        await v.page.click('#pgm-applica');
        await attendiQuiete(v.stato, 1200);
      }
      const iv = await nuovaVoce(v, 'Sigillatura perimetrale PROVA322');
      await attendiQuiete(v.stato, 800);
      const stV = await v.page.evaluate(i => ({ attiva: FUORI_MODELLO.attiva, modello: vociPreventivoDati.filter(x => x.origine === 'modello').length,
        origine: vociPreventivoDati[i].origine, riga: !!ge('pvv-fm-' + i) }), iv);
      await salva(v);
      const dbV = psql(`select string_agg(coalesce(origine, '-'), ',' order by ordinamento) from public.preventivi_voci where preventivo_id = '${prevV}'`);
      const richV = v.stato.rete.filter(x => /fuori_modello/.test(x.dove)).length;
      if (!conGenera || attivaPrima !== null || stV.attiva !== true || !(stV.modello > 0) || stV.origine !== 'fuori_modello' || !stV.riga || !/,fuori_modello$/.test(dbV || ''))
        KO('0. bozza vuota, Genera + Applica + voce a mano: ' + JSON.stringify({ conGenera, attivaPrima, stV, dbV }));
      else righe.push('0. sessione nuova, bozza vuota: dopo 🧮 Genera → Applica (' + stV.modello + ' voci del modello) la voce a mano è «fuori modello» con la riga gialla e si salva così (' + dbV + ')');
      erroriJs(v, 'commerciale bozza vuota'); erroriRete(v, 'commerciale bozza vuota');
      if (richV) KO('0b. richieste fallite: ' + richV);
      await chiudi(v);
      // la voce a mano di questa prova non entra nei conteggi dei passi dopo
      psqlAdmin(`set session_replication_role = replica; delete from public.preventivi_voci where preventivo_id = '${prevV}'`);

      // ── 1. Acquisti ──────────────────────────────────────────────────
      const a = await entra(com);
      await a.page.setViewport({ width: 390, height: 860 });
      await apriEditor(a, prevA);
      const prima = await a.page.evaluate(() => document.querySelectorAll('.pvv-fuori-modello, #pvv-fuori-modello-testa').length);
      const i = await nuovaVoce(a);
      await attendiQuiete(a.stato, 500);
      const st = await a.page.evaluate(i => ({ origine: vociPreventivoDati[i].origine, riga: !!ge('pvv-fm-' + i), testa: (ge('pvv-fuori-modello-testa') || {}).innerText || '' }), i);
      await a.page.evaluate(i => { const c = document.querySelector('#pvv-fm-' + i + ' .pvv-fm-motivo'); c.value = '  richiesta   del cliente '; c.dispatchEvent(new Event('change')); }, i);
      fs.mkdirSync(CARTELLA_OUT, { recursive: true });
      await a.page.evaluate(i => ge('pvv-fm-' + i).scrollIntoView({ block: 'center' }), i);
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, 'fuori-modello-acquisti-390.png') });
      const largo = await a.page.evaluate(i => { const b = ge('pvv-fm-' + i); return b ? b.getBoundingClientRect().right <= window.innerWidth + 1 : false; }, i);
      if (prima !== 0 || st.origine !== 'fuori_modello' || !st.riga || !/1 voce fuori modello da vedere/.test(st.testa) || !largo)
        KO('1a. voce nuova: ' + JSON.stringify({ prima, st, largo }));
      else righe.push('1a. Acquisti (390 px): voce nuova «Fuori modello (aggiunta)», riga gialla con il motivo facoltativo, in testa «' + st.testa.slice(0, 60) + '…»');
      const ok = await salva(a);
      const db1 = psql(`select origine || '|' || coalesce(fuori_modello_motivo, '') || '|' || (approvata_il is null) from public.preventivi_voci where preventivo_id = '${prevA}' and descrizione = '${GRIGLIA}'`);
      const nonSalvate = await a.page.evaluate(() => modificheVociNonSalvatePreventivo());
      const rigaDopo = await a.page.evaluate(() => document.querySelectorAll('#pvd-costi-content .pvv-fuori-modello').length);
      if (!ok || db1 !== 'fuori_modello|richiesta del cliente|true' || nonSalvate || rigaDopo !== 1)
        KO('1b. salvataggio: ' + JSON.stringify({ ok, db1, nonSalvate, rigaDopo }));
      else righe.push('1b. salvata: origine fuori_modello, motivo «richiesta del cliente» (spazi tolti), nessuna modifica non salvata');
      a.stato.rifiutaConfirm = true;
      let d0 = a.stato.dialoghi.length;
      const esito1 = await avviso(a, prevA);
      const msg1 = a.stato.dialoghi.slice(d0);
      if (esito1 !== false || msg1.length !== 1 || !msg1[0].includes(RIGA) || !msg1[0].includes(GRIGLIA) || !/Non è un blocco/.test(msg1[0]))
        KO('1c. avviso prima del PDF: ' + JSON.stringify({ esito1, msg1 }));
      else righe.push('1c. prima del PDF un solo messaggio (' + (/mancano voci obbligatorie/.test(msg1[0]) ? 'voci obbligatorie + ' : '') + 'voci fuori modello), «Non è un blocco»');
      // senza l'avviso delle voci obbligatorie: un solo messaggio, il nostro
      d0 = a.stato.dialoghi.length;
      const esito2 = await a.page.evaluate(async id => { const x = VOB.attive; VOB.attive = false; try { return await avvisoVociObbligatoriePrimaInvio(id, 'invio'); } finally { VOB.attive = x; } }, prevA);
      const msg2 = a.stato.dialoghi.slice(d0);
      a.stato.rifiutaConfirm = false;
      d0 = a.stato.dialoghi.length;
      const esito3 = await avviso(a, prevA);
      const esito4 = await avviso(a, prevA);
      const msg3 = a.stato.dialoghi.slice(d0);
      if (esito2 !== false || msg2.length !== 1 || !msg2[0].startsWith('⚠️ Avviso: Voci fuori modello') || !/OK = invio lo stesso/.test(msg2[0]) || esito3 !== true || esito4 !== true || msg3.length !== 1)
        KO('1d. avviso da solo / OK: ' + JSON.stringify({ esito2, msg2, esito3, esito4, msg3 }));
      else righe.push('1d. senza voci obbligatorie mancanti: un solo avviso «⚠️ Avviso: Voci fuori modello…»; OK = si va avanti (e per 1 minuto non si ripete)');
      const consA = await a.page.evaluate(async (prev, desc) => {
        const { data: v } = await db.from('preventivi_voci').select('id').eq('preventivo_id', prev).eq('descrizione', desc).single();
        const u = await db.from('preventivi_voci').update({ approvata_il: new Date().toISOString() }).eq('id', v.id).select('id');
        const r = await db.rpc('voce_fuori_modello_vista', { p_voce_id: v.id });
        const l = await db.rpc('voci_fuori_modello');
        return { upd: u.error ? u.error.code : (u.data || []).length, rpc: r.error ? r.error.code : 'passata', elenco: l.error ? l.error.code : 'passato' };
      }, prevA, GRIGLIA);
      if (consA.upd !== '42501' || consA.rpc !== '42501' || consA.elenco !== '42501') KO('1e. Acquisti da console: ' + JSON.stringify(consA));
      else righe.push('1e. Acquisti da console: vista scritta a mano, RPC della vista ed elenco rifiutati (42501)');
      erroriJs(a, 'commerciale');
      erroriRete(a, 'commerciale', x => (x.dove === '/preventivi_voci' && x.status === 403) || (/fuori_modello/.test(x.dove) && [400, 403].includes(x.status)));
      await chiudi(a);
      const voceA = psql(`select id from public.preventivi_voci where preventivo_id = '${prevA}' and descrizione = '${GRIGLIA}'`);

      // ── 2. Titolare ──────────────────────────────────────────────────
      const t = await entra(tit);
      await attendiQuiete(t.stato, 2500);
      const tam = await testo(t, '#tam-titolare');
      const fonti = await fontiPagina(t);
      const fv = fonti.find(f => f.id === 'voci-fuori-modello'), fr = fonti.find(f => f.id === 'modelli-da-aggiornare');
      if (!/Voci fuori modello da vedere/.test(tam) || !/aggiornare il modello/.test(tam) || !fv || fv.n !== 2 || !fr || fr.n !== 1 || !/in 2 preventivi/.test(fr.nota))
        KO('2a. titolare, Cosa tocca a me: ' + JSON.stringify({ tam: tam.slice(0, 400), fv, fr }));
      else righe.push('2a. titolare: «🧩 Voci fuori modello da vedere» (2) e «🧮 Voci fuori modello ripetute: aggiornare il modello?» (' + fr.nota + ')');
      await t.page.evaluate(() => gotoPage('decisioni'));
      await attendiQuiete(t.stato, 2500);
      const dec = await testo(t, '#pg-decisioni');
      if (!/Voci fuori modello da vedere/.test(dec) || !/aggiornare il modello/.test(dec)) KO('2b. pagina Decisioni: ' + dec.slice(0, 400));
      else righe.push('2b. pagina ⚖️ Decisioni: le due righe');
      await t.page.evaluate(() => apriVociFuoriModello());
      await t.page.waitForFunction(() => ge('m-voci-fuori-modello') && ge('m-voci-fuori-modello').classList.contains('on') && !ge('mfm-elenco').querySelector('.load'), { timeout: 20000 });
      const finT = await testo(t, '#mfm-elenco');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, 'fuori-modello-titolare-finestra.png') });
      if (!/Voci ripetute: aggiornare il modello/.test(finT) || !/€/.test(finT) || !/Da vedere \(2\)/.test(finT) || !/richiesta del cliente/.test(finT))
        KO('2c. finestra del titolare: ' + finT.slice(0, 400));
      else righe.push('2c. finestra «🧩 Voci fuori modello» del titolare: ripetute, 2 da vedere, prezzi e motivo');
      erroriJs(t, 'titolare'); erroriRete(t, 'titolare');
      await chiudi(t);

      // ── 3. Ingegnere ─────────────────────────────────────────────────
      const g = await entra(ing);
      await attendiQuiete(g.stato, 2500);
      const tamIng = await testo(g, '#tam-ingegnere');
      const fontiIng = await fontiPagina(g);
      const fi = fontiIng.find(f => f.id === 'voci-fuori-modello');
      await g.page.evaluate(() => apriVociFuoriModello());
      await g.page.waitForFunction(() => ge('m-voci-fuori-modello') && ge('m-voci-fuori-modello').classList.contains('on') && !ge('mfm-elenco').querySelector('.load'), { timeout: 20000 });
      const finI = await testo(g, '#mfm-elenco');
      await g.page.evaluate(id => document.querySelector('.mfm-riga[data-id="' + id + '"] button.p').click(), voceA);
      await attendiQuiete(g.stato, 1500);
      const vistaA = psql(`select approvata_da || '|' || (approvata_il > now() - interval '5 minutes') || '|' || coalesce(approvata_da_nome, '') from public.preventivi_voci where id = '${voceA}'`);
      const finI2 = await testo(g, '#mfm-elenco');
      if (!/Voci fuori modello da vedere/.test(tamIng) || !fi || fi.n !== 2 || fontiIng.some(f => f.id === 'modelli-da-aggiornare') || /€/.test(finI) ||
          !vistaA.startsWith(ing.id + '|true|') || !/Da vedere \(1\)/.test(finI2) || !/Viste negli ultimi 30 giorni \(1\)/.test(finI2))
        KO('3a. ingegnere: ' + JSON.stringify({ tamIng: tamIng.slice(0, 300), fi, finI: finI.slice(0, 300), vistaA, finI2: finI2.slice(0, 300) }));
      else righe.push('3a. ingegnere: riga in «Cosa tocca a me», finestra senza prezzi, «✅ Vista, va bene» → nel database ' + vistaA.split('|')[2] + ', ora');
      erroriJs(g, 'ingegnere'); erroriRete(g, 'ingegnere');
      await chiudi(g);

      // ── 4. Titolare dall'editor; Acquisti dopo la vista ───────────────
      const t2 = await entra(tit);
      await apriEditor(t2, prevB);
      const iB = await t2.page.evaluate(desc => vociPreventivoDati.findIndex(v => v.descrizione === desc), GRIGLIA);
      const rigaB = await testo(t2, '#pvv-fm-' + iB);
      await t2.page.evaluate(i => document.querySelector('#pvv-fm-' + i + ' button').click(), iB);
      await attendiQuiete(t2.stato, 1500);
      const vistaB = psql(`select approvata_da from public.preventivi_voci where preventivo_id = '${prevB}' and descrizione = '${GRIGLIA}'`);
      const rigaB2 = await testo(t2, '#pvv-fm-' + iB);
      const fonti4 = await fontiPagina(t2);
      if (!/Voce fuori modello/.test(rigaB) || vistaB !== tit.id || !/vista da/.test(rigaB2) || fonti4.some(f => ['voci-fuori-modello', 'modelli-da-aggiornare'].includes(f.id)))
        KO('4a. titolare dall\'editor: ' + JSON.stringify({ rigaB, vistaB, rigaB2, fonti4 }));
      else righe.push('4a. titolare dall\'editor: «✅ Vista, va bene» sulla voce, poi «' + rigaB2.slice(0, 60) + '…»; nessuna riga in «Cosa tocca a me»');
      const copia = await t2.page.evaluate(i => {
        if (typeof duplicaSoluzionePreventivo !== 'function' || typeof soluzioniAttiveEditor !== 'function' || !soluzioniAttiveEditor()) return 'senza soluzioni';
        duplicaSoluzionePreventivo();
        const c = vociPreventivoDati.find(x => !x.id && x.origine === 'fuori_modello');
        const idx = vociPreventivoDati.indexOf(c);
        return c ? { vista: c.approvata_il || null, riga: (ge('pvv-fm-' + idx) || {}).innerText || '' } : 'nessuna copia';
      }, iB);
      if (copia !== 'senza soluzioni' && (typeof copia !== 'object' || copia.vista || /vista da/.test(copia.riga)))
        KO('4c. soluzione duplicata: ' + JSON.stringify(copia));
      else righe.push('4c. ⧉ Duplica soluzione: la copia della voce vista nasce «da vedere»' + (copia === 'senza soluzioni' ? ' (sql/311 assente: saltata)' : ''));
      erroriJs(t2, 'titolare editor'); erroriRete(t2, 'titolare editor');
      await chiudi(t2);
      const a2 = await entra(com);
      await apriEditor(a2, prevA);
      const iA = await a2.page.evaluate(desc => vociPreventivoDati.findIndex(v => v.descrizione === desc), GRIGLIA);
      const rigaA = await testo(a2, '#pvv-fm-' + iA);
      const testaA = await a2.page.evaluate(() => !!ge('pvv-fuori-modello-testa'));
      a2.stato.rifiutaConfirm = true;
      const d4 = a2.stato.dialoghi.length;
      await avviso(a2, prevA);
      const msg4 = a2.stato.dialoghi.slice(d4).join('#');
      await a2.page.evaluate(i => aggiornaCampoVocePreventivo(i, 'prezzo_unitario', 99), iA);
      await salva(a2);
      const tolta = psql(`select approvata_il is null from public.preventivi_voci where id = '${voceA}'`);
      if (!/vista da/.test(rigaA) || testaA || msg4.includes('🧩') || tolta !== 't')
        KO('4b. Acquisti dopo la vista: ' + JSON.stringify({ rigaA, testaA, msg4, tolta }));
      else righe.push('4b. Acquisti dopo la vista: «✅ Voce fuori modello vista da …», niente riquadro in testa, avviso senza voci fuori modello; prezzo cambiato = vista tolta (da rivedere)');
      erroriJs(a2, 'commerciale 2'); erroriRete(a2, 'commerciale 2');
      await chiudi(a2);

      // ── 5. Tecnico da console ────────────────────────────────────────
      const c = await entra(tec);
      const consT = await c.page.evaluate(async id => {
        const r = await db.rpc('voci_fuori_modello'); const v = await db.rpc('voce_fuori_modello_vista', { p_voce_id: id });
        return (r.error ? r.error.code : 'passata') + ' ' + (v.error ? v.error.code : 'passata');
      }, voceA);
      if (consT !== '42501 42501') KO('5. tecnico da console: ' + consT);
      else righe.push('5. tecnico da console: elenco e vista rifiutati (42501)');
      erroriJs(c, 'tecnico'); erroriRete(c, 'tecnico', x => /fuori_modello/.test(x.dove) && [400, 403].includes(x.status));
      await chiudi(c);
    }
  } catch (e) {
    KO('ECCEZIONE: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close(); srvPrima.close();
    try {
      pulisci();
      if (con319) {
        psqlAdmin(`set session_replication_role = replica; delete from public.modelli_preventivo where nota = '${NOTA}';
          ${modelliPrima.split(',').filter(Boolean).map(x => { const [id, st] = x.split(':'); return `update public.modelli_preventivo set stato = '${st}' where id = '${id}';`; }).join('\n')}`);
      }
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
