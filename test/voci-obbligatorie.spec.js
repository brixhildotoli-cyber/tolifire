#!/usr/bin/env node
// F16.16 (js/157, sql/317): voci obbligatorie del preventivo, SOLO AVVISI.
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>) e il
// sito di prima in VOCI_SITO_PRIMA (git archive HEAD).
//  1. Acquisti: preventivo porte REI con posa e sostituzione, senza
//     trasporto né dichiarazione: riquadro giallo con le 5 voci che mancano;
//     editor (fuori dal riquadro) e PDF identici al sito di prima.
//  2. «➕ Aggiungi la voce» del trasporto: voce a corpo, prezzo 0; salvata.
//  3. PDF: avviso con le voci che mancano (OK = PDF fatto); invio con
//     Annulla sull'avviso = non inviato.
//  4. Elimina della voce obbligatoria: un solo messaggio con l'avviso, la
//     voce si elimina e si salva (nessun blocco); quantità 0: avviso in basso,
//     si salva.
//  5. Acquisti da console: regole e voci tolte rifiutate (42501); le voci del
//     preventivo si cancellano come prima.
//  6. Titolare: «🚫 Non serve…» con il motivo, «↩ Rimetti»; Impostazioni:
//     regola non attiva / riattivata.
//  7. Segreteria: bottone nel Catalogo, elenco in sola lettura. Tecnico da
//     console: 0 regole.
// Con VOCI_OBBL_SENZA_SQL=1 (dopo il ROLLBACK di sql/317): editor e PDF
// identici al sito di prima, nessun errore (solo il 404 di
// voci_obbligatorie_attive), invio senza avvisi nuovi. Dati di prova tolti.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... VOCI_SITO_PRIMA=... node voci-obbligatorie.spec.js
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
const CARTELLA_OUT = CONF.VOCI_RISULTATI || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-voci-obbligatorie');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/317';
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




