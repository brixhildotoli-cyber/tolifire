#!/usr/bin/env node
// Preventivo fatto fuori dal gestionale (js/174, sql/355, richiesta di
// Erika del 18/12). Chrome headless con puppeteer-core, SOLO SU UNA COPIA del
// database locale (SMOKE_REST_URL di un PostgREST sulla copia e
// SMOKE_DB_NAME=<copia>, mai postgres).
//  1. Acquisti: preventivo in bozza col totale 0, «📄 Importa preventivo PDF»
//     accanto a «📥 Importa computo del cliente», sceglie il PDF: riquadro
//     del PDF importato, «📄 Genera PDF cliente» nascosto; 🔁 Sostituisci
//     (il file di prima si toglie); «📤 Salva preventivo e invia a titolare e
//     rappresentante»: inviato al rappresentante, avviso al titolare.
//  2. Titolare: box «preventivi da controllare» con il preventivo, riquadro
//     «Preventivo fatto fuori dal gestionale» nel riepilogo, avviso aperto.
//  3. Rappresentante: il preventivo tra i suoi, «Apri PDF» apre il PDF
//     importato, finestra «Accettato» con anticipo 1.500 € in euro senza
//     errore (totale 0), Accettato registrato (accetta_preventivo).
//  4. Segreteria: fattura d'anticipo da 1.500 € senza il limite del totale.
//  5. Tecnico e capo tecnico da console: RPC rifiutate (42501).
// Due giri (aggiunta di Erika del 18/12, «Totale imponibile del preventivo»):
//  - «vuoto»: campo del totale lasciato vuoto = come prima (totale 0, prezzo
//    solo nel PDF, anticipo 1.500 € senza il limite del totale);
//  - «totale»: PDF di prova fatto con jspdf con «Totale imponibile €
//    12.345,67», letto e mostrato nella finestra; corretto a mano a 12.000 €;
//    «✏️ Correggi il totale» (vuoto = 0, poi di nuovo 12.000); «💾 Salva»
//    delle voci senza voci non lo rimette a 0; Sostituisci con un PDF senza
//    testo («Non trovato nel PDF», resta 12.000); anticipo 1.500 € sì e
//    20.000 € no (rappresentante e segreteria) come gli altri preventivi.
//  Più la funzione pura leggiTotaleImponibileDaTesto su testi di esempio.
// Con PDFEST_SENZA_SQL=1 (copia SENZA sql/355): Acquisti apre il preventivo
// senza errori, nessun bottone nuovo (solo il 404 di preventivo_pdf_esterno_attiva).
// Uso: cd test && SMOKE_ENV_FILE=... node preventivo-pdf-esterno.spec.js
'use strict';


const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const puppeteer = require('puppeteer-core');
const { creaStorageProva } = require('./storage-prova');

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
// storage.objects della copia della produzione: i caricamenti diventano righe (tolte alla fine), vedi storage-prova.js
const STORAGE = creaStorageProva(CONF);
const CHROME = CONF.SMOKE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CARTELLA_OUT = CONF.PDFEST_RISULTATI || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-preventivo-pdf-esterno');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }

