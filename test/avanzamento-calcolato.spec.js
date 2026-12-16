#!/usr/bin/env node
// F20.12 avanzamento calcolato e SAL proposto (sql/180 + js/130), SOLO DATABASE LOCALE. Commessa in corso con 6 porte
// REI (checklist di posa) e un estintore (senza checklist), due fasi a mano.
// Capo tecnico a 390 px: il sito propone la lavorazione ma non collega da solo; collega la fase, 3 posate su 6 = 50%
// (scheda, pagina Commesse e ore del cantiere), % non scrivibile né da finestra né da console, niente SAL; posizioni
// non posate: «Segna Fine lavori» resta premibile con il motivo; scollega e torna la % a mano. Titolare: SAL proposto =
// metà del totale (ore previste uguali). Segreteria, rappresentante e tecnico da console: rifiutati dal database.
// Senza sql/180 (PGRST202): tutto come prima. Alla fine il database è come prima (righe di tutte le tabelle).
// Uso: cd test && node avanzamento-calcolato.spec.js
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
const CARTELLA_OUT = CONF.PROM_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-richiesta-cliente');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA AVANZAMENTO';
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
  // «senza sql/180»: le funzioni nuove non ci sono
  if (stato.senza180 && /^\/rest\/v1\/rpc\/(avanzamento_calcolato_attivo|avanzamento_posa_fasi|lavorazioni_posa_commessa|sal_base_commessa|collega_fase_lavorazione)$/.test(p)) {
    return json(404, { code: 'PGRST202', message: 'Could not find the function (prova senza sql/180)' });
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
const CONTA_TUTTE = "select string_agg(t || '=' || n, ',' order by t) from (select c.relname t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', c.relname), false, true, '')))[1]::text n " +
  "from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'registro_azioni') x";

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const OK = (cond, msg) => { if (cond) righe.push('ok: ' + msg); else KO(msg); };
  if (psql("select to_regprocedure('public.avanzamento_calcolato_attivo()') is not null") !== 't') { console.log('TEST NON AVVIATO: manca sql/180 nel database locale'); process.exit(2); }
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const di = r => utenti.find(u => u.ruolo === r);
  const ct = di('capo_tecnico'), tec = di('tecnico'), seg = di('segreteria'), tit = di('titolare'), rap = di('rappresentante');
  const [comm, prog, statoPrima, codice, totale] = psql("select c.id || '|' || c.progetto_tecnico_id || '|' || c.stato || '|' || c.codice || '|' || (public.calcolo_fattura_finale_commessa(c.id) ->> 'totale_preventivo')::numeric + (public.calcolo_fattura_finale_commessa(c.id) ->> 'totale_extra')::numeric from public.commesse c where c.progetto_tecnico_id is not null and c.preventivo_id is not null and c.stato not in ('chiusa','annullata') " +
    "and not exists (select 1 from public.progetti_tecnici_posizioni p where p.progetto_tecnico_id = c.progetto_tecnico_id) and not exists (select 1 from public.commesse_fasi f where f.commessa_id = c.id) order by c.creato_il limit 1", 'supabase_admin').split('|');
  if (!comm) { console.log('TEST NON AVVIATO: manca una commessa di prova senza posizioni e senza fasi'); process.exit(2); }
  const id36 = t => (String(t).match(/[0-9a-f-]{36}/) || [''])[0];
  const euroIt = n => Number(n).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' }).replace(/\s+/g, ' ');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 120000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const VUOTO = '00000000-0000-0000-0000-000000000000';
  let sch = '', sch2 = '', fPosa = '', fMano = '';
  const avvio = psql("select now()::text");
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const prima = psql(CONTA_TUTTE, 'supabase_admin');
  const errori = async s => (await messaggi(s)).filter(m => /^err/.test(m));
  const R = "set session_replication_role = replica; ";
  const FASE = async (s, id) => s.page.evaluate(id => {
    const f = cronoprogrammaAperto.fasi.find(x => x.id === id);
    const i = cronoprogrammaAperto.fasi.indexOf(f);
    const e = document.querySelectorAll('#cmd-cronoprogramma .crono-fase')[i];
    return e ? e.innerText.replace(/\s+/g, ' ').trim() : '';
  }, id);
  const apriCommessa = async s => { await s.page.evaluate(async id => { await openCommessaDetail(id); mostraTabCommessa('cantiere'); }, comm); await attendiQuiete(s.stato, 5000, 30000); };
  const percCommessa = s => s.page.evaluate(() => calcolaAvanzamentoFasi(cronoprogrammaAperto.fasi).percentuale);
  const posa = n => psql(R + "insert into public.posizioni_posa (commessa_id, posizione_id, punto_id, esito, motivo, segnato_il) select " + q(comm) + ", p.id, k.id, case when k.foto_di_posa then 'non_fotografabile' else 'fatto' end, case when k.foto_di_posa then 'divieto del cliente' end, now() " +
    "from public.progetti_tecnici_posizioni p cross join public.lavorazioni_checklist k join public.lavorazioni l on l.id = k.lavorazione_id and l.codice = 'porte_rei' where k.attivo and p.scheda_id = " + q(sch) + " and p.numero = " + (80 + n));
  try {
    psql(R + "update public.commesse set stato = 'in_corso' where id = " + q(comm));
    sch = id36(psql(R + "insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati, stato) values (" + q(prog) + ", 'porte_rei', 94, '{\"nome_scheda\":\"Prova avanzamento\"}', 'completata') returning id"));
    sch2 = id36(psql(R + "insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati, stato) values (" + q(prog) + ", 'estintori', 94, '{\"nome_scheda\":\"Prova avanzamento\"}', 'completata') returning id"));
    psql(R + "insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) select " + q(prog) + ", " + q(sch) + ", 80 + n, 'Piano ' || n, 1, '{}' from generate_series(1, 6) n");
    psql(R + "insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati, tolta) values (" + q(prog) + ", " + q(sch) + ", 87, 'Tolta', 1, '{}', true)");
    psql(R + "insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values (" + q(prog) + ", " + q(sch2) + ", 88, 'Ingresso', 1, '{}')");
    fPosa = id36(psql(R + "insert into public.commesse_fasi (commessa_id, ordine, nome, percentuale, inizio_effettivo, ore_previste) values (" + q(comm) + ", 1, 'Posa porte REI piano terra', 10, (now() at time zone 'Europe/Rome')::date, 8) returning id"));
    [1, 2, 3].forEach(posa);

    // ── Capo tecnico, telefono: proposta e collegamento ──
    const c = await sessioneCome(browser, url, ct, 390); sessioni.push(c);
    await attendiQuiete(c.stato, 2500, 30000);
    await toastSpia(c);
    await apriCommessa(c);
    OK(await percCommessa(c) === 10 && !/posizioni/.test(await FASE(c, fPosa)), 'fase già scritta: resta a mano (10%), nessun collegamento automatico');
    await c.page.evaluate(id => { apriFaseCronoprogramma(id); }, fPosa); await attendiQuiete(c.stato, 1200);
    const prop = await testo(c, '#crf-collegamento');
    OK(await c.page.evaluate(() => v('crf-lavorazione') === '' && !ge('crf-perc').disabled) && /💡 Collega a «Porte e portoni REI» \(posate 3 su 6\)/.test(prop), 'finestra: proposta la lavorazione più simile, non ancora collegata ⇒ ' + prop);
    OK(/Estintori: senza punti di checklist di posa, la % resta a mano/.test(prop) && await c.page.evaluate(() => Array.from(ge('crf-lavorazione').options).some(o => /Estintori/.test(o.textContent) && o.disabled)), 'lavorazione senza checklist: non si sceglie e lo si dice');
    OK(await premi(c, '#crf-collegamento', '💡 Collega a'), 'premuto «💡 Collega a…»');
    OK(await c.page.evaluate(() => ge('crf-perc').disabled && ge('crf-perc-testo').textContent === '50%') && /posate 3 su 6 = 50%/.test(await testo(c, '#crf-collegamento-testo')), 'finestra: 3 su 6 = 50%, cursore fermo');
    await c.page.evaluate(() => { const e = ge('crf-lavorazione'); e.value = ''; cambiaCollegamentoFase(); });
    OK(await c.page.evaluate(() => !ge('crf-perc').disabled && ge('crf-perc-testo').textContent === '10%'), 'non collegata: il cursore torna a 10%');
    await premi(c, '#crf-collegamento', '💡 Collega a');
    OK(await c.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '390 px: niente scorrimento orizzontale');
    await c.page.click('#crf-salva'); await attendiQuiete(c.stato, 3000);
    const f1 = await FASE(c, fPosa);
    OK(/50%/.test(f1) && /% calcolata dalle posizioni: Porte e portoni REI, posate 3 su 6/.test(f1) && await percCommessa(c) === 50, 'fase e commessa al 50% con «posate 3 su 6» ⇒ ' + f1.slice(0, 160));
    OK(psql("select percentuale || '|' || (lavorazione_id is not null) from public.commesse_fasi where id = " + q(fPosa)) === '10|true', 'database: collegata, la % scritta a mano resta 10');
    OK(!/SAL proposto/.test(await testo(c, '#cmd-cronoprogramma')), 'capo tecnico: nessun SAL proposto');
    OK(await c.page.evaluate(() => avanzamentoPerOre(cronoprogrammaAperto.commessa) === 50) , 'ore del cantiere: stessa % (50)');
    // salvare gli altri campi non tocca la %
    await c.page.evaluate(id => { apriFaseCronoprogramma(id); }, fPosa); await attendiQuiete(c.stato, 1200);
    await compila(c, { 'crf-note': 'nota di prova' });
    await c.page.click('#crf-salva'); await attendiQuiete(c.stato, 3000);
    OK(psql("select percentuale || '|' || note || '|' || (lavorazione_id is not null) from public.commesse_fasi where id = " + q(fPosa)) === '10|nota di prova|true', 'nota salvata, % a mano e collegamento invariati');
    const consC = await c.page.evaluate(async (comm, f) => {
      const a = await db.rpc('salva_fase_commessa_ore', { p_commessa_id: comm, p_fase_id: f, p_nome: 'x', p_ore_previste: 8, p_percentuale: 90 });
      const b = await db.rpc('sal_base_commessa', { p_commessa_id: comm });
      const d = await db.from('commesse_fasi').update({ lavorazione_id: null }).eq('id', f);
      return [a, b, d].map(r => r.error ? r.error.code : 'passato').join('|');
    }, comm, fPosa);
    OK(consC === '23514|42501|42501', 'capo tecnico da console: % a mano, SAL e scrittura diretta rifiutati ⇒ ' + consC);
    // punto della checklist segnato in ufficio: la % si aggiorna
    posa(4);
    await c.page.evaluate(() => ricaricaChecklistPosa()); await attendiQuiete(c.stato, 2500);
    OK(await percCommessa(c) === 67 && /67%/.test(await FASE(c, fPosa)) && /67%/.test(await testo(c, '#cmd-avanzamento-cantiere')), 'quarta posata: 67% senza riaprire la commessa');
    psql(R + "delete from public.posizioni_posa where posizione_id in (select id from public.progetti_tecnici_posizioni where scheda_id = " + q(sch) + " and numero = 84)");
    // pagina Commesse
    await c.page.evaluate(async () => { gotoPage('commesse'); }); await attendiQuiete(c.stato, 3500, 30000);
    OK(await c.page.evaluate(id => avanzamentoCommesse && avanzamentoCommesse[id] && avanzamentoCommesse[id].percentuale === 50, comm), 'pagina Commesse: 50%');
    // una fase a mano al 100% e una collegata al 50%: Fine lavori premibile
    fMano = id36(psql(R + "insert into public.commesse_fasi (commessa_id, ordine, nome, percentuale, inizio_effettivo, fine_effettiva, ore_previste) values (" + q(comm) + ", 2, 'Allestimento', 100, (now() at time zone 'Europe/Rome')::date, (now() at time zone 'Europe/Rome')::date, 24) returning id"));
    await apriCommessa(c);
    OK(await percCommessa(c) === 88, 'pesata sulle ore previste: (8 x 50 + 24 x 100) / 32 = 88 ⇒ ' + await percCommessa(c));
    const fl = await testo(c, '[data-avc-fine]');
    OK(/Restano 3 posizioni da posare.*scrivendo il motivo.*Segna Fine lavori/.test(fl), 'posizioni non posate: «Segna Fine lavori» resta premibile ⇒ ' + fl);
    await premi(c, '[data-avc-fine]', 'Segna Fine lavori'); await attendiQuiete(c.stato, 2500);
    OK(await c.page.evaluate(() => !!ge('msc-fl-motivo')), 'si apre «Stato e storico» con il motivo delle non posate (F20.9)');
    await c.page.evaluate(() => { const m = document.querySelector('.mbg.on, .mo.on'); if (m) closeM(m.id); });
    // nuova fase collegata dalla finestra, poi scollegata
    await c.page.evaluate(() => { apriFaseCronoprogramma(null); }); await attendiQuiete(c.stato, 1200);
    await compila(c, { 'crf-nome': 'PROVA portoni' });
    OK(/💡 Collega a «Porte e portoni REI»/.test(await testo(c, '#crf-collegamento')), 'nome scritto: proposta aggiornata');
    await premi(c, '#crf-collegamento', '💡 Collega a');
    OK(/Anche la fase «Posa porte REI piano terra» è collegata/.test(await testo(c, '#crf-collegamento')), 'stessa lavorazione in due fasi: lo dice');
    await c.page.click('#crf-salva'); await attendiQuiete(c.stato, 3000);
    const fNuova = psql("select id from public.commesse_fasi where commessa_id = " + q(comm) + " and nome = 'PROVA portoni'");
    OK(fNuova && psql("select percentuale || '|' || (lavorazione_id is not null) from public.commesse_fasi where id = " + q(fNuova)) === '0|true' && /50%/.test(await FASE(c, fNuova)), 'fase nuova collegata al salvataggio');
    OK(/Restano 3 posizioni/.test(await testo(c, '[data-avc-fine]')), 'due fasi sulla stessa lavorazione: posizioni contate una volta');
    await c.page.evaluate(id => { apriFaseCronoprogramma(id); }, fPosa); await attendiQuiete(c.stato, 1200);
    OK(await c.page.evaluate(() => ge('crf-perc').disabled && v('crf-lavorazione') !== ''), 'fase collegata: cursore fermo, lavorazione scelta');
    await c.page.evaluate(() => { ge('crf-lavorazione').value = ''; cambiaCollegamentoFase(); });
    await c.page.click('#crf-salva'); await attendiQuiete(c.stato, 3000);
    OK(psql("select percentuale || '|' || (lavorazione_id is null) from public.commesse_fasi where id = " + q(fPosa)) === '10|true' && !/posizioni/.test(await FASE(c, fPosa)) && /10%/.test(await FASE(c, fPosa)), 'scollegata: torna la % a mano (10)');
    await c.page.evaluate(id => { apriFaseCronoprogramma(id); impostaPercentualeFase(25); }, fPosa); await attendiQuiete(c.stato, 1200);
    await c.page.click('#crf-salva'); await attendiQuiete(c.stato, 3000);
    OK(psql("select percentuale from public.commesse_fasi where id = " + q(fPosa)) === '25', 'fase a mano: si scrive come prima (25)');
    const errC = await errori(c);
    OK(!errC.length && !c.stato.erroriJs.length, 'capo tecnico: nessun errore ⇒ ' + errC.concat(c.stato.erroriJs).join(' / '));
    await chiudi(c);

    // ── Titolare: SAL proposto metà del totale ──
    psql(R + "delete from public.commesse_fasi where commessa_id = " + q(comm) + " and id <> " + q(fPosa));
    psql(R + "update public.commesse_fasi set lavorazione_id = (select id from public.lavorazioni where codice = 'porte_rei') where id = " + q(fPosa));
    const t = await sessioneCome(browser, url, tit, 1280); sessioni.push(t);
    await attendiQuiete(t.stato, 2500, 30000);
    await toastSpia(t);
    await apriCommessa(t);
    const sal = (await testo(t, '[data-avc-sal]')).replace(/ /g, ' ');
    OK(await percCommessa(t) === 50 && sal.includes('SAL proposto ' + euroIt(Math.round(Number(totale) * 50) / 100)) && sal.includes('50% di ' + euroIt(totale)), 'titolare: 3 su 6 = 50%, SAL proposto metà del totale ⇒ ' + sal);
    OK(psql("select count(*) from public.fatture where creato_il >= " + q(avvio)) === '0', 'nessuna fattura creata');
    OK(!(await errori(t)).length && !t.stato.erroriJs.length, 'titolare: nessun errore ⇒ ' + (await errori(t)).concat(t.stato.erroriJs).join(' / '));
    await chiudi(t);

    // ── Ruoli non ammessi ──
    for (const u of [seg, rap, tec]) {
      const r = await sessioneCome(browser, url, u, 1280); sessioni.push(r);
      await attendiQuiete(r.stato, 2500, 30000);
      if (u === seg) {
        await apriCommessa(r);
        OK(await percCommessa(r) === 50 && !/SAL proposto/.test(await testo(r, '#cmd-cronoprogramma')), 'segreteria: vede il 50%, niente SAL proposto');
      }
      const rif = await r.page.evaluate(async (comm, f) => {
        const a = await db.rpc('sal_base_commessa', { p_commessa_id: comm });
        const b = await db.rpc('collega_fase_lavorazione', { p_fase_id: f, p_lavorazione_id: null });
        const d = await db.rpc('lavorazioni_posa_commessa', { p_commessa_id: comm });
        return [a, b, d].map(x => x.error ? x.error.code : 'passato').join('|');
      }, comm, fPosa);
      OK(rif === '42501|42501|42501', u.ruolo + ' da console: SAL, collegamento ed elenco rifiutati dal database ⇒ ' + rif);
      OK(!r.stato.erroriJs.length, u.ruolo + ': nessun errore JavaScript ⇒ ' + r.stato.erroriJs.join(' / '));
      await chiudi(r);
    }

    // ── Senza sql/180 ──
    for (const u of [ct, tit]) {
      const s = await apriSito(browser, url); sessioni.push(s);
      s.stato.senza180 = true;
      await login(s, u);
      await attendiQuiete(s.stato, 2500, 30000);
      await toastSpia(s);
      await apriCommessa(s);
      await s.page.evaluate(id => { apriFaseCronoprogramma(id); }, fPosa); await attendiQuiete(s.stato, 1200);
      const senza = await s.page.evaluate(() => [AVC.attivo, !ge('crf-collegamento'), !ge('crf-perc').disabled, calcolaAvanzamentoFasi(cronoprogrammaAperto.fasi).percentuale, /SAL proposto|posizioni non|non si è potuta/.test(ge('cmd-cronoprogramma').innerText)].join('|'));
      OK(senza === 'false|true|true|25|false', 'senza sql/180, ' + u.ruolo + ': % a mano come prima, niente di nuovo ⇒ ' + senza);
      const errS = await errori(s);
      OK(!errS.length && !s.stato.erroriJs.length, 'senza sql/180, ' + u.ruolo + ': nessun errore ⇒ ' + errS.concat(s.stato.erroriJs).join(' / '));
      await chiudi(s);
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    const pulizia = [
      "delete from public.commesse_fasi where commessa_id = " + q(comm),
      "delete from public.posizioni_posa where commessa_id = " + q(comm) + " and posizione_id in (select id from public.progetti_tecnici_posizioni where scheda_id in (" + q(sch || VUOTO) + ", " + q(sch2 || VUOTO) + "))",
      "delete from public.avvisi_invii where avviso_id in (select id from public.avvisi where creato_il >= " + q(avvio) + " and (tipo like 'posa\\_%' or tipo like 'differenza\\_%'))",
      "delete from public.avvisi where creato_il >= " + q(avvio) + " and (tipo like 'posa\\_%' or tipo like 'differenza\\_%')",
      "delete from public.progetti_tecnici_posizioni where scheda_id in (" + q(sch || VUOTO) + ", " + q(sch2 || VUOTO) + ")",
      "delete from public.progetti_tecnici_schede where id in (" + q(sch || VUOTO) + ", " + q(sch2 || VUOTO) + ")",
      "update public.commesse set stato = " + q(statoPrima) + " where id = " + q(comm)
    ];
    for (const x of pulizia) { try { psql("set session_replication_role = replica; " + x, 'supabase_admin'); } catch (e) { console.error('pulizia: ' + e.message); } }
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
