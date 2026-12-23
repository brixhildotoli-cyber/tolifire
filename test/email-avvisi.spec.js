#!/usr/bin/env node
// F24.1 Email degli avvisi (js/189 sopra sql/376). Chrome headless, SOLO DATABASE LOCALE (una copia f241_...:
// SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta, telefono, finestre nuove e richieste esterne bloccate;
// nessuna email parte (le manda solo n8n, qui non c'è). I file scaricati vanno in F241_DOWNLOAD.
// 1. ogni ruolo (titolare, segreteria, capo tecnico, tecnico, rappresentante, Acquisti, ingegnere): finestra 🔔 Avvisi
//    con il riquadro «✉️ Email degli avvisi»; la sintesi delle 17:00 solo per capo tecnico e titolare;
// 2. tecnico con un avviso scaduto di prova: anteprima delle 8:00 con l'avviso e il link; spegne l'email (riga nel
//    database), la chiamata di n8n (avvisi_da_notificare con la chiave) non lo contiene più; la riaccende;
// 3. titolare: «Chi le ha spente» mostra il tecnico; capo tecnico: anteprima della sintesi; tecnico dalla console:
//    non legge le scelte degli altri né il registro;
// 4. senza sql/376 (email_avvisi_attiva risposta 404 simulata): nessun riquadro, finestra Avvisi come prima, nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia f241_...> F241_DOWNLOAD=<cartella>
//      F241_CHIAVE_FILE=<file con la chiave dedicata di prova> node email-avvisi.spec.js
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
const CARTELLA_OUT = CONF.F241_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f241');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F24.1';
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
    // prova «senza i campi fiscali del database»: la funzione che lo dice risponde come se mancasse
    // prova «senza sql/376»: la funzione che lo dice risponde come se mancasse
    if (stato.senza376 && p === '/rest/v1/rpc/email_avvisi_attiva') return json(404, { code: 'PGRST202', message: 'Could not find the function (prova F24.1)' });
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

async function apriSito(browser, url, senza376) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false, rpc: [], accetta: [], senza376: !!senza376 };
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





