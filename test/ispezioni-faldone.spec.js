#!/usr/bin/env node
// F20.5 ispezioni, sospensione del CSE e faldone di cantiere (sql/173 + js/124), SOLO DATABASE LOCALE. Commessa con
// la sede e un giorno di cantiere domani con un tecnico; POS, DUVRI della sede e un attestato del tecnico.
// Capo tecnico: «🔎 Ispezione» ASL con una prescrizione e il verbale → riquadro «🔎 Ispezioni», «✅ Fatta»;
// «⏸ Sospendi» con «⛔ Disposta dal CSE» e il verbale → riquadro rosso e avviso nella squadra.
// Tecnico: «⛔ Cantiere sospeso dal CSE» e «🗂️ Faldone di cantiere» nel suo giorno; nel faldone POS, attestato, DUVRI e
// verbale; «📥 Tieni sul telefono», poi senza rete il POS si apre dalla copia del telefono.
// Uso: cd test && node ispezioni-faldone.spec.js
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
const ETICHETTA = 'PROVA PROM';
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

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const OK = (cond, msg) => { if (cond) righe.push('ok: ' + msg); else KO(msg); };
  if (psql("select to_regprocedure('public.ispezioni_cantiere_attive()') is not null") !== 't') { console.log('TEST NON AVVIATO: manca sql/173 nel database locale'); process.exit(2); }
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const ct = utenti.find(u => u.ruolo === 'capo_tecnico');
  const tec = utenti.find(u => u.ruolo === 'tecnico');
  const riga = psql("select c.id || '|' || c.stato || '|' || c.codice || '|' || c.cliente_id from public.commesse c where c.stato not in ('chiusa','annullata') and c.sede_id is not null" +
    " and not exists (select 1 from public.commesse_sospensioni s where s.commessa_id = c.id and s.ripresa_il is null) order by c.creato_il limit 1").split('|');
  const [comm, statoPrima, codice, cliente] = riga;
  const id36 = t => (String(t).match(/[0-9a-f-]{36}/) || [''])[0];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 120000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const VUOTO = '00000000-0000-0000-0000-000000000000';
  let giorno = '', posDoc = '', sosp = '';
  const avvio = psql("select now()::text");
  const verbale = path.join(CARTELLA_OUT, 'verbale-prova-fc.pdf');
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  fs.writeFileSync(verbale, '%PDF-1.4 verbale di prova F20.5');
  try {
    psql("update public.commesse set stato = 'in_preparazione' where id = " + q(comm));
    giorno = id36(psql("set session_replication_role = replica; insert into public.commesse_squadra_giorni (commessa_id, data) values (" + q(comm) + ", current_date + 1) returning id"));
    psql("set session_replication_role = replica; insert into public.commesse_squadra_persone (giorno_id, utente_id) values (" + q(giorno) + ", " + q(tec.id) + ")");
    posDoc = id36(psql("set session_replication_role = replica; insert into public.commesse_documenti (commessa_id, cartella, nome_file, storage_path) values (" + q(comm) + ", 'faldone', 'POS_prova-fc.pdf', " + q(comm + '/faldone/1_POS_prova-fc.pdf') + ") returning id"));
    psql("set session_replication_role = replica; insert into public.pos_commessa (commessa_id, revisione, documento_id, nome_file, impronta_sha256, bozza) values (" + q(comm) + ", 900, " + q(posDoc) + ", 'POS_prova-fc.pdf', repeat('b', 64), false);" +
      "insert into public.duvri_sedi (cliente_id, sede_id, tipo, nome_file, storage_path, caricato_il) select c.cliente_id, c.sede_id, 'duvri', 'duvri-prova-fc.pdf', c.cliente_id || '/duvri/prova-fc.pdf', now() + interval '1 day' from public.commesse c where c.id = " + q(comm) + ";" +
      "insert into public.documenti_team_subappalti (utente_id, tipo, descrizione, riservato, nome_file, storage_path, data_scadenza) values (" + q(tec.id) + ", 'altro', 'PROVA FC lavori in quota', false, 'prova-fc-quota.pdf', 'dipendenti/" + tec.id + "/prova-fc-quota.pdf', current_date + 200)");

    // ── Capo tecnico ──
    const c = await sessioneCome(browser, url, ct, 1280); sessioni.push(c);
    await attendiQuiete(c.stato, 2500, 30000);
    await c.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(c.stato, 4500);
    OK(await c.page.evaluate(() => typeof FALDONE_CANT !== 'undefined' && FALDONE_CANT.attivo === true), 'ispezioni attive per il capo tecnico');
    await c.page.evaluate(() => { window.__toast = []; const t = window.toast; window.toast = function(m, k) { window.__toast.push((k || '') + ': ' + m); return t.apply(this, arguments); }; });
    await c.page.evaluate((id, cod) => apriNuovaIspezione(id, cod), comm, codice);
    const scad = psql("select (current_date + 3)::text");
    const oggiDb = psql("select current_date::text");
    await c.page.evaluate((scad, oggi) => {
      ge('isp-ente').value = 'asl'; ge('isp-ente-nome').value = 'PROVA FC SPISAL'; ge('isp-data').value = oggi;
      ge('isp-esito').value = 'prescrizioni'; mostraPrescrizioniIspezione();
      const r = document.querySelector('#isp-prescrizioni [data-prescrizione]');
      r.querySelector('[data-testo]').value = 'PROVA FC parapetto al secondo piano'; r.querySelector('[data-scadenza]').value = scad;
    }, scad, oggiDb);
    const inp = await c.page.$('#isp-verbale');
    await inp.uploadFile(verbale);
    await c.page.evaluate(async () => { await salvaNuovaIspezione(); });
    await attendiQuiete(c.stato, 3000);
    const isp = psql("select i.id || '|' || i.esito || '|' || (i.verbale_documento_id is not null) || '|' || (select count(*) from public.ispezioni_prescrizioni p where p.ispezione_id = i.id and p.scadenza = current_date + 3)" +
      " from public.ispezioni_cantiere i where i.commessa_id = " + q(comm) + " and i.ente_nome = 'PROVA FC SPISAL'").split('|');
    OK(isp[1] === 'prescrizioni' && isp[2] === 'true' && isp[3] === '1', 'ispezione salvata con il verbale e la prescrizione ⇒ ' + isp.join('|') + ' ' + (await messaggi(c)).join(' / '));
    OK(c.stato.caricamenti.some(p => /\/faldone\/\d+_verbale-prova-fc\.pdf$/.test(p)), 'verbale caricato nel faldone della commessa');
    const box = await testo(c, '#cmd-ispezioni');
    OK(/Ispezioni \(1\)/.test(box) && /ASL \(PROVA FC SPISAL\)/.test(box) && /1 prescrizione aperta/.test(box) && /Verbale/.test(box), 'riquadro «🔎 Ispezioni» ⇒ "' + box.slice(0, 160) + '"');
    OK(psql("select count(*) from public.avvisi where tipo = 'prescrizione_ispezione' and stato = 'aperto' and testo like '%PROVA FC parapetto%'") === '1', 'avviso della prescrizione al capo tecnico');
    const pre = psql("select id from public.ispezioni_prescrizioni where testo = 'PROVA FC parapetto al secondo piano'");
    await c.page.evaluate(async id => { await segnaPrescrizioneIspezione(id, true); }, pre);
    await attendiQuiete(c.stato, 2500);
    OK(psql("select (fatta_il is not null)::text from public.ispezioni_prescrizioni where id = " + q(pre)) === 'true', '«✅ Fatta»: prescrizione chiusa');
    OK(psql("select count(*) from public.avvisi where tipo = 'prescrizione_ispezione' and stato = 'aperto' and rif_id = " + q(pre)) === '0', 'avviso della prescrizione chiuso');

    // sospensione del CSE
    await c.page.evaluate((id, cod) => apriSospendiCommessa(id, cod), comm, codice);
    OK(await c.page.evaluate(() => !!ge('sco-cse')), 'finestra «⏸ Sospendi» con «⛔ Disposta dal CSE»');
    await c.page.evaluate(() => { ge('sco-motivo').value = 'PROVA FC ponteggio non conforme'; ge('sco-cse').checked = true; ge('sco-cse').dispatchEvent(new Event('change')); });
    const inp2 = await c.page.$('#sco-cse-verbale');
    await inp2.uploadFile(verbale);
    await c.page.evaluate(async () => { await salvaSospendiCommessa(); });
    await attendiQuiete(c.stato, 4000);
    const s1 = psql("select id || '|' || cse || '|' || (verbale_documento_id is not null) from public.commesse_sospensioni where commessa_id = " + q(comm) + " and ripresa_il is null").split('|');
    sosp = s1[0];
    OK(s1[1] === 'true' && s1[2] === 'true', 'sospensione del CSE con il verbale');
    OK(psql("select count(*) from public.avvisi where tipo = 'sospensione_cse' and rif_id = " + q(sosp) + " and destinatario_id = " + q(tec.id)) === '1', 'avviso urgente al tecnico della squadra');
    const rq = await c.page.waitForFunction(() => { const e = document.querySelector('#cmd-sospensione [data-cse]'); return e ? e.closest('[data-sospensione]').innerText : false; }, { timeout: 8000 }).then(h => h.jsonValue()).catch(() => '');
    OK(/Sospensione disposta dal CSE/.test(rq) && /Verbale di sospensione/.test(rq), 'riquadro della sospensione «del CSE» con il verbale ⇒ "' + String(rq).replace(/\s+/g, ' ').slice(0, 160) + '"');
    const sq = await c.page.waitForFunction(() => { const e = document.querySelector('[data-sq-sospesa]'); return e ? e.innerText : false; }, { timeout: 8000 }).then(h => h.jsonValue()).catch(() => '');
    OK(/Sospesa dal CSE/.test(sq), 'avviso rosso nella squadra del giorno ⇒ "' + String(sq).replace(/\s+/g, ' ') + '"');
    if (c.stato.erroriJs.length) KO('capo tecnico: errori JavaScript: ' + c.stato.erroriJs.join(' | '));

    // ── Tecnico ──
    const t = await sessioneCome(browser, url, tec, 390); sessioni.push(t);
    await attendiQuiete(t.stato, 2500, 30000);
    const card = await t.page.evaluate(async (g, cod) => {
      FALDONE_CANT.letti = 0; await leggiMieSospensioniCantiere();
      const d = document.createElement('div'); d.innerHTML = htmlGiornoCantiereTecnico({ giorno_id: g, data: '2026-11-19', commessa: { codice: cod }, cliente: {}, cantiere: {} }, true);
      return d.textContent.replace(/\s+/g, ' ');
    }, giorno, codice);
    OK(/Cantiere sospeso dal CSE/.test(card) && /Faldone di cantiere/.test(card), 'giorno del tecnico: «⛔ Cantiere sospeso dal CSE» e «🗂️ Faldone di cantiere»');
    await t.page.evaluate(async g => { await apriFaldoneCantiere(g); }, giorno);
    await attendiQuiete(t.stato, 2500);
    const fald = await testo(t, '#m-faldone-cantiere');
    OK(/POS revisione 900/.test(fald) && /PROVA FC lavori in quota/.test(fald) && /DUVRI/.test(fald) && /ASL \(PROVA FC SPISAL\)/.test(fald) && /Verbale di sospensione/.test(fald),
      'faldone: POS, attestato, DUVRI, ispezione e verbale ⇒ "' + fald.slice(0, 220) + '"');
    await t.page.evaluate(() => { window.__aperti = []; window.open = function(u) { window.__aperti.push(String(u)); return null; }; });
    await t.page.evaluate(async () => { await tieniFaldoneSulTelefono(); });
    await attendiQuiete(t.stato, 2500);
    const quanti = await t.page.evaluate(() => document.querySelectorAll('#mfc-corpo [data-faldone-file]').length);
    const sulTel = await t.page.evaluate(() => Array.from(document.querySelectorAll('#mfc-corpo [data-faldone-file]')).filter(b => /📱/.test(b.textContent)).length);
    OK(quanti >= 5 && sulTel === quanti, '«📥 Tieni sul telefono»: ' + sulTel + ' di ' + quanti + ' file con 📱');
    await t.page.setOfflineMode(true);
    await t.page.evaluate(async () => { await apriFileFaldone(document.querySelector('#mfc-corpo [data-faldone-file][data-path*="POS_prova-fc"]')); });
    await attendi(800);
    const aperti = await t.page.evaluate(() => window.__aperti.slice());
    OK(aperti.some(u => /^blob:/.test(u)), 'senza rete: il POS si apre dalla copia del telefono');
    await t.page.setOfflineMode(false);
    if (t.stato.erroriJs.length) KO('tecnico: errori JavaScript: ' + t.stato.erroriJs.join(' | '));
    await chiudi(t);

    // ── Capo tecnico: ripresa con il verbale del CSE ──
    await c.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(c.stato, 3500);
    await c.page.evaluate((id, cod) => riprendiCommessa(id, cod), comm, codice);
    OK(await c.page.evaluate(() => !!ge('rcse-verbale')), '«▶️ Riprendi» chiede il verbale di ripresa del CSE');
    const inp3 = await c.page.$('#rcse-verbale');
    await inp3.uploadFile(verbale);
    await c.page.evaluate(async () => { await salvaRipresaCse(ge('rcse-salva')); });
    await attendiQuiete(c.stato, 3500);
    OK(psql("select (ripresa_il is not null and ripresa_verbale_documento_id is not null)::text from public.commesse_sospensioni where id = " + q(sosp)) === 'true', 'ripresa con il verbale di ripresa');
    OK(psql("select count(*) from public.avvisi where tipo = 'sospensione_cse' and rif_id = " + q(sosp) + " and stato = 'aperto'") === '0', 'ripresa: avvisi della sospensione chiusi');
    if (c.stato.erroriJs.length) KO('capo tecnico (ripresa): errori JavaScript: ' + c.stato.erroriJs.join(' | '));
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    // pulizia un pezzo alla volta: un errore non annulla il resto
    const pulizia = [
      "delete from public.ispezioni_prescrizioni where ispezione_id in (select id from public.ispezioni_cantiere where commessa_id = " + q(comm) + " and registrata_il >= " + q(avvio) + ")",
      "delete from public.ispezioni_cantiere where commessa_id = " + q(comm) + " and registrata_il >= " + q(avvio),
      "delete from public.commesse_sospensioni where commessa_id = " + q(comm) + " and sospesa_il >= " + q(avvio),
      "delete from public.avvisi where tipo in ('ispezione_cantiere', 'prescrizione_ispezione', 'sospensione_cse') and creato_il >= " + q(avvio),
      "delete from public.pos_commessa where commessa_id = " + q(comm) + " and revisione = 900",
      "delete from public.commesse_documenti where commessa_id = " + q(comm) + " and nome_file like '%prova-fc%'",
      "delete from public.duvri_sedi where nome_file = 'duvri-prova-fc.pdf'",
      "delete from public.documenti_team_subappalti where nome_file = 'prova-fc-quota.pdf'",
      "delete from public.commesse_squadra_persone where giorno_id = " + q(giorno || VUOTO),
      "delete from public.commesse_squadra_giorni where id = " + q(giorno || VUOTO),
      "update public.commesse set stato = " + q(statoPrima) + " where id = " + q(comm)
    ];
    for (const x of pulizia) { try { psql("set session_replication_role = replica; " + x); } catch (e) { console.error('pulizia: ' + e.message); } }
    try { psql("delete from storage.objects where name like '%prova-fc%'", 'supabase_admin'); } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(x => console.log(x));
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
