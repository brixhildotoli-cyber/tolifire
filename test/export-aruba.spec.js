#!/usr/bin/env node
// F23.6 Export delle fatture verso Aruba (js/187 sopra fattura_xml_fatturapa di CA.10). Chrome headless,
// SOLO DATABASE LOCALE (una copia f236_...: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta, telefono,
// finestre nuove e richieste esterne bloccate; i file scaricati vanno in F236_DOWNLOAD.
// Dati di prova: test/export-aruba-dati.sql (fatture emesse dalle funzioni del sito come segreteria).
// Con F236_SENZA=1 (copia SENZA la funzione del database): nessun riquadro, nessun bottone, nessun errore.
// Senza F236_SENZA (copia con sql/330): dati FINTI dell'azienda caricati dalla prova e tolti alla fine;
// 1. segreteria: «🧾 Export per Aruba» → zip; fuori dallo zip, con il motivo, la fattura senza codice destinatario
//    né PEC, quella del condominio (tipo e causale della ritenuta non caricati) e quella d'anticipo (TD01 o TD02
//    non deciso); caricate le due regole FINTE, di nuovo: tutto nello zip tranne la fattura senza codice;
//    ogni XML VALIDO per lo schema ufficiale FatturaPA 1.2.2 (xmllint, F236_VALIDA); contenuti: TD01 22%, N1 con
//    esigibilità S, N6.7, DatiRitenuta, TD04 con la fattura collegata, TD02;
// 2. segreteria: «🧾 XML per Aruba» nella fattura (file IT…_xxxxx.xml valido) e l'errore nella fattura senza codice;
//    stato SDI «scartata» (scritto come lo scriverà il collegamento Aruba) visibile nella fattura e nell'elenco;
// 3. titolare: riquadro presente; tecnico, rappresentante, commerciale, capo tecnico: niente riquadro e la funzione
//    rifiutata anche dalla console (42501).
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia f236_...> [F236_SENZA=1] F236_DOWNLOAD=<cartella> node export-aruba.spec.js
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
const CARTELLA_OUT = CONF.F236_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f236');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F23.6';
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





