#!/usr/bin/env node
// F24.3 Guida in app e modulo di emergenza (js/191, sql/377). Chrome headless, SOLO DATABASE LOCALE (una copia
// f243_... con sql/377: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta, telefono, finestre nuove e
// richieste esterne bloccate; i PDF scaricati vanno in F243_DOWNLOAD.
// 1. ogni ruolo (8): in Info la sua guida con «🆕 Novità» (date) e «🆘 Gestionale fermo», il riquadro dei moduli in
//    cima, tempo di risposta dalla regola, il bottone «✍️ Segna un modulo reinserito» (con sql/377);
// 2. finestra «🆕 Novità» al primo accesso dopo un rilascio (versione ?v= diversa da quella salvata), non al
//    secondo accesso con la stessa versione, di nuovo con una versione nuova solo se ci sono novità non viste;
// 3. i 3 moduli PDF (scheda di rilievo per famiglia con i campi del catalogo, buono, giornale) si scaricano;
// 4. tecnico: buono reinserito, «✍️ Segna un modulo reinserito» → riga nel database con la data del guasto, il
//    buono mostra «📄 Da modulo di emergenza · guasto del …»; capo tecnico: giorno del giornale; report del venerdì
//    del titolare con la sezione dei moduli reinseriti;
// 5. senza sql/377 (moduli_emergenza_attivo 404 simulato): niente bottone, i PDF si scaricano lo stesso.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia f243_...> F243_DOWNLOAD=<cartella>
//      node novita-emergenza.spec.js
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const puppeteer = require('puppeteer-core');
const { rpcAttivaMancante } = require('./filtro-rete');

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
const CARTELLA_OUT = CONF.F243_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f243');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F24.3';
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
    // prova «senza sql/377»: moduli_emergenza_attivo risponde come se mancasse
    if (stato.senza377 && p === '/rest/v1/rpc/moduli_emergenza_attivo') return json(404, { code: 'PGRST202', message: 'Could not find the function public.moduli_emergenza_attivo (prova F24.3)' });
    const auth = (h.authorization || '').replace(/^Bearer\s+/i, '');
    const intest = {};
    // F14.18: anche x-agito-come (fetch personalizzato di js/01)
    ['accept', 'content-type', 'prefer', 'range', 'range-unit', 'accept-profile', 'content-profile', 'x-agito-come'].forEach(k => { if (h[k]) intest[k] = h[k]; });
    if (h['x-agito-come']) { stato.agitoCome++; stato.agitoComeValori.add(h['x-agito-come']); }
    intest.authorization = 'Bearer ' + (verifica(auth) ? auth : tokenAnon());
    const corpo = ['GET', 'HEAD'].includes(metodo) ? undefined : req.postData();
    if (p.startsWith('/rest/v1/rpc/')) { stato.rpc.push(p.slice('/rest/v1/rpc/'.length)); if (p === '/rest/v1/rpc/accetta_preventivo') stato.accetta.push(corpo || ''); }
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
  if (p.startsWith('/functions/v1')) return json(200, {});
  return json(404, { message: 'smoke test: percorso non gestito ' + p });
}

