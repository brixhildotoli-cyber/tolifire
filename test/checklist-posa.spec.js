#!/usr/bin/env node
// F20.6 checklist di posa e foto obbligatorie (sql/174 + js/125), SOLO DATABASE LOCALE. Commessa in corso con il
// progetto: scheda porte REI con P-71 e P-72, giorno di cantiere OGGI con un tecnico.
// Tecnico a 390 px (dal suo giorno, «📍 Posizioni da posare»): P-71 con ✔️ Fatto, 📷 foto della targhetta e
// «🚫 Non fotografabile» con il motivo → ✅ Posata; P-72 tutto tranne la foto della targhetta → NON posata.
// Capo tecnico: «Da completare» e la barra dei documenti finali incompleta con P-72; corregge (↩️ Da fare, ✔️ Fatto)
// e carica la foto mancante → tutto posato, barra completa. Rappresentante da console: rifiutato dal database.
// Senza sql/174 (checklist_posa_attiva assente, PGRST202): nessuna checklist, nessun errore.
// Uso: cd test && node checklist-posa.spec.js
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
// Data del browser fissa al 18/11/2026 (il tempo scorre da lì): fotografia uguale ogni giorno
const DATA_FISSA_JS = `(() => { const D = Date, fisso = D.parse('2026-11-18T10:00:00'), avvio = D.now();
  class DF extends D { constructor(...a) { if (a.length) super(...a); else super(fisso + (D.now() - avvio)); } static now() { return fisso + (D.now() - avvio); } }
  window.Date = DF; })();`;
const CHROME = CONF.SMOKE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CARTELLA_OUT = CONF.PROM_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-richiesta-cliente');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA PROM';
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
  // «senza sql/174»: la funzione di controllo non c'è
  if (stato.senza174 && /^\/rest\/v1\/rpc\/(checklist_posa_attiva|checklist_posa_commessa|checklist_posa_giorno|posa_riepilogo_commessa)$/.test(p)) {
    return json(404, { code: 'PGRST202', message: 'Could not find the function (prova senza sql/174)' });
  }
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
    // F20.5: il file firmato si scarica (per «📥 Tieni sul telefono»)
    if (metodo === 'GET' && m && m[1] === 'sign') { stato.scaricati.push(m[2]); return { status: 200, headers: Object.assign({ 'content-type': 'application/pdf' }, CORS), body: '%PDF-1.4 prova F20.5' }; }
    if (metodo === 'POST' && m && m[1] === 'sign') return json(200, m[2].includes('/') ? { signedURL: '/object/sign/' + m[2] + '?token=smoke' } : firmeInBloccoProva(m[2], req.postData()));
    if ((metodo === 'POST' || metodo === 'PUT') && m && !m[1]) {
      // F20.5: il file c'è anche nel deposito locale (registra_documento_commessa lo controlla)
      const sl = m[2].indexOf('/');
      const chi = verifica((h.authorization || '').replace(/^Bearer\s+/i, ''));
      try { psql("insert into storage.objects (bucket_id, name, owner_id) values ('" + m[2].slice(0, sl).replace(/'/g, "''") + "', '" + m[2].slice(sl + 1).replace(/'/g, "''") + "', '" + ((chi && chi.sub) || '') + "')", 'supabase_admin'); } catch (e) { /* già c'è */ }
      stato.caricamenti.push(m[2]); return json(200, { Key: m[2], Id: crypto.randomUUID() }); }
    if (metodo === 'DELETE') return json(200, []);
    return json(400, { statusCode: '404', error: 'not_found', message: 'Object not found (smoke test locale)' });
  }
  if (p.startsWith('/functions/v1')) return json(200, {});
  return json(404, { message: 'smoke test: percorso non gestito ' + p });
}

async function preparaPagina(contesto, stato) {
  const page = await contesto.newPage();
  await page.evaluateOnNewDocument(DATA_FISSA_JS);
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
  page.on('dialog', d => d.accept(d.type() === 'prompt' ? (d.defaultValue() || ETICHETTA) : undefined));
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
const SOLO = (CONF.SMOKE_SOLO_RUOLI || 'commerciale').split(',').map(x => x.trim()).filter(Boolean);
const diProva = u => /(^|[^a-z])(prova|test|smoke)/i.test([u.nome, u.cognome, u.email].join(' '));

async function apriSito(browser, url) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], scaricati: [], agitoCome: 0, agitoComeValori: new Set() };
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
// SMOKE_REST_URL di una copia (diverso da .smoke-locale.env) senza SMOKE_DB_NAME: psql scriverebbe nel database principale
if (!CONF.SMOKE_DB_NAME && process.env.SMOKE_REST_URL && process.env.SMOKE_REST_URL !== leggiEnv(process.env.SMOKE_ENV_FILE || '.smoke-locale.env').SMOKE_REST_URL) { console.error('TEST NON AVVIATO: SMOKE_REST_URL punta a una copia, serve anche SMOKE_DB_NAME=<copia>'); process.exit(2); }
function psql(sql, utente) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', utente || 'postgres', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}
const attendi = ms => new Promise(r => setTimeout(r, ms));


