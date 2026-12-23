#!/usr/bin/env node
// F23.3 prezzi bloccati e aumenti «materie prime» in fattura (sql/375 + js/27 PDF + js/185). Chrome headless,
// SOLO DATABASE LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia f233_...>, con sql/304-306).
// Posta, telefono, finestre nuove e richieste esterne bloccate. Fatture, righe e collegamento con l'ordine si
// scrivono da psql (in produzione: import di CA.7 e abbinamento di CA.26).
// Con sql/375 + 373 + 241:
// 1. Acquisti: PDF dell'ordine nato dall'offerta per posizione con «Riferimento: Vostra offerta n. … del …» e
//    «Prezzi come da offerta; nessun incremento (materie prime, trasporti, imballi) non indicato nell'offerta»;
//    con la clausola aperta «aumenti solo se comunicati e accettati per iscritto prima della spedizione»; ordine
//    libero «…nell'ordine». In Fatture: fattura con 80 € di incremento «Non pagabile» senza importi; quella da 2 €
//    pagabile con la nota.
// 2. Segreteria: stessi esiti con gli importi (2,00 € / 80,00 €, tolleranza 10,00 €), «Cosa tocca a me».
// 3. Titolare: «Aumenti in fattura da decidere», «✖ Non dovuto» con il motivo → fattura pagabile, decisione salvata.
// 4. Capo tecnico, tecnico, rappresentante da console: le RPC nuove rifiutate (42501); capo tecnico senza PDF.
// Con F233_SOLO375=1 (copia con sql/375 SENZA 241 e 373): frase fissa senza numero dell'offerta, nessun riquadro delle
//    fatture, RPC nuove ancora chiuse ai ruoli senza prezzi, nessun errore.
// Con F233_SENZA=1 (copia SENZA sql/375): PDF con la sola frase fissa, nessuna richiesta nuova, nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> [F233_SENZA=1 | F233_SOLO375=1] F233_DOWNLOAD=<cartella> node prezzi-bloccati-aumenti.spec.js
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
const CARTELLA_OUT = CONF.F233_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f233');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F23.3 offerta a prezzi bloccati';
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

