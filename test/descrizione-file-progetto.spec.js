#!/usr/bin/env node
// Lavori in più sull'interfaccia (10/12): descrizione dei file scelti nella
// finestra del progetto tecnico (js/17 TIPI_FILE_PROGETTO,
// htmlDescrizioneFileProgetto sotto ogni riga .mp-file-scelto di
// #mp-file-selezionati, segnaDescrizioneFileProgetto,
// prefissoDescrizioneFileProgetto → opz.prefisso di caricaFileNelProgetto,
// js/56 avvolta da js/57). Nessun SQL nuovo: il nome salvato in
// progetti_tecnici_allegati.nome_file diventa «<tipo> · <nota> ▸ <nome>»
// (dal commit 42572b5 il segno è « ▸ », tolto dalla nota).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE e su una COPIA
// (SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>; con
// il database postgres il test non parte). Lo storage non c'è in locale: i
// caricamenti si intercettano e si ricordano, i link firmati si aprono solo
// per i percorsi caricati davvero in questa prova.
// Rappresentante a 390 px (telefono) e titolare a 1280 px:
//  1. nuovo progetto con 3 file (2 PNG e 1 PDF): «Computo metrico» + nota
//     «piano terra», solo nota «lato nord», niente → 3 nome_file attesi,
//     storage_path caricato e apribile; nomi nell'elenco allegati della
//     finestra (Modifica) e nella scheda del progetto.
//  2. scelta e nota restano dopo aver aggiunto un file e dopo averne tolto
//     uno con ✖; nota scritta subito dopo la scelta del file (la lista si
//     ridisegna quando il file è salvato sul telefono) non perde lettere.
//  3. nota con ' " <b> / accenti emoji e file con apostrofo: niente HTML
//     iniettato, nessun errore, salvato con «/» → «-».
//  4. menu e nota non toccati: nome_file = nome originale; «🔧 Invia a
//     ufficio tecnico» come prima (in_verifica_tecnica).
//  5. a 390 px menu e nota sotto il nome, dentro lo schermo, non coperti da
//     Apri / ✖ (schermate in SMOKE_RISULTATI).
//  6. nessun errore JavaScript, in console o di rete.
//  7. (commit 8d1689a) il progetto del caso 1 arriva a commessa: nella
//     scheda cantiere (js/32 htmlAllegatiCantiere, js/17 partiNomeFileProgetto)
//     il capo tecnico, a 390 e 1280 px, vede la descrizione in grassetto e
//     sotto, più piccolo, il nome originale + «Progetto tecnico»; il terzo
//     file e i file vecchi («planimetria.pdf», «Report — finale.pdf»,
//     «Rilievo · piano 1 — copia.pdf») col nome invariato; «Apri» funziona.
//     Tecnico: solo osservazione (non legge commesse né scheda cantiere).
//  8. (commit 42572b5) nota scritta carattere per carattere subito dopo la
//     scelta del file: nessuna lettera persa, fuoco e cursore restano;
//     cos'è e nota legati alla bozza aperta (localStorage
//     toli_descrizioni_file_progetto): non compaiono scegliendo lo stesso
//     file in un altro progetto (nuovo dopo il salvataggio, Modifica di un
//     altro), tornano dopo il ricaricamento col file ripreso dal telefono e
//     finiscono nel nome salvato, si tolgono a salvataggio riuscito e con Esci.
//  In più (solo osservazioni): stesso file scelto di nuovo in un altro
//  progetto; descrizione dopo il ricaricamento della pagina.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=<copia> node descrizione-file-progetto.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-descrizione-file-progetto');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA DESCR FILE';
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
    if (metodo === 'POST' && m && m[1] === 'sign') return json(200, m[2].includes('/') ? { signedURL: '/object/sign/' + m[2] + '?token=smoke' } : firmeInBloccoProva(m[2], req.postData()));
    if ((metodo === 'POST' || metodo === 'PUT') && m && !m[1]) { stato.caricamenti.push(m[2]); return json(200, { Key: m[2], Id: crypto.randomUUID() }); }
    // Link firmato aperto (Apri / Scarica): il file c'è solo se è stato caricato in questa prova
    if (metodo === 'GET' && m && m[1] === 'sign') {
      if (!stato.caricamenti.includes(m[2])) return json(400, { statusCode: '404', error: 'not_found', message: 'Object not found: ' + m[2] });
      stato.aperti.push(m[2]);
      return { status: 200, headers: Object.assign({ 'content-type': 'application/octet-stream' }, CORS), body: 'contenuto di prova' };
    }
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

async function apriSito(browser, url) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], aperti: [], agitoCome: 0, agitoComeValori: new Set() };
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
// fattura di prova emessa nel passato: trigger delle fatture spenti solo per quell'istruzione (supabase_admin)
function psqlAdmin(sql) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}


async function chiudi(s) { if (s.chiuso) return; s.chiuso = true; try { await s.contesto.close(); } catch (e) { /* già chiuso */ } }

async function chiudi(s) { if (s.chiuso) return; s.chiuso = true; try { await s.contesto.close(); } catch (e) { /* già chiuso */ } }

// ── Prova: descrizione dei file del progetto tecnico ───────────────────
const zlib = require('zlib');
const DB_NOME = CONF.SMOKE_DB_NAME || 'postgres';
if (DB_NOME === 'postgres') fermati('serve una COPIA del database di prova (SMOKE_DB_NAME=<copia>), mai il database postgres');
const SUFFISSO = String(Date.now()).slice(-6);
const q = x => "'" + String(x).replace(/'/g, "''") + "'";
const NOME = x => ETICHETTA + ' ' + x + ' ' + SUFFISSO;
const NOTA_STRANA = 'Vano \'scala\' "B" <b>grassetto</b> / è à ò 🔥 ▸ x';
const CHIAVE_LS = 'toli_descrizioni_file_progetto';

// PNG piccolo (8x8, un colore): colori diversi = impronte diverse
function png(r, g, b) {
  const crc = buf => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const v of buf) x = t[(x ^ v) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const blocco = (tipo, dati) => { const l = Buffer.alloc(4); l.writeUInt32BE(dati.length); const td = Buffer.concat([Buffer.from(tipo), dati]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(8, 0); ihdr.writeUInt32BE(8, 4); ihdr[8] = 8; ihdr[9] = 2;
  const righe = []; for (let y = 0; y < 8; y++) { righe.push(0); for (let x = 0; x < 8; x++) righe.push(r, g, b); }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), blocco('IHDR', ihdr), blocco('IDAT', zlib.deflateSync(Buffer.from(righe))), blocco('IEND', Buffer.alloc(0))]);
}
function pdfProva(testo) { return '%PDF-1.4\n% ' + testo + '\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n'; }

