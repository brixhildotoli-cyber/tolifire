#!/usr/bin/env node
// F25.2 Cruscotto capacità e punto di pareggio delle figure (js/197, sql/385). Chrome headless, SOLO DATABASE
// LOCALE (una copia f2502_... con sql/385 e il suo -REGISTRO-CANCELLAZIONI: SMOKE_REST_URL della copia +
// SMOKE_DB_NAME=<copia>; accetta anche f2502c_... con F2502_PREFISSO=f2502c_). Posta, telefono, SMS, finestre nuove
// e richieste esterne bloccate (come test/filtro-rete.js e lo smoke test); schermate in F2502_DOWNLOAD.
// 1. preparazione (psql come supabase_admin): test/capacita-figure-dati.sql (Segreteria al 10% con 70 fatture al
//    mese negli ultimi 2 mesi chiusi, un tecnico al 10% con 2 buoni da 8 ore al mese, fattura da 300.000 €);
// 2. titolare: riquadro «📊 Carico e capacità delle figure» sotto il Cruscotto con 6 figure e 6 mesi + il mese in
//    corso, avviso della Segreteria con l'alternativa e il punto di pareggio (16.000 € ÷ 29%, «la crescita la paga»),
//    avviso del Service con il tecnico senza condizioni di fatturato; Cosa tocca a me «Figure oltre la soglia di
//    carico»; «👥 Persone e costi»: «DA CONFERMARE CON TOLI», costo della Segreteria 20.000 → database, part-time 50%
//    di una persona → database e capacità ricalcolata; Impostazioni › Regole con il gruppo nuovo; telefono 390 px
//    senza scroll orizzontale della pagina;
// 3. informatico: vede il riquadro come il titolare;
// 4. segreteria, capo tecnico, tecnico, commerciale (Acquisti), rappresentante, ingegnere, contabile: niente
//    riquadro; da console carico_ruoli, salva_costo_figura, salva_capacita_persona 42501 e capacita_figure vuota;
// 5. titolare senza sql/385 (carico_ruoli_attivo 404 simulato): niente riquadro né righe, nessuna richiesta in più,
//    nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_JWT_SECRET=<segreto della copia>
//      SMOKE_DB_NAME=<copia f2502_...> F2502_DOWNLOAD=<cartella> node capacita-figure.spec.js
// Si lancia una volta per copia (la prova lascia i suoi dati): la copia si butta dopo.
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
const CARTELLA_OUT = CONF.F2502_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f2502');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F25.2';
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
    // prova «senza sql/385»: carico_ruoli_attivo risponde come se mancasse
    if (stato.senza65 && p === '/rest/v1/rpc/carico_ruoli_attivo') return json(404, { code: 'PGRST202', message: 'Could not find the function public.carico_ruoli_attivo (prova F25.2)' });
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
    if (window.navigation && window.navigation.addEventListener) {
      window.navigation.addEventListener('navigate', e => {
        if (/^(mailto|tel|sms):/i.test(String(e.destination && e.destination.url || '')) && e.cancelable) e.preventDefault();
      });
    }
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

async function apriSito(browser, url, senza65) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false, rpc: [], accetta: [], senza65: !!senza65 };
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





