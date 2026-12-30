#!/usr/bin/env node
// F25.1 Rese dai giornali (js/49, sql/384). Chrome headless, SOLO DATABASE LOCALE (una copia f2501_... con sql/104,
// il suo -REGISTRO-CANCELLAZIONI e sql/384: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>; accetta anche
// f2501c_... con F2501_PREFISSO=f2501c_). Posta, telefono, SMS, finestre nuove e richieste esterne bloccate (come
// test/filtro-rete.js); schermate in F2501_DOWNLOAD.
// 1. preparazione (psql come supabase_admin): test/rese-dai-giornali-dati.sql (resa porte 3 al giorno con 2 persone,
//    10 giornali confermati su 4 commesse finite + 1 commessa scartata fuori ±50%, un giornale da confermare che non
//    conta; cartellonistica rara con 3 giornali; progettazione a corpo), poi la 2026-004 in «fine lavori»;
// 2. ingegnere: bottone «📏 Rese dai giornali» in Verifiche tecniche, Cosa tocca a me «Rese da aggiornare dai
//    giornali», finestra con «Porte e portoni REI» 3 → 3,4, 10 giornali su 10, la 2026-005 scartata, niente prezzi;
//    «📝 Proponi 3 → 3,4» con la nota → bozza nel database; niente bottone «Conferma»; conferma da console = 42501;
//    telefono 390 px senza scroll orizzontale;
// 3. titolare: Cosa tocca a me «Nuove rese da confermare», bottone in Ore cantiere, «✅ Conferma 3 → 3,4» → resa 3,4
//    versione 2 fonte giornali, proposta confermata, registro delle azioni; poi la resa è «uguale a oggi»;
// 4. capo tecnico (Ore cantiere senza il bottone, RPC 42501), tecnico, rappresentante, commerciale, segreteria (RPC
//    42501 da console);
// 5. titolare senza sql/384 (rese_dai_giornali_attivo 404 simulato): niente bottone, niente righe, nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia f2501_...> F2501_DOWNLOAD=<cartella>
//      node rese-dai-giornali.spec.js
// Si lancia una volta per copia (la prova lascia i suoi dati): la copia si butta dopo.
// La copia si butta dopo: la prova lascia i suoi dati di prova.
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
const CARTELLA_OUT = CONF.F2501_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f2501');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F25.1';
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
    // prova «senza dati»: registro delle azioni, domande e fine lavori rispondono come se mancassero
    if (stato.senza65 && p === '/rest/v1/rpc/rese_dai_giornali_attivo') return json(404, { code: 'PGRST202', message: 'Could not find the function public.rese_dai_giornali_attivo (prova F25.1)' });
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
  const PREFISSO = CONF.F2501_PREFISSO || 'f2501_';
  if (!/^f2501c?_$/.test(PREFISSO) || !(CONF.SMOKE_DB_NAME || '').startsWith(PREFISSO)) fermati('SMOKE_DB_NAME deve essere una copia ' + PREFISSO + '...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  if (psql("select to_regclass('public.rese_proposte') is not null") !== 't') fermati('nella copia manca sql/384');
  if (psql("select count(*) from public.rese") !== '0') fermati('la copia ha già delle rese: serve una copia nuova');
  psqlAdmin(null, path.join(TEST, 'rese-dai-giornali-dati.sql'));
  psqlAdmin("set session_replication_role = replica; update public.commesse set stato = 'fine_lavori' where codice = '2026-004'");
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.id).localeCompare(String(y.id)))[0];
  const tit = primo('titolare'), ing = primo('ingegnere'), ct = primo('capo_tecnico');
  const resaPorte = psql("select id from public.rese where lavorazione_codice = 'porte_rei'");

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const testoTAM = s => s.page.evaluate(() => { const b = document.getElementById(BOX_TOCCA_A_ME[ROLE]); return b ? b.innerText : ''; });
  const attendiTAM = async (s, re) => {
    for (let i = 0; i < 40; i++) { if (re.test(await testoTAM(s))) return true; await attendi(500); }
    return false;
  };
  const testoFinestra = s => s.page.evaluate(() => (document.getElementById('rg-contenuto') || {}).innerText || '');
  const attendiFinestra = async (s, re) => {
    for (let i = 0; i < 40; i++) { const t = await testoFinestra(s); if (re.test(t)) return t; await attendi(300); }
    return testoFinestra(s);
  };
  try {
    // ── 2. ingegnere ──
    const si = await sessioneCome(browser, url, ing, LARGHEZZA);
    sessioni.push(si);
    if (await attendiTAM(si, /Rese da aggiornare dai giornali/)) ok('ingegnere: Cosa tocca a me «Rese da aggiornare dai giornali»');
    else KO('ingegnere: riga di Cosa tocca a me mancante: «' + (await testoTAM(si)).slice(0, 300) + '»');
    await si.page.evaluate(() => gotoPage('verifiche-tecniche'));
    await attendiQuiete(si.stato, 800);
    await si.page.waitForFunction(() => { const b = document.getElementById('vt-rese-giornali-btn'); return b && b.style.display !== 'none'; }, { timeout: 10000 }).catch(() => {});
    if (!(await si.page.evaluate(() => { const b = document.getElementById('vt-rese-giornali-btn'); return !!(b && b.offsetParent); }))) KO('ingegnere: bottone in Verifiche tecniche non visibile');
    await si.page.click('#vt-rese-giornali-btn');
    let t = await attendiFinestra(si, /Porte e portoni REI/);
    if (/Porte e portoni REI[\s\S]*Oggi: 3 pz al giorno con 2 persone[\s\S]*Dai giornali: 3,4 pz al giorno · 10 giornali su 10/.test(t) && /pronta da proporre/.test(t) && /1 commessa scartata perché fuori ±50% della mediana \(3,33\)/.test(t)) ok('ingegnere: porte 3 → 3,4, 10 giornali su 10, 1 scartata fuori ±50% della mediana 3,33');
    else KO('ingegnere: finestra «' + t.slice(0, 600) + '»');
    if (/Cartellonistica[\s\S]*lavorazione rara/.test(t) && /Progettazione\s*uguale a oggi[\s\S]*a corpo: 1 lavoro per commessa/.test(t)) ok('ingegnere: cartellonistica rara (3 giornali bastano), progettazione a corpo uguale a oggi');
    else KO('ingegnere: rara/a corpo non come atteso');
    if (/€|prezz|cost/i.test(t)) KO('ingegnere: nella finestra compaiono costi o prezzi');
    const campioni = await si.page.evaluate(id => { const c = document.querySelector('[data-rg-resa="' + id + '"] details'); if (c) c.open = true; return c ? c.innerText : ''; }, resaPorte);
    if (/2026-005[\s\S]*10[\s\S]*scartato/.test(campioni) && /2026-001/.test(campioni) && /2026-004/.test(campioni)) ok('ingegnere: commesse usate con la 2026-005 barrata «scartato»');
    else KO('ingegnere: campioni «' + campioni.slice(0, 400) + '»');
    if (await si.page.$('[data-rg-conferma]')) KO('ingegnere: vede «Conferma»');
    await si.page.screenshot({ path: path.join(CARTELLA_OUT, 'f2501-ingegnere.png') });
    si.stato.dialoghi.length = 0;
    await si.page.click('[data-rg-proponi="' + resaPorte + '"]');
    t = await attendiFinestra(si, /Proposta di/);
    const bozza = psql("select quantita_prima || '|' || quantita_proposta || '|' || giornali || '|' || commesse || '|' || stato || '|' || coalesce(nota, '') || '|' || (proposta_da = " + q(ing.id) + ") from public.rese_proposte where resa_id = " + q(resaPorte));
    if (bozza === '3.00|3.40|10|4|bozza|' + ETICHETTA + '|true' && /Proposta di [\s\S]*3 → 3,4[\s\S]*La conferma il titolare/.test(t) && /Proponi la resa Porte e portoni REI: 3 → 3,4/.test(si.stato.dialoghi.join(' '))) ok('ingegnere: «📝 Proponi 3 → 3,4» → bozza 3 → 3,4 con 10 giornali, 4 commesse, la nota e il suo nome');
    else KO('ingegnere: bozza «' + bozza + '» finestra «' + t.slice(0, 300) + '» dialoghi ' + si.stato.dialoghi.join(' / '));
    if (psql('select quantita_giorno || \'|\' || versione from public.rese where id = ' + q(resaPorte)) === '3.00|1') ok('la resa non cambia con la proposta');
    else KO('la resa è cambiata con la sola proposta');
    const pid = psql('select id from public.rese_proposte where resa_id = ' + q(resaPorte) + " and stato = 'bozza'");
    const c1 = await daConsole(si, "const r = await db.rpc('conferma_resa_dai_giornali', { p_proposta: '" + pid + "' }); return r.error ? r.error.code : 'riuscita';");
    if (c1 === '42501') ok('ingegnere: conferma da console rifiutata (42501)'); else KO('ingegnere: conferma da console ' + c1);
    await si.page.setViewport({ width: 390, height: 844 });
    await attendi(400);
    const largo = await si.page.evaluate(() => { const m = document.querySelector('#m-rese-giornali .modal'); return { doc: document.documentElement.scrollWidth, modal: m ? m.scrollWidth - m.clientWidth : 0 }; });
    if (largo.doc <= 392 && largo.modal <= 2) ok('ingegnere a 390 px: finestra senza scroll orizzontale');
    else KO('ingegnere a 390 px: scroll orizzontale ' + JSON.stringify(largo));
    await si.page.screenshot({ path: path.join(CARTELLA_OUT, 'f2501-ingegnere-390.png') });
    await chiudi(si);

    // ── 3. titolare ──
    const st = await sessioneCome(browser, url, tit, LARGHEZZA);
    sessioni.push(st);
    if (await attendiTAM(st, /Nuove rese da confermare/)) ok('titolare: Cosa tocca a me «Nuove rese da confermare»');
    else KO('titolare: riga di Cosa tocca a me mancante: «' + (await testoTAM(st)).slice(0, 300) + '»');
    await st.page.evaluate(() => gotoPage('ore-cantiere'));
    await attendiQuiete(st.stato, 800);
    await st.page.waitForFunction(() => { const b = document.getElementById('orec-btn-rese'); return b && b.style.display !== 'none'; }, { timeout: 10000 }).catch(() => {});
    if (!(await st.page.evaluate(() => { const b = document.getElementById('orec-btn-rese'); return !!(b && b.offsetParent); }))) KO('titolare: bottone in Ore cantiere non visibile');
    await st.page.click('#orec-btn-rese');
    t = await attendiFinestra(st, /Proposta di/);
    if (/Proposta di [\s\S]*3 → 3,4/.test(t) && await st.page.$('[data-rg-conferma="' + pid + '"]')) ok('titolare: proposta dell\'ingegnere con «✅ Conferma 3 → 3,4»');
    else KO('titolare: finestra «' + t.slice(0, 400) + '»');
    await st.page.screenshot({ path: path.join(CARTELLA_OUT, 'f2501-titolare.png') });
    st.stato.dialoghi.length = 0;
    await st.page.click('[data-rg-conferma="' + pid + '"]');
    for (let i = 0; i < 40 && psql('select stato from public.rese_proposte where id = ' + q(pid)) === 'bozza'; i++) await attendi(250);
    t = await attendiFinestra(st, /Porte e portoni REI\s*uguale a oggi\s*Oggi: 3,4 pz/);
    const resa = psql("select quantita_giorno || '|' || versione || '|' || fonte || '|' || (aggiornata_da = " + q(tit.id) + ") from public.rese where id = " + q(resaPorte));
    const prop = psql("select stato || '|' || versione_nuova || '|' || (deciso_da = " + q(tit.id) + ") from public.rese_proposte where id = " + q(pid));
    const reg = psql("select count(*) from public.registro_azioni where tabella = 'rese' and record_id = " + q(resaPorte) + " and campo = 'quantita_giorno' and (prima #>> '{}')::numeric = 3 and (dopo #>> '{}')::numeric = 3.4");
    if (resa === '3.40|2|giornali|true' && prop === 'confermata|2|true' && reg === '1' && /i preventivi già fatti non cambiano/.test(st.stato.dialoghi.join(' '))) ok('titolare: «✅ Conferma» → resa 3,4 versione 2 fonte giornali, proposta confermata, registro 3 → 3,4');
    else KO('titolare: conferma resa «' + resa + '» proposta «' + prop + '» registro ' + reg + ' dialoghi ' + st.stato.dialoghi.join(' / '));
    if (/Porte e portoni REI\s*uguale a oggi\s*Oggi: 3,4 pz al giorno con 2 persone \(versione 2\)/.test(t) && !/Proposta di/.test(t)) ok('titolare: dopo la conferma la resa è «uguale a oggi»');
    else KO('titolare: dopo la conferma «' + t.slice(0, 400) + '»');
    await chiudi(st);

    // ── 4. altri ruoli ──
    const sc = await sessioneCome(browser, url, ct, LARGHEZZA);
    sessioni.push(sc);
    await sc.page.evaluate(() => gotoPage('ore-cantiere'));
    await attendiQuiete(sc.stato, 1000);
    if (await sc.page.evaluate(() => { const b = document.getElementById('orec-btn-rese'); return !!(b && b.offsetParent); })) KO('capo tecnico: vede il bottone');
    const c2 = await daConsole(sc, "const r = await db.rpc('rese_dai_giornali'); return r.error ? r.error.code : 'riuscita';");
    if (c2 === '42501') ok('capo tecnico: niente bottone in Ore cantiere, RPC 42501'); else KO('capo tecnico: RPC ' + c2);
    await chiudi(sc);
    for (const ruolo of ['tecnico', 'rappresentante', 'commerciale', 'segreteria']) {
      const u = primo(ruolo);
      if (!u) { KO('manca un utente ' + ruolo); continue; }
      const s = await sessioneCome(browser, url, u, LARGHEZZA);
      sessioni.push(s);
      const r1 = await daConsole(s, "const r = await db.rpc('rese_dai_giornali'); return r.error ? r.error.code : 'riuscita';");
      const r2 = await daConsole(s, "const r = await db.rpc('proponi_resa_dai_giornali', { p_resa: '" + resaPorte + "' }); return r.error ? r.error.code : 'riuscita';");
      const r3 = await daConsole(s, "const r = await db.from('rese_proposte').select('id'); return r.error ? r.error.code : String((r.data || []).length);");
      if (r1 === '42501' && r2 === '42501' && r3 === '0') ok(ruolo + ': rese dai giornali e proposta 42501, nessuna proposta letta');
      else KO(ruolo + ': ' + r1 + ' / ' + r2 + ' / ' + r3);
      await chiudi(s);
    }

    // ── 5. titolare senza sql/384 ──
    const sz = await sessioneCome(browser, url, tit, LARGHEZZA, true);
    sessioni.push(sz);
    await attendi(1500);
    await sz.page.evaluate(() => gotoPage('ore-cantiere'));
    await attendiQuiete(sz.stato, 1000);
    const vedeB = await sz.page.evaluate(() => { const b = document.getElementById('orec-btn-rese'); return !!(b && b.offsetParent); });
    const tam = await testoTAM(sz);
    const chiamate = sz.stato.rpc.filter(r => /rese_dai_giornali$|proponi_resa|rese_proposte/.test(r));
    if (!vedeB && !/rese da confermare/i.test(tam) && !chiamate.length) ok('titolare senza sql/384: niente bottone, niente righe, nessuna richiesta in più');
    else KO('senza sql/384: bottone ' + vedeB + ' chiamate ' + chiamate.join(','));
    sz.stato.rete = sz.stato.rete.filter(r => !(r.status === 404 && /rese_dai_giornali_attivo/.test(r.dove)));
    await chiudi(sz);

    sessioni.forEach(x => {
      x.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      x.stato.rete.filter(r => !rpcAttivaMancante(r) && !(r.status === 403 && /^\/rpc\/(rese_dai_giornali|proponi_resa_dai_giornali|conferma_resa_dai_giornali)$/.test(r.dove))).forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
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
