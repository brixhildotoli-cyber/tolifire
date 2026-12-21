#!/usr/bin/env node
// F16.21 (js/160, sql/320 con 316 e 319): generazione delle voci del
// preventivo dai modelli. Chrome headless con puppeteer-core, SOLO DATABASE
// LOCALE (una COPIA: SMOKE_REST_URL di un PostgREST sulla copia e
// SMOKE_DB_NAME=<copia>, con sql/311, 316, 319, 320) e il sito di prima in
// GENERA_SITO_PRIMA (solo con GENERA_SENZA_SQL=1; se manca, git archive HEAD in automatico).
//  1. Acquisti: «🧮 Genera voci dal modello» su un progetto con 3 posizioni
//     porte in due schede di rilievo (una a un'anta con P-01 e P-03, una a
//     due ante con P-02: la tipologia è un dato della scheda) e una scheda
//     estintori: 3 gruppi porte con il
//     selettore solo su P-02, applicato e salvato (origine modello, voce sopra,
//     posizione, modello_versione), voce scritta a mano invariata.
//  2. Correzioni manuali (costo della porta, quantità del maniglione con il
//     motivo), poi la scheda cambia (quantità delle posizioni): differenze riga
//     per riga, la correzione del costo e quella della quantità RESTANO.
//  3. Acquisti da console: solo modelli attivi, nessuna scrittura (con sql/323,
//     F16.24: legge tutti i modelli e scrive le bozze, l'attivo resta fisso).
//  4. Titolare: nuova versione attivata, il preventivo già fatto NON cambia;
//     rigenerando, avviso della versione diversa.
//  5. Soluzione 2 aperta (390 px): le voci vanno lì; offerta a corpo
//     comprensiva: componenti a costo 0 con la nota.
// Con GENERA_SENZA_SQL=1 (dopo il ROLLBACK di sql/320): editor identico al
// sito di prima per Acquisti e titolare, nessun bottone.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node genera-voci-modello.spec.js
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
const CARTELLA_OUT = CONF.GENERA_RISULTATI || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-genera-voci-modello');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/320';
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
// file sql/NN sulla copia (come l'editor SQL: utente postgres)
function psqlFile(file) {
  const r = spawnSync('bash', ['-c', 'docker exec -i "$1" psql -U postgres -d "$2" -X -q -v ON_ERROR_STOP=1 < "$3"', '_', CONTAINER, CONF.SMOKE_DB_NAME || 'postgres', file],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error(path.basename(file) + ': ' + (r.stderr || r.stdout).trim().slice(0, 300));
}
const F311 = path.join(REPO, 'sql', '311-soluzioni-alternative-preventivo');
function psqlAdmin(sql) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}




// ── Prova F16.21 (sql/320) ─────────────────────────────────────────────
const SENZA_SQL = CONF.GENERA_SENZA_SQL === '1';
const NOTA = 'PROVA sql/320';
const SITO_PRIMA = CONF.GENERA_SITO_PRIMA ? path.resolve(CONF.GENERA_SITO_PRIMA) : null;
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
async function apriGenera(s) {
  await s.page.click('#pgm-bottone');
  await s.page.waitForFunction(() => ge('m-genera-voci-modello') && ge('m-genera-voci-modello').classList.contains('on') && !ge('pgm-elenco').querySelector('.load'), { timeout: 20000 });
  await attendiQuiete(s.stato, 500);
  return s.page.evaluate(() => [...document.querySelectorAll('#pgm-elenco .pgm-luogo')].map(l => ({
    gruppo: l.querySelector('div').innerText.replace(/\s+/g, ' ').trim(),
    righe: [...l.querySelectorAll('.pgm-riga')].map(r => r.getAttribute('data-tipo') + ':' + r.innerText.replace(/\s+/g, ' ').trim())
  })));
}
async function applica(s) {
  await s.page.click('#pgm-applica');
  await attendiQuiete(s.stato, 600);
}
// voci nel database: descrizione|gruppo|voce sopra|posizione|origine|quantità|calcolata|motivo|costo|soluzione
const vociDb = id => psql(`select coalesce(string_agg(concat_ws('|', descrizione, coalesce(gruppo, '-'), coalesce((select p.descrizione from public.preventivi_voci p where p.id = v.padre_voce_id), '-'),
  coalesce((select ps.codice from public.progetti_tecnici_posizioni ps where ps.id = v.posizione_id), '-'), coalesce(origine, '-'), quantita::numeric(12,2), coalesce(quantita_calcolata::numeric(12,2)::text, '-'), coalesce(quantita_motivo, '-'),
  costo_unitario::numeric(12,2), prezzo_unitario::numeric(12,2), coalesce(soluzione::text, '-')), ';' order by ordinamento, descrizione), '')
  from public.preventivi_voci v where preventivo_id = '${id}'`);