const idDi = t => { const m = String(t).match(/[0-9a-f]{8}-[0-9a-f-]{27}/); if (!m) throw new Error('id non trovato: ' + t); return m[0]; };

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  if (!/^f233_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f233_...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const SENZA = CONF.F233_SENZA === '1';
  const conSql = psql("select count(*) from pg_proc where proname = 'aumenti_fatture_fornitori_attivo'") === '1';
  if (SENZA === conSql) fermati(SENZA ? 'F233_SENZA=1 ma la copia ha sql/375' : 'la copia non ha sql/375 (usa F233_SENZA=1)');
  const con373 = psql("select count(*) from pg_proc where proname = 'fatture_fornitori_pagabili_attivo'") === '1';
  const con241 = psql("select count(*) from pg_class where relname = 'preventivi_fornitori_offerte'") === '1';
  const SOLO375 = CONF.F233_SOLO375 === '1';
  if (SOLO375 && (con373 || con241)) fermati('F233_SOLO375=1 ma la copia ha sql/241 o sql/373');
  if (!SENZA && !SOLO375 && (!con373 || !con241)) fermati('la copia con sql/375 deve avere anche 241 e 373 (o usa F233_SOLO375=1)');
  const conRif = conSql && con241, conAum = conSql && con373;
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo,capo_rappresentanti&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), com = primo('commerciale'), tit = primo('titolare'), ct = primo('capo_tecnico'), tec = primo('tecnico'), rap = primo('rappresentante');
  const R = 'set session_replication_role = replica; ';
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  let comm = null;
  try {
    // ── Dati di prova (trigger spenti) ──
    comm = psql("select id from public.commesse where stato not in ('chiusa', 'annullata', 'fine_lavori') order by creato_il limit 1");
    const forn = psql('select id from public.fornitori order by id limit 1');
    const prev = psql('select id from public.preventivi order by creato_il limit 1');
    if (!comm || !forn || !prev) fermati('servono una commessa aperta, un fornitore e un preventivo');
    const pf = idDi(psql(R + "insert into public.preventivi_fornitori (preventivo_id, fornitore_id, stato, prezzo_offerto) values (" + q(prev) + ", (select id from public.fornitori where id <> " + q(forn) + " order by id limit 1), 'selezionato', 1000) returning id"));
    if (con241) psql(R + "insert into public.preventivi_fornitori_offerte (preventivo_fornitore_id, revisione, stato, numero_offerta, data_offerta, aumento_tipo, inserita_il) values (" + q(pf) + ", 1, 'in_vigore', 'EMME 145', date '2026-12-02', 'nessuno', now() - interval '25 days')");
    const ordA = idDi(psql(R + "insert into public.ordini_fornitori (commessa_id, numero, codice, preventivo_fornitore_id, fornitore_id, fornitore_ragione_sociale, importo, data_ordine, arrivo_previsto, stato, data_arrivo, creato_il) values (" + q(comm) + ", 9233, 'PROVA-F233/A', " + q(pf) + ", " + q(forn) + ", 'PROVA F23.3 EMME Antincendio srl', 1000, current_date - 20, current_date - 6, 'arrivato', current_date - 6, now() - interval '20 days') returning id"));
    const ordL = idDi(psql(R + "insert into public.ordini_fornitori (commessa_id, numero, codice, fornitore_id, fornitore_ragione_sociale, importo, data_ordine, arrivo_previsto, stato, origine) values (" + q(comm) + ", 9234, 'PROVA-F233/L', " + q(forn) + ", 'PROVA F23.3 Ferramenta srl', 120, current_date - 3, current_date + 10, 'confermato', 'libero') returning id"));
    const dop = idDi(psql(R + "insert into public.commesse_documenti (commessa_id, cartella, nome_file, storage_path, caricato_da_nome) values (" + q(comm) + ", 'certificati', 'DoP_estintori.pdf', " + q(comm + '/certificati/prova-f233.pdf') + ", 'PROVA F23.3') returning id"));
    psql(R + "insert into public.ordini_fornitori_voci (ordine_id, posizione, descrizione, quantita, prezzo_unitario, dop_documento_id) values (" + q(ordA) + ", 1, 'Estintore a polvere 6 kg 34A 233B C', 10, 100, " + q(dop) + "), (" + q(ordL) + ", 1, 'Cartello segnaletico estintore', 10, 12, null)");
    const fattura = (numero, righeF) => {
      const imponibile = righeF.reduce((a, r) => a + r[1], 0), iva = Math.round(imponibile * 22) / 100;
      const x = idDi(psql(R + "insert into public.fatture_xml (sha256, nome_file, dimensione, canale, esito, nuove) values (encode(sha256(convert_to(" + q('prova-f233-' + numero + Date.now()) + ", 'UTF8')), 'hex'), " + q('PROVA_F233_' + numero + '.xml') + ", 100, 'aruba', 'importato', 1) returning id"));
      const f = idDi(psql(R + "insert into public.fatture_fornitori (file_id, corpo, formato, cedente_paese, cedente_piva, cedente_denominazione, tipo, numero, numero_chiave, data, totale, imponibile, iva, iva_split, ritenuta, esigibilita, reverse_charge, riepilogo, ritenute, riferimenti) values (" +
        q(x) + ", 1, 'FPR12', 'IT', '00000000233', 'PROVA F23.3 EMME Antincendio srl', 'TD01', " + q(numero) + ', public.fattura_numero_chiave(' + q(numero) + '), current_date - 5, ' + (imponibile + iva) + ', ' + imponibile + ', ' + iva + ", 0, 0, 'I', false, '[]', '[]', '{\"collegate\":[],\"ordini\":[],\"ddt\":[]}') returning id"));
      psql(R + 'update public.fatture_xml set fattura_id = ' + q(f) + ' where id = ' + q(x));
      psql(R + 'insert into public.fatture_fornitori_scadenze (fattura_id, numero, data_scadenza, importo, condizioni, modalita) values (' + q(f) + ', 1, current_date + 25, ' + (imponibile + iva) + ", 'TP02', 'MP05')");
      righeF.forEach((r, i) => psql(R + 'insert into public.fatture_fornitori_righe (fattura_id, posizione, numero_linea, codici, descrizione, quantita, um, prezzo_unitario, sconti, prezzo_totale, aliquota, ritenuta) values (' +
        q(f) + ', ' + (i + 1) + ', ' + (i + 1) + ", '[]', " + q(r[0]) + ", 1, 'NR', " + r[1] + ", '[]', " + r[1] + ', 22, false)'));
      if (con373) psql(R + "insert into public.fatture_fornitori_ordini (fattura_id, ordine_id, metodo) values (" + q(f) + ', ' + q(ordA) + ", 'automatico')");
      return f;
    };
    const fA = fattura('PROVA-F233/1', [['Estintore a polvere 6 kg 34A 233B C', 1000], ['Incremento temporaneo materie prime/trasporti', 2]]);
    const fB = fattura('PROVA-F233/2', [['Estintore a polvere 6 kg 34A 233B C', 1000], ['Incremento temporaneo materie prime/trasporti', 80]]);

    const leggiTamTutte = s => s.page.evaluate(() => Array.from(document.querySelectorAll('[id^="tam-"]')).map(b => b.innerText).join('\n'));
    const vaiFatture = async s => {
      await s.page.evaluate(() => gotoPage('fatture'));
      await attendiQuiete(s.stato, 3500);
      if (con373) { try { await s.page.waitForFunction(() => { const b = document.getElementById('fat-fornitori-box'); return b && b.style.display !== 'none'; }, { timeout: 15000 }); } catch (e) { /* controllato dopo */ } }
      await attendiQuiete(s.stato, 500);
    };
    const filtra = async (s, f) => { await s.page.evaluate(v => { const sel = document.getElementById('fat-forn-filtro'); if (sel) { sel.value = v; caricaFattureFornitori(); } }, f); await attendiQuiete(s.stato, 1200); };
    const rigaForn = (s, id) => s.page.evaluate(x => { const r = document.querySelector('[data-fattura-fornitore="' + x + '"]'); return r ? r.innerText : ''; }, id);
    // PDF dell'ordine: testo (jsPDF non compresso) e file salvato per guardarlo
    const pdfOrdine = async (s, id, nome) => {
      const r = await s.page.evaluate(async x => {
        const p = await creaPdfOrdineFornitore(x);
        if (!p) return null;
        return { testo: p.doc.output(), uri: p.doc.output('datauristring') };
      }, id);
      if (!r) return null;
      fs.writeFileSync(path.join(CARTELLA_OUT, nome), Buffer.from(r.uri.split(',')[1], 'base64'));
      // le righe del PDF (stringhe «(…) Tj») unite con uno spazio, come si leggono
      const pezzi = [];
      r.testo.replace(/\(((?:\\.|[^\\)])*)\)\s*Tj/g, (m, t) => { pezzi.push(t.replace(/\\([()\\])/g, '$1')); return m; });
      return pezzi.join(' ');
    };

    // ── 1. Acquisti ──
    const sCom = await apriSito(browser, url); sessioni.push(sCom);
    await login(sCom, com);
    await sCom.page.evaluate(id => openCommessaDetail(id), comm);
    await attendiQuiete(sCom.stato, 4000);
    const tA = await pdfOrdine(sCom, ordA, 'ordine-offerta-acquisti.pdf');
    if (!tA) KO('PDF dell\'ordine non creato per Acquisti');
    else {
      const fisso = /Prezzi come da offerta; nessun incremento/.test(tA) && /materie prime, trasporti, imballi/.test(tA) && /indicato nell'offerta/.test(tA);
      const rif = /Come da Vs\. offerta n\. EMME 145 del 02\/12\/2026/.test(tA);
      if (/Come da Vs\. offerta.*Come da Vs\. offerta/.test(tA) || /Riferimento: Vostra/.test(tA)) KO('PDF con l\'offerta ripetuta');
      if (!fisso) KO('PDF senza la frase sui prezzi bloccati');
      else ok('Acquisti: PDF dell\'ordine con «Prezzi come da offerta; nessun incremento (materie prime, trasporti, imballi) non indicato nell\'offerta»');
      if (conRif && !rif) KO('PDF senza «Come da Vs. offerta n. EMME 145 del 02/12/2026»');
      else if (conRif) ok('Acquisti: PDF con «Come da Vs. offerta n. EMME 145 del 02/12/2026» in una riga sola');
      if (!conRif && /offerta n\./.test(tA)) KO((conSql ? 'senza sql/241' : 'senza sql/375') + ' il PDF ha il riferimento');
      else if (!conRif) ok((conSql ? 'sql/375 senza sql/241' : 'senza sql/375') + ': PDF con la sola frase fissa, senza il numero dell\'offerta');
    }
    const tL = await pdfOrdine(sCom, ordL, 'ordine-libero-acquisti.pdf');
    if (!tL || !/Prezzi come da presente ordine; nessun incremento/.test(tL) || !/indicato nell'ordine/.test(tL) || /offerta n\./.test(tL)) KO('PDF dell\'ordine libero: ' + (tL ? 'testo diverso' : 'non creato'));
    else ok('ordine libero: «Prezzi come da presente ordine; nessun incremento … non indicato nell\'ordine», senza riferimento');
    if (con241) {
      psql(R + "update public.preventivi_fornitori_offerte set aumento_tipo = 'clausola_aperta' where preventivo_fornitore_id = " + q(pf));
      const tC = await pdfOrdine(sCom, ordA, 'ordine-clausola-aperta-acquisti.pdf');
      if (conRif) {
        if (!tC || !/aumenti solo se comunicati e accettati per iscritto prima della/.test(tC)) KO('PDF con clausola aperta senza la frase');
        else ok('clausola aperta: «Prezzi come da offerta; aumenti solo se comunicati e accettati per iscritto prima della spedizione»');
      }
      psql(R + "update public.preventivi_fornitori_offerte set aumento_tipo = 'nessuno' where preventivo_fornitore_id = " + q(pf));
    }
    if (con373) {
      await vaiFatture(sCom);
      await filtra(sCom, 'tutte');
      const rB = await rigaForn(sCom, fB), rA = await rigaForn(sCom, fA);
      if (conAum) {
        if (!/Non pagabile/.test(rB) || !/Aumento non previsto nell'ordine/.test(rB) || /80,00|10,00/.test(rB)) KO('Acquisti, fattura da 80 €: ' + rB);
        else ok('Acquisti: fattura con 80 € di incremento «⛔ Non pagabile · Aumento non previsto nell\'ordine», senza importi');
        if (!/Pagabile/.test(rA) || /Non pagabile/.test(rA) || !/accettata con nota/.test(rA) || /2,00/.test(rA)) KO('Acquisti, fattura da 2 €: ' + rA);
        else ok('Acquisti: fattura con 2 € di incremento «✅ Pagabile» con la nota, senza importi');
        const imp = await daConsole(sCom, "const r = await db.rpc('fatture_fornitori_aumenti'); if (r.error) return r.error.code; return JSON.stringify(r.data.map(x => [x.totale, x.tetto, (x.righe || []).map(y => y.importo)]));");
        if (/\d/.test(imp.replace(/null/g, ''))) KO('Acquisti da console riceve importi: ' + imp); else ok('Acquisti da console: fatture_fornitori_aumenti senza importi');
      } else {
        if (/Aumento|accettata con nota/.test(rA + rB)) KO('senza sql/375 compaiono gli aumenti'); else ok('senza sql/375: fatture dei fornitori come in F23.2 (nessuna riga sugli aumenti)');
      }
    }
    await chiudi(sCom);

    // ── 2. Segreteria ──
    const sSeg = await apriSito(browser, url); sessioni.push(sSeg);
    await login(sSeg, seg);
    await attendiQuiete(sSeg.stato, 3000);
    const tamSeg = await leggiTamTutte(sSeg);
    if (conAum) {
      await vaiFatture(sSeg);
      await filtra(sSeg, 'tutte');
      const rB = await rigaForn(sSeg, fB), rA = await rigaForn(sSeg, fA);
      if (!/Fatture dei fornitori non pagabili/.test(tamSeg)) KO('Cosa tocca a me della segreteria: ' + tamSeg.slice(0, 300)); else ok('segreteria: «🧾 Fatture dei fornitori non pagabili» in Cosa tocca a me');
      if (!/Non pagabile/.test(rB) || !/80,00\s€/.test(rB) || !/oltre la tolleranza di 10,00\s€/.test(rB) || !/finché il titolare non decide/.test(rB)) KO('segreteria, fattura da 80 €: ' + rB);
      else ok('segreteria: «⛔ Non pagabile», «Incremento temporaneo materie prime/trasporti» 80,00 €, oltre la tolleranza di 10,00 €');
      if (!/Pagabile/.test(rA) || /Non pagabile/.test(rA) || !/2,00\s€/.test(rA) || !/1%.*20,00\s€/.test(rA)) KO('segreteria, fattura da 2 €: ' + rA);
      else ok('segreteria: fattura con 2 € «✅ Pagabile», accettata con nota (fino a 1% della merce e 20,00 €)');
      if (/Accetta l'aumento|Non dovuto/.test(rB)) KO('segreteria con i bottoni del titolare');
      { const el = await sSeg.page.$('#fat-fornitori-box'); if (el) await el.screenshot({ path: path.join(CARTELLA_OUT, 'aumenti-segreteria-1280.png') }); }
    }
    if (conRif) {
      const tS = await pdfOrdine(sSeg, ordA, 'ordine-offerta-segreteria.pdf');
      if (!tS || !/Vs\. offerta n\. EMME 145/.test(tS)) KO('PDF della segreteria senza riferimento'); else ok('segreteria: stesso PDF con il riferimento all\'offerta');
    }
    await chiudi(sSeg);

    // ── 3. Titolare ──
    if (conAum) {
      const sTit = await apriSito(browser, url); sessioni.push(sTit);
      await login(sTit, tit);
      await attendiQuiete(sTit.stato, 3000);
      const tamTit = await leggiTamTutte(sTit);
      if (!/Aumenti in fattura da decidere/.test(tamTit)) KO('Cosa tocca a me del titolare: ' + tamTit.slice(0, 300)); else ok('titolare: «🧾 Aumenti in fattura da decidere» in Cosa tocca a me');
      await vaiFatture(sTit);
      await filtra(sTit, 'tutte');
      { const el = await sTit.page.$('[data-fattura-fornitore="' + fB + '"]'); if (el) await el.screenshot({ path: path.join(CARTELLA_OUT, 'aumento-titolare-1280.png') }); }
      await sTit.page.evaluate(x => { const b = Array.from(document.querySelectorAll('[data-fattura-fornitore="' + x + '"] button')).find(y => /Non dovuto/.test(y.textContent)); if (b) b.click(); }, fB);
      await attendiQuiete(sTit.stato, 2500);
      const d = psql("select accettato || '|' || totale_aumenti || '|' || motivo || '|' || (deciso_da = " + q(tit.id) + ") from public.fatture_fornitori_aumenti_decisioni where fattura_id = " + q(fB));
      if (d !== 'false|80.00|' + ETICHETTA + '|true') KO('decisione del titolare: ' + d + ' dialoghi ' + JSON.stringify(sTit.stato.dialoghi));
      else ok('titolare: «✖ Non dovuto» con il motivo = decisione salvata (80 €, deciso dal titolare)');
      await filtra(sTit, 'tutte');
      const rB = await rigaForn(sTit, fB);
      if (!/Pagabile/.test(rB) || /Non pagabile/.test(rB) || !/Aumento non dovuto/.test(rB) || !/nota di credito/.test(rB)) KO('dopo la decisione: ' + rB);
      else ok('dopo la decisione: «✅ Pagabile», «Aumento non dovuto … si paga senza l\'aumento (80,00 € + IVA) o si chiede la nota di credito»');
      await chiudi(sTit);
    }

    // ── 4. Ruoli senza prezzi d'acquisto ──
    for (const u of [ct, tec, rap].filter(Boolean)) {
      const s = await apriSito(browser, url); sessioni.push(s);
      await login(s, u);
      if (conSql) {
        const c1 = await daConsole(s, "const r = await db.rpc('fatture_fornitori_aumenti'); return r.error ? (r.error.code || r.error.message) : 'passato';");
        const c2 = await daConsole(s, "const r = await db.rpc('riferimento_offerta_ordine_fornitore', { p_ordine_id: '" + ordA + "' }); return r.error ? (r.error.code || r.error.message) : 'passato';");
        const c3 = await daConsole(s, "const r = await db.from('fatture_fornitori_aumenti_decisioni').select('id'); return r.error ? (r.error.code || 'errore') : String((r.data || []).length);");
        if (c1 !== '42501' || c2 !== '42501' || c3 !== '0') KO(u.ruolo + ' da console: ' + c1 + ' ' + c2 + ' ' + c3);
        else ok(u.ruolo + ' da console: aumenti e riferimento rifiutati (42501), decisioni non leggibili (0 righe)');
      }
      if (u.ruolo === 'capo_tecnico') {
        await s.page.evaluate(id => openCommessaDetail(id), comm);
        await attendiQuiete(s.stato, 4000);
        const box = await s.page.evaluate(() => (document.getElementById('cmd-ordini') || {}).innerText || '');
        const pdf = await s.page.evaluate(async x => !!(await creaPdfOrdineFornitore(x)), ordA);
        if (/📄 PDF|1\.?000,00|100,00/.test(box) || pdf) KO('capo tecnico vede prezzi o PDF: ' + box.slice(0, 300));
        else ok('capo tecnico: ordini senza prezzi e senza PDF (come prima)');
      }
      await chiudi(s);
    }

    // errori del sito
    sessioni.forEach(x => {
      x.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      x.stato.rete.filter(r => !rpcAttivaMancante(r)
        && !(/\/rpc\/(fatture_fornitori_aumenti|riferimento_offerta_ordine_fornitore)$/.test(r.dove) && r.status === 403)
        && !(/\/fatture_fornitori_aumenti_decisioni$/.test(r.dove) && r.status === 403)
      ).forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
      if (x.stato.bloccate.length) ok('richieste esterne bloccate: ' + [...new Set(x.stato.bloccate)].join(', '));
    });
    if (!conSql) {
      const nuove = sessioni.flatMap(x => x.stato.rpc).filter(n => /^(fatture_fornitori_aumenti|riferimento_offerta_ordine_fornitore|decidi_aumento_fattura_fornitore)$/.test(n));
      if (nuove.length) KO('senza sql/375 richieste nuove: ' + nuove.join(', '));
      else ok('senza sql/375 solo la domanda aumenti_fatture_fornitori_attivo (404, il sito resta com\'era)');
    }
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const x of sessioni) await chiudi(x);
    await browser.close();
    srv.close();
    try {
      psql(R + (conSql ? "delete from public.fatture_fornitori_aumenti_decisioni where fattura_id in (select id from public.fatture_fornitori where numero like 'PROVA-F233/%'); " : '') +
        (con373 ? "delete from public.fatture_fornitori_ordini where fattura_id in (select id from public.fatture_fornitori where numero like 'PROVA-F233/%'); " : '') +
        "delete from public.fatture_fornitori_righe where fattura_id in (select id from public.fatture_fornitori where numero like 'PROVA-F233/%'); " +
        "delete from public.fatture_fornitori_scadenze where fattura_id in (select id from public.fatture_fornitori where numero like 'PROVA-F233/%'); " +
        "update public.fatture_xml set fattura_id = null where nome_file like 'PROVA_F233_%'; " +
        "delete from public.fatture_fornitori where numero like 'PROVA-F233/%'; delete from public.fatture_xml where nome_file like 'PROVA_F233_%'; " +
        "delete from public.ordini_fornitori_voci where ordine_id in (select id from public.ordini_fornitori where codice like 'PROVA-F233/%'); delete from public.ordini_fornitori where codice like 'PROVA-F233/%'; " +
        "delete from public.preventivi_fornitori where prezzo_offerto = 1000 and id not in (select preventivo_fornitore_id from public.ordini_fornitori where preventivo_fornitore_id is not null) and stato = 'selezionato' and creato_il > now() - interval '1 hour'; " +
        "delete from public.commesse_documenti where caricato_da_nome = 'PROVA F23.3'");
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('ok: ' + r));
  console.log('Schermate e PDF: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
