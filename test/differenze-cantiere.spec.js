#!/usr/bin/env node
// F20.8 segnalazione differenze dal cantiere (sql/176 + js/127), SOLO DATABASE LOCALE. Commessa in corso con il
// progetto: scheda porte REI con P-61 (90 × 210) e P-62, giorno di cantiere OGGI con un tecnico.
// Tecnico a 390 px (dal suo giorno, «📍 Posizioni da posare»): «📐 Differenza» su P-61, vano 85 × 210 con foto e
// motivo → avviso ad Acquisti, «⚠️ differenza da decidere», posizione libera (checklist ancora spuntabile);
// supporto non compatibile su P-62 → avviso urgente all'ingegnere; lavoro extra → al capo tecnico.
// Capo tecnico: riquadro nella scheda Cantiere, «🧾 Manda in variante» (lavoro extra di js/36), «⛔ Non eseguire»,
// «eseguito» rifiutato dal database. Acquisti decide P-61 (variante al cliente). Ingegnere dalla sua finestra decide
// il supporto. Rappresentante e segreteria da console: rifiutati dal database. Senza sql/176 (PGRST202): nessun
// riquadro, nessun errore. Alla fine il database è come prima (conteggio delle righe di tutte le tabelle).
// Uso: cd test && node differenze-cantiere.spec.js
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
const ETICHETTA = 'PROVA DIFF';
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
  // «senza sql/176»: le funzioni delle differenze non ci sono
  if (stato.senza176 && /^\/rest\/v1\/rpc\/(differenze_cantiere_attive|differenze_cantiere_commessa|differenze_cantiere_giorno|differenze_da_decidere|segnala_differenza_cantiere)$/.test(p)) {
    return json(404, { code: 'PGRST202', message: 'Could not find the function (prova senza sql/176)' });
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
// clic su un bottone (testo) dentro un contenitore
async function premi(s, cont, testoBottone, dentro) {
  const ok = await s.page.evaluate((cont, testoBottone, dentro) => {
    const base = document.querySelector(cont);
    const zona = base && dentro ? base.querySelector(dentro) : base;
    const b = zona && Array.from(zona.querySelectorAll('button')).find(x => x.textContent.includes(testoBottone) && x.offsetParent !== null);
    if (!b) return false;
    b.setAttribute('data-prova-clic', '1');
    return true;
  }, cont, testoBottone, dentro || null);
  if (!ok) return false;
  await s.page.click('[data-prova-clic="1"]');
  await s.page.evaluate(() => { const b = document.querySelector('[data-prova-clic]'); if (b) b.removeAttribute('data-prova-clic'); });
  await attendiQuiete(s.stato, 900);
  return true;
}
async function compila(s, valori) {
  await s.page.evaluate(v => {
    Object.keys(v).forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      if (el.type === 'checkbox') el.checked = !!v[id]; else el.value = v[id];
      el.dispatchEvent(new Event(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', { bubbles: true }));
    });
  }, valori);
}
async function inviaSegnalazione(s, valori) {
  await compila(s, { 'dif-tipo': valori.tipo });
  if (valori.posizione !== undefined) await compila(s, { 'dif-posizione': valori.posizione });
  const resto = Object.assign({}, valori.campi || {}, { 'dif-causale': valori.causale, 'dif-motivo': valori.motivo });
  await compila(s, resto);
  const f = await s.page.$('#dif-foto');
  await f.uploadFile(FOTO);
  await s.page.click('#dif-salva');
  await attendiQuiete(s.stato, 2500);
}
const FOTO = path.join(CARTELLA_OUT, 'vano-prova-differenza.png');
const CONTA_TUTTE = "select string_agg(t || '=' || n, ',' order by t) from (select c.relname t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', c.relname), false, true, '')))[1]::text n " +
  "from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'registro_azioni') x";

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const OK = (cond, msg) => { if (cond) righe.push('ok: ' + msg); else KO(msg); };
  if (psql("select to_regprocedure('public.differenze_cantiere_attive()') is not null") !== 't') { console.log('TEST NON AVVIATO: manca sql/176 nel database locale'); process.exit(2); }
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const di = r => utenti.find(u => u.ruolo === r);
  const ct = di('capo_tecnico'), tec = di('tecnico'), com = di('commerciale'), ing = di('ingegnere'), seg = di('segreteria');
  const [comm, prog, statoPrima, rapId] = psql("select c.id || '|' || c.progetto_tecnico_id || '|' || c.stato || '|' || coalesce(p.rappresentante_id, pt.rappresentante_id, cl.rappresentante_id) from public.commesse c " +
    "left join public.preventivi p on p.id = c.preventivo_id left join public.progetti_tecnici pt on pt.id = c.progetto_tecnico_id left join public.clienti cl on cl.id = c.cliente_id " +
    "where c.progetto_tecnico_id is not null and c.stato not in ('chiusa','annullata') and coalesce(p.rappresentante_id, pt.rappresentante_id, cl.rappresentante_id) is not null order by c.creato_il limit 1").split('|');
  const rap = BACK.perId[rapId] || di('rappresentante');
  const id36 = t => (String(t).match(/[0-9a-f-]{36}/) || [''])[0];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 120000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const VUOTO = '00000000-0000-0000-0000-000000000000';
  let sch = '', giorno = '', storageFinto = false;
  const avvio = psql("select now()::text");
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  fs.writeFileSync(FOTO, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const prima = psql(CONTA_TUTTE, 'supabase_admin');
  const diffDb = cond => psql("select coalesce(string_agg(d.numero || ':' || d.tipo || ':' || d.stato || ':' || coalesce(d.posizione_codice, '-') || ':' || d.chi_paga, ',' order by d.numero), '') from public.differenze_cantiere d where d.commessa_id = " + q(comm) + (cond ? ' and ' + cond : ''));
  const avvisoDb = (tipo, ruolo) => psql("select coalesce(string_agg(case when urgente then 'URG ' else '' end || testo, ' || '), '') from public.avvisi where tipo = " + q(tipo) + " and destinatario_ruolo = " + q(ruolo) + " and rif_id = " + q(comm) + " and stato = 'aperto'");
  try {
    if (psql("select to_regclass('storage.objects') is null", 'supabase_admin') === 't') {
      psql("create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now())", 'supabase_admin');
      storageFinto = true;
    }
    psql("set session_replication_role = replica; update public.commesse set stato = 'in_corso' where id = " + q(comm));
    sch = id36(psql("set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati, stato) values (" + q(prog) + ", 'porte_rei', 94, '{\"nome_scheda\":\"Prova differenze\"}', 'completata') returning id"));
    psql("set session_replication_role = replica; insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values (" +
      q(prog) + ", " + q(sch) + ", 61, 'Uscita magazzino', 1, '{\"larghezza\":90,\"altezza\":210}'), (" + q(prog) + ", " + q(sch) + ", 62, 'Corridoio', 1, '{\"larghezza\":120,\"altezza\":215}')");
    giorno = id36(psql("set session_replication_role = replica; insert into public.commesse_squadra_giorni (commessa_id, data) values (" + q(comm) + ", (now() at time zone 'Europe/Rome')::date) returning id"));
    psql("set session_replication_role = replica; insert into public.commesse_squadra_persone (giorno_id, utente_id) values (" + q(giorno) + ", " + q(tec.id) + ")");
    const p61 = psql("select id from public.progetti_tecnici_posizioni where scheda_id = " + q(sch) + " and numero = 61");
    const p62 = psql("select id from public.progetti_tecnici_posizioni where scheda_id = " + q(sch) + " and numero = 62");

    // ── Tecnico della squadra di oggi, telefono ──
    const t = await sessioneCome(browser, url, tec, 390); sessioni.push(t);
    await attendiQuiete(t.stato, 2500, 30000);
    await toastSpia(t);
    await t.page.evaluate(async g => { await apriPosizioniGiornoCantiere(g); }, giorno);
    await attendiQuiete(t.stato, 2000);
    const M = '#mpc-corpo';
    OK(/Differenze dal cantiere/.test(await testo(t, M + ' [data-diff-testa]')), 'tecnico: riquadro «📐 Differenze dal cantiere» nelle posizioni del giorno');
    OK(await premi(t, M, '📐 Differenza', '[data-posizione-cantiere="P-61"]'), 'tecnico: «📐 Differenza» sotto P-61');
    OK(await t.page.evaluate(() => ge('dif-tipo').value === 'misura' && /Misura del rilievo: 90 × 210 cm/.test(ge('dif-campi').innerText)), 'finestra aperta su «Misura diversa» con la misura del rilievo');
    // senza foto: il sito ferma
    await compila(t, { 'dif-larghezza': '85', 'dif-altezza': '210', 'dif-causale': 'misura_cliente', 'dif-motivo': 'Il vano è più stretto del rilievo' });
    OK(/Fuori tolleranza \(5 cm\)/.test(await testo(t, '#dif-anteprima')), 'anteprima: «Fuori tolleranza (5 cm): avviso ad Acquisti»');
    await t.page.click('#dif-salva'); await attendiQuiete(t.stato, 800);
    OK((await messaggi(t)).some(m => /La foto è obbligatoria/.test(m)), 'senza foto: «La foto è obbligatoria»');
    await inviaSegnalazione(t, { tipo: 'misura', causale: 'misura_cliente', motivo: 'Il vano è più stretto del rilievo', campi: { 'dif-larghezza': '85', 'dif-altezza': '210' } });
    OK(diffDb() === '1:misura:da_decidere:P-61:cliente', 'P-61 da decidere nel database, paga il cliente ⇒ ' + diffDb());
    OK(t.stato.caricamenti.some(p => new RegExp('commesse-documenti/' + comm + '/cantiere/differenza_P-61_\\d+_').test(p)), 'foto caricata in commesse-documenti/<commessa>/cantiere/differenza_P-61_…');
    OK(psql("select count(*) from public.commesse_documenti where commessa_id = " + q(comm) + " and cartella = 'cantiere' and storage_path like '%/differenza_P-61_%' and caricato_da = " + q(tec.id)) === '1', 'foto registrata nella cartella Cantiere a nome del tecnico');
    const avvCom = avvisoDb('differenza_cantiere', 'commerciale');
    OK(/P-61 misura diversa: trovato 85 × 210 cm, rilievo 90 × 210 cm \(5 cm\)/.test(avvCom) && /foto/.test(avvCom), 'avviso ad Acquisti con P-61 e la foto ⇒ ' + avvCom.slice(0, 200));
    OK(/⚠️ differenza da decidere/.test(await testo(t, M + ' [data-posizione-cantiere="P-61"]')), 'P-61 «⚠️ differenza da decidere» (nessun blocco)');
    OK(await t.page.evaluate(() => !!document.querySelector('#mpc-corpo [data-posizione-cantiere="P-61"] [data-posa] button')), 'posizione libera: la checklist di posa di P-61 ha ancora i bottoni');
    // supporto su P-62 e lavoro extra
    OK(await premi(t, M, '📐 Differenza', '[data-posizione-cantiere="P-62"]'), 'tecnico: «📐 Differenza» sotto P-62');
    await inviaSegnalazione(t, { tipo: 'supporto', causale: 'condizioni_cantiere', motivo: 'Parete in cartongesso non prevista dal certificato' });
    OK(/^URG .*P-62 supporto non compatibile/.test(avvisoDb('differenza_supporto', 'ingegnere')), 'supporto: avviso URGENTE all\'ingegnere ⇒ ' + avvisoDb('differenza_supporto', 'ingegnere').slice(0, 160));
    OK(await premi(t, M + ' [data-diff-testa]', '📐 Segnala una differenza'), 'tecnico: «📐 Segnala una differenza» per tutta la commessa');
    await inviaSegnalazione(t, { tipo: 'extra', posizione: '', causale: 'richiesta_cliente', motivo: 'Chiesto dal responsabile di stabilimento', campi: { 'dif-descr': 'Sigillatura del secondo cavedio', 'dif-chiesto': 'Sig. Bianchi' } });
    OK(diffDb("tipo = 'extra'") === '3:extra:da_decidere:-:cliente' && /secondo cavedio/.test(avvisoDb('differenza_da_registrare', 'capo_tecnico')), 'lavoro extra del tecnico: da registrare, avviso al capo tecnico ⇒ ' + diffDb("tipo = 'extra'"));
    // impedimento → Fermo
    OK(await premi(t, M + ' [data-diff-testa]', '📐 Segnala una differenza'), 'tecnico: di nuovo la finestra');
    await compila(t, { 'dif-tipo': 'impedimento' });
    OK(/si usa 🛑 Fermo/.test(await testo(t, '#dif-campi')) && await t.page.evaluate(() => ge('dif-salva').style.display === 'none'), 'impedimento: rimanda a «🛑 Fermo», niente invio qui');
    await t.page.evaluate(() => closeM('m-differenza-cantiere'));
    const errT = (await messaggi(t)).filter(m => /^err/.test(m) && !/La foto è obbligatoria/.test(m));
    OK(!errT.length, 'tecnico: nessun messaggio di errore ⇒ ' + errT.join(' / '));
    if (t.stato.erroriJs.length) KO('tecnico: errori JavaScript: ' + t.stato.erroriJs.join(' | '));
    await chiudi(t);

    // ── Capo tecnico (ufficio) ──
    const c = await sessioneCome(browser, url, ct, 1280); sessioni.push(c);
    await attendiQuiete(c.stato, 2500, 30000);
    await toastSpia(c);
    await c.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(c.stato, 4500);
    const C = '#cmd-differenze-cantiere';
    const riq = await testo(c, C);
    OK(/Differenze dal cantiere/.test(riq) && /3 aperte/.test(riq) && /Supporto non compatibile/.test(riq), 'capo tecnico: riquadro con 3 aperte ⇒ "' + riq.slice(0, 160) + '"');
    OK(/⚠️ differenza da decidere/.test(await testo(c, '#cmd-posizioni-cantiere [data-posizione-cantiere="P-62"]')), 'capo tecnico: P-62 «⚠️ differenza da decidere» nelle posizioni');
    OK(await premi(c, C, '🧾 Manda in variante'), 'capo tecnico: «🧾 Manda in variante ad Acquisti»');
    OK(diffDb("tipo = 'extra'") === '3:extra:in_variante:-:cliente', 'lavoro extra in variante ⇒ ' + diffDb("tipo = 'extra'"));
    OK(psql("select count(*) from public.commesse_lavori_extra le join public.differenze_cantiere d on d.lavoro_extra_id = le.id where d.commessa_id = " + q(comm) + " and le.stato = 'richiesto' and le.descrizione = 'Sigillatura del secondo cavedio'") === '1', 'un lavoro extra (registra_lavoro_extra) da preventivare');
    OK(/prezzo e variante/.test(avvisoDb('differenza_extra', 'commerciale')) && psql("select count(*) from public.avvisi where tipo = 'differenza_extra' and destinatario_id = " + q(rap.id) + " and stato = 'aperto' and rif_id = " + q(comm)) === '1', 'avvisi ad Acquisti e al rappresentante del cliente');
    await attendiQuiete(c.stato, 1500);
    const riq2 = await testo(c, C);
    OK(/Non eseguire: aspetta la variante/.test(riq2) && !/Segna eseguito/.test(riq2), 'capo tecnico: «⛔ Non eseguire», nessun «Segna eseguito»');
    OK(/📐 Segnalato dal cantiere da/.test(await testo(c, '#cmd-lavori-extra')), 'tra i «➕ Lavori extra» con l\'origine dal cantiere e la foto');
    const dExtra = psql("select id from public.differenze_cantiere where commessa_id = " + q(comm) + " and tipo = 'extra'");
    const cons = await c.page.evaluate(async id => { const r = await db.rpc('segna_differenza_eseguita', { p_differenza_id: id }); return r.error ? r.error.code + ' ' + r.error.message : 'passato'; }, dExtra);
    OK(/^23514 Non eseguire/.test(cons), 'console: extra senza variante accettata «eseguito» rifiutato dal database ⇒ ' + cons);
    const errC = (await messaggi(c)).filter(m => /^err/.test(m));
    OK(!errC.length, 'capo tecnico: nessun messaggio di errore ⇒ ' + errC.join(' / '));
    if (c.stato.erroriJs.length) KO('capo tecnico: errori JavaScript: ' + c.stato.erroriJs.join(' | '));
    await chiudi(c);

    // ── Acquisti: decide P-61 ──
    const a = await sessioneCome(browser, url, com, 1280); sessioni.push(a);
    await attendiQuiete(a.stato, 2500, 30000);
    await toastSpia(a);
    await a.page.evaluate(async id => { await openCommessaDetail(id); mostraTabCommessa('cantiere'); }, comm);
    await attendiQuiete(a.stato, 4500);
    const riqA = await testo(a, C);
    OK(/🧭 Decidi/.test(riqA) && !/Segnala una differenza/.test(riqA), 'Acquisti: «🧭 Decidi», non segnala ⇒ "' + riqA.slice(0, 120) + '"');
    OK(await premi(a, C + ' [data-differenza="' + psql("select id from public.differenze_cantiere where commessa_id = " + q(comm) + " and numero = 1") + '"]', '🧭 Decidi'), 'Acquisti: «🧭 Decidi» su P-61');
    OK(await a.page.evaluate(() => !Array.from(ge('dec-dif-scelta').options).some(o => o.value === 'a_corpo')), 'finestra: solo le decisioni della misura');
    await compila(a, { 'dec-dif-scelta': 'variante_cliente', 'dec-dif-nota': 'Porta 80 × 210 al posto della 90, variante al cliente' });
    OK(/il cliente \(variante\)/.test(await testo(a, '#dec-dif-paga')), 'chi paga: il cliente (variante)');
    await a.page.click('#dec-dif-salva'); await attendiQuiete(a.stato, 2000);
    OK(diffDb('numero = 1') === '1:misura:decisa:P-61:cliente' && avvisoDb('differenza_cantiere', 'commerciale') === '' && /decisa la differenza n. 1/.test(avvisoDb('differenza_decisa', 'capo_tecnico')),
      'P-61 decisa, avviso ad Acquisti chiuso, capo tecnico avvisato');
    const consA = await a.page.evaluate(async id => { const r = await db.rpc('decidi_differenza_cantiere', { p_differenza_id: id, p_decisione: 'non_si_posa', p_nota: 'Non si posa così' }); return r.error ? r.error.code : 'passato'; },
      psql("select id from public.differenze_cantiere where commessa_id = " + q(comm) + " and tipo = 'supporto'"));
    OK(consA === '42501', 'console: Acquisti non decide il supporto (ingegnere) ⇒ ' + consA);
    if (a.stato.erroriJs.length) KO('Acquisti: errori JavaScript: ' + a.stato.erroriJs.join(' | '));
    await chiudi(a);

    // ── Ingegnere: dalla sua finestra decide il supporto ──
    const g = await sessioneCome(browser, url, ing, 1280); sessioni.push(g);
    await attendiQuiete(g.stato, 3000, 30000);
    await toastSpia(g);
    await g.page.evaluate(async () => { await apriDifferenzeDaDecidere(); });
    await attendiQuiete(g.stato, 1500);
    const lista = await testo(g, '#dif-da-decidere');
    OK(/P-62/.test(lista) && /urgente/.test(lista) && !/P-61/.test(lista), 'ingegnere: «📐 Differenze dal cantiere» con il supporto di P-62 (urgente) ⇒ "' + lista.slice(0, 160) + '"');
    OK(await premi(g, '#dif-da-decidere', '🧭 Decidi'), 'ingegnere: «🧭 Decidi»');
    await compila(g, { 'dec-dif-scelta': 'non_si_posa', 'dec-dif-nota': 'Serve il sistema per cartongesso: si cambia prodotto' });
    await g.page.click('#dec-dif-salva'); await attendiQuiete(g.stato, 2000);
    OK(diffDb("tipo = 'supporto'") === '2:supporto:decisa:P-62:da_decidere' || /2:supporto:decisa:P-62/.test(diffDb("tipo = 'supporto'")), 'supporto deciso dall\'ingegnere ⇒ ' + diffDb("tipo = 'supporto'"));
    OK(avvisoDb('differenza_supporto', 'ingegnere') === '', 'avviso urgente all\'ingegnere chiuso');
    const tam = await g.page.evaluate(async () => { const f = FONTI_TOCCA_A_ME.find(x => x.id === 'differenze_cantiere'); return f ? JSON.stringify(await f.conta()) : 'manca'; });
    OK(/"n":0/.test(tam), 'ingegnere: Cosa tocca a me a zero ⇒ ' + tam.slice(0, 80));
    if (g.stato.erroriJs.length) KO('ingegnere: errori JavaScript: ' + g.stato.erroriJs.join(' | '));
    await chiudi(g);

    // ── Ruoli non ammessi da console: rifiutati dal database ──
    for (const u of [rap, seg]) {
      const r = await sessioneCome(browser, url, u, 1280); sessioni.push(r);
      await attendiQuiete(r.stato, 2000, 30000);
      const rif = await r.page.evaluate(async (c, p, d) => {
        const x = await db.rpc('segnala_differenza_cantiere', { p_commessa_id: c, p_posizione_id: p, p_tipo: 'misura', p_causale: 'misura_cliente', p_motivo: 'Prova da console', p_storage_path: c + '/cantiere/differenza_x.jpg', p_nome_file: null, p_dati: { larghezza: '80' } });
        const y = await db.rpc('decidi_differenza_cantiere', { p_differenza_id: d, p_decisione: 'si_procede', p_nota: 'Prova da console' });
        const z = await db.rpc('manda_differenza_in_variante', { p_differenza_id: d });
        return [x.error ? x.error.code : 'passato', y.error ? y.error.code : 'passato', z.error ? z.error.code : 'passato'].join('|');
      }, comm, p62, dExtra);
      OK(rif === '42501|42501|42501', u.ruolo + ' da console: segnala, decide e manda in variante rifiutati (42501) ⇒ ' + rif);
      await chiudi(r);
    }

    // ── Senza sql/176: il sito come prima ──
    const s = await apriSito(browser, url); sessioni.push(s);
    s.stato.senza176 = true;
    await s.page.setViewport({ width: 390, height: 900 });
    await login(s, tec);
    await attendiQuiete(s.stato, 2500, 30000);
    await toastSpia(s);
    await s.page.evaluate(async g => { await apriPosizioniGiornoCantiere(g); }, giorno);
    await attendiQuiete(s.stato, 1500);
    const senza = await s.page.evaluate(() => ({ pos: document.querySelectorAll('#mpc-corpo [data-posizione-cantiere]').length, diff: document.querySelectorAll('#mpc-corpo [data-diff-testa], #mpc-corpo [data-diff-posizione]').length, attiva: DIFF.attiva }));
    OK(senza.pos >= 2 && senza.diff === 0 && senza.attiva === false, 'senza sql/176: posizioni come prima, nessuna differenza ⇒ ' + JSON.stringify(senza));
    const errS = (await messaggi(s)).filter(m => /^err/.test(m));
    OK(!errS.length && !s.stato.erroriJs.length && !s.stato.console.filter(m => !/PGRST202|404/.test(m)).length, 'senza sql/176: nessun errore ⇒ ' + errS.concat(s.stato.erroriJs, s.stato.console).join(' / '));
    await chiudi(s);
    const s2 = await apriSito(browser, url); sessioni.push(s2);
    s2.stato.senza176 = true;
    await login(s2, ct);
    await attendiQuiete(s2.stato, 2500, 30000);
    await toastSpia(s2);
    await s2.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(s2.stato, 4000);
    const senzaC = await s2.page.evaluate(() => ({ pos: document.querySelectorAll('#cmd-posizioni-cantiere [data-posizione-cantiere]').length, diff: (ge('cmd-differenze-cantiere') || {}).innerHTML || '',
      extra: ((ge('cmd-lavori-extra') || {}).innerText || '') }));
    OK(senzaC.pos >= 2 && senzaC.diff === '' && /Lavori extra/.test(senzaC.extra) && !/📐 Segnalato dal cantiere/.test(senzaC.extra), 'senza sql/176, capo tecnico: posizioni e lavori extra come prima, nessun riquadro ⇒ ' + JSON.stringify({ pos: senzaC.pos, diff: senzaC.diff.slice(0, 80), extra: senzaC.extra.slice(0, 120) }));
    const errS2 = (await messaggi(s2)).filter(m => /^err/.test(m));
    OK(!errS2.length && !s2.stato.erroriJs.length, 'senza sql/176, capo tecnico: nessun errore ⇒ ' + errS2.concat(s2.stato.erroriJs).join(' / '));
    await chiudi(s2);
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    // Pulizia (con replica i cascade non partono: prima le righe che puntano)
    const progExtra = "(select le.progetto_tecnico_id from public.commesse_lavori_extra le where le.commessa_id = " + q(comm) + " and le.richiesto_il >= " + q(avvio) + ")";
    const pulizia = [
      "delete from public.differenze_cantiere where commessa_id = " + q(comm) + " and segnalata_il >= " + q(avvio),
      "delete from public.posizioni_posa where commessa_id = " + q(comm) + " and posizione_id in (select id from public.progetti_tecnici_posizioni where scheda_id = " + q(sch || VUOTO) + ")",
      "delete from public.commesse_documenti where commessa_id = " + q(comm) + " and storage_path like '%/cantiere/differenza\\_%' and caricato_il >= " + q(avvio),
      "delete from public.avvisi_invii where avviso_id in (select id from public.avvisi where (tipo like 'differenza\\_%' or tipo = 'posa_incompleta') and creato_il >= " + q(avvio) + ")",
      "delete from public.avvisi where (tipo like 'differenza\\_%' or tipo = 'posa_incompleta') and creato_il >= " + q(avvio),
      "delete from public.avvisi where rif_tabella = 'progetti_tecnici' and rif_id in (select x::text from " + progExtra + " t(x))",
      "do $$ declare r record; begin for r in select cl.relname, a.attname from pg_constraint k join pg_class cl on cl.oid = k.conrelid join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1] " +
        "where k.contype = 'f' and k.confrelid = 'public.progetti_tecnici'::regclass and cl.relname <> 'commesse_lavori_extra' loop " +
        "execute format('delete from public.%I where %I in " + progExtra.replace(/'/g, "''") + "', r.relname, r.attname); end loop; end $$",
      "create temp table x_prog as " + progExtra.slice(1, -1).replace('select le.progetto_tecnico_id', 'select le.progetto_tecnico_id as id') + "; delete from public.commesse_lavori_extra where commessa_id = " + q(comm) + " and richiesto_il >= " + q(avvio) + "; delete from public.progetti_tecnici where id in (select id from x_prog)",
      "delete from public.progetti_tecnici_posizioni where scheda_id = " + q(sch || VUOTO),
      "delete from public.progetti_tecnici_schede where id = " + q(sch || VUOTO),
      "delete from public.commesse_squadra_persone where giorno_id = " + q(giorno || VUOTO),
      "delete from public.commesse_squadra_giorni where id = " + q(giorno || VUOTO),
      // Invii (richiesta urgente «saltato») degli avvisi tolti qui sopra (es. del progetto del lavoro extra): con replica la FK non li ferma
      "delete from public.avvisi_invii i where i.creato_il >= " + q(avvio) + " and i.avviso_id is not null and not exists (select 1 from public.avvisi a where a.id = i.avviso_id)",
      "update public.commesse set stato = " + q(statoPrima) + " where id = " + q(comm)
    ];
    for (const x of pulizia) { try { psql("set session_replication_role = replica; " + x, 'supabase_admin'); } catch (e) { console.error('pulizia: ' + e.message); } }
    try { psql(storageFinto ? "drop table storage.objects" : "delete from storage.objects where name like '%/cantiere/differenza\\_%'", 'supabase_admin'); } catch (e) { console.error('pulizia: ' + e.message); }
    // Nessuna riga orfana: ogni tabella con le righe di prima
    try {
      const dopo = psql(CONTA_TUTTE, 'supabase_admin');
      const mp = Object.fromEntries(prima.split(',').map(x => x.split('='))), md = Object.fromEntries(dopo.split(',').map(x => x.split('=')));
      const diverse = Object.keys(Object.assign({}, mp, md)).filter(k => mp[k] !== md[k]).map(k => k + ' ' + (mp[k] || '-') + '→' + (md[k] || '-'));
      if (diverse.length) KO('righe rimaste dopo la prova: ' + diverse.join(', ')); else righe.push('ok: nessuna riga rimasta (tutte le tabelle come prima)');
    } catch (e) { KO('conteggio finale: ' + e.message); }
  }
  righe.forEach(x => console.log(x));
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