async function preparaPagina(contesto, stato) {
  const page = await contesto.newPage();
  await page.setViewport({ width: LARGHEZZA, height: 900 });
  const cdp = await page.target().createCDPSession();
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: path.join(CARTELLA_OUT, 'download') });
  // Niente posta né telefono né finestre nuove: mailto:/tel: e window.open fermati prima del sito
  await page.evaluateOnNewDocument(() => {
    window.NOVITA_ANCHE_IN_PROVA = true; // F24.3: la finestra delle novità si apre anche nella prova
    window.open = function() { return null; };
    document.addEventListener('click', e => {
      const a = e.target && e.target.closest && e.target.closest('a[href^="mailto:"], a[href^="tel:"], a[href^="sms:"]');
      if (a) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
  });
  await page.setRequestInterception(true);
  page.on('request', async req => {
    let url;
    try { url = new URL(req.url()); } catch (e) { return req.continue(); }
    // i PDF scaricati (jsPDF) passano da un indirizzo data:/blob: del browser, non da internet
    if (url.protocol === 'data:' || url.protocol === 'blob:') return req.continue();
    const supabase = /(^|\.)supabase\.(co|in)$/.test(url.hostname);
    if (!supabase) {
      // Solo il sito locale e le librerie dei CDN (script, stili, font, immagini in lettura): tutto il resto bloccato
      if (['127.0.0.1', 'localhost'].includes(url.hostname)) return req.continue();
      if (/^https?:$/.test(url.protocol) && req.method() === 'GET' && ['script', 'stylesheet', 'font', 'image'].includes(req.resourceType())) return req.continue();
      stato.bloccate.push(url.protocol + '//' + url.host);
      return req.abort();
    }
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
  // conferme: si risponde Sì, salvo stato.rispondiNo (es. sede oltre 300 km)
  page.on('dialog', d => { stato.dialoghi.push(d.message()); return stato.rispondiNo ? d.dismiss() : d.accept(d.type() === 'prompt' ? (d.defaultValue() || ETICHETTA) : undefined); });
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

async function apriSito(browser, url, senza377) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false, rpc: [], accetta: [], senza377: !!senza377 };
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
function psql(sql) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', 'postgres', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}
const attendi = ms => new Promise(r => setTimeout(r, ms));


async function chiudi(s) { if (s.chiuso) return; s.chiuso = true; try { await s.contesto.close(); } catch (e) { /* già chiuso */ } }
const q = s => "'" + String(s).replace(/'/g, "''") + "'";





async function sessioneCome(browser, url, u, largo, senza377) {
  const s = await apriSito(browser, url, senza377);
  await s.page.setViewport({ width: largo, height: 900 });
  await login(s, u);
  return s;
}
// chiamata al database dalla console del sito (come un utente che aggira i bottoni)
const daConsole = (s, codice) => s.page.evaluate(new Function('return (async () => {' + codice + '})()'));
function psqlAdmin(sql, file) {
  const args = ['exec', '-i', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', CONF.SMOKE_DB_NAME, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At'];
  if (!file) args.push('-c', sql);
  const r = spawnSync(process.env.DOCKER || 'docker', args,
    { encoding: 'utf8', input: file ? fs.readFileSync(file, 'utf8') : undefined, env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}


const RUOLI_GUIDA = { titolare: ['tit', 164], segreteria: ['seg', 90], contabile: ['con', 16], capo_tecnico: ['ct', 81], tecnico: ['tec', 43], commerciale: ['com', 87], rappresentante: ['rap', 72], ingegnere: ['ing', 55] };
const DL = path.join(CARTELLA_OUT, 'download');
async function attendiFile(prima, quanti, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 20000)) {
    const nuovi = fs.readdirSync(DL).filter(f => !prima.includes(f) && !/\.crdownload$/.test(f));
    if (nuovi.length >= quanti) return nuovi;
    await attendi(300);
  }
  return fs.readdirSync(DL).filter(f => !prima.includes(f));
}

(async () => {
  fs.mkdirSync(DL, { recursive: true });
  if (!/^f24[0-9]_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f24N_... (f243_, f245_...)');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  if (psql("select to_regclass('public.moduli_emergenza_reinseriti') is not null") !== 't') fermati('la copia non ha sql/377');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.id).localeCompare(String(y.id)))[0];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const apriInfo = async s => { await s.page.evaluate(() => gotoPage('info')); await attendiQuiete(s.stato, 1500); };
  let buono = null, giornoG = null;
  try {
    // ── 1-2. ogni ruolo: guida, riquadro, finestra delle novità ──
    for (const ruolo of Object.keys(RUOLI_GUIDA)) {
      const u = primo(ruolo);
      if (!u) { KO('manca un utente ' + ruolo); continue; }
      const s = await sessioneCome(browser, url, u, ruolo === 'tecnico' ? 390 : LARGHEZZA);
      sessioni.push(s);
      await attendi(1800);
      const nov = await s.page.evaluate(() => { const b = document.getElementById('novita-finestra'); return b && b.style.display !== 'none' ? b.innerText : ''; });
      if (!/Novità nel gestionale/.test(nov) || !/Gestionale fermo: moduli di emergenza/.test(nov) || !/Dal \d\d\/\d\d\/\d{4}/.test(nov) || /Email degli avvisi/.test(nov) || !/Moduli di emergenza reinseriti/.test(nov)) KO(ruolo + ': finestra delle novità «' + nov.slice(0, 300) + '»');
      else ok(ruolo + ': finestra «🆕 Novità» al primo accesso (' + (nov.match(/Dal \d\d\/\d\d\/\d{4}/g) || []).length + ' novità con la data)');
      if (ruolo === 'titolare') { const z = await s.page.evaluate(() => [getComputedStyle(document.getElementById('novita-finestra')).zIndex, getComputedStyle(document.querySelector('.mbg')).zIndex]); if (!(Number(z[0]) < Number(z[1]))) KO('z-index della finestrella ' + z.join(' / ')); else ok('finestrella sotto le finestre (z-index ' + z.join(' < ') + ')'); }
      if (ruolo === 'tecnico') await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'novita-tecnico-390.png') });
      // «📖 Leggi nella guida» apre Info sulla sezione
      await s.page.evaluate(() => { const b = document.querySelector('#novita-finestra button[data-sezione]'); if (b) b.click(); });
      await attendiQuiete(s.stato, 1200);
      const [pref, n] = RUOLI_GUIDA[ruolo];
      const g = await s.page.evaluate((pref, n) => {
        const guida = document.querySelector('.guida-ruolo[style*="block"]');
        const t = id => (document.getElementById(id) || {}).textContent || '';
        return { pagina: document.querySelector('.page.on').id, guida: guida && guida.id, nov: t('info-' + pref + '-' + (n + 1)), fermo: t('info-' + pref + '-' + (n + 2)),
          lista: (guida && guida.querySelector('.guida-novita') || {}).innerText || '', indice: (guida && guida.querySelector('.guida-indice') || {}).innerText || '',
          riquadro: (document.getElementById('info-emergenza') || {}).textContent || '', ore: (document.querySelector('#info-emergenza .regola-fermo-ore') || {}).textContent || '',
          segna: getComputedStyle(document.getElementById('info-emergenza-segna')).display !== 'none',
          famiglie: [...document.querySelectorAll('#info-emergenza-famiglia option')].map(o => o.value),
          finestra: (document.getElementById('novita-finestra') || {}).style.display };
      }, pref, n);
      if (g.pagina !== 'pg-info' || g.guida !== 'guida-' + ruolo) KO(ruolo + ': guida non aperta ' + JSON.stringify([g.pagina, g.guida]));
      else if (!/Novità: cosa cambia e da quando/.test(g.nov) || !/Gestionale fermo: cosa fare/.test(g.fermo) || !/Gestionale fermo/.test(g.indice)) KO(ruolo + ': sezioni della guida mancanti');
      else if (!/Dal \d\d\/\d\d\/\d{4}/.test(g.lista) || /Email degli avvisi/.test(g.lista) || !/Attiva da poco ✍️ Moduli di emergenza reinseriti/.test(g.lista.replace(/\s+/g, ' '))) KO(ruolo + ': novità nella guida «' + g.lista.slice(0, 300) + '»');
      else if (!/Scheda di rilievo \(PDF\)/.test(g.riquadro) || g.ore !== '4 ore lavorative' || !g.segna || g.famiglie.length < 2 || g.finestra !== 'none') KO(ruolo + ': riquadro di Info ' + JSON.stringify({ ore: g.ore, segna: g.segna, famiglie: g.famiglie.length, finestra: g.finestra }));
      else ok(ruolo + ': guida-' + ruolo + ' con info-' + pref + '-' + (n + 1) + ' (novità con la data) e info-' + pref + '-' + (n + 2) + ' (gestionale fermo), riquadro dei moduli (' + g.famiglie.length + ' lavorazioni, risposta entro ' + g.ore + '), «✍️ Segna» visibile');
      // secondo accesso con la stessa versione: niente finestra; versione nuova senza novità non viste: niente
      const ancora = await s.page.evaluate(async () => { await controllaNovitaRilascio(false); const a = document.getElementById('novita-finestra').style.display;
        const k = chiaveNovita(); const st = JSON.parse(localStorage.getItem(k)); const viste0 = st.viste.join(','), attese0 = (st.attese || []).join(',');
        st.versione = '000000000000'; localStorage.setItem(k, JSON.stringify(st));
        await controllaNovitaRilascio(false); const b = document.getElementById('novita-finestra').style.display;
        const st2 = JSON.parse(localStorage.getItem(k)); st2.versione = '000000000000'; st2.viste = st2.viste.filter(x => x !== 'F24.3'); localStorage.setItem(k, JSON.stringify(st2));
        await controllaNovitaRilascio(false); const c = document.getElementById('novita-finestra').innerText; chiudiFinestraNovita();
        return [a, b, c, viste0, attese0]; });
      if (ancora[0] !== 'none' || ancora[1] !== 'none' || !/moduli di emergenza/.test(ancora[2]) || /Email degli avvisi/.test(ancora[2])) KO(ruolo + ': novità ripetute ' + JSON.stringify(ancora).slice(0, 200));
      // in attesa: le novità del ruolo con «serve» la cui funzione non c'è nella copia (oggi F24.1, F24.4, F24.5b…)
      const conServe = await s.page.evaluate(r => NOVITA_RILASCI.filter(n => n.serve && n.ruoli.includes(r)).map(n => ({ id: n.id, serve: n.serve })), ruolo);
      const atteseAttese = conServe.filter(n => psql("select to_regprocedure('public." + n.serve.replace(/[^a-z0-9_]/g, '') + "()') is null") === 't').map(n => n.id);
      const viste0 = ancora[3].split(',');
      if (ancora[4] !== atteseAttese.join(',') || atteseAttese.some(id => viste0.includes(id)) || !viste0.includes('F24.3b')) KO(ruolo + ': viste/attese ' + JSON.stringify(ancora.slice(3)) + ' attese previste ' + atteseAttese.join(','));
      else if (ruolo === 'titolare') ok('stessa versione: la finestra non si riapre; versione nuova: solo le novità non viste; senza sql/376 «Email degli avvisi» non compare e resta in attesa (viste ' + ancora[3] + ', attese ' + ancora[4] + ')');
      await chiudi(s);
    }

    // ── 3. i 3 moduli PDF ──
    const st = await sessioneCome(browser, url, primo('titolare'), LARGHEZZA);
    sessioni.push(st);
    await apriInfo(st);
    fs.readdirSync(DL).filter(f => /^Modulo emergenza/.test(f)).forEach(f => fs.unlinkSync(path.join(DL, f)));
    const prima = fs.readdirSync(DL);
    const fam = await st.page.evaluate(async () => { const s = document.getElementById('info-emergenza-famiglia'); const o = [...s.options].find(x => x.value === 'porte_rei') || s.options[0]; s.value = o.value;
      const l = lavorazioneCatalogo(o.value); const c = l ? campiSchedaMotore(l).map(x => x.etichetta) : []; return { v: o.value, campi: c };
    });
    await st.page.evaluate(() => scaricaModuloEmergenza('scheda'));
    await attendi(1500);
    await st.page.evaluate(() => scaricaModuloEmergenza('buono'));
    await attendi(1500);
    await st.page.evaluate(() => scaricaModuloEmergenza('giornale'));
    const nuovi = await attendiFile(prima, 3);
    const leggi = re => { const f = nuovi.find(x => re.test(x)); return f ? fs.readFileSync(path.join(DL, f), 'latin1') : ''; };
    const pScheda = leggi(/scheda di rilievo/), pBuono = leggi(/buono di lavoro/), pGiornale = leggi(/giornale di cantiere/);
    const campoVisto = fam.campi.find(c => /^[\x20-\x7e]+$/.test(c) && c.length > 3);
    if (nuovi.length < 3 || !pScheda.startsWith('%PDF') || !pBuono.startsWith('%PDF') || !pGiornale.startsWith('%PDF')) KO('PDF: scaricati ' + JSON.stringify(nuovi));
    else if (!/MODULO DI EMERGENZA/.test(pScheda + pBuono + pGiornale) || !/Presidi controllati/.test(pBuono) || !/Presenti e ore/.test(pGiornale) || (campoVisto && pScheda.indexOf(campoVisto) < 0)) KO('PDF: contenuto inatteso (campo «' + campoVisto + '»)');
    else ok('i 3 moduli si scaricano da Info: ' + nuovi.join(', ') + (campoVisto ? ' (scheda ' + fam.v + ' con il campo del catalogo «' + campoVisto + '»)' : ''));

    // ── 4. tecnico: buono reinserito e segnato ──
    const tec = utenti.filter(u => u.ruolo === 'tecnico').sort((x, y) => String(x.id).localeCompare(String(y.id)))[0];
    const cliente = psql('select id from public.clienti order by id limit 1');
    const oggi = psql("select (now() at time zone 'Europe/Rome')::date");
    const ieri = psql("select (now() at time zone 'Europe/Rome')::date - 1");
    buono = psqlAdmin('set session_replication_role = replica; insert into public.schede_lavoro (tecnico_id, cliente_id, data_intervento, lavori_eseguiti, stato) values (' + q(tec.id) + ', ' + q(cliente) + ", '" + oggi + "', 'Prova F24.3: controllo estintori dal buono di carta', 'firmata') returning id").split('\n').pop();
    const stec = await sessioneCome(browser, url, tec, 390);
    sessioni.push(stec);
    await apriInfo(stec);
    await stec.page.evaluate(() => { chiudiFinestraNovita(); document.getElementById('info-emergenza').open = true; });
    await stec.page.evaluate(() => apriSegnaModuloEmergenza());
    await attendiQuiete(stec.stato, 800);
    await stec.page.evaluate(d => { const g = document.getElementById('mme-guasto'); g.value = d; g.dispatchEvent(new Event('change')); }, ieri);
    await attendiQuiete(stec.stato, 800);
    const scelta = await stec.page.evaluate(id => { const s = document.getElementById('mme-pratica'); const o = [...s.options].find(x => x.value === id); if (o) s.value = id; return { tipo: document.getElementById('mme-tipo').value, trovata: !!o, testo: o ? o.textContent : [...s.options].map(x => x.textContent).join('|') }; }, buono);
    if (scelta.tipo !== 'buono' || !scelta.trovata) KO('tecnico: buono non in elenco ' + JSON.stringify(scelta));
    await stec.page.screenshot({ path: path.join(CARTELLA_OUT, 'segna-tecnico-390.png') });
    await stec.page.evaluate(() => { document.getElementById('mme-note').value = 'buono di carta n. 7'; return salvaModuloEmergenza(); });
    await attendiQuiete(stec.stato, 1200);
    const riga = psql("select tipo || '|' || data_guasto || '|' || coalesce(note, '') from public.moduli_emergenza_reinseriti where riga_id = " + q(buono));
    if (riga !== 'buono|' + ieri + '|buono di carta n. 7') KO('tecnico: riga nel database «' + riga + '»'); else ok('tecnico (390 px): «✍️ Segna un modulo reinserito» → riga «' + riga + '» (data del guasto di ieri)');
    const miei = await stec.page.evaluate(() => document.getElementById('info-emergenza-miei').innerText);
    if (!/Buono di lavoro · guasto del/.test(miei)) KO('tecnico: elenco dei suoi moduli «' + miei + '»'); else ok('tecnico: in Info «I tuoi ultimi moduli reinseriti»');
    await chiudi(stec);
    // il buono lo mostra (segreteria apre la scheda)
    const sseg = await sessioneCome(browser, url, primo('segreteria'), LARGHEZZA);
    sessioni.push(sseg);
    await sseg.page.evaluate(id => openScheda(id), buono);
    await attendiQuiete(sseg.stato, 2500);
    const box = await sseg.page.evaluate(() => (document.getElementById('ms-buono') || {}).innerText || '');
    if (!/Da modulo di emergenza · guasto del \d\d\/\d\d\/\d{4}/.test(box)) KO('segreteria: buono senza il segno «' + box.slice(0, 200) + '»'); else ok('segreteria: il buono mostra «' + box.match(/📄 Da modulo di emergenza · guasto del \S+/)[0] + '»');
    await sseg.page.screenshot({ path: path.join(CARTELLA_OUT, 'buono-segnato.png') });
    await chiudi(sseg);
    // capo tecnico: giorno del giornale
    const ct = primo('capo_tecnico');
    const comm = psql("select id from public.commesse where stato not in ('chiusa','annullata') order by id limit 1");
    giornoG = psqlAdmin("set session_replication_role = replica; delete from public.commesse_giornale where commessa_id = " + q(comm) + " and giorno = '" + oggi + "'; insert into public.commesse_giornale (commessa_id, giorno, lavori_fatti, compilato_da, compilato_da_nome) values (" + q(comm) + ", '" + oggi + "', 'Prova F24.3: montate 2 porte REI 60 dal giornale di carta', " + q(ct.id) + ", 'Prova') returning id").split('\n').pop();
    const sct = await sessioneCome(browser, url, ct, LARGHEZZA);
    sessioni.push(sct);
    const esito = await sct.page.evaluate(async (id, d) => { const r = await db.rpc('segna_da_modulo_emergenza', { p_tipo: 'giornale', p_riga: id, p_data_guasto: d }); return r.error ? r.error.message : 'ok'; }, giornoG, oggi);
    if (esito !== 'ok') KO('capo tecnico: segna giornale «' + esito + '»');
    await sct.page.evaluate(id => openCommessaDetail(id), comm).catch(() => null);
    await attendiQuiete(sct.stato, 3000);
    const gtxt = await sct.page.evaluate(() => (document.getElementById('cmd-giornale') || {}).innerText || '');
    if (gtxt && !/Da modulo di emergenza · guasto del/.test(gtxt)) KO('capo tecnico: giornale senza il segno «' + gtxt.slice(0, 200) + '»'); else if (gtxt) ok('capo tecnico: il giorno del giornale mostra «📄 Da modulo di emergenza»'); else ok('capo tecnico: giorno del giornale segnato (scheda della commessa non aperta nella prova)');
    await chiudi(sct);
    // report del venerdì
    const str = await sessioneCome(browser, url, primo('titolare'), LARGHEZZA);
    sessioni.push(str);
    await str.page.evaluate(() => gotoPage('report-venerdi'));
    await str.page.waitForFunction(() => document.getElementById('rv-emergenza'), { timeout: 30000 }).catch(() => null);
    const rv = await str.page.evaluate(() => ((document.getElementById('rv-emergenza') || {}).innerText || '') + ' || ' + document.getElementById('rv-testo').value);
    if (!/Moduli di emergenza reinseriti/.test(rv) || !/Buono di lavoro/.test(rv) || !/5\. MODULI DI EMERGENZA REINSERITI/.test(rv)) KO('report del venerdì «' + rv.slice(0, 300) + '»'); else ok('titolare: report del venerdì con «📄 Moduli di emergenza reinseriti» (anche nel testo per la riunione)');
    await chiudi(str);

    // ── 5. senza sql/377 ──
    const sz = await sessioneCome(browser, url, primo('tecnico'), LARGHEZZA, true);
    sessioni.push(sz);
    await apriInfo(sz);
    fs.readdirSync(DL).filter(f => /^Modulo emergenza/.test(f)).forEach(f => fs.unlinkSync(path.join(DL, f)));
    const prima2 = fs.readdirSync(DL);
    const vis = await sz.page.evaluate(() => getComputedStyle(document.getElementById('info-emergenza-segna')).display);
    const listaSz = await sz.page.evaluate(() => { const g = document.querySelector('.guida-ruolo[style*="block"] .guida-novita'); return g ? g.innerText : ''; });
    if (/Moduli di emergenza reinseriti|Email degli avvisi/.test(listaSz) || !/Gestionale fermo: moduli di emergenza/.test(listaSz)) KO('senza sql/377: novità nella guida «' + listaSz.slice(0, 300) + '»');
    else ok('senza sql/377 (e senza sql/376): nella guida né «✍️ Moduli di emergenza reinseriti» né «✉️ Email degli avvisi», c\'è «🆘 Gestionale fermo»');
    await sz.page.evaluate(() => scaricaModuloEmergenza('buono'));
    const n2 = await attendiFile(prima2, 1);
    if (vis !== 'none' || !n2.length) KO('senza sql/377: bottone ' + vis + ', PDF ' + n2.length); else ok('senza sql/377: niente «✍️ Segna», il buono di emergenza si scarica lo stesso');
    sz.stato.rete = sz.stato.rete.filter(r => !/moduli_emergenza_attivo/.test(r.dove));
    await chiudi(sz);
    sessioni.forEach(x => {
      x.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      x.stato.rete.filter(r => !rpcAttivaMancante(r)).forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
      x.stato.console.filter(t => !/404|403|Failed/.test(t)).forEach(t => KO('console: ' + t));
    });
    const bloccate = [...new Set([].concat(...sessioni.map(x => x.stato.bloccate)))];
    if (bloccate.length) ok('richieste esterne bloccate: ' + bloccate.join(', '));
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const x of sessioni) await chiudi(x);
    await browser.close();
    srv.close();
  }
  righe.forEach(r => console.log('ok: ' + r));
  console.log('Schermate e file: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