const vociElenco = id => vociDb(id).split(';').filter(Boolean).map(r => r.split('|'));

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  // Il sito di prima serve solo senza sql/320 (confronto dell'editor). Se manca GENERA_SITO_PRIMA si prende il
  // codice dell'ultimo commit (git archive HEAD: il sito prima delle modifiche non ancora salvate), in una
  // cartella temporanea della prova. Per confrontare con un altro punto: GENERA_SITO_PRIMA=<cartella>.
  let sitoPrima = SITO_PRIMA;
  if (SENZA_SQL && !sitoPrima) {
    sitoPrima = path.join(os.tmpdir(), 'toli-genera-sito-prima-' + process.pid);
    fs.mkdirSync(sitoPrima, { recursive: true });
    const ga = spawnSync('bash', ['-c', 'git -C "$1" archive HEAD | tar -x -C "$2"', '_', REPO, sitoPrima], { encoding: 'utf8' });
    if (ga.status !== 0) fermati('git archive del sito di prima: ' + (ga.stderr || '').slice(0, 200));
  }
  if (SENZA_SQL && !fs.existsSync(path.join(sitoPrima, 'index.html'))) fermati('serve GENERA_SITO_PRIMA=<cartella col sito di prima (git archive HEAD)>');
  const con320 = psql("select count(*) from pg_proc where proname = 'modelli_preventivo_generazione_attiva'") === '1';
  const con319 = psql("select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'modelli_preventivo'") === '1';
  const con311 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'preventivi_voci' and column_name = 'soluzione'") === '1';
  if (SENZA_SQL && con320) fermati('GENERA_SENZA_SQL=1 ma sql/320 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con320) fermati('sql/320 non eseguito nel database di prova (o GENERA_SENZA_SQL=1)');
  // sql/311 (soluzioni alternative) non è ancora in produzione: sulla copia la prova lo esegue e alla fine fa il ROLLBACK
  let messo311 = false;
  if (!SENZA_SQL && !con311) {
    if (!fs.existsSync(F311 + '.sql')) fermati('serve anche sql/311 nella copia (soluzioni alternative)');
    psqlFile(F311 + '.sql'); psql("notify pgrst, 'reload schema'"); await attendi(2500);
    messo311 = true;
  }

  const srv = await avviaSito();
  const srvPrima = SENZA_SQL ? await avviaSito(sitoPrima) : null;
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const urlPrima = srvPrima ? 'http://127.0.0.1:' + srvPrima.address().port + '/index.html' : null;
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante');

  const lavPorte = psql("select id from public.lavorazioni where codice = 'porte_rei'");
  const lavEst = psql("select id from public.lavorazioni where codice = 'estintori'");
  const modelliPrima = con319 ? psql("select coalesce(string_agg(id || ':' || stato, ',' order by id), '') from public.modelli_preventivo") : '';
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi where note = '${NOTA}';
    delete from public.progetti_tecnici_posizioni where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo = '${NOTA}');
    delete from public.progetti_tecnici_schede where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo = '${NOTA}');
    delete from public.progetti_tecnici where titolo = '${NOTA}';
    delete from public.clienti where ragione_sociale like '${NOTA}%';
    ${con319 ? `delete from public.modelli_preventivo where nota = '${NOTA}';` : ''}`);
  pulisci();
  const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const cli = uuid(psqlAdmin(`insert into public.clienti (ragione_sociale, citta, stato, rappresentante_id) values ('${NOTA} Cliente', 'Milano', 'attivo', '${rap.id}') returning id`));
  const prog = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato)
    values ('${cli}', '${rap.id}', '${NOTA}', 'porte_rei', 'Prova generazione dai modelli', 'in_preventivazione') returning id`));
  const schedaPorte = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati)
    values ('${prog}', 'porte_rei', 1, '{"tipo_intervento": "fornitura_e_posa", "tipologia": "battente_singolo", "maniglione": "si", "rei": "rei_120"}') returning id`));
  psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati)
    values ('${prog}', 'estintori', 1, '{"tipo_intervento": "fornitura", "numero_installare": 6, "cartellonistica": "si", "carrellati": "no"}')`);
  // la tipologia è un dato della SCHEDA (dal sito non si scrive per
  // posizione): seconda scheda porte a due ante con la sola P-02
  const schedaDoppia = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati)
    values ('${prog}', 'porte_rei', 2, '{"tipo_intervento": "fornitura_e_posa", "tipologia": "battente_doppio", "maniglione": "si", "rei": "rei_120"}') returning id`));
  psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values
    ('${prog}', '${schedaPorte}', 1, 'Ufficio', 1, '{"larghezza": 90, "altezza": 210}'),
    ('${prog}', '${schedaDoppia}', 2, 'Magazzino', 1, '{"larghezza": 160, "altezza": 210}'),
    ('${prog}', '${schedaPorte}', 3, 'Corridoio', 2, '{"larghezza": 90, "altezza": 210}')`);
  const posId = n => psql(`select id from public.progetti_tecnici_posizioni where progetto_tecnico_id = '${prog}' and numero = ${n}`);
  const nuovoPrev = extra => uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi (cliente_id, commerciale_id, rappresentante_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note, data_emissione${extra ? ', soluzioni_titoli' : ''})
    values ('${cli}', '${com.id}', '${rap.id}', '${prog}', 'bozza', 300, 22, '${NOTA}', current_date${extra ? ", '" + extra + "'" : ''}) returning id`));
  const prevA = nuovoPrev(null);
  psqlAdmin(`set session_replication_role = replica; insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
    values ('${prevA}', 'servizio', 'Sopralluogo PROVA320', 'a corpo', 1, 100, 300, 0)`);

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
      // ── Senza sql/320: editor identico al sito di prima ──────────────
      for (const u of [com, tit]) {
        const p0 = await apriSito(browser, urlPrima); sessioni.push(p0);
        await login(p0, u); await apriEditor(p0, prevA);
        const prima = await testo(p0, '#pvd-costi-content');
        await chiudi(p0);
        const a = await apriSito(browser, url); sessioni.push(a);
        await login(a, u); await apriEditor(a, prevA);
        const ora_ = await testo(a, '#pvd-costi-content');
        const bottone = await a.page.evaluate(() => !!ge('pgm-bottone'));
        const richieste = a.stato.rete.filter(x => /modelli_preventivo/.test(x.dove)).map(x => x.status + ' ' + x.dove);
        if (prima !== ora_ || bottone) KO('senza sql/320 (' + u.ruolo + '): ' + JSON.stringify({ uguale: prima === ora_, bottone, prima: prima.slice(0, 300), ora: ora_.slice(0, 300) }));
        else righe.push('senza sql/320: ' + u.ruolo + ' editor identico al sito di prima, nessun bottone (richieste: ' + (richieste.join(', ') || 'nessuna') + ')');
        erroriJs(a, u.ruolo); erroriRete(a, u.ruolo);
        await chiudi(a);
      }
    } else {
      // modelli di partenza (sql/320, in bozza) attivati come dall'editor SQL
      const idPorte = psql(`select id from public.modelli_preventivo where lavorazione_id = ${lavPorte} and nome = 'Porte tagliafuoco: nuova e sostituzione' and stato = 'bozza' order by versione desc limit 1`);
      const idEst = psql(`select id from public.modelli_preventivo where lavorazione_id = ${lavEst} and nome = 'Estintori: fornitura' and stato = 'bozza' order by versione desc limit 1`);
      if (!idPorte || !idEst) fermati('modelli di partenza di sql/320 non trovati in bozza');
      psql(`update public.modelli_preventivo set stato = 'attivo' where id in ('${idPorte}', '${idEst}')`);
      const verPorte = psql(`select versione from public.modelli_preventivo where id = '${idPorte}'`);
      const verEst = psql(`select versione from public.modelli_preventivo where id = '${idEst}'`);
      const versioneAttesa = 'porte_rei v' + verPorte + ' · estintori v' + verEst;

      // ── 1. Acquisti: prima generazione ───────────────────────────────
      const a = await apriSito(browser, url); sessioni.push(a);
      await login(a, com);
      await apriEditor(a, prevA);
      const haBottone = await a.page.evaluate(() => !!ge('pgm-bottone') && ge('pgm-bottone').offsetParent !== null);
      if (!haBottone) KO('1. Acquisti: bottone «🧮 Genera voci dal modello» non visibile');
      const prop1 = await apriGenera(a);
      fs.mkdirSync(CARTELLA_OUT, { recursive: true });
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, 'genera-prima-volta.png'), fullPage: false });
      const conta = (p, tipo) => p.reduce((n, l) => n + l.righe.filter(r => r.startsWith(tipo + ':')).length, 0);
      const gruppiPorte = prop1.filter(l => /P-0[123]/.test(l.gruppo));
      const selettori = prop1.filter(l => l.righe.some(r => /Selettore/.test(r))).map(l => l.gruppo);
      if (gruppiPorte.length !== 3 || selettori.length !== 1 || !/P-02/.test(selettori[0]) || conta(prop1, 'nuova') !== 12)
        KO('1. proposta: ' + JSON.stringify(prop1));
      else righe.push('1. proposta: 3 gruppi porte (P-01, P-02, P-03) + estintori, selettore solo su P-02 (due ante), 12 righe nuove');
      await applica(a);
      const toast1 = await toastTesto(a);
      const editor1 = await a.page.evaluate(() => ({ n: vociPreventivoDati.length, testate: [...document.querySelectorAll('.pvv-gruppo-testa b')].map(b => b.innerText) }));
      // totale e voci nel database invariati prima del salvataggio
      const primaDiSalvare = vociDb(prevA);
      if (primaDiSalvare.split(';').length !== 1) KO('1. prima di 💾 Salva il database è già cambiato: ' + primaDiSalvare);
      if (!(await salva(a))) KO('1. salvataggio non riuscito: ' + await toastTesto(a));
      const v1 = vociElenco(prevA);
      const delGruppo = g => v1.filter(r => r[1].startsWith(g));
      const sel = v1.filter(r => /Selettore/.test(r[0]));
      const manP2 = v1.find(r => /Maniglione/.test(r[0]) && r[3] === 'P-02');
      const versione1 = psql(`select coalesce(modello_versione, '-') from public.preventivi where id = '${prevA}'`);
      const sopralluogo = v1.find(r => r[0] === 'Sopralluogo PROVA320');
      if (v1.filter(r => r[4] === 'modello').length !== 12 || delGruppo('P-01').length !== 3 || delGruppo('P-02').length !== 4 || delGruppo('P-03').length !== 3 ||
          sel.length !== 1 || sel[0][3] !== 'P-02' || sel[0][2] !== 'Porta tagliafuoco' || !manP2 || manP2[5] !== '2.00' || manP2[2] !== 'Porta tagliafuoco' ||
          versione1 !== versioneAttesa || !sopralluogo || sopralluogo[4] !== '-' || sopralluogo[8] !== '100.00')
        KO('1. dopo il salvataggio: ' + JSON.stringify({ v1, versione1, versioneAttesa, toast1, editor1 }));
      else righe.push('1. applicato e salvato: 12 voci origine modello in 4 gruppi (P-01 3, P-02 4, P-03 3, estintori 2), selettore sotto la porta solo in P-02, maniglione P-02 quantità 2 (due ante), costo 0 e prezzo da scrivere, modello_versione «' + versione1 + '», voce a mano invariata (' + toast1 + ')');

      // ── 2. Correzioni manuali: costo della porta P-01, quantità del maniglione P-03 con motivo
      const iPortaP1 = await a.page.evaluate(id => vociPreventivoDati.findIndex(v => v.posizione_id === id && v.descrizione === 'Porta tagliafuoco'), posId(1));
      const iManP3 = await a.page.evaluate(id => vociPreventivoDati.findIndex(v => v.posizione_id === id && v.descrizione === 'Maniglione antipanico'), posId(3));
      await a.page.evaluate((i, j) => {
        const c = ge('pvv-voce-' + i).querySelector('input.pvv-costo'); c.value = '450'; c.dispatchEvent(new Event('input', { bubbles: true }));
        const q = ge('pvv-voce-' + j).querySelector('input.pvv-quantita'); q.value = '5'; q.dispatchEvent(new Event('input', { bubbles: true })); q.dispatchEvent(new Event('blur'));
      }, iPortaP1, iManP3);
      await attendi(300);
      await a.page.evaluate(j => { const s = ge('pvv-voce-' + j).querySelector('.pvv-motivo-quantita'); s.value = 'sfrido_posa'; s.dispatchEvent(new Event('change')); }, iManP3);
      await salva(a);
      // la scheda cambia: P-01 da 1 a 2 porte, P-03 da 2 a 3 porte
      psqlAdmin(`set session_replication_role = replica; update public.progetti_tecnici_posizioni set quantita = 2 where id = '${posId(1)}';
        update public.progetti_tecnici_posizioni set quantita = 3 where id = '${posId(3)}'`);
      await apriEditor(a, prevA);
      const prop2 = await apriGenera(a);
      const tipi = (g, d) => ((prop2.find(l => l.gruppo.includes(g)) || { righe: [] }).righe.find(r => r.includes(d)) || '').split(':')[0];
      const corr = (prop2.find(l => l.gruppo.includes('P-03')) || { righe: [] }).righe.find(r => r.includes('Maniglione')) || '';
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, 'genera-differenze.png') });
      if (tipi('P-01', 'Porta tagliafuoco') !== 'quantita' || tipi('P-01', 'Posa') !== 'quantita' || tipi('P-03', 'Maniglione') !== 'quantita_corretta' ||
          tipi('P-02', 'Selettore') !== 'uguale' || !/correzione 5/.test(corr) || !/Sfrido/.test(corr) || conta(prop2, 'nuova') !== 0)
        KO('2. differenze dopo la modifica della scheda: ' + JSON.stringify(prop2));
      else righe.push('2. differenze riga per riga: P-01 porta e posa «quantità calcolata 1 → 2», P-03 maniglione «⚠️ la riga del modello è cambiata: la tua correzione 5 (Sfrido) resta», P-02 uguale, nessuna voce nuova');
      await applica(a);
      await salva(a);
      const v2 = vociElenco(prevA);
      const portaP1 = v2.find(r => r[0] === 'Porta tagliafuoco' && r[3] === 'P-01');
      const manP3 = v2.find(r => r[0] === 'Maniglione antipanico' && r[3] === 'P-03');
      if (!portaP1 || portaP1[5] !== '2.00' || portaP1[6] !== '2.00' || portaP1[8] !== '450.00' ||
          !manP3 || manP3[5] !== '5.00' || manP3[6] !== '3.00' || manP3[7] !== 'sfrido_posa')
        KO('2. dopo «Applica»: ' + JSON.stringify({ portaP1, manP3 }));
      else righe.push('2. porta P-01 quantità 2 con il costo corretto a mano 450 € che RESTA; maniglione P-03 quantità 5 (correzione con motivo) che resta, calcolata 3');
      // nessuna differenza
      const prop3 = await apriGenera(a);
      const nessuna = await testo(a, '#pgm-elenco');
      const appDis = await a.page.evaluate(() => ge('pgm-applica').disabled);
      if (!/Nessuna differenza/.test(nessuna) || !appDis || conta(prop3, 'quantita') + conta(prop3, 'nuova') !== 0) KO('2b. rigenerando senza modifiche: ' + JSON.stringify(prop3).slice(0, 400));
      else righe.push('2b. rigenerando senza modifiche: «Nessuna differenza», Applica spento');
      await a.page.evaluate(() => closeM('m-genera-voci-modello'));
      // 2c. voce generata rinominata a mano: nessun doppione spuntato
      const iPosaP1 = await a.page.evaluate(id => vociPreventivoDati.findIndex(v => v.posizione_id === id && /^Posa in opera/.test(v.descrizione)), posId(1));
      await a.page.evaluate(i => { const el = [...ge('pvv-voce-' + i).querySelectorAll('input')].find(x => /Fornitura porta/.test(x.placeholder || '')); el.value = 'Posa porta ufficio PROVA320'; el.dispatchEvent(new Event('input', { bubbles: true })); }, iPosaP1);
      await salva(a);
      const prop2c = await apriGenera(a);
      const p1 = (prop2c.find(l => l.gruppo.includes('P-01')) || { righe: [] }).righe;
      const scelteP1 = await a.page.evaluate(() => { const l = [...document.querySelectorAll('.pgm-luogo')].find(x => /P-01/.test(x.innerText)); return [...l.querySelectorAll('.pgm-scelta')].filter(c => c.checked).length; });
      if (p1.some(r => r.startsWith('nuova:')) || !p1.some(r => /descrizione cambiata a mano.*Posa porta ufficio PROVA320/.test(r)) || scelteP1 !== 0 || /Posa porta ufficio/.test(vociDb(prevA)) === false)
        KO('2c. voce rinominata: ' + JSON.stringify({ p1, scelteP1 }));
      else righe.push('2c. posa P-01 rinominata a mano «Posa porta ufficio PROVA320»: rigenerando è «stessa riga, descrizione cambiata a mano» (uguale), nessuna voce nuova né doppione spuntato');
      await a.page.evaluate(() => closeM('m-genera-voci-modello'));

      // ── 3. Acquisti da console: legge solo i modelli attivi, non scrive
      // F16.24 (sql/323): Acquisti legge tutti i modelli e scrive le BOZZE (la bozza di prova si cancella subito);
      // il modello attivo resta intoccabile (modifica 0 righe)
      const con323 = psql("select count(*) from pg_proc where proname = 'modelli_preventivo_acquisti_attiva'") === '1';
      const cons = await a.page.evaluate(async (l, id) => {
        const r = await db.from('modelli_preventivo').select('id, stato');
        const ins = await db.from('modelli_preventivo').insert({ lavorazione_id: Number(l), righe: [] }).select('id');
        if (!ins.error && ins.data && ins.data[0]) await db.from('modelli_preventivo').delete().eq('id', ins.data[0].id);
        const upd = await db.from('modelli_preventivo').update({ nota: 'x' }).eq('id', id).select('id');
        return { stati: (r.data || []).map(x => x.stato), ins: ins.error ? ins.error.code : 'inserito', upd: upd.error ? upd.error.code : (upd.data || []).length };
      }, lavPorte, idPorte);
      const attivi = cons.stati.filter(x => x === 'attivo').length;
      if (attivi !== 2 || (!con323 && (cons.stati.length !== 2 || cons.ins !== '42501')) || (con323 && cons.ins !== 'inserito') || !(cons.upd === 0 || cons.upd === '42501'))
        KO('3. Acquisti da console: ' + JSON.stringify(cons));
      else righe.push(con323 ? '3. Acquisti da console (sql/323): legge tutti i modelli (' + cons.stati.length + ', 2 attivi), scrive una bozza (cancellata subito), modifica del modello attivo 0 righe'
        : '3. Acquisti da console: legge solo i 2 modelli attivi, inserimento 42501, modifica 0 righe');
      erroriJs(a, 'commerciale'); erroriRete(a, 'commerciale', x => x.dove === '/modelli_preventivo' && x.status === 403); // 42501 voluto (prova 3)
      await chiudi(a);

      // ── 4. Titolare: nuova versione del modello delle porte attivata
      const fotoA = vociDb(prevA);
      const t = await apriSito(browser, url); sessioni.push(t);
      await login(t, tit);
      const nv = await t.page.evaluate(async (id, nota) => {
        const { data: m } = await db.from('modelli_preventivo').select('*').eq('id', id).single();
        const righe = m.righe.map(r => r.sottocomponente === 'Selettore di chiusura delle ante' ? Object.assign({}, r, { formula: 'quantita * 2' }) : r);
        const ins = await db.from('modelli_preventivo').insert({ lavorazione_id: m.lavorazione_id, nome: m.nome, nota: nota, righe: righe }).select('id, versione').single();
        if (ins.error) return { errore: ins.error.message };
        const att = await db.from('modelli_preventivo').update({ stato: 'attivo' }).eq('id', ins.data.id);
        return { versione: ins.data.versione, errore: att.error && att.error.message };
      }, idPorte, NOTA);
      const dopoA = vociDb(prevA);
      const versioneDopo = psql(`select coalesce(modello_versione, '-') from public.preventivi where id = '${prevA}'`);
      if (nv.errore || fotoA !== dopoA || versioneDopo !== versioneAttesa) KO('4. nuova versione attivata: ' + JSON.stringify({ nv, uguali: fotoA === dopoA, versioneDopo }));
      else righe.push('4. titolare attiva la versione ' + nv.versione + ' delle porte (selettore × 2): voci del preventivo già fatto IDENTICHE e modello_versione resta «' + versioneDopo + '»');
      // estintori da installare 0 (la quantità di una posizione è sempre > 0): le voci generate si propongono «➖ togli» non spuntate
      const estZero = n => psqlAdmin(`set session_replication_role = replica; update public.progetti_tecnici_schede set dati = jsonb_set(dati, '{numero_installare}', '${n}') where progetto_tecnico_id = '${prog}' and famiglia = 'estintori'`);
      estZero(0);
      await apriEditor(t, prevA);
      const prop4 = await apriGenera(t);
      const p3 = (prop4.find(l => l.gruppo.includes('Estintori')) || { righe: [] }).righe;
      const scelteP3 = await t.page.evaluate(() => { const l = [...document.querySelectorAll('.pgm-luogo')].find(x => /Estintori/.test(x.querySelector('div').innerText)); return l ? [...l.querySelectorAll('.pgm-scelta')].filter(c => c.checked).length : -1; });
      if (p3.length !== 2 || p3.some(r => !r.startsWith('togli:') || !/quantità calcolata ora è 0/.test(r)) || scelteP3 !== 0) KO('4a. quantità 0: ' + JSON.stringify({ p3, scelteP3 }));
      else righe.push('4a. estintori da installare 0: le 2 voci generate proposte «➖ togli» (la quantità calcolata ora è 0), non spuntate');
      const testa4 = await testo(t, '#pgm-testa');
      const sel4 = (prop4.find(l => l.gruppo.includes('P-02')) || { righe: [] }).righe.find(r => r.includes('Selettore')) || '';
      if (!/è stato fatto con/.test(testa4) || !new RegExp('porte_rei v' + nv.versione).test(testa4) || !/^quantita:.*1 → 2/.test(sel4)) KO('4b. rigenerando con la versione nuova: ' + JSON.stringify({ testa4, sel4 }));
      else righe.push('4b. rigenerando: avviso «fatto con ' + versioneAttesa + ', oggi porte_rei v' + nv.versione + '» e il selettore P-02 proposto 1 → 2 (non applicato: il preventivo resta com\'era)');
      await t.page.evaluate(() => closeM('m-genera-voci-modello'));
      if (vociDb(prevA) !== fotoA) KO('4c. chiudendo senza applicare il preventivo è cambiato');
      estZero(6);
      erroriJs(t, 'titolare'); erroriRete(t, 'titolare');
      await chiudi(t);

      // ── 5. Soluzioni alternative e offerta a corpo comprensiva ────────
      const prevB = nuovoPrev('{"1": "REI 60", "2": "REI 120"}');
      psqlAdmin(`set session_replication_role = replica; insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento, soluzione)
        values ('${prevB}', 'materiale', 'Porta REI 60 PROVA320', 'pz', 4, 300, 500, 0, 1), ('${prevB}', 'materiale', 'Porta REI 120 PROVA320', 'pz', 4, 400, 650, 1, 2)`);
      const b = await apriSito(browser, url); sessioni.push(b);
      await b.page.setViewport({ width: 390, height: 860 });
      await login(b, com);
      await apriEditor(b, prevB);
      await b.page.evaluate(() => scegliSoluzionePreventivo(2));
      await attendiQuiete(b.stato, 600);
      await apriGenera(b);
      await b.page.screenshot({ path: path.join(CARTELLA_OUT, 'genera-390px.png') });
      await applica(b);
      await salva(b);
      const vb0 = vociElenco(prevB);
      const generate = vb0.filter(r => r[4] === 'modello');
      if (!generate.length || generate.some(r => r[10] !== '2') || vb0.find(r => r[0] === 'Porta REI 60 PROVA320')[10] !== '1')
        KO('5. soluzioni: ' + JSON.stringify(vb0));
      else righe.push('5. soluzione 2 aperta (390 px): ' + generate.length + ' voci generate tutte nella soluzione 2, soluzione 1 intatta');
      // un prezzo sul maniglione generato di P-02 e una voce A MANO sotto la porta di P-02
      psqlAdmin(`set session_replication_role = replica;
        update public.preventivi_voci set prezzo_unitario = 50, costo_unitario = 30 where preventivo_id = '${prevB}' and posizione_id = '${posId(2)}' and descrizione = 'Maniglione antipanico';
        insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento, soluzione, posizione_id, gruppo, padre_voce_id)
          select '${prevB}', 'materiale', 'Guarnizione a mano PROVA320', 'pz', 1, 20, 40, 99, 2, '${posId(2)}', gruppo, id from public.preventivi_voci
           where preventivo_id = '${prevB}' and posizione_id = '${posId(2)}' and descrizione = 'Porta tagliafuoco'`);
      await apriEditor(b, prevB);
      await b.page.evaluate(() => scegliSoluzionePreventivo(2));
      await attendiQuiete(b.stato, 600);
      await apriGenera(b);
      await b.page.evaluate(() => { const l = [...document.querySelectorAll('.pgm-luogo')].find(x => /P-02/.test(x.innerText)); const cc = l.querySelector('.pgm-compreso'); cc.checked = true; cc.dispatchEvent(new Event('change')); });
      await applica(b);
      const toast5 = await toastTesto(b);
      await salva(b);
      const vb = vociElenco(prevB);
      const p2figli = vb.filter(r => r[4] === 'modello' && r[3] === 'P-02' && r[2] !== '-');
      const aMano = vb.find(r => r[0] === 'Guarnizione a mano PROVA320');
      if (p2figli.length !== 2 || p2figli.some(r => r[8] !== '0.00' || r[9] !== '0.00' || !/compreso nel prezzo a corpo/.test(r[0])) ||
          !aMano || aMano[8] !== '20.00' || aMano[9] !== '40.00' || !/messo a 0/.test(toast5))
        KO('5b. offerta comprensiva: ' + JSON.stringify({ vb, toast5 }));
      else righe.push('5b. P-02 «📦 offerta a corpo comprensiva»: maniglione (aveva 50 €) e selettore del modello a costo 0 e prezzo 0 con «(compreso nel prezzo a corpo)», la voce scritta a mano sotto la porta resta 20 / 40 € (' + toast5 + ')');

      // ── 6. «Applica» poi «Annulla»: modello_versione non si scrive ──────
      const prevC = nuovoPrev(null);
      psqlAdmin(`set session_replication_role = replica; insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
        values ('${prevC}', 'servizio', 'Sopralluogo C PROVA320', 'a corpo', 1, 100, 300, 0)`);
      await apriEditor(b, prevC);
      await apriGenera(b);
      await applica(b);
      const conVers = await b.page.evaluate(() => STRUTTURA_PREV.modello_versione);
      await b.page.evaluate(() => annullaUltimaModificaPreventivo());
      await attendiQuiete(b.stato, 400);
      const dopoAnnulla = await b.page.evaluate(() => STRUTTURA_PREV.modello_versione);
      await salva(b);
      const versC = psql(`select coalesce(modello_versione, '-') from public.preventivi where id = '${prevC}'`);
      const vc = vociElenco(prevC);
      if (!conVers || dopoAnnulla || versC !== '-' || vc.length !== 1) KO('6. Applica e Annulla: ' + JSON.stringify({ conVers, dopoAnnulla, versC, vc }));
      else righe.push('6. «Applica» poi «↶ Annulla» e 💾 Salva: nessuna voce del modello e modello_versione resta vuota nel database (nel riquadro torna quella di prima)');
      erroriJs(b, 'commerciale 390'); erroriRete(b, 'commerciale 390');
      await chiudi(b);
    }
  } catch (e) {
    KO('ECCEZIONE: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close(); if (srvPrima) srvPrima.close();
    if (sitoPrima && !SITO_PRIMA) { try { fs.rmSync(sitoPrima, { recursive: true, force: true }); } catch (e) { /* resta nella cartella temporanea */ } }
    try {
      pulisci();
      if (con319) {
        // modelli: rimessi come prima della prova (attivati qui = di nuovo bozza non si può: si tolgono le versioni nuove e si rimette lo stato)
        psqlAdmin(`set session_replication_role = replica; delete from public.modelli_preventivo where nota = '${NOTA}';
          ${modelliPrima.split(',').filter(Boolean).map(x => { const [id, st] = x.split(':'); return `update public.modelli_preventivo set stato = '${st}', attivato_da = null, attivato_da_nome = null, attivato_il = null, ritirato_il = null where id = '${id}';`; }).join('\n')}`);
      }
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  if (messo311) {
    try { psqlFile(F311 + '-ROLLBACK.sql'); psql("notify pgrst, 'reload schema'"); righe.unshift('sql/311 eseguito sulla copia per la prova e tolto alla fine (ROLLBACK)'); }
    catch (e) { KO('ROLLBACK di sql/311 sulla copia: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