async function sessioneCome(browser, url, u, largo, senza65) {
  const s = await apriSito(browser, url, senza65);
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


(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  const PREFISSO = CONF.F2502_PREFISSO || 'f2502_';
  if (!/^f2502c?_$/.test(PREFISSO) || !(CONF.SMOKE_DB_NAME || '').startsWith(PREFISSO)) fermati('SMOKE_DB_NAME deve essere una copia ' + PREFISSO + '...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  if (psql("select to_regclass('public.capacita_figure') is not null") !== 't') fermati('nella copia manca sql/385');
  if (psql("select count(*) from public.capacita_persone") !== '0') fermati('la copia ha già dei dati di capacità: serve una copia nuova');
  psqlAdmin(null, path.join(TEST, 'capacita-figure-dati.sql'));
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.id).localeCompare(String(y.id)))[0];
  const tit = primo('titolare');
  const seg = primo('segreteria');

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const testoTAM = s => s.page.evaluate(() => { const b = document.getElementById(BOX_TOCCA_A_ME[ROLE]); return b ? b.innerText : ''; });
  const attendiTAM = async (s, re) => {
    for (let i = 0; i < 40; i++) { if (re.test(await testoTAM(s))) return true; await attendi(500); }
    return false;
  };
  const testoBox = s => s.page.evaluate(() => (document.getElementById('tit-capacita') || {}).innerText || '');
  const attendiBox = async (s, re) => {
    for (let i = 0; i < 40; i++) { const t = await testoBox(s); if (re.test(t)) return t; await attendi(400); }
    return testoBox(s);
  };
  const testoFinestra = s => s.page.evaluate(() => (document.getElementById('capf-contenuto') || {}).innerText || '');
  const attendiFinestra = async (s, re) => {
    for (let i = 0; i < 40; i++) { const t = await testoFinestra(s); if (re.test(t)) return t; await attendi(300); }
    return testoFinestra(s);
  };
  try {
    // ── 2. titolare ──
    const st = await sessioneCome(browser, url, tit, LARGHEZZA);
    sessioni.push(st);
    let t = await attendiBox(st, /Segreteria oltre/);
    const ordine = await st.page.evaluate(() => {
      const c = document.getElementById('tit-cruscotto'), b = document.getElementById('tit-capacita');
      return !!(c && b && (c.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING));
    });
    const nRighe = await st.page.evaluate(() => document.querySelectorAll('#tit-capacita .cap-riga').length);
    const nCol = await st.page.evaluate(() => document.querySelectorAll('#tit-capacita .cap-tabella thead th').length);
    if (ordine && nRighe === 6 && nCol === 10 && /fin qui/i.test(t) && /Media/i.test(t) && /Punta/i.test(t)) ok('titolare: riquadro sotto il Cruscotto, 6 figure, 6 mesi + il mese in corso, media e punta');
    else KO('titolare: riquadro (ordine ' + ordine + ', righe ' + nRighe + ', colonne ' + nCol + ') «' + t.slice(0, 400) + '»');
    const avSeg = await st.page.evaluate(() => (document.querySelector('#tit-capacita .cap-avviso[data-figura="segreteria"]') || {}).innerText || '');
    if (/Segreteria oltre la soglia \(85%\) da \d+ mesi/.test(avSeg) && /Prima di assumere, l'alternativa: Fatture fatte dal buono/.test(avSeg) &&
        /Punto di pareggio: 16\.000,00\s€ l'anno ÷ 29% = 55\.172,41\s€ di fatturato in più all'anno \(4\.?597,70\s€ al mese\)/.test(avSeg) &&
        /la crescita la paga/.test(avSeg) && /da confermare/.test(avSeg)) ok('titolare: avviso della Segreteria con alternativa e punto di pareggio (16.000 € ÷ 29%), la crescita la paga');
    else KO('titolare: avviso Segreteria «' + avSeg + '»');
    const avSer = await st.page.evaluate(() => (document.querySelector('#tit-capacita .cap-avviso[data-figura="service"]') || {}).innerText || '');
    if (/Service \(tecnici manutentori\) oltre la soglia \(85%\)/.test(avSer) && /Tecnico manutentore in più/.test(avSer) && /nessuna condizione di fatturato/.test(avSer) && !/Punto di pareggio/.test(avSer))
      ok('titolare: avviso del Service con il tecnico in più, senza condizioni di fatturato né pareggio');
    else KO('titolare: avviso Service «' + avSer + '»');
    if (!(await st.page.$('#tit-capacita .cap-avviso[data-figura="acquisti"]'))) ok('titolare: nessun avviso per Acquisti (sotto la soglia)');
    else KO('titolare: avviso Acquisti inatteso');
    if (await attendiTAM(st, /Figure oltre la soglia di carico/)) ok('titolare: Cosa tocca a me «📊 Figure oltre la soglia di carico»');
    else KO('titolare: riga di Cosa tocca a me mancante «' + (await testoTAM(st)).slice(0, 300) + '»');
    const det = await st.page.evaluate(() => { const d = document.querySelector('#tit-capacita .cap-riga[data-figura="segreteria"] details'); if (d) d.open = true; return d ? d.innerText : ''; });
    if (/70 fatture × 15 min/.test(det)) ok('titolare: «Come si calcola» con 70 fatture × 15 min');
    else KO('titolare: dettaglio «' + det.slice(0, 300) + '»');
    await st.page.screenshot({ path: path.join(CARTELLA_OUT, 'f2502-titolare.png'), fullPage: false });
    // Persone e costi
    await st.page.evaluate(() => apriPersoneCostiCapacita());
    t = await attendiFinestra(st, /DA CONFERMARE CON TOLI/);
    if (/Più ore di Segreteria[\s\S]*DA CONFERMARE CON TOLI/.test(t) && /Aiuto ad Acquisti/.test(t) && !/Tecnico manutentore/.test(t)) ok('titolare: «👥 Persone e costi» con i costi d\'ufficio DA CONFERMARE CON TOLI');
    else KO('titolare: finestra «' + t.slice(0, 400) + '»');
    await st.page.evaluate(() => { ge('capf-costo-segreteria').value = '20.000'; });
    await st.page.evaluate(() => salvaCostoFiguraCap('segreteria'));
    await attendiQuiete(st.stato, 800);
    const costo = psql("select costo_annuo || '|' || costo_da_confermare || '|' || (aggiornato_da = " + q(tit.id) + ") from public.capacita_figure where figura = 'segreteria'");
    const regC = psql("select count(*) from public.registro_azioni where tabella = 'capacita_figure' and campo = 'costo_annuo'");
    if (costo === '20000.00|false|true' && Number(regC) >= 1) ok('titolare: costo della Segreteria 20.000 salvato (non più da confermare, registro delle azioni)');
    else KO('titolare: costo «' + costo + '» registro ' + regC);
    t = await attendiBox(st, /20\.000,00\s€ l'anno/);
    if (/20\.000,00\s€ l'anno ÷ 29% = 68\.965,52\s€/.test(t)) ok('titolare: pareggio ricalcolato 20.000 € ÷ 29% = 68.965,52 €');
    else KO('titolare: pareggio dopo il costo «' + t.slice(0, 500) + '»');
    const segId = seg.id;
    await st.page.evaluate(id => { ge('capf-perc-' + id).value = '50'; }, segId);
    await st.page.evaluate(id => salvaPersonaCap(id), segId);
    await attendiQuiete(st.stato, 800);
    const pers = psql("select percentuale || '|' || coalesce(figura, '-') from public.capacita_persone where utente_id = " + q(segId));
    const capSeg = await st.page.evaluate(() => (CAPACITA.dati.figure.find(f => f.figura === 'segreteria') || {}).capacita_oggi);
    const attesa = 72.5 + 14.5 * (Number(psql("select count(*) from public.utenti where ruolo = 'segreteria' and attivo")) - 1);
    if (pers === '50.00|-' && Number(capSeg) === attesa) ok('titolare: part-time 50% salvato, capacità della Segreteria ricalcolata (' + capSeg + ' h)');
    else KO('titolare: persona «' + pers + '» capacità ' + capSeg + ' (attesa ' + attesa + ')');
    await st.page.screenshot({ path: path.join(CARTELLA_OUT, 'f2502-persone-costi.png') });
    await st.page.evaluate(() => closeM('m-capacita-figure'));
    // Regole
    await st.page.evaluate(() => gotoPage('impostazioni'));
    await attendiQuiete(st.stato, 1200);
    const reg = await st.page.evaluate(() => {
      const g = [...document.querySelectorAll('#si-regole .regola-gruppo')].find(x => /Carico e capacità delle figure/.test(x.textContent));
      return { gruppo: !!g, righe: document.querySelectorAll('#si-regole .regola-riga[data-gruppo="capacita"]').length };
    });
    if (reg.gruppo && reg.righe === 14) ok('titolare: Impostazioni › Regole con «📊 Carico e capacità delle figure» (14 regole)');
    else KO('titolare: regole ' + JSON.stringify(reg));
    // Telefono
    await st.page.evaluate(() => gotoPage('dashboard'));
    await st.page.setViewport({ width: 390, height: 844 });
    await attendiBox(st, /Segreteria oltre/);
    await attendi(600);
    const largo = await st.page.evaluate(() => document.documentElement.scrollWidth);
    if (largo <= 392) ok('titolare a 390 px: pagina senza scroll orizzontale (la tabella scorre da sola)');
    else KO('titolare a 390 px: scroll orizzontale ' + largo);
    await st.page.screenshot({ path: path.join(CARTELLA_OUT, 'f2502-titolare-390.png') });
    await chiudi(st);

    // ── 3. informatico ──
    const inf = primo('informatico');
    if (inf) {
      const s = await sessioneCome(browser, url, inf, LARGHEZZA);
      sessioni.push(s);
      await attendiBox(s, /Service .*oltre la soglia/);
      const righeI = await s.page.evaluate(() => document.querySelectorAll('#tit-capacita .cap-riga').length);
      const ti = await testoBox(s);
      if (righeI === 6 && /Service .*oltre la soglia/.test(ti)) ok('informatico: vede il riquadro come il titolare');
      else KO('informatico: riquadro «' + ti.slice(0, 200) + '»');
      await chiudi(s);
    } else KO('manca un utente informatico');

    // ── 4. altri ruoli ──
    for (const ruolo of ['segreteria', 'capo_tecnico', 'tecnico', 'commerciale', 'rappresentante', 'ingegnere', 'contabile']) {
      const u = primo(ruolo);
      if (!u) { KO('manca un utente ' + ruolo); continue; }
      const s = await sessioneCome(browser, url, u, LARGHEZZA);
      sessioni.push(s);
      await attendi(800);
      const box = await testoBox(s);
      const r1 = await daConsole(s, "const r = await db.rpc('carico_ruoli', { p_mese: null }); return r.error ? r.error.code : 'riuscita';");
      const r2 = await daConsole(s, "const r = await db.rpc('salva_costo_figura', { p_figura: 'segreteria', p_costo: 1, p_alternativa: null }); return r.error ? r.error.code : 'riuscita';");
      const r3 = await daConsole(s, "const r = await db.rpc('salva_capacita_persona', { p_utente: ME.id, p_figura: null, p_percentuale: 50, p_nota: null }); return r.error ? r.error.code : 'riuscita';");
      const r4 = await daConsole(s, "const r = await db.from('capacita_figure').select('figura, costo_annuo'); return r.error ? r.error.code : String((r.data || []).length);");
      if (!box && r1 === '42501' && r2 === '42501' && r3 === '42501' && r4 === '0') ok(ruolo + ': niente riquadro; carico_ruoli, salva_costo_figura, salva_capacita_persona 42501; costi non letti');
      else KO(ruolo + ': riquadro «' + box.slice(0, 80) + '» ' + r1 + ' / ' + r2 + ' / ' + r3 + ' / ' + r4);
      await chiudi(s);
    }
    if (psql("select costo_annuo from public.capacita_figure where figura = 'segreteria'") === '20000.00') ok('il costo non è cambiato dopo i tentativi da console');
    else KO('il costo è cambiato dopo i tentativi da console');

    // ── 5. titolare senza sql/385 ──
    const sz = await sessioneCome(browser, url, tit, LARGHEZZA, true);
    sessioni.push(sz);
    await attendi(2000);
    await attendiQuiete(sz.stato, 1000);
    const boxZ = await testoBox(sz);
    const tamZ = await testoTAM(sz);
    const chiamate = sz.stato.rpc.filter(r => /^carico_ruoli$|salva_costo_figura|salva_capacita_persona/.test(r));
    if (!boxZ && !/Figure oltre la soglia/.test(tamZ) && !chiamate.length) ok('titolare senza sql/385: niente riquadro, niente righe, nessuna richiesta in più');
    else KO('senza sql/385: riquadro «' + boxZ.slice(0, 80) + '» chiamate ' + chiamate.join(','));
    await chiudi(sz);

    sessioni.forEach(x => {
      x.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      x.stato.rete.filter(r => !rpcAttivaMancante(r) && !(r.status === 403 && /^\/rpc\/(carico_ruoli|salva_costo_figura|salva_capacita_persona)$/.test(r.dove))).forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
      x.stato.console.filter(t => !/404|403|Failed/.test(t)).forEach(t => KO('console: ' + t));
    });
    const bloccate = [...new Set([].concat.apply([], sessioni.map(x => x.stato.bloccate)))];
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