async function chiudi(s) { if (s.chiuso) return; s.chiuso = true; try { await s.contesto.close(); } catch (e) { /* già chiuso */ } }
const q = s => "'" + String(s).replace(/'/g, "''") + "'";





async function sessioneCome(browser, url, u, largo) {
  const s = await apriSito(browser, url);
  await s.page.setViewport({ width: largo, height: 900 });
  await login(s, u);
  return s;
}


const testo = (s, sel) => s.page.evaluate(sel => { const e = document.querySelector(sel); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
const messaggi = s => s.page.evaluate(() => (window.__toast || []).slice());

const toastSpia = s => s.page.evaluate(() => { window.__toast = []; const t = window.toast; window.toast = function(m, k) { window.__toast.push((k || '') + ': ' + m); return t.apply(this, arguments); }; });
const riga = (s, cont, cod) => s.page.evaluate((cont, cod) => { const e = document.querySelector(cont + ' [data-posizione-cantiere="' + cod + '"] [data-posa]'); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, cont, cod);
// clic sul bottone di un punto (testo del punto e del bottone) dentro la posizione
async function premi(s, cont, cod, punto, bottone) {
  const ok = await s.page.evaluate((cont, cod, punto, bottone) => {
    const righe = Array.from(document.querySelectorAll(cont + ' [data-posizione-cantiere="' + cod + '"] [data-posa-punto]'));
    const r = righe.find(x => x.innerText.includes(punto));
    const b = r && Array.from(r.querySelectorAll('button')).find(x => x.textContent.includes(bottone));
    if (!b) return false;
    b.setAttribute('data-prova-clic', '1');
    return true;
  }, cont, cod, punto, bottone);
  if (!ok) return false;
  if (bottone.includes('Foto')) {
    const [scelta] = await Promise.all([s.page.waitForFileChooser({ timeout: 8000 }), s.page.click('[data-prova-clic="1"]')]);
    await scelta.accept([FOTO]);
  } else {
    await s.page.click('[data-prova-clic="1"]');
  }
  await s.page.evaluate(() => { const b = document.querySelector('[data-prova-clic]'); if (b) b.removeAttribute('data-prova-clic'); });
  await attendiQuiete(s.stato, 1200);
  return true;
}
async function nonFotografabile(s, cont, cod, punto, motivo) {
  if (!(await premi(s, cont, cod, punto, 'Non fotografabile'))) return false;
  await s.page.evaluate(m => { ge('posa-nonfoto-motivo').value = m; }, motivo);
  await s.page.click('#posa-nonfoto-salva');
  await attendiQuiete(s.stato, 1200);
  return true;
}
const FOTO = path.join(CARTELLA_OUT, 'targa-prova-posa.png');
const TARGA = 'Foto della targhetta', CHIUSA = 'Foto della porta posata', SIGILLO = 'Sigillatura del telaio', CHIUDI = 'Chiudiporta e maniglione';

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const OK = (cond, msg) => { if (cond) righe.push('ok: ' + msg); else KO(msg); };
  if (psql("select to_regprocedure('public.checklist_posa_attiva()') is not null") !== 't') { console.log('TEST NON AVVIATO: manca sql/174 nel database locale'); process.exit(2); }
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const ct = utenti.find(u => u.ruolo === 'capo_tecnico'), tec = utenti.find(u => u.ruolo === 'tecnico'), rap = utenti.find(u => u.ruolo === 'rappresentante');
  const [comm, prog, statoPrima, codice] = psql("select c.id || '|' || c.progetto_tecnico_id || '|' || c.stato || '|' || c.codice from public.commesse c where c.progetto_tecnico_id is not null and c.stato not in ('chiusa','annullata') order by c.creato_il limit 1").split('|');
  const id36 = t => (String(t).match(/[0-9a-f-]{36}/) || [''])[0];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 120000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const VUOTO = '00000000-0000-0000-0000-000000000000';
  let sch = '', giorno = '', storageFinto = false;
  const avvio = psql("select now()::text");
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  fs.writeFileSync(FOTO, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const posaDb = cod => psql("select e->>'posata' || '|' || (e->>'fatti') || '|' || (e->>'totale') from jsonb_array_elements(public.posa_dati(" + q(comm) + ")->'posizioni') e where e->>'codice' = " + q(cod));
  try {
    // Il database locale non ha lo storage: tabella minima, solo per questa prova (tolta alla fine)
    if (psql("select to_regclass('storage.objects') is null", 'supabase_admin') === 't') {
      psql("create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now())", 'supabase_admin');
      storageFinto = true;
    }
    psql("set session_replication_role = replica; update public.commesse set stato = 'in_corso' where id = " + q(comm));
    sch = id36(psql("set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati, stato) values (" + q(prog) + ", 'porte_rei', 95, '{\"nome_scheda\":\"Prova posa\"}', 'completata') returning id"));
    psql("set session_replication_role = replica; insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values (" +
      q(prog) + ", " + q(sch) + ", 71, 'Uscita magazzino', 1, '{\"larghezza\":90,\"altezza\":210}'), (" + q(prog) + ", " + q(sch) + ", 72, 'Corridoio', 1, '{}')");
    giorno = id36(psql("set session_replication_role = replica; insert into public.commesse_squadra_giorni (commessa_id, data) values (" + q(comm) + ", (now() at time zone 'Europe/Rome')::date) returning id"));
    psql("set session_replication_role = replica; insert into public.commesse_squadra_persone (giorno_id, utente_id) values (" + q(giorno) + ", " + q(tec.id) + ")");
    const p72 = psql("select id from public.progetti_tecnici_posizioni where scheda_id = " + q(sch) + " and numero = 72");
    const puntoTarga = psql("select k.id from public.lavorazioni_checklist k join public.lavorazioni l on l.id = k.lavorazione_id where l.codice = 'porte_rei' and k.attivo and k.punto like 'Foto della targhetta%'");

    // ── Tecnico della squadra di oggi, telefono ──
    const t = await sessioneCome(browser, url, tec, 390); sessioni.push(t);
    await attendiQuiete(t.stato, 2500, 30000);
    await toastSpia(t);
    await t.page.evaluate(async g => { await apriPosizioniGiornoCantiere(g); }, giorno);
    await attendiQuiete(t.stato, 2000);
    const M = '#mpc-corpo';
    const r71 = await riga(t, M, 'P-71');
    OK(/Checklist di posa/.test(r71) && /Da completare · 0 su 4/.test(r71) && /foto obbligatoria/.test(r71), 'tecnico: checklist sotto P-71, «Da completare · 0 su 4» ⇒ "' + r71.slice(0, 160) + '"');
    OK(/Posate 0 su 2/.test(await testo(t, M + ' [data-posa-riepilogo]')), 'tecnico: «Posate 0 su 2» in testa');
    OK(await premi(t, M, 'P-71', SIGILLO, 'Fatto'), 'P-71: ✔️ Fatto sulla sigillatura');
    OK(await premi(t, M, 'P-71', CHIUDI, 'Fatto'), 'P-71: ✔️ Fatto su chiudiporta e maniglione');
    OK(await premi(t, M, 'P-71', TARGA, 'Foto'), 'P-71: 📷 Foto della targhetta (fotocamera del telefono)');
    OK(t.stato.caricamenti.some(p => new RegExp('commesse-documenti/' + comm + '/cantiere/posa_P-71_\\d+_').test(p)), 'foto caricata in commesse-documenti/<commessa>/cantiere/posa_P-71_…');
    OK(psql("select count(*) from public.commesse_documenti where commessa_id = " + q(comm) + " and cartella = 'cantiere' and storage_path like '%/posa_P-71_%' and caricato_da = " + q(tec.id)) === '1', 'foto registrata nella cartella Cantiere a nome del tecnico');
    OK(await nonFotografabile(t, M, 'P-71', CHIUSA, 'Zona vietata alle foto (prova posa)'), 'P-71: 🚫 Non fotografabile con il motivo');
    OK(posaDb('P-71') === 'true|4|4', 'P-71 POSATA nel database ⇒ ' + posaDb('P-71'));
    OK(/✅ Posata/.test(await riga(t, M, 'P-71')), 'tecnico: P-71 «✅ Posata»');
    // P-72: tutto tranne la foto della targhetta
    OK(await premi(t, M, 'P-72', SIGILLO, 'Fatto') && await premi(t, M, 'P-72', CHIUDI, 'Fatto') && await nonFotografabile(t, M, 'P-72', CHIUSA, 'Segreto industriale (prova posa)'), 'P-72: tre punti segnati');
    OK(posaDb('P-72') === 'false|3|4', 'P-72 senza la foto della targhetta NON posata nel database ⇒ ' + posaDb('P-72'));
    const r72 = await riga(t, M, 'P-72');
    OK(/Da completare · 3 su 4/.test(r72) && !/✅ Posata/.test(r72), 'tecnico: P-72 «Da completare · 3 su 4» ⇒ "' + r72.slice(0, 120) + '"');
    OK(/Posate 1 su 2/.test(await testo(t, M + ' [data-posa-riepilogo]')), 'tecnico: «Posate 1 su 2»');
    const console1 = await t.page.evaluate(async (c, p, k) => { const r = await db.rpc('segna_punto_posa', { p_commessa_id: c, p_posizione_id: p, p_punto_id: Number(k), p_esito: 'fatto' }); return r.error ? r.error.code + ' ' + r.error.message : 'passato'; }, comm, p72, puntoTarga);
    OK(/^23514/.test(console1), 'console: targhetta «fatta» senza foto rifiutata dal database ⇒ ' + console1);
    const errToast = (await messaggi(t)).filter(m => /^err/.test(m));
    OK(!errToast.length, 'tecnico: nessun messaggio di errore ⇒ ' + errToast.join(' / '));
    if (t.stato.erroriJs.length) KO('tecnico: errori JavaScript: ' + t.stato.erroriJs.join(' | '));
    await chiudi(t);

    // ── Capo tecnico (ufficio) ──
    const c = await sessioneCome(browser, url, ct, 1280); sessioni.push(c);
    await attendiQuiete(c.stato, 2500, 30000);
    await toastSpia(c);
    await c.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(c.stato, 4500);
    const C = '#cmd-posizioni-cantiere';
    const c72 = await riga(c, C, 'P-72');
    OK(/Da completare · 3 su 4/.test(c72) && /Non fotografabile: Segreto industriale/.test(c72), 'capo tecnico: P-72 da completare con il motivo del non fotografabile ⇒ "' + c72.slice(0, 160) + '"');
    const df1 = await testo(c, '#cmd-documenti-finali [data-documento-finale="corretta_posa"]');
    OK(/Checklist di posa delle posizioni/.test(df1) && /1 su 2 posate/.test(df1) && /P-72/.test(df1) && /In raccolta/.test(df1), 'documenti finali: voce della checklist «1 su 2 posate», P-72, barra incompleta ⇒ "' + df1.slice(0, 260) + '"');
    OK(await premi(c, C, 'P-71', SIGILLO, 'Da fare'), 'capo tecnico: ↩️ Da fare sulla sigillatura di P-71');
    OK(posaDb('P-71') === 'false|3|4', 'P-71 torna non posata ⇒ ' + posaDb('P-71'));
    OK(await premi(c, C, 'P-71', SIGILLO, 'Fatto'), 'capo tecnico: ✔️ Fatto di nuovo');
    OK(await premi(c, C, 'P-72', TARGA, 'Foto'), 'capo tecnico: 📷 foto della targhetta di P-72 dall\'ufficio');
    OK(posaDb('P-71') === 'true|4|4' && posaDb('P-72') === 'true|4|4', 'tutte e due posate nel database');
    await attendiQuiete(c.stato, 2500);
    const df2 = await testo(c, '#cmd-documenti-finali [data-documento-finale="corretta_posa"]');
    OK(/2 su 2 posizioni posate/.test(df2), 'documenti finali: «2 su 2 posizioni posate» ⇒ "' + df2.slice(0, 260) + '"');
    OK(/Posate 2 su 2/.test(await testo(c, C + ' [data-posa-riepilogo]')), 'capo tecnico: «Posate 2 su 2»');
    const errC = (await messaggi(c)).filter(m => /^err/.test(m));
    OK(!errC.length, 'capo tecnico: nessun messaggio di errore ⇒ ' + errC.join(' / '));
    if (c.stato.erroriJs.length) KO('capo tecnico: errori JavaScript: ' + c.stato.erroriJs.join(' | '));
    await chiudi(c);

    // ── Rappresentante: rifiutato dal database (console) ──
    const r = await sessioneCome(browser, url, rap, 1280); sessioni.push(r);
    await attendiQuiete(r.stato, 2000, 30000);
    const rif = await r.page.evaluate(async (c, p, k) => {
      const a = await db.rpc('segna_punto_posa', { p_commessa_id: c, p_posizione_id: p, p_punto_id: Number(k), p_esito: 'da_fare' });
      const b = await db.rpc('checklist_posa_commessa', { p_commessa_id: c });
      const d = await db.from('posizioni_posa').select('id').eq('commessa_id', c);
      return [a.error ? a.error.code : 'passato', b.error ? b.error.code : 'passato', d.error ? 'errore' : String((d.data || []).length)].join('|');
    }, comm, p72, puntoTarga);
    OK(rif === '42501|42501|0', 'rappresentante da console: segna e legge rifiutati (42501), tabella vuota per lui ⇒ ' + rif);
    OK(posaDb('P-72') === 'true|4|4', 'P-72 resta posata');
    await chiudi(r);

    // ── Senza sql/174: il sito come prima ──
    const s = await apriSito(browser, url); sessioni.push(s);
    s.stato.senza174 = true;
    await s.page.setViewport({ width: 390, height: 900 });
    await login(s, tec);
    await attendiQuiete(s.stato, 2500, 30000);
    await toastSpia(s);
    await s.page.evaluate(async g => { await apriPosizioniGiornoCantiere(g); }, giorno);
    await attendiQuiete(s.stato, 1500);
    const senza = await s.page.evaluate(() => ({ pos: document.querySelectorAll('#mpc-corpo [data-posizione-cantiere]').length, posa: document.querySelectorAll('#mpc-corpo [data-posa], #mpc-corpo [data-posa-riepilogo]').length, attiva: POSA.attiva }));
    OK(senza.pos >= 2 && senza.posa === 0 && senza.attiva === false, 'senza sql/174: posizioni come prima, nessuna checklist ⇒ ' + JSON.stringify(senza));
    const errS = (await messaggi(s)).filter(m => /^err/.test(m));
    OK(!errS.length && !s.stato.erroriJs.length && !s.stato.console.filter(m => !/PGRST202|404/.test(m)).length, 'senza sql/174: nessun errore ⇒ ' + errS.concat(s.stato.erroriJs, s.stato.console).join(' / '));
    await chiudi(s);
    const s2 = await apriSito(browser, url); sessioni.push(s2);
    s2.stato.senza174 = true;
    await login(s2, ct);
    await attendiQuiete(s2.stato, 2500, 30000);
    await toastSpia(s2);
    await s2.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(s2.stato, 4000);
    const senzaC = await s2.page.evaluate(() => ({ pos: document.querySelectorAll('#cmd-posizioni-cantiere [data-posizione-cantiere]').length, posa: document.querySelectorAll('#cmd-posizioni-cantiere [data-posa]').length,
      df: ((document.querySelector('#cmd-documenti-finali') || {}).innerText || '') }));
    OK(senzaC.pos >= 2 && senzaC.posa === 0 && /Documenti finali/.test(senzaC.df) && !/Checklist di posa/.test(senzaC.df), 'senza sql/174, capo tecnico: posizioni e documenti finali come prima');
    const errS2 = (await messaggi(s2)).filter(m => /^err/.test(m));
    OK(!errS2.length && !s2.stato.erroriJs.length, 'senza sql/174, capo tecnico: nessun errore ⇒ ' + errS2.concat(s2.stato.erroriJs).join(' / '));
    await chiudi(s2);
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    const pulizia = [
      "delete from public.posizioni_posa where commessa_id = " + q(comm) + " and posizione_id in (select id from public.progetti_tecnici_posizioni where scheda_id = " + q(sch || VUOTO) + ")",
      "delete from public.commesse_documenti where commessa_id = " + q(comm) + " and storage_path like '%/cantiere/posa\\_P-7_\\_%'",
      "delete from public.avvisi where tipo = 'posa_incompleta' and creato_il >= " + q(avvio),
      "delete from public.progetti_tecnici_posizioni where scheda_id = " + q(sch || VUOTO),
      "delete from public.progetti_tecnici_schede where id = " + q(sch || VUOTO),
      "delete from public.commesse_squadra_persone where giorno_id = " + q(giorno || VUOTO),
      "delete from public.commesse_squadra_giorni where id = " + q(giorno || VUOTO),
      "update public.commesse set stato = " + q(statoPrima) + " where id = " + q(comm)
    ];
    for (const x of pulizia) { try { psql("set session_replication_role = replica; " + x); } catch (e) { console.error('pulizia: ' + e.message); } }
    try { psql(storageFinto ? "drop table storage.objects" : "delete from storage.objects where name like '%/cantiere/posa\\_P-7%'", 'supabase_admin'); } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(x => console.log(x));
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
