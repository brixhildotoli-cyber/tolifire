#!/usr/bin/env node
// F24.5 Dashboard a 4 sezioni (js/46, sql/379). Chrome headless, SOLO DATABASE LOCALE (una copia f245_... con
// sql/379: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta, telefono, finestre nuove e richieste esterne
// bloccate (come test/filtro-rete.js); schermate in F245_DOWNLOAD.
// 1. per ogni ruolo (8) il titolare manda un avviso di prova che scade oggi: il destinatario lo vede in
//    «📌 Da fare ora»; il titolare (mittente) lo vede in «⏳ In attesa di altri» con chi e da quanto;
//    per il titolare l'avviso nasce dalla segreteria (mittente = segreteria);
// 2. «il giorno dopo» (scadenza spostata a ieri): il destinatario lo vede in «🔴 In ritardo» con i giorni, il
//    mittente in rosso con «⏰ scaduto»;
// 3. un avviso tra 3 giorni in «📅 Scadenze 7 gg»; un tocco apre la finestra 🔔 Avvisi sull'avviso; l'attesa su una
//    commessa apre la scheda della commessa; importi nascosti al tecnico; le righe di sempre ci sono ancora;
// 4. tecnico a 390 px senza scorrimento orizzontale;
// 5. senza sql/379 (in_attesa_di_altri_attivo 404 simulato): niente «In attesa di altri», le altre sezioni sì.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia f245_...> F245_DOWNLOAD=<cartella>
//      node dashboard-sezioni.spec.js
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
const CARTELLA_OUT = CONF.F245_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f245');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F24.5';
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
    // prova «senza sql/379»: in_attesa_di_altri_attivo risponde come se mancasse
    if (stato.senza379 && p === '/rest/v1/rpc/in_attesa_di_altri_attivo') return json(404, { code: 'PGRST202', message: 'Could not find the function public.in_attesa_di_altri_attivo (prova F24.5)' });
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

async function apriSito(browser, url, senza379) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false, rpc: [], accetta: [], senza379: !!senza379 };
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