// ── Funzione pura del totale (js/174) in node, senza database ──────────
// [testo del PDF, atteso] (atteso: numero, null o elenco dei risultati ammessi)
const CASI_TOTALE_PDF = [
  ['Totale imponibile € 12.345,67\nIVA 22% 2.716,05\nTotale documento € 15.061,72', 12345.67],
  ['Imponibile 5.000,00 IVA 22,00 % 1.100,00 Totale 6.100,00', 5000],
  ['TOTALE IVA ESCLUSA: € 8.750,00\nTOTALE IVA COMPRESA € 10.675,00', 8750],
  ['Totale 1.000,00\nTotale IVA inclusa 1.220,00', 1000],
  ['Totale imponibile\n€ 4.321,00', 4321],
  ['Preventivo n. 12\nEstintori 6 kg n. 10', null],
  ['Totale IVA 22% 198,00', null],
  // ricontrollo del 18/12: «IVA esclusa» dopo il numero, riga dell'IVA, migliaia con lo spazio, oneri
  ['Totale € 7.500,00 + IVA', 7500],
  ['Totale 7.500,00 oltre IVA', 7500],
  ['Totale 7.500,00 IVA esclusa', 7500],
  ['Totale lavori € 7.500,00 + IVA\nIVA 22% € 1.650,00\nTotale € 9.150,00', 7500],
  ['Totale 1.000,00\nIVA 22% 220,00\nTotale 1.220,00', 1000],
  ['Totale imponibile 12 345,67', 12345.67],
  ['Totale lavori 10.000,00\nTotale oneri della sicurezza 500,00', [10000, null]],
  ['Totale da pagare € 1.220,00', null],
  ['Totale netto 3.000,00\nTotale 3.660,00 IVA inclusa', 3000],
  ['Tot. 2.500,00', 2500],
  ['Imponibile\n€ 6.000,00\nIVA 22%\n€ 1.320,00\nTotale\n€ 7.320,00', 6000],
  ['Sconto 10,00 %\nTotale 900,00', 900],
  ['Partita IVA 01234567890\nTotale 2.000,00', 2000]
];
const esitoCasoTotale = (r, atteso) => Array.isArray(atteso) ? atteso.some(a => a === r) : r === atteso;
function provaTotaleInNode() {
  const vm = require('vm');
  const ctx = vm.createContext({ console });
  vm.runInContext(fs.readFileSync(path.join(SITO, 'js/174-preventivo-pdf-esterno.js'), 'utf8'), ctx, { filename: 'js/174' });
  if (/\(\?<[=!]/.test(fs.readFileSync(path.join(SITO, 'js/174-preventivo-pdf-esterno.js'), 'utf8'))) return ['js/174 usa il lookbehind (?<…): Safari prima di iOS 16.4 non carica il file'];
  const ko = [];
  CASI_TOTALE_PDF.forEach(([t, atteso]) => {
    const r = vm.runInContext('leggiTotaleImponibileDaTesto(' + JSON.stringify(t) + ')', ctx);
    if (!esitoCasoTotale(r, atteso)) ko.push('funzione pura in node: ' + JSON.stringify(t) + ' → ' + r + ' (atteso ' + JSON.stringify(atteso) + ')');
  });
  return ko;
}
const KO_PURA_NODE = provaTotaleInNode();
if (CONF.PDFEST_SOLO_PURA === '1') {
  KO_PURA_NODE.forEach(f => console.log('KO: ' + f));
  console.log(KO_PURA_NODE.length ? 'ESITO: ' + KO_PURA_NODE.length + ' PROBLEMI' : 'ESITO: TUTTO OK (funzione pura in node, ' + CASI_TOTALE_PDF.length + ' testi)');
  process.exit(KO_PURA_NODE.length ? 1 : 0);
}
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/355';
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
    if ((metodo === 'POST' || metodo === 'PUT') && m && !m[1]) {
      stato.caricamenti.push(m[2]);
      const chi = verifica((h.authorization || '').replace(/^Bearer\s+/i, ''));
      try { STORAGE.registra(m[2], chi && chi.sub, { mimetype: h['content-type'] || 'application/pdf', size: 1234 }); } catch (e) { return json(400, { statusCode: '403', error: 'Unauthorized', message: e.message.slice(0, 200) }); }
      return json(200, { Key: m[2], Id: crypto.randomUUID() });
    }
    if (metodo === 'DELETE') {
      try { const c = JSON.parse(req.postData() || '{}'); if (m && m[2] && Array.isArray(c.prefixes)) STORAGE.togli(m[2].replace(/\/$/, ''), c.prefixes); } catch (e) { /* corpo non leggibile */ }
      return json(200, []);
    }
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





// ── Prova del preventivo importato da PDF (sql/355) ────────────────────
const SENZA_SQL = CONF.PDFEST_SENZA_SQL === '1';
const testo = (s, sel) => s.page.evaluate(q => { const b = document.querySelector(q); return b ? b.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
const rpcConsole = (s, nome, arg) => s.page.evaluate(async (n, a) => { const r = await db.rpc(n, a); return { dati: r.data, errore: r.error ? (r.error.code + ' ' + r.error.message) : null }; }, nome, arg);
async function apriPreventivo(s, id) {
  await s.page.evaluate(async p => { await openPreventivoDetail(p); }, id);
  await attendiQuiete(s.stato, 1500);
  await apriCosti(s);
}
// la scheda «💶 Preventivo Cliente» (voci), dove sta «📥 Importa computo del cliente»
async function apriCosti(s) {
  await s.page.evaluate(() => { const t = document.querySelector('.tab[onclick*="pvd-costi"]'); if (t) stab(t, 'pvd-costi'); });
  await attendiQuiete(s.stato, 400);
}
function pdfFinto(nome) {
  const f = path.join(CARTELLA_OUT, nome);
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  fs.writeFileSync(f, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  return f;
}
const visibile = (s, sel) => s.page.evaluate(q => [...document.querySelectorAll(q)].some(b => b.offsetParent !== null), sel);

// PDF di prova con testo vero, fatto con jspdf nella pagina del sito
async function pdfConTesto(s, nome, righe) {
  const dati = await s.page.evaluate(async r => {
    await caricaLibreriePDF();
    const doc = new window.jspdf.jsPDF();
    r.forEach((t, i) => doc.text(t, 20, 20 + i * 10));
    return doc.output('datauristring');
  }, righe);
  const f = path.join(CARTELLA_OUT, nome);
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  fs.writeFileSync(f, Buffer.from(dati.split(',')[1], 'base64'));
  return f;
}
// sceglie il file: si apre la finestra del totale (attende la lettura)
async function scegliPdfFinestra(s, file) {
  const input = await s.page.$('#pdfest-file');
  if (!input) return null;
  await input.uploadFile(file);
  await s.page.evaluate(() => { const i = document.getElementById('pdfest-file'); i.dispatchEvent(new Event('change', { bubbles: true })); });
  try {
    await s.page.waitForFunction(() => { const m = document.getElementById('m-pdfest-totale'); const st = document.getElementById('mpt-stato');
      return m && m.classList.contains('on') && st && !/Leggo il totale/.test(st.innerText); }, { timeout: 30000 });
  } catch (e) { return null; }
  return s.page.evaluate(() => ({ campo: document.getElementById('mpt-totale').value, stato: document.getElementById('mpt-stato').innerText.replace(/\s+/g, ' ').trim(),
    file: document.getElementById('mpt-file').innerText.replace(/\s+/g, ' ').trim() }));
}
async function confermaFinestra(s, valore) {
  await s.page.evaluate(x => { if (x !== undefined) { const c = document.getElementById('mpt-totale'); c.value = x; c.dataset.toccato = '1'; } }, valore);
  await s.page.click('#mpt-ok');
  await attendiQuiete(s.stato, 2500);
  s.stato.ultimoToast = await testo(s, '#toast');
  await apriCosti(s);
}
// il file scelto senza finestra (giro «vuoto»): conferma col campo vuoto
async function scegliPdf(s, file) {
  const f = await scegliPdfFinestra(s, file);
  if (!f) return false;
  await confermaFinestra(s, '');
  return true;
}

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  KO_PURA_NODE.forEach(KO);
  if (!KO_PURA_NODE.length) righe.push('leggiTotaleImponibileDaTesto in node: ' + CASI_TOTALE_PDF.length + ' testi di esempio giusti, niente lookbehind');
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con355 = psql("select to_regprocedure('public.preventivo_pdf_esterno_attiva()') is not null") === 't';
  if (SENZA_SQL && con355) fermati('PDFEST_SENZA_SQL=1 ma sql/355 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con355) fermati('sql/355 non eseguito nella copia (o PDFEST_SENZA_SQL=1)');
  const conTotale = psql("select to_regprocedure('public.imposta_totale_pdf_esterno(uuid, numeric)') is not null") === 't';
  if (!SENZA_SQL && !conTotale) fermati('sql/355 della copia senza imposta_totale_pdf_esterno (file di prima)');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), seg = primo('segreteria'), tec = primo('tecnico'), ct = primo('capo_tecnico');

  // preventivi in bozza col totale 0 (senza voci) del cliente con il rappresentante
  // del suo Acquisti (corsi_preventivo rifiuta i preventivi di un altro Acquisti)
  const trovati = psql(`select p.id || '|' || p.numero || '|' || c.rappresentante_id || '|' || p.commerciale_id from public.preventivi p join public.clienti c on c.id = p.cliente_id
     join public.utenti u on u.id = c.rappresentante_id and u.ruolo = 'rappresentante' and u.attivo
     join public.utenti uc on uc.id = p.commerciale_id and uc.ruolo = 'commerciale' and uc.attivo
     where p.stato = 'bozza' and p.sostituito_da is null and coalesce(p.totale_imponibile, 0) = 0 and p.pdf_esterno_titolare_path is null
       and not exists (select 1 from public.preventivi_voci v where v.preventivo_id = p.id)
     order by p.numero limit 2`).split('\n').filter(Boolean);
  if (!trovati.length) fermati('nessun preventivo in bozza col totale 0 e senza voci nella copia');
  if (!SENZA_SQL && trovati.length < 2) fermati('servono due preventivi in bozza col totale 0 e senza voci nella copia');
  const GIRI = SENZA_SQL ? [{ nome: 'vuoto' }] : [{ nome: 'vuoto' }, { nome: 'totale' }];
  GIRI.forEach((g, i) => {
    const [prev, numero, rapId, comId] = trovati[i].split('|');
    Object.assign(g, { prev, numero, rap: BACK.perId[rapId], com: BACK.perId[comId] });
    righe.push('[' + g.nome + '] preventivo n. ' + numero + ' in bozza, totale 0, rappresentante ' + g.rap.nome);
  });

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  let storageCreato = false;
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) &&
      !(x.dove === '/preventivi_condizioni_diverse' && /relationship/.test(x.msg)) && !(ammessi || []).some(a => a(x)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  const consoleRpc = x => x.dove.startsWith('/rpc/') && [401, 403].includes(x.status) && /non consentita|42501/i.test(x.msg + ' ' + x.status);
  const totaleDb = prev => Number(psql(`select coalesce(totale_imponibile, 0) from public.preventivi where id = '${prev}'`));

  async function giro(g) {
    const { prev, numero, rap, com } = g;
    const T = g.nome === 'totale';
    const N = '[' + g.nome + '] ';
    // 1. Acquisti importa, sostituisce e invia
    const sc = await apriSito(browser, url); sessioni.push(sc);
    await login(sc, com);
    await apriPreventivo(sc, prev);
    const accanto = await sc.page.evaluate(() => { const b = document.getElementById('pdfest-importa'); const p = b && b.previousElementSibling; return !!(p && /apriImportComputoCliente/.test(p.getAttribute('onclick') || '')); });
    if (!accanto) KO(N + 'Acquisti: «📄 Importa preventivo PDF» non è accanto a «📥 Importa computo del cliente»');
    if (!(await visibile(sc, 'button[onclick^="generaPreventivoClientePDF"]'))) KO(N + 'Acquisti: «📄 Genera PDF cliente» non visibile prima dell\'importazione');
    if (!T) {
      // «📎 PDF esterno» del titolare (cartella titolare/): niente riquadro, «Genera PDF cliente» resta
      const tit = await sc.page.evaluate(id => {
        const p = PDF_ESTERNO.preventivo; const prima = p.pdf_esterno_titolare_path;
        p.pdf_esterno_titolare_path = id + '/titolare/esterno.pdf'; aggiungiPdfEsternoEditor(); disegnaRiepilogoPdfEsterno();
        const r = { card: !!document.getElementById('pdfest-card'), riep: !!document.getElementById('pdfest-riepilogo'),
          genera: [...document.querySelectorAll('button[onclick^="generaPreventivoClientePDF"]')].some(b => b.offsetParent !== null) };
        p.pdf_esterno_titolare_path = prima; aggiungiPdfEsternoEditor(); disegnaRiepilogoPdfEsterno();
        return r;
      }, prev);
      if (tit.card || tit.riep || !tit.genera) KO(N + 'Acquisti: il PDF del titolare (titolare/) è trattato come importato: ' + JSON.stringify(tit));
      else righe.push(N + 'Acquisti: con il «📎 PDF esterno» del titolare (titolare/) niente riquadro, «Genera PDF cliente» visibile');
    }

    if (T) {
      // funzione pura su testi di esempio
      const pura = await sc.page.evaluate(casi => casi.map(c => leggiTotaleImponibileDaTesto(c[0])), CASI_TOTALE_PDF);
      const pureKo = CASI_TOTALE_PDF.filter((c, i) => !esitoCasoTotale(pura[i], c[1])).map((c, i) => c[0]);
      if (pureKo.length) KO(N + 'funzione pura nel browser: ' + JSON.stringify(CASI_TOTALE_PDF.map((c, i) => [c[0], pura[i]]).filter(x => pureKo.includes(x[0]))));
      else righe.push(N + 'leggiTotaleImponibileDaTesto nel browser: ' + CASI_TOTALE_PDF.length + ' testi di esempio giusti (imponibile, IVA esclusa prima e dopo il numero, «Totale» senza IVA e non dopo la riga dell\'IVA, oneri, riga sotto, nessun totale = null)');
      const fileA = await pdfConTesto(sc, 'Preventivo esterno A.pdf', ['Preventivo n. 99 - PROVA', 'Porta REI 120 2 pz 1.200,00 2.400,00',
        'Totale imponibile € 12.345,67', 'IVA 22% € 2.716,05', 'Totale IVA inclusa € 15.061,72']);
      const fin = await scegliPdfFinestra(sc, fileA);
      if (!fin) KO(N + 'Acquisti: finestra del totale non aperta o lettura senza fine');
      else if (fin.campo !== '12345,67' || !/Letto dal PDF: controlla che sia giusto/.test(fin.stato) || !/Preventivo esterno A\.pdf/.test(fin.file)) KO(N + 'Acquisti: totale non letto dal PDF: ' + JSON.stringify(fin));
      else righe.push(N + 'Acquisti: finestra con «Preventivo esterno A.pdf», campo 12345,67 letto dal PDF («Letto dal PDF: controlla che sia giusto»)');
      if (psql(`select coalesce(pdf_esterno_titolare_path, '') from public.preventivi where id = '${prev}'`)) KO(N + 'Acquisti: PDF collegato prima di confermare la finestra');
      await confermaFinestra(sc, '12.000');
      if (totaleDb(prev) !== 12000) KO(N + 'Acquisti: totale corretto a mano non salvato: ' + totaleDb(prev) + ' (' + sc.stato.ultimoToast + ')');
      else righe.push(N + 'Acquisti: totale corretto a mano a 12.000 €, PDF importato');
    } else {
      if (!(await scegliPdf(sc, pdfFinto('Preventivo esterno A.pdf')))) KO(N + 'Acquisti: input del PDF o finestra del totale assente');
      if (totaleDb(prev) !== 0) KO(N + 'Acquisti: col campo vuoto il totale non è 0: ' + totaleDb(prev));
      else righe.push(N + 'Acquisti: campo del totale lasciato vuoto, totale 0 come prima');
    }
    const dopo1 = psql(`select coalesce(pdf_esterno_titolare_path, '') || '|' || coalesce(pdf_esterno_titolare_nome, '') || '|' || coalesce(pdf_esterno_caricato_da::text, '') from public.preventivi where id = '${prev}'`).split('|');
    if (!dopo1[0].startsWith(prev + '/pdf-esterno/') || dopo1[1] !== 'Preventivo esterno A.pdf' || dopo1[2] !== com.id) KO(N + 'Acquisti: PDF non collegato: ' + dopo1.join(' | '));
    else righe.push(N + 'Acquisti: PDF importato in ' + prev.slice(0, 8) + '…/pdf-esterno/, nome e chi registrati');
    if (!sc.stato.caricamenti.some(c => c.indexOf(prev + '/pdf-esterno/') >= 0)) KO(N + 'Acquisti: nessun caricamento nella cartella pdf-esterno');
    const card = await testo(sc, '#pdfest-card');
    if (!/Preventivo importato/.test(card) || !/Preventivo esterno A\.pdf/.test(card)) KO(N + 'Acquisti: riquadro del PDF importato assente: ' + card);
    if (T ? !/Totale imponibile: 12\.000,00/.test(card) : !/Totale imponibile: non scritto/.test(card)) KO(N + 'Acquisti: totale nel riquadro sbagliato: ' + card);
    if (await visibile(sc, 'button[onclick^="generaPreventivoClientePDF"]')) KO(N + 'Acquisti: «📄 Genera PDF cliente» ancora visibile con il PDF importato');
    if (await visibile(sc, 'button[onclick^="inviaPdfClienteATitolareERappresentante"]')) KO(N + 'Acquisti: vecchio «📤 Invia» ancora visibile con il PDF importato');
    else righe.push(N + 'Acquisti: riquadro «📄 Preventivo importato» con il totale, «Genera PDF cliente» e vecchio «Invia» nascosti');

    if (T) {
      // ✏️ Correggi il totale: vuoto = 0, poi di nuovo 12.000
      await sc.page.evaluate(() => apriTotalePdfEsterno());
      await attendiQuiete(sc.stato, 300);
      const campoCorr = await sc.page.evaluate(() => document.getElementById('mpt-totale').value);
      await confermaFinestra(sc, '');
      const vuoto = totaleDb(prev);
      const avvisoVuoto = await testo(sc, '#pdfest-card');
      await sc.page.evaluate(() => apriTotalePdfEsterno());
      await attendiQuiete(sc.stato, 300);
      await confermaFinestra(sc, '12000,00');
      if (campoCorr !== '12000,00' || vuoto !== 0 || !/prezzo è solo nel PDF/.test(avvisoVuoto) || totaleDb(prev) !== 12000) KO(N + 'Acquisti: «✏️ Correggi il totale» non va: ' + JSON.stringify([campoCorr, vuoto, avvisoVuoto.slice(0, 200), totaleDb(prev)]));
      else righe.push(N + 'Acquisti: «✏️ Correggi il totale»: vuoto = 0 (avviso giallo «prezzo solo nel PDF»), poi 12.000 €');
      // 💾 Salva delle voci senza voci: il totale resta
      const salvato = await sc.page.evaluate(async () => await salvaVociPreventivo());
      await attendiQuiete(sc.stato, 800);
      if (!salvato || totaleDb(prev) !== 12000) KO(N + 'Acquisti: «💾 Salva» delle voci ha cambiato il totale: ' + JSON.stringify([salvato, totaleDb(prev)]));
      else righe.push(N + 'Acquisti: «💾 Salva» delle voci (nessuna voce) non rimette il totale a 0');
      // sconto sul preventivo: trg_preventivi_00_sconto ricalcola il totale, il sito mostra quello salvato (toast giallo)
      psql(`update public.preventivi set sconto_perc = 10 where id = '${prev}'`);
      await apriPreventivo(sc, prev);
      await sc.page.evaluate(() => apriTotalePdfEsterno());
      await attendiQuiete(sc.stato, 300);
      await confermaFinestra(sc, '15000,00');
      const scontato = { db: totaleDb(prev), toast: sc.stato.ultimoToast, classe: await sc.page.evaluate(() => document.getElementById('toast').className),
        card: await testo(sc, '#pdfest-card') };
      psql(`update public.preventivi set sconto_perc = 0, totale_prima_sconto = null, totale_imponibile = 12000 where id = '${prev}'`);
      await apriPreventivo(sc, prev);
      if (scontato.db !== 13500 || !/ricalcolato dalle voci scontate/.test(scontato.toast) || !/13\.500,00/.test(scontato.toast) || !/\bwarn\b/.test(scontato.classe) ||
          !/Totale imponibile: 13\.500,00/.test(scontato.card)) KO(N + 'Acquisti: totale ricalcolato dallo sconto non mostrato: ' + JSON.stringify(scontato));
      else righe.push(N + 'Acquisti: con lo sconto del 10% scritto 15.000 €, salvato e mostrato 13.500 € (toast giallo «ricalcolato dalle voci scontate»)');
      if (totaleDb(prev) !== 12000) KO(N + 'Acquisti: totale non rimesso a 12.000 dopo la prova dello sconto: ' + totaleDb(prev));
    }
    // sostituisci
    if (T) {
      const finB = await scegliPdfFinestra(sc, pdfFinto('Preventivo esterno B.pdf'));
      if (!finB || finB.campo !== '12000,00' || !/Non trovato nel PDF/.test(finB.stato)) KO(N + 'Acquisti: PDF senza testo: finestra sbagliata: ' + JSON.stringify(finB));
      else righe.push(N + 'Acquisti: 🔁 Sostituisci con un PDF senza testo: «Non trovato nel PDF», campo col totale di prima');
      await confermaFinestra(sc);
    } else {
      await scegliPdf(sc, pdfFinto('Preventivo esterno B.pdf'));
    }
    const dopo2 = psql(`select pdf_esterno_titolare_path || '|' || pdf_esterno_titolare_nome from public.preventivi where id = '${prev}'`).split('|');
    if (dopo2[1] !== 'Preventivo esterno B.pdf' || dopo2[0] === dopo1[0]) KO(N + 'Acquisti: sostituzione non riuscita: ' + dopo2.join(' | '));
    else righe.push(N + 'Acquisti: 🔁 Sostituisci con «Preventivo esterno B.pdf»' + (T ? ', totale ancora ' + totaleDb(prev) : ''));
    // invio
    sc.stato.dialoghi = [];
    await sc.page.click('#pdfest-invia');
    await attendiQuiete(sc.stato, 2500);
    if (!sc.stato.dialoghi.some(d => /non deve approvarlo/.test(d) && /controlli delle voci/.test(d) && (T ? /Totale imponibile nel gestionale: 12\.000,00/.test(d) : /Totale imponibile non scritto/.test(d)))) KO(N + 'Acquisti: domanda dell\'invio senza le spiegazioni: ' + JSON.stringify(sc.stato.dialoghi));
    const inviato = psql(`select stato || '|' || (inviato_a_titolare_il is not null) || '|' || coalesce(inviato_a_rappresentante_da::text, '') from public.preventivi where id = '${prev}'`);
    if (inviato !== 'inviato_a_rappresentante|true|' + com.id) KO(N + 'Acquisti: invio non registrato: ' + inviato);
    const avvisoTit = psql(`select count(*) from public.avvisi where tipo = 'preventivo_pdf_esterno' and rif_id = '${prev}' and destinatario_ruolo = 'titolare' and stato = 'aperto'`);
    if (avvisoTit !== '1') KO(N + 'avviso al titolare non creato'); else righe.push(N + 'Acquisti: «📤 Salva preventivo e invia a titolare e rappresentante»: inviato al rappresentante, avviso al titolare');
    if (await sc.page.$('#pdfest-importa')) KO(N + 'Acquisti: dopo l\'invio il bottone d\'importazione c\'è ancora');
    if (T && await sc.page.$('button[onclick^="apriTotalePdfEsterno"]')) KO(N + 'Acquisti: dopo l\'invio «✏️ Correggi il totale» c\'è ancora');
    erroriJs(sc, 'Acquisti'); erroriRete(sc, 'Acquisti');
    await chiudi(sc);

    // 2. Titolare
    const stt = await apriSito(browser, url); sessioni.push(stt);
    await login(stt, tit);
    await stt.page.evaluate(async () => { await caricaAvvisiPreventiviTitolare(); });
    await attendiQuiete(stt.stato, 600);
    // decisione di Erika del 18/12: al titolare SOLO l'avviso, niente box «Preventivi di Acquisti da controllare»
    const attesi = Number(psql(`select count(*) from public.preventivi where inviato_a_titolare_il is not null and letto_titolare_il is null
      and preventivo_cliente_pdf_path is not null and (pdf_esterno_titolare_path is null or pdf_esterno_titolare_path not like '%/pdf-esterno/%')`));
    const titCon = psql(`select count(*) from public.preventivi where id = '${prev}' and inviato_a_titolare_il is not null and letto_titolare_il is null and pdf_esterno_titolare_path like '%/pdf-esterno/%'`);
    const visti = await stt.page.evaluate(async () => {
      const box = (document.getElementById('tit-avviso-preventivi')?.innerText || '').replace(/\s+/g, ' ');
      const m = /Hai (\d+|1) preventiv/.exec(box);
      const fonte = FONTI_TOCCA_A_ME.find(f => f.id === 'preventivi-da-controllare');
      return { box: m ? Number(m[1]) : 0, tam: fonte ? await fonte.conta() : 'senza fonte' };
    });
    if (titCon !== '1' || visti.box !== attesi || visti.tam !== attesi) KO(N + 'titolare: il PDF importato conta nel box «Preventivi di Acquisti da controllare»: ' + JSON.stringify({ titCon, attesi, visti }));
    else righe.push(N + 'titolare: il PDF importato (inviato, non letto) NON conta nel box né nella tessera «Preventivi di Acquisti da controllare» (' + attesi + ' altri): solo l\'avviso');
    await apriPreventivo(stt, prev);
    const riep = await testo(stt, '#pdfest-riepilogo');
    if (!/fatto fuori dal gestionale/.test(riep) || (T ? !/Totale imponibile: 12\.000,00/.test(riep) || /prezzo è solo nel PDF/.test(riep) : !/prezzo è solo nel PDF/.test(riep))) KO(N + 'titolare: riepilogo sbagliato: ' + riep);
    else righe.push(N + 'titolare: riquadro «Preventivo fatto fuori dal gestionale» ' + (T ? 'con il totale 12.000 €' : 'con l\'avviso del totale 0'));
    erroriJs(stt, 'titolare'); erroriRete(stt, 'titolare');
    await chiudi(stt);

    // 3. Rappresentante
    const sr = await apriSito(browser, url); sessioni.push(sr);
    await login(sr, rap);
    await sr.page.evaluate(async () => { gotoPage('preventivi-rapp'); });
    await attendiQuiete(sr.stato, 1500);
    if ((await testo(sr, '#preventivi-rapp-lista')).indexOf(String(numero)) < 0) KO(N + 'rappresentante: il preventivo n. ' + numero + ' non è tra i suoi');
    const apre = await sr.page.evaluate(async id => { let u = null; window.apriPdfStessaScheda = x => { u = x; }; await apriPdfPreventivoRappresentante(id); return u; }, prev);
    if (!apre || apre.indexOf('/pdf-esterno/') < 0) KO(N + 'rappresentante: «Apri PDF» non apre il PDF importato: ' + apre);
    else righe.push(N + 'rappresentante: il preventivo è tra i suoi, «Apri PDF» apre il PDF importato');
    await sr.page.evaluate(async (id, n) => { await apriEsitoPreventivo(id, 'accettato', n); }, prev, numero);
    await attendiQuiete(sr.stato, 1000);
    const totRiga = await testo(sr, '#mep-anticipo-totale');
    const prova = valore => sr.page.evaluate(x => {
      const si = document.querySelector('input[name="mep-anticipo"][value="si"]'); if (!si) return { errore: 'manca la scelta dell\'anticipo' };
      si.checked = true; document.getElementById('mep-anticipo-tipo').value = 'importo'; document.getElementById('mep-anticipo-valore').value = x;
      aggiornaAnticipoEsitoPreventivo(); return datiAnticipoEsitoPreventivo();
    }, valore);
    const oltre = T ? await prova('20000') : null;
    const anticipo = await prova('1500');
    if (T) {
      if (/prezzo è nel PDF/.test(totRiga) || !oltre || !oltre.errore || !anticipo || anticipo.errore || anticipo.valore !== 1500) KO(N + 'rappresentante: anticipo non controllato sul totale scritto: ' + totRiga + ' ' + JSON.stringify([oltre, anticipo]));
      else righe.push(N + 'rappresentante: finestra «Accettato»: 20.000 € rifiutato (oltre il totale di 12.000 €), 1.500 € sì');
    } else if (!/prezzo è nel PDF/.test(totRiga) || !anticipo || anticipo.errore || anticipo.valore !== 1500) KO(N + 'rappresentante: anticipo 1.500 € non accettato col totale 0: ' + totRiga + ' ' + JSON.stringify(anticipo));
    else righe.push(N + 'rappresentante: finestra «Accettato», anticipo 1.500 € in euro senza errore («il prezzo è nel PDF»)');
    if (psqlAdmin(`select to_regclass('storage.objects') is null`) === 't') {
      psqlAdmin(`create schema if not exists storage; create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now()); grant all on storage.objects to public;`);
      storageCreato = true;
    }
    STORAGE.registra('preventivi-documenti/' + prev + '/accettazione/firmato.pdf', null, { mimetype: 'application/pdf', size: 1234 });
    if (T) {
      const troppo = await rpcConsole(sr, 'accetta_preventivo', { p_preventivo_id: prev, p_allegato_path: prev + '/accettazione/firmato.pdf', p_allegato_nome: 'firmato.pdf', p_anticipo_richiesto: true, p_anticipo_tipo: 'importo', p_anticipo_valore: 20000 });
      if (!troppo.errore) KO(N + 'rappresentante: Accettato con anticipo 20.000 € oltre il totale passato: ' + JSON.stringify(troppo));
    }
    const acc = await rpcConsole(sr, 'accetta_preventivo', { p_preventivo_id: prev, p_allegato_path: prev + '/accettazione/firmato.pdf', p_allegato_nome: 'firmato.pdf', p_anticipo_richiesto: true, p_anticipo_tipo: 'importo', p_anticipo_valore: 1500 });
    if (acc.errore || acc.dati !== 'in_attesa_anticipo') KO(N + 'rappresentante: Accettato non registrato: ' + JSON.stringify(acc));
    else righe.push(N + 'rappresentante: Accettato con il PDF firmato e anticipo 1.500 € (in attesa d\'anticipo)');
    erroriJs(sr, 'rappresentante'); erroriRete(sr, 'rappresentante', T ? [x => x.dove === '/rpc/accetta_preventivo' && x.status === 400] : []);
    await chiudi(sr);

    // 4. Segreteria: fattura d'anticipo registrata a mano
    const ss = await apriSito(browser, url); sessioni.push(ss);
    await login(ss, seg);
    await ss.page.evaluate(async id => { await apriAnticipoSegreteria(id, 'fattura'); }, prev);
    await attendiQuiete(ss.stato, 1200);
    const riepSeg = await testo(ss, '#mas-riepilogo');
    const datiSeg = await ss.page.evaluate(x => { document.getElementById('mas-fattura-numero').value = 'PROVA-355'; document.getElementById('mas-fattura-importo').value = x; return datiAnticipoSegreteria(); }, '1500');
    if (T) {
      const oltreSeg = await ss.page.evaluate(() => { document.getElementById('mas-fattura-importo').value = '20000'; return datiAnticipoSegreteria(); });
      if (/fatto fuori dal gestionale/.test(riepSeg) || datiSeg.errore || !oltreSeg.errore) KO(N + 'segreteria: anticipo non controllato sul totale scritto: ' + riepSeg + ' ' + JSON.stringify([datiSeg, oltreSeg]));
      else righe.push(N + 'segreteria: fattura d\'anticipo 1.500 € sì, 20.000 € no (totale 12.000 €), come gli altri preventivi');
    } else if (!/fatto fuori dal gestionale/.test(riepSeg) || datiSeg.errore) KO(N + 'segreteria: fattura d\'anticipo da 1.500 € non accettata: ' + riepSeg + ' ' + JSON.stringify(datiSeg));
    else righe.push(N + 'segreteria: fattura d\'anticipo 1.500 € senza il limite del totale, link al PDF');
    erroriJs(ss, 'segreteria'); erroriRete(ss, 'segreteria');
    await chiudi(ss);
    // storage.objects finta tolta subito (database senza storage): con la tabella imposta_pdf_esterno_preventivo
    // cerca il file e il giro dopo fallirebbe. Sulla copia della produzione la tabella c'è e i caricamenti la scrivono.
    if (storageCreato) { psqlAdmin('drop table if exists storage.objects'); storageCreato = false; }
  }

  try {
    if (SENZA_SQL) {
      const { prev, com } = GIRI[0];
      const s = await apriSito(browser, url); sessioni.push(s);
      await login(s, com);
      await apriPreventivo(s, prev);
      if (await s.page.$('#pdfest-importa')) KO('Acquisti: «📄 Importa preventivo PDF» compare senza sql/355');
      if (!(await s.page.$('button[onclick^="apriImportComputoCliente"]'))) KO('Acquisti: manca «📥 Importa computo del cliente»');
      if (!(await visibile(s, 'button[onclick^="generaPreventivoClientePDF"]'))) KO('Acquisti: «📄 Genera PDF cliente» non visibile senza sql/355');
      erroriJs(s, 'Acquisti'); erroriRete(s, 'Acquisti');
      righe.push('Acquisti: preventivo aperto senza sql/355, nessun bottone nuovo, nessun errore');
      await chiudi(s);
    } else {
      for (const g of GIRI) await giro(g);
      const prev = GIRI[0].prev;

      // 5. Tecnico e capo tecnico da console
      for (const u of [tec, ct]) {
        const s = await apriSito(browser, url); sessioni.push(s);
        await login(s, u);
        const a = await rpcConsole(s, 'imposta_pdf_esterno_preventivo', { p_preventivo: prev, p_path: prev + '/pdf-esterno/1_x.pdf', p_nome: 'x.pdf' });
        const b = await rpcConsole(s, 'invia_preventivo_pdf_esterno', { p_preventivo: prev });
        const t = await rpcConsole(s, 'imposta_totale_pdf_esterno', { p_preventivo: prev, p_totale: 1 });
        const c = await s.page.evaluate(() => typeof puoImportarePdfEsterno === 'function' && puoImportarePdfEsterno());
        if (!a.errore || !/42501/.test(a.errore) || !b.errore || !/42501/.test(b.errore) || !t.errore || !/42501/.test(t.errore) || c) KO(u.ruolo + ' da console non rifiutato: ' + JSON.stringify([a, b, t, c]));
        else righe.push(u.ruolo + ': niente bottone, da console importa, totale e invia 42501');
        erroriJs(s, u.ruolo); erroriRete(s, u.ruolo, [consoleRpc]);
        await chiudi(s);
      }
    }
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    if (storageCreato) { try { psqlAdmin('drop table if exists storage.objects'); } catch (e) { KO('storage.objects finta non tolta: ' + e.message); } }
    try { STORAGE.pulisci(); } catch (e) { KO('pulizia di storage.objects: ' + e.message); }
  }
  righe.forEach(r => console.log('ok: ' + r));
  if (fallimenti.length) { fallimenti.forEach(f => console.log('KO: ' + f)); console.log('ESITO: ' + fallimenti.length + ' PROBLEMI'); process.exit(1); }
  console.log('ESITO: TUTTO OK' + (SENZA_SQL ? ' (senza sql/355)' : ''));
})();
