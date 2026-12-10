#!/usr/bin/env node
// Lavori sull'interfaccia (10/12, commit 46ae939): riquadro «📐 Progetto
// tecnico» in cima alle schede di rilievo (js/149: segnaposto
// #mrt-progetto-scheda da htmlBarraSchedeRilievo di js/18a e, per il blocco
// comune, dopo disegnaSchedaMotore di js/56) e «Cos'è?» + nota sui file
// aggiunti nella verifica tecnica dell'ingegnere (js/17
// disegnaFileSceltiVerifica, #mvt-file-scelti, ambito 'verifica:<progetto>'
// in localStorage toli_descrizioni_file_progetto). Nessun SQL.
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE e su una COPIA
// (SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>; con il
// database postgres il test non parte). Lo storage non c'è in locale: i
// caricamenti si intercettano, i link firmati si aprono solo per i percorsi
// caricati o preparati in questa prova.
// Casi:
//  1. ingegnere 1280 px: progetto in verifica con 3 file («Computo metrico ·
//     piano terra ▸ x.pdf», «lato nord ▸ y.png», «z.pdf») e materiali su 2
//     righe; schede del motore porte REI ed estintori, Cartellonistica,
//     blocco comune e modulo di prima (js/18a, sola lettura): riquadro chiuso
//     con titolo e «3 file», aperto con tutto, Apri, stato aperto/chiuso
//     ricordato tra «Scheda 1» e «+ Nuova scheda»; dati salvati identici a
//     quelli di una scheda salvata senza aprire il riquadro.
//  2. Rilevazione incendi fuori dal progetto (contestoSchedaRilevazione
//     'preventivo', commerciale): niente riquadro.
//  3. verifica tecnica: 2 file, uno con «Disegno tecnico» + nota scritta
//     lettera per lettera, uno senza; Salva bozza → nomi nel database,
//     «Allegati già presenti» con la descrizione in grassetto, campi vuoti.
//  4. a 390 px riquadro e righe dei file dentro lo schermo; nessun errore
//     JavaScript, console o rete. In più: allegati non leggibili («File non
//     leggibili da qui»), titolare, cache di 60 s dopo un caricamento.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=<copia> node progetto-nelle-schede.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-progetto-nelle-schede');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA SCHEDE PROG';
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
    // Prova «File non leggibili da qui»: la lettura degli allegati risponde 403 (voluto, non conta come errore)
    if (stato.bloccaAllegati && req.method() === 'GET' && url.pathname === '/rest/v1/progetti_tecnici_allegati') {
      stato.allegatiBloccati++;
      return req.respond(json(403, { code: '42501', message: 'permission denied for table progetti_tecnici_allegati (prova)' }));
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
  const stato = { dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], aperti: [], agitoCome: 0, agitoComeValori: new Set(), bloccaAllegati: false, allegatiBloccati: 0 };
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

