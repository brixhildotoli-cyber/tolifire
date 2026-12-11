#!/usr/bin/env node
// sql/311 (js/150): soluzioni alternative nello stesso preventivo. Chrome
// headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>) e il
// sito di prima in SOLUZIONI_SITO_PRIMA (git archive HEAD, per i confronti).
//  1. Acquisti a 390 px con una soluzione: editor come prima (più il solo
//     bottone «+ Aggiungi un'altra soluzione») e PDF identico al sito di prima.
//  2. seconda soluzione con titolo e voce: totali provvisori e schede
//     separati (non sommati), prezzo a scaglioni per soluzione e «Applica
//     prezzi a scaglioni» solo sulla soluzione scelta; salvataggio (soluzione
//     delle voci, titoli, totale = somma di tutte le voci).
//  3. duplica, sposta voce, Annulla, togli (rifiutato con voci), 4 soluzioni
//     (una vuota: salva lo stesso e non va nel PDF), PDF scaricato e letto con
//     pdftotext (titoli e totale di ogni soluzione, nessun totale generale),
//     margine di una soluzione sotto il minimo → finestra dello sblocco.
//  4. titolare: schede, rinomina, avviso nella finestra «Accettato dal cliente».
//  5. rappresentante: 0 voci dalla tabella, PDF rifatto dai dati del PDF con
//     le soluzioni, stesso avviso, nessun comando.
// Con SOLUZIONI_SENZA_SQL=1 (dopo il ROLLBACK di sql/311): editor e PDF
// identici al sito di prima, nessun bottone né avviso, nessuna richiesta che
// nomini le colonne nuove, nessun errore. Alla fine i dati di prova si tolgono.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... SOLUZIONI_SITO_PRIMA=... node soluzioni-preventivo.spec.js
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
const CARTELLA_OUT = CONF.SOLUZIONI_RISULTATI || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-soluzioni-preventivo');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/311';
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