// ── Prova F16.16 (sql/317) ─────────────────────────────────────────────
const SENZA_SQL = CONF.VOCI_OBBL_SENZA_SQL === '1';
const NOTA = 'PROVA sql/317';
const SITO_PRIMA = CONF.VOCI_SITO_PRIMA ? path.resolve(CONF.VOCI_SITO_PRIMA) : null;
const DOWNLOAD = path.join(CARTELLA_OUT, 'download');
const testo = (s, sel) => s.page.evaluate(q => { const b = document.querySelector(q); return b ? b.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
const toastTesto = s => s.page.evaluate(() => (ge('toast') || {}).textContent || '');
function attendiDownload(cartella, prima, ms) {
  return new Promise((ok, ko) => {
    const t0 = Date.now();
    const giro = () => {
      const nuovi = fs.readdirSync(cartella).filter(f => f.endsWith('.pdf') && !prima.includes(f));
      if (nuovi.length) return setTimeout(() => ok(nuovi[0]), 500);
      if (Date.now() - t0 > ms) return ko(new Error('nessun PDF scaricato'));
      setTimeout(giro, 200);
    };
    giro();
  });
}
const testoPdf = buf => buf.toString('latin1').replace(/\\/g, '');
function contenutoPdf(t) {
  return t.split(/\r?\n/).filter(r => !/CreationDate|ModDate|^\/ID |Preventivo_\d+_Toli_Fire_\d+/.test(r))
    .map(r => r.replace(/generato il \d\d\/\d\d\/\d{4}, \d\d:\d\d:\d\d/, 'generato il <data>')).join('\n');
}
async function generaPdf(s) {
  const prima = fs.readdirSync(DOWNLOAD);
  await s.page.evaluate(() => { const b = [...document.querySelectorAll('#pvd-costi-content button')].find(x => /generaPreventivoClientePDF/.test(x.getAttribute('onclick') || '')); b.click(); });
  const nome = await attendiDownload(DOWNLOAD, prima, 30000);
  await attendiQuiete(s.stato, 800);
  return path.join(DOWNLOAD, nome);
}
async function apriEditor(s, preventivoId) {
  await s.page.evaluate(async id => { await openPreventivoDetail(id); }, preventivoId);
  await attendiQuiete(s.stato, 1200);
  await s.page.evaluate(() => { const t = [...document.querySelectorAll('#pg-preventivo-detail .tab')].find(x => /pvd-costi/.test(x.getAttribute('onclick') || '')); if (t) t.click(); });
  await s.page.waitForSelector('#pvv-totale-vendita', { timeout: 20000 });
  await attendiQuiete(s.stato, 1200);
}
const salva = async s => { const ok = await s.page.evaluate(async () => await salvaVociPreventivo()); await attendiQuiete(s.stato, 1200); return ok; };
async function scriviQuantita(s, indice, valore) {
  await s.page.evaluate((i, x) => {
    const el = ge('pvv-voce-' + i).querySelector('input.pvv-quantita');
    el.value = x;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('blur'));
  }, indice, valore);
  await attendi(500);
}
// testo dell'editor SENZA il riquadro e i segni delle voci obbligatorie
const editorSenzaObbl = s => s.page.evaluate(() => {
  const b = document.querySelector('#pvd-costi-content').cloneNode(true);
  b.querySelectorAll('#pvv-voci-obbl, .vob-segno, #pvv-senza-modello').forEach(x => x.remove());
  document.body.appendChild(b); b.style.position = 'absolute'; b.style.left = '-5000px';
  const t = b.innerText.replace(/\s+/g, ' ').trim(); b.remove(); return t;
});
const vociDb = id => psql(`select coalesce(string_agg(descrizione || ':' || quantita::numeric(12,0) || ':' || prezzo_unitario::numeric(12,2), ',' order by ordinamento), '') from public.preventivi_voci where preventivo_id = '${id}'`);
const bottoneRiquadro = (s, testoBottone, voce) => s.page.evaluate((t, d) => {
  const r = [...document.querySelectorAll('#pvv-voci-obbl .vob-riga')].find(x => x.innerText.includes(d));
  const b = r && [...r.querySelectorAll('button')].find(x => x.innerText.includes(t));
  if (!b) return false; b.click(); return true;
}, testoBottone, voce);
const righeRiquadro = s => s.page.evaluate(() => [...document.querySelectorAll('#pvv-voci-obbl .vob-riga b')].map(x => x.innerText.trim()));

(async () => {
  fs.mkdirSync(DOWNLOAD, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  if (!SITO_PRIMA || !fs.existsSync(path.join(SITO_PRIMA, 'index.html'))) fermati('serve VOCI_SITO_PRIMA=<cartella col sito di prima (git archive HEAD)>');
  const con317 = psql("select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'voci_obbligatorie'") === '1';
  if (SENZA_SQL && con317) fermati('VOCI_OBBL_SENZA_SQL=1 ma sql/317 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con317) fermati('sql/317 non eseguito nel database di prova (o VOCI_OBBL_SENZA_SQL=1)');

  const srv = await avviaSito();
  const srvPrima = await avviaSito(SITO_PRIMA);
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const urlPrima = 'http://127.0.0.1:' + srvPrima.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante'), seg = primo('segreteria'), tec = primo('tecnico');

  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    ${con317 ? `delete from public.voci_obbligatorie_escluse where preventivo_id in (select id from public.preventivi where note = '${NOTA}');` : ''}
    delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi where note = '${NOTA}';
    delete from public.progetti_tecnici_schede where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo = '${NOTA}');
    delete from public.progetti_tecnici where titolo = '${NOTA}';
    delete from public.clienti where ragione_sociale like '${NOTA}%';`);
  pulisci();
  const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const cli = uuid(psqlAdmin(`insert into public.clienti (ragione_sociale, citta, stato, rappresentante_id) values ('${NOTA} Cliente', 'Milano', 'attivo', '${rap.id}') returning id`));
  const prog = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato)
    values ('${cli}', '${rap.id}', '${NOTA}', 'Porte REI / tagliafuoco', 'Prova voci obbligatorie', 'in_preventivazione') returning id`));
  psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati) values ('${prog}', 'porte_rei', 1, '{"tipo_intervento":"sostituzione"}')`);
  const prev = uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi (cliente_id, commerciale_id, rappresentante_id, progetto_tecnico_id, tipo, stato, totale_imponibile, iva_perc, note, data_emissione)
    values ('${cli}', '${com.id}', '${rap.id}', '${prog}', 'fornitura_e_posa', 'bozza', 1600, 22, '${NOTA}', current_date) returning id`));
  psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento) values
    ('${prev}', 'materiale', 'Porta REI 120 PROVA317', 'pz', 2, 400, 700, 0),
    ('${prev}', 'manodopera', 'Posa in opera porte PROVA317', 'pz', 2, 60, 100, 1)`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi) => {
    // i controlli «_attive/_attivo» degli SQL non eseguiti nella copia (404)
    // e la relazione preventivi_condizioni_diverse -> preventivi, che manca
    // nelle copie fatte con pg_dump/pg_restore (vincolo non ricreato)
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[eo]$/.test(x.dove)) &&
      !(x.dove === '/preventivi_condizioni_diverse' && /relationship/.test(x.msg)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  try {
    // ── Sito di prima: editor e PDF di riferimento ───────────────────
    const p0 = await apriSito(browser, urlPrima); sessioni.push(p0);
    await login(p0, com);
    await apriEditor(p0, prev);
    const paginaPrima = await testo(p0, '#pvd-costi-content');
    const pdfPrima = contenutoPdf(testoPdf(fs.readFileSync(await generaPdf(p0))));
    erroriJs(p0, 'sito di prima');
    await chiudi(p0);
    righe.push('riferimento: sito di prima (git HEAD), Acquisti, editor e PDF di un preventivo porte REI con 2 voci');

    if (SENZA_SQL) {
      const a = await apriSito(browser, url); sessioni.push(a);
      await login(a, com);
      await apriEditor(a, prev);
      const pagina = await testo(a, '#pvd-costi-content');
      const nuovi = await a.page.evaluate(() => document.querySelectorAll('#pvv-voci-obbl, .vob-segno').length);
      if (pagina !== paginaPrima || nuovi) KO('senza: editor diverso da prima: ' + JSON.stringify({ uguale: pagina === paginaPrima, nuovi }));
      else righe.push('Acquisti senza sql/317: editor identico a prima (stesso testo), nessun riquadro né segno');
      const d0 = a.stato.dialoghi.length;
      const pdf = contenutoPdf(testoPdf(fs.readFileSync(await generaPdf(a))));
      if (pdf !== pdfPrima) KO('senza: PDF diverso da prima'); else righe.push('senza sql/317: PDF identico a prima');
      if (a.stato.dialoghi.slice(d0).some(d => /obbligatori/.test(d))) KO('senza: avviso delle voci obbligatorie comparso');
      // Elimina come prima: la domanda di sempre
      const d1 = a.stato.dialoghi.length;
      await a.page.evaluate(() => eliminaVocePreventivo(vociPreventivoDati[1].id));
      const dd = a.stato.dialoghi.slice(d1);
      if (dd.length !== 1 || !/Eliminare questa voce dal preventivo\?/.test(dd[0])) KO('senza: Elimina diverso da prima: ' + JSON.stringify(dd));
      else righe.push('senza sql/317: Elimina con la domanda di sempre');
      await a.page.evaluate(() => annullaUltimaModificaPreventivo());
      erroriJs(a, 'Acquisti senza sql/317');
      erroriRete(a, 'Acquisti senza sql/317');
      const rpc = a.stato.rete.filter(x => /voci_obbligatorie/.test(x.dove));
      righe.push('senza sql/317: richieste in errore solo ' + JSON.stringify(rpc.map(x => x.status + ' ' + x.dove)));
      if (rpc.length > 1) KO('senza: più di una richiesta per sapere se c\'è sql/317');
      await chiudi(a);
    } else {
      // 1. Acquisti: riquadro con le voci che mancano
      const a = await apriSito(browser, url); sessioni.push(a);
      await login(a, com);
      await apriEditor(a, prev);
      const mancano = await righeRiquadro(a);
      const attese = ['Trasporto', 'Trasferta', 'Documentazione', 'Smaltimento', 'Oneri della sicurezza'];
      if (attese.some(x => !mancano.some(m => m.includes(x))) || mancano.length !== 5) KO('1. riquadro: ' + JSON.stringify(mancano));
      else righe.push('1. Acquisti: riquadro giallo «Voci obbligatorie: ne mancano 5» (' + mancano.join(', ') + ')');
      const nonServe = await a.page.evaluate(() => [...document.querySelectorAll('#pvv-voci-obbl button')].some(b => /Non serve/.test(b.innerText)));
      if (nonServe) KO('1. Acquisti vede «Non serve…» (solo titolare)');
      const pagina = await editorSenzaObbl(a);
      if (pagina !== paginaPrima) KO('1. editor (fuori dal riquadro) diverso dal sito di prima');
      else righe.push('1. editor fuori dal riquadro identico al sito di prima (totali e voci)');
      // PDF con avviso accettato: identico
      const d0 = a.stato.dialoghi.length;
      const pdf = contenutoPdf(testoPdf(fs.readFileSync(await generaPdf(a))));
      const avvisoPdf = a.stato.dialoghi.slice(d0).find(d => /mancano voci obbligatorie/.test(d)) || '';
      if (!/Trasporto/.test(avvisoPdf) || !/OK = genero il PDF lo stesso/.test(avvisoPdf)) KO('1. avviso prima del PDF: ' + JSON.stringify(a.stato.dialoghi.slice(d0)));
      if (pdf !== pdfPrima) KO('1. PDF diverso dal sito di prima'); else righe.push('1. PDF: avviso «mancano voci obbligatorie» (OK = PDF), PDF identico al sito di prima');

      // 2. «➕ Aggiungi la voce» del trasporto
      if (!(await bottoneRiquadro(a, 'Aggiungi la voce', 'Trasporto del materiale'))) KO('2. bottone Aggiungi del trasporto non trovato');
      await attendi(400);
      const nuova = await a.page.evaluate(() => { const v = vociPreventivoDati[vociPreventivoDati.length - 1]; return [v.descrizione, v.categoria, v.unita_misura, v.quantita, v.prezzo_unitario].join('|'); });
      if (nuova !== 'Trasporto del materiale in cantiere|trasporto|a corpo|1|0') KO('2. voce aggiunta: ' + nuova);
      const dopoAgg = await righeRiquadro(a);
      if (dopoAgg.some(x => /Trasporto/.test(x)) || dopoAgg.length !== 4) KO('2. riquadro dopo l\'aggiunta: ' + JSON.stringify(dopoAgg));
      const segni = await a.page.evaluate(() => [...document.querySelectorAll('.vob-segno')].map(x => x.innerText));
      if (!segni.some(x => /Trasporto/.test(x))) KO('2. segno 📌 sulla voce del trasporto: ' + JSON.stringify(segni));
      await a.page.evaluate(i => { const el = ge('pvv-voce-' + i).querySelector('input.pvv-prezzo'); el.value = '0'; }, 2);
      if (!(await salva(a))) KO('2. salvataggio');
      const v2 = vociDb(prev);
      if (!/Trasporto del materiale in cantiere:1:0\.00/.test(v2)) KO('2. voce nel database: ' + v2);
      else righe.push('2. «➕ Aggiungi la voce»: voce «Trasporto del materiale in cantiere» a corpo, prezzo 0, segno 📌, salvata (riquadro a 4)');

      // 3. invio: Annulla sull'avviso = non inviato
      a.stato.rifiutaConfirm = true;
      const d1 = a.stato.dialoghi.length;
      await a.page.evaluate(async () => { await inviaPdfClienteATitolareERappresentante(); });
      await attendiQuiete(a.stato, 800);
      a.stato.rifiutaConfirm = false;
      const dlg = a.stato.dialoghi.slice(d1);
      const inviato = psql(`select coalesce(inviato_a_titolare_il::text, '-') from public.preventivi where id = '${prev}'`);
      if (dlg.length !== 1 || !/mancano voci obbligatorie/.test(dlg[0]) || !/OK = invio lo stesso/.test(dlg[0]) || inviato !== '-') KO('3. invio: ' + JSON.stringify({ dlg, inviato }));
      else righe.push('3. invio: avviso «OK = invio lo stesso, Annulla = torno a completarlo»; con Annulla non parte');

      // 4. Elimina della voce obbligatoria: un solo messaggio, si elimina
      const d2 = a.stato.dialoghi.length;
      await a.page.evaluate(() => { const v = vociPreventivoDati.find(x => /Trasporto/.test(x.descrizione)); eliminaVocePreventivo(v.id); });
      const dd = a.stato.dialoghi.slice(d2);
      if (dd.length !== 1 || !/è la voce obbligatoria Trasporto/.test(dd[0])) KO('4. Elimina: ' + JSON.stringify(dd));
      if (!(await salva(a))) KO('4. salvataggio dopo Elimina');
      if (/Trasporto/.test(vociDb(prev))) KO('4. la voce non è stata eliminata');
      else righe.push('4. Elimina della voce obbligatoria: un solo messaggio con l\'avviso, OK = eliminata e salvata');
      // annullo con Annulla nel messaggio: la voce resta
      await bottoneRiquadro(a, 'Aggiungi la voce', 'Trasporto del materiale');
      await attendi(300);
      a.stato.rifiutaConfirm = true;
      const nPrima = await a.page.evaluate(() => vociPreventivoDati.length);
      await a.page.evaluate(() => rimuoviNuovaVocePreventivo(vociPreventivoDati.length - 1));
      a.stato.rifiutaConfirm = false;
      if (await a.page.evaluate(() => vociPreventivoDati.length) !== nPrima) KO('4. Annulla sull\'avviso: la voce nuova è stata tolta');
      await salva(a);
      // quantità 0: avviso in basso, si salva
      const iT = await a.page.evaluate(() => vociPreventivoDati.findIndex(x => /Trasporto/.test(x.descrizione)));
      await scriviQuantita(a, iT, '0');
      const t0 = await toastTesto(a);
      if (!/quantità 0 manca la voce obbligatoria Trasporto/.test(t0)) KO('4. avviso della quantità 0: ' + t0);
      if (!(await salva(a))) KO('4. salvataggio con quantità 0');
      if (!/Trasporto del materiale in cantiere:0:/.test(vociDb(prev))) KO('4. quantità 0 non salvata: ' + vociDb(prev));
      else righe.push('4. quantità 0 sulla voce obbligatoria: avviso in basso «' + t0.slice(0, 70) + '…», salvata con 0');
      const righe0 = await righeRiquadro(a);
      if (!righe0.some(x => /Trasporto/.test(x))) KO('4. con quantità 0 il trasporto torna nel riquadro');
      await scriviQuantita(a, iT, '1');
      await salva(a);

      // 5. Acquisti da console
      const cons = await a.page.evaluate(async (p) => {
        const r1 = await db.from('voci_obbligatorie').update({ attiva: false }).eq('componente', 'trasporto');
        const r2 = await db.from('voci_obbligatorie').insert({ componente: 'trasporto', descrizione: 'Console', riconosci: 'console' });
        const reg = (await db.from('voci_obbligatorie').select('id').eq('componente', 'trasporto')).data[0].id;
        const r3 = await db.from('voci_obbligatorie_escluse').insert({ preventivo_id: p, voce_obbligatoria_id: reg, motivo: 'Da console Acquisti' });
        const r4 = await db.from('voci_obbligatorie').delete().eq('componente', 'trasporto').select('id');
        return [r1.error && r1.error.code, r2.error && r2.error.code, r3.error && r3.error.code, (r4.data || []).length];
      }, prev);
      if (cons.join() !== '42501,42501,42501,0') KO('5. console di Acquisti: ' + JSON.stringify(cons));
      else righe.push('5. Acquisti da console: regola cambiata 42501, nuova 42501, voce tolta 42501, cancellazione 0 righe');
      erroriJs(a, 'Acquisti');
      const reteA = a.stato.rete.filter(x => !(x.status === 403 || x.status === 401) || !/voci_obbligatorie/.test(x.dove));
      a.stato.rete = reteA;
      erroriRete(a, 'Acquisti');
      await chiudi(a);

      // 6. Titolare: «🚫 Non serve…» e «↩ Rimetti», regola non attiva
      const t = await apriSito(browser, url); sessioni.push(t);
      await login(t, tit);
      await apriEditor(t, prev);
      if (!(await bottoneRiquadro(t, 'Non serve', 'Smaltimento'))) KO('6. «Non serve…» del titolare non trovato');
      await attendi(300);
      await t.page.evaluate(() => { ge('mvob-motivo').value = 'ok'; });
      await t.page.evaluate(async () => { await salvaEscludiVoceObbligatoria(); });
      if (!/almeno 5 caratteri/.test(await toastTesto(t))) KO('6. motivo corto accettato');
      await t.page.evaluate(() => { ge('mvob-motivo').value = 'Il cliente tiene le porte vecchie'; });
      await t.page.evaluate(async () => { await salvaEscludiVoceObbligatoria(); });
      await attendiQuiete(t.stato, 800);
      const escl = psql(`select e.motivo || '|' || e.escluso_da_nome from public.voci_obbligatorie_escluse e where e.preventivo_id = '${prev}'`);
      const tolte = await testo(t, '#pvv-voci-obbl .vob-presenti');
      if (!/^Il cliente tiene le porte vecchie\|/.test(escl) || !/Tolta dal titolare: Smaltimento del materiale rimosso/.test(tolte)) KO('6. Non serve: ' + JSON.stringify({ escl, tolte }));
      else righe.push('6. titolare «🚫 Non serve…» sullo smaltimento con il motivo: salvato (' + escl + '), «Tolta dal titolare» nel riquadro');
      // l'avviso del PDF non lo nomina più
      const d3 = t.stato.dialoghi.length;
      await generaPdf(t);
      const avv = t.stato.dialoghi.slice(d3).find(d => /mancano voci obbligatorie/.test(d)) || '';
      if (/Smaltimento/.test(avv) || !/Trasferta/.test(avv)) KO('6. avviso del PDF dopo «Non serve»: ' + avv);
      else righe.push('6. avviso del PDF senza lo smaltimento tolto dal titolare');
      const idEscl = psql(`select id from public.voci_obbligatorie_escluse where preventivo_id = '${prev}' limit 1`);
      await t.page.evaluate(async id => { await rimettiVoceObbligatoria(id); }, idEscl);
      await attendiQuiete(t.stato, 600);
      if (psql(`select count(*) from public.voci_obbligatorie_escluse where preventivo_id = '${prev}'`) !== '0' || !(await righeRiquadro(t)).some(x => /Smaltimento/.test(x))) KO('6. Rimetti');
      else righe.push('6. «↩ Rimetti»: riga tolta, lo smaltimento torna nel riquadro');
      // Impostazioni: regola degli oneri non attiva, poi riattivata
      await t.page.evaluate(async () => { await apriVociObbligatorie(); });
      await attendiQuiete(t.stato, 600);
      const nRegole = await t.page.evaluate(() => document.querySelectorAll('#mvo-elenco .card').length);
      const idOneri = psql(`select id from public.voci_obbligatorie where componente = 'oneri_sicurezza'`);
      await t.page.evaluate(async id => { await cambiaAttivaVoceObbligatoria(id, false); }, idOneri);
      await attendiQuiete(t.stato, 600);
      await t.page.evaluate(() => closeM('m-voci-obbligatorie'));
      await apriEditor(t, prev);
      const senzaOneri = await righeRiquadro(t);
      await t.page.evaluate(async id => { await cambiaAttivaVoceObbligatoria(id, true); }, idOneri);
      if (nRegole !== 11 || senzaOneri.some(x => /Oneri/.test(x)) || psql(`select attiva from public.voci_obbligatorie where id = '${idOneri}'`) !== 't') KO('6. regole: ' + JSON.stringify({ nRegole, senzaOneri }));
      else righe.push('6. titolare: elenco di 11 regole, oneri «non attiva» = sparisce dal riquadro, riattivata');
      // nuova regola dal modulo
      await t.page.evaluate(async () => { await apriVoceObbligatoria(); ge('mvo1-descrizione').value = 'Regola PROVA317'; ge('mvo1-riconosci').value = 'Prova317, prova317'; await salvaVoceObbligatoria(); });
      await attendiQuiete(t.stato, 600);
      const nuovaReg = psql(`select riconosci || '|' || creato_da_nome from public.voci_obbligatorie where descrizione = 'Regola PROVA317'`);
      if (!/^prova317\|/.test(nuovaReg)) KO('6. regola nuova: ' + nuovaReg); else righe.push('6. titolare: regola nuova salvata (parole pulite: ' + nuovaReg + ')');
      psqlAdmin(`delete from public.voci_obbligatorie where descrizione = 'Regola PROVA317'`);
      erroriJs(t, 'titolare'); erroriRete(t, 'titolare');
      await chiudi(t);

      // 7. Segreteria: bottone nel Catalogo, sola lettura; tecnico da console
      const g = await apriSito(browser, url); sessioni.push(g);
      await login(g, seg);
      await g.page.evaluate(() => gotoPage('catalogo'));
      await attendiQuiete(g.stato, 1200);
      const bott = await g.page.evaluate(() => { const b = ge('btn-voci-obbl-catalogo'); return b && b.style.display !== 'none'; });
      await g.page.evaluate(async () => { await apriVociObbligatorie(); });
      await attendiQuiete(g.stato, 600);
      const lettura = await g.page.evaluate(() => ({ n: document.querySelectorAll('#mvo-elenco .card').length, nuova: ge('mvo-nuova').style.display, modifica: document.querySelectorAll('#mvo-elenco button').length }));
      const consSeg = await g.page.evaluate(async () => (await db.from('voci_obbligatorie').update({ nota: 'x' }).eq('componente', 'trasporto')).error?.code);
      if (!bott || lettura.n !== 11 || lettura.nuova !== 'none' || lettura.modifica || consSeg !== '42501') KO('7. segreteria: ' + JSON.stringify({ bott, lettura, consSeg }));
      else righe.push('7. segreteria: «📌 Voci obbligatorie» nel Catalogo, 11 regole in sola lettura, da console 42501');
      erroriJs(g, 'segreteria');
      await chiudi(g);
      const reg = await rest('/voci_obbligatorie?select=id', tokenDi(tec));
      if (reg.length) KO('7. il tecnico legge le regole'); else righe.push('7. tecnico da console: 0 regole');
      const comAvvisi = await rest(`/voci_obbligatorie_escluse?select=id`, tokenDi(rap));
      if (comAvvisi.length) KO('7. il rappresentante legge le voci tolte');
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