async function sessioneCome(browser, url, u, largo, senza376) {
  const s = await apriSito(browser, url, senza376);
  await s.page.setViewport({ width: largo, height: 900 });
  await login(s, u);
  return s;
}
async function apriContratto(s, cliId) {
  await s.page.evaluate(async id => { await apriContrattoCliente(id); }, cliId);
  await attendiQuiete(s.stato, 2500);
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

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  if (!/^f241_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f241_...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  if (psql("select count(*) from pg_proc where proname = 'avvisi_da_notificare'") !== '1') fermati('la copia non ha sql/376');
  const chiave = CONF.F241_CHIAVE_FILE ? fs.readFileSync(CONF.F241_CHIAVE_FILE, 'utf8').trim() : '';
  if (chiave.length < 32) fermati('serve F241_CHIAVE_FILE con la chiave dedicata di prova (impostata con imposta_chiave_email_avvisi)');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.id).localeCompare(String(y.id)))[0];
  const tec = utenti.filter(u => u.ruolo === 'tecnico').sort((x, y) => String(x.id).localeCompare(String(y.id)))[0];
  // avviso scaduto di prova per il tecnico (uno solo, riusato se c'è già)
  if (psql("select count(*) from public.avvisi where stato = 'aperto' and testo = 'Prova F24.1: avviso scaduto di prova' and destinatario_id = " + q(tec.id)) === '0') {
    psqlAdmin("insert into public.avvisi (tipo, testo, destinatario_id, scadenza, stato, prova) values ('prova', 'Prova F24.1: avviso scaduto di prova', " + q(tec.id) + ", now() - interval '1 day', 'aperto', true)");
  }
  psqlAdmin("update public.avvisi_email_preferenze set mattina = true, sera = true where not (mattina and sera)");
  // la chiamata di n8n: anon + chiave dedicata nell'intestazione
  const n8n = async momento => {
    const r = await fetch(BACK.rest + '/rpc/avvisi_da_notificare', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokenAnon(), 'x-toli-chiave': chiave },
      body: JSON.stringify({ p_momento: momento, p_sito_url: 'https://gestionale.esempio.invalid/', p_prova: true }) });
    if (!r.ok) throw new Error('n8n simulato: ' + r.status);
    return r.json();
  };
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const apriFinestra = async s => { await s.page.evaluate(() => apriAvvisi()); await attendiQuiete(s.stato, 2000); };
  const box = s => s.page.evaluate(() => { const b = document.getElementById('avv-email'); return b && b.style.display !== 'none' ? b.innerText : ''; });
  try {
    // ── 1. ogni ruolo ──
    for (const ruolo of ['titolare', 'segreteria', 'capo_tecnico', 'tecnico', 'rappresentante', 'commerciale', 'ingegnere']) {
      const u = ruolo === 'tecnico' ? tec : primo(ruolo);
      if (!u) { KO('manca un utente ' + ruolo); continue; }
      const s = await sessioneCome(browser, url, u, ruolo === 'tecnico' ? 390 : LARGHEZZA);
      sessioni.push(s);
      await apriFinestra(s);
      const t = await box(s);
      const sera = await s.page.evaluate(() => !!document.getElementById('avem-sera'));
      if (!/Email degli avvisi/.test(t) || !/alle 8:00/.test(t)) KO(ruolo + ': riquadro mancante «' + t.slice(0, 120) + '»');
      else if (sera !== ['titolare', 'capo_tecnico'].includes(ruolo)) KO(ruolo + ': sintesi delle 17:00 ' + (sera ? 'presente' : 'mancante'));
      else ok(ruolo + ': riquadro «✉️ Email degli avvisi»' + (sera ? ' con la sintesi delle 17:00' : ', senza la sintesi'));
      if (ruolo === 'tecnico') {
        await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'tecnico-390.png') });
        await s.page.evaluate(() => anteprimaMiaEmailAvvisi('mattina'));
        await attendiQuiete(s.stato, 1200);
        const a = await s.page.evaluate(() => document.getElementById('avem-anteprima').innerText);
        if (!/Prova F24\.1: avviso scaduto di prova/.test(a) || !/#\/avviso\/\d+/.test(a) || !/1 scaduto/.test(a)) KO('tecnico: anteprima senza l\'avviso scaduto «' + a.slice(0, 200) + '»');
        else ok('tecnico: anteprima delle 8:00 con l\'avviso scaduto di prova e il link #/avviso/…');
        let j = await n8n('mattina');
        if (!(j.email || []).some(e => e.utente_id === tec.id && /Prova F24\.1/.test(e.testo))) KO('n8n: il tecnico non riceve l\'avviso scaduto'); else ok('n8n (chiamata simulata): il tecnico riceve l\'email con l\'avviso scaduto di prova');
        await s.page.evaluate(() => { const c = document.getElementById('avem-mattina'); c.checked = false; c.dispatchEvent(new Event('change')); });
        await attendiQuiete(s.stato, 1500);
        if (psql("select mattina::text from public.avvisi_email_preferenze where utente_id = " + q(tec.id)) !== 'false') KO('tecnico: scelta non salvata'); else ok('tecnico: spenta l\'email delle 8:00 (riga salvata)');
        j = await n8n('mattina');
        if ((j.email || []).some(e => e.utente_id === tec.id)) KO('n8n: il tecnico riceve ancora'); else ok('n8n: con l\'email spenta il tecnico non è più nell\'elenco');
        const c = await daConsole(s, "const a = await db.from('avvisi_email_preferenze').select('utente_id'); const b = await db.from('avvisi_email_invii').select('id'); return (a.data || []).length + '/' + (b.data || []).length + '/' + (a.error ? a.error.code : '') + (b.error ? b.error.code : '');");
        if (c !== '1/0/') KO('tecnico dalla console: ' + c); else ok('tecnico dalla console: legge solo la sua scelta, niente registro');
      }
      if (ruolo === 'capo_tecnico') {
        await s.page.evaluate(() => anteprimaMiaEmailAvvisi('sera'));
        await attendiQuiete(s.stato, 1200);
        const a = await s.page.evaluate(() => document.getElementById('avem-anteprima').innerText);
        if (!/sintesi delle 17:00|Oggi non c'è niente da riassumere/.test(a)) KO('capo tecnico: anteprima della sintesi «' + a.slice(0, 160) + '»');
        else ok('capo tecnico: anteprima della sintesi «' + a.split('\n').filter(Boolean).slice(0, 2).join(' / ').slice(0, 140) + '»');
        if (/€/.test(a)) KO('capo tecnico: un importo nella sintesi');
      }
      await chiudi(s);
    }
    // ── 3. titolare: chi le ha spente; poi il tecnico la riaccende ──
    const st = await sessioneCome(browser, url, primo('titolare'), LARGHEZZA);
    sessioni.push(st);
    await apriFinestra(st);
    await st.page.evaluate(() => { const d = document.querySelector('#avv-email details'); if (d) d.open = true; });
    const tt = await box(st);
    const nomeTec = [tec.nome, tec.cognome].filter(Boolean).join(' ');
    if (!/Chi le ha spente \(1\)/.test(tt) || tt.indexOf(nomeTec) < 0) KO('titolare: elenco di chi le ha spente «' + tt.slice(0, 300) + '»'); else ok('titolare: «Chi le ha spente (1)» con il tecnico e le ultime preparazioni');
    const el = await st.page.$('#avv-email'); if (el) await el.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-riquadro.png') });
    await chiudi(st);
    const s2 = await sessioneCome(browser, url, tec, 390);
    sessioni.push(s2);
    await apriFinestra(s2);
    await s2.page.evaluate(() => { const c = document.getElementById('avem-mattina'); c.checked = true; c.dispatchEvent(new Event('change')); });
    await attendiQuiete(s2.stato, 1500);
    if (psql("select mattina::text from public.avvisi_email_preferenze where utente_id = " + q(tec.id)) !== 'true') KO('tecnico: non riaccesa'); else ok('tecnico: email delle 8:00 riaccesa');
    await chiudi(s2);
    // ── 4. senza sql/376 ──
    for (const ruolo of ['tecnico', 'titolare']) {
      const sz = await sessioneCome(browser, url, ruolo === 'tecnico' ? tec : primo(ruolo), LARGHEZZA, true);
      sessioni.push(sz);
      await apriFinestra(sz);
      const t = await box(sz);
      const elenco = await sz.page.evaluate(() => !!document.getElementById('avv-elenco') && document.getElementById('m-avvisi').classList.contains('on'));
      if (t) KO('senza sql/376 (' + ruolo + '): riquadro presente'); else if (!elenco) KO('senza sql/376 (' + ruolo + '): finestra Avvisi non aperta'); else ok('senza sql/376 (' + ruolo + '): finestra Avvisi come prima, nessun riquadro');
      if (sz.stato.rpc.some(r => /^(mia_email_avvisi|anteprima_email_avvisi|imposta_mia_email_avvisi)$/.test(r))) KO('senza sql/376: chiamate alle RPC nuove');
      await chiudi(sz);
    }
    sessioni.forEach(x => {
      x.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      x.stato.rete.filter(r => !rpcAttivaMancante(r)).forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
      x.stato.console.filter(t => !/404|403|Failed/.test(t)).forEach(t => KO('console: ' + t));
      if (x.stato.bloccate.length) ok('richieste esterne bloccate: ' + [...new Set(x.stato.bloccate)].join(', '));
    });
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