// ── Prova: progetto tecnico nelle schede di rilievo ────────────────────
const zlib = require('zlib');
const DB_NOME = CONF.SMOKE_DB_NAME || 'postgres';
if (DB_NOME === 'postgres') fermati('serve una COPIA del database di prova (SMOKE_DB_NAME=<copia>), mai il database postgres');
const SUFFISSO = String(Date.now()).slice(-6);
const q = x => "'" + String(x).replace(/'/g, "''") + "'";
const NOME = x => ETICHETTA + ' ' + x + ' ' + SUFFISSO;
const CHIAVE_LS = 'toli_descrizioni_file_progetto';
const MATERIALI = 'Porte REI: EI 60 battente singolo\nEstintori: polvere 6 kg';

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
    // Apri: il link firmato si ricorda invece di aprire una scheda nuova
    window.__aperti = [];
    window.open = function(u) { window.__aperti.push(String(u)); return null; };
  });
}
async function prendiToast(s) { return s.page.evaluate(() => { const x = (window.__toast || []).slice(); if (window.__toast) window.__toast.length = 0; return x; }); }
async function scrivi(s, id, testo) {
  await s.page.evaluate(id => { document.getElementById(id).value = ''; }, id);
  await s.page.type('#' + id, testo);
}
function controllaErrori(s, chi, KO) {
  if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | '));
  if (s.stato.console.length) KO('errori in console (' + chi + '): ' + s.stato.console.slice(0, 5).join(' | '));
  if (s.stato.rete.length) KO('richieste in errore (' + chi + '): ' + JSON.stringify(s.stato.rete.slice(0, 5)));
}
const uguali = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Aspetta il riquadro disegnato (setTimeout 0 + lettura del progetto)
async function attendiRiquadro(s, ms) {
  try {
    await s.page.waitForFunction(() => { const b = document.getElementById('mrt-progetto-scheda'); return b && b.style.display !== 'none' && b.querySelector('details'); }, { timeout: ms || 8000 });
    return true;
  } catch (e) { return false; }
}
const leggiRiquadro = s => s.page.evaluate(() => {
  const box = document.getElementById('mrt-progetto-scheda');
  if (!box) return null;
  const d = box.querySelector('details');
  const cont = document.getElementById('mrt-content');
  const figli = Array.from(cont.children);
  return {
    quanti: document.querySelectorAll('#mrt-progetto-scheda').length,
    visibile: box.style.display !== 'none',
    posizione: figli.indexOf(box),
    primoFiglio: figli[0] ? (figli[0].id || figli[0].className) : '',
    aperto: !!(d && d.open),
    summary: d ? d.querySelector('summary').textContent.replace(/\s+/g, ' ').trim() : '',
    testo: box.innerText,
    materiali: Array.from(box.querySelectorAll('div')).filter(x => /^• /.test(x.textContent) && !x.children.length).map(x => x.textContent.trim()),
    file: Array.from(box.querySelectorAll('button[data-path]')).map(b => {
      const r = b.parentElement, testo = r.firstElementChild;
      const bold = testo.querySelector('b'), sotto = testo.querySelector('b + div');
      return { descrizione: bold ? bold.textContent : '', nome: sotto ? sotto.textContent : testo.textContent.replace(/^\S+\s/, '').trim(), path: b.dataset.path, icona: testo.textContent.trim().split(/\s/)[0] };
    }),
    campiNelRiquadro: box.querySelectorAll('input,select,textarea').length
  };
});
async function apriChiudiRiquadro(s, aperto) {
  await s.page.evaluate(aperto => { const d = document.getElementById('mrt-progetto-dettagli'); if (d && d.open !== aperto) d.querySelector('summary').click(); }, aperto);
  await attendi(250);
}
const finestraAperta = (s, id) => s.page.evaluate(id => ge(id).classList.contains('on'), id);
async function premi(s, sel, attesa) {
  const ok = await s.page.evaluate(sel => { const b = document.querySelector(sel); if (!b) return false; b.click(); return true; }, sel);
  if (!ok) throw new Error('bottone non trovato: ' + sel);
  await attendiQuiete(s.stato, attesa || 900);
}
async function chiudiScheda(s) {
  await s.page.evaluate(() => { if (typeof chiudiSchedaMotore === 'function' && document.getElementById('msm-motore')) chiudiSchedaMotore(); else { schedaRilievoAperta = null; closeM('m-rilievo-tecnico'); } });
  await attendiQuiete(s.stato, 600);
}
// Apre la verifica tecnica del progetto (come dalla lista dell'ingegnere) e poi la scheda col bottone della finestra
async function apriVerifica(s, id) {
  await s.page.evaluate(async id => { await apriVerificaTecnica(id); }, id);
  await attendiQuiete(s.stato, 900);
}
async function bottoneScheda(s, funzione) {
  await premi(s, '#mvt-bottoni-schede button[onclick^="' + funzione + '"]', 1500);
  await s.page.waitForFunction(() => document.getElementById('m-rilievo-tecnico').classList.contains('on') && document.getElementById('mrt-content').querySelector('#msm-motore, .rap-section, #rsm-barra'), { timeout: 15000 });
}
const datiScheda = (id, famiglia) => psql(`select coalesce(json_agg(dati order by numero)::text, '[]') from public.progetti_tecnici_schede where progetto_tecnico_id = ${q(id)} and famiglia = ${q(famiglia)}`);
const allegatiDb = id => psql(`select nome_file || '|' || storage_path from public.progetti_tecnici_allegati where progetto_id = ${q(id)} order by caricato_il, nome_file`).split('\n').filter(Boolean).map(x => { const i = x.lastIndexOf('|'); return { nome: x.slice(0, i), path: x.slice(i + 1) }; });
// Riquadro dentro lo schermo (telefono)
const misureRiquadro = s => s.page.evaluate(() => {
  const box = document.getElementById('mrt-progetto-scheda');
  const R = e => e.getBoundingClientRect();
  const b = R(box), W = innerWidth;
  const dentro = r => r.left >= -0.5 && r.right <= W + 0.5;
  const righe = Array.from(box.querySelectorAll('button[data-path]')).map(x => ({ riga: R(x.parentElement), btn: R(x) }));
  const mb = box.closest('.mb') || box.closest('.mbg');
  return {
    box: dentro(b), larghezza: Math.round(b.width), schermo: W,
    righe: righe.every(x => dentro(x.riga) && dentro(x.btn) && x.btn.right <= x.riga.right + 0.5),
    bottoni: righe.map(x => Math.round(x.btn.width) + 'x' + Math.round(x.btn.height)),
    summary: dentro(R(box.querySelector('summary'))),
    scorreInLargo: mb ? mb.scrollWidth > mb.clientWidth + 1 : null,
    paginaInLargo: document.documentElement.scrollWidth > W + 1
  };
});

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
  const ing = primo('ingegnere'), rap = primo('rappresentante'), tit = primo('titolare'), com = primo('commerciale');
  if (!ing || !rap || !tit || !com) fermati('servono ingegnere, rappresentante, titolare e commerciale attivi');

  const F = {};
  const scriviFile = (nome, dati) => { const p = path.join(CARTELLA_OUT, 'file', nome); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, dati); F[nome] = p; return p; };
  scriviFile('sezione-scala.pdf', pdfProva('sezione scala'));
  scriviFile('foto-centrale.png', png(30, 120, 200));
  scriviFile('vista-telefono.png', png(200, 120, 30));

  // Dati di prova: cliente, progetto A (3 file, materiali su 2 righe) e B (nessun file), in verifica tecnica
  const cli = psql(`insert into public.clienti (ragione_sociale, rappresentante_id, stato, referente_nome, referente_telefono) values (${q(NOME('cliente'))}, ${q(rap.id)}, 'attivo', 'Mario Prova', '050 123456') returning id`).split('\n')[0];
  psql(`insert into public.sedi_cliente (cliente_id, tipo, via, citta) values (${q(cli)}, 'operativa', 'Via delle Prove 1', 'Pisa')`);
  const nuovoProgetto = (titolo, materiali) => psql(`insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, materiali_note, stato)
    values (${q(cli)}, ${q(rap.id)}, ${q(titolo)}, 'Porte REI / tagliafuoco', ${q('Tre porte REI al piano terra.\nVerificare il vano scala.')}, ${materiali === null ? 'null' : q(materiali)}, 'in_verifica_tecnica') returning id`).split('\n')[0];
  const titoloA = NOME('progetto A'), titoloB = NOME('progetto B');
  const A = nuovoProgetto(titoloA, MATERIALI), B = nuovoProgetto(titoloB, MATERIALI);
  const FILE_A = [
    ['Computo metrico · piano terra ▸ x.pdf', 'application/pdf', 'x.pdf'],
    ['lato nord ▸ y.png', 'image/png', 'y.png'],
    ['z.pdf', 'application/pdf', 'z.pdf']
  ];
  const pathA = FILE_A.map((f, i) => {
    const p = rap.id + '/' + A + '/' + (1700000000000 + i) + '_' + f[2];
    psql(`insert into public.progetti_tecnici_allegati (progetto_id, nome_file, storage_path, mime_type, dimensione, caricato_da, caricato_il)
      values (${q(A)}, ${q(f[0])}, ${q(p)}, ${q(f[1])}, 1234, ${q(rap.id)}, now() - interval '${10 - i} minutes')`);
    return p;
  });
  const preparati = pathA.map(p => 'progetti-tecnici/' + p);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    // ════ Caso 1 e 3: ingegnere a 1280 px ════════════════════════════════
    {
      const s = await apriSito(browser, url); sessioni.push(s);
      s.stato.caricamenti.push(...preparati);
      await s.page.setViewport({ width: 1280, height: 900 });
      await login(s, ing);
      await registraToast(s);
      const tag = 'ingegnere (1280 px)';

      // 1a. B, porte REI nel motore, riquadro mai aperto: scheda di confronto
      await apriVerifica(s, B);
      await bottoneScheda(s, 'apriSchedaPorteReiIngegnere');
      const motore = await s.page.evaluate(() => !!document.getElementById('msm-motore'));
      righe.push('1. ' + tag + ': «Porte REI» dalla verifica tecnica apre ' + (motore ? 'il motore delle schede (js/56, lavorazioni migrate nel database di prova)' : 'la scheda di js/18a'));
      if (!(await attendiRiquadro(s))) KO('1 ' + tag + ': riquadro non disegnato nella scheda porte REI di B');
      let r = await leggiRiquadro(s);
      if (!r || r.aperto) KO('1 ' + tag + ': riquadro di B non chiuso all’apertura ' + JSON.stringify(r && r.summary));
      if (r && (r.summary !== '📐 Progetto tecnico: ' + titoloB)) KO('1 ' + tag + ': titolo del riquadro senza file «' + (r && r.summary) + '» (atteso senza «· N file»)');
      else righe.push('   B (nessun file): riquadro chiuso «' + r.summary + '», in cima (figlio ' + r.posizione + ' di #mrt-content)');
      const COMPILA = async () => {
        await s.page.select('#msm-c-tipo_intervento', 'fornitura_e_posa');
        await s.page.select('#msm-c-rei', 'rei_60');
        await s.page.select('#msm-c-tipologia', 'battente_singolo');
        await scrivi(s, 'msm-c-quantita', '2');
        await scrivi(s, 'msm-c-larghezza', '92,5');
        await scrivi(s, 'msm-c-altezza', '210');
      };
      await COMPILA();
      await prendiToast(s);
      await premi(s, '#msm-salva', 2500);
      const toastB = await prendiToast(s);
      const datiB = datiScheda(B, 'porte_rei');
      if (datiB === '[]') KO('1 ' + tag + ': scheda di B non salvata (toast ' + JSON.stringify(toastB) + ')');
      await chiudiScheda(s);
      await s.page.evaluate(() => closeM('m-verifica-tecnica'));

      // 1b. A, porte REI: riquadro chiuso, poi aperto con tutto
      await apriVerifica(s, A);
      await bottoneScheda(s, 'apriSchedaPorteReiIngegnere');
      if (!(await attendiRiquadro(s))) KO('1 ' + tag + ': riquadro non disegnato nella scheda porte REI di A');
      r = await leggiRiquadro(s);
      const summaryAtteso = '📐 Progetto tecnico: ' + titoloA + ' · 3 file';
      if (!r || r.aperto || r.summary !== summaryAtteso || r.quanti !== 1) KO('1 ' + tag + ': riquadro di A chiuso atteso «' + summaryAtteso + '», trovato ' + JSON.stringify(r && { aperto: r.aperto, summary: r.summary, quanti: r.quanti }));
      else righe.push('   A: riquadro chiuso «' + r.summary + '», uno solo, in cima (figlio ' + r.posizione + ')');
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'porte-rei-chiuso-1280px.png') });
      await apriChiudiRiquadro(s, true);
      r = await leggiRiquadro(s);
      const nomeCliente = NOME('cliente');
      const fileAttesi = [
        { descrizione: 'Computo metrico · piano terra', nome: 'x.pdf', path: pathA[0], icona: '📄' },
        { descrizione: 'lato nord', nome: 'y.png', path: pathA[1], icona: '🖼️' },
        { descrizione: '', nome: 'z.pdf', path: pathA[2], icona: '📄' }
      ];
      const problemi = [];
      if (!r.aperto) problemi.push('non si apre');
      if (!r.testo.includes(nomeCliente + ' · Porte REI / tagliafuoco')) problemi.push('cliente · tipologia');
      if (!r.testo.includes('Tre porte REI al piano terra.\nVerificare il vano scala.')) problemi.push('descrizione su 2 righe');
      if (!uguali(r.materiali, ['• Porte REI: EI 60 battente singolo', '• Estintori: polvere 6 kg'])) problemi.push('materiali ' + JSON.stringify(r.materiali));
      if (!uguali(r.file, fileAttesi)) problemi.push('file ' + JSON.stringify(r.file));
      if (r.campiNelRiquadro) problemi.push(r.campiNelRiquadro + ' campi modificabili nel riquadro');
      if (problemi.length) KO('1 ' + tag + ': riquadro aperto: ' + problemi.join('; '));
      else righe.push('   aperto: cliente · tipologia, descrizione su 2 righe, 2 materiali in 2 righe, 3 file (descrizione in grassetto + nome sotto; «z.pdf» senza descrizione; icona 🖼️ per y.png), nessun campo modificabile');
      await s.page.evaluate(() => document.getElementById('mrt-progetto-scheda').scrollIntoView({ block: 'start' }));
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'porte-rei-aperto-1280px.png') });
      // Apri
      await s.page.evaluate(p => { document.querySelector('#mrt-progetto-scheda button[data-path="' + p + '"]').click(); }, pathA[0]);
      await attendiQuiete(s.stato, 800);
      const aperti = await s.page.evaluate(() => window.__aperti.splice(0));
      const risposta = aperti[0] ? await s.page.evaluate(async u => { const x = await fetch(u); return x.status + ' ' + (await x.text()); }, aperti[0]) : '';
      if (aperti.length !== 1 || !aperti[0].includes(encodeURI(pathA[0]).replace(/%20/g, '%20')) || risposta !== '200 contenuto di prova') KO('1 ' + tag + ': Apri: ' + JSON.stringify({ aperti, risposta, toast: await prendiToast(s) }));
      else righe.push('   «Apri» su x.pdf: link firmato del bucket progetti-tecnici per quel percorso, aperto in una scheda nuova (risposta ' + risposta + ')');

      // Salvataggio con il riquadro aperto: dati identici alla scheda di B
      await COMPILA();
      await prendiToast(s);
      await premi(s, '#msm-salva', 2500);
      const toastA = await prendiToast(s);
      const datiA = datiScheda(A, 'porte_rei');
      if (datiA === '[]' || datiA !== datiB) KO('1 ' + tag + ': dati salvati con il riquadro aperto diversi da quelli senza riquadro\n   A=' + datiA + '\n   B=' + datiB + '\n   toast ' + JSON.stringify(toastA));
      else righe.push('   «💾 Salva scheda» con il riquadro aperto: ' + JSON.stringify(toastA.filter(t => /salvat/i.test(t))) + '; dati nel database identici a quelli della scheda di B salvata senza aprirlo (' + datiA.length + ' caratteri, nessuna chiave in più)');
      r = await leggiRiquadro(s);
      if (!r || !r.aperto || r.quanti !== 1) KO('1 ' + tag + ': dopo il salvataggio il riquadro ' + JSON.stringify(r && { aperto: r.aperto, quanti: r.quanti }));
      else righe.push('   dopo il salvataggio la scheda si ridisegna e il riquadro resta aperto');

      // «+ Nuova scheda» e ritorno a «Scheda 1»: stato aperto/chiuso ricordato
      await premi(s, '#rsm-tab-nuova', 1200);
      await attendiRiquadro(s);
      const r2 = await leggiRiquadro(s);
      await premi(s, '#rsm-tab-1', 1200);
      await attendiRiquadro(s);
      const r1 = await leggiRiquadro(s);
      await apriChiudiRiquadro(s, false);
      await premi(s, '#rsm-tab-2', 1200);
      await attendiRiquadro(s);
      const r3 = await leggiRiquadro(s);
      if (!r2 || !r2.aperto || !r1 || !r1.aperto || !r3 || r3.aperto) KO('1 ' + tag + ': stato ricordato tra le schede: nuova ' + (r2 && r2.aperto) + ', scheda 1 ' + (r1 && r1.aperto) + ', chiuso e poi scheda 2 ' + (r3 && r3.aperto));
      else righe.push('   «+ Nuova scheda» e «Scheda 1»: riquadro ancora aperto; chiuso e passato a «Scheda 2»: resta chiuso');
      await apriChiudiRiquadro(s, true);

      // Modulo di prima (js/18a in sola lettura)
      await premi(s, '#rsm-tab-1', 1200);
      const conPrima = await s.page.evaluate(() => !!document.getElementById('msm-modulo-prima'));
      if (conPrima) {
        await premi(s, '#msm-modulo-prima', 1500);
        await attendiRiquadro(s);
        r = await leggiRiquadro(s);
        const so = await s.page.evaluate(() => ({ sola: !!document.getElementById('msm-sola-lettura'), titolo: (document.querySelector('#mrt-content [style*="font-size:16px"]') || {}).textContent }));
        if (!r || r.quanti !== 1 || !r.aperto || r.file.length !== 3) KO('1 ' + tag + ': modulo di prima porte REI: riquadro ' + JSON.stringify(r && { quanti: r.quanti, aperto: r.aperto, file: r.file.length }));
        else righe.push('   «👁 Modulo di prima» (js/18a apriSchedaPorteRei, ' + (so.sola ? 'in sola lettura' : 'modificabile') + '): riquadro c’è, aperto, 3 file (posizione ' + r.posizione + ', primo elemento «' + r.primoFiglio + '»)');
        // Apri anche qui (i bottoni della sola lettura sono nascosti solo se salvano)
        await s.page.evaluate(p => { document.querySelector('#mrt-progetto-scheda button[data-path="' + p + '"]').click(); }, pathA[1]);
        await attendiQuiete(s.stato, 700);
        const ap2 = await s.page.evaluate(() => window.__aperti.splice(0));
        if (ap2.length !== 1) KO('1 ' + tag + ': Apri nel modulo di prima non risponde ' + JSON.stringify(await prendiToast(s)));
        else righe.push('   «Apri» funziona anche nel modulo di prima in sola lettura');
        await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'porte-rei-modulo-di-prima-1280px.png') });
      } else osservazioni.push('bottone «👁 Modulo di prima» non presente: js/18a porte REI non provata da qui');
      await chiudiScheda(s); // la scheda 2 nuova non salvata: conferma accettata

      // Estintori (motore) e il suo modulo di prima
      await bottoneScheda(s, 'apriSchedaEstintoriIngegnere');
      if (!(await attendiRiquadro(s))) KO('1 ' + tag + ': riquadro non disegnato nella scheda estintori');
      r = await leggiRiquadro(s);
      const famE = await s.page.evaluate(() => (document.getElementById('msm-motore') || {}).dataset ? document.getElementById('msm-motore').dataset.famiglia : 'js18a');
      if (!r || !r.aperto || r.summary !== summaryAtteso || r.file.length !== 3) KO('1 ' + tag + ': estintori: ' + JSON.stringify(r && { aperto: r.aperto, summary: r.summary, file: r.file.length }));
      else righe.push('   Estintori (' + famE + '): riquadro c’è, già aperto (stato ricordato da porte REI), 3 file');
      if (await s.page.evaluate(() => !!document.getElementById('msm-modulo-prima'))) {
        await premi(s, '#msm-modulo-prima', 1500);
        await attendiRiquadro(s);
        r = await leggiRiquadro(s);
        if (!r || r.quanti !== 1 || r.file.length !== 3) KO('1 ' + tag + ': modulo di prima estintori: ' + JSON.stringify(r && { quanti: r.quanti, file: r.file.length }));
        else righe.push('   «👁 Modulo di prima» estintori (js/18a apriSchedaEstintori): riquadro c’è');
      }
      await chiudiScheda(s);

      // Altre schede: compartimentazione (bottone della verifica), Cartellonistica (solo motore), blocco comune
      await bottoneScheda(s, 'apriSchedaCompartimentazioneIngegnere');
      const okComp = await attendiRiquadro(s);
      r = await leggiRiquadro(s);
      if (!okComp || !r || r.quanti !== 1) KO('1 ' + tag + ': compartimentazione senza riquadro');
      else righe.push('   Compartimentazione: riquadro c’è');
      await chiudiScheda(s);
      const cartello = await s.page.evaluate(async id => { try { await apriSchedaMotore(id, 'cartellonistica'); return !!document.getElementById('msm-motore'); } catch (e) { return 'errore ' + e.message; } }, A);
      if (cartello === true) {
        const ok = await attendiRiquadro(s);
        r = await leggiRiquadro(s);
        if (!ok || !r || r.quanti !== 1) KO('1 ' + tag + ': Cartellonistica (motore) senza riquadro');
        else righe.push('   Cartellonistica (lavorazione solo del motore): riquadro c’è');
        await chiudiScheda(s);
      } else osservazioni.push('Cartellonistica non apribile: ' + cartello);
      await s.page.evaluate(async id => { await apriSchedaMotore(id, 'comune', 1); }, A);
      await attendiQuiete(s.stato, 900);
      const okComune = await attendiRiquadro(s);
      r = await leggiRiquadro(s);
      const barra = await s.page.evaluate(() => !!document.getElementById('rsm-barra'));
      if (!okComune || !r || r.quanti !== 1 || r.posizione !== 0 || barra) KO('1 ' + tag + ': blocco comune: ' + JSON.stringify(r && { quanti: r.quanti, posizione: r.posizione }) + ' barra ' + barra);
      else righe.push('   📋 Blocco comune (senza barra delle schede): riquadro c’è, uno solo, primo elemento della finestra, aperto ' + r.aperto);
      // il blocco comune salvato: dati senza nulla del riquadro
      await scrivi(s, 'msm-c-chi_decide', 'Ing. Prova');
      await premi(s, '#msm-salva', 2500);
      const comune = datiScheda(A, 'comune');
      if (comune === '[]' || /Progetto tecnico|x\.pdf|Computo metrico/.test(comune)) KO('1 ' + tag + ': blocco comune salvato: ' + comune.slice(0, 300) + ' toast ' + JSON.stringify(await prendiToast(s)));
      else righe.push('   blocco comune salvato con il riquadro aperto: dati senza testi del riquadro');
      await chiudiScheda(s);

      // ── 3. verifica tecnica: due file, uno descritto ───────────────────
      await s.page.evaluate(() => closeM('m-verifica-tecnica'));
      await apriVerifica(s, B);
      const input = await s.page.$('#mvt-file');
      await input.uploadFile(F['sezione-scala.pdf'], F['foto-centrale.png']);
      await attendi(400);
      let rv = await s.page.evaluate(() => Array.from(document.querySelectorAll('#mvt-file-scelti .mp-file-scelto')).map(r => ({ nome: r.firstElementChild.textContent.trim(), menu: !!r.querySelector('.mp-file-descrizione select'), nota: !!r.querySelector('.mp-file-descrizione input') })));
      if (rv.length !== 2 || !rv.every(x => x.menu && x.nota)) KO('3 ' + tag + ': righe dei file scelti ' + JSON.stringify(rv));
      else righe.push('3. ' + tag + ': 2 file scelti in «Allegati tecnici aggiuntivi»: sotto ognuno «Cos’è?» e la nota ' + JSON.stringify(rv.map(x => x.nome)));
      const riga1 = await s.page.evaluateHandle(() => Array.from(document.querySelectorAll('#mvt-file-scelti .mp-file-scelto')).find(r => r.textContent.includes('sezione-scala.pdf')));
      await (await riga1.$('select')).select('Disegno tecnico');
      const nota = await riga1.$('input');
      await nota.click();
      const TESTO = 'sezione A-A vano scala';
      await s.page.keyboard.type(TESTO, { delay: 55 });
      await attendi(300);
      const scritto = await s.page.evaluate(() => { const r = Array.from(document.querySelectorAll('#mvt-file-scelti .mp-file-scelto')).find(r => r.textContent.includes('sezione-scala.pdf')); const i = r.querySelector('input'); return { nota: i.value, fuoco: document.activeElement === i, tipo: r.querySelector('select').value }; });
      const ls = await s.page.evaluate((k, b) => (JSON.parse(localStorage.getItem(k) || '{}') || {})['verifica:' + b] || null, CHIAVE_LS, B);
      if (scritto.nota !== TESTO || !scritto.fuoco || scritto.tipo !== 'Disegno tecnico') KO('3 ' + tag + ': nota scritta lettera per lettera ' + JSON.stringify(scritto));
      else righe.push('   «Disegno tecnico» + nota scritta lettera per lettera «' + scritto.nota + '»: nessuna lettera persa, fuoco nel campo; in localStorage ambito verifica:<B> ' + JSON.stringify(ls && Object.values(ls)));
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'verifica-file-scelti-1280px.png') });
      await prendiToast(s);
      const caricatiPrima = s.stato.caricamenti.length;
      await premi(s, '#m-verifica-tecnica button[onclick="salvaBozzaVerifica()"]', 2500);
      await s.page.waitForFunction(() => (window.__toast || []).some(t => /Bozza verifica salvata|Errore/.test(t)), { timeout: 20000 }).catch(() => {});
      const toastV = await prendiToast(s);
      const all = allegatiDb(B);
      const nomi = all.map(x => x.nome).sort();
      const attesi = ['Disegno tecnico · sezione A-A vano scala ▸ sezione-scala.pdf', 'foto-centrale.png'].sort();
      const caricati = s.stato.caricamenti.slice(caricatiPrima);
      if (!uguali(nomi, attesi) || !all.every(x => caricati.includes('progetti-tecnici/' + x.path))) KO('3 ' + tag + ': nomi nel database ' + JSON.stringify(nomi) + ' (attesi ' + JSON.stringify(attesi) + '), caricati ' + JSON.stringify(caricati) + ' toast ' + JSON.stringify(toastV));
      else righe.push('   «Salva bozza» (' + JSON.stringify(toastV) + '): nel database ' + JSON.stringify(nomi) + ', file caricati nei loro percorsi');
      const elenco = await s.page.evaluate(() => Array.from(document.querySelectorAll('#mvt-allegati > div')).filter(d => d.textContent.includes('📎')).map(d => ({ b: (d.querySelector('b') || {}).textContent || '', sotto: (d.querySelector('b + div') || {}).textContent || '', testo: d.textContent.replace(/\s+/g, ' ').trim() })));
      const eGiusto = elenco.some(x => x.b === 'Disegno tecnico · sezione A-A vano scala' && x.sotto === 'sezione-scala.pdf') && elenco.some(x => !x.b && x.testo === '📎 foto-centrale.png');
      if (!eGiusto) KO('3 ' + tag + ': «Allegati già presenti» ' + JSON.stringify(elenco));
      else righe.push('   «Allegati già presenti»: «Disegno tecnico · sezione A-A vano scala» in grassetto e «sezione-scala.pdf» sotto; «foto-centrale.png» col nome intero');
      const dopo = await s.page.evaluate((k, b) => ({ righe: document.querySelectorAll('#mvt-file-scelti .mp-file-scelto').length, input: document.getElementById('mvt-file').files.length, ls: Object.prototype.hasOwnProperty.call(JSON.parse(localStorage.getItem(k) || '{}') || {}, 'verifica:' + b), stato: null }), CHIAVE_LS, B);
      const statoB = psql(`select stato from public.progetti_tecnici where id = ${q(B)}`);
      if (dopo.righe || dopo.input || dopo.ls) KO('3 ' + tag + ': dopo il salvataggio campi non vuoti ' + JSON.stringify(dopo));
      else righe.push('   dopo: nessun file scelto, righe «Cos’è?» sparite, ambito tolto dal localStorage; stato del progetto ' + statoB);
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'verifica-dopo-bozza-1280px.png') });

      // In più: la scheda di B subito dopo il caricamento (cache di 60 s)
      await bottoneScheda(s, 'apriSchedaPorteReiIngegnere');
      await attendiRiquadro(s);
      r = await leggiRiquadro(s);
      if (r && !/· 2 file/.test(r.summary)) KO('3 ' + tag + ': riquadro della scheda di B aperto subito dopo aver caricato 2 file nella verifica: «' + r.summary + '» con ' + r.file.length + ' file (cache di 60 s di leggiProgettoPerSchede non svuotata dal caricamento)');
      else righe.push('   scheda di B riaperta subito dopo il caricamento: «' + (r && r.summary) + '»');
      await chiudiScheda(s);

      // In più: allegati non leggibili
      s.stato.bloccaAllegati = true;
      await s.page.evaluate(() => { PROGETTO_SCHEDE.cache = {}; });
      await apriVerifica(s, A);
      s.stato.rete = s.stato.rete.filter(x => !/progetti_tecnici_allegati/.test(x.dove));
      await bottoneScheda(s, 'apriSchedaPorteReiIngegnere');
      await attendiRiquadro(s);
      r = await leggiRiquadro(s);
      s.stato.bloccaAllegati = false;
      if (!r || !r.testo.includes('File non leggibili da qui') || /file$/.test(r.summary)) KO('1 ' + tag + ': allegati non leggibili: ' + JSON.stringify(r && { summary: r.summary, testo: r.testo.slice(-200) }));
      else righe.push('   allegati non leggibili (403 voluto su progetti_tecnici_allegati, ' + s.stato.allegatiBloccati + ' richieste): «File non leggibili da qui: aprili dalla scheda del progetto.», titolo senza conteggio; il resto del riquadro c’è');
      await chiudiScheda(s);
      await s.page.evaluate(() => { PROGETTO_SCHEDE.cache = {}; });
      controllaErrori(s, tag, KO);
      await chiudi(s);
    }

    // ════ Caso 4: ingegnere a 390 px ═════════════════════════════════════
    {
      const s = await apriSito(browser, url); sessioni.push(s);
      s.stato.caricamenti.push(...preparati);
      await s.page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      await login(s, ing);
      await registraToast(s);
      const tag = 'ingegnere (390 px)';
      await apriVerifica(s, A);
      await bottoneScheda(s, 'apriSchedaPorteReiIngegnere');
      if (!(await attendiRiquadro(s))) KO('4 ' + tag + ': riquadro non disegnato');
      await s.page.evaluate(() => document.getElementById('mrt-progetto-scheda').scrollIntoView({ block: 'start' }));
      await attendi(300);
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'porte-rei-chiuso-390px.png') });
      const chiuso = await misureRiquadro(s);
      await s.page.evaluate(() => document.querySelector('#mrt-progetto-dettagli summary').dispatchEvent(new MouseEvent('click', { bubbles: true })));
      await attendi(300);
      const r = await leggiRiquadro(s);
      const m = await misureRiquadro(s);
      await s.page.evaluate(() => document.getElementById('mrt-progetto-scheda').scrollIntoView({ block: 'start' }));
      await attendi(300);
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'porte-rei-aperto-390px.png') });
      if (!r || !r.aperto || !m.box || !m.righe || !m.summary || m.scorreInLargo || m.paginaInLargo || !chiuso.summary) KO('4 ' + tag + ': riquadro fuori dallo schermo ' + JSON.stringify({ chiuso, aperto: m }));
      else righe.push('4. ' + tag + ': riquadro largo ' + m.larghezza + ' px su ' + m.schermo + ', chiuso e aperto dentro lo schermo, righe dei file e «Apri» (' + m.bottoni.join(', ') + ' px) dentro, niente scorrimento in largo');
      await s.page.evaluate(p => { document.querySelector('#mrt-progetto-scheda button[data-path="' + p + '"]').click(); }, pathA[2]);
      await attendiQuiete(s.stato, 700);
      const ap = await s.page.evaluate(() => window.__aperti.splice(0));
      if (ap.length !== 1) KO('4 ' + tag + ': Apri non risponde'); else righe.push('   «Apri» su z.pdf dal telefono: link firmato aperto');
      await chiudiScheda(s);
      // verifica tecnica a 390 px
      await apriVerifica(s, A);
      const input = await s.page.$('#mvt-file');
      await input.uploadFile(F['vista-telefono.png']);
      await attendi(400);
      const mv = await s.page.evaluate(() => Array.from(document.querySelectorAll('#mvt-file-scelti .mp-file-scelto')).map(r => {
        const R = e => e.getBoundingClientRect(), W = innerWidth;
        const se = R(r.querySelector('select')), inp = R(r.querySelector('input')), c = R(r);
        return { dentro: c.left >= -0.5 && c.right <= W + 0.5 && se.right <= c.right + 0.5 && inp.right <= c.right + 0.5, menu: Math.round(se.width), nota: Math.round(inp.width) };
      }));
      await s.page.evaluate(() => document.getElementById('mvt-file-scelti').scrollIntoView({ block: 'center' }));
      await attendi(300);
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'verifica-file-scelti-390px.png') });
      if (mv.length !== 1 || !mv[0].dentro || mv[0].menu < 120 || mv[0].nota < 120) KO('4 ' + tag + ': riga del file nella verifica ' + JSON.stringify(mv));
      else righe.push('   verifica tecnica: riga del file con «Cos’è?» e nota dentro lo schermo (menu/nota ' + mv[0].menu + '/' + mv[0].nota + ' px)');
      await s.page.evaluate(() => { document.getElementById('mvt-file').value = ''; disegnaFileSceltiVerifica(); closeM('m-verifica-tecnica'); });
      controllaErrori(s, tag, KO);
      await chiudi(s);
    }

    // ════ Titolare 1280 px e caso 2 (commerciale, scheda dal preventivo) ═══
    {
      const s = await apriSito(browser, url); sessioni.push(s);
      s.stato.caricamenti.push(...preparati);
      await login(s, tit);
      await registraToast(s);
      await s.page.evaluate(async id => { await apriSchedaMotore(id, 'porte_rei'); }, A);
      const ok = await attendiRiquadro(s);
      const r = await leggiRiquadro(s);
      if (!ok || !r || r.file.length !== 3) KO('1 titolare (1280 px): riquadro ' + JSON.stringify(r && { summary: r.summary, file: r.file.length }));
      else righe.push('1. titolare (1280 px): scheda porte REI del motore con il riquadro «' + r.summary + '»');
      await chiudiScheda(s);
      controllaErrori(s, 'titolare', KO);
      await chiudi(s);
    }
    {
      const s = await apriSito(browser, url); sessioni.push(s);
      await login(s, com);
      await registraToast(s);
      const prev = psql(`select id from public.preventivi order by creato_il desc nulls last limit 1`);
      if (!prev) osservazioni.push('2: nessun preventivo nel database di prova');
      else {
        const x = await s.page.evaluate(async id => {
          currentPreventivoId = id;
          contestoSchedaRilevazione = 'preventivo';
          await apriSchedaRilevazioneIncendi();
          const box = document.getElementById('pvd-schede-content');
          return { titolo: box.textContent.includes('Rilevazione incendi'), riquadro: document.querySelectorAll('#mrt-progetto-scheda').length, barra: !!box.querySelector('#rsm-barra') };
        }, prev);
        await attendi(400);
        const dopo = await s.page.evaluate(() => document.querySelectorAll('#mrt-progetto-scheda').length);
        if (!x.titolo || x.riquadro || dopo) KO('2 commerciale: Rilevazione incendi fuori dal progetto ' + JSON.stringify(x) + ' dopo ' + dopo);
        else righe.push('2. commerciale (1280 px): «Rilevazione incendi» con contestoSchedaRilevazione «preventivo» (#pvd-schede-content): scheda disegnata, niente riquadro né barra');
      }
      controllaErrori(s, 'commerciale', KO);
      await chiudi(s);
    }
  } catch (e) {
    KO('ERRORE DELLA PROVA: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    // Pulizia dei dati di prova
    try {
      psql(`delete from public.progetti_tecnici_schede where progetto_tecnico_id in (${q(A)}, ${q(B)})`);
      psql(`delete from public.progetti_tecnici_allegati where progetto_id in (${q(A)}, ${q(B)})`);
      psql(`delete from public.progetti_tecnici where id in (${q(A)}, ${q(B)})`);
      psql(`delete from public.sedi_cliente where cliente_id = ${q(cli)}`);
      psql(`delete from public.clienti where id = ${q(cli)}`);
      righe.push('Pulizia: dati di prova tolti dalla copia');
    } catch (e) { osservazioni.push('pulizia incompleta: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (osservazioni.length) console.log('\nOSSERVAZIONI:\n- ' + osservazioni.join('\n- '));
  console.log('\nSchermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nESITO: TUTTO OK');
})();