async function sessioneCome(browser, url, u, largo, senza379) {
  const s = await apriSito(browser, url, senza379);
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


const RUOLI = ['titolare', 'segreteria', 'contabile', 'capo_tecnico', 'tecnico', 'commerciale', 'rappresentante', 'ingegnere'];
const SEGNO = 'Prova F24.5';

// testo delle sezioni del riquadro "Cosa tocca a me" del ruolo, dopo una lettura nuova
async function sezioni(s, corte) {
  return s.page.evaluate(async corte => {
    toccaAMeTutteAperte = !corte;   // come le altre prove: tutte le righe visibili
    if (typeof leggiMieiAvvisi === 'function') await leggiMieiAvvisi(true);
    await caricaToccaAMe();
    const box = document.getElementById(BOX_TOCCA_A_ME[ROLE]);
    const out = { _fonti: box ? box.querySelectorAll('[data-fonte]').length : -1, _avvisi: !!(box && box.querySelector('[data-fonte="avvisi-aperti"]')) };
    if (box) box.querySelectorAll('.tam-sez').forEach(x => { out[x.dataset.sez] = x.innerText.replace(/\s+/g, ' '); out['_n_' + x.dataset.sez] = x.querySelectorAll('.tam-riga').length; out['_corta_' + x.dataset.sez] = !!x.querySelector(':scope > .tam-righe > details[data-lista-resto]'); });
    return out;
  }, !!corte);
}

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  if (!/^f245_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f245_...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  if (psql("select to_regprocedure('public.in_attesa_di_altri()') is not null") !== 't') fermati('la copia non ha sql/379');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r || (r === 'titolare' && u.ruolo === 'informatico'))
    .sort((x, y) => ((y.ruolo === r) - (x.ruolo === r)) || (diProva(y) - diProva(x)) || String(x.id).localeCompare(String(y.id)))[0];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const ids = {};
  try {
    // spazio per le prove (crea_avviso_prova: max 20 aperte) e niente avvisi di prove vecchie
    psqlAdmin("update public.avvisi set stato = 'annullato', esito = 'spazio per la prova F24.5', chiuso_il = now() where prova and stato = 'aperto'");
    const tit = primo('titolare'), seg = primo('segreteria');
    const scadOggi = psql("select to_char(least(now() + interval '3 hours', ((now() at time zone 'Europe/Rome')::date + time '23:50') at time zone 'Europe/Rome'), 'YYYY-MM-DD\"T\"HH24:MI:SSOF')");
    const scad3 = psql("select to_char(now() + interval '3 days', 'YYYY-MM-DD\"T\"HH24:MI:SSOF')");
    const comm = psql("select id from public.commesse where stato not in ('chiusa','annullata') order by id limit 1");

    // ── 1. il titolare manda gli avvisi di prova dal sito ──
    const st = await sessioneCome(browser, url, tit, LARGHEZZA);
    sessioni.push(st);
    for (const ruolo of RUOLI.filter(r => r !== 'titolare')) {
      const u = primo(ruolo);
      if (!u) { KO('manca un utente ' + ruolo); continue; }
      const r = await st.page.evaluate(async (testo, dest, scad, rifTab, rifId) => {
        const x = await db.rpc('crea_avviso_prova', { p_testo: testo, p_destinatario_id: dest, p_destinatario_ruolo: null, p_rif_tabella: rifTab, p_rif_id: rifId, p_scadenza: scad, p_responsabile_ruolo: null, p_esito_obbligatorio: false });
        return x.error ? 'ERR ' + x.error.message : x.data;
      }, SEGNO + ' ' + ruolo, u.id, scadOggi, ruolo === 'capo_tecnico' && comm ? 'commesse' : null, ruolo === 'capo_tecnico' && comm ? comm : null);
      if (typeof r !== 'number') KO('crea_avviso_prova ' + ruolo + ': ' + r); else ids[ruolo] = r;
    }
    // al titolare: l'avviso nasce da un'azione della segreteria
    ids.titolare = Number(psqlAdmin("insert into public.avvisi (tipo, testo, destinatario_ruolo, scadenza, prova, creato_da, creato_da_nome) values ('prova', " +
      q(SEGNO + ' titolare') + ", 'titolare', '" + scadOggi + "', true, " + q(seg.id) + ", 'Prova') returning id").split('\n').pop());
    // tra 3 giorni alla segreteria; al commerciale un avviso nato dal tecnico con un importo
    ids.settimana = Number(psqlAdmin("insert into public.avvisi (tipo, testo, destinatario_id, destinatario_ruolo, scadenza, prova, creato_da, creato_da_nome) values ('prova', " +
      q(SEGNO + ' tra tre giorni') + ", " + q(seg.id) + ", 'segreteria', '" + scad3 + "', true, " + q(tit.id) + ", 'Prova') returning id").split('\n').pop());
    const tec = primo('tecnico');
    psqlAdmin("insert into public.avvisi (tipo, testo, destinatario_ruolo, prova, creato_da, creato_da_nome) values ('prova', " +
      q(SEGNO + ' costo 1.234,50 €') + ", 'commerciale', true, " + q(tec.id) + ", 'Prova')");
    ok('titolare: ' + Object.keys(ids).length + ' avvisi di prova pronti (7 dal sito con «crea_avviso_prova», scadenza ' + scadOggi + ')');

    // ── 2. ogni ruolo: «Da fare ora» oggi ──
    const sess = {};
    for (const ruolo of RUOLI) {
      const u = primo(ruolo);
      if (!u) continue;
      const s = ruolo === 'titolare' ? st : await sessioneCome(browser, url, u, ruolo === 'tecnico' ? 390 : LARGHEZZA);
      if (ruolo !== 'titolare') sessioni.push(s);
      sess[ruolo] = s;
      const x = await sezioni(s);
      const mio = SEGNO + ' ' + ruolo;
      if (!x.ora || x.ora.indexOf(mio) < 0 || /Da fare ora/.test(x.ora) === false) KO(ruolo + ': «' + mio + '» non in Da fare ora ' + JSON.stringify(x).slice(0, 400));
      else if ((x.ritardo || '').indexOf(mio) >= 0) KO(ruolo + ': già in ritardo');
      else if (!x._avvisi) KO(ruolo + ': sparita la riga «🔔 Avvisi aperti»');
      else ok(ruolo + ': «' + mio + '» in «📌 Da fare ora» («' + (x.ora.match(/Entro oggi alle \d\d:\d\d/) || ['?'])[0] + '»), ' + x._fonti + ' righe delle fonti come prima');
      if (ruolo === 'tecnico') {
        const largo = await s.page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
        await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'tecnico-390-oggi.png') });
        if (largo[0] > largo[1] + 1) KO('tecnico 390 px: scorrimento orizzontale ' + largo.join('/')); else ok('tecnico a 390 px: niente scorrimento orizzontale (' + largo.join('/') + ')');
        const att = x.attesa || '';
        if (att.indexOf('costo € …') < 0 || att.indexOf('1.234') >= 0) KO('tecnico: importo non nascosto «' + att + '»'); else ok('tecnico: in «⏳ In attesa di altri» «' + (att.match(/Prova F24\.5 costo € …[^›]*/) || ['?'])[0].trim() + '» (importo nascosto)');
      }
      if (ruolo === 'segreteria') {
        if ((x.settimana || '').indexOf(SEGNO + ' tra tre giorni') < 0) KO('segreteria: avviso tra 3 giorni non in Scadenze 7 gg ' + JSON.stringify(x).slice(0, 300));
        else ok('segreteria: «' + SEGNO + ' tra tre giorni» in «📅 Scadenze 7 gg» («' + (x.settimana.match(/Entro il \d\d\/\d\d\/\d{4}/) || ['?'])[0] + '»)');
        if ((x.attesa || '').indexOf(SEGNO + ' titolare') < 0 || !/Aspetta il ruolo Titolare/.test(x.attesa)) KO('segreteria (mittente): avviso al titolare non in attesa «' + (x.attesa || '') + '»');
        else ok('segreteria (mittente): «' + SEGNO + ' titolare» in «⏳ In attesa di altri» con «Aspetta il ruolo Titolare»');
      }
    }
    const xt = await sezioni(st);
    const inAttesa = RUOLI.filter(r => r !== 'titolare' && primo(r)).filter(r => (xt.attesa || '').indexOf(SEGNO + ' ' + r) >= 0);
    if (inAttesa.length !== RUOLI.length - 1 || /Prova F24\.5 titolare/.test(xt.attesa || '')) KO('titolare (mittente): in attesa ' + inAttesa.join(',') + ' «' + (xt.attesa || '').slice(0, 300) + '»');
    else ok('titolare (mittente): i 7 avvisi in «⏳ In attesa di altri» con chi e da quanto (es. «' + (xt.attesa.match(/Aspetta [^›]+›/) || ['?'])[0].trim() + '»)');
    const corta = await sezioni(st, true);
    if (corta._n_attesa > 5 && !corta._corta_attesa) KO('titolare: più di 5 attese senza «▾ Mostra tutti»'); else ok('titolare: liste corte con «▾ Mostra tutti» (attese ' + corta._n_attesa + ', ' + (corta._corta_attesa ? 'prime 5 visibili' : 'tutte visibili') + ')');
    await st.page.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-oggi.png'), fullPage: false });

    // tocco su un avviso: finestra 🔔 Avvisi sull'avviso
    const sseg = sess.segreteria;
    await sseg.page.evaluate(id => { const b = document.querySelector('.tam-avviso[data-avviso="' + id + '"]'); if (b) b.click(); }, ids.segreteria);
    await attendiQuiete(sseg.stato, 1200);
    const fin = await sseg.page.evaluate(id => ({ aperta: document.getElementById('m-avvisi') && document.getElementById('m-avvisi').classList.contains('on'), ev: !!document.querySelector('#avv-' + id) }), ids.segreteria);
    if (!fin.aperta || !fin.ev) KO('segreteria: il tocco non apre la finestra sull\'avviso ' + JSON.stringify(fin)); else ok('segreteria: il tocco su un avviso apre «🔔 Avvisi» su quell\'avviso');
    await sseg.page.evaluate(() => closeM('m-avvisi'));
    // tocco su un'attesa con la commessa: si apre la scheda della commessa
    if (comm && ids.capo_tecnico) {
      await st.page.evaluate(id => { const b = document.querySelector('.tam-attesa[data-attesa="' + id + '"]'); if (b) b.click(); }, ids.capo_tecnico);
      await attendiQuiete(st.stato, 2500);
      const pg = await st.page.evaluate(() => (document.querySelector('.page.on') || {}).id);
      if (pg !== 'pg-commessa-detail') KO('titolare: l\'attesa sulla commessa apre ' + pg); else ok('titolare: il tocco sull\'attesa del capo tecnico apre la scheda della commessa');
      await st.page.evaluate(() => gotoPage('dashboard'));
      await attendiQuiete(st.stato, 1500);
    }

    // ── 3. il giorno dopo: scadenza di ieri ──
    psqlAdmin("update public.avvisi set scadenza = scadenza - interval '1 day', creato_il = creato_il - interval '1 day' where id in (" + Object.values(ids).filter(i => i !== ids.settimana).join(',') + ')');
    for (const ruolo of RUOLI) {
      const s = sess[ruolo];
      if (!s) continue;
      const x = await sezioni(s);
      const mio = SEGNO + ' ' + ruolo;
      if ((x.ritardo || '').indexOf(mio) < 0 || (x.ora || '').indexOf(mio) >= 0) KO(ruolo + ': il giorno dopo non in In ritardo ' + JSON.stringify(x).slice(0, 400));
      else if (!/In ritardo di 1 giorno/.test(x.ritardo)) KO(ruolo + ': senza i giorni di ritardo «' + x.ritardo.slice(0, 200) + '»');
      else ok(ruolo + ': il giorno dopo «' + mio + '» in «🔴 In ritardo» con «In ritardo di 1 giorno»');
      if (ruolo === 'tecnico') await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'tecnico-390-domani.png') });
    }
    const xt2 = await sezioni(st);
    const scaduti = ((xt2.attesa || '').match(/⏰ scaduto/g) || []).length;
    const rossi = await st.page.evaluate(() => document.querySelectorAll('.tam-attesa.urgente').length);
    if (scaduti < RUOLI.length - 1 || rossi < RUOLI.length - 1 || !/da 1 giorno/.test(xt2.attesa)) KO('titolare: il giorno dopo le attese non sono rosse ' + scaduti + '/' + rossi + ' «' + (xt2.attesa || '').slice(0, 300) + '»');
    else ok('titolare (mittente): il giorno dopo le 7 attese sono rosse con «da 1 giorno · ⏰ scaduto»');
    await st.page.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-domani.png') });
    // ✓ Fatto dal destinatario: sparisce dalle attese del mittente
    const sct = sess.capo_tecnico;
    if (sct && ids.capo_tecnico) {
      const e = await sct.page.evaluate(async id => { const r = await db.rpc('segna_avviso_fatto', { p_id: id, p_esito: 'fatto (prova F24.5)' }); return r.error ? r.error.message : 'ok'; }, ids.capo_tecnico);
      const x = await sezioni(st);
      if (e !== 'ok' || (x.attesa || '').indexOf(SEGNO + ' capo_tecnico') >= 0) KO('capo tecnico ✓ Fatto: ' + e + ' «' + (x.attesa || '').slice(0, 200) + '»'); else ok('capo tecnico segna ✓ Fatto: l\'attesa sparisce al titolare');
    }

    // ── 3b. «▾ Mostra tutti» resta aperto: ✓ Fatto, ↻, altra pagina e Indietro ──
    const aspettaRiquadro = async () => { await attendi(1500); await st.page.waitForFunction(() => !toccaAMeInCaricamento, { timeout: 30000 }); await attendiQuiete(st.stato, 800); };
    const statoMostra = () => st.page.evaluate(() => { const d = document.querySelector('#' + BOX_TOCCA_A_ME[ROLE] + ' .tam-sez[data-sez="ritardo"] > .tam-righe > details[data-lista-resto]'); return d ? (d.open ? 'aperto' : 'chiuso') : 'manca'; });
    await sezioni(st, true);
    await st.page.evaluate(() => { const d = document.querySelector('#' + BOX_TOCCA_A_ME[ROLE] + ' .tam-sez[data-sez="ritardo"] > .tam-righe > details[data-lista-resto] > summary'); if (d) d.click(); });
    await attendi(300);
    const m0 = await statoMostra();
    if (m0 !== 'aperto') KO('titolare: «▾ Mostra tutti» di «In ritardo» non si apre (' + m0 + ')');
    else {
      // ✓ Fatto su un avviso (come la finestra 🔔 Avvisi: segna_avviso_fatto e ricaricaDopoAzioneAvviso di js/58)
      const e = await st.page.evaluate(async id => { const r = await db.rpc('segna_avviso_fatto', { p_id: id, p_esito: 'fatto (prova F24.5)' }); if (r.error) return r.error.message; await ricaricaDopoAzioneAvviso(); return 'ok'; }, ids.titolare);
      await aspettaRiquadro();
      const m1 = await statoMostra();
      // ↻ del riquadro
      await st.page.evaluate(() => document.querySelector('#' + BOX_TOCCA_A_ME[ROLE] + ' .tam-agg').click());
      await aspettaRiquadro();
      const m2 = await statoMostra();
      // altra pagina e freccia indietro
      await st.page.evaluate(() => gotoPage('commesse'));
      await attendiQuiete(st.stato, 1500);
      await st.page.goBack();
      await aspettaRiquadro();
      await attendi(2500);
      const m3 = await statoMostra();
      // solo js/47 (riquadro che non ricorda niente, come dopo un nuovo caricamento): Indietro lo riapre
      await st.page.evaluate(() => gotoPage('commesse'));
      await attendiQuiete(st.stato, 1500);
      await st.page.evaluate(() => { Object.keys(sezioniAperteTAM).forEach(k => delete sezioniAperteTAM[k]); });
      await st.page.goBack();
      await aspettaRiquadro();
      await attendi(2500);
      const m4 = await statoMostra();
      const pg = await st.page.evaluate(() => (document.querySelector('.page.on') || {}).id);
      if (e !== 'ok' || m1 !== 'aperto' || m2 !== 'aperto' || m3 !== 'aperto' || m4 !== 'aperto' || pg !== 'pg-dashboard') KO('titolare: «▾ Mostra tutti» dopo ✓ Fatto ' + m1 + ' (' + e + '), dopo ↻ ' + m2 + ', dopo Indietro ' + m3 + ', solo js/47 ' + m4 + ' (pagina ' + pg + ')');
      else ok('titolare: «▾ Mostra tutti» di «In ritardo» resta aperto dopo ✓ Fatto, dopo ↻ e tornando con Indietro da Commesse (anche con il solo js/47)');
      // richiuso dall'utente: resta chiuso al ↻
      await st.page.evaluate(() => { const d = document.querySelector('#' + BOX_TOCCA_A_ME[ROLE] + ' .tam-sez[data-sez="ritardo"] > .tam-righe > details[data-lista-resto] > summary'); if (d) d.click(); });
      await attendi(300);
      await st.page.evaluate(() => document.querySelector('#' + BOX_TOCCA_A_ME[ROLE] + ' .tam-agg').click());
      await aspettaRiquadro();
      const m5 = await statoMostra();
      if (m5 !== 'chiuso') KO('titolare: richiuso «▾ Mostra tutti» si riapre al ↻ (' + m5 + ')'); else ok('titolare: richiuso dall\'utente, «▾ Mostra tutti» resta chiuso al ↻');
    }
    // «N cose» senza doppioni: righe delle fonti tranne «🔔 Avvisi aperti» e «⚖️ Decisioni da prendere» (le decisioni sono avvisi) + avvisi aperti
    const conta = await st.page.evaluate(async () => {
      const box = document.getElementById(BOX_TOCCA_A_ME[ROLE]);
      const tot = Number(((box.querySelector('.tam-totale') || {}).textContent || '').replace(/\D/g, ''));
      const fonti = [...box.querySelectorAll('.tam-riga[data-fonte]')].filter(b => b.dataset.fonte !== 'avvisi-aperti' && b.dataset.fonte !== 'decisioni-titolare').length;
      const aperti = (await leggiMieiAvvisi(false) || []).filter(a => a.stato === 'aperto').length;
      return { tot, fonti, aperti };
    });
    if (conta.tot !== conta.fonti + conta.aperti) KO('titolare: «N cose» ' + JSON.stringify(conta)); else ok('titolare: «' + conta.tot + ' cose» = ' + conta.fonti + ' righe delle fonti + ' + conta.aperti + ' avvisi aperti (la riga «🔔 Avvisi aperti» non si conta due volte)');

    // ── 4. senza sql/379 ──
    const sz = await sessioneCome(browser, url, primo('segreteria'), LARGHEZZA, true);
    sessioni.push(sz);
    const xz = await sezioni(sz);
    if (xz.attesa !== undefined || !xz.ritardo || !xz.settimana) KO('senza sql/379: sezioni ' + Object.keys(xz).join(','));
    else ok('senza sql/379: niente «⏳ In attesa di altri», «🔴 In ritardo» e «📅 Scadenze 7 gg» ci sono');
    sz.stato.rete = sz.stato.rete.filter(r => !/in_attesa_di_altri_attivo/.test(r.dove));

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
    try { psqlAdmin("update public.avvisi set stato = 'annullato', esito = 'fine prova F24.5', chiuso_il = now() where testo like " + q(SEGNO + '%') + " and stato = 'aperto'"); } catch (e) { /* copia */ }
  }
  righe.forEach(r => console.log('ok: ' + r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