// ── Prova sql/311 ──────────────────────────────────────────────────────
const SENZA_SQL = CONF.SOLUZIONI_SENZA_SQL === '1';
const NOTA = 'PROVA sql/311';
const SITO_PRIMA = CONF.SOLUZIONI_SITO_PRIMA ? path.resolve(CONF.SOLUZIONI_SITO_PRIMA) : null;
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
// Contenuto del PDF senza date e nome del file (per il confronto "come prima")
const testoPdf = buf => buf.toString('latin1').replace(/\\/g, '');
function contenutoPdf(t) {
  return t.split(/\r?\n/).filter(r => !/CreationDate|ModDate|^\/ID |Preventivo_\d+_Toli_Fire_\d+/.test(r))
    .map(r => r.replace(/generato il \d\d\/\d\d\/\d{4}, \d\d:\d\d:\d\d/, 'generato il <data>')).join('\n');
}
function testoLeggibilePdf(file) {
  const r = spawnSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('pdftotext: ' + (r.stderr || '').slice(0, 200));
  return r.stdout.replace(/[ \t\u00a0\u202f]+/g, ' ');
}
async function generaPdf(s, azione, ms) {
  const prima = fs.readdirSync(DOWNLOAD);
  if (azione) await azione();
  else await s.page.evaluate(() => { const b = [...document.querySelectorAll('#pvd-costi-content button')].find(x => /generaPreventivoClientePDF/.test(x.getAttribute('onclick') || '')); b.click(); });
  const nome = await attendiDownload(DOWNLOAD, prima, ms || 30000);
  await attendiQuiete(s.stato, 800);
  return path.join(DOWNLOAD, nome);
}
async function apriEditor(s, preventivoId) {
  await s.page.evaluate(async id => { await openPreventivoDetail(id); }, preventivoId);
  await attendiQuiete(s.stato, 1200);
  await s.page.evaluate(() => { const t = [...document.querySelectorAll('#pg-preventivo-detail .tab')].find(x => /pvd-costi/.test(x.getAttribute('onclick') || '')); if (t) t.click(); });
  await s.page.waitForSelector('#pvv-totale-vendita', { timeout: 20000 });
  await attendiQuiete(s.stato, 800);
}
// Voce nuova come "+ Aggiungi voce" (poi i campi scritti come farebbe l'utente)
async function aggiungiVoce(s, voce) {
  await s.page.evaluate(v => {
    aggiungiVocePreventivo();
    Object.assign(vociPreventivoDati[vociPreventivoDati.length - 1], v);
    disegnaVociPreventivo();
  }, voce);
  await attendi(150);
}
const statoEditor = s => s.page.evaluate(() => ({
  numero: numeroSoluzioniPreventivo, attiva: soluzioneAttivaPreventivo,
  qui: vociPreventivoDati.map(v => v.descrizione), altre: vociAltreSoluzioniPreventivo.map(v => soluzioneVocePreventivo(v) + ':' + v.descrizione),
  barra: !!ge('pvv-soluzioni'), aggiungi: document.querySelectorAll('#pvv-sol-aggiungi').length, duplica: !!ge('pvv-sol-duplica'),
  titolo: (ge('pvv-sol-titolo') || {}).value, vendita: (ge('pvv-totale-vendita') || {}).textContent.trim(), costo: (ge('pvv-totale-costo') || {}).textContent.trim(),
  importi: [...document.querySelectorAll('.pvv-sol-importo')].map(x => x.textContent.trim()),
  largo: document.documentElement.scrollWidth <= window.innerWidth + 1
}));
const salva = async s => { const ok = await s.page.evaluate(async () => await salvaVociPreventivo()); await attendiQuiete(s.stato, 1200); return ok; };
const soluzioniDb = id => psql(`select coalesce(string_agg(soluzione::text || ':' || descrizione, ',' order by soluzione, ordinamento), '-') from public.preventivi_voci where preventivo_id = '${id}'`);
const titoliDb = id => psql(`select coalesce(soluzioni_titoli::text, 'null') from public.preventivi where id = '${id}'`);
const totaleDb = id => psql(`select totale_imponibile::text || '|' || (select sum(quantita * prezzo_unitario)::numeric(12,2)::text from public.preventivi_voci where preventivo_id = '${id}') from public.preventivi where id = '${id}'`);