async function registraToast(s) {
  await s.page.evaluate(() => {
    window.__toast = [];
    const prima = toast;
    toast = function(m) { window.__toast.push(String(m)); return prima.apply(this, arguments); };
  });
}
async function prendiToast(s) { return s.page.evaluate(() => { const x = (window.__toast || []).slice(); if (window.__toast) window.__toast.length = 0; return x; }); }
async function scrivi(s, sel, testo) {
  await s.page.evaluate(sel => { document.querySelector(sel).value = ''; }, sel);
  await s.page.type(sel, testo);
}
async function premi(s, sel, attesa) {
  const ok = await s.page.evaluate(sel => { const b = document.querySelector(sel); if (!b) return false; b.click(); return true; }, sel);
  if (!ok) throw new Error('bottone non trovato: ' + sel);
  await attendiQuiete(s.stato, attesa || 900);
}
const finestraAperta = (s, id) => s.page.evaluate(id => ge(id).classList.contains('on'), id);
async function apriCliente(s, id) {
  await s.page.evaluate(id => openClienteDetail(id), id);
  await attendiQuiete(s.stato, 1500);
  await premi(s, '#pg-cliente-detail .tab[onclick*="cd-progetti"]', 1200);
}
async function salvaFinestraProgetto(s) {
  await s.page.evaluate(() => {
    // F15.17: se compare l'avviso del progetto doppio si crea comunque (come smoke.spec.js)
    window.__doppione = setInterval(() => { const m = document.getElementById('m-progetto-doppione'); if (m && m.classList.contains('on')) { ge('pdp-motivo').value = 'Prova automatica'; ge('pdp-crea').click(); } }, 100);
  });
  await premi(s, '#mp-salva', 2500);
  await s.page.waitForFunction(() => !ge('mp-salva').disabled, { timeout: 30000 });
  await attendiQuiete(s.stato, 800);
  await s.page.evaluate(() => clearInterval(window.__doppione));
}
// Sceglie un file in uno dei due input (mp-file o mp-file-extra), come il telefono
async function scegliFile(s, idInput, file) {
  const input = await s.page.$('#' + idInput);
  await input.uploadFile(file);
  await s.page.evaluate(id => ge(id).dispatchEvent(new Event('change', { bubbles: true })), idInput);
}
// Righe dei file scelti come le vede chi compila
const righeFile = s => s.page.evaluate(() => Array.from(document.querySelectorAll('#mp-file-selezionati .mp-file-scelto')).map(r => {
  const d = r.querySelector('.mp-file-descrizione');
  return { nome: r.querySelector('div[style*="font-weight:600"]').textContent.trim(), tipo: d ? d.querySelector('select').value : null, nota: d ? d.querySelector('input').value : null };
}));
const riga = (s, nome) => s.page.evaluateHandle(nome => Array.from(document.querySelectorAll('#mp-file-selezionati .mp-file-scelto')).find(r => r.querySelector('div[style*="font-weight:600"]').textContent.trim() === nome), nome);
async function descrivi(s, nome, tipo, nota) {
  const r = await riga(s, nome);
  if (!r.asElement()) throw new Error('riga del file non trovata: ' + nome);
  if (tipo) { const sel = await r.$('.mp-file-descrizione select'); await sel.select(tipo); }
  if (nota) { const inp = await r.$('.mp-file-descrizione input'); await inp.click(); await inp.type(nota); }
}
async function togliFile(s, nome) {
  const r = await riga(s, nome);
  const b = await r.$('button[title="Togli questo file"]');
  if (!b) throw new Error('✖ non trovata per ' + nome);
  await b.click();
  await attendiQuiete(s.stato, 600);
}
const allegatiDb = id => psql(`select nome_file || '|' || storage_path from public.progetti_tecnici_allegati where progetto_id = ${q(id)} order by caricato_il, nome_file`).split('\n').filter(Boolean).map(x => { const i = x.lastIndexOf('|'); return { nome: x.slice(0, i), path: x.slice(i + 1) }; });
const statoProgetto = id => psql(`select stato from public.progetti_tecnici where id = ${q(id)}`);
function controllaErrori(s, chi, KO) {
  if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | '));
  if (s.stato.console.length) KO('errori in console (' + chi + '): ' + s.stato.console.slice(0, 5).join(' | '));
  if (s.stato.rete.length) KO('richieste in errore (' + chi + '): ' + JSON.stringify(s.stato.rete.slice(0, 5)));
}
const uguali = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ordinati = a => a.slice().sort();
// Nome atteso come in js/17: spazi compressi, 60 caratteri, «/» e «\» → «-»
// Nota tenuta come in js/17 (▸ tolto, 60 caratteri) e nome salvato
// («/», «\\», «▸» → «-», spazi compressi, separatore « ▸ »)
const notaTenutaDa = nota => String(nota || '').replace(/▸/g, '').slice(0, 60);
function nomeAtteso(tipo, nota, nome) {
  const parti = [tipo, notaTenutaDa(nota)].map(x => String(x || '').replace(/[\/\\▸]/g, '-').replace(/\s+/g, ' ').trim()).filter(Boolean);
  return (parti.length ? parti.join(' · ') + ' ▸ ' : '') + nome;
}
// Descrizioni rimaste nel localStorage (ambiti con almeno un file descritto)
const descrizioniRimaste = s => s.page.evaluate(k => { const t = JSON.parse(localStorage.getItem(k) || '{}') || {}; return Object.keys(t).filter(a => Object.values(t[a] || {}).some(d => d && (d.tipo || d.nota))).map(a => ({ ambito: a, n: Object.keys(t[a]).length })); }, CHIAVE_LS);
// Telefono: la descrizione sta sotto il nome, dentro lo schermo e non sotto Apri / ✖
function misureRighe(s) {
  return s.page.evaluate(() => Array.from(document.querySelectorAll('#mp-file-selezionati .mp-file-scelto')).map(r => {
    const R = e => e.getBoundingClientRect();
    const nome = R(r.querySelector('div[style*="font-weight:600"]').parentElement);
    const se = R(r.querySelector('.mp-file-descrizione select')), inp = R(r.querySelector('.mp-file-descrizione input'));
    const bottoni = Array.from(r.querySelectorAll(':scope > a.btn, :scope > button')).map(R);
    const sopra = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
    const c = R(r);
    return {
      dentro: c.left >= -0.5 && c.right <= innerWidth + 0.5 && se.right <= c.right + 0.5 && inp.right <= c.right + 0.5 && se.left >= c.left - 0.5,
      sottoIlNome: se.top >= nome.bottom - 0.5 && inp.top >= nome.bottom - 0.5,
      libero: !bottoni.some(b => sopra(b, se) || sopra(b, inp)),
      menu: Math.round(se.width), nota: Math.round(inp.width), altezza: Math.round(se.height)
    };
  }));
}

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  const fallimenti = [], righe = [], osservazioni = [];
  const KO = m => fallimenti.push(m);
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo,capo_rappresentanti&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r && !u.capo_rappresentanti).sort((x, y) => String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), rap = primo('rappresentante');
  if (!tit || !rap) fermati('servono un titolare e un rappresentante attivi');

  // File di prova (cartella dei risultati, nomi come dal telefono)
  const F = {};
  const scriviFile = (nome, dati) => { const p = path.join(CARTELLA_OUT, 'file', nome); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, dati); F[nome] = p; return p; };
  scriviFile('planimetria-piano-terra.png', png(200, 30, 30));
  scriviFile('lato-nord.png', png(30, 160, 40));
  scriviFile('relazione-tecnica.pdf', pdfProva('relazione'));
  scriviFile('da-togliere.png', png(10, 10, 220));
  scriviFile('foto dell\'ingresso.png', png(240, 200, 10));
  scriviFile('rilievo-semplice.pdf', pdfProva('rilievo semplice'));
  scriviFile('scritta-subito.png', png(120, 0, 120));

  // Cliente del rappresentante con l'anagrafica completa (js/09 la chiede per i progetti)
  const cli = psql(`insert into public.clienti (ragione_sociale, rappresentante_id, stato, referente_nome, referente_telefono) values (${q(NOME('cliente'))}, ${q(rap.id)}, 'attivo', 'Mario Prova', '050 123456') returning id`).split('\n')[0];
  psql(`insert into public.sedi_cliente (cliente_id, tipo, via, citta) values (${q(cli)}, 'operativa', 'Via delle Prove 1', 'Pisa')`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  let progettoA = null, commessa = null, preventivo = null;
  try {
    for (const [chi, u, larghezza] of [['rappresentante', rap, 390], ['titolare', tit, 1280]]) {
      const s = await apriSito(browser, url); sessioni.push(s);
      await s.page.setViewport({ width: larghezza, height: larghezza < 500 ? 844 : 900 });
      await login(s, u);
      await registraToast(s);
      const tag = chi + ' (' + larghezza + ' px)';
      const nuovoProgetto = async (titolo) => {
        await apriCliente(s, cli);
        await premi(s, '#btn-nuovo-progetto', 1500);
        if (!(await finestraAperta(s, 'm-progetto'))) throw new Error('la finestra del nuovo progetto non si apre (' + tag + ')');
        await scrivi(s, '#mp-titolo', titolo);
        await s.page.select('#mp-tipologia', 'Porte REI / tagliafuoco');
        await scrivi(s, '#mp-descrizione', 'Progetto di prova della descrizione dei file');
      };

      // ── 1, 2, 5. tre file con descrizioni diverse ─────────────────────────
      const titoloA = NOME('A ' + chi);
      await nuovoProgetto(titoloA);
      await scegliFile(s, 'mp-file', F['planimetria-piano-terra.png']);
      await attendiQuiete(s.stato, 700);
      const opzioni = await s.page.evaluate(() => Array.from(document.querySelectorAll('#mp-file-selezionati .mp-file-descrizione select option')).map(o => o.textContent));
      const attese = ['Cos\'è? (facoltativo)', 'Foto del sopralluogo', 'Computo metrico', 'Piantina / planimetria', 'Disegno tecnico', 'Documento del cliente', 'Certificato o scheda tecnica', 'Altro'];
      if (!uguali(opzioni, attese)) KO('1 ' + tag + ': opzioni del menu ' + JSON.stringify(opzioni));
      const maxNota = await s.page.evaluate(() => document.querySelector('#mp-file-selezionati .mp-file-descrizione input').maxLength);
      if (maxNota !== 60) KO('1 ' + tag + ': maxlength della nota ' + maxNota);
      await descrivi(s, 'planimetria-piano-terra.png', 'Computo metrico', 'piano terra');
      await scegliFile(s, 'mp-file-extra', F['lato-nord.png']);
      await attendiQuiete(s.stato, 700);
      let rr = await righeFile(s);
      const dopoAggiunta = rr.find(x => x.nome === 'planimetria-piano-terra.png');
      if (!dopoAggiunta || dopoAggiunta.tipo !== 'Computo metrico' || dopoAggiunta.nota !== 'piano terra') KO('2 ' + tag + ': dopo aver aggiunto un file la prima riga è ' + JSON.stringify(rr));
      else righe.push('2. ' + tag + ': aggiunto un secondo file (lista ridisegnata): la prima riga tiene «Computo metrico» e «piano terra»');
      await descrivi(s, 'lato-nord.png', '', 'lato nord');
      await scegliFile(s, 'mp-file', F['relazione-tecnica.pdf']);
      await scegliFile(s, 'mp-file-extra', F['da-togliere.png']);
      await attendiQuiete(s.stato, 700);
      await descrivi(s, 'da-togliere.png', 'Altro', 'da togliere');
      await togliFile(s, 'da-togliere.png');
      rr = await righeFile(s);
      const atteseRighe = { 'planimetria-piano-terra.png': ['Computo metrico', 'piano terra'], 'lato-nord.png': ['', 'lato nord'], 'relazione-tecnica.pdf': ['', ''] };
      const okRighe = rr.length === 3 && rr.every(x => atteseRighe[x.nome] && atteseRighe[x.nome][0] === x.tipo && atteseRighe[x.nome][1] === x.nota);
      if (!okRighe) KO('2 ' + tag + ': dopo ✖ le righe sono ' + JSON.stringify(rr));
      else righe.push('   tolto un quarto file con ✖ (descritto «Altro · da togliere»): restano 3 righe con le loro scelte ' + JSON.stringify(rr.map(x => [x.tipo, x.nota])));
      const iniettato = await s.page.evaluate(() => document.querySelectorAll('#mp-file-selezionati b').length);
      if (iniettato) KO('3 ' + tag + ': HTML nella lista dei file');
      // 5. telefono e computer: misure e schermata
      const misure = await misureRighe(s);
      const minimo = larghezza < 500 ? 120 : 150;
      if (misure.some(m => !m.dentro || !m.sottoIlNome || !m.libero || m.menu < minimo || m.nota < minimo)) KO('5 ' + tag + ': righe dei file non leggibili ' + JSON.stringify(misure));
      else righe.push('5. ' + tag + ': menu e nota sotto il nome, dentro lo schermo e liberi da Apri / ✖ (menu/nota ' + misure.map(m => m.menu + '/' + m.nota + ' px').join(', ') + ')');
      await s.page.evaluate(() => document.querySelector('#mp-file-selezionati').scrollIntoView({ block: 'start' }));
      await attendi(300);
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'file-scelti-' + chi + '-' + larghezza + 'px.png') });
      // 8a. nota scritta carattere per carattere subito dopo la scelta (la lista si ridisegna quando il file è sul telefono)
      await scegliFile(s, 'mp-file-extra', F['scritta-subito.png']);
      {
        const testo = 'piano interrato lato est';
        await s.page.waitForFunction(() => Array.from(document.querySelectorAll('#mp-file-selezionati .mp-file-scelto')).some(r => r.textContent.includes('scritta-subito.png')), { timeout: 5000 });
        await s.page.evaluate(() => { const r = Array.from(document.querySelectorAll('#mp-file-selezionati .mp-file-scelto')).find(r => r.textContent.includes('scritta-subito.png')); window.__rigaPrima = r; r.querySelector('.mp-file-descrizione input').focus(); });
        await s.page.keyboard.type(testo, { delay: 60 });
        await attendiQuiete(s.stato, 600);
        const x = await s.page.evaluate(() => {
          const r = Array.from(document.querySelectorAll('#mp-file-selezionati .mp-file-scelto')).find(r => r.textContent.includes('scritta-subito.png'));
          const inp = r.querySelector('.mp-file-descrizione input'), a = document.activeElement;
          return { nota: inp.value, fuoco: a === inp, cursore: a === inp ? inp.selectionStart : null, ridisegnata: r !== window.__rigaPrima };
        });
        if (x.nota !== testo || !x.fuoco || x.cursore !== testo.length) KO('8 ' + tag + ': nota scritta subito dopo la scelta del file ' + JSON.stringify(x));
        else righe.push('8. ' + tag + ': nota scritta lettera per lettera subito dopo la scelta: «' + x.nota + '» intera, fuoco e cursore in fondo' + (x.ridisegnata ? ' (la lista si è ridisegnata nel frattempo)' : ' (la lista NON si è ridisegnata durante la scrittura)'));
        // a metà parola: cursore spostato, poi un altro file aggiunto (ridisegno) e si continua a scrivere
        await s.page.evaluate(() => { const inp = Array.from(document.querySelectorAll('#mp-file-selezionati .mp-file-scelto')).find(r => r.textContent.includes('scritta-subito.png')).querySelector('.mp-file-descrizione input'); inp.focus(); inp.setSelectionRange(5, 5); });
        await scegliFile(s, 'mp-file-extra', F['da-togliere.png']);
        await s.page.keyboard.type('X', { delay: 60 });
        await attendiQuiete(s.stato, 900);
        await s.page.keyboard.type('Y', { delay: 60 });
        const y = (await righeFile(s)).find(z => z.nome === 'scritta-subito.png');
        if (!y || y.nota !== 'pianoXY interrato lato est') KO('8 ' + tag + ': cursore a metà nota durante il ridisegno: «' + (y && y.nota) + '» (atteso «pianoXY interrato lato est»)');
        else righe.push('   cursore a metà nota, aggiunto un file (ridisegno): le lettere vanno al loro posto «' + y.nota + '»');
        await togliFile(s, 'scritta-subito.png');
        await togliFile(s, 'da-togliere.png');
      }
      s.stato.caricamenti.length = 0;
      await salvaFinestraProgetto(s);
      const idA = psql(`select id from public.progetti_tecnici where titolo = ${q(titoloA)}`);
      if (chi === 'rappresentante') progettoA = { id: idA };
      const rimasteA = await descrizioniRimaste(s);
      if (rimasteA.length) KO('8 ' + tag + ': dopo il salvataggio riuscito restano descrizioni nel localStorage ' + JSON.stringify(rimasteA));
      else righe.push('8. ' + tag + ': salvataggio riuscito: nessuna descrizione rimasta nel localStorage');
      if (!idA) { KO('1 ' + tag + ': progetto non creato, toast ' + JSON.stringify(await prendiToast(s))); await chiudi(s); continue; }
      const allA = allegatiDb(idA);
      const nomiAttesiA = [nomeAtteso('Computo metrico', 'piano terra', 'planimetria-piano-terra.png'), nomeAtteso('', 'lato nord', 'lato-nord.png'), 'relazione-tecnica.pdf'];
      if (!uguali(ordinati(allA.map(a => a.nome)), ordinati(nomiAttesiA))) KO('1 ' + tag + ': nome_file salvati ' + JSON.stringify(allA.map(a => a.nome)) + ' attesi ' + JSON.stringify(nomiAttesiA));
      else righe.push('1. ' + tag + ': salvati 3 file: ' + JSON.stringify(allA.map(a => a.nome)));
      const caricati = s.stato.caricamenti.map(x => x.replace(/^progetti-tecnici\//, ''));
      const senzaFile = allA.filter(a => !caricati.includes(a.path));
      if (senzaFile.length) KO('1 ' + tag + ': storage_path senza file caricato ' + JSON.stringify(senzaFile) + ' caricati ' + JSON.stringify(caricati));
      else righe.push('   storage_path = percorsi caricati davvero: ' + JSON.stringify(allA.map(a => a.path.split('/').slice(2).join('/'))));
      // elenco allegati della finestra (Modifica)
      await apriCliente(s, cli);
      await s.page.evaluate(id => modificaProgetto(id), idA);
      await attendiQuiete(s.stato, 1200);
      const elenco = await s.page.evaluate(() => ge('mp-allegati').innerText);
      if (!nomiAttesiA.every(n => elenco.includes(n))) KO('1 ' + tag + ': elenco allegati della finestra ' + JSON.stringify(elenco));
      else righe.push('   «Modifica»: l\'elenco allegati della finestra mostra i 3 nomi');
      await s.page.evaluate(() => document.querySelector('#mp-allegati').scrollIntoView({ block: 'center' }));
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'allegati-finestra-' + chi + '-' + larghezza + 'px.png') });
      await s.page.evaluate(() => closeM('m-progetto'));
      // scheda del progetto: nomi e file che si aprono
      await s.page.evaluate(id => openProgettoDetail(id), idA);
      await attendiQuiete(s.stato, 1500);
      const scheda = await s.page.evaluate(() => ({ testo: ge('pd-file-content').textContent, link: Array.from(ge('pd-file-content').querySelectorAll('a[href*="/object/sign/"]')).map(a => a.href) }));
      if (!nomiAttesiA.every(n => scheda.testo.includes(n))) KO('1 ' + tag + ': scheda del progetto, file ' + JSON.stringify(scheda.testo.replace(/\s+/g, ' ').slice(0, 400)));
      else righe.push('   scheda del progetto: i 3 nomi nel riquadro dei file');
      const aperture = await s.page.evaluate(async link => Promise.all(link.map(h => fetch(h).then(r => r.status).catch(e => 'errore ' + e.message))), scheda.link);
      if (!scheda.link.length || aperture.some(x => x !== 200)) KO('1 ' + tag + ': link dei file della scheda ' + JSON.stringify(aperture) + ' (' + scheda.link.length + ' link)');
      else righe.push('   ' + scheda.link.length + ' link firmati della scheda aperti (200) sui percorsi caricati');
      await s.page.evaluate(() => { const t = Array.from(document.querySelectorAll('.page.on .tab')).find(x => /file/i.test(x.textContent)); if (t) t.click(); });
      await attendi(400);
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'scheda-progetto-' + chi + '-' + larghezza + 'px.png') });

      // ── 3. caratteri strani e nome con apostrofo ─────────────────────────
      const titoloB = NOME('B ' + chi);
      await nuovoProgetto(titoloB);
      const nomeApo = 'foto dell\'ingresso.png';
      await scegliFile(s, 'mp-file', F[nomeApo]);
      await attendiQuiete(s.stato, 700);
      await descrivi(s, nomeApo, 'Disegno tecnico', NOTA_STRANA);
      await scegliFile(s, 'mp-file-extra', F['lato-nord.png']); // ridisegno con la nota strana dentro
      await attendiQuiete(s.stato, 700);
      rr = await righeFile(s);
      const strana = rr.find(x => x.nome === nomeApo);
      const notaTenuta = notaTenutaDa(NOTA_STRANA);
      if (!strana || strana.tipo !== 'Disegno tecnico' || strana.nota !== notaTenuta) KO('3 ' + tag + ': riga col nome con apostrofo dopo il ridisegno ' + JSON.stringify(rr));
      const bInLista = await s.page.evaluate(() => document.querySelectorAll('#mp-file-selezionati b').length);
      if (bInLista) KO('3 ' + tag + ': <b> della nota diventato HTML nella lista');
      await togliFile(s, 'lato-nord.png');
      await salvaFinestraProgetto(s);
      const idB = psql(`select id from public.progetti_tecnici where titolo = ${q(titoloB)}`);
      const allB = idB ? allegatiDb(idB) : [];
      const attesoB = nomeAtteso('Disegno tecnico', NOTA_STRANA, nomeApo);
      if (allB.length !== 1 || allB[0].nome !== attesoB) KO('3 ' + tag + ': nome_file ' + JSON.stringify(allB) + ' atteso ' + JSON.stringify(attesoB) + ' toast ' + JSON.stringify(await prendiToast(s)));
      else righe.push('3. ' + tag + ': nota con \' " <b> / accenti e emoji su «' + nomeApo + '»: salvato ' + JSON.stringify(allB[0].nome) + ', percorso ' + allB[0].path.split('/').pop());
      if (idB) {
        await s.page.evaluate(id => openProgettoDetail(id), idB);
        await attendiQuiete(s.stato, 1500);
        const x = await s.page.evaluate(() => ({ b: ge('pd-file-content').querySelectorAll('b').length, testo: ge('pd-file-content').textContent }));
        if (x.b || !x.testo.includes(attesoB)) KO('3 ' + tag + ': scheda del progetto col nome strano: <b> ' + x.b + ', testo ' + JSON.stringify(x.testo.replace(/\s+/g, ' ').slice(0, 300)));
        else righe.push('   scheda del progetto: nome mostrato come testo (nessun <b> creato)');
        await apriCliente(s, cli);
        await s.page.evaluate(id => modificaProgetto(id), idB);
        await attendiQuiete(s.stato, 1200);
        const y = await s.page.evaluate(() => ({ b: ge('mp-allegati').querySelectorAll('b').length, testo: ge('mp-allegati').textContent }));
        if (y.b || !y.testo.includes(attesoB)) KO('3 ' + tag + ': elenco allegati col nome strano: ' + JSON.stringify(y));
        await s.page.evaluate(() => closeM('m-progetto'));
      }

      // ── 4. niente descrizione: come prima, e invio ───────────────────────
      const titoloC = NOME('C ' + chi);
      await nuovoProgetto(titoloC);
      await scegliFile(s, 'mp-file', F['rilievo-semplice.pdf']);
      await attendiQuiete(s.stato, 700);
      // titolare: la fonte del rilievo serve all'invio (F15.5, regola di prima, non di questo cambio)
      await s.page.evaluate(() => { const el = ge('mp-fonte-rilievo'); if (el && el.offsetParent !== null && !el.disabled) { el.value = 'sopralluogo_toli'; el.dispatchEvent(new Event('change', { bubbles: true })); } });
      await salvaFinestraProgetto(s);
      const idC = psql(`select id from public.progetti_tecnici where titolo = ${q(titoloC)}`);
      const allC = idC ? allegatiDb(idC) : [];
      if (allC.length !== 1 || allC[0].nome !== 'rilievo-semplice.pdf') KO('4 ' + tag + ': senza descrizione nome_file ' + JSON.stringify(allC));
      else righe.push('4. ' + tag + ': menu e nota non toccati: nome_file = «rilievo-semplice.pdf» (come prima)');
      if (idC) {
        await apriCliente(s, cli);
        await s.page.evaluate((titolo) => {
          const card = Array.from(document.querySelectorAll('#cd-progetti-lista .card')).find(c => c.innerText.includes(titolo));
          const b = card && Array.from(card.querySelectorAll('button')).find(b => b.textContent.trim().replace(/\s+/g, ' ') === '🔧 Invia a ufficio tecnico');
          if (b) { b.click(); return null; }
          return card ? Array.from(card.querySelectorAll('button')).filter(b => b.offsetParent !== null).map(b => b.textContent.trim().replace(/\s+/g, ' ')) : 'scheda del progetto non trovata';
        }, titoloC).then(x => { if (x) KO('4 ' + tag + ': «🔧 Invia a ufficio tecnico» non trovato, bottoni ' + JSON.stringify(x)); });
        await attendiQuiete(s.stato, 2000);
        const st = statoProgetto(idC);
        if (st !== 'in_verifica_tecnica') KO('4 ' + tag + ': invio all\'ufficio tecnico: stato ' + st + ' toast ' + JSON.stringify(await prendiToast(s)) + ' dialoghi ' + JSON.stringify(s.stato.dialoghi.slice(-3)) + ' finestre ' + JSON.stringify(await s.page.evaluate(() => Array.from(document.querySelectorAll('.mo.on, .modal.on, [id^="m-"].on')).map(m => m.id))));
        else righe.push('   «🔧 Invia a ufficio tecnico»: inviato (in_verifica_tecnica)');
      }

      // ── 8b. stesso file in un altro progetto, ricaricamento, Esci ────────
      const titoloD = NOME('D ' + chi);
      await nuovoProgetto(titoloD);
      await scegliFile(s, 'mp-file', F['planimetria-piano-terra.png']);
      await attendiQuiete(s.stato, 700);
      rr = await righeFile(s);
      const ripresa = rr.find(x => x.nome === 'planimetria-piano-terra.png');
      if (!ripresa || ripresa.tipo || ripresa.nota) KO('8 ' + tag + ': stesso file del progetto A scelto in un nuovo progetto: ' + JSON.stringify(ripresa));
      else righe.push('   stesso file del progetto A scelto in un nuovo progetto: «Cos\'è?» e nota vuoti');
      await descrivi(s, 'planimetria-piano-terra.png', 'Foto del sopralluogo', 'dopo ricarica');
      // Modifica di un ALTRO progetto (B) con lo stesso file: niente descrizione del nuovo progetto
      if (idB) {
        await s.page.evaluate(id => modificaProgetto(id), idB);
        await attendiQuiete(s.stato, 1200);
        await scegliFile(s, 'mp-file-extra', F['planimetria-piano-terra.png']);
        await attendiQuiete(s.stato, 700);
        const inB = (await righeFile(s)).find(x => x.nome === 'planimetria-piano-terra.png');
        if (!inB || inB.tipo || inB.nota) KO('8 ' + tag + ': stesso file in «Modifica» del progetto B: ' + JSON.stringify(inB));
        else righe.push('   stesso file in «Modifica» di un altro progetto (B): vuoto (la descrizione del nuovo progetto non passa)');
        await s.page.evaluate(async id => {
          if (typeof svuotaFotoBozzaProgetto === 'function') await svuotaFotoBozzaProgetto(chiaveBozzaProgetto(id, currentCliId));
          if (typeof togliDescrizioniFileProgetto === 'function') togliDescrizioniFileProgetto(chiaveBozzaProgetto(id, currentCliId));
          cancellaBozzaProgetto(chiaveBozzaProgetto(id, currentCliId)); closeM('m-progetto');
        }, idB);
        await attendiQuiete(s.stato, 500);
        // riaperto il nuovo progetto: la sua descrizione c'è ancora
        await apriCliente(s, cli);
        await premi(s, '#btn-nuovo-progetto', 1500);
        const ancora = (await righeFile(s)).find(x => x.nome === 'planimetria-piano-terra.png');
        if (!ancora || ancora.tipo !== 'Foto del sopralluogo' || ancora.nota !== 'dopo ricarica') KO('8 ' + tag + ': riaperto «Nuovo progetto» dopo Modifica di B: ' + JSON.stringify(ancora));
      }
      await attendi(1800); // bozza e file sul telefono
      await s.page.reload({ waitUntil: 'load' });
      await s.page.waitForFunction(() => typeof ROLE !== 'undefined' && ROLE && typeof ME !== 'undefined' && ME && document.querySelector('.page.on'), { timeout: 30000 });
      await attendiQuiete(s.stato, 1500);
      await registraToast(s);
      await apriCliente(s, cli);
      await premi(s, '#btn-nuovo-progetto', 1500);
      await attendiQuiete(s.stato, 1200);
      rr = await righeFile(s);
      const dopoReload = rr.find(x => x.nome === 'planimetria-piano-terra.png');
      if (!dopoReload || dopoReload.tipo !== 'Foto del sopralluogo' || dopoReload.nota !== 'dopo ricarica') KO('8 ' + tag + ': dopo il ricaricamento della pagina il file torna ma la descrizione non si vede ' + JSON.stringify(rr) + ' (il salvataggio qui sotto dice se c\'era ancora)');
      else righe.push('   pagina ricaricata, «Nuovo progetto»: file ripreso dal telefono con «Foto del sopralluogo» e «dopo ricarica»');
      await s.page.evaluate(() => document.querySelector('#mp-file-selezionati').scrollIntoView({ block: 'start' }));
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'dopo-ricaricamento-' + chi + '-' + larghezza + 'px.png') });
      // salvato dopo il ricaricamento: la descrizione arriva nel nome
      if ((await s.page.evaluate(() => v('mp-titolo'))) !== titoloD) await scrivi(s, '#mp-titolo', titoloD);
      if (!(await s.page.evaluate(() => v('mp-tipologia')))) await s.page.select('#mp-tipologia', 'Porte REI / tagliafuoco');
      if (!(await s.page.evaluate(() => v('mp-descrizione')))) await scrivi(s, '#mp-descrizione', 'Progetto di prova della descrizione dei file');
      await salvaFinestraProgetto(s);
      const idD = psql(`select id from public.progetti_tecnici where titolo = ${q(titoloD)}`);
      const allD = idD ? allegatiDb(idD) : [];
      const attesoD = nomeAtteso('Foto del sopralluogo', 'dopo ricarica', 'planimetria-piano-terra.png');
      if (allD.length !== 1 || allD[0].nome !== attesoD) KO('8 ' + tag + ': salvato dopo il ricaricamento ' + JSON.stringify(allD) + ' atteso ' + attesoD);
      else righe.push('   salvato dopo il ricaricamento: ' + JSON.stringify(allD[0].nome));
      const rimasteD = await descrizioniRimaste(s);
      if (rimasteD.length) KO('8 ' + tag + ': dopo il salvataggio del progetto D restano descrizioni ' + JSON.stringify(rimasteD));
      // Esci: descrizioni tolte
      await nuovoProgetto(NOME('E ' + chi));
      await scegliFile(s, 'mp-file', F['lato-nord.png']);
      await attendiQuiete(s.stato, 700);
      await descrivi(s, 'lato-nord.png', 'Altro', 'prima di uscire');
      const primaEsci = await descrizioniRimaste(s);
      controllaErrori(s, tag, KO);
      const erroriPrima = s.stato.erroriJs.length + s.stato.console.length + s.stato.rete.length;
      await s.page.evaluate(() => { closeM('m-progetto'); doLogout(); });
      await s.page.waitForFunction(() => document.getElementById('lp') && getComputedStyle(document.getElementById('lp')).display !== 'none', { timeout: 30000 });
      await attendi(500);
      const dopoEsci = await descrizioniRimaste(s);
      if (!primaEsci.length || dopoEsci.length) KO('8 ' + tag + ': Esci: descrizioni prima ' + JSON.stringify(primaEsci) + ', dopo ' + JSON.stringify(dopoEsci));
      else righe.push('   Esci: la descrizione scritta (' + JSON.stringify(primaEsci) + ') tolta dal localStorage');
      if (!erroriPrima && !s.stato.erroriJs.length && !s.stato.console.length && !s.stato.rete.length) righe.push('6. ' + tag + ': nessun errore JavaScript, in console o di rete');
      else {
        // dopo Esci: letture partite col token già tolto (401) = uscita di sempre, non di questo cambio
        if (s.stato.erroriJs.length || s.stato.console.length) KO('6 ' + tag + ': errori dopo Esci ' + JSON.stringify({ js: s.stato.erroriJs, console: s.stato.console }));
        if (s.stato.rete.length) osservazioni.push(tag + ': durante Esci ' + s.stato.rete.length + ' letture rifiutate (401) perché partite dopo l\'uscita: ' + JSON.stringify(s.stato.rete.map(r => r.metodo + ' ' + r.dove)));
        if (!erroriPrima && !s.stato.erroriJs.length && !s.stato.console.length) righe.push('6. ' + tag + ': nessun errore JavaScript o in console; nessuna richiesta in errore prima di Esci');
      }
      s.stato.erroriJs.length = 0; s.stato.console.length = 0; s.stato.rete.length = 0;
      await chiudi(s);
    }

    // ── 7. scheda cantiere della commessa (commit 8d1689a, js/32 htmlAllegatiCantiere) ─
    if (!progettoA || !progettoA.id) KO('7: manca il progetto A del rappresentante');
    else {
      const capo = primo('capo_tecnico'), tec = primo('tecnico'), com = primo('commerciale');
      if (!capo || !tec || !com) fermati('servono un capo tecnico, un tecnico e un commerciale attivi');
      // file vecchi con nome normale nello stesso progetto
      const vecchi = ['planimetria.pdf', 'Report — finale.pdf', 'Rilievo · piano 1 — copia.pdf'];
      vecchi.forEach((n, i) => psql(`insert into public.progetti_tecnici_allegati (progetto_id, nome_file, storage_path, mime_type, dimensione, caricato_da, caricato_il)
        values (${q(progettoA.id)}, ${q(n)}, ${q(rap.id + '/' + progettoA.id + '/vecchio_' + i + '.pdf')}, 'application/pdf', 2048, ${q(rap.id)}, now() - interval '1 day')`));
      // dati minimi: preventivo accettato e commessa collegata al progetto (trigger spenti solo per questi insert)
      preventivo = psqlAdmin(`set session_replication_role = replica; insert into public.preventivi (cliente_id, commerciale_id, rappresentante_id, progetto_tecnico_id, stato, note) values (${q(cli)}, ${q(com.id)}, ${q(rap.id)}, ${q(progettoA.id)}, 'accettato', ${q(ETICHETTA)}) returning id`).split('\n').filter(x => /^[0-9a-f-]{36}$/.test(x))[0];
      commessa = psqlAdmin(`set session_replication_role = replica; insert into public.commesse (anno, numero, stato, cliente_id, preventivo_id, progetto_tecnico_id, titolo) values (2026, 9000 + ${Number(SUFFISSO) % 900}, 'in_corso', ${q(cli)}, ${q(preventivo)}, ${q(progettoA.id)}, ${q(NOME('commessa'))}) returning id`).split('\n').filter(x => /^[0-9a-f-]{36}$/.test(x))[0];
      const percorsi = allegatiDb(progettoA.id).map(a => a.path);
      const attese = [
        ['Computo metrico · piano terra', 'planimetria-piano-terra.png · Progetto tecnico'], // nomi salvati con « ▸ »
        ['lato nord', 'lato-nord.png · Progetto tecnico'],
        ['relazione-tecnica.pdf', 'Progetto tecnico'],
        ['planimetria.pdf', 'Progetto tecnico'],
        ['Report — finale.pdf', 'Progetto tecnico'],
        ['Rilievo · piano 1 — copia.pdf', 'Progetto tecnico']];
      for (const [larghezza] of [[390], [1280]]) {
        const s = await apriSito(browser, url); sessioni.push(s);
        await s.page.setViewport({ width: larghezza, height: larghezza < 500 ? 844 : 900 });
        await login(s, capo);
        const tag = 'capo tecnico (' + larghezza + ' px)';
        percorsi.forEach(p => s.stato.caricamenti.push('progetti-tecnici/' + p)); // file «presenti» nello storage di prova
        await s.page.evaluate(() => { window.__aperti = []; window.open = function(u) { window.__aperti.push(u); return null; }; });
        await s.page.evaluate(async x => { await openCommessaDetail(x); }, commessa);
        await attendiQuiete(s.stato, 2500);
        await s.page.evaluate(() => mostraTabCommessa('cantiere'));
        await attendi(300);
        const viste = await s.page.evaluate(() => Array.from(document.querySelectorAll('#cmd-cantiere .cant-riga')).map(r => {
          const d = r.querySelectorAll(':scope > div > div');
          return { titolo: d[0].textContent.trim(), peso: getComputedStyle(d[0]).fontWeight, sotto: d[1] ? d[1].textContent.trim() : '', grande: parseFloat(getComputedStyle(d[0]).fontSize), piccolo: d[1] ? parseFloat(getComputedStyle(d[1]).fontSize) : 0 };
        }).filter(x => x.titolo.startsWith('📐')));
        const sistemate = viste.map(x => [x.titolo.replace(/^📐\s*/, ''), x.sotto.replace(/ · [\d.,]+ (B|KB|MB|kB)$/i, '')]);
        const mancano = attese.filter(a => !sistemate.some(v => v[0] === a[0] && v[1] === a[1]));
        if (mancano.length) KO('7 ' + tag + ': righe dei file del progetto ' + JSON.stringify(sistemate) + ', mancano ' + JSON.stringify(mancano));
        else righe.push('7. ' + tag + ': scheda cantiere, file del progetto ' + JSON.stringify(sistemate));
        if (viste.some(x => Number(x.peso) < 600 || x.piccolo >= x.grande)) KO('7 ' + tag + ': descrizione non in grassetto o nome sotto non più piccolo ' + JSON.stringify(viste));
        // «Apri» su ogni file del progetto
        const n = await s.page.evaluate(() => { const b = Array.from(document.querySelectorAll('#cmd-cantiere .cant-riga')).filter(r => r.textContent.includes('📐')).map(r => r.querySelector('button')); b.forEach(x => x.click()); return b.length; });
        await attendiQuiete(s.stato, 1500);
        const aperti = await s.page.evaluate(async () => Promise.all(window.__aperti.map(u => fetch(u).then(r => r.status).catch(e => 'errore ' + e.message))));
        if (aperti.length !== n || aperti.some(x => x !== 200)) KO('7 ' + tag + ': «Apri» ' + JSON.stringify(aperti) + ' su ' + n + ' bottoni');
        else righe.push('   «Apri» sui ' + n + ' file: link firmato aperto (200) per ognuno');
        // a 390 px: righe dentro lo schermo
        const fuori = await s.page.evaluate(() => Array.from(document.querySelectorAll('#cmd-cantiere .cant-riga')).filter(r => r.getBoundingClientRect().right > innerWidth + 0.5).length);
        if (fuori) KO('7 ' + tag + ': ' + fuori + ' righe degli allegati escono dallo schermo');
        await s.page.evaluate(() => { const r = Array.from(document.querySelectorAll('#cmd-cantiere .cant-riga')).find(x => x.textContent.includes('📐')); if (r) r.scrollIntoView({ block: 'start' }); });
        await attendi(300);
        await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'scheda-cantiere-capo-tecnico-' + larghezza + 'px.png') });
        controllaErrori(s, tag, KO);
        await chiudi(s);
      }
      // tecnico: oggi non ha la pagina Commesse e il database non gli dà la commessa né la scheda cantiere
      {
        const s = await apriSito(browser, url); sessioni.push(s);
        await s.page.setViewport({ width: 390, height: 844 });
        await login(s, tec);
        const x = await s.page.evaluate(async c => {
          const pagina = typeof canAccessPage === 'function' ? canAccessPage('commesse') : null;
          const r1 = await db.from('commesse').select('id').eq('id', c);
          const r2 = await db.rpc('scheda_cantiere_commessa', { p_commessa_id: c });
          return { pagina, righe: (r1.data || []).length, rpc: r2.error ? r2.error.message : 'ok' };
        }, commessa);
        s.stato.rete = s.stato.rete.filter(r => !/scheda_cantiere_commessa/.test(r.dove)); // rifiuto atteso
        osservazioni.push('tecnico (390 px): pagina Commesse ' + (x.pagina ? 'accessibile' : 'non accessibile') + ', commessa letta ' + x.righe + ' righe, scheda_cantiere_commessa: ' + x.rpc + ' → il tecnico non vede la scheda cantiere né i file del progetto (non dipende da questo cambio)');
        controllaErrori(s, 'tecnico', KO);
        await chiudi(s);
      }
    }
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      if (commessa) psqlAdmin(`set session_replication_role = replica; delete from public.commesse where id = ${q(commessa)}`);
      if (preventivo) psqlAdmin(`set session_replication_role = replica; delete from public.preventivi where id = ${q(preventivo)}`);
      psql(`delete from public.progetti_tecnici_allegati where progetto_id in (select id from public.progetti_tecnici where cliente_id = ${q(cli)})`);
      psql(`delete from public.progetti_tecnici where cliente_id = ${q(cli)}`);
      psql(`delete from public.sedi_cliente where cliente_id = ${q(cli)}`);
      psql(`delete from public.clienti where id = ${q(cli)}`);
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (osservazioni.length) console.log('\nOSSERVAZIONI (non fanno fallire la prova):\n- ' + osservazioni.join('\n- '));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK');
  process.exit(0);
})();
