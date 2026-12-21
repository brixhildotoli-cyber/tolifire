#!/usr/bin/env node
// F21.10 Collaudo del primo rilascio: GIRO COMPLETO e 10 CASI ANOMALI sullo stesso
// cliente di prova, entrando come gli utenti veri di ogni ruolo (login simulato,
// policy RLS e funzioni del database vere). Chrome headless con puppeteer-core,
// SOLO SU UNA COPIA del database (SMOKE_REST_URL di un PostgREST sulla copia e
// SMOKE_DB_NAME=<copia>): uguale alla produzione = backup pre316-355 con sql/316-329,
// 340-348, 350-355 (sql/356 facoltativo: il test lo riconosce).
// Ogni passo usa le stesse funzioni dei bottoni del sito (le finestre del sito o le
// stesse chiamate al database), come il ruolo che lo fa nel flusso della commessa:
//  G1 rappresentante: cliente, progetto, rilievo porte REI (scheda + P-01, P-02), invio
//  G2 Acquisti: preventivo dal progetto, voci (porte + noleggio PLE), fornitore scelto, PDF, invio
//  G3 rappresentante: accettazione con allegato e anticipo 30%
//  G4 segreteria: fattura d'anticipo e accredito → nasce la commessa
//  G5 capo tecnico: apre la commessa
//  G6 Acquisti: ordine dall'offerta; rappresentante «Materiali ordinati»; capo tecnico «Presa in carico»
//  G7 capo tecnico: squadra di oggi con il controllo dei corsi (PLE)
//  G8 segreteria: POS generato (con il personale del faldone), approvato dal titolare,
//     firmato caricato, inviato
//  G9 segreteria: date dei lavori, documenti del personale, voci del faldone, «Pronta»
//  G10 Acquisti/capo tecnico/tecnico: arrivo con DoP, in corso, checklist di posa 2 su 2,
//     giornale del caposquadra, fine lavori
//  G11 segreteria → capo tecnico → ingegnere: corretta posa controllata e firmata
//  G12 segreteria: fattura finale, saldo, consegna del documento, chiusura
//  A1-A10 casi anomali (uno per ruolo): fermo cliente assente (tecnico), extra in cantiere
//  (capo tecnico), posizione bloccata per omologazione diversa (capo tecnico → Acquisti),
//  materiale in ritardo (Acquisti), annullamento del cliente (rappresentante → titolare),
//  infortunio di prova (capo tecnico), certificato mancante (Acquisti), fattura contestata
//  (titolare → segreteria), tecnico malato (capo tecnico), caso non previsto (tecnico →
//  capo tecnico → ingegnere con «❓ Domande»). A2, A4, A7 su una seconda commessa «In corso»
//  dello stesso cliente (quella del giro è già chiusa), A5 su una terza appena nata.
// Esito per passo: PASSA / NON PASSA (con il motivo) / NON PROVATO (manca un passo prima);
// in <risultati>/esiti.json. Alla fine toglie i dati del cliente di prova
// (COLLAUDO_TIENI_DATI=1 per lasciarli e guardarli dal sito).
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node collaudo-primo-rilascio.spec.js
// Esito atteso: ultima riga «ESITO: TUTTO OK» (uscita 0). Verbale: docs/collaudo-primo-rilascio.md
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
const PDF_PROVA = '%PDF-1.4\n% PROVA F21.10 collaudo\n%%EOF\n';
// Storage finto con memoria: chi scarica un file riceve i byte caricati (per le impronte delle firme)
const FILE_CARICATI = new Map();
// righe di storage.objects (archivio finto) scritte dalla prova: tolte da pulisci()
const FILE_STORAGE_PROVA = [];
const CONF = Object.assign({}, leggiEnv(process.env.SMOKE_ENV_FILE || '.smoke-locale.env'), process.env);
const CHROME = CONF.SMOKE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-collaudo-primo-rilascio');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F21.10';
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
function avviaSito(cartella) {
  const SITO_DIR = cartella || SITO;
  return new Promise(ok => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/') p = '/index.html';
      const file = path.normalize(path.join(SITO_DIR, p));
      // Niente fuori dal sito e niente cartelle private (sql/, test/, .git)
      if (!file.startsWith(SITO_DIR + path.sep) || /^\/(sql|test|\.git|gestione-task|supabase)(\/|$)/.test(p) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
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
    // F21.2: le foto della checklist (link firmati) rispondono con una JPEG di prova
    // F21.5: i link firmati restituiscono sempre lo stesso PDF di prova (impronta nota)
    if (metodo === 'GET' && p.startsWith('/storage/v1/object/sign/')) {
      stato.fotoLette = (stato.fotoLette || 0) + 1;
      const chiave = decodeURIComponent(p.slice('/storage/v1/object/sign/'.length));
      return { status: 200, headers: Object.assign({ 'content-type': 'application/pdf' }, CORS), body: FILE_CARICATI.get(chiave) || PDF_PROVA };
    }

    // F21.4: scaricare un file (download di supabase-js) = un PDF di prova
    if (metodo === 'GET' && /^\/storage\/v1\/object\/(authenticated\/)?[^/]+\/.+/.test(p) && !/^\/storage\/v1\/object\/(sign|public|info|list)\//.test(p)) {
      stato.scaricati = (stato.scaricati || 0) + 1;
      const chiave = decodeURIComponent(p.replace(/^\/storage\/v1\/object\/(authenticated\/)?/, ''));
      return { status: 200, headers: Object.assign({ 'content-type': 'application/pdf' }, CORS), body: FILE_CARICATI.get(chiave) || PDF_PROVA };
    }
    // Locale: nessun file vero. I caricamenti riescono e si contano.
    const m = /^\/storage\/v1\/object\/(list|sign|public|authenticated|info)?\/?(.*)$/.exec(p);
    if (metodo === 'POST' && m && m[1] === 'list') return json(200, []);
    if (metodo === 'POST' && m && m[1] === 'sign') return json(200, m[2].includes('/') ? { signedURL: '/object/sign/' + m[2] + '?token=smoke' } : firmeInBloccoProva(m[2], req.postData()));
    if ((metodo === 'POST' || metodo === 'PUT') && m && !m[1]) {
      // finto storage: il file «c'è» per le funzioni del database (owner = chi carica)
      stato.caricamenti.push(m[2]);
      const c = verifica((h.authorization || '').replace(/^Bearer\s+/i, ''));
      const bucket = m[2].split('/')[0], nome = m[2].split('/').slice(1).join('/');
      psqlAdmin(`insert into storage.objects (bucket_id, name, owner_id, metadata) values ('${bucket}', '${nome.replace(/'/g, "''")}', '${c && c.sub}', '{"size":"1234","mimetype":"application/pdf"}')`);
      FILE_STORAGE_PROVA.push([bucket, nome]);
      return json(200, { Key: m[2], Id: crypto.randomUUID() });
    }
    if (metodo === 'DELETE') {
      const bucket = (/^\/storage\/v1\/object\/([^/]+)$/.exec(p) || [])[1];
      let nomi = [];
      try { nomi = JSON.parse(req.postData() || '{}').prefixes || []; } catch (e) { nomi = []; }
      if (bucket && nomi.length) {
        stato.rimossi.push(...nomi);
        psqlAdmin(`delete from storage.objects where bucket_id = '${bucket}' and name in (${nomi.map(n => "'" + String(n).replace(/'/g, "''") + "'").join(',')})`);
      }
      return json(200, []);
    }
    return json(400, { statusCode: '404', error: 'not_found', message: 'Object not found (smoke test locale)' });
  }
  // Edge Function: nessuna serve a questa prova (404)
  if (p.startsWith('/functions/v1')) {
    stato.funzioni.push(p);
    if (p === '/functions/v1/percorso' && stato.percorso) return json(200, stato.percorso);
    return json(404, { message: 'Function not found (smoke test locale)' });
  }
  return json(404, { message: 'smoke test: percorso non gestito ' + p });
}

async function preparaPagina(contesto, stato) {
  const page = await contesto.newPage();
  await page.setViewport({ width: stato.larghezza || LARGHEZZA, height: 900 });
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
  page.on('dialog', d => {
    stato.dialoghi.push(d.message());
    if (d.type() === 'confirm' && stato.rifiutaConfirm) return d.dismiss();
    if (d.type() === 'prompt' && stato.rispostaPrompt !== undefined) { const x = stato.rispostaPrompt; stato.rispostaPrompt = undefined; return d.accept(String(x)); }
    return d.accept(d.type() === 'prompt' ? (d.defaultValue() || ETICHETTA) : undefined);
  });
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
const SOLO = (CONF.SMOKE_SOLO_RUOLI || 'titolare').split(',').map(x => x.trim()).filter(Boolean);
const diProva = u => /(^|[^a-z])(prova|test|smoke)/i.test([u.nome, u.cognome, u.email].join(' '));

async function apriSito(browser, url, larghezza) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { larghezza: larghezza, dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], rimossi: [], funzioni: [], percorso: null, agitoCome: 0, agitoComeValori: new Set() };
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
function psql(sql) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', 'postgres', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}
const attendi = ms => new Promise(r => setTimeout(r, ms));


async function chiudi(s) { if (s.chiuso) return; s.chiuso = true; try { await s.contesto.close(); } catch (e) { /* già chiuso */ } }

// psql come supabase_admin solo per i dati di prova (inserimenti senza
// trigger: preventivi già accettati, come dall'editor SQL)
function psqlAdmin(sql) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}






