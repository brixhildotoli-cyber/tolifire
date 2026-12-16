#!/usr/bin/env node
// F20.11 subappaltatori in cantiere (sql/179 + js/129), SOLO DATABASE LOCALE. Commessa in corso con P-98, un ordine
// di subappalto a Rossi (un SAL già registrato) e Rossi e Verdi nella squadra di OGGI.
// Capo tecnico: «🚫 Segna assente» Rossi con «🛑 Registra e apri il Fermo» (causa «Subappaltatore assente»), Verdi solo
// assenza (nessun fermo); «🤝 Contesta al subappaltatore» su P-98 con foto obbligatoria; nessun importo a schermo né da
// console. Titolare: avvisi in Decisioni, penale 200 € e trattenuta 100 €, nessuna penale a Verdi. Acquisti: «da
// scalare», SAL nuovo con l'anteprima, SAL vecchio invariato. Segreteria: DDT di consegna e rientro, riquadro della
// commessa. Ruoli non ammessi da console: rifiutati dal database. Senza sql/179 (PGRST202): tutto come prima.
// Alla fine il database è come prima (conteggio delle righe di tutte le tabelle).
// Uso: cd test && node subappaltatori-cantiere.spec.js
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
const ETICHETTA = 'PROVA SUBAPPALTO';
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
  // «senza sql/179»: le funzioni nuove non ci sono
  if (stato.senza179 && /^\/rest\/v1\/rpc\/(subappalto_cantiere_attivo|subappalto_cantiere_commessa|decisioni_subappalto|segna_subappaltatore_assente|contesta_lavoro_subappaltatore|decidi_trattenuta_subappalto)$/.test(p)) {
    return json(404, { code: 'PGRST202', message: 'Could not find the function (prova senza sql/179)' });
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
const FOTO = path.join(CARTELLA_OUT, 'lavoro-contestato-prova.png');
const CONTA_TUTTE = "select string_agg(t || '=' || n, ',' order by t) from (select c.relname t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', c.relname), false, true, '')))[1]::text n " +
  "from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'registro_azioni') x";

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const OK = (cond, msg) => { if (cond) righe.push('ok: ' + msg); else KO(msg); };
  if (psql("select to_regprocedure('public.subappalto_cantiere_attivo()') is not null") !== 't') { console.log('TEST NON AVVIATO: manca sql/179 nel database locale'); process.exit(2); }
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const di = r => utenti.find(u => u.ruolo === r);
  const ct = di('capo_tecnico'), tec = di('tecnico'), com = di('commerciale'), seg = di('segreteria'), tit = di('titolare'), rap = di('rappresentante');
  const [comm, prog, statoPrima, codice] = psql("select c.id || '|' || c.progetto_tecnico_id || '|' || c.stato || '|' || c.codice from public.commesse c where c.progetto_tecnico_id is not null and c.stato not in ('chiusa','annullata') order by c.creato_il limit 1").split('|');
  const id36 = t => (String(t).match(/[0-9a-f-]{36}/) || [''])[0];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 120000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const VUOTO = '00000000-0000-0000-0000-000000000000';
  let sch = '', giorno = '', rossi = '', verdi = '', ordine = '', storageFinto = false;
  const avvio = psql("select now()::text");
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  fs.writeFileSync(FOTO, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const prima = psql(CONTA_TUTTE, 'supabase_admin');
  const numeroDdtPrima = psql("select last_value || '|' || is_called from public.ddt_numero_seq", 'supabase_admin');
  const avviso = tipo => psql("select coalesce(string_agg(testo, ' || '), '') from public.avvisi where tipo = " + q(tipo) + " and destinatario_ruolo = 'titolare' and rif_id = " + q(comm) + " and stato = 'aperto'");
  const errori = async s => (await messaggi(s)).filter(m => /^err/.test(m));
  try {
    if (psql("select to_regclass('storage.objects') is null", 'supabase_admin') === 't') {
      psql("create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now())", 'supabase_admin');
      storageFinto = true;
    }
    const R = "set session_replication_role = replica; ";
    psql(R + "update public.commesse set stato = 'in_corso' where id = " + q(comm));
    rossi = id36(psql(R + "insert into public.subappaltatori (ragione_sociale, partita_iva, indirizzo) values ('PROVA Rossi Srl', 'PROVA1790011', 'Via Prova 1, Pisa') returning id"));
    verdi = id36(psql(R + "insert into public.subappaltatori (ragione_sociale, partita_iva) values ('PROVA Verdi Srl', 'PROVA1790012') returning id"));
    sch = id36(psql(R + "insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati, stato) values (" + q(prog) + ", 'porte_rei', 96, '{\"nome_scheda\":\"Prova subappalto\"}', 'completata') returning id"));
    const p98 = id36(psql(R + "insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values (" + q(prog) + ", " + q(sch) + ", 98, 'Magazzino', 1, '{}') returning id"));
    giorno = id36(psql(R + "insert into public.commesse_squadra_giorni (commessa_id, data) values (" + q(comm) + ", (now() at time zone 'Europe/Rome')::date) returning id"));
    psql(R + "insert into public.commesse_squadra_persone (giorno_id, utente_id) values (" + q(giorno) + ", " + q(tec.id) + ")");
    psql(R + "insert into public.commesse_squadra_persone (giorno_id, subappaltatore_id) values (" + q(giorno) + ", " + q(rossi) + "), (" + q(giorno) + ", " + q(verdi) + ")");
    ordine = id36(psql(R + "insert into public.ordini_subappalto (commessa_id, numero, codice, subappaltatore_id, subappaltatore_ragione_sociale, righe, importo_totale, ritenuta_perc) values (" +
      q(comm) + ", 98, " + q(codice + '/S98') + ", " + q(rossi) + ", 'PROVA Rossi Srl', '[{\"descrizione\":\"Posa porte\",\"importo\":2000}]', 2000, 5) returning id"));
    psql(R + "insert into public.ordini_subappalto_sal (ordine_id, numero, percentuale, importo_lordo, ritenuta, netto) values (" + q(ordine) + ", 1, 10, 200, 10, 190)");

    // ── Capo tecnico, telefono: assenze e contestazione ──
    const c = await sessioneCome(browser, url, ct, 390); sessioni.push(c);
    await attendiQuiete(c.stato, 2500, 30000);
    await toastSpia(c);
    await c.page.evaluate(async id => { await openCommessaDetail(id); mostraTabCommessa('cantiere'); }, comm);
    await attendiQuiete(c.stato, 5000, 30000);
    const G = '[data-subc-giorno="' + giorno + '"]';
    OK(await premi(c, G, '🚫 Segna assente PROVA Rossi'), 'capo tecnico: «🚫 Segna assente PROVA Rossi Srl» nella squadra di oggi ⇒ ' + (await testo(c, G)).slice(0, 120));
    await compila(c, { 'msa-nota': 'Non risponde al telefono' });
    OK(await c.page.evaluate(() => !!ge('msa-fermo') && !!ge('msa-salva')), 'finestra: «Registra l\'assenza» e «Registra e apri il Fermo» (facoltativo)');
    await c.page.click('#msa-fermo'); await attendiQuiete(c.stato, 3000);
    OK(await c.page.evaluate(() => ge('m-fermo-cantiere').classList.contains('on') && ge('frm-causa').value === 'subappaltatore'), 'si apre il Fermo con la causa «Subappaltatore assente»');
    OK(psql("select count(*) from public.fermi_cantiere where commessa_id = " + q(comm) + " and registrato_il >= " + q(avvio)) === '0', 'nessun fermo automatico prima di «Registra il fermo»');
    await compila(c, { 'frm-nota': 'Rossi non si è presentato' });
    await c.page.click('#frm-salva'); await attendiQuiete(c.stato, 3500);
    OK(psql("select causa || '|' || coalesce(addebito, '-') from public.fermi_cantiere where commessa_id = " + q(comm) + " and registrato_il >= " + q(avvio)) === 'subappaltatore|-', 'fermo nel database con causa subappaltatore, senza addebito al cliente');
    OK(/PROVA Rossi Srl assente.*Penale: la decide il titolare.*fermo del giorno registrato/.test(await testo(c, G)), 'giorno: «PROVA Rossi Srl assente», penale del titolare, fermo registrato ⇒ ' + (await testo(c, G)).slice(0, 200));
    OK(/🤝 Subappaltatore assente/.test(await testo(c, '#cmd-fermi')) || await c.page.evaluate(() => /Subappaltatore assente/.test(ge('cmd-fermi').innerHTML)), 'riquadro Fermi con la causa');
    OK(await premi(c, G, '🚫 Segna assente PROVA Verdi'), 'capo tecnico: «🚫 Segna assente PROVA Verdi Srl»');
    await c.page.click('#msa-salva'); await attendiQuiete(c.stato, 3000);
    OK(psql("select count(*) from public.subappalto_assenze where commessa_id = " + q(comm)) === '2' && psql("select count(*) from public.fermi_cantiere where commessa_id = " + q(comm) + " and registrato_il >= " + q(avvio)) === '1', 'solo assenza: nessun altro fermo');
    OK(/PROVA Rossi Srl il /.test(avviso('penale_subappalto')) && /PROVA Verdi Srl il /.test(avviso('penale_subappalto')), 'proposta al titolare ⇒ ' + avviso('penale_subappalto').slice(0, 160));
    // contestazione
    OK(await premi(c, '#cmd-differenze-cantiere', '🤝 Contesta al subappaltatore'), 'capo tecnico: «🤝 Contesta al subappaltatore»');
    await compila(c, { 'mcs-sub': rossi, 'mcs-posizione': p98, 'mcs-motivo': 'Sigillatura del telaio non eseguita' });
    await c.page.click('#mcs-salva'); await attendiQuiete(c.stato, 800);
    OK((await messaggi(c)).some(m => /La foto è obbligatoria/.test(m)), 'senza foto: «La foto è obbligatoria»');
    const f = await c.page.$('#mcs-foto'); await f.uploadFile(FOTO);
    await c.page.click('#mcs-salva'); await attendiQuiete(c.stato, 4000);
    OK(psql("select tipo || '|' || stato || '|' || chi_paga || '|' || posizione_codice || '|' || subappaltatore_nome from public.differenze_cantiere where commessa_id = " + q(comm) + " and segnalata_il >= " + q(avvio)) === 'contestazione|decisa|subappaltatore|P-98|PROVA Rossi Srl', 'contestazione tra le differenze di cantiere');
    const rd = await testo(c, '#cmd-differenze-cantiere');
    OK(/Lavoro contestato al subappaltatore · P-98/.test(rd) && /Da rifare/.test(rd) && /✔️ Rifatto/.test(rd), 'riquadro differenze: contestazione «Da rifare» con «✔️ Rifatto» ⇒ ' + rd.slice(0, 200));
    OK(await c.page.evaluate(() => { apriSegnalaDifferenza(null); const o = Array.from(ge('dif-tipo').options).map(x => x.value); closeM('m-differenza-cantiere'); return o.length === 8 && !o.includes('contestazione'); }), '«📐 Segnala una differenza»: le scelte di prima');
    OK(await c.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '390 px: niente scorrimento orizzontale');
    const errC = (await errori(c)).filter(m => !/La foto è obbligatoria/.test(m));
    OK(!errC.length && !c.stato.erroriJs.length, 'capo tecnico: nessun errore ⇒ ' + errC.concat(c.stato.erroriJs).join(' / '));
    await chiudi(c);

    // ── Titolare: decisioni ──
    const t = await sessioneCome(browser, url, tit, 1280); sessioni.push(t);
    await attendiQuiete(t.stato, 2500, 30000);
    await toastSpia(t);
    await t.page.evaluate(async () => { gotoPage('decisioni'); });
    await attendiQuiete(t.stato, 5000, 30000);
    const dec = await testo(t, '#dec-elenco');
    OK(/Penale al subappaltatore/.test(dec) && /Trattenuta al subappaltatore/.test(dec), 'titolare: le due proposte nella pagina Decisioni');
    const idAvv = psql("select id from public.avvisi where tipo = 'penale_subappalto' and rif_id = " + q(comm) + " and stato = 'aperto'");
    OK(await premi(t, '#dec-' + idAvv, '✅ Approva'), 'titolare: «✅ Approva» apre penali e trattenute della commessa');
    const decidi = async (chi, valori, tipo) => {
      const ok = await t.page.evaluate((chi, tipo) => { const i = SUBC.decisioni.findIndex(d => d.subappaltatore === chi && d.tipo === tipo); if (i < 0) return false; apriFormTrattenuta(SUBC.decisioni[i]); return true; }, chi, tipo);
      if (!ok) return false;
      await compila(t, valori);
      await t.page.click('#mts-salva'); await attendiQuiete(t.stato, 3000);
      return true;
    };
    OK(await t.page.evaluate(() => SUBC.decisioni.length) === 3, 'elenco: 3 da decidere');
    OK(await decidi('PROVA Rossi Srl', { 'mts-applica': 'si', 'mts-importo': '', 'mts-motivo': 'Penale da contratto' }, 'penale') && (await messaggi(t)).some(m => /Scrivi l'importo/.test(m)), 'nessun importo automatico: senza importo non si salva');
    await compila(t, { 'mts-importo': '200,00' }); await t.page.click('#mts-salva'); await attendiQuiete(t.stato, 3000);
    await t.page.evaluate(async id => { await apriDecisioniSubappalto(id); }, comm);
    OK(await decidi('PROVA Verdi Srl', { 'mts-applica': 'no', 'mts-motivo': 'Aveva avvisato in tempo' }, 'penale'), 'titolare: nessuna penale a Verdi');
    await t.page.evaluate(async id => { await apriDecisioniSubappalto(id); }, comm);
    OK(await decidi('PROVA Rossi Srl', { 'mts-applica': 'si', 'mts-importo': '100', 'mts-motivo': 'Rifacimento della sigillatura' }, 'lavoro'), 'titolare: trattenuta sulla contestazione');
    OK(psql("select string_agg(tipo || ':' || esito || ':' || coalesce(importo::text, '-'), ',' order by tipo, esito) from public.subappalto_trattenute where commessa_id = " + q(comm)) === 'lavoro:applicata:100.00,penale:applicata:200.00,penale:non_applicata:-', 'decisioni nel database');
    OK(avviso('penale_subappalto') === '' && avviso('trattenuta_subappalto') === '', 'avvisi chiusi da soli');
    const errT = (await errori(t)).filter(m => !/Scrivi l'importo/.test(m));
    OK(!errT.length && !t.stato.erroriJs.length, 'titolare: nessun errore ⇒ ' + errT.concat(t.stato.erroriJs).join(' / '));
    await chiudi(t);

    // ── Capo tecnico: nessun importo, nemmeno da console ──
    const c2 = await sessioneCome(browser, url, ct, 1280); sessioni.push(c2);
    await attendiQuiete(c2.stato, 2500, 30000);
    await c2.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(c2.stato, 5000, 30000);
    const rs = await testo(c2, '#cmd-subappalto-cantiere');
    OK(/PROVA Rossi Srl assente/.test(rs) && /Penale: applicata/.test(rs) && !/€|200|Penale da contratto|Rifacimento/.test(rs) && !/⚖️/.test(rs), 'capo tecnico: vede che è decisa, niente importi né motivi ⇒ ' + rs.slice(0, 220));
    OK(!/Da scalare|€/.test(await testo(c2, '#cmd-subappalti')), 'capo tecnico: ordini al subappaltatore senza importi');
    const consC = await c2.page.evaluate(async (comm, diffSub) => {
      const a = await db.from('subappalto_trattenute').select('*');
      const b = await db.from('subappalto_trattenute_sal').select('*');
      const d = await db.rpc('subappalto_cantiere_commessa', { p_commessa_id: comm });
      const e = await db.rpc('decidi_trattenuta_subappalto', { p_assenza_id: d.data.assenze[0].id, p_differenza_id: null, p_applica: true, p_importo: 1, p_motivo: 'Prova da console' });
      const f = await db.rpc('decisioni_subappalto', { p_commessa_id: comm });
      return [(a.data || []).length, (b.data || []).length, d.data.trattenute === null, /importo/.test(JSON.stringify(d.data)), e.error && e.error.code, f.error && f.error.code].join('|');
    }, comm);
    OK(consC === '0|0|true|false|42501|42501', 'capo tecnico da console: niente importi, non decide ⇒ ' + consC);
    await chiudi(c2);

    // ── Acquisti: da scalare e SAL ──
    const a = await sessioneCome(browser, url, com, 1280); sessioni.push(a);
    await attendiQuiete(a.stato, 2500, 30000);
    await toastSpia(a);
    await a.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(a.stato, 5000, 30000);
    OK(/Da scalare nel prossimo SAL: 300,00 €/.test(await testo(a, '[data-subc-trattenute="' + ordine + '"]')), 'Acquisti: «Da scalare nel prossimo SAL: 300,00 €» ⇒ ' + (await testo(a, '[data-subc-trattenute="' + ordine + '"]')));
    await a.page.evaluate(id => { apriSalSubappalto(id); }, ordine);
    await compila(a, { 'msal-perc': '60' });
    OK(/Trattenute − 300,00 € → da pagare 650,00 €/.test(await testo(a, '#msal-anteprima')), 'anteprima del SAL: 950 − 300 = 650 ⇒ ' + await testo(a, '#msal-anteprima'));
    await a.page.click('#msal-salva'); await attendiQuiete(a.stato, 3000);
    OK(psql("select string_agg(numero || ':' || netto, ',' order by numero) from public.ordini_subappalto_sal where ordine_id = " + q(ordine)) === '1:190.00,2:950.00', 'SAL 1 invariato, SAL 2 con il netto di sempre (950)');
    OK(psql("select sum(x.importo) from public.subappalto_trattenute_sal x join public.ordini_subappalto_sal s on s.id = x.sal_id where s.ordine_id = " + q(ordine) + " and s.numero = 2") === '300.00', 'trattenute scalate sul SAL 2');
    const ro = await testo(a, '[data-subc-trattenute="' + ordine + '"]');
    OK(/SAL 2: trattenute − 300,00 €.*da pagare 650,00 €/.test(ro) && !/Da scalare/.test(ro), 'sotto l\'ordine: SAL 2 con trattenute e da pagare ⇒ ' + ro);
    const errA = await errori(a);
    OK(!errA.length && !a.stato.erroriJs.length, 'Acquisti: nessun errore ⇒ ' + errA.concat(a.stato.erroriJs).join(' / '));
    await chiudi(a);

    // ── Segreteria: DDT di consegna e di rientro, DDT normale ──
    const g = await sessioneCome(browser, url, seg, 1280); sessioni.push(g);
    await attendiQuiete(g.stato, 2500, 30000);
    await toastSpia(g);
    await g.page.evaluate(() => { gotoPage('documenti'); });
    await attendiQuiete(g.stato, 3000, 30000);
    await g.page.evaluate(() => { window.__pdf = []; const t = stampaDDT; window.stampaDDT = async function(id) { window.__pdf.push(id); return t.apply(this, arguments); }; });
    const ddt = async (tipo, quantita, riga) => {
      await g.page.evaluate(() => { apriNuovoDDT(); });
      await attendiQuiete(g.stato, 2000);
      if (tipo) {
        await compila(g, { 'ddt-conto': tipo }); await attendiQuiete(g.stato, 1500);
        await compila(g, { 'ddt-conto-commessa': comm, 'ddt-conto-sub': rossi }); await attendiQuiete(g.stato, 1000);
      } else {
        await g.page.evaluate(() => { const s = ge('ddt-cli'); s.value = s.options[1].value; });
        await compila(g, { 'ddt-causale': 'PROVA SUBAPPALTO normale' });
      }
      await g.page.evaluate((q, r) => { aggiungiRigaManuale(); const i = _ddtRighe.length - 1; _ddtRighe[i].descrizione = r; _ddtRighe[i].um = 'pz'; _ddtRighe[i].quantita = q; _ddtRighe[i].prezzo_unitario = 350; renderRigheDDT(); }, quantita, riga);
      await g.page.evaluate(async () => { await saveDdt(); });
      await attendiQuiete(g.stato, 3000, 20000);
    };
    await ddt('consegna', 10, 'PROVA Porta REI 120');
    await ddt('rientro', 2, 'PROVA Porta REI 120');
    await ddt('', 1, 'PROVA Estintore');
    OK(psql("select string_agg(d.conto_lavorazione || ':' || r.quantita || ':' || r.prezzo_unitario, ',' order by d.numero) from public.ddt d join public.ddt_righe r on r.ddt_id = d.id where d.commessa_id = " + q(comm)) === 'consegna:10:0,rientro:2:0', 'DDT di consegna e rientro senza prezzi');
    OK(psql("select (conto_lavorazione is null and commessa_id is null and subappaltatore_id is null)::text || '|' || (select prezzo_unitario from public.ddt_righe r where r.ddt_id = d.id) from public.ddt d where causale = 'PROVA SUBAPPALTO normale'") === 'true|350', 'DDT normale come prima, con il prezzo');
    OK(psql("select count(*) from public.ddt d join public.commesse c on c.id = d.commessa_id where d.commessa_id = " + q(comm) + " and d.cliente_id = c.cliente_id and d.causale like 'Conto lavorazione%'") === '2', 'cliente della commessa e causale «Conto lavorazione» scritti da soli');
    const tab = await g.page.evaluate(() => Array.from(document.querySelectorAll('#dtbody tr[data-ddt-conto]')).filter(r => r.dataset.ddtConto).map(r => /Fattura vendita/.test(r.innerText)).join(','));
    OK(tab === 'false,false', 'elenco DDT: niente «🛒 Fattura vendita» sui DDT di conto lavorazione ⇒ ' + tab);
    OK(await g.page.evaluate(() => window.__pdf.length) === 3 && !(await errori(g)).length, 'PDF dei tre DDT creati senza errori ⇒ ' + (await errori(g)).join(' / '));
    const idC = psql("select id from public.ddt where commessa_id = " + q(comm) + " and conto_lavorazione = 'consegna'");
    const pdf = await g.page.evaluate(async id => {
      await caricaLibreriePDF();
      const originale = window.jspdf; const J = originale.jsPDF; let testo = '';
      window.jspdf = Object.assign({}, originale, { jsPDF: function(o) { const d = new J(o); d.save = () => { testo = d.output(); }; return d; } });
      try { await stampaDDT(id); } finally { window.jspdf = originale; }
      return (testo.match(/\((?:[^()\\]|\\.)*\) Tj/g) || []).map(x => x.slice(1, -4)).join(' | ');
    }, idC);
    OK(/DESTINATARIO \| PROVA Rossi Srl/.test(pdf) && !/Prezzo|Totale/.test(pdf), 'PDF di consegna: destinatario il subappaltatore, senza prezzi ⇒ ' + pdf.slice(0, 200));
    await g.page.evaluate(async id => { await modificaDDT(id); }, idC); await attendiQuiete(g.stato, 2500);
    OK(await g.page.evaluate((c, s) => v('ddt-conto') === 'consegna' && v('ddt-conto-commessa') === c && v('ddt-conto-sub') === s, comm, rossi), 'modifica: conto lavorazione, commessa e subappaltatore già scelti');
    await g.page.evaluate(() => closeM('m-ddt'));
    await g.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(g.stato, 5000, 30000);
    const rcl = await testo(g, '#cmd-conto-lavorazione');
    OK(/PROVA Porta REI 120 PROVA Rossi Srl 10 pz 2 pz 8 pz/.test(rcl), 'commessa: uscito 10, rientrato 2, dal subappaltatore 8 ⇒ ' + rcl.slice(0, 220));
    OK(/200,00 €/.test(await testo(g, '#cmd-subappalto-cantiere')), 'segreteria: vede la penale (per pagare)');
    const consG = await g.page.evaluate(async (gi, s, comm) => {
      const x = await db.rpc('segna_subappaltatore_assente', { p_giorno_id: gi, p_subappaltatore_id: s });
      const y = await db.rpc('contesta_lavoro_subappaltatore', { p_commessa_id: comm, p_subappaltatore_id: s, p_posizione_id: null, p_motivo: 'Prova da console', p_storage_path: 'x' });
      const z = await db.rpc('decidi_trattenuta_subappalto', { p_assenza_id: gi, p_differenza_id: null, p_applica: true, p_importo: 1, p_motivo: 'Prova da console' });
      return [x, y, z].map(r => r.error ? r.error.code : 'passato').join('|');
    }, giorno, rossi, comm);
    OK(consG === '42501|42501|42501', 'segreteria da console: assente, contesta e decide rifiutati ⇒ ' + consG);
    OK(!g.stato.erroriJs.length, 'segreteria: nessun errore JavaScript ⇒ ' + g.stato.erroriJs.join(' / '));
    await chiudi(g);

    // ── Tecnico e rappresentante: rifiutati dal database, come prima a schermo ──
    for (const u of [tec, rap]) {
      const r = await sessioneCome(browser, url, u, 1280); sessioni.push(r);
      await attendiQuiete(r.stato, 2500, 30000);
      const rif = await r.page.evaluate(async (gi, s, comm) => {
        const x = await db.rpc('segna_subappaltatore_assente', { p_giorno_id: gi, p_subappaltatore_id: s });
        const y = await db.rpc('subappalto_cantiere_commessa', { p_commessa_id: comm });
        const z = await db.rpc('registra_fermo_cantiere', { p_causa: 'subappaltatore', p_giorno_id: gi });
        const w = await db.from('subappalto_trattenute').select('id');
        const k = await db.from('ddt').insert({ cliente_id: '00000000-0000-0000-0000-000000000000', tecnico_id: ME.id, conto_lavorazione: 'consegna', commessa_id: comm, subappaltatore_id: s });
        return [x, y, z, k].map(r => r.error ? r.error.code : 'passato').join('|') + '|' + (w.data || []).length;
      }, giorno, rossi, comm);
      OK(rif === '42501|42501|42501|42501|0', u.ruolo + ' da console: tutto rifiutato dal database ⇒ ' + rif);
      const causaTec = await r.page.evaluate(g => { apriFermoCantiere({ giornoId: g, titolo: 'x' }); const o = Array.from(ge('frm-causa').options).map(x => x.value); closeM('m-fermo-cantiere'); return o.join(','); }, giorno);
      OK(causaTec === 'cliente_assente,accesso_negato,area_non_pronta,materiale_mancante,meteo,altro', u.ruolo + ': cause del Fermo come prima');
      await chiudi(r);
    }

    // ── Senza sql/179 ──
    for (const u of [ct, seg]) {
      const s = await apriSito(browser, url); sessioni.push(s);
      s.stato.senza179 = true;
      await login(s, u);
      await attendiQuiete(s.stato, 2500, 30000);
      await toastSpia(s);
      await s.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
      await attendiQuiete(s.stato, 5000, 30000);
      const senza = await s.page.evaluate(() => ({ attivo: SUBC.attivo, giorno: document.querySelectorAll('[data-subc-giorno]').length, riq: ge('cmd-subappalto-cantiere').innerHTML + ge('cmd-conto-lavorazione').innerHTML,
        squadra: document.querySelectorAll('#cmd-squadra .sq-giorno').length, contesta: /Contesta/.test((ge('cmd-differenze-cantiere') || {}).innerHTML || '') }));
      OK(senza.attivo === false && senza.giorno === 0 && senza.riq === '' && senza.squadra >= 1 && !senza.contesta, 'senza sql/179, ' + u.ruolo + ': squadra come prima, niente di nuovo ⇒ ' + JSON.stringify(senza));
      await s.page.evaluate(() => { gotoPage('documenti'); apriNuovoDDT(); }); await attendiQuiete(s.stato, 2500);
      OK(await s.page.evaluate(() => (!ge('ddt-conto-box') || ge('ddt-conto-box').style.display === 'none') && JSON.stringify(campiContoLavorazioneDDT()) === '{}'), 'senza sql/179, ' + u.ruolo + ': DDT come prima, niente colonne nuove');
      const errS = await errori(s);
      OK(!errS.length && !s.stato.erroriJs.length, 'senza sql/179, ' + u.ruolo + ': nessun errore ⇒ ' + errS.concat(s.stato.erroriJs).join(' / '));
      await chiudi(s);
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    const subs = "(" + q(rossi || VUOTO) + ", " + q(verdi || VUOTO) + ")";
    const pulizia = [
      "delete from public.ddt_righe where ddt_id in (select id from public.ddt where commessa_id = " + q(comm) + " or causale = 'PROVA SUBAPPALTO normale')",
      "delete from public.ddt where commessa_id = " + q(comm) + " or causale = 'PROVA SUBAPPALTO normale'",
      "delete from public.subappalto_trattenute_sal where trattenuta_id in (select id from public.subappalto_trattenute where subappaltatore_id in " + subs + ")",
      "delete from public.subappalto_trattenute where subappaltatore_id in " + subs,
      "delete from public.subappalto_assenze where subappaltatore_id in " + subs,
      "delete from public.differenze_cantiere where commessa_id = " + q(comm) + " and tipo = 'contestazione' and segnalata_il >= " + q(avvio),
      "delete from public.fermi_cantiere where commessa_id = " + q(comm) + " and registrato_il >= " + q(avvio),
      "delete from public.ordini_subappalto_sal where ordine_id = " + q(ordine || VUOTO),
      "delete from public.ordini_subappalto where id = " + q(ordine || VUOTO),
      "delete from public.commesse_documenti where commessa_id = " + q(comm) + " and storage_path like '%/cantiere/differenza\\_contestazione\\_%' and caricato_il >= " + q(avvio),
      "delete from public.avvisi_invii where avviso_id in (select id from public.avvisi where creato_il >= " + q(avvio) + " and (tipo in ('penale_subappalto', 'trattenuta_subappalto', 'fermo_cantiere') or tipo like 'posa\\_%' or tipo like 'differenza\\_%'))",
      "delete from public.avvisi where creato_il >= " + q(avvio) + " and (tipo in ('penale_subappalto', 'trattenuta_subappalto', 'fermo_cantiere') or tipo like 'posa\\_%' or tipo like 'differenza\\_%')",
      "delete from public.progetti_tecnici_posizioni where scheda_id = " + q(sch || VUOTO),
      "delete from public.progetti_tecnici_schede where id = " + q(sch || VUOTO),
      "delete from public.commesse_squadra_persone where giorno_id = " + q(giorno || VUOTO),
      "delete from public.commesse_squadra_giorni where id = " + q(giorno || VUOTO),
      "delete from public.subappaltatori where id in " + subs,
      "select setval('public.ddt_numero_seq', " + numeroDdtPrima.split('|')[0] + ", " + numeroDdtPrima.split('|')[1] + ")",
      "update public.commesse set stato = " + q(statoPrima) + " where id = " + q(comm)
    ];
    for (const x of pulizia) { try { psql("set session_replication_role = replica; " + x, 'supabase_admin'); } catch (e) { console.error('pulizia: ' + e.message); } }
    try { psql(storageFinto ? "drop table storage.objects" : "delete from storage.objects where name like '%/cantiere/differenza\\_contestazione\\_%'", 'supabase_admin'); } catch (e) { console.error('pulizia: ' + e.message); }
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
