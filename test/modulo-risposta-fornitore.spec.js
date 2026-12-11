#!/usr/bin/env node
// F16.14 - richiesta al fornitore con descrizione standard per posizione e
// modulo Excel di risposta (js/155, sql/315; PDF di js/18f e js/73, catalogo
// di js/55). Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una
// COPIA: SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>).
// Con sql/315 (e sql/241 per l'incolla):
//  1. ingegnere: «📝 Testi per i fornitori» in Verifiche tecniche (il
//     catalogo no), segnaposto, testo salvato nel database;
//  2. titolare: nel catalogo il campo «📝 Testo standard...» con quel testo;
//  3. Acquisti (commerciale) a 390 px: bottoni «📊 Scarica modulo di
//     risposta (Excel)» e «✉️ Copia testo della mail» accanto al PDF, dentro
//     lo schermo; PDF con 10 P-xx descritte dal testo standard, colonne
//     Unità/Classe/Componenti, PDF come prima (indirizzo, referente e telefono: decisione dell'11/12), SENZA nome del
//     cliente, indirizzo dei lavori, referente e telefono; modulo Excel con 4
//     fogli (Posizioni con 10 righe, colonne nostre bloccate e del fornitore
//     sbloccate, menu S/N; Voci in più; Condizioni; _id nascosto con id,
//     revisione, P-xx e codice di controllo giusto); testo della mail con la
//     frase del modulo; riga del modulo incollata in «📋 Incolla da Excel»;
//  4. lavorazione senza testo standard: PDF con la tabella di prima;
//  5. titolare a 1280 px: modulo scaricato.
// Con MODULO_RISPOSTA_SENZA_SQL=1 (dopo il ROLLBACK di sql/315): niente
// bottone dell'ingegnere, niente campo nel catalogo, PDF con la tabella di
// prima ma senza dati del cliente, modulo con la descrizione di oggi.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node modulo-risposta-fornitore.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-modulo-risposta-fornitore');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.14';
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
function avviaSito() {
  return new Promise(ok => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/') p = '/index.html';
      const file = path.normalize(path.join(SITO, p));
      // Niente fuori dal sito e niente cartelle private (sql/, test/, .git)
      if (!file.startsWith(SITO + path.sep) || /^\/(sql|test|\.git|gestione-task|supabase)(\/|$)/.test(p) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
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





// ── Prova F16.14 ───────────────────────────────────────────────────────
const vm = require('vm');
const SENZA_SQL = CONF.MODULO_RISPOSTA_SENZA_SQL === '1';
const NOTA = 'PROVA F16.14';
const q = s => "'" + String(s).replace(/'/g, "''") + "'";
const attendi2 = ms => new Promise(r => setTimeout(r, ms));
const TESTO_STD = 'Porta tagliafuoco {rei} {tipologia}, luce {misure}, {ubicazione}, ref. {referente_lavori}';
async function apriFornitori(s, preventivoId) {
  await s.page.evaluate(async id => { await openPreventivoDetail(id); }, preventivoId);
  await attendiQuiete(s.stato, 1200);
  await s.page.evaluate(() => { const t = [...document.querySelectorAll('#pg-preventivo-detail .tab')].find(x => /Fornitori/.test(x.textContent)); if (t) t.click(); });
  await attendiQuiete(s.stato, 1500);
}
function attendiDownload(cartella, estensione, ms) {
  return new Promise((ok, ko) => {
    const t0 = Date.now();
    const giro = () => {
      const nuovi = fs.readdirSync(cartella).filter(f => f.endsWith(estensione));
      if (nuovi.length) return setTimeout(() => ok(nuovi[0]), 500);
      if (Date.now() - t0 > ms) return ko(new Error('nessun ' + estensione + ' scaricato'));
      setTimeout(giro, 200);
    };
    giro();
  });
}
function svuotaDownload() {
  const cartella = path.join(CARTELLA_OUT, 'download');
  fs.readdirSync(cartella).forEach(f => fs.unlinkSync(path.join(cartella, f)));
  return cartella;
}
async function generaPdf(s, sel) {
  const cartella = svuotaDownload();
  await s.page.evaluate(id => { document.querySelector('button[onclick="generaRichiestaQuotazionePDF(\'' + id + '\')"]').click(); }, sel);
  const nome = await attendiDownload(cartella, '.pdf', 30000);
  await attendiQuiete(s.stato, 800);
  return { nome, testo: fs.readFileSync(path.join(cartella, nome)).toString('latin1').replace(/\\/g, '') };
}
async function scaricaModulo(s, sel) {
  const cartella = svuotaDownload();
  await s.page.evaluate(() => { ge('toast').textContent = ''; });
  await s.page.evaluate(id => { document.querySelector('[data-modulo-risposta="' + id + '"]').click(); }, sel);
  const nome = await attendiDownload(cartella, '.xlsx', 30000);
  await attendiQuiete(s.stato, 500);
  const toastTesto = await s.page.evaluate(() => ge('toast').textContent);
  const file = path.join(CARTELLA_OUT, nome);
  fs.copyFileSync(path.join(cartella, nome), file);
  return { nome, file, toast: toastTesto };
}
// Lettura del modulo con openpyxl (protezione delle celle, fogli nascosti)
function leggiModulo(file) {
  const codice = `
import json, sys, openpyxl
wb = openpyxl.load_workbook(sys.argv[1])
out = {'fogli': [], 'stato': {}, 'protetto': {}}
for ws in wb.worksheets:
    out['fogli'].append(ws.title); out['stato'][ws.title] = ws.sheet_state; out['protetto'][ws.title] = bool(ws.protection.sheet)
p = wb['Posizioni']
out['righe'] = [[c.value for c in r] for r in p.iter_rows(min_row=1, max_row=p.max_row)]
out['bloccate'] = [p.cell(row=2, column=c).protection.locked for c in range(1, 22)]
out['bloccate_ultima'] = [p.cell(row=p.max_row, column=c).protection.locked for c in range(1, 22)]
out['sn'] = [str(d.sqref) for d in p.data_validations.dataValidation]
out['congela'] = p.freeze_panes
out['id'] = {r[0].value: r[1].value for r in wb['_id'].iter_rows(min_row=2)}
out['voci'] = [c.value for c in wb['Voci in più'][1]]
out['voci_bloccata'] = wb['Voci in più']['A2'].protection.locked
out['condizioni'] = [r[0].value for r in wb['Condizioni'].iter_rows(min_row=5)]
out['cond_risposta_bloccata'] = wb['Condizioni']['B5'].protection.locked
print(json.dumps(out, default=str))
`;
  const r = spawnSync('python3', ['-c', codice, file], { encoding: 'utf8', cwd: os.tmpdir() });
  if (r.status !== 0) throw new Error('openpyxl: ' + (r.stderr || r.stdout).slice(0, 300));
  return JSON.parse(r.stdout);
}
// codice di controllo atteso, con la funzione del sito (js/155)
function codiceAtteso(id, rev, codici) {
  const ctx = { console, Math, Number, String, Array, Object, RegExp, Date, TextDecoder, TextEncoder, Uint8Array };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(SITO, 'js/155-modulo-risposta-fornitore.js'), 'utf8') + '\n;this.cc = codiceControlloModulo;', ctx);
  return ctx.cc(id, rev, codici);
}

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con315 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'lavorazioni' and column_name = 'testo_standard_richiesta'") === '1';
  const con241 = psql("select to_regclass('public.preventivi_fornitori_offerte') is not null") === 't';
  if (SENZA_SQL && con315) fermati('MODULO_RISPOSTA_SENZA_SQL=1 ma sql/315 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con315) fermati('sql/315 non eseguito nel database di prova (o MODULO_RISPOSTA_SENZA_SQL=1)');
  if (psql("select to_regclass('public.progetti_tecnici_posizioni') is not null") !== 't') fermati('sql/76 (posizioni) non eseguito');
  if (spawnSync('python3', ['-c', 'import openpyxl'], { cwd: os.tmpdir() }).status !== 0) fermati('serve python3 con openpyxl');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), ing = primo('ingegnere');
  if (!tit || !com || !ing) fermati('servono titolare, commerciale e ingegnere attivi');

  // Preventivo in bozza con progetto senza schede né fornitori (copia: si può cambiare)
  const cand = psql("select pr.id || '|' || pr.progetto_tecnico_id || '|' || coalesce(c.ragione_sociale, '') from public.preventivi pr join public.clienti c on c.id = pr.cliente_id " +
    "where pr.progetto_tecnico_id is not null and pr.stato = 'bozza' and length(coalesce(c.ragione_sociale, '')) >= 4 " +
    "and not exists (select 1 from public.progetti_tecnici_schede s where s.progetto_tecnico_id = pr.progetto_tecnico_id) " +
    "and not exists (select 1 from public.preventivi_fornitori f where f.preventivo_id = pr.id) order by pr.creato_il desc limit 1");
  if (!cand) fermati('serve un preventivo in bozza con progetto tecnico senza schede');
  const [prev, progetto, cliente] = cand.split('|');
  const lavorazioneVecchia = con315 ? psql("select coalesce(testo_standard_richiesta, '') from public.lavorazioni where codice = 'porte_rei'") : '';
  psqlAdmin(`set session_replication_role = replica; update public.preventivi set commerciale_id = ${q(com.id)} where id = ${q(prev)};
    update public.regole_smistamento set attiva = false where attiva`);
  if (con315) psqlAdmin("update public.lavorazioni set testo_standard_richiesta = null where codice = 'porte_rei'");
  const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const scheda = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati, stato)
    values (${q(progetto)}, 'porte_rei', 1, ${q(JSON.stringify({ nome_scheda: 'Piano terra', tipo_richiesta: 'definitiva', tipo_intervento: 'fornitura_e_posa', rei: 'rei_120',
    tipologia: 'battente_doppio', quantita: 10, larghezza: 140, altezza: 210, maniglione: 'si', chiudiporta: 'si',
    indirizzo_lavori: 'Via Segretissima 12, 00100 Roma (RM)', referente_lavori: 'Mario Referentino', telefono_referente: '3339988776' }))}::jsonb, 'bozza') returning id`));
  const valori = Array.from({ length: 10 }, (_, i) => `(${q(progetto)}, ${q(scheda)}, ${i + 1}, 'Corridoio ${i + 1}', 1, '{"larghezza":${120 + i},"altezza":210}'::jsonb)`).join(',');
  psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values ${valori}`);
  // il bottone del PDF c'è solo con almeno un allegato nel progetto (non spuntato)
  psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_allegati (progetto_id, nome_file, storage_path, mime_type, dimensione, caricato_da)
    values (${q(progetto)}, 'pianta-${NOTA}.pdf', 'prova/f1614.pdf', 'application/pdf', 100, ${q(com.id)})`);
  const forn = uuid(psqlAdmin(`insert into public.fornitori (ragione_sociale) values ('${NOTA} Porte') returning id`));
  const sel = uuid(psqlAdmin(`insert into public.preventivi_fornitori (preventivo_id, fornitore_id, tipologia, stato) values (${q(prev)}, ${q(forn)}, 'Porte REI', 'da_contattare') returning id`));
  righe.push('preparato: preventivo con scheda porte REI (REI 120, luogo e referente del cliente), 10 posizioni P-01…P-10, un fornitore' + (SENZA_SQL ? ' (SENZA sql/315)' : ''));

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    // ── 1. Ingegnere: testo standard ──
    const g = await apriSito(browser, url); sessioni.push(g);
    await login(g, ing);
    await g.page.evaluate(() => gotoPage('verifiche-tecniche'));
    await attendiQuiete(g.stato, 1500);
    const bt = await g.page.evaluate(() => ({
      testi: !!ge('vt-testi-fornitori-btn') && getComputedStyle(ge('vt-testi-fornitori-btn')).display !== 'none',
      catalogo: !!ge('vt-catalogo-btn') && getComputedStyle(ge('vt-catalogo-btn')).display !== 'none'
    }));
    if (SENZA_SQL) {
      if (bt.testi) KO('senza sql/315 l\'ingegnere vede «📝 Testi per i fornitori»');
      else righe.push('ingegnere senza sql/315: nessun bottone 📝 (catalogo ' + (bt.catalogo ? 'visibile' : 'nascosto') + ' come prima)');
    } else if (!bt.testi || bt.catalogo) KO('ingegnere: bottoni ' + JSON.stringify(bt));
    else {
      await g.page.click('#vt-testi-fornitori-btn');
      await attendiQuiete(g.stato, 800);
      await g.page.evaluate(() => { const s = ge('tsr-scelta'); s.value = 'porte_rei'; s.dispatchEvent(new Event('change', { bubbles: true })); });
      await attendi2(300);
      const testo = TESTO_STD.replace(', {ubicazione}', ', ');
      await g.page.evaluate(t => { const a = ge('tsr-testo-standard'); a.value = t; a.selectionStart = a.selectionEnd = t.indexOf(', ref.'); }, testo);
      // il segnaposto {ubicazione} inserito col bottone, dove c'è il cursore
      await g.page.evaluate(() => { [...document.querySelectorAll('#m-testi-fornitori button')].find(b => b.textContent.trim() === '{ubicazione}').click(); });
      const scritto = await g.page.evaluate(() => ({ testo: ge('tsr-testo-standard').value, anteprima: ge('tsr-testo-standard-anteprima').textContent }));
      await g.page.screenshot({ path: path.join(CARTELLA_OUT, 'ingegnere-testi.png') });
      await g.page.evaluate(() => [...document.querySelectorAll('#m-testi-fornitori button')].find(b => /Salva testo/.test(b.textContent)).click());
      await attendiQuiete(g.stato, 1000);
      const db = psql("select testo_standard_richiesta from public.lavorazioni where codice = 'porte_rei'");
      if (scritto.testo !== TESTO_STD) KO('segnaposto non inserito: ' + scritto.testo);
      if (db !== scritto.testo || !/\[Ubicazione\]/.test(scritto.anteprima)) KO('testo dell\'ingegnere: db «' + db + '» anteprima «' + scritto.anteprima + '»');
      else righe.push('ingegnere: «📝 Testi per i fornitori» (catalogo nascosto), segnaposto {ubicazione} inserito col bottone, anteprima, testo salvato: «' + db + '»');
    }
    await chiudi(g);

    // ── 2. Titolare: campo nel catalogo ──
    const t = await apriSito(browser, url); sessioni.push(t);
    await login(t, tit);
    await t.page.evaluate(async () => { await apriCatalogoLavorazioni('porte_rei'); });
    await attendiQuiete(t.stato, 800);
    const cat = await t.page.evaluate(() => ({ campo: ge('cl-testo-standard') ? ge('cl-testo-standard').value : null, testiBtn: !!ge('vt-testi-fornitori-btn') && getComputedStyle(ge('vt-testi-fornitori-btn')).display !== 'none' }));
    if (SENZA_SQL ? cat.campo !== null : cat.campo !== psql("select testo_standard_richiesta from public.lavorazioni where codice = 'porte_rei'")) KO('catalogo del titolare: ' + JSON.stringify(cat));
    else righe.push(SENZA_SQL ? 'titolare senza sql/315: catalogo senza il campo del testo standard' : 'titolare: nel catalogo il campo «📝 Testo standard per la richiesta al fornitore» con il testo dell\'ingegnere');
    if (!SENZA_SQL) {
      // il titolare lo salva dal catalogo (stesso testo) con «💾 Salva lavorazione»
      await t.page.evaluate(async () => { await salvaLavorazioneCatalogo(); });
      await attendiQuiete(t.stato, 800);
      if (psql("select testo_standard_richiesta from public.lavorazioni where codice = 'porte_rei'") !== cat.campo) KO('titolare: «💾 Salva lavorazione» ha cambiato il testo');
      else righe.push('titolare: «💾 Salva lavorazione» salva anche il testo standard');
    }
    await t.page.evaluate(() => closeM('m-catalogo-lavorazioni'));

    // ── 3. Acquisti a 390 px ──
    const s = await apriSito(browser, url); sessioni.push(s);
    await s.page.setViewport({ width: 390, height: 900 });
    try { await s.contesto.overridePermissions(new URL(url).origin, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']); } catch (e) { /* prompt di riserva */ }
    await login(s, com);
    await apriFornitori(s, prev);
    const b = await s.page.evaluate(id => {
      const bott = ['button[onclick="generaRichiestaQuotazionePDF(\'' + id + '\')"]', '[data-modulo-risposta="' + id + '"]', '[data-mail-richiesta="' + id + '"]'].map(x => document.querySelector(x));
      return { ci: bott.map(x => !!x), dentro: bott.every(x => x && x.getBoundingClientRect().right <= window.innerWidth + 1 && x.getBoundingClientRect().width > 0),
        largo: document.scrollingElement.scrollWidth - window.innerWidth, testo: bott[1] ? bott[1].textContent.trim() : '' };
    }, sel);
    await s.page.evaluate(id => document.querySelector('[data-modulo-risposta="' + id + '"]').scrollIntoView({ block: 'center' }), sel);
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'acquisti-390.png') });
    if (!b.ci.every(Boolean) || !b.dentro || b.largo > 0 || b.testo !== '📊 Scarica modulo di risposta (Excel)') KO('390 px: ' + JSON.stringify(b));
    else righe.push('Acquisti a 390 px: «📄 Genera PDF richiesta», «📊 Scarica modulo di risposta (Excel)», «✉️ Copia testo della mail» dentro lo schermo, niente scorrimento di lato');

    // PDF
    const pdf = await generaPdf(s, sel);
    const nel = x => pdf.testo.includes(x);
    // Decisione di Erika dell'11/12: il PDF resta come prima (indirizzo dei
    // lavori, referente e telefono ci sono; il nome del cliente non c'era già)
    const mancanti = ['Via Segretissima', 'Referentino', '3339988776'].filter(x => !nel(x));
    if (mancanti.length) KO('PDF senza i dati di prima: ' + mancanti.join(', '));
    else righe.push('PDF come prima: indirizzo dei lavori, referente e telefono presenti');
    if (cliente && nel(cliente)) KO('PDF con il nome del cliente');
    if (nel('Luogo dei lavori:')) KO('PDF con la riga «Luogo dei lavori:» tolta l\'11/12');
    const pIn = Array.from({ length: 10 }, (_, i) => 'P-' + String(i + 1).padStart(2, '0')).filter(x => !nel(x));
    if (SENZA_SQL) {
      if (!nel('Altri dati') || nel('Componenti richiesti') || pIn.length) KO('senza sql/315 PDF non come prima: ' + pIn.join(','));
      else righe.push('PDF senza sql/315: tabella delle posizioni di prima (10 P-xx)');
    } else if (!nel('Componenti richiesti') || !nel('Porta tagliafuoco') || !nel('Corridoio 7') || !nel('ref. ') || pIn.length || nel('Altri dati')) KO('PDF con testo standard: ' + pIn.join(','));
    else righe.push('PDF: 10 P-xx con descrizione standard («Porta tagliafuoco … Corridoio N, ref. —»), colonne Q.tà, Unità, Classe, Componenti richiesti');
    fs.copyFileSync(path.join(CARTELLA_OUT, 'download', pdf.nome), path.join(CARTELLA_OUT, 'richiesta-acquisti.pdf'));

    // Modulo Excel
    const mod = await scaricaModulo(s, sel);
    const x = leggiModulo(mod.file);
    const rev = Number(psql(`select greatest(richiesta_versione, 1) from public.preventivi_fornitori where id = ${q(sel)}`));
    const codici = Array.from({ length: 10 }, (_, i) => 'P-' + String(i + 1).padStart(2, '0'));
    const dati = x.righe.slice(1);
    const probl = [];
    if (JSON.stringify(x.fogli) !== JSON.stringify(['Posizioni', 'Voci in più', 'Condizioni', '_id'])) probl.push('fogli ' + x.fogli.join(','));
    if (x.stato._id !== 'hidden' || x.stato.Posizioni !== 'visible') probl.push('stato ' + JSON.stringify(x.stato));
    if (!x.protetto.Posizioni || x.protetto['Voci in più']) probl.push('protezione ' + JSON.stringify(x.protetto));
    if (dati.length !== 10 || dati.map(r => r[0]).join(',') !== codici.join(',')) probl.push('righe ' + dati.map(r => r[0]).join(','));
    if (x.righe[0].length !== 21 || x.righe[0][6] !== 'Quotata (S/N)' || x.righe[0][20] !== 'Note') probl.push('colonne ' + x.righe[0].join('|'));
    if (x.bloccate.slice(0, 6).some(v => !v) || x.bloccate.slice(6).some(v => v) || x.bloccate_ultima.slice(0, 6).some(v => !v) || x.bloccate_ultima.slice(6).some(v => v)) probl.push('bloccate ' + x.bloccate.join(','));
    if (x.sn.join(' ') !== 'G2:G11 S2:S11') probl.push('menu S/N ' + x.sn.join(' '));
    if (x.congela !== 'B2') probl.push('riquadri ' + x.congela);
    if (x.id.id_richiesta !== sel || Number(x.id.revisione) !== rev || x.id.posizioni !== codici.join(',') || x.id.codice_controllo !== codiceAtteso(sel, rev, codici)) probl.push('_id ' + JSON.stringify(x.id));
    if (x.voci.slice(0, 5).join('|') !== 'Codice produttore|Descrizione|Quantità|Prezzo di listino (€)|Sconto (es. 50+10)' || x.voci_bloccata) probl.push('voci in più ' + x.voci.join('|'));
    const cond = ['Validità dell’offerta', 'Consegna', 'Trasporto', 'Imballo', 'Scarico con sponda idraulica', 'Minimo d’ordine', 'Pagamento', 'Aumenti di prezzo', 'Totale dell’offerta'];
    if (x.condizioni.join('|') !== cond.join('|') || x.cond_risposta_bloccata) probl.push('condizioni ' + x.condizioni.join('|'));
    const d7 = dati[6] || [];
    if (SENZA_SQL ? !/Corridoio 7/.test(d7[1]) || /Porta tagliafuoco/.test(d7[1]) : !/^Porta tagliafuoco .*, luce 126 × 210 cm, Corridoio 7, ref\. —$/.test(d7[1])) probl.push('descrizione P-07 «' + d7[1] + '»');
    if (d7[2] !== 1 || d7[3] !== 'pz' || d7[4] !== 'REI 120' || !/Maniglione antipanico/.test(d7[5]) || !/Chiudiporta/.test(d7[5])) probl.push('P-07 ' + d7.slice(2, 6).join('|'));
    if (dati.some(r => r.join(' ').match(/Segretissima|Referentino|3339988776/))) probl.push('dati del cliente nel modulo');
    if (probl.length) KO('modulo Excel: ' + probl.join(' ; '));
    else righe.push('modulo Excel «' + mod.nome + '»: 4 fogli (Posizioni, Voci in più, Condizioni, _id nascosto), 10 P-xx, colonne A-F bloccate e G-U sbloccate, menu S/N, riquadri bloccati in B2, _id con id, revisione ' + rev + ', P-01…P-10 e codice ' + x.id.codice_controllo + ' (giusto); P-07: «' + d7[1] + '», 1 pz, REI 120, ' + d7[5]);

    // Testo della mail
    await s.page.evaluate(() => { ge('toast').textContent = ''; });
    const nDialoghi = s.stato.dialoghi.length;
    await s.page.evaluate(id => document.querySelector('[data-mail-richiesta="' + id + '"]').click(), sel);
    await attendiQuiete(s.stato, 800);
    const mail = await s.page.evaluate(async () => { try { return await navigator.clipboard.readText(); } catch (e) { return ''; } });
    const dialogo = s.stato.dialoghi.slice(nDialoghi).join(' ');
    const testoMail = mail || await s.page.evaluate(async id => testoMailRichiesta(await datiModuloRisposta(id), ''), sel);
    if (!testoMail.includes('Rispondete compilando il modulo allegato; le offerte nel modulo hanno la precedenza.') || !testoMail.includes('RQ-')) KO('testo della mail: ' + testoMail);
    else righe.push('«✉️ Copia testo della mail»: ' + (mail ? 'copiato negli appunti' : 'finestra per copiarlo (' + dialogo.slice(0, 40) + ')') + ', con «Rispondete compilando il modulo allegato; le offerte nel modulo hanno la precedenza.»');

    // Incolla da Excel (js/152, serve sql/241)
    if (con241) {
      await s.page.evaluate(async id => { await apriOffertaRapida(id); }, sel);
      await attendiQuiete(s.stato, 1000);
      const riga = ['P-03', 'Porta', '1', 'pz', 'REI 120', 'Maniglione', 'S', 'Ninz', 'COD-9', 'Porta Ninz REI 120', '1', 'pz', '', '1.250,00', '50+10', '', 'REI 120', 'DoP 77', 'S', '4', 'nota'].join('\t');
      const inc = await s.page.evaluate(r => {
        apriIncollaOffertaRapida(true);
        const aiuto = ge('ofv-incolla').innerText;
        ge('ofv-incolla-testo').value = r;
        incollaExcelOffertaRapida();
        const x = OFV.righe.find(y => y.codice_posizione === 'P-03') || {};
        return { codice: x.codice_articolo, prodotto: x.prodotto, listino: x.prezzo_listino, sconto: x.sconto_testo, aiuto, n: OFV.righe.length };
      }, riga);
      await s.page.evaluate(() => closeM('m-offerta-fornitore'));
      if (inc.codice !== 'COD-9' || inc.prodotto !== 'Porta Ninz REI 120' || Number(inc.listino) !== 1250 || inc.sconto !== '50+10' || inc.n !== 10 || !/modulo di risposta/.test(inc.aiuto)) KO('incolla della riga del modulo: ' + JSON.stringify(inc));
      else righe.push('«📋 Incolla da Excel»: riga intera del foglio Posizioni → P-03 codice COD-9, «Porta Ninz REI 120», listino 1250, sconto 50+10 (10 posizioni, nessuna nuova)');
    }

    // ── 4. Lavorazione senza testo standard: PDF di prima ──
    if (!SENZA_SQL) {
      psqlAdmin("update public.lavorazioni set testo_standard_richiesta = null where codice = 'porte_rei'");
      await s.page.evaluate(async () => { await caricaCatalogoLavorazioni(true); });
      const pdf2 = await generaPdf(s, sel);
      if (!pdf2.testo.includes('Altri dati') || pdf2.testo.includes('Componenti richiesti') || !pdf2.testo.includes('Referentino')) KO('senza testo standard il PDF non è quello di prima');
      else righe.push('lavorazione senza testo standard: PDF con la tabella di prima (Ubicazione, Misure, Altri dati), indirizzo e referente come prima');
      psqlAdmin(`update public.lavorazioni set testo_standard_richiesta = ${q(TESTO_STD)} where codice = 'porte_rei'`);
    }
    await chiudi(s);

    // ── 5. Titolare a 1280 px ──
    await apriFornitori(t, prev);
    const mt = await scaricaModulo(t, sel);
    const xt = leggiModulo(mt.file);
    if (xt.fogli.length !== 4 || xt.righe.length !== 11 || xt.stato._id !== 'hidden') KO('titolare: modulo ' + JSON.stringify(xt.fogli));
    else righe.push('titolare a 1280 px: modulo scaricato (4 fogli, 10 posizioni)' + (SENZA_SQL ? '' : ', descrizione «' + xt.righe[1][1] + '»'));
    await chiudi(t);

    for (const z of sessioni) {
      if (z.stato.erroriJs.length) KO('errori JavaScript: ' + z.stato.erroriJs.join(' | '));
      const rete = z.stato.rete.filter(r => !/_attiv[oi]$|_attive$|sconto_rappresentante/.test(r.dove) && (r.status >= 500 || /does not exist|Could not find/i.test(r.msg)));
      if (rete.length) KO('errori del database: ' + rete.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const z of sessioni) { try { if (!z.chiuso) await z.contesto.close(); } catch (e) { /* già chiuso */ } }
    await browser.close();
    srv.close();
    try {
      psqlAdmin(`set session_replication_role = replica;
        delete from public.preventivi_fornitori where preventivo_id = ${q(prev)};
        delete from public.progetti_tecnici_allegati where progetto_id = ${q(progetto)} and nome_file = 'pianta-${NOTA}.pdf';
        delete from public.progetti_tecnici_posizioni where progetto_tecnico_id = ${q(progetto)};
        delete from public.progetti_tecnici_schede where progetto_tecnico_id = ${q(progetto)};
        delete from public.fornitori where ragione_sociale like '${NOTA}%';
        ${con315 ? `update public.lavorazioni set testo_standard_richiesta = ${lavorazioneVecchia ? q(lavorazioneVecchia) : 'null'} where codice = 'porte_rei';` : ''}`);
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log(r));
  console.log('Download e schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