// ── Collaudo del primo rilascio (F21.10) ─────────────────────────────────
const q = x => x === null || x === undefined ? 'null' : "'" + String(x).replace(/'/g, "''") + "'";
const uuid = () => crypto.randomUUID();
const id36 = t => (String(t).match(/[0-9a-f-]{36}/) || [''])[0];
const NOME_CLIENTE = ETICHETTA + ' Condominio Arno';
const TITOLO = ETICHETTA + ' porte REI scala B';

// Ogni passo: { id, ruolo, cosa, esito: PASSA | NON PASSA | NON PROVATO, motivo }
const ESITI = [];
const fatti = new Set();
async function passo(id, ruolo, cosa, serve, fn) {
  const manca = (serve || []).filter(x => !fatti.has(x));
  if (manca.length) {
    ESITI.push({ id, ruolo, cosa, esito: 'NON PROVATO', motivo: 'manca il passo ' + manca.join(', ') });
    console.log('--  ' + id + ' (' + ruolo + ') ' + cosa + ': NON PROVATO (manca ' + manca.join(', ') + ')');
    return false;
  }
  try {
    const motivo = await fn();
    ESITI.push({ id, ruolo, cosa, esito: 'PASSA', motivo: String(motivo || '') });
    fatti.add(id);
    console.log('OK  ' + id + ' (' + ruolo + ') ' + cosa + ': ' + String(motivo || '').slice(0, 400));
    return true;
  } catch (e) {
    ESITI.push({ id, ruolo, cosa, esito: 'NON PASSA', motivo: String(e && e.message || e).slice(0, 600) });
    console.log('KO  ' + id + ' (' + ruolo + ') ' + cosa + ': ' + String(e && e.message || e).slice(0, 600));
    return false;
  }
}
function deve(cond, msg) { if (!cond) throw new Error(msg); }

(async () => {
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  for (const f of ['documenti_finali_attiva', 'fattura_finale_saldo_attiva', 'cambia_stato_commessa', 'registra_fermo_cantiere', 'registra_lavoro_extra', 'segna_fattura_contestata']) {
    if (psql(`select count(*) from pg_proc where proname = ${q(f)}`) === '0') fermati('manca ' + f + ' sulla copia: serve un database uguale alla produzione (fino a sql/355)');
  }
  const con356 = psql("select count(*) from pg_proc where proname = 'revisioni_documento_finale_attiva'") === '1';
  console.log('Collaudo F21.10 sul database ' + CONF.SMOKE_DB_NAME + (con356 ? ' (CON sql/356)' : ' (senza sql/356, come la produzione)'));
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), seg = primo('segreteria'), com = primo('commerciale'), ct = primo('capo_tecnico'), rap = primo('rappresentante'), ing = primo('ingegnere');
  const tecnici = utenti.filter(u => u.ruolo === 'tecnico').sort((a, b) => String(a.id).localeCompare(String(b.id)));
  if (!tit || !seg || !com || !ct || !rap || !ing || tecnici.length < 2) fermati('servono titolare, segreteria, commerciale, capo tecnico, rappresentante, ingegnere e due tecnici attivi');
  const [tec1, tec2] = tecnici;
  const oggi = psql("select (now() at time zone 'Europe/Rome')::date");
  const avvio = psql('select now()::text');
  const ID = { cli: null, prog: null, prev: null, comm: null, pf: null, ordine: null, giorno: null, pos: null, prev2: null, comm2: null, fin: null, ple: null };

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  // Storage finto con memoria: i byte caricati dal sito tornano uguali a chi li scarica
  const entra = async (u, larghezza) => {
    const s = await apriSito(browser, url, larghezza);
    sessioni.push(s);
    await s.page.exposeFunction('__salvaFileProva', (chiave, b64) => { FILE_CARICATI.set(chiave, Buffer.from(b64, 'base64')); return true; });
    await login(s, u);
    await s.page.evaluate(() => {
      window.__toast = []; const t = window.toast; window.toast = function(m, k) { window.__toast.push((k || '') + ': ' + m); return t.apply(this, arguments); };
      const da = db.storage.from.bind(db.storage);
      db.storage.from = function(bucket) {
        const api = da(bucket); const su = api.upload.bind(api);
        api.upload = async function(percorso, corpo, opz) {
          try {
            const b = new Uint8Array(await new Response(corpo).arrayBuffer()); let x = '';
            for (let i = 0; i < b.length; i += 8192) x += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
            await window.__salvaFileProva(bucket + '/' + percorso, btoa(x));
          } catch (e) { /* solo per la prova */ }
          return su(percorso, corpo, opz);
        };
        return api;
      };
    });
    return s;
  };
  const messaggi = s => s.page.evaluate(() => (window.__toast || []).splice(0));
  const errori = async s => (await messaggi(s)).filter(m => /^err/.test(m));
  const apriCommessa = async (s, id) => { await s.page.evaluate(async x => { await openCommessaDetail(x); }, id); await attendiQuiete(s.stato, 3000); };
  const testoDi = (s, sel) => s.page.evaluate(x => { const e = document.querySelector(x); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
  const toccaAMe = async s => { await s.page.evaluate(async () => { if (typeof caricaToccaAMe === 'function') await caricaToccaAMe(); else if (typeof loadDash === 'function') await loadDash(); }).catch(() => {}); await attendiQuiete(s.stato, 2500); return s.page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); };
  const rpc = (s, nome, arg) => s.page.evaluate(async (n, a) => { const r = await db.rpc(n, a); return r.error ? { errore: (r.error.code || '') + ' ' + r.error.message } : { data: r.data }; }, nome, arg);
  const statoC = id => psql(`select stato from public.commesse where id = ${q(id)}`);
  const chiudiS = async s => { if (s.stato.erroriJs.length) console.log('    errori JavaScript (' + s.ruolo + '): ' + s.stato.erroriJs.join(' | ')); await chiudi(s); };

  try {
    // ════════ GIRO COMPLETO ════════
    // G1 rappresentante: cliente, progetto, rilievo porte REI con 2 posizioni, invio
    await passo('G1', 'rappresentante', 'Rilievo porte: cliente, progetto tecnico, scheda Porte e portoni REI con 2 posizioni, invio', [], async () => {
      const s = await entra(rap); s.ruolo = 'rappresentante';
      await s.page.evaluate(() => gotoPage('clienti')); await attendiQuiete(s.stato);
      const c = await s.page.evaluate(async nome => {
        openNewCli();
        ge('mc1').value = nome; ge('mc3').value = 'Collaudo';
        if (ge('mc4')) ge('mc4').value = 'Amministratore prova'; if (ge('mc5')) ge('mc5').value = '050 000000';
        if (ge('mc9')) ge('mc9').value = 'Cliente del collaudo F21.10';
        if (ge('ns-cit')) { if (ge('ns-nome')) ge('ns-nome').value = 'Scala B'; ge('ns-via').value = 'Via Arno 10'; ge('ns-cit').value = 'Pisa'; if (ge('ns-prov')) ge('ns-prov').value = 'PI'; }
        await saveCli();
        const { data } = await db.from('clienti').select('id,rappresentante_id').eq('ragione_sociale', nome).limit(1);
        return data && data[0];
      }, NOME_CLIENTE);
      await attendiQuiete(s.stato);
      deve(c && c.id, 'cliente non salvato: ' + JSON.stringify(await messaggi(s)));
      ID.cli = c.id;
      await s.page.evaluate(async id => { await openClienteDetail(id); }, ID.cli); await attendiQuiete(s.stato);
      await s.page.evaluate(async () => { await apriNuovoProgetto(); }); await attendiQuiete(s.stato);
      await s.page.evaluate(t => {
        ge('mp-titolo').value = t;
        const sel = ge('mp-tipologia'); sel.value = [...sel.options].find(o => o.value).value;
        ge('mp-descrizione').value = 'Fornitura e posa di 2 porte REI 60 nella scala B (collaudo F21.10).';
      }, TITOLO);
      const pdf = path.join(CARTELLA_OUT, 'rilievo-prova.pdf');
      fs.writeFileSync(pdf, PDF_PROVA);
      const input = await s.page.$('#mp-file'); await input.uploadFile(pdf);
      await s.page.evaluate(() => ge('mp-file').dispatchEvent(new Event('change', { bubbles: true })));
      const p = await s.page.evaluate(async t => {
        const tm = setInterval(() => { const m = document.getElementById('m-progetto-doppione'); if (m && m.classList.contains('on')) { ge('pdp-motivo').value = 'Collaudo F21.10'; ge('pdp-crea').click(); } }, 100);
        try { await salvaProgetto(); } finally { clearInterval(tm); }
        const { data } = await db.from('progetti_tecnici').select('id,stato').eq('titolo', t).limit(1);
        return data && data[0];
      }, TITOLO);
      await attendiQuiete(s.stato);
      deve(p && p.id, 'progetto non salvato: ' + JSON.stringify(await messaggi(s)));
      ID.prog = p.id;
      // rilievo: scheda porte REI (come «💾 Salva scheda» del motore) e due posizioni P-01, P-02
      const r = await s.page.evaluate(async (pid) => {
        const sc = await db.from('progetti_tecnici_schede').insert({ progetto_tecnico_id: pid, famiglia: 'porte_rei', numero: 1, compilato_da: ME.id,
          dati: { nome_scheda: 'Scala B', tipo_richiesta: 'definitiva', intervento: 'fornitura_e_posa', rei: 'rei_60', tipo_anta: 'battente_singolo', quantita: 2, larghezza: 90, altezza: 210 } }).select('id').single();
        if (sc.error) return { errore: 'scheda: ' + sc.error.message };
        const po = await db.from('progetti_tecnici_posizioni').insert([
          { progetto_tecnico_id: pid, scheda_id: sc.data.id, numero: 1, ubicazione: 'Scala B piano terra', quantita: 1, dati: { larghezza: 90, altezza: 210 } },
          { progetto_tecnico_id: pid, scheda_id: sc.data.id, numero: 2, ubicazione: 'Scala B piano primo', quantita: 1, dati: { larghezza: 90, altezza: 210 } }]);
        if (po.error) return { errore: 'posizioni: ' + po.error.message };
        await inviaProgettoAlCommerciale(pid);
        const { data } = await db.from('progetti_tecnici').select('stato').eq('id', pid).single();
        return { stato: data && data.stato };
      }, ID.prog);
      await attendiQuiete(s.stato);
      deve(!r.errore, r.errore);
      deve(['inviato_a_commerciale', 'in_verifica_tecnica'].includes(r.stato), 'progetto non inviato: stato ' + r.stato + ' ' + JSON.stringify(await messaggi(s)));
      const err = await errori(s); deve(!err.length, 'messaggi di errore: ' + err.join(' / '));
      await chiudiS(s);
      return 'cliente, progetto con allegato, scheda porte REI (2 porte REI 60 90×210) con P-01 e P-02, progetto ' + (r.stato === 'inviato_a_commerciale' ? 'inviato ad Acquisti' : 'all\'ingegnere (smistamento)');
    });

    // G2 Acquisti: vede il progetto, preventivo con voci, fornitore scelto, PDF e invio
    await passo('G2', 'commerciale', 'Preventivo: dal progetto ricevuto, voci, offerta del fornitore scelta, PDF al cliente inviato al rappresentante', ['G1'], async () => {
      const s = await entra(com); s.ruolo = 'commerciale';
      await s.page.evaluate(() => gotoPage('progetti-da-preventivare')); await attendiQuiete(s.stato, 2000);
      const vede = await s.page.evaluate(t => document.body.innerText.includes(t), TITOLO);
      deve(vede, 'Acquisti non vede il progetto in «Da preventivare»');
      await s.page.evaluate(async id => { await avviaPreventivo(id); }, ID.prog); await attendiQuiete(s.stato, 1500);
      const prev = psql(`select id from public.preventivi where progetto_tecnico_id = ${q(ID.prog)} order by creato_il desc limit 1`);
      deve(prev, 'preventivo non creato: ' + JSON.stringify(await messaggi(s)));
      ID.prev = prev;
      const forn = psql("select f.id || '|' || t.id from public.fornitori f join public.fornitore_tipologie t on t.fornitore_id = f.id order by f.creato_il nulls last limit 1");
      const r = await s.page.evaluate(async (id, forn) => {
        await openPreventivoDetail(id);
        if (currentPreventivoId !== id) return { errore: 'scheda del preventivo non aperta' };
        aggiungiVocePreventivo();
        let x = vociPreventivoDati[vociPreventivoDati.length - 1];
        x.descrizione = 'Fornitura e posa porta REI 60 battente singolo 90×210 (P-01, P-02)'; x.quantita = 2; x.costo_unitario = 600; x.prezzo_unitario = 1150;
        aggiungiVocePreventivo();
        x = vociPreventivoDati[vociPreventivoDati.length - 1];
        x.descrizione = 'Noleggio PLE 12 m per la posa in quota'; x.quantita = 1; x.costo_unitario = 120; x.prezzo_unitario = 250;
        if (!(await salvaVociPreventivo())) return { errore: 'voci non salvate' };
        // offerta del fornitore scelta (come «Aggiungi fornitore» e «Scelto per il preventivo»)
        let pf = null;
        if (forn) {
          const [fid, tid] = forn.split('|');
          const t = await db.from('fornitore_tipologie').select('tipologia').eq('id', tid).single();
          const ins = await db.from('preventivi_fornitori').insert({ preventivo_id: id, fornitore_id: fid, fornitore_tipologia_id: tid, tipologia: t.data && t.data.tipologia, stato: 'da_contattare' }).select('id').single();
          if (ins.error) return { errore: 'fornitore: ' + ins.error.message };
          const up = await db.from('preventivi_fornitori').update({ stato: 'selezionato', prezzo_offerto: 1200, tempi_consegna_proposti: '10 giorni lavorativi', aggiornato_il: new Date().toISOString() }).eq('id', ins.data.id);
          if (up.error) return { errore: 'offerta scelta: ' + up.error.message };
          pf = ins.data.id;
        }
        await generaPreventivoClientePDF();
        await new Promise(r => setTimeout(r, 1500));
        await inviaPdfClienteATitolareERappresentante();
        const { data } = await db.from('preventivi').select('stato,numero,totale_imponibile,preventivo_cliente_pdf_path').eq('id', id).single();
        return { pf, p: data };
      }, ID.prev, forn);
      await attendiQuiete(s.stato, 1500);
      deve(!r.errore, r.errore);
      ID.pf = r.pf;
      deve(r.p && r.p.preventivo_cliente_pdf_path, 'PDF del cliente non salvato: ' + JSON.stringify(await messaggi(s)));
      deve(r.p.stato === 'inviato_a_rappresentante', 'preventivo non inviato: stato ' + (r.p && r.p.stato) + ' ' + JSON.stringify(await messaggi(s)) + ' dialoghi ' + JSON.stringify(s.stato.dialoghi.slice(-3)));
      ID.numero = r.p.numero;
      await chiudiS(s);
      return 'preventivo n. ' + r.p.numero + ' da ' + euroTxt(r.p.totale_imponibile) + ' (porte REI + noleggio PLE), offerta del fornitore scelta' + (ID.pf ? '' : ' (nessun fornitore nel database: saltata)') + ', PDF del cliente generato e inviato a titolare e rappresentante';
    });

    // G3 rappresentante: lo vede e registra l'accettazione con l'anticipo del 30%
    await passo('G3', 'rappresentante', 'Accettazione del cliente con allegato firmato e anticipo del 30%', ['G2'], async () => {
      const s = await entra(rap); s.ruolo = 'rappresentante';
      const vede = await s.page.evaluate(async id => { const r = await db.from('preventivi').select('id').eq('id', id); return (r.data || []).length; }, ID.prev);
      deve(vede === 1, 'il rappresentante non vede il preventivo');
      await s.page.evaluate(async (id, n) => { await apriEsitoPreventivo(id, 'accettato', n); }, ID.prev, ID.numero); await attendiQuiete(s.stato, 1500);
      const firmato = path.join(CARTELLA_OUT, 'preventivo-firmato.pdf');
      fs.writeFileSync(firmato, PDF_PROVA);
      const inp = await s.page.$('#mep-allegato'); await inp.uploadFile(firmato);
      await s.page.evaluate(() => {
        ge('mep-allegato').dispatchEvent(new Event('change', { bubbles: true }));
        const si = document.querySelector('input[name="mep-anticipo"][value="si"]'); if (si) si.checked = true;
        ge('mep-anticipo-tipo').value = 'percentuale'; ge('mep-anticipo-valore').value = '30';
        aggiornaAnticipoEsitoPreventivo();
      });
      await s.page.evaluate(async () => { await salvaEsitoPreventivo(); }); await attendiQuiete(s.stato, 2000);
      const st = psql(`select stato || '|' || coalesce(anticipo_valore::text, '-') from public.preventivi where id = ${q(ID.prev)}`);
      deve(st.startsWith('in_attesa_anticipo|30'), 'stato dopo l\'accettazione: ' + st + ' ' + JSON.stringify(await messaggi(s)));
      await chiudiS(s);
      return 'preventivo «in attesa dell\'anticipo» (30%), allegato caricato';
    });

    // G4 segreteria: «Anticipi da fatturare», fattura d'anticipo, accredito → nasce la commessa
    await passo('G4', 'segreteria', 'Anticipo: fattura d\'anticipo e accredito verificato, nasce la commessa; dati di fatturazione del cliente completati', ['G3'], async () => {
      const s = await entra(seg); s.ruolo = 'segreteria';
      const lista = await s.page.evaluate(async () => { if (typeof loadAnticipiDaFatturare === 'function') await loadAnticipiDaFatturare(); return document.body.innerText; });
      deve(lista.includes(NOME_CLIENTE) || lista.includes(String(ID.numero)), 'la segreteria non vede il preventivo in «Anticipi da fatturare»');
      await s.page.evaluate(async id => { await apriAnticipoSegreteria(id, 'fattura'); }, ID.prev); await attendiQuiete(s.stato, 1200);
      await s.page.evaluate(d => { ge('mas-fattura-numero').value = 'F2110-ANT'; ge('mas-fattura-data').value = d; if (!ge('mas-fattura-importo').value) ge('mas-fattura-importo').value = ge('mas-fattura-importo').dataset.atteso || '780'; aggiornaBottoneAnticipoSegreteria(); }, oggi);
      await s.page.evaluate(async () => { await salvaAnticipoSegreteria(); }); await attendiQuiete(s.stato, 1500);
      await s.page.evaluate(async id => { await apriAnticipoSegreteria(id, 'accredito'); }, ID.prev); await attendiQuiete(s.stato, 1200);
      await s.page.evaluate(d => { ge('mas-accredito-data').value = d; ge('mas-accredito-conferma').checked = true; aggiornaBottoneAnticipoSegreteria(); }, oggi);
      await s.page.evaluate(async () => { await salvaAnticipoSegreteria(); }); await attendiQuiete(s.stato, 2000);
      const st = psql(`select p.stato || '|' || coalesce(c.id::text, '-') || '|' || coalesce(c.stato, '-') || '|' || coalesce(c.codice, '-') from public.preventivi p left join public.commesse c on c.preventivo_id = p.id where p.id = ${q(ID.prev)}`);
      const [sp, cid, sc, cod] = st.split('|');
      deve(sp === 'accettato' && cid !== '-', 'dopo l\'accredito: ' + st + ' ' + JSON.stringify(await messaggi(s)));
      ID.comm = cid; ID.codice = cod;
      // «✏️ Completa» i dati di fatturazione del cliente quando parte la commessa (P.IVA, CF, indirizzo, SDI, PEC, pagamento)
      await s.page.evaluate(id => apriClienteSegreteria(id, true), ID.cli); await attendiQuiete(s.stato, 1500);
      await s.page.evaluate(() => {
        ge('mc2').value = '01234567892'; if (ge('mc2b')) ge('mc2b').value = '01234567892';
        ge('mf2').value = 'Via Arno 10'; ge('mf3').value = '56100'; ge('mf4').value = 'Pisa'; ge('mf5').value = 'PI';
        ge('mf6').value = 'ABC1234'; ge('mf7').value = 'condominio.arno@pec.prova.it'; if (ge('mf8') && ge('mf8').options[1]) ge('mf8').value = ge('mf8').options[1].value;
      });
      await s.page.evaluate(async () => { await saveCli(); }); await attendiQuiete(s.stato, 1500);
      const fisc = psql(`select coalesce(piva, '-') || '|' || coalesce(codice_sdi, '-') from public.clienti where id = ${q(ID.cli)}`);
      deve(fisc === '01234567892|ABC1234', 'dati di fatturazione del cliente non salvati: ' + fisc + ' ' + JSON.stringify(await messaggi(s)));
      await chiudiS(s);
      return 'fattura d\'anticipo F2110-ANT e accredito registrati; preventivo accettato; commessa ' + cod + ' nata in stato «' + sc + '»; dati di fatturazione del cliente completati';
    });

    // G5 commessa: la vedono capo tecnico e Acquisti, il rappresentante segna «Materiali ordinati» dopo l'ordine
    await passo('G5', 'capo_tecnico', 'Commessa: il capo tecnico la vede e la apre', ['G4'], async () => {
      const s = await entra(ct); s.ruolo = 'capo_tecnico';
      await apriCommessa(s, ID.comm);
      const t = await s.page.evaluate(() => document.body.innerText);
      deve(t.includes(ID.codice) || t.includes(NOME_CLIENTE), 'scheda della commessa non aperta');
      await chiudiS(s);
      return 'commessa ' + ID.codice + ' aperta dal capo tecnico';
    });

    // G6 Acquisti: ordine al fornitore dall'offerta scelta; rappresentante: materiali ordinati; capo tecnico: presa in carico
    await passo('G6', 'commerciale', 'Ordine al fornitore dall\'offerta scelta, poi «Materiali ordinati» (rappresentante) e «Presa in carico» (capo tecnico)', ['G4'], async () => {
      deve(ID.pf, 'nessuna offerta di fornitore scelta (G2)');
      const s = await entra(com); s.ruolo = 'commerciale';
      const voce = psql(`select id from public.preventivi_voci where preventivo_id = ${q(ID.prev)} and descrizione like 'Fornitura e posa porta REI%' limit 1`);
      const r = await rpc(s, 'crea_ordine_fornitore', { p_commessa_id: ID.comm, p_preventivo_fornitore_id: ID.pf, p_data_ordine: oggi, p_arrivo_previsto: oggi,
        p_voci: [{ descrizione: 'Porta REI 60 battente singolo 90×210', unita_misura: 'pz', quantita: 2, prezzo_unitario: 600, preventivo_voce_id: voce || null }], p_luogo_consegna: 'Cantiere', p_note: ETICHETTA });
      deve(!r.errore, 'ordine: ' + r.errore);
      ID.ordine = r.data;
      await chiudiS(s);
      const r2 = await entra(rap); r2.ruolo = 'rappresentante';
      const a = await rpc(r2, 'cambia_stato_commessa', { p_commessa_id: ID.comm, p_stato: 'materiali_ordinati', p_nota: null });
      await chiudiS(r2);
      deve(!a.errore, 'materiali ordinati: ' + a.errore);
      const c = await entra(ct); c.ruolo = 'capo_tecnico';
      const b = await rpc(c, 'cambia_stato_commessa', { p_commessa_id: ID.comm, p_stato: 'in_preparazione', p_nota: null });
      await chiudiS(c);
      deve(!b.errore, 'presa in carico: ' + b.errore);
      return 'ordine creato (2 porte, arrivo oggi); commessa «' + statoC(ID.comm) + '»';
    });

    // G7 capo tecnico: squadra del giorno con il controllo dei corsi (PLE richiesto dal preventivo)
    await passo('G7', 'capo_tecnico', 'Squadra con controllo corsi: il tecnico senza PLE è segnalato, si sceglie quello con il PLE', ['G6'], async () => {
      // dato di partenza: il secondo tecnico ha il patentino PLE valido (come lo carica la segreteria)
      ID.ple = id36(psqlAdmin(`insert into public.documenti_team_subappalti (utente_id, tipo, data_rilascio, data_scadenza, nota) values (${q(tec2.id)}, 'ple', current_date - 10, current_date + 900, ${q(ETICHETTA)}) returning id`));
      const s = await entra(ct); s.ruolo = 'capo_tecnico';
      await apriCommessa(s, ID.comm);
      await s.page.evaluate(() => apriGiornoSquadra()); await attendiQuiete(s.stato, 2000);
      await s.page.evaluate(ids => { ids.forEach(id => { const i = document.querySelector('#sqg-dipendenti input[value="' + id + '"]'); if (i) i.checked = true; }); aggiornaRiepilogoAvvisiSquadra(); }, [tec1.id, tec2.id]);
      await attendi(600);
      const v = await s.page.evaluate(ids => {
        const t = id => { const i = document.querySelector('#sqg-dipendenti input[value="' + id + '"]'); const el = i && i.closest('.sq-scelta'); return el ? el.innerText : ''; };
        return { t1: t(ids[0]), t2: t(ids[1]), corsi: (document.querySelector('[data-corsi-richiesti]') || {}).innerText || '' };
      }, [tec1.id, tec2.id]);
      deve(/PLE/.test(v.corsi), 'corsi richiesti non mostrati: ' + v.corsi);
      deve(/manca .*PLE/.test(v.t1), 'tecnico senza PLE senza avviso: ' + v.t1);
      deve(!/manca .*PLE/.test(v.t2), 'tecnico con PLE segnalato: ' + v.t2);
      // si tiene solo il tecnico con il PLE, giorno di oggi
      await s.page.evaluate((id1, d) => { const i = document.querySelector('#sqg-dipendenti input[value="' + id1 + '"]'); if (i) i.checked = false; aggiornaRiepilogoAvvisiSquadra(); ge('sqg-dal').value = d; ge('sqg-al').value = ''; }, tec1.id, oggi);
      await s.page.evaluate(async () => { await salvaGiornoSquadra(); }); await attendiQuiete(s.stato, 2500);
      ID.giorno = psql(`select g.id from public.commesse_squadra_giorni g join public.commesse_squadra_persone p on p.giorno_id = g.id where g.commessa_id = ${q(ID.comm)} and g.data = ${q(oggi)} and p.utente_id = ${q(tec2.id)} limit 1`);
      deve(ID.giorno, 'squadra di oggi non salvata: ' + JSON.stringify(await messaggi(s)));
      // caposquadra del giorno (riquadro «👷 Squadra e mezzi del giorno»): scrive il giornale dal telefono
      const cs = await rpc(s, 'imposta_caposquadra_giorno', { p_giorno_id: ID.giorno, p_utente_id: tec2.id });
      deve(!cs.errore, 'caposquadra: ' + cs.errore);
      await chiudiS(s);
      return 'corsi richiesti «' + v.corsi.replace(/\s+/g, ' ').slice(0, 80) + '»; tecnico senza PLE «manca … PLE»; squadra di oggi con il tecnico abilitato';
    });

    // G8 POS: segreteria genera, titolare approva, segreteria carica il firmato e lo invia
    await passo('G8', 'segreteria', 'POS: generato (segreteria), approvato (titolare), firmato caricato e inviato al coordinatore', ['G7'], async () => {
      psqlAdmin(`insert into public.commesse_faldone_persone (commessa_id, utente_id) select ${q(ID.comm)}, ${q(tec2.id)} where not exists (select 1 from public.commesse_faldone_persone where commessa_id = ${q(ID.comm)} and utente_id = ${q(tec2.id)})`);
      const s = await entra(seg); s.ruolo = 'segreteria';
      await apriCommessa(s, ID.comm);
      await s.page.evaluate(async () => { await apriGeneraPosCommessa(); }); await attendiQuiete(s.stato, 3000);
      const riepPos = await s.page.evaluate(() => (document.body.innerText.match(/(\d+) person[ae],/) || ['', '?'])[1]);
      deve(riepPos !== '?' && Number(riepPos) >= 1, 'il POS non trova il personale del faldone (persone: ' + riepPos + ')');
      await s.page.evaluate(async () => { await generaPosCommessa(); }); await attendiQuiete(s.stato, 3000);
      ID.pos = psql(`select id || '|' || documento_id from public.pos_commessa where commessa_id = ${q(ID.comm)} order by revisione desc limit 1`);
      deve(ID.pos, 'POS non generato: ' + JSON.stringify(await messaggi(s)));
      await chiudiS(s);
      const [posId, docId] = ID.pos.split('|');
      const t = await entra(tit); t.ruolo = 'titolare';
      await apriCommessa(t, ID.comm);
      await t.page.evaluate(async () => { const p = document.querySelector('[data-firma-tipo="pos"]'); await approvaDocumentoFirma(p); }); await attendiQuiete(t.stato, 2000);
      const app = psql(`select coalesce(max(stato), '-') from public.documenti_firme where documento_id = ${q(docId)}`);
      deve(app === 'approvato', 'POS non approvato dal titolare: ' + app + ' ' + JSON.stringify(await messaggi(t)));
      await chiudiS(t);
      const s2 = await entra(seg); s2.ruolo = 'segreteria';
      await apriCommessa(s2, ID.comm);
      const firma = await s2.page.evaluate(async () => {
        const posto = document.querySelector('[data-firma-tipo="pos"]'); if (!posto) return 'manca il posto della firma';
        const f = FIRME_DOCUMENTI[posto.dataset.firmaDoc]; if (!f) return 'firma non caricata';
        const orig = await bytesDocumentoCommessa(posto.dataset.firmaPath);
        const firmato = new Uint8Array(orig.length + 24); firmato.set(orig); firmato.set(new TextEncoder().encode('/Sig firma PAdES di prova'.slice(0, 24)), orig.length);
        const input = posto.querySelector('input[type=file]'); if (!input) return 'manca «Carica il firmato»';
        const dt = new DataTransfer(); dt.items.add(new File([firmato], 'POS_firmato.pdf', { type: 'application/pdf' })); input.files = dt.files;
        await caricaFirmatoDocumento(input);
        return '';
      });
      await attendiQuiete(s2.stato, 2000);
      deve(!firma, firma);
      const fs2 = psql(`select coalesce(max(stato), '-') from public.documenti_firme where documento_id = ${q(docId)}`);
      deve(fs2 === 'firmato', 'POS non firmato: ' + fs2 + ' ' + JSON.stringify(await messaggi(s2)));
      await s2.page.evaluate(id => apriInvioPosCommessa(id), posId); await attendiQuiete(s2.stato, 800);
      await s2.page.evaluate(() => { ge('mpi-dest').value = ge('mpi-dest').options ? ([...ge('mpi-dest').options].find(o => o.value) || {}).value : 'cse'; ge('mpi-mezzo').value = 'pec'; ge('mpi-nota').value = 'PEC al coordinatore (collaudo)'; });
      await s2.page.evaluate(async id => { await salvaInvioPosCommessa(id); }, posId); await attendiQuiete(s2.stato, 1500);
      const inv = psql(`select count(*) from public.pos_commessa where id = ${q(posId)} and inviato_il is not null`);
      deve(inv === '1', 'invio del POS non registrato: ' + JSON.stringify(await messaggi(s2)));
      await chiudiS(s2);
      return 'POS rev. 0 generato nel faldone con ' + riepPos + ' persona del faldone, approvato dal titolare, firmato (PAdES) caricato, inviato via PEC';
    });

    // G9 cantiere: faldone consegnato e commessa pronta (segreteria), in corso (capo tecnico), arrivo e DoP (Acquisti),
    //    checklist di posa e giornale (tecnico), fine lavori (capo tecnico)
    await passo('G9', 'segreteria', 'Faldone: date dei lavori, documenti del personale, voci spuntate, faldone consegnato e commessa «Pronta»', ['G8'], async () => {
      // dati di partenza del personale (li carica la segreteria in Team): formazione e idoneità del tecnico in squadra
      psqlAdmin(`insert into public.documenti_team_subappalti (utente_id, tipo, data_rilascio, data_scadenza, nota) values
        (${q(tec2.id)}, 'formazione_lavoratori', current_date - 30, current_date + 1500, ${q(ETICHETTA)}),
        (${q(tec2.id)}, 'idoneita_sanitaria', current_date - 30, current_date + 300, ${q(ETICHETTA)})`);
      const s = await entra(seg); s.ruolo = 'segreteria';
      const fine = psql("select (current_date + 5)::text");
      const d = await rpc(s, 'imposta_date_commessa', { p_commessa_id: ID.comm, p_data_inizio: oggi, p_data_fine_prevista: fine });
      deve(!d.errore, 'date dei lavori: ' + d.errore);
      const voci = psql(`select string_agg(id::text || '|' || descrizione, '~' order by ordine) from public.commesse_faldone_voci where commessa_id = ${q(ID.comm)}`).split('~').filter(Boolean);
      for (const x of voci) {
        const [vid, descr] = x.split('|');
        const st = /PSC|Autorizzazioni/.test(descr) ? 'non_necessaria' : 'fatta';
        const r = await rpc(s, 'imposta_stato_voce_faldone', { p_voce_id: vid, p_stato: st });
        deve(!r.errore, 'voce del faldone «' + descr + '»: ' + r.errore);
      }
      const f = await rpc(s, 'consegna_faldone_commessa', { p_commessa_id: ID.comm, p_nota: ETICHETTA });
      // la consegna del faldone porta già la commessa a «Pronta» (sql/33); se no la segna la segreteria
      const p = f.errore || statoC(ID.comm) === 'pronta' ? {} : await rpc(s, 'cambia_stato_commessa', { p_commessa_id: ID.comm, p_stato: 'pronta', p_nota: null });
      await chiudiS(s);
      deve(!f.errore, 'faldone non consegnato: ' + f.errore);
      deve(!p.errore && statoC(ID.comm) === 'pronta', 'commessa non pronta: ' + (p.errore || statoC(ID.comm)));
      return 'date dei lavori, ' + voci.length + ' voci del faldone, faldone consegnato, commessa «' + statoC(ID.comm) + '»';
    });

    await passo('G10', 'tecnico', 'Cantiere: materiale arrivato con DoP, in corso, checklist di posa delle 2 porte, giornale, fine lavori', ['G9'], async () => {
      const a = await entra(com); a.ruolo = 'commerciale';
      const conf = await rpc(a, 'cambia_stato_ordine_fornitore', { p_ordine_id: ID.ordine, p_stato: 'confermato', p_data: oggi, p_nota: 'Conferma del fornitore' });
      deve(!conf.errore, 'conferma del fornitore: ' + conf.errore);
      const arr = await rpc(a, 'cambia_stato_ordine_fornitore', { p_ordine_id: ID.ordine, p_stato: 'arrivato', p_data: oggi, p_nota: null });
      await chiudiS(a);
      deve(!arr.errore, 'ordine non segnato arrivato: ' + arr.errore);
      const c = await entra(ct); c.ruolo = 'capo_tecnico';
      const ic = await rpc(c, 'cambia_stato_commessa', { p_commessa_id: ID.comm, p_stato: 'in_corso', p_nota: null });
      deve(!ic.errore, 'commessa non in corso: ' + ic.errore);
      // DoP e lotto delle righe arrivate (capo tecnico, js/110)
      const righe = psql(`select string_agg(v.id::text, ',') from public.ordini_fornitori_voci v where v.ordine_id = ${q(ID.ordine)}`).split(',').filter(Boolean);
      for (const v of righe) {
        const d = await c.page.evaluate(async (cc, vid) => {
          const pp = cc + '/certificati/' + Date.now() + '_dop_DoP_porta_REI.pdf';
          const up = await db.storage.from('commesse-documenti').upload(pp, new Blob([new TextEncoder().encode('%PDF-1.4 DoP porta REI 60 %%EOF')], { type: 'application/pdf' }), { upsert: false, contentType: 'application/pdf' });
          if (up.error) return 'DoP non caricata: ' + up.error.message;
          const reg = await db.rpc('registra_documento_commessa', { p_commessa_id: cc, p_cartella: 'certificati', p_storage_path: pp, p_nome_file: 'DoP_porta_REI.pdf', p_nota: 'DoP (collaudo)' });
          if (reg.error) return 'DoP non registrata: ' + reg.error.message;
          const x = await db.rpc('registra_documenti_voce_ordine', { p_voce_id: vid, p_lotto: 'LOTTO-F2110', p_documento_id: reg.data, p_omologazione_diversa: false, p_nota: null });
          return x.error ? 'lotto e DoP: ' + x.error.code + ' ' + x.error.message : '';
        }, ID.comm, v);
        deve(!d, d);
      }
      await chiudiS(c);
      const t = await entra(tec2, 390); t.ruolo = 'tecnico';
      const punti = psql("select string_agg(k.id::text || ':' || k.foto_di_posa::text, ',' order by k.ordine) from public.lavorazioni_checklist k join public.lavorazioni l on l.id = k.lavorazione_id where l.codice = 'porte_rei' and k.attivo").split(',');
      const pos = psql(`select string_agg(id::text, ',' order by numero) from public.progetti_tecnici_posizioni where progetto_tecnico_id = ${q(ID.prog)}`).split(',');
      for (const pid of pos) {
        for (const kk of punti) {
          const [k, foto] = kk.split(':');
          let r;
          if (foto === 'true') {
            const percorso = ID.comm + '/cantiere/posa_' + Date.now() + '_' + k + '.jpg';
            r = await t.page.evaluate(async (pp, cc, posz, kid) => {
              const up = await db.storage.from('commesse-documenti').upload(pp, new Blob([new Uint8Array([255, 216, 255, 217])], { type: 'image/jpeg' }), { upsert: false, contentType: 'image/jpeg' });
              if (up.error) return { errore: up.error.message };
              const x = await db.rpc('registra_foto_posa', { p_commessa_id: cc, p_posizione_id: posz, p_punto_id: Number(kid), p_storage_path: pp, p_nome_file: 'foto.jpg' });
              return x.error ? { errore: x.error.code + ' ' + x.error.message } : {};
            }, percorso, ID.comm, pid, k);
          } else r = await rpc(t, 'segna_punto_posa', { p_commessa_id: ID.comm, p_posizione_id: pid, p_punto_id: Number(k), p_esito: 'fatto' });
          deve(!r.errore, 'checklist di posa, punto ' + k + ': ' + r.errore);
        }
      }
      const posate = psql(`select count(*) filter (where (e->>'posata')::boolean) || '/' || count(*) from jsonb_array_elements(public.posa_dati(${q(ID.comm)})->'posizioni') e`);
      deve(posate === '2/2', 'posizioni posate: ' + posate);
      const g = await rpc(t, 'salva_giornale_caposquadra', { p_giorno_id: ID.giorno, p_lavori_fatti: 'Posate P-01 e P-02, sigillature fatte', p_note: ETICHETTA, p_ore: [] });
      deve(!g.errore, 'giornale: ' + g.errore);
      await chiudiS(t);
      const c2 = await entra(ct); c2.ruolo = 'capo_tecnico';
      const fl = await rpc(c2, 'segna_fine_lavori', { p_commessa_id: ID.comm, p_motivo_non_posate: null, p_causa_ritardo: null, p_causa_testo: null, p_nota: ETICHETTA });
      await chiudiS(c2);
      deve(!fl.errore, 'fine lavori: ' + fl.errore);
      deve(statoC(ID.comm) === 'fine_lavori', 'stato dopo la fine lavori: ' + statoC(ID.comm));
      return 'ordine arrivato con lotto/DoP; in corso; checklist di posa 2 su 2 (foto comprese); giornale del caposquadra; fine lavori';
    });

    // G10 documento finale: dichiarazione di corretta posa → controllo (capo tecnico) → firma (ingegnere)
    await passo('G11', 'ingegnere', 'Documento finale: corretta posa in raccolta, controllata dal capo tecnico, firmata dall\'ingegnere', ['G10'], async () => {
      // segreteria: il PDF della dichiarazione nella cartella Chiusura (come «Genera e salva» di js/37), poi «📨 Manda al controllo»
      const s = await entra(seg); s.ruolo = 'segreteria';
      const nome = 'Dichiarazione_messa_in_opera_' + String(ID.codice).replace(/[^0-9A-Za-z]+/g, '-') + '.pdf';
      const doc = await s.page.evaluate(async (cc, nome) => {
        const bytes = new TextEncoder().encode('%PDF-1.4\n% Dichiarazione di corretta posa (collaudo F21.10)\n%%EOF\n');
        const pp = cc + '/chiusura/' + Date.now() + '_' + nome;
        const up = await db.storage.from('commesse-documenti').upload(pp, new Blob([bytes], { type: 'application/pdf' }), { upsert: false, contentType: 'application/pdf' });
        if (up.error) return 'PDF non caricato: ' + up.error.message;
        const r = await db.rpc('registra_documento_commessa', { p_commessa_id: cc, p_cartella: 'chiusura', p_storage_path: pp, p_nome_file: nome, p_nota: 'Dichiarazione di corretta posa' });
        return r.error ? 'PDF non registrato: ' + r.error.message : '';
      }, ID.comm, nome);
      deve(!doc, doc);
      await apriCommessa(s, ID.comm);
      await s.page.evaluate(async () => { await mandaAlControlloDocFin('corretta_posa'); }); await attendiQuiete(s.stato, 2000);
      const st1 = psql(`select stato from public.documenti_finali where commessa_id = ${q(ID.comm)} and tipo = 'corretta_posa'`);
      deve(st1 === 'da_controllare', 'dopo «Manda al controllo»: ' + st1 + ' ' + JSON.stringify(await messaggi(s)));
      await chiudiS(s);
      // capo tecnico (telefono): «✓ Controllato: manda alla firma»
      const c = await entra(ct, 390); c.ruolo = 'capo_tecnico';
      await apriCommessa(c, ID.comm);
      await c.page.evaluate(async () => { await mandaAllaFirmaDocFin('corretta_posa'); }); await attendiQuiete(c.stato, 2000);
      const st2 = psql(`select stato || '|' || coalesce(mancanze_al_controllo::text, '-') from public.documenti_finali where commessa_id = ${q(ID.comm)} and tipo = 'corretta_posa'`);
      deve(st2.startsWith('da_firmare'), 'dopo il controllo: ' + st2 + ' ' + JSON.stringify(await messaggi(c)));
      await chiudiS(c);
      // ingegnere: «✍️ Da firmare» (pagina Certificati), carica il PDF firmato
      const i = await entra(ing); i.ruolo = 'ingegnere';
      await i.page.evaluate(() => gotoPage('certificati-ingegnere')); await attendiQuiete(i.stato, 2500);
      const lista = await testoDi(i, '#ing-da-firmare');
      deve(lista.includes(ID.codice), 'l\'ingegnere non vede il documento in «✍️ Da firmare»: ' + lista.slice(0, 200));
      const fr = await i.page.evaluate(async cc => {
        const r = (DOCFIN.daFirmare || []).find(x => x.commessa_id === cc && x.stato === 'da_firmare'); if (!r) return 'documento non tra i da firmare';
        const orig = await bytesDocumentoCommessa(r.documento.storage_path);
        const firmato = new Uint8Array(orig.length + 20); firmato.set(orig); firmato.set(new TextEncoder().encode('/Sig firma ing prova'), orig.length);
        await caricaFirmatoDocFin({ files: [new File([firmato], 'corretta_posa_firmata.pdf', { type: 'application/pdf' })], dataset: { id: r.id }, value: '' });
        return '';
      }, ID.comm);
      await attendiQuiete(i.stato, 2000);
      deve(!fr, fr);
      const st = psql(`select stato from public.documenti_finali where commessa_id = ${q(ID.comm)} and tipo = 'corretta_posa'` + (con356 ? " and stato <> 'sostituito'" : ''));
      deve(st === 'firmato', 'stato del documento: ' + st + ' ' + JSON.stringify(await messaggi(i)));
      await chiudiS(i);
      return 'corretta posa: in raccolta → «📨 Manda al controllo» (segreteria) → «✓ Controllato: manda alla firma» (capo tecnico, ' + st2.split('|')[1] + ' mancanze) → firmato (ingegnere, PDF firmato) ';
    });

    // G11 fattura finale, saldo, consegna del documento e chiusura (segreteria)
    await passo('G12', 'segreteria', 'Fattura finale emessa, saldo incassato, documento consegnato al cliente, commessa chiusa', ['G11'], async () => {
      const s = await entra(seg); s.ruolo = 'segreteria';
      const em = await rpc(s, 'emetti_fattura_finale_commessa', { p_commessa_id: ID.comm, p_importo: null, p_con_extra: true, p_nota: ETICHETTA, p_data: oggi, p_modalita_pagamento: 'bonifico', p_scadenze: null, p_conferma_documenti: true });
      deve(!em.errore, 'emissione della fattura finale: ' + em.errore);
      ID.fin = psql(`select id from public.fatture where commessa_id = ${q(ID.comm)} and origine = 'finale' order by creato_il desc limit 1`);
      deve(ID.fin, 'fattura finale non trovata');
      const rate = psql(`select string_agg(s.id::text || ':' || (s.importo - coalesce(s.importo_pagato, 0))::text, ',') from public.fatture_scadenze s join public.fatture f on f.id = s.fattura_id where f.commessa_id = ${q(ID.comm)}`).split(',').filter(Boolean);
      for (const r of rate) {
        const [sid, imp] = r.split(':');
        if (Number(imp) <= 0) continue;
        const pg = await rpc(s, 'registra_pagamento_fattura', { p_scadenza_id: sid, p_data: oggi, p_importo: Number(imp), p_modalita: 'bonifico', p_note: ETICHETTA });
        deve(!pg.errore, 'pagamento della rata: ' + pg.errore);
      }
      const df = psql(`select id from public.documenti_finali where commessa_id = ${q(ID.comm)} and tipo = 'corretta_posa'` + (con356 ? " and stato <> 'sostituito'" : ''));
      const inv = await rpc(s, 'registra_invio_documento_finale', { p_id: df, p_canale: 'pec', p_destinatario: 'amministratore@pec.prova.it', p_inviato_il: oggi, p_ricevuta_documento_id: null, p_nota: null, p_conferma_saldo: false });
      deve(!inv.errore, 'consegna del documento: ' + inv.errore);
      deve(!(inv.data && inv.data.in_attesa_saldo), 'il documento resta in attesa del saldo: ' + JSON.stringify(inv.data));
      const ch = await rpc(s, 'chiudi_commessa', { p_commessa_id: ID.comm, p_nota: ETICHETTA, p_conferma_documenti: false });
      await chiudiS(s);
      deve(!ch.errore, 'chiusura: ' + ch.errore);
      deve(statoC(ID.comm) === 'chiusa', 'stato finale: ' + statoC(ID.comm));
      const tot = psql(`select string_agg(origine || ' ' || totale::text || ' ' || stato_pagamento, '; ' order by origine) from public.fatture where commessa_id = ${q(ID.comm)}`);
      return 'fatture: ' + tot + '; corretta posa consegnata via PEC senza domande sul saldo; commessa chiusa';
    });

    // Cantiere aperto per i casi A2, A4, A7: la commessa del giro a quel punto è chiusa (G12),
    // quindi una seconda commessa «In corso» dello stesso cliente (dati di partenza come in A5)
    const cantiereAperto = () => {
      if (ID.comm3) return ID.comm3;
      ID.prev3 = uuid(); ID.comm3 = uuid();
      psqlAdmin(`set session_replication_role = replica;
        insert into public.preventivi (id, cliente_id, rappresentante_id, stato, totale_imponibile, iva_perc, note, data_emissione, anticipo_richiesto) values (${q(ID.prev3)}, ${q(ID.cli)}, ${q(rap.id)}, 'accettato', 3000, 22, ${q(ETICHETTA + ' cantiere aperto')}, current_date - 20, false);
        insert into public.commesse (id, anno, numero, cliente_id, preventivo_id, titolo, importo_imponibile, stato, creato_il) values (${q(ID.comm3)}, 2099, 2111, ${q(ID.cli)}, ${q(ID.prev3)}, ${q(ETICHETTA + ' cantiere aperto')}, 3000, 'in_corso', now());
        insert into public.commesse_storico (commessa_id, a_stato, tipo, cambiato_il) values (${q(ID.comm3)}, 'in_corso', 'nascita', now());`);
      return ID.comm3;
    };

    // ════════ CASI ANOMALI (uno per ruolo) ════════
    // A1 tecnico: fermo per cliente assente
    await passo('A1', 'tecnico', 'Fermo: cliente assente all\'arrivo (attesa 30 minuti), avviso al capo tecnico', [], async () => {
      deve(ID.giorno, 'manca il giorno di cantiere (G7)');
      const t = await entra(tec2, 390); t.ruolo = 'tecnico';
      const r = await rpc(t, 'registra_fermo_cantiere', { p_causa: 'cliente_assente', p_nota: 'Nessuno al citofono (collaudo)', p_attesa_dalle: '08:00', p_attesa_alle: '08:30', p_giorno_id: ID.giorno, p_commessa_id: null, p_data: null });
      await chiudiS(t);
      deve(!r.errore, r.errore);
      const av = psql(`select string_agg(distinct coalesce(u.ruolo, a.destinatario_ruolo), ',') from public.avvisi a left join public.utenti u on u.id = a.destinatario_id where a.creato_il >= ${q(avvio)} and a.tipo ilike '%fermo%'`);
      deve(/capo_tecnico/.test(av), 'avviso del fermo non arrivato al capo tecnico (avvisi a: ' + av + ')');
      return 'fermo registrato; avvisi a: ' + av;
    });
    // A2 capo tecnico: lavoro extra chiesto in cantiere
    await passo('A2', 'capo_tecnico', 'Extra in cantiere: lavoro extra chiesto dal cliente, progetto della variante al rappresentante e avviso ad Acquisti', [], async () => {
      deve(ID.cli, 'manca il cliente (G1)'); const comm3 = cantiereAperto();
      const c = await entra(ct); c.ruolo = 'capo_tecnico';
      const r = await rpc(c, 'registra_lavoro_extra', { p_commessa_id: comm3, p_descrizione: 'Terza porta REI al piano secondo', p_dettagli: 'Chiesta a voce dall\'amministratore', p_chiesto_da_cliente: 'Amministratore' });
      await chiudiS(c);
      deve(!r.errore, r.errore);
      const av = psql(`select string_agg(distinct coalesce(u.ruolo, a.destinatario_ruolo), ',') from public.avvisi a left join public.utenti u on u.id = a.destinatario_id where a.creato_il >= ${q(avvio)} and (a.tipo ilike '%extra%' or a.testo ilike '%extra%')`);
      deve(av, 'nessun avviso del lavoro extra');
      const pv = psql(`select count(*) || ' ' || coalesce(max(stato), '-') from public.progetti_tecnici where cliente_id = ${q(ID.cli)} and id <> ${q(ID.prog)}`);
      return 'lavoro extra registrato; progetto della variante per il rappresentante (' + pv + '); avvisi a: ' + av;
    });
    // A3 posizione bloccata: omologazione diversa all'arrivo (capo tecnico la segna, Acquisti e titolare la vedono)
    await passo('A3', 'commerciale', 'Posizione bloccata: all\'arrivo il capo tecnico segna l\'omologazione diversa, Acquisti la trova in «Omologazioni da vedere» e la segna vista', ['G10'], async () => {
      const v = psql(`select id from public.ordini_fornitori_voci where ordine_id = ${q(ID.ordine)} order by posizione limit 1`);
      const c = await entra(ct, 390); c.ruolo = 'capo_tecnico';
      const r = await rpc(c, 'registra_documenti_voce_ordine', { p_voce_id: v, p_lotto: 'LOTTO-F2110', p_documento_id: null, p_omologazione_diversa: true, p_nota: 'Rapporto di classificazione diverso da quello offerto' });
      await chiudiS(c);
      deve(!r.errore, 'capo tecnico: ' + r.errore);
      const a = await entra(com); a.ruolo = 'commerciale';
      await a.page.evaluate(async () => { await apriOmologazioniDaVedere(); }); await attendiQuiete(a.stato, 1500);
      const elenco = await testoDi(a, '#m-omologazioni');
      deve(/Porta REI 60/.test(elenco), 'Acquisti non trova la riga in «Omologazioni da vedere»: ' + elenco.slice(0, 200));
      await a.page.evaluate(async id => { await vistaOmologazioneVoce(id); }, v); await attendiQuiete(a.stato, 1500);
      await chiudiS(a);
      const vista = psql(`select (omologazione_vista_il is not null)::text from public.ordini_fornitori_voci where id = ${q(v)}`);
      deve(vista === 'true', '«✓ Visto» non registrato');
      const i = await entra(ing); i.ruolo = 'ingegnere';
      const legge = await i.page.evaluate(async id => { const r = await db.from('ordini_fornitori_voci').select('id').eq('id', id); return r.error ? 'errore' : String((r.data || []).length); }, v);
      // l'ingegnere non la vede: né la riga dell'ordine né l'elenco «Omologazioni da vedere»
      const elencoIng = await i.page.evaluate(async () => {
        if (typeof apriOmologazioniDaVedere !== 'function') return '';
        try { await apriOmologazioniDaVedere(); } catch (e) { return ''; }
        await new Promise(r => setTimeout(r, 1200));
        const m = document.getElementById('m-omologazioni'); return m && m.offsetParent !== null ? m.innerText : '';
      });
      await chiudiS(i);
      deve(legge === '0' || legge === 'errore', 'l\'ingegnere legge la riga dell\'ordine con l\'omologazione diversa (righe: ' + legge + ')');
      deve(!/Porta REI 60/.test(elencoIng), 'l\'ingegnere vede la porta in «Omologazioni da vedere»');
      return 'omologazione diversa segnata all\'arrivo; Acquisti la vede e la segna «✓ Visto»; l\'ingegnere non la vede (righe dell\'ordine lette: ' + legge + ', elenco vuoto o non disponibile)';
    });
    // A4 Acquisti: materiale in ritardo
    await passo('A4', 'commerciale', 'Materiale in ritardo: ordine con arrivo previsto passato e non arrivato, segnalato in commessa', [], async () => {
      const comm3 = cantiereAperto(); deve(comm3 && ID.pf, 'manca la commessa o l\'offerta (G2, G4)');
      const a = await entra(com); a.ruolo = 'commerciale';
      const forn = psql(`select fornitore_id from public.preventivi_fornitori where id = ${q(ID.pf)}`);
      const r = await rpc(a, 'crea_ordine_libero', { p_commessa_id: comm3, p_fornitore_id: forn, p_data_ordine: psql("select (current_date - 10)::text"), p_arrivo_previsto: psql("select (current_date - 3)::text"),
        p_voci: [{ descrizione: 'Maniglioni antipanico (collaudo ritardo)', unita_misura: 'pz', quantita: 2, prezzo_unitario: 90 }], p_luogo_consegna: 'Cantiere', p_note: ETICHETTA + ' ritardo', p_allegato_path: null, p_allegato_nome: null });
      deve(!r.errore, 'ordine: ' + r.errore);
      await apriCommessa(a, comm3);
      // la riga dell'ordine (js/27, div[data-ordine-id]) deve dire «(in ritardo)»
      const t = await a.page.evaluate(id => { const e = document.querySelector('div[data-ordine-id="' + id + '"]:not(.documenti-arrivo)'); return e ? e.innerText.replace(/\s+/g, ' ') : ''; }, r.data);
      await chiudiS(a);
      deve(t, 'la riga dell\'ordine non è nella commessa');
      deve(/\(in ritardo\)/.test(t), 'la riga dell\'ordine non dice «(in ritardo)»: ' + t.slice(0, 200));
      return 'ordine con arrivo previsto 3 giorni fa: la sua riga nella commessa dice «' + (t.match(/[^·]*\(in ritardo\)/) || [''])[0].trim() + '»';
    });
    // A5 rappresentante: il cliente annulla (lo decide il titolare)
    await passo('A5', 'rappresentante', 'Annullamento del cliente: il rappresentante non può annullare, il titolare annulla con il motivo', [], async () => {
      deve(ID.cli, 'manca il cliente (G1)');
      // seconda commessa dello stesso cliente, appena nata (dati di partenza come in fattura-finale-saldo)
      ID.prev2 = uuid(); ID.comm2 = uuid();
      psqlAdmin(`set session_replication_role = replica;
        insert into public.preventivi (id, cliente_id, stato, totale_imponibile, iva_perc, note, data_emissione, anticipo_richiesto) values (${q(ID.prev2)}, ${q(ID.cli)}, 'accettato', 1500, 22, ${q(ETICHETTA + ' annullo')}, current_date - 5, false);
        insert into public.commesse (id, anno, numero, cliente_id, preventivo_id, titolo, importo_imponibile, stato, creato_il) values (${q(ID.comm2)}, 2099, 2110, ${q(ID.cli)}, ${q(ID.prev2)}, ${q(ETICHETTA + ' da annullare')}, 1500, 'approvata', now());
        insert into public.commesse_storico (commessa_id, a_stato, tipo, cambiato_il) values (${q(ID.comm2)}, 'approvata', 'nascita', now());`);
      const r = await entra(rap); r.ruolo = 'rappresentante';
      const a = await rpc(r, 'cambia_stato_commessa', { p_commessa_id: ID.comm2, p_stato: 'annullata', p_nota: 'Il cliente ha annullato per iscritto' });
      await chiudiS(r);
      deve(a.errore && /42501/.test(a.errore), 'il rappresentante annulla da solo: ' + JSON.stringify(a));
      const t = await entra(tit); t.ruolo = 'titolare';
      const b = await rpc(t, 'cambia_stato_commessa', { p_commessa_id: ID.comm2, p_stato: 'annullata', p_nota: 'Il cliente ha annullato per iscritto (mail del ' + oggi + ')' });
      await chiudiS(t);
      deve(!b.errore, 'titolare: ' + b.errore);
      deve(statoC(ID.comm2) === 'annullata', 'stato: ' + statoC(ID.comm2));
      return 'rappresentante rifiutato (solo il titolare annulla); titolare: commessa annullata con il motivo';
    });
    // A6 capo tecnico: infortunio di prova
    await passo('A6', 'capo_tecnico', 'Infortunio di prova in cantiere: avviso urgente a titolare e segreteria', [], async () => {
      deve(ID.comm, 'manca la commessa (G4)');
      const c = await entra(ct, 390); c.ruolo = 'capo_tecnico';
      const r = await rpc(c, 'registra_evento_sicurezza', { p_tipo: 'infortunio', p_descrizione: 'PROVA DI COLLAUDO: taglio alla mano durante la posa', p_accaduto_il: null, p_commessa_id: ID.comm, p_odl_id: null, p_luogo: 'Scala B', p_persona_utente_id: tec2.id, p_persona_esterna: null, p_testimoni: null, p_danneggiato: null });
      await chiudiS(c);
      deve(!r.errore, r.errore);
      const av = psql(`select string_agg(distinct coalesce(u.ruolo, a.destinatario_ruolo) || case when a.urgente then '(urgente)' else '' end, ',') from public.avvisi a left join public.utenti u on u.id = a.destinatario_id where a.creato_il >= ${q(avvio)} and (a.tipo ilike '%infortun%' or a.tipo ilike '%evento%' or a.testo ilike '%infortun%')`);
      deve(/titolare/.test(av || '') && /segreteria/.test(av || ''), 'avvisi dell\'infortunio: ' + (av || 'nessuno'));
      return 'infortunio registrato; avvisi a: ' + av;
    });
    // A7 certificato mancante: materiale arrivato senza DoP
    await passo('A7', 'commerciale', 'Certificato mancante: materiale arrivato 4 giorni fa senza DoP, il capo tecnico lo vede in commessa e Acquisti tra i documenti da sollecitare', [], async () => {
      const comm3 = cantiereAperto(); deve(comm3 && ID.pf, 'manca la commessa o l\'offerta');
      const forn = psql(`select fornitore_id from public.preventivi_fornitori where id = ${q(ID.pf)}`);
      const a = await entra(com); a.ruolo = 'commerciale';
      const r = await rpc(a, 'crea_ordine_libero', { p_commessa_id: comm3, p_fornitore_id: forn, p_data_ordine: psql("select (current_date - 10)::text"), p_arrivo_previsto: psql("select (current_date - 5)::text"),
        p_voci: [{ descrizione: 'Sigillante intumescente (collaudo DoP)', unita_misura: 'pz', quantita: 4, prezzo_unitario: 15 }], p_luogo_consegna: 'Cantiere', p_note: ETICHETTA + ' DoP', p_allegato_path: null, p_allegato_nome: null });
      deve(!r.errore, 'ordine: ' + r.errore);
      const conf = await rpc(a, 'cambia_stato_ordine_fornitore', { p_ordine_id: r.data, p_stato: 'confermato', p_data: psql("select (current_date - 9)::text"), p_nota: 'Conferma del fornitore' });
      deve(!conf.errore, 'conferma: ' + conf.errore);
      const arr = await rpc(a, 'cambia_stato_ordine_fornitore', { p_ordine_id: r.data, p_stato: 'arrivato', p_data: psql("select (current_date - 4)::text"), p_nota: null });
      deve(!arr.errore, 'arrivo: ' + arr.errore);
      await a.page.evaluate(async () => { await apriDocumentiDaSollecitare(); }); await attendiQuiete(a.stato, 1500);
      const soll = await testoDi(a, '#m-documenti-sollecito');
      await chiudiS(a);
      const c = await entra(ct, 390); c.ruolo = 'capo_tecnico';
      await apriCommessa(c, comm3);
      const t = await c.page.evaluate(id => { const e = document.querySelector('.documenti-arrivo[data-ordine-id="' + id + '"]'); return e ? e.textContent.replace(/\s+/g, ' ') : ''; }, r.data);
      await chiudiS(c);
      deve(/0 su 1 riga con la DoP/.test(t) && /manca la DoP/.test(t), 'il capo tecnico non vede la DoP mancante: ' + t.slice(0, 200));
      deve(/riga senza DoP|righe senza DoP/.test(soll), 'Acquisti non lo trova tra i documenti da sollecitare: ' + soll.slice(0, 200));
      return 'capo tecnico: «📑 Documenti: 0 su 1 riga con la DoP … ⚠️ manca la DoP»; Acquisti: tra i «documenti da sollecitare»';
    });
    // A8 titolare: fattura contestata (la segreteria la vede)
    await passo('A8', 'segreteria', 'Fattura contestata: il titolare la segna con il motivo, la segreteria la legge per rispondere al cliente', ['G12'], async () => {
      deve(ID.fin, 'manca la fattura finale (G12)');
      const t = await entra(tit); t.ruolo = 'titolare';
      const r = await rpc(t, 'segna_fattura_contestata', { p_fattura_id: ID.fin, p_contestata: true, p_motivo: 'Il cliente contesta le ore di posa' });
      await chiudiS(t);
      deve(!r.errore, r.errore);
      const s = await entra(seg); s.ruolo = 'segreteria';
      const x = await rpc(s, 'segna_fattura_contestata', { p_fattura_id: ID.fin, p_contestata: false, p_motivo: 'prova' });
      const legge = await s.page.evaluate(async id => { const r = await db.from('fatture').select('contestata,contestata_motivo').eq('id', id).single(); return r.data ? r.data.contestata + '|' + r.data.contestata_motivo : 'errore'; }, ID.fin);
      await chiudiS(s);
      deve(legge.startsWith('true|'), 'la segreteria non legge la contestazione: ' + legge);
      return 'contestata dal titolare; la segreteria la legge (' + legge + '); la segreteria da console ' + (x.errore ? 'non la toglie (' + x.errore.split(' ')[0] + ')' : 'la toglie');
    });
    // A9 capo tecnico: tecnico malato (l'assenza la segnano capo tecnico o titolare)
    await passo('A9', 'capo_tecnico', 'Tecnico malato: assenza di domani segnata dal capo tecnico, la segreteria la vede da console rifiutata', [], async () => {
      const domani = psql("select (current_date + 1)::text");
      const s0 = await entra(seg); s0.ruolo = 'segreteria';
      const rs = await rpc(s0, 'segna_assenza_personale', { p_utente_id: tec1.id, p_dal: domani, p_al: domani, p_ora_inizio: null, p_ora_fine: null, p_nota: 'Malattia (collaudo)', p_solo_lavorativi: false });
      await chiudiS(s0);
      const c = await entra(ct); c.ruolo = 'capo_tecnico';
      const r = await rpc(c, 'segna_assenza_personale', { p_utente_id: tec1.id, p_dal: domani, p_al: domani, p_ora_inizio: null, p_ora_fine: null, p_nota: 'Malattia (collaudo)', p_solo_lavorativi: false });
      deve(!r.errore, r.errore);
      const imp = await rpc(c, 'impegni_squadra_periodo', { p_dal: domani, p_al: domani });
      await chiudiS(c);
      deve(!imp.errore, 'impegni: ' + imp.errore);
      deve(JSON.stringify(imp.data || '').includes(tec1.id), 'il capo tecnico non vede l\'assenza negli impegni: ' + JSON.stringify(imp.data).slice(0, 300));
      return 'assenza di domani registrata dal capo tecnico e visibile negli impegni della squadra; segreteria ' + (rs.errore ? 'rifiutata (' + rs.errore.split(' ')[0] + ', la segna il capo tecnico)' : 'ammessa');
    });
    // A10 caso non previsto: il tecnico ferma con «altro», il capo tecnico chiede all'ingegnere con «❓ Domande»
    await passo('A10', 'tecnico', 'Caso non previsto: fermo «altro» dal cantiere, il capo tecnico chiede all\'ingegnere, che risponde', ['G7'], async () => {
      const t = await entra(tec2, 390); t.ruolo = 'tecnico';
      const d0 = await rpc(t, 'fai_domanda', { p_rif_tabella: 'commesse', p_rif_id: ID.comm, p_testo: 'prova', p_a_id: null, p_a_ruolo: 'capo_tecnico' });
      const r = await rpc(t, 'registra_fermo_cantiere', { p_causa: 'altro', p_nota: 'Caso non previsto: la parete della scala B è in cartongesso non certificato', p_attesa_dalle: null, p_attesa_alle: null, p_giorno_id: ID.giorno, p_commessa_id: null, p_data: null });
      await chiudiS(t);
      deve(!r.errore, 'fermo «altro»: ' + r.errore);
      const c = await entra(ct); c.ruolo = 'capo_tecnico';
      const q1 = await rpc(c, 'fai_domanda', { p_rif_tabella: 'commesse', p_rif_id: ID.comm, p_testo: 'Caso non previsto in cantiere: parete in cartongesso non certificato, si può posare la porta REI?', p_a_id: null, p_a_ruolo: 'ingegnere' });
      await chiudiS(c);
      deve(!q1.errore, 'domanda all\'ingegnere: ' + q1.errore);
      const idD = psql(`select id from public.domande where rif_id = ${q(ID.comm)} and a_ruolo = 'ingegnere' order by id desc limit 1`);
      const i = await entra(ing); i.ruolo = 'ingegnere';
      const x = await rpc(i, 'rispondi_domanda', { p_id: Number(idD), p_risposta: 'Non posare: serve un controtelaio certificato, preparo la variante' });
      await chiudiS(i);
      deve(!x.errore, 'risposta: ' + x.errore);
      return 'fermo «altro» del tecnico (avviso al capo tecnico); domanda n. ' + idD + ' all\'ingegnere con risposta; il tecnico non apre domande sulla commessa (' + (d0.errore ? d0.errore.split(' ')[0] : 'ammesso') + ')';
    });
  } catch (e) {
    console.log('ECCEZIONE: ' + (e && e.stack || e));
    ESITI.push({ id: 'X', ruolo: '-', cosa: 'prova interrotta', esito: 'NON PASSA', motivo: String(e && e.message || e) });
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    if (CONF.COLLAUDO_TIENI_DATI !== '1') {
      try { pulisci(ID); } catch (e) { console.log('pulizia: ' + e.message); }
    }
  }
  fs.writeFileSync(path.join(CARTELLA_OUT, 'esiti.json'), JSON.stringify({ quando: new Date().toISOString(), database: CONF.SMOKE_DB_NAME, con356, esiti: ESITI }, null, 2));
  const ko = ESITI.filter(e => e.esito !== 'PASSA');
  console.log('\nRiepilogo: ' + ESITI.filter(e => e.esito === 'PASSA').length + ' passano, ' + ko.length + ' no (' + ko.map(e => e.id).join(', ') + ')');
  console.log(ko.length ? 'ESITO: ' + ko.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(ko.length ? 1 : 0);
})();

function euroTxt(n) { return Number(n || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'; }

// Pulizia: tutto quello che riguarda il cliente di prova (solo copie del database)
function pulisci(ID) {
  if (!ID.cli) return;
  // Tutto quello che nasce dal cliente di prova, seguendo i collegamenti fino in fondo:
  // chiavi esterne (fattura_id, ordine_id, giorno_id, progetto_id, avviso_id...), colonne
  // *_id con il nome della tabella anche senza chiave esterna, e i riferimenti generici
  // (avvisi.rif_id, domande.rif_id, scadenze.oggetto_id, avvisi.scadenza_id). Poi si
  // cancella in modalità replica (i trigger non ripartono). Resta solo registro_azioni
  // (registro delle azioni: chi ha fatto cosa, anche nel collaudo).
  psqlAdmin(`do $$ declare
    c uuid := ${q(ID.cli)}; r record; n int; k int;
  begin
    create temp table if not exists coll_righe (tab text, id text, primary key (tab, id)) on commit drop;
    insert into coll_righe values ('clienti', c::text);
    insert into coll_righe select 'documenti_team_subappalti', id::text from public.documenti_team_subappalti where nota = ${q(ETICHETTA)} on conflict do nothing;
    insert into coll_righe select 'calendario_personale', id::text from public.calendario_personale where coalesce(descrizione, titolo, '') ilike '%(collaudo)%' on conflict do nothing;
    loop
      n := 0;
      for r in
        with collegamenti as (
          -- chiavi esterne a una colonna
          select cl.relname::text as figlia, a.attname::text as colonna, pl.relname::text as madre
          from pg_constraint k
          join pg_class cl on cl.oid = k.conrelid join pg_namespace ns on ns.oid = cl.relnamespace and ns.nspname = 'public'
          join pg_class pl on pl.oid = k.confrelid join pg_namespace np on np.oid = pl.relnamespace and np.nspname = 'public'
          join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
          where k.contype = 'f' and array_length(k.conkey, 1) = 1
          union
          -- colonne con il nome della tabella, anche senza chiave esterna
          select c2.table_name, c2.column_name, m.madre
          from information_schema.columns c2
          join (values ('cliente_id', 'clienti'), ('commessa_id', 'commesse'), ('preventivo_id', 'preventivi'),
                       ('progetto_tecnico_id', 'progetti_tecnici'), ('progetto_id', 'progetti_tecnici'), ('fattura_id', 'fatture'),
                       ('ordine_id', 'ordini_fornitori'), ('giorno_id', 'commesse_squadra_giorni'), ('avviso_id', 'avvisi'),
                       ('domanda_id', 'domande')) m(colonna, madre) on m.colonna = c2.column_name
          where c2.table_schema = 'public'
          union
          -- riferimenti generici: con la tabella scritta (rif_tabella) o con un uuid (unico ovunque)
          select 'avvisi', 'rif_id', null union select 'domande', 'rif_id', null union select 'scadenze', 'oggetto_id', null
          union select 'avvisi', 'scadenza_id', 'scadenze' union select 'domande', 'scadenza_id', 'scadenze'
        )
        select distinct k.figlia, k.colonna, k.madre from collegamenti k
        join information_schema.columns ci on ci.table_schema = 'public' and ci.table_name = k.figlia and ci.column_name = 'id'
        join information_schema.tables t on t.table_schema = 'public' and t.table_name = k.figlia and t.table_type = 'BASE TABLE'
        where k.madre is null or exists (select 1 from coll_righe x where x.tab = k.madre)
      loop
        execute format('insert into coll_righe select %L, f.id::text from public.%I f where f.%I::text in (select x.id from coll_righe x where %s) on conflict do nothing',
          r.figlia, r.figlia, r.colonna,
          case when r.madre is not null then format('x.tab = %L', r.madre)
               when r.figlia = 'scadenze' then 'length(x.id) = 36 or x.tab = f.oggetto_tipo'
               else 'length(x.id) = 36 or x.tab = f.rif_tabella' end);
        get diagnostics k = row_count; n := n + k;
      end loop;
      exit when n = 0;
    end loop;
    perform set_config('session_replication_role', 'replica', true);
    for r in select tab, array_agg(id) as ids from coll_righe where tab <> 'registro_azioni' group by tab loop
      execute format('delete from public.%I where id::text = any($1)', r.tab) using r.ids;
    end loop;
    -- tabelle senza colonna id: per collegamento
    for r in select c2.table_name, c2.column_name, m.madre from information_schema.columns c2
             join (values ('cliente_id', 'clienti'), ('commessa_id', 'commesse'), ('preventivo_id', 'preventivi'), ('progetto_tecnico_id', 'progetti_tecnici'),
                          ('progetto_id', 'progetti_tecnici'), ('fattura_id', 'fatture'), ('ordine_id', 'ordini_fornitori'), ('giorno_id', 'commesse_squadra_giorni')) m(colonna, madre) on m.colonna = c2.column_name
             join information_schema.tables t on t.table_schema = 'public' and t.table_name = c2.table_name and t.table_type = 'BASE TABLE'
             where c2.table_schema = 'public'
               and not exists (select 1 from information_schema.columns z where z.table_schema = 'public' and z.table_name = c2.table_name and z.column_name = 'id') loop
      execute format('delete from public.%I where %I::text in (select id from coll_righe where tab = %L)', r.table_name, r.column_name, r.madre);
    end loop;
  end $$;`);
  // archivio dei file finto: le righe scritte dalla prova
  for (const [bucket, nome] of FILE_STORAGE_PROVA) psqlAdmin(`delete from storage.objects where bucket_id = ${q(bucket)} and name = ${q(nome)}`);
}
