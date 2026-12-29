#!/usr/bin/env node
// F24.9 Collaudo telefono: smoke test a 360×740 (telefono Android, touch) sulle 7 schermate da cantiere. Chrome headless,
// SOLO DATABASE LOCALE (una copia f249_... del database di prova: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>).
// Posta, telefono, finestre nuove e richieste esterne bloccate (come test/filtro-rete.js); schermate in F249_DOWNLOAD.
// Schermate: 1. scheda rilievo (rappresentante, motore delle schede, porte REI); 2. presa in carico (capo tecnico, i 7
// punti di Stato e storico); 3. scheda cantiere (capo tecnico, commessa in corso); 4. giornale di cantiere (tecnico
// caposquadra); 5. checklist di posa (tecnico della squadra del giorno); 6. spese dell'uscita (tecnico, passo Chiusura
// con «🚐 Casi dell'uscita» se c'è sql/367); 7. buono di lavoro (capo tecnico).
// FALLISCE se una schermata scorre in orizzontale (documento o contenitore interno, es. tabella larga) o se un elemento
// visibile esce dallo schermo; i comandi alti meno di 44 px sono solo «avviso». Anche errori JavaScript e 5xx.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_JWT_SECRET=<segreto> SMOKE_DB_NAME=<copia f249_...>
//      F249_DOWNLOAD=<cartella> node telefono-360.spec.js     (SMOKE_LARGHEZZA / SMOKE_ALTEZZA per un altro telefono)
// La copia si butta dopo: la prova lascia commesse cambiate di stato, giorno di cantiere e intervento di prova.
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
const CARTELLA_OUT = CONF.F249_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f249');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 360), ALTEZZA = Number(CONF.SMOKE_ALTEZZA || 740);
const ETICHETTA = 'PROVA F24.9';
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
    // prova «senza sql/382»: le funzioni di sql/382 rispondono come se mancassero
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
  await page.setViewport({ width: LARGHEZZA, height: ALTEZZA, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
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
const diProva = u => /(^|[^a-z])(prova|test|smoke)/i.test([u.nome, u.cognome, u.email].join(' '));

async function apriSito(browser, url) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false, rpc: [], accetta: [] };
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
const id36 = t => (String(t).match(/[0-9a-f-]{36}/) || [''])[0];
const R = 'set session_replication_role = replica; ';
// telefono Android (Chrome): le pagine che guardano il tipo di dispositivo lo vedono come un telefono vero
const UA_TELEFONO = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
async function sessioneCome(browser, url, u) {
  const s = await apriSito(browser, url);
  await s.page.setUserAgent(UA_TELEFONO);
  await login(s, u);
  await attendiQuiete(s.stato, 2000, 30000);
  return s;
}
async function aspettaModale(s, id, ms) {
  await s.page.waitForFunction(i => { const m = document.getElementById(i); return m && m.classList.contains('on'); }, { timeout: ms || 15000 }, id);
  await attendiQuiete(s.stato, 800);
}

// ── Misura della schermata: la finestra aperta (ultima .mbg.on) o la pagina aperta (.page.on) ──
// fuori: elementi visibili che escono dallo schermo a destra o a sinistra (anche se il contenitore li taglia);
// scorrono: contenitori con scroll orizzontale interno (tabelle larghe); pagina: scroll orizzontale del documento;
// piccoli: bottoni e campi alti meno di 44 px (solo avviso).
async function misura(s, nome, file) {
  await attendi(300);
  const m = await s.page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const aperte = Array.from(document.querySelectorAll('.mbg.on'));
    const radice = aperte.length ? (aperte[aperte.length - 1].querySelector('.modal') || aperte[aperte.length - 1]) : document.querySelector('.page.on');
    if (!radice) return { manca: true };
    const descr = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') +
      (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '') +
      ' «' + String(e.innerText || e.value || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 40) + '»';
    const visibile = e => { const r = e.getBoundingClientRect(); if (r.width === 0 || r.height === 0) return false; const cs = getComputedStyle(e); return cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const fuori = [], scorrono = [], piccoli = [], zoom = [];
    const segnati = new Set();
    radice.querySelectorAll('*').forEach(e => {
      if (!visibile(e)) return;
      const r = e.getBoundingClientRect();
      if (r.right > vw + 1 || r.left < -1) {
        segnati.add(e);
        if (!segnati.has(e.parentElement)) fuori.push(descr(e) + ' (' + Math.round(r.left) + '→' + Math.round(r.right) + ' px)');
      }
      const cs = getComputedStyle(e);
      if (/(auto|scroll)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1) scorrono.push(descr(e) + ' (' + e.scrollWidth + ' > ' + e.clientWidth + ' px)');
      const comando = e.tagName === 'BUTTON' || e.tagName === 'SELECT' || (e.tagName === 'A' && e.classList.contains('btn')) ||
        (e.tagName === 'INPUT' && !['hidden', 'checkbox', 'radio', 'file', 'range'].includes(e.type)) || e.tagName === 'TEXTAREA';
      if (comando && r.height < 43.5) piccoli.push(descr(e) + ' ' + Math.round(r.height) + ' px');
      // iPhone: Safari ingrandisce la pagina quando si tocca un campo con il testo sotto 16 px (poi scorre di lato)
      if ((e.tagName === 'INPUT' && !['hidden', 'checkbox', 'radio', 'file', 'range'].includes(e.type) || e.tagName === 'SELECT' || e.tagName === 'TEXTAREA') && parseFloat(cs.fontSize) < 16) zoom.push(descr(e) + ' ' + cs.fontSize);
    });
    const pagina = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - vw;
    return { vw, radice: descr(radice).slice(0, 60), pagina, fuori, scorrono, piccoli, zoom };
  });
  if (file) await s.page.screenshot({ path: path.join(CARTELLA_OUT, file), fullPage: false });
  m.nome = nome;
  return m;
}

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  if (!/^f249_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f249_... (mai il database postgres)');
  for (const f of ['scheda_cantiere_commessa()', 'giornale_caposquadra_attivo()', 'checklist_posa_attiva()', 'motore_schede_attivo()']) {
    const nome = f.replace('()', '');
    if (psql("select exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = " + q(nome) + ")") !== 't') fermati('la copia non ha ' + nome);
  }
  const con367 = psql("select to_regprocedure('public.casi_uscita_attivo()') is not null") === 't';
  const fallimenti = [], righe = [], avvisi = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const ct = utenti.find(u => u.ruolo === 'capo_tecnico');
  const tecnici = utenti.filter(u => u.ruolo === 'tecnico');
  const tec = tecnici[0], tec2 = tecnici[1];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [], misure = [];
  try {
    if (!ct || !tec || !tec2) throw new Error('servono capo tecnico e due tecnici attivi');
    // ── Dati di prova (la copia si butta dopo) ──
    const commesse = psql("select c.id || '|' || c.progetto_tecnico_id from public.commesse c where c.progetto_tecnico_id is not null and c.stato not in ('chiusa','annullata') order by c.creato_il limit 2").split('\n').map(r => r.split('|'));
    if (commesse.length < 2) throw new Error('servono due commesse aperte con il progetto');
    const [commA] = commesse[0], [commB, progB] = commesse[1];
    psql(R + "update public.commesse set stato = 'materiali_ordinati' where id = " + q(commA));
    psql(R + "update public.commesse set stato = 'in_corso', cantiere_referente_nome = 'Referente PROVA F24.9 con un nome molto lungo', cantiere_referente_telefono = '3331234567', cantiere_accessi = 'Accesso dal cancello carraio di via delle Industrie, chiedere la chiave al portiere' where id = " + q(commB));
    psql(R + "insert into public.commesse_lavorazioni (commessa_id, ordine, nome, ore_stimate) values (" + q(commB) + ", 1, 'Porte tagliafuoco REI 60 con maniglione antipanico', 12), (" + q(commB) + ", 2, 'Sigillature', 4)");
    const sch = id36(psql(R + "insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati, stato) values (" + q(progB) + ", 'porte_rei', 95, '{\"nome_scheda\":\"Prova telefono\"}', 'completata') returning id"));
    psql(R + "insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values (" +
      q(progB) + ", " + q(sch) + ", 71, 'Uscita di emergenza del magazzino ricambi, piano terra lato nord', 1, '{\"larghezza\":90,\"altezza\":210}'), (" + q(progB) + ", " + q(sch) + ", 72, 'Corridoio', 1, '{}')");
    const giorno = id36(psql(R + "insert into public.commesse_squadra_giorni (commessa_id, data) values (" + q(commB) + ", (now() at time zone 'Europe/Rome')::date) returning id"));
    psql(R + "insert into public.commesse_squadra_persone (giorno_id, utente_id, caposquadra) values (" + q(giorno) + ", " + q(tec.id) + ", true), (" + q(giorno) + ", " + q(tec2.id) + ", false)");
    const [cli, sede] = psql("select s.cliente_id || '|' || s.id from public.sedi_cliente s join public.clienti c on c.id = s.cliente_id order by s.creato_il nulls last limit 1").split('|');
    const odl = id36(psql(R + "insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, sede_id, stato, note_per_tecnico) values (" + q(cli) + ", 'ordinario_programmato', " + q(tec.id) + ", (now() at time zone 'Europe/Rome')::date, " + q(sede) + ", 'pianificato', 'PROVA F24.9 telefono') returning id"));
    const buono = psql("select id from public.schede_lavoro order by data_intervento desc nulls last limit 1");
    const rilievo = psql("select p.id || '|' || p.rappresentante_id from public.progetti_tecnici p join public.utenti u on u.id = p.rappresentante_id and u.ruolo = 'rappresentante' and u.attivo where p.stato = 'bozza' order by p.creato_il limit 1").split('|');
    if (!buono || !rilievo[0]) throw new Error('servono una scheda di lavoro e un progetto in bozza di un rappresentante');
    const rap = BACK.perId[rilievo[1]];

    // 1. Scheda rilievo (rappresentante): motore delle schede, porte REI, sul suo progetto in bozza
    const r = await sessioneCome(browser, url, rap); sessioni.push(r);
    await r.page.evaluate(async id => { await openProgettoDetail(id); }, rilievo[0]);
    await attendiQuiete(r.stato, 1200);
    await r.page.evaluate(async () => { await apriSchedaMotore(currentProgettoTecnicoId, 'porte_rei'); });
    await r.page.waitForSelector('#msm-motore', { timeout: 15000 });
    await attendiQuiete(r.stato, 800);
    misure.push(await misura(r, '1. Scheda rilievo (rappresentante, porte REI)', '1-scheda-rilievo.png'));

    // 2. Presa in carico (capo tecnico): Stato e storico → Presa in carico con i 7 punti
    const c = await sessioneCome(browser, url, ct); sessioni.push(c);
    await c.page.evaluate(async id => { await apriStatoCommessa(id, ''); }, commA);
    await aspettaModale(c, 'm-stato-commessa');
    await c.page.waitForFunction(() => document.querySelector('#msc-checklist .msc-punto'), { timeout: 15000 });
    await c.page.evaluate(() => { const s = ge('msc-stato'); s.value = 'in_preparazione'; aggiornaCambioStatoCommessa(); });
    await attendiQuiete(c.stato, 500);
    misure.push(await misura(c, '2. Presa in carico (capo tecnico, 7 punti)', '2-presa-in-carico.png'));
    await c.page.evaluate(() => closeM('m-stato-commessa'));

    // 3. Scheda cantiere (capo tecnico): commessa in corso, scheda «🏗️ Cantiere»
    await c.page.evaluate(async id => { await openCommessaDetail(id); }, commB);
    await attendiQuiete(c.stato, 4000);
    await c.page.waitForFunction(() => document.querySelector('#cmd-posizioni-cantiere [data-posizione-cantiere]'), { timeout: 15000 }).catch(() => {});
    misure.push(await misura(c, '3. Scheda cantiere (capo tecnico)', '3-scheda-cantiere.png'));

    // 7. Buono (capo tecnico): scheda di lavoro con il buono
    await c.page.evaluate(async id => { await openScheda(id); }, buono);
    await aspettaModale(c, 'm-scheda');
    await attendiQuiete(c.stato, 2500);
    const buonoM = await misura(c, '7. Buono di lavoro (capo tecnico)', '7-buono.png');
    await c.page.evaluate(() => closeM('m-scheda'));

    // 4. Giornale (tecnico caposquadra): dalla dashboard «📓 Giornale di cantiere»
    const t = await sessioneCome(browser, url, tec); sessioni.push(t);
    await t.page.waitForSelector('#tec-giornale-caposquadra button[data-giorno="' + giorno + '"]', { timeout: 15000 });
    await t.page.evaluate(g => document.querySelector('#tec-giornale-caposquadra button[data-giorno="' + g + '"]').click(), giorno);
    await aspettaModale(t, 'm-giornale-caposquadra');
    misure.push(await misura(t, '4. Giornale di cantiere (tecnico caposquadra)', '4-giornale.png'));
    await t.page.evaluate(() => closeM('m-giornale-caposquadra'));

    // 5. Checklist di posa (tecnico della squadra del giorno)
    await t.page.evaluate(async g => { await apriPosizioniGiornoCantiere(g); }, giorno);
    await t.page.waitForFunction(() => document.querySelector('#mpc-corpo [data-posa-punto]'), { timeout: 15000 });
    await attendiQuiete(t.stato, 800);
    misure.push(await misura(t, '5. Checklist di posa (tecnico)', '5-checklist.png'));
    await t.page.evaluate(() => { document.querySelectorAll('.mbg.on').forEach(m => m.classList.remove('on')); });

    // 6. Spese (tecnico): intervento di oggi, passo Chiusura con «🚐 Casi dell'uscita» e la spesa di accesso
    await t.page.evaluate(() => gotoPage('tecnico'));
    await attendiQuiete(t.stato, 1500);
    await t.page.evaluate(async id => { await disegnaTendinaInterventiTecnico(); ge('tc-odl').value = id; await preloadFromOdl(); }, odl);
    await attendiQuiete(t.stato, 1500);
    for (const n of [0, 1, 2, 3]) { await t.page.evaluate(x => tnext(x), n); await attendiQuiete(t.stato, 900); }
    const casi = await t.page.evaluate(() => { const b = ge('tc-casi-uscita'); if (!b || b.style.display === 'none') return false; ['tc-cu-spesa', 'tc-cu-secondo', 'tc-cu-ricambio'].forEach(i => { const x = ge(i); if (x) x.checked = true; }); if (typeof aggiornaCasiUscitaTecnico === 'function') aggiornaCasiUscitaTecnico(); return true; });
    if (con367 && !casi) KO('6. spese: riquadro «🚐 Casi dell\'uscita» non visibile nel passo Chiusura');
    await attendiQuiete(t.stato, 500);
    const sp = await t.page.evaluate(() => { const b = ge('tc-cu-spesa-euro'); if (b) b.scrollIntoView({ block: 'center' }); return !!b; });
    misure.push(await misura(t, '6. Spese dell\'uscita (tecnico, passo Chiusura' + (casi ? ' con la spesa di accesso' : ', senza sql/367') + ')', '6-spese.png'));
    if (casi && !sp) KO('6. spese: manca il campo dell\'importo della spesa di accesso');
    misure.push(buonoM);

    // ── Esito per schermata ──
    misure.forEach(m => {
      if (m.manca) { KO(m.nome + ': schermata non trovata'); return; }
      const err = [];
      if (m.pagina > 0) err.push('la pagina scorre in orizzontale di ' + m.pagina + ' px');
      if (m.fuori.length) err.push('fuori dallo schermo: ' + m.fuori.slice(0, 6).join(' | ') + (m.fuori.length > 6 ? ' (+' + (m.fuori.length - 6) + ')' : ''));
      if (m.scorrono.length) err.push('scroll orizzontale interno: ' + m.scorrono.slice(0, 4).join(' | '));
      if (err.length) KO(m.nome + ' a ' + m.vw + ' px: ' + err.join('; '));
      else ok(m.nome + ' a ' + m.vw + ' px: niente scroll orizzontale, niente fuori dallo schermo');
      if (m.zoom.length) avvisi.push(m.nome + ': ' + m.zoom.length + ' campi con il testo sotto 16 px (zoom di Safari su iPhone): ' + m.zoom.slice(0, 6).join(' | '));
      if (m.piccoli.length) avvisi.push(m.nome + ': ' + m.piccoli.length + ' comandi sotto 44 px: ' + m.piccoli.slice(0, 8).join(' | ') + (m.piccoli.length > 8 ? ' …' : ''));
    });

    sessioni.forEach(s => {
      s.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      s.stato.rete.filter(x => !rpcAttivaMancante(x)).forEach(x => (Number(x.status) >= 500 ? KO : (m => avvisi.push(m)))('rete: ' + x.metodo + ' ' + x.dove + ' ' + x.status + ' ' + x.msg));
    });
    const bloccate = [...new Set([].concat(...sessioni.map(s => s.stato.bloccate)))];
    if (bloccate.length) ok('richieste esterne bloccate: ' + bloccate.join(', '));
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
  }
  righe.forEach(x => console.log('ok: ' + x));
  if (CONF.SMOKE_AVVISI !== 'no') avvisi.forEach(x => console.log('avviso: ' + x));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
  process.exit(0);
})();