(async () => {
  fs.mkdirSync(DOWNLOAD, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  if (!SITO_PRIMA || !fs.existsSync(path.join(SITO_PRIMA, 'index.html'))) fermati('serve SOLUZIONI_SITO_PRIMA=<cartella col sito di prima (git archive HEAD)>');
  const con311 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'preventivi_voci' and column_name = 'soluzione'") === '1';
  if (SENZA_SQL && con311) fermati('SOLUZIONI_SENZA_SQL=1 ma sql/311 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con311) fermati('sql/311 non eseguito nel database di prova (o SOLUZIONI_SENZA_SQL=1)');

  const srv = await avviaSito();
  const srvPrima = await avviaSito(SITO_PRIMA);
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const urlPrima = 'http://127.0.0.1:' + srvPrima.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante');

  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi where note = '${NOTA}';
    delete from public.clienti where ragione_sociale like '${NOTA}%';`);
  pulisci();
  const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const cli = uuid(psqlAdmin(`insert into public.clienti (ragione_sociale, citta, stato, rappresentante_id) values ('${NOTA} Cliente', 'Milano', 'attivo', '${rap.id}') returning id`));
  const prev = uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi (cliente_id, commerciale_id, rappresentante_id, stato, totale_imponibile, iva_perc, note, data_emissione)
    values ('${cli}', '${com.id}', '${rap.id}', 'bozza', 1800, 22, '${NOTA}', current_date) returning id`));
  psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento) values
    ('${prev}', 'materiale', 'Porta REI 60 PROVA311', 'pz', 2, 150, 600, 0),
    ('${prev}', 'manodopera', 'Posa porte PROVA311', 'pz', 2, 100, 300, 1)`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const richiesteNuove = [];
  const segui = s => s.page.on('request', r => { if (/soluzion/i.test(decodeURIComponent(r.url())) || /soluzion/i.test(r.postData() || '')) richiesteNuove.push(r.method() + ' ' + decodeURIComponent(r.url()).slice(0, 160)); });
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  try {
    // ── Sito di prima (git HEAD): pagina e PDF di riferimento ───────────
    const p0 = await apriSito(browser, urlPrima); sessioni.push(p0);
    await p0.page.setViewport({ width: 390, height: 844 });
    await login(p0, com);
    await apriEditor(p0, prev);
    const paginaPrima = await p0.page.evaluate(() => {
      const c = ge('pvd-costi-content').cloneNode(true);
      c.querySelectorAll('.pvv-struttura, #pvv-struttura-testa, .pvv-gruppo-testa').forEach(x => x.remove());
      document.body.appendChild(c);
      const t = c.innerText.replace(/\s+/g, ' ').trim();
      c.remove();
      return t;
    });
    const pdfPrima = contenutoPdf(testoPdf(fs.readFileSync(await generaPdf(p0))));
    erroriJs(p0, 'sito di prima');
    await chiudi(p0);
    righe.push('riferimento: sito di prima (git HEAD), Acquisti a 390 px, editor e PDF di un preventivo con 2 voci');

    if (SENZA_SQL) {
      const a = await apriSito(browser, url); sessioni.push(a); segui(a);
      await a.page.setViewport({ width: 390, height: 844 });
      await login(a, com);
      await apriEditor(a, prev);
      const st = await statoEditor(a);
      const pagina = await testo(a, '#pvd-costi-content');
      if (st.barra || st.aggiungi || pagina !== paginaPrima) KO('senza: editor diverso da prima: ' + JSON.stringify({ barra: st.barra, aggiungi: st.aggiungi, uguale: pagina === paginaPrima }));
      else righe.push('Acquisti senza sql/311 (390 px): editor identico a prima (stesso testo), nessun bottone «+ Aggiungi un\'altra soluzione»');
      const pdf = contenutoPdf(testoPdf(fs.readFileSync(await generaPdf(a))));
      if (pdf !== pdfPrima) { KO('senza: PDF diverso da prima'); fs.writeFileSync(path.join(CARTELLA_OUT, 'pdf-prima.txt'), pdfPrima, 'latin1'); fs.writeFileSync(path.join(CARTELLA_OUT, 'pdf-dopo.txt'), pdf, 'latin1'); }
      else righe.push('PDF del cliente identico a quello del sito di prima');
      erroriJs(a, 'Acquisti');
      await chiudi(a);
      const t = await apriSito(browser, url); sessioni.push(t); segui(t);
      await login(t, tit);
      await apriEditor(t, prev);
      const stT = await statoEditor(t);
      await t.page.evaluate(async id => { await apriEsitoPreventivo(id, 'accettato'); }, prev);
      await attendiQuiete(t.stato, 800);
      const avvT = await t.page.evaluate(() => !!ge('mep-avviso-soluzioni'));
      if (stT.barra || stT.aggiungi || avvT) KO('senza: titolare: ' + JSON.stringify({ barra: stT.barra, aggiungi: stT.aggiungi, avvT }));
      else righe.push('titolare senza sql/311: nessun bottone, finestra «Accettato dal cliente» senza avviso');
      erroriJs(t, 'titolare');
      await chiudi(t);
      psqlAdmin(`set session_replication_role = replica; update public.preventivi set stato = 'inviato_a_rappresentante', inviato_a_rappresentante_il = now() where id = '${prev}'`);
      const r = await apriSito(browser, url); sessioni.push(r); segui(r);
      await login(r, rap);
      await r.page.evaluate(async id => { await apriEsitoPreventivo(id, 'accettato'); }, prev);
      await attendiQuiete(r.stato, 800);
      if (await r.page.evaluate(() => !!ge('mep-avviso-soluzioni'))) KO('senza: avviso al rappresentante'); else righe.push('rappresentante senza sql/311: finestra «Accettato dal cliente» senza avviso');
      erroriJs(r, 'rappresentante');
      await chiudi(r);
      if (richiesteNuove.length) KO('senza sql/311 il sito chiede le colonne nuove: ' + richiesteNuove.slice(0, 3).join(' | '));
      else righe.push('nessuna richiesta che nomini soluzione/soluzioni_titoli');
    } else {
      // ── 1. Acquisti a 390 px: una soluzione = come prima ──────────────
      const a = await apriSito(browser, url); sessioni.push(a); segui(a);
      await a.page.setViewport({ width: 390, height: 844 });
      await login(a, com);
      await apriEditor(a, prev);
      let st = await statoEditor(a);
      // F16.15 (sql/316, js/156): se nella copia c'è anche sql/316 si tolgono i suoi riquadri (gruppi, tipo di contratto)
      const pagina = (await a.page.evaluate(() => {
        const c = ge('pvd-costi-content').cloneNode(true);
        c.querySelectorAll('.pvv-struttura, #pvv-struttura-testa, .pvv-gruppo-testa').forEach(x => x.remove());
        document.body.appendChild(c);
        const t = c.innerText.replace(/\s+/g, ' ').trim();
        c.remove();
        return t;
      })).replace(" + Aggiungi un'altra soluzione", '');
      // il sito di prima può avere già js/150 (git HEAD dopo il 10/12): il bottone si toglie anche lì
      const paginaPrimaSenzaBottone = paginaPrima.replace(" + Aggiungi un'altra soluzione", '');
      if (st.barra || st.aggiungi !== 1 || pagina !== paginaPrimaSenzaBottone) KO('1a: una soluzione: ' + JSON.stringify({ barra: st.barra, aggiungi: st.aggiungi, uguale: pagina === paginaPrimaSenzaBottone }));
      else righe.push('1a. Acquisti a 390 px, una soluzione: editor come prima (stesso testo) più il solo bottone «+ Aggiungi un\'altra soluzione»');
      const pdf1 = contenutoPdf(testoPdf(fs.readFileSync(await generaPdf(a))));
      if (pdf1 !== pdfPrima) { KO('1b: PDF con una soluzione diverso da prima'); fs.writeFileSync(path.join(CARTELLA_OUT, 'pdf-prima.txt'), pdfPrima, 'latin1'); fs.writeFileSync(path.join(CARTELLA_OUT, 'pdf-una.txt'), pdf1, 'latin1'); }
      else righe.push('1b. PDF con una soluzione identico a quello del sito di prima; titoli nel database: ' + titoliDb(prev));

      // ── 2. seconda soluzione, titolo, voce, totali separati ───────────
      await a.page.click('#pvv-sol-aggiungi');
      await attendi(300);
      await a.page.type('#pvv-sol-titolo', 'Porte REI 120');
      await aggiungiVoce(a, { categoria: 'materiale', descrizione: 'Porta REI 120 PROVA311', unita_misura: 'pz', quantita: 2, costo_unitario: 300, prezzo_unitario: 850 });
      st = await statoEditor(a);
      const euro = n => a.page.evaluate(x => euroPreventivo(x), n);
      if (!st.barra || st.numero !== 2 || st.attiva !== 2 || st.qui.join() !== 'Porta REI 120 PROVA311' || st.vendita !== await euro(1700) || st.costo !== await euro(600) ||
          st.importi.join('|') !== (await euro(1800)) + '|' + (await euro(1700)) || !st.largo)
        KO('2a: seconda soluzione: ' + JSON.stringify(st));
      else righe.push('2a. «+ Aggiungi un\'altra soluzione» → schede Soluzione 1 / Soluzione 2 (390 px senza scorrimento laterale); Soluzione 2 «Porte REI 120» con la sua voce: Totali provvisori ' + st.vendita + ' (costo ' + st.costo + '), schede ' + st.importi.join(' / ') + ' (non sommate)');
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '2-acquisti-due-soluzioni-390.png'), fullPage: false });
      // prezzo a scaglioni per soluzione
      const c2 = await a.page.evaluate(() => { const c = calcoloEditorScaglioni(); return c ? { costo: c.costo, proposto: c.prezzo_proposto } : null; });
      await a.page.evaluate(() => scegliSoluzionePreventivo(1));
      await attendi(200);
      const c1 = await a.page.evaluate(() => { const c = calcoloEditorScaglioni(); return c ? { costo: c.costo, proposto: c.prezzo_proposto } : null; });
      const box1 = await testo(a, '#pvv-ricarico-scaglioni');
      await a.page.evaluate(() => scegliSoluzionePreventivo(2));
      await attendi(200);
      await a.page.evaluate(() => document.querySelector('.pvv-bottone-ricarico').click());
      await attendi(300);
      const dopoScaglioni = await a.page.evaluate(() => ({
        sol2: vociPreventivoDati.map(v => v.prezzo_unitario), sol1: vociAltreSoluzioniPreventivo.map(v => v.prezzo_unitario),
        tot2: totaleVociClientePreventivo(vociPreventivoDati)
      }));
      if (!c1 || !c2 || c1.costo !== 500 || c2.costo !== 600 || !box1 || dopoScaglioni.sol1.join() !== '600,300' || Math.abs(dopoScaglioni.tot2 - c2.proposto) > 0.001)
        KO('2b: scaglioni per soluzione: ' + JSON.stringify({ c1, c2, box1: box1.slice(0, 80), dopoScaglioni }));
      else righe.push('2b. «💶 Prezzo a scaglioni e margine» per soluzione: costo 500,00 nella Soluzione 1, 600,00 nella Soluzione 2; «📈 Applica prezzi a scaglioni» sulla Soluzione 2 → totale ' + dopoScaglioni.tot2 + ' = proposto, prezzi della Soluzione 1 invariati (600 / 300)');
      if (!(await salva(a))) KO('2c: salvataggio rifiutato: ' + await toastTesto(a));
      const sol2 = soluzioniDb(prev), tit2 = titoliDb(prev), tot2 = totaleDb(prev);
      const [tSalvato, tVoci] = tot2.split('|');
      if (sol2 !== '1:Porta REI 60 PROVA311,1:Posa porte PROVA311,2:Porta REI 120 PROVA311' || tit2 !== '{"1": "", "2": "Porte REI 120"}' || Number(tSalvato) !== Number(tVoci))
        KO('2c: database: ' + JSON.stringify({ sol2, tit2, tot2 }));
      else righe.push('2c. salvato: voci ' + sol2 + '; titoli ' + tit2 + '; totale_imponibile ' + tSalvato + ' = somma di tutte le voci (scelta A)');

      // ── 3. duplica, sposta, annulla, togli, 4 soluzioni, soluzione vuota ─
      await a.page.click('#pvv-sol-duplica');
      await attendi(300);
      st = await statoEditor(a);
      if (st.numero !== 3 || st.attiva !== 3 || st.qui.join() !== 'Porta REI 120 PROVA311' || st.titolo !== 'Copia di Porte REI 120') KO('3a: duplica: ' + JSON.stringify(st));
      else righe.push('3a. «⧉ Duplica soluzione» → Soluzione 3 «' + st.titolo + '» con la copia della voce');
      await a.page.select('.pvv-sposta-soluzione', '1');
      await attendi(300);
      const spostata = await statoEditor(a);
      await a.page.evaluate(() => annullaUltimaModificaPreventivo());
      await attendi(300);
      const annullata = await statoEditor(a);
      const s1 = x => x.altre.filter(v => v.startsWith('1:')).length;
      if (spostata.qui.length !== 0 || s1(spostata) !== 3 || annullata.attiva !== 3 || annullata.qui.length !== 1 || s1(annullata) !== 2)
        KO('3b: sposta e annulla: ' + JSON.stringify({ spostata, annullata }));
      else righe.push('3b. «↔ Sposta in…» Soluzione 1: la voce passa alla Soluzione 1 (3 voci), la 3 resta vuota; «Annulla ultima modifica» la rimette nella Soluzione 3');
      await a.page.click('#pvv-sol-togli');
      await attendi(300);
      const rifiutoTogli = await toastTesto(a);
      st = await statoEditor(a);
      if (st.numero !== 3 || !/prima spostala/.test(rifiutoTogli)) KO('3c: togli con voci: ' + JSON.stringify({ n: st.numero, rifiutoTogli }));
      else righe.push('3c. «🗑️ Togli questa soluzione» con una voce → rifiutato: "' + rifiutoTogli.slice(0, 80) + '…"');
      await a.page.click('#pvv-sol-aggiungi');
      await attendi(300);
      st = await statoEditor(a);
      if (st.numero !== 4 || st.attiva !== 4 || st.aggiungi !== 0 || st.duplica || st.qui.length !== 0) KO('3d: quarta soluzione: ' + JSON.stringify(st));
      else righe.push('3d. quarta soluzione (vuota): niente più «+ Aggiungi» né «⧉ Duplica» (massimo 4)');
      if (!(await salva(a))) KO('3e: soluzione vuota blocca il salvataggio: ' + await toastTesto(a));
      const sol3 = soluzioniDb(prev), tit3 = titoliDb(prev);
      if (sol3.split(',').map(x => x.split(':')[0]).join() !== '1,1,2,3' || tit3 !== '{"1": "", "2": "Porte REI 120", "3": "Copia di Porte REI 120", "4": ""}') KO('3e: database: ' + JSON.stringify({ sol3, tit3 }));
      else righe.push('3e. salvato con la Soluzione 4 vuota (nessun blocco): voci nelle soluzioni 1,1,2,3; titoli ' + tit3);
      // PDF con 3 soluzioni (la 4 vuota non va nel PDF)
      const totali = (await a.page.evaluate(() => [1, 2, 3].map(k => { const t = totaleClienteSoluzionePreventivo(k); return { imp: euroPreventivo(t), tot: euroPreventivo(t * 1.22) }; })))
        .map(t => ({ imp: t.imp.replace(/[\u00a0\u202f]/g, ' '), tot: t.tot.replace(/[\u00a0\u202f]/g, ' ') }));
      const filePdf = await generaPdf(a);
      fs.copyFileSync(filePdf, path.join(CARTELLA_OUT, '3-pdf-tre-soluzioni.pdf'));
      const tp = testoLeggibilePdf(filePdf);
      const attesi = ['Soluzioni alternative: il totale vale per la soluzione scelta (le 3 soluzioni non si sommano).', 'Soluzione 1', 'Soluzione 2 – Porte REI 120', 'Soluzione 3 – Copia di Porte REI 120']
        .concat(totali.map((t, i) => 'Totale soluzione ' + (i + 1) + ': ' + t.tot)).concat(totali.map(t => 'Imponibile: ' + t.imp));
      const mancano = attesi.filter(x => !tp.includes(x));
      if (mancano.length || /Totale preventivo/.test(tp) || /Soluzione 4/.test(tp)) KO('3f: PDF: mancano ' + JSON.stringify(mancano) + (/Totale preventivo/.test(tp) ? ' + c\'è "Totale preventivo"' : '') + (/Soluzione 4/.test(tp) ? ' + c\'è la Soluzione 4' : ''));
      else righe.push('3f. PDF scaricato e letto (pdftotext): riga «Soluzioni alternative…», 3 titoli, ognuno con Imponibile / IVA / ' + totali.map((t, i) => 'Totale soluzione ' + (i + 1) + ' ' + t.tot).join(', ') + '; nessun «Totale preventivo», Soluzione 4 vuota assente');
      // togli la soluzione vuota
      await a.page.click('#pvv-sol-togli');
      await attendi(300);
      st = await statoEditor(a);
      if (st.numero !== 3 || st.attiva !== 3) KO('3g: togli la vuota: ' + JSON.stringify(st));
      else righe.push('3g. «🗑️ Togli questa soluzione» sulla Soluzione 4 vuota → 3 soluzioni');
      // margine di una soluzione sotto il minimo: niente PDF, finestra dello sblocco
      await a.page.evaluate(() => { vociPreventivoDati[0].prezzo_unitario = 320; disegnaVociPreventivo(); });
      await salva(a);
      const primaBlocco = fs.readdirSync(DOWNLOAD).length;
      await a.page.evaluate(() => { const b = [...document.querySelectorAll('#pvd-costi-content button')].find(x => /generaPreventivoClientePDF/.test(x.getAttribute('onclick') || '')); b.click(); });
      await attendiQuiete(a.stato, 2500);
      const blocco = await a.page.evaluate(() => ({ aperta: !!ge('m-sblocco-margine') && ge('m-sblocco-margine').classList.contains('on'), testo: (ge('sbm-spiegazione') || {}).innerText || '' }));
      if (!blocco.aperta || !/Soluzione 3/.test(blocco.testo) || fs.readdirSync(DOWNLOAD).length !== primaBlocco) KO('3h: margine per soluzione: ' + JSON.stringify(blocco).slice(0, 300));
      else righe.push('3h. Soluzione 3 a 320 € (costo 300): PDF fermato, finestra dello sblocco: "' + blocco.testo.split('\n')[0].slice(0, 150) + '"');
      await a.page.evaluate(() => { closeM('m-sblocco-margine'); scegliSoluzionePreventivo(3); vociPreventivoDati[0].prezzo_unitario = 850; disegnaVociPreventivo(); });
      await salva(a);
      st = await statoEditor(a);
      if (!st.largo) KO('3i: a 390 px la pagina scorre di lato');
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '3-acquisti-tre-soluzioni-390.png'), fullPage: false });
      erroriJs(a, 'Acquisti');
      await chiudi(a);

      // ── 4. titolare ─────────────────────────────────────────────────────
      const t = await apriSito(browser, url); sessioni.push(t);
      await login(t, tit);
      await apriEditor(t, prev);
      st = await statoEditor(t);
      if (!st.barra || st.numero !== 3 || st.attiva !== 1 || st.titolo !== '' || st.importi.length !== 3) KO('4a: titolare editor: ' + JSON.stringify(st));
      else righe.push('4a. titolare: schede delle 3 soluzioni (' + st.importi.join(' / ') + '), titolo modificabile');
      await t.page.evaluate(() => scegliSoluzionePreventivo(2));
      await attendi(200);
      await t.page.evaluate(() => { const i = ge('pvv-sol-titolo'); i.value = ''; });
      await t.page.type('#pvv-sol-titolo', 'Porte REI 120 (consigliata)');
      if (!(await salva(t))) KO('4b: titolare non salva: ' + await toastTesto(t));
      const tit4 = titoliDb(prev);
      if (!/"2": "Porte REI 120 \(consigliata\)"/.test(tit4)) KO('4b: titolo del titolare: ' + tit4); else righe.push('4b. titolare rinomina la Soluzione 2: ' + tit4);
      await t.page.evaluate(async id => { await apriEsitoPreventivo(id, 'accettato'); }, prev);
      await attendiQuiete(t.stato, 800);
      const avvT = await testo(t, '#mep-avviso-soluzioni');
      await t.page.evaluate(() => closeM('m-esito-preventivo'));
      await t.page.evaluate(async id => { await apriEsitoPreventivo(id, 'rifiutato'); }, prev);
      await attendiQuiete(t.stato, 600);
      const avvRif = await t.page.evaluate(() => !!ge('mep-avviso-soluzioni'));
      await t.page.evaluate(() => closeM('m-esito-preventivo'));
      if (!/3 soluzioni alternative/.test(avvT) || !/tutte le voci/.test(avvT) || avvRif) KO('4c: avviso accettazione: ' + JSON.stringify({ avvT, avvRif }));
      else righe.push('4c. titolare, «Accettato dal cliente»: avviso "' + avvT.slice(0, 160) + '…"; «Rifiutato»: nessun avviso; flusso invariato');
      erroriJs(t, 'titolare');
      await chiudi(t);

      // ── 5. rappresentante ───────────────────────────────────────────────
      psqlAdmin(`set session_replication_role = replica; update public.preventivi set stato = 'inviato_a_rappresentante', inviato_a_rappresentante_il = now() where id = '${prev}'`);
      const r = await apriSito(browser, url); sessioni.push(r);
      await login(r, rap);
      const daConsole = await r.page.evaluate(async id => {
        const v = await db.from('preventivi_voci').select('*').eq('preventivo_id', id);
        const p = await db.rpc('dati_pdf_preventivo_cliente', { p_preventivo: id });
        return { voci: v.error ? v.error.code : v.data.length, rpc: p.error ? p.error.message : (p.data.voci || []).map(x => x.soluzione).join(','),
                 costi: p.data ? (p.data.voci || []).some(x => 'costo_unitario' in x) : null, titoli: p.data && p.data.preventivo ? JSON.stringify(p.data.preventivo.soluzioni_titoli) : null };
      }, prev);
      if (daConsole.voci !== 0 || daConsole.rpc !== '1,1,2,3' || daConsole.costi !== false || !/consigliata/.test(daConsole.titoli || '')) KO('5a: rappresentante da console: ' + JSON.stringify(daConsole));
      else righe.push('5a. rappresentante da console: 0 voci lette dalla tabella; dati del PDF con soluzione ' + daConsole.rpc + ', senza costi, titoli ' + daConsole.titoli);
      const fileRap = await generaPdf(r, () => r.page.evaluate(async id => {
        const letto = await db.rpc('dati_pdf_preventivo_cliente', { p_preventivo: id });
        await generaPreventivoClientePDF({ preventivo: letto.data.preventivo, voci: letto.data.voci || [] });
      }, prev));
      const tpr = testoLeggibilePdf(fileRap);
      if (!/Soluzioni alternative: il totale vale per la soluzione scelta \(le 3/.test(tpr) || !/Soluzione 2 – Porte REI 120 \(consigliata\)/.test(tpr) || !/Totale soluzione 3:/.test(tpr) || /Totale preventivo/.test(tpr))
        KO('5b: PDF rifatto dal rappresentante: ' + tpr.slice(0, 300));
      else righe.push('5b. PDF rifatto dal rappresentante (dati_pdf_preventivo_cliente, come lo sconto di js/69): 3 soluzioni con i loro totali');
      await r.page.evaluate(async id => { await apriEsitoPreventivo(id, 'accettato'); }, prev);
      await attendiQuiete(r.stato, 800);
      const avvR = await testo(r, '#mep-avviso-soluzioni');
      if (!/3 soluzioni alternative/.test(avvR)) KO('5c: avviso al rappresentante: ' + avvR); else righe.push('5c. rappresentante, «Accettato dal cliente»: stesso avviso (3 soluzioni)');
      const barraRap = await r.page.evaluate(() => !!ge('pvv-soluzioni') || !!ge('pvv-sol-aggiungi'));
      if (barraRap) KO('5d: il rappresentante vede i comandi delle soluzioni'); else righe.push('5d. rappresentante: nessun comando delle soluzioni');
      erroriJs(r, 'rappresentante');
      await chiudi(r);
    }
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close(); srvPrima.close();
    try { pulisci(); righe.push('pulizia: cliente, preventivo e voci di prova tolti'); } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/311)' : ' (con sql/311)'));
})();