async function sessioneCome(browser, url, u, largo) {
  const s = await apriSito(browser, url);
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
const VALIDA = CONF.F236_VALIDA || path.join(os.homedir(), 'Desktop/GESTIONALE-cassa/strumenti/fatturapa/valida-fatturapa.sh');
const CARTELLA_DL = path.join(CARTELLA_OUT, 'download');
function fileScaricati() { return fs.existsSync(CARTELLA_DL) ? fs.readdirSync(CARTELLA_DL) : []; }
async function attendiFile(re, prima, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 20000)) {
    const nuovi = fileScaricati().filter(n => re.test(n) && !prima.includes(n));
    if (nuovi.length && !fileScaricati().some(n => /\.crdownload$/.test(n))) return path.join(CARTELLA_DL, nuovi[0]);
    await attendi(200);
  }
  return null;
}
// zip estratto in una cartella nuova (file scaricato = dato non fidato: python isolato, solo nomi semplici)
function estraiZip(zip) {
  const dest = fs.mkdtempSync(path.join(CARTELLA_OUT, 'zip-'));
  const r = spawnSync('python3', ['-I', '-c', 'import sys,zipfile,os,re\nz=zipfile.ZipFile(sys.argv[1])\nfor n in z.namelist():\n  assert re.fullmatch(r"[A-Za-z0-9_.]+",n), n\n  open(os.path.join(sys.argv[2],n),"wb").write(z.read(n))\nprint(len(z.namelist()))', zip, dest], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('zip non leggibile: ' + r.stderr.slice(0, 200));
  return fs.readdirSync(dest).map(n => path.join(dest, n));
}
function valida(files) {
  const r = spawnSync('bash', [VALIDA].concat(files), { encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout + r.stderr).trim() };
}
function xp(file, expr) {
  const r = spawnSync('xmllint', ['--nonet', '--xpath', expr, file], { encoding: 'utf8' });
  return (r.stdout || '').trim();
}
const L = n => "//*[local-name()='" + n + "']";
const NUMERI = {};   // nome della scheda di prova -> { id, numero }

(async () => {
  fs.mkdirSync(CARTELLA_DL, { recursive: true });
  if (!/^f236_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f236_...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const SENZA = CONF.F236_SENZA === '1';
  const con330 = psql("select count(*) from pg_proc where proname = 'fatturapa_xml_attivo'") === '1';
  if (SENZA === con330) fermati(SENZA ? 'F236_SENZA=1 ma la copia ha la funzione fattura_xml_fatturapa' : 'la copia non ha sql/330 (usa F236_SENZA=1)');
  if (!SENZA && !fs.existsSync(VALIDA)) fermati('manca il validatore dello schema: ' + VALIDA);
  if (psql("select count(*) from pg_class where relname = 'f236_schede'") === '0') psqlAdmin(null, path.join(TEST, 'export-aruba-dati.sql'));
  psql("select s.nome || '|' || f.id || '|' || f.numero || '|' || f.tipo_documento from public.f236_schede s join public.fatture f on f.scheda_lavoro_id = s.scheda").split('\n').forEach(r => {
    const [nome, id, numero, tipo] = r.split('|');
    NUMERI[tipo === 'nota_credito' ? 'nota' : nome] = { id, numero };
  });
  NUMERI.anticipo = (r => ({ id: r.split('|')[0], numero: r.split('|')[1] }))(psql("select id || '|' || numero from public.fatture where origine = 'anticipo' and stato = 'emessa' order by numero limit 1"));
  const R = 'set session_replication_role = replica; ';
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), tit = primo('titolare');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const DATI_AZIENDA = "('cedente_denominazione', 'Antincendio di Prova F236 S.r.l.'), ('cedente_piva', '12345678903'), ('cedente_codice_fiscale', '12345678903'), " +
    "('cedente_regime_fiscale', 'RF01'), ('cedente_indirizzo', 'Via delle Prove'), ('cedente_numero_civico', '1'), ('cedente_cap', '56121'), ('cedente_comune', 'Pisa'), " +
    "('cedente_provincia', 'PI'), ('cedente_rea_ufficio', 'PI'), ('cedente_rea_numero', '000000'), ('cedente_rea_stato_liquidazione', 'LN'), ('trasmittente_id_codice', '12345678903')";
  const caricaFinti = valori => psqlAdmin("insert into public.fatture_parametri_fiscali (chiave, valido_dal, testo, descrizione, fonte, fonte_letta_il) select k, date '2000-01-01', t, 'PROVA F23.6 (dato finto)', 'PROVA F23.6: dato inventato per la prova', current_date from (values " + valori + ") x(k, t) where not exists (select 1 from public.fatture_parametri_fiscali p where p.chiave = x.k)");
  try {
    if (!SENZA) caricaFinti(DATI_AZIENDA);
    // ── Segreteria ──
    const s = await sessioneCome(browser, url, seg, LARGHEZZA);
    sessioni.push(s);
    await s.page.evaluate(() => gotoPage('fatture'));
    await attendiQuiete(s.stato, 2500);
    const boxVisibile = () => s.page.evaluate(() => { const b = document.getElementById('fat-aruba-box'); return !!b && b.style.display !== 'none' && /Export per Aruba/.test(b.innerText); });
    if (SENZA) {
      if (await boxVisibile()) KO('senza la funzione del database il riquadro compare'); else ok('senza la funzione del database: nessun riquadro «Export per Aruba»');
      await s.page.evaluate(id => apriFattura(id), NUMERI.normale.id);
      await attendiQuiete(s.stato, 2500);
      const btn = await s.page.evaluate(() => !!document.getElementById('mfat-aruba-btn'));
      if (btn) KO('senza la funzione del database il bottone della fattura compare'); else ok('senza la funzione del database: nessun bottone «XML per Aruba» nella fattura (PDF come prima)');
      const pdf = await s.page.evaluate(() => !!document.getElementById('mfat-pdf-box'));
      if (!pdf) KO('fattura emessa senza i bottoni del PDF'); else ok('fattura emessa con i bottoni del PDF di prima');
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'senza-fattura.png') });
    } else {
      if (!(await boxVisibile())) KO('segreteria: riquadro «Export per Aruba» assente'); else ok('segreteria: riquadro «🧾 Export per Aruba» in Fatture');
      const bloccoPeriodo = async () => {
        fileScaricati().filter(n => /\.zip$/.test(n)).forEach(n => fs.unlinkSync(path.join(CARTELLA_DL, n)));   // stesso nome a ogni giro
        const prima = fileScaricati();
        await s.page.evaluate(() => { document.querySelector('#fat-aruba-box details').open = true; document.getElementById('fat-aruba-da').value = '2026-01-01'; scaricaXmlArubaPeriodo(); });
        await s.page.waitForFunction(() => { const e = document.getElementById('fat-aruba-esito'); return e && !e.querySelector('.load') && e.innerText.trim(); }, { timeout: 60000 });
        await attendiQuiete(s.stato, 800);
        const zip = await attendiFile(/\.zip$/, prima);
        const esiti = await s.page.evaluate(() => Array.from(document.querySelectorAll('#fat-aruba-esito [data-aruba-fattura]')).map(d => ({ id: d.dataset.arubaFattura, esito: d.dataset.arubaEsito, testo: d.innerText })));
        return { zip, esiti };
      };
      // 1a. senza le regole della ritenuta e dell'anticipo
      let b1 = await bloccoPeriodo();
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'blocco-1.png'), fullPage: false });
      const esitoDi = (b, nome) => b.esiti.find(e => e.id === NUMERI[nome].id) || { esito: 'assente', testo: '' };
      if (!b1.zip) KO('primo zip non scaricato'); else ok('primo zip scaricato: ' + path.basename(b1.zip));
      [['senza', /codice destinatario|PEC/i], ['condo', /ritenuta/i], ['anticipo', /anticipo/i]].forEach(([n, re]) => {
        const e = esitoDi(b1, n);
        if (e.esito !== 'ko' || !re.test(e.testo)) KO('primo giro, ' + n + ' doveva restare fuori con il motivo: ' + e.esito + ' ' + e.testo.slice(0, 200));
        else ok('primo giro: fattura ' + NUMERI[n].numero + ' (' + n + ') fuori dallo zip con il motivo «' + (e.testo.split('\n').find(t => re.test(t)) || '').slice(0, 120) + '»');
      });
      ['normale', 'n1split', 'reverse', 'nota', 'nc'].forEach(n => { if (esitoDi(b1, n).esito !== 'ok') KO('primo giro, ' + n + ' non preparata: ' + esitoDi(b1, n).testo.slice(0, 200)); });
      // 1b. regole FINTE di ritenuta e anticipo (le decide il commercialista): tutto tranne la fattura senza codice
      caricaFinti("('ritenuta_condominio_tipo', 'RT02'), ('ritenuta_condominio_causale', 'A'), ('tipo_documento:anticipo', 'TD02')");
      const b2 = await bloccoPeriodo();
      { const el = await s.page.$('#fat-aruba-box'); if (el) await el.screenshot({ path: path.join(CARTELLA_OUT, 'blocco-2.png') }); }
      if (!b2.zip) KO('secondo zip non scaricato');
      else {
        const files = estraiZip(b2.zip);
        const nOk = b2.esiti.filter(e => e.esito === 'ok').length;
        if (files.length !== nOk) KO('nello zip ' + files.length + ' file, preparati ' + nOk);
        if (esitoDi(b2, 'senza').esito !== 'ko') KO('la fattura senza codice è finita nello zip');
        if (files.some(f => !/^IT12345678903_[0-9A-Z]{5}\.xml$/.test(path.basename(f)))) KO('nomi dei file: ' + files.map(f => path.basename(f)).join(', '));
        else ok('secondo zip: ' + files.length + ' XML con il nome IT<partita IVA>_<progressivo>.xml');
        const v = valida(files);
        if (!v.ok) KO('XSD: ' + v.out.slice(0, 1500)); else ok('schema ufficiale FatturaPA 1.2.2 (xmllint): ' + files.length + ' file VALIDI');
        const perNumero = {};
        files.forEach(f => { perNumero[xp(f, 'string(' + L('DatiGeneraliDocumento') + '/' + "*[local-name()='Numero'])")] = f; });
        const fileDi = n => perNumero[NUMERI[n].numero];
        const casi = [
          ['normale', 'ordinaria IVA 22%', f => xp(f, 'string(' + L('TipoDocumento') + ')') === 'TD01' && xp(f, 'string(' + L('DatiRiepilogo') + "/*[local-name()='AliquotaIVA'])") === '22.00'],
          ['n1split', 'riga N1 e split payment (esigibilità S)', f => xp(f, 'count(' + L('DettaglioLinee') + "[*[local-name()='Natura']='N1'])") === '1' && xp(f, 'string(' + L('EsigibilitaIVA') + ')') === 'S' && xp(f, 'string(' + L('ImportoPagamento') + ')') === '1050.00'],
          ['reverse', 'inversione contabile N6.7', f => xp(f, 'count(' + L('DettaglioLinee') + "[*[local-name()='Natura']='N6.7'])") === '1' && xp(f, 'string(' + L('DatiRiepilogo') + "/*[local-name()='Imposta'])") === '0.00'],
          ['condo', 'condominio con ritenuta', f => xp(f, 'string(' + L('DatiRitenuta') + "/*[local-name()='ImportoRitenuta'])") === '80.00' && xp(f, 'string(' + L('DatiRitenuta') + "/*[local-name()='TipoRitenuta'])") === 'RT02'],
          ['nota', 'nota di credito TD04', f => xp(f, 'string(' + L('TipoDocumento') + ')') === 'TD04' && xp(f, 'string(' + L('DatiFattureCollegate') + "/*[local-name()='IdDocumento'])") === NUMERI.nc.numero],
          ['nc', 'fattura annullata (stornata)', f => xp(f, 'string(' + L('TipoDocumento') + ')') === 'TD01'],
          ['anticipo', 'fattura d\'anticipo TD02', f => xp(f, 'string(' + L('TipoDocumento') + ')') === 'TD02']
        ];
        casi.forEach(([n, testo, prova]) => {
          const f = fileDi(n);
          if (!f) KO(testo + ': file assente nello zip (' + NUMERI[n].numero + ')');
          else if (!prova(f)) KO(testo + ': contenuto inatteso in ' + path.basename(f));
          else ok(testo + ' (n. ' + NUMERI[n].numero + '): ' + path.basename(f) + ' valido e con i dati attesi');
        });
      }
      // 2. una fattura sola dalla finestra della fattura
      await s.page.evaluate(id => apriFattura(id), NUMERI.n1split.id);
      await attendiQuiete(s.stato, 2500);
      let prima = fileScaricati();
      const c = await s.page.evaluate(() => { const b = document.getElementById('mfat-aruba-btn'); if (b) b.click(); return !!b; });
      if (!c) KO('bottone «XML per Aruba» assente nella fattura emessa');
      else {
        await attendiQuiete(s.stato, 1500);
        const f = await attendiFile(/\.xml$/, prima);
        const v = f && valida([f]);
        if (!f || !v.ok) KO('XML singolo: ' + (f ? v.out.slice(0, 500) : 'non scaricato'));
        else ok('«🧾 XML per Aruba» nella fattura n. ' + NUMERI.n1split.numero + ': ' + path.basename(f) + ' valido per lo schema');
        await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'fattura-xml.png') });
      }
      await s.page.evaluate(id => apriFattura(id), NUMERI.senza.id);
      await attendiQuiete(s.stato, 2500);
      prima = fileScaricati();
      await s.page.evaluate(() => document.getElementById('mfat-aruba-btn').click());
      await attendiQuiete(s.stato, 1500);
      const err = await s.page.evaluate(() => (document.getElementById('mfat-aruba-esito') || {}).innerText || '');
      if (!/XML non preparato/.test(err) || fileScaricati().length !== prima.length) KO('fattura senza codice: ' + err.slice(0, 200));
      else ok('fattura senza codice destinatario né PEC: nessun file, «XML non preparato» con il motivo');
      // stato SDI «scartata» scritto come farà il collegamento Aruba (trigger spenti, solo nella copia)
      psqlAdmin(R + "update public.fatture set stato_sdi = 'scartata', stato_sdi_il = now() where id = '" + NUMERI.n1split.id + "'");
      await s.page.evaluate(id => apriFattura(id), NUMERI.n1split.id);
      await attendiQuiete(s.stato, 2500);
      const sdi = await s.page.evaluate(() => (document.getElementById('m-fattura') || {}).innerText || '');
      if (!/Stato SDI:\s*scartata/i.test(sdi)) KO('stato SDI non visibile nella fattura'); else ok('fattura con lo stato SDI «scartata»: la segreteria lo vede nella fattura');
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'fattura-scartata.png') });
      await s.page.evaluate(() => closeM('m-fattura'));
      const b3 = await bloccoPeriodo();
      if (!/SDI: scartata/.test(esitoDi(b3, 'n1split').testo)) KO('stato SDI non visibile nell\'elenco dell\'export'); else ok('nell\'elenco dell\'export la fattura mostra «SDI: scartata»');
      // la segreteria non scrive lo stato SDI dalla console
      const scr = await daConsole(s, "const r = await db.from('fatture').update({ stato_sdi: 'consegnata' }).eq('id', '" + NUMERI.normale.id + "').select('id'); return r.error ? r.error.code : 'scritto ' + (r.data || []).length;");
      if (scr !== '42501') KO('segreteria scrive lo stato SDI da console: ' + scr); else ok('segreteria da console: stato SDI non scrivibile (42501, lo scrive solo il collegamento Aruba)');
    }
    await chiudi(s);

    // ── Titolare e ruoli senza export ──
    const altri = [tit].concat(['tecnico', 'rappresentante', 'commerciale', 'capo_tecnico', 'contabile'].map(primo).filter(Boolean));
    for (const u of altri) {
      const x = await sessioneCome(browser, url, u, LARGHEZZA);
      sessioni.push(x);
      const puo = await x.page.evaluate(() => typeof canAccessPage === 'function' && canAccessPage('fatture'));
      if (puo) { await x.page.evaluate(() => gotoPage('fatture')); await attendiQuiete(x.stato, 2500); }
      const vis = await x.page.evaluate(() => { const b = document.getElementById('fat-aruba-box'); return !!b && b.style.display !== 'none' && /Export per Aruba/.test(b.innerText); });
      if (u.ruolo === 'titolare') {
        if (vis !== !SENZA) KO('titolare: riquadro ' + (vis ? 'presente' : 'assente')); else ok('titolare: riquadro ' + (SENZA ? 'assente senza la funzione del database' : 'presente'));
      } else {
        if (vis) KO(u.ruolo + ': vede il riquadro dell\'export'); else ok(u.ruolo + ': nessun riquadro dell\'export' + (puo ? ' (pagina Fatture aperta)' : ''));
        if (!SENZA && u.ruolo !== 'contabile') {
          const c = await daConsole(x, "const r = await db.rpc('fattura_xml_fatturapa', { p_fattura_id: '" + NUMERI.normale.id + "' }); return r.error ? r.error.code : (r.data && r.data.ok ? 'XML' : 'niente');");
          if (c !== '42501') KO(u.ruolo + ' da console: ' + c); else ok(u.ruolo + ' da console: XML rifiutato dal database (42501)');
        }
      }
      await chiudi(x);
    }

    sessioni.forEach(x => {
      x.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      x.stato.rete.filter(r => !rpcAttivaMancante(r)
        && !(/\/rpc\/fattura_xml_fatturapa$/.test(r.dove) && r.status === 403)
        && !(/\/rpc\/emetti_nota_credito_parziale$/.test(r.dove) && /Fattura non trovata/.test(r.msg))   // js/52: domanda «c'è la nota parziale?» con una fattura finta
        && !(r.metodo === 'PATCH' && /\/fatture$/.test(r.dove) && r.status === 403)   // prova voluta: stato SDI scritto dalla console
      ).forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
      x.stato.console.filter(t => !/404|403|Failed/.test(t)).forEach(t => KO('console: ' + t));
      if (x.stato.bloccate.length) ok('richieste esterne bloccate: ' + [...new Set(x.stato.bloccate)].join(', '));
    });
    if (SENZA) {
      const nuove = sessioni.flatMap(x => x.stato.rpc).filter(n => n === 'fattura_xml_fatturapa');
      if (nuove.length) KO('senza la funzione richieste dell\'XML: ' + nuove.length); else ok('senza la funzione del database solo la domanda fatturapa_xml_attivo (404, il sito resta com\'era)');
    }
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const x of sessioni) await chiudi(x);
    await browser.close();
    srv.close();
    try {
      psqlAdmin("delete from public.fatture_parametri_fiscali where descrizione = 'PROVA F23.6 (dato finto)'; " + R + "update public.fatture set stato_sdi = null, stato_sdi_il = null where id in (select f.id from public.fatture f join public.f236_schede s on s.scheda = f.scheda_lavoro_id)");
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('ok: ' + r));
  console.log('Schermate e file: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
