#!/usr/bin/env node
// F20.14 link di caricamento del subappaltatore (sql/182 + js/131 + js/02), SOLO DATABASE LOCALE.
// Capo tecnico a 390 px: crea il link per un subappaltatore della squadra. Subappaltatore a 390 px, senza login,
// con il link: vede solo codice e posizioni, carica foto (una grande, rimpicciolita); lo storage locale usa la
// regola vera (anon + x-carica-token). Le foto compaiono nella posizione, «da assegnare», e non contano; il capo
// tecnico assegna a un punto della checklist, a una posizione, scarta. Revoca (titolare), fine lavori, token
// inesistente: stessa pagina. Da console: rifiuti di anon, rappresentante, segreteria, tecnico. Senza sql/182: niente.
// Uso: cd test && node link-caricamento.spec.js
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
const CARTELLA_OUT = CONF.PROM_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-link-caricamento');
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
  // «senza sql/182»: le funzioni non ci sono
  if (stato.senza182 && /^\/rest\/v1\/rpc\/(link_caricamento_[a-z]+|crea_link_caricamento|prenota_foto_link|conferma_foto_link)$/.test(p)) {
    return json(404, { code: 'PGRST202', message: 'Could not find the function (prova senza sql/182)' });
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
    // Caricamento senza login (F20.14): con le regole vere del database (anon + x-carica-token)
    if (metodo === 'POST' && m && !m[1]) {
      const sl = m[2].indexOf('/');
      const chi = verifica((h.authorization || '').replace(/^Bearer\s+/i, ''));
      const tipo = (/Content-Type:\s*(image\/[a-z]+)/i.exec(req.postData() || '') || [])[1] || h['content-type'] || '';
      const valori = q(m[2].slice(0, sl)) + ', ' + q(m[2].slice(sl + 1)) + ', ' + q(JSON.stringify({ mimetype: stato.tipoFile || tipo, size: stato.pesoFile || 1234 }));
      stato.richiesteFile.push({ percorso: m[2], token: !!h['x-carica-token'], login: !!(chi && chi.sub) });
      if (chi && chi.sub) return json(403, { statusCode: '403', error: 'Unauthorized', message: 'prova: caricamento con login non previsto' });
      try {
        psql("begin; select set_config('request.headers', " + q(JSON.stringify({ 'x-carica-token': h['x-carica-token'] || '' })) + ", true); set local role anon; insert into storage.objects (bucket_id, name, metadata) values (" + valori + "); commit", 'supabase_admin');
      } catch (e) { return json(400, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }); }
      stato.caricamenti.push(m[2]); return json(200, { Key: m[2], Id: crypto.randomUUID() });
    }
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

async function apriSito(browser, url, opzioni) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], richiesteFile: [], scaricati: [], agitoCome: 0, agitoComeValori: new Set() };
  Object.assign(stato, opzioni || {});
  const page = await preparaPagina(contesto, stato);
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  if (!/[?&]carica=/.test(url)) await page.waitForFunction(() => getComputedStyle(document.getElementById('lp')).display !== 'none', { timeout: 20000 });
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
const CONTA_TUTTE = "select string_agg(t || '=' || n, ',' order by t) from (select table_name as t, (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.' || quote_ident(table_name), false, true, '')))[1]::text as n from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' and table_name <> 'registro_azioni') x";
const zlib = require('zlib');
// PNG di rumore (non si comprime): w x h
function pngRumore(w, h) {
  const tab = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = b => { let c = 0xffffffff; for (const x of b) c = tab[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const pezzo = (tipo, dati) => { const t = Buffer.concat([Buffer.from(tipo), dati]); const l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(dati.length); c.writeUInt32BE(crc(t)); return Buffer.concat([l, t, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const righe = Buffer.alloc(h * (1 + w * 3)); for (let y = 0; y < h; y++) crypto.randomFillSync(righe, y * (1 + w * 3) + 1, w * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pezzo('IHDR', ihdr), pezzo('IDAT', zlib.deflateSync(righe, { level: 1 })), pezzo('IEND', Buffer.alloc(0))]);
}
const FOTO = path.join(CARTELLA_OUT, 'piccola.png'), GRANDE = path.join(CARTELLA_OUT, 'grande.png'), FINTA = path.join(CARTELLA_OUT, 'documento.pdf');
const RPC = (s, nome, par) => s.page.evaluate(async (n, p) => { const r = await db.rpc(n, p); return r.error ? r.error.code : 'passato'; }, nome, par);

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const OK = (cond, msg) => { if (cond) righe.push('ok: ' + msg); else KO(msg); };
  if (psql("select to_regprocedure('public.link_caricamento_attivo()') is not null") !== 't') { console.log('TEST NON AVVIATO: manca sql/182 nel database locale'); process.exit(2); }
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const di = r => utenti.find(u => u.ruolo === r);
  const [comm, prog, statoPrima, codice, cliente] = psql("select c.id || '|' || c.progetto_tecnico_id || '|' || c.stato || '|' || c.codice || '|' || k.ragione_sociale from public.commesse c join public.clienti k on k.id = c.cliente_id where c.progetto_tecnico_id is not null and c.stato not in ('chiusa','annullata') order by c.creato_il limit 1").split('|');
  const id36 = t => (String(t).match(/[0-9a-f-]{36}/) || [''])[0];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 120000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const VUOTO = '00000000-0000-0000-0000-000000000000';
  let sch = '', giorno = '', rossi = '';
  const avvio = psql('select now()::text');
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  fs.writeFileSync(FOTO, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  fs.writeFileSync(GRANDE, pngRumore(2400, 1200));
  fs.writeFileSync(FINTA, '%PDF-1.4 prova');
  const prima = psql(CONTA_TUTTE, 'supabase_admin');
  const errori = async s => (await messaggi(s)).filter(m => /^err/.test(m));
  const fatti = () => psql("select e->>'fatti' from jsonb_array_elements(public.posa_dati(" + q(comm) + ")->'posizioni') e where e->>'codice' = 'P-71'");
  const documenti = () => psql("select count(*) from public.commesse_documenti where commessa_id = " + q(comm));
  const R = "set session_replication_role = replica; ";
  const daAssegnare = () => psql("select count(*) from public.foto_link_caricamento where commessa_id = " + q(comm) + " and stato = 'da_assegnare'");
  let storageFinto = false, regolaAggiunta = false, storageAvvio = null;
  const REGOLA_FOTO = "create policy foto_link_caricamento on storage.objects as permissive for insert to anon with check (bucket_id = 'commesse-documenti' and public.foto_link_caricabile(name, metadata))";
  try {
    if (psql("select to_regclass('storage.objects') is null", 'supabase_admin') === 't') {
      // database locale dal backup, senza storage: tabella finta con la sola regola di sql/182 (tolta alla fine)
      psql("create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now(), unique (bucket_id, name)); " +
        "alter table storage.objects enable row level security; grant usage on schema storage to anon, authenticated; grant select, insert, update, delete on storage.objects to anon, authenticated; grant select on storage.objects to postgres; " +
        REGOLA_FOTO, 'supabase_admin');
      storageFinto = true;
    } else {
      // copia della produzione: storage.objects c'è con le regole vere. La regola dei file di sql/182 manca se sql/182
      // è stato eseguito quando la tabella non c'era (raise notice): la prova la aggiunge e alla fine la toglie.
      storageAvvio = psql("select now()::text", 'supabase_admin');
      if (psql("select count(*) from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'foto_link_caricamento'", 'supabase_admin') === '0') {
        psql(REGOLA_FOTO, 'supabase_admin'); regolaAggiunta = true;
      }
    }
    psql(R + "update public.commesse set stato = 'in_corso' where id = " + q(comm), 'supabase_admin');
    rossi = id36(psql(R + "insert into public.subappaltatori (ragione_sociale, partita_iva) values ('PROVA LINK Rossi Srl', 'PROVA1820011') returning id", 'supabase_admin'));
    sch = id36(psql(R + "insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati, stato) values (" + q(prog) + ", 'porte_rei', 95, '{\"nome_scheda\":\"Prova link\"}', 'completata') returning id", 'supabase_admin'));
    psql(R + "insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati, tolta) values (" +
      q(prog) + ", " + q(sch) + ", 71, 'Uscita magazzino', 1, '{\"larghezza\":90,\"altezza\":210}', false), (" + q(prog) + ", " + q(sch) + ", 72, 'Corridoio', 1, '{}', false), (" + q(prog) + ", " + q(sch) + ", 73, 'Tolta', 1, '{}', true)", 'supabase_admin');
    giorno = id36(psql(R + "insert into public.commesse_squadra_giorni (commessa_id, data) values (" + q(comm) + ", (now() at time zone 'Europe/Rome')::date) returning id", 'supabase_admin'));
    psql(R + "insert into public.commesse_squadra_persone (giorno_id, subappaltatore_id) values (" + q(giorno) + ", " + q(rossi) + ")", 'supabase_admin');
    const doc0 = documenti();

    // ── 1. Capo tecnico a 390 px: crea il link ──
    const c = await sessioneCome(browser, url, di('capo_tecnico'), 390); sessioni.push(c);
    await attendiQuiete(c.stato, 2500, 30000);
    await toastSpia(c);
    const apri = async s => { await s.page.evaluate(async id => { await openCommessaDetail(id); mostraTabCommessa('cantiere'); }, comm); await attendiQuiete(s.stato, 4500, 30000); };
    const BOX = '#cmd-foto-subappaltatori';
    await apri(c);
    OK(/Foto dei subappaltatori/.test(await testo(c, BOX)), 'capo tecnico: riquadro sotto il giornale ⇒ ' + (await testo(c, BOX)).slice(0, 120));
    await c.page.select('#linkc-subappaltatore', rossi);
    await c.page.click('#linkc-crea'); await attendiQuiete(c.stato, 1500);
    const link = await c.page.evaluate(() => ge('linkc-url').value);
    const token = (/carica=([0-9a-f]{64})$/.exec(link) || [])[1] || '';
    OK(token.length === 64 && link.startsWith(url.replace('index.html', '')), 'link con il codice di 64 caratteri');
    OK(psql("select count(*) from public.link_caricamento where commessa_id = " + q(comm) + " and token_hash = encode(sha256(" + q(token) + "::bytea), 'hex') and chiuso_il is null") === '1', 'nel database solo l\'impronta');
    OK(await c.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '390 px: il riquadro non allarga la pagina');
    await c.page.evaluate(() => closeM('m-link-caricamento'));
    OK(/PROVA LINK Rossi Srl attivo fino a fine lavori/.test(await testo(c, BOX)), 'link attivo nell\'elenco');

    // ── 2. Subappaltatore a 390 px, senza login ──
    const linkSito = url + '?carica=' + token;
    const s = await apriSito(browser, linkSito); sessioni.push(s);
    await s.page.setViewport({ width: 390, height: 844 });
    await s.page.waitForSelector('#carica-foto', { timeout: 20000 });
    await attendiQuiete(s.stato, 800);
    const pag = await s.page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
    const opz = await s.page.evaluate(() => Array.from(document.querySelectorAll('#carica-posizione option')).map(o => o.textContent));
    OK(pag.includes(codice) && opz.some(o => o === 'P-71 · Uscita magazzino') && opz.some(o => o === 'P-72 · Corridoio') && !opz.some(o => /Tolta/.test(o)), 'pagina: codice e posizioni non tolte ⇒ ' + opz.slice(-3).join(' / '));
    OK(!pag.includes(cliente) && !/€/.test(pag), 'pagina: niente cliente né prezzi');
    OK(await s.page.evaluate(() => getComputedStyle(ge('nav')).display === 'none' && getComputedStyle(ge('lp')).display === 'none' && document.querySelectorAll('.page.on').length === 1 && !ROLE), 'niente menu, niente login, un\'unica pagina');
    OK(await s.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '390 px: la pagina non si allarga');
    // letture a vuoto che il sito fa già, prima del login, su qualunque apertura (anche la pagina di accesso)
    const vuota = await apriSito(browser, url); sessioni.push(vuota); await attendiQuiete(vuota.stato, 800);
    const giaFatte = vuota.stato.rete.map(x => x.dove); await chiudi(vuota);
    OK(s.stato.rete.every(x => giaFatte.includes(x.dove)) && !s.stato.erroriJs.length, 'apertura: nessun errore che non ci sia già nella pagina di accesso ⇒ ' + JSON.stringify(s.stato.rete) + s.stato.erroriJs.join('|'));
    const p71 = await s.page.evaluate(() => Array.from(document.querySelectorAll('#carica-posizione option')).find(o => /^P-71/.test(o.textContent)).value);
    const p72 = await s.page.evaluate(() => Array.from(document.querySelectorAll('#carica-posizione option')).find(o => /^P-72/.test(o.textContent)).value);
    const carica = async (pos, file) => { await s.page.select('#carica-posizione', pos); const el = await s.page.$('#carica-foto'); await el.uploadFile.apply(el, file); await s.page.waitForFunction(() => !caricaInCorso && ge('carica-esito').innerText && !/⏳/.test(ge('carica-esito').innerText), { timeout: 40000 }); await attendiQuiete(s.stato, 500); return testo(s, '#carica-esito'); };
    s.stato.tipoFile = 'image/png';
    OK(/1 foto inviata/.test(await carica(p71, [FOTO])), 'P-71: una foto inviata');
    s.stato.tipoFile = 'image/jpeg';
    OK(/1 foto inviata/.test(await carica(p72, [GRANDE])), 'P-72: foto grande (' + Math.round(fs.statSync(GRANDE).size / 1048576) + ' MB) inviata');
    const grande = psql("select tipo_mime || '|' || storage_path from public.foto_link_caricamento where commessa_id = " + q(comm) + " and posizione_indicata_id = " + q(p72));
    OK(/^image\/jpeg\|/.test(grande) && /\/cantiere\/sub_P-72_[0-9-]+_[0-9a-f]{32}\.jpg$/.test(grande), 'foto grande rimpicciolita in JPEG, nome deciso dal database ⇒ ' + grande.slice(0, 90));
    s.stato.tipoFile = 'image/png';
    OK(/1 foto inviata/.test(await carica('', [FOTO])), 'senza posizione: inviata');
    OK(/si caricano solo foto/.test(await carica(p71, [FINTA])), 'PDF rifiutato dalla pagina');
    s.stato.tipoFile = 'text/html';
    OK(/non è una foto valida|non caricata/.test(await carica(p71, [FOTO])), 'file con un altro tipo: rifiutato dal database');
    s.stato.tipoFile = 'image/png';
    OK(s.stato.richiesteFile.length >= 4 && s.stato.richiesteFile.every(x => x.token && !x.login), 'caricamenti senza login, con il codice nell\'intestazione');
    OK(daAssegnare() === '3', '3 foto da assegnare nel database ⇒ ' + daAssegnare());
    const avviso = () => psql("select count(*) || '|' || coalesce(min(testo), '') || '|' || coalesce(min(destinatario_ruolo), '') || '|' || coalesce(bool_or(urgente)::text, '') from public.avvisi where tipo = 'foto_subappaltatori' and rif_id = " + q(comm) + " and stato = 'aperto'");
    OK(avviso() === '1|Commessa ' + codice + ': 3 foto dei subappaltatori da assegnare|capo_tecnico|false', 'un solo avviso al capo tecnico per 3 foto ⇒ ' + avviso());
    // console del subappaltatore (anon)
    const anon = await s.page.evaluate(async (com, sub, tok, p) => {
      const cod = r => r.error ? r.error.code : 'passato:' + JSON.stringify(r.data);
      const d = dbCarica;
      const up = await d.storage.from('commesse-documenti').upload(com + '/cantiere/sub_mio.jpg', new Blob(['x'], { type: 'image/jpeg' }), { contentType: 'image/jpeg' });
      return [cod(await d.rpc('crea_link_caricamento', { p_commessa_id: com, p_subappaltatore_id: sub })), cod(await d.rpc('link_caricamento_commessa', { p_commessa_id: com })),
        cod(await d.rpc('assegna_foto_link', { p_foto_id: com, p_posizione_id: p })), cod(await d.rpc('scarta_foto_link', { p_foto_id: com, p_motivo: 'motivo lungo' })),
        cod(await d.rpc('revoca_link_caricamento', { p_link_id: com })), cod(await d.from('link_caricamento').select('id')), cod(await d.from('foto_link_caricamento').select('id')),
        cod(await d.from('link_caricamento').select('token_hash')), up.error ? 'file rifiutato' : 'file passato'].join(' ');
    }, comm, rossi, token, p71);
    OK(anon === '42501 42501 42501 42501 42501 42501 42501 42501 file rifiutato', 'console senza login: tutto rifiutato ⇒ ' + anon);

    // ── 3. Le foto «da assegnare» non contano ──
    OK(documenti() === doc0 && fatti() === '0', 'non assegnate: nessun documento, nessun punto di posa');
    // avviso nella finestra 🔔, in Cosa tocca a me e «Apri la commessa»
    const avvId = psql("select id from public.avvisi where tipo = 'foto_subappaltatori' and rif_id = " + q(comm) + " and stato = 'aperto'");
    const tocca = await c.page.evaluate(async () => { await leggiMieiAvvisi(true); const f = FONTI_TOCCA_A_ME.filter(x => x.id === 'avvisi-aperti'); const r = await f[0].conta(); return f.length + '|' + r.n + '|' + AVVISI.miei.filter(a => a.stato === 'aperto' && a.tipo === 'foto_subappaltatori').length; });
    OK(/^1\|[1-9]\d*\|1$/.test(tocca), 'Cosa tocca a me: l\'avviso è in «🔔 Avvisi aperti», una volta sola ⇒ ' + tocca);
    await c.page.evaluate(async () => { await apriAvvisi(); }); await attendiQuiete(c.stato, 1500);
    const rigaAvv = await testo(c, '#avv-elenco');
    OK(rigaAvv.includes('📥Commessa ' + codice + ': 3 foto dei subappaltatori da assegnare'), 'finestra 🔔 Avvisi: la riga dell\'avviso ⇒ ' + rigaAvv.slice(0, 160));
    await c.page.evaluate(async id => { await apriRecordAvviso(Number(id)); }, avvId); await attendiQuiete(c.stato, 4500, 30000);
    OK(await c.page.evaluate(id => commessaApertaId === id, comm), '«Apri la commessa» dall\'avviso');
    await apri(c);
    const g71 = await testo(c, BOX + ' [data-linkc-gruppo="P-71"]');
    OK(/P-71 · Uscita magazzino 1 da assegnare/.test(g71), 'capo tecnico: foto nella posizione P-71, da assegnare ⇒ ' + g71.slice(0, 100));
    OK(/P-72 · Corridoio 1 da assegnare/.test(await testo(c, BOX + ' [data-linkc-gruppo="P-72"]')) && /Posizione non indicata 1 da assegnare/.test(await testo(c, BOX + ' [data-linkc-gruppo=""]')), 'P-72 e «posizione non indicata»');
    OK(await c.page.evaluate(() => document.querySelectorAll('#cmd-foto-subappaltatori [data-foto-path] img').length === 3), 'anteprime delle 3 foto');
    const premi = async (sel) => { const e = await c.page.$(sel); if (!e) return false; await e.evaluate(x => x.scrollIntoView({ block: 'center' })); await e.click(); await attendiQuiete(c.stato, 1500); return true; };
    const punto = await c.page.evaluate(b => { const o = Array.from(document.querySelectorAll(b + ' [data-linkc-gruppo="P-71"] [data-linkc-punto] option')).find(x => /targhetta/.test(x.textContent)); return o ? o.value : ''; }, BOX);
    OK(!!punto, 'P-71: si può scegliere il punto «Foto della targhetta»');
    await c.page.select(BOX + ' [data-linkc-gruppo="P-71"] [data-linkc-punto]', punto);
    await premi(BOX + ' [data-linkc-gruppo="P-71"] .btn.p');
    OK(fatti() === '1' && documenti() === String(Number(doc0) + 1), 'assegnata al punto: 1 punto di posa fatto, 1 documento ⇒ ' + fatti());
    OK(/Foto della targhetta/.test(await testo(c, '#cmd-posizioni-cantiere [data-posizione-cantiere="P-71"]')) && /1 su 4/.test(await testo(c, '#cmd-posizioni-cantiere [data-posizione-cantiere="P-71"]')), 'checklist di P-71 aggiornata nella pagina');
    OK(/^1\|Commessa .*: 2 foto/.test(avviso()), 'avviso aggiornato a 2 dopo l\'assegnazione');
    await premi(BOX + ' [data-linkc-gruppo="P-72"] .btn.p');
    OK(documenti() === String(Number(doc0) + 2) && psql("select count(*) from public.posizioni_posa where commessa_id = " + q(comm) + " and posizione_id = " + q(p72)) === '0', 'assegnata alla sola posizione P-72: documento sì, checklist no');
    await premi(BOX + ' [data-linkc-gruppo=""] .btn:not(.p)');
    await c.page.type('#linkc-motivo', 'no'); await c.page.click('#linkc-scarta'); await attendiQuiete(c.stato, 600);
    OK((await errori(c)).some(m => /almeno 5 caratteri/.test(m)), 'scarta con un motivo corto: fermato');
    await c.page.type('#linkc-motivo', 'n serve, foto mossa'); await c.page.click('#linkc-scarta'); await attendiQuiete(c.stato, 1500);
    OK(daAssegnare() === '0' && documenti() === String(Number(doc0) + 2) && /Foto già viste \(3\)/.test(await testo(c, BOX)), 'scartata con il motivo: resta solo tra le «già viste»');
    OK(avviso().startsWith('0|') && psql("select stato from public.avvisi where id = " + avvId) === 'fatto', 'nessuna foto da assegnare: avviso chiuso da solo');
    OK(await c.page.evaluate(() => AVVISI.miei.filter(a => a.stato === 'aperto' && a.tipo === 'foto_subappaltatori').length === 0), 'campanella aggiornata');
    const errC = (await errori(c)).filter(m => !/almeno 5 caratteri/.test(m));
    OK(!errC.length && !c.stato.erroriJs.length, 'capo tecnico: nessun errore ⇒ ' + errC.concat(c.stato.erroriJs).join(' / '));
    const tok2 = psql("select count(*) from public.registro_azioni where quando >= " + q(avvio) + " and (coalesce(dopo::text, '') like '%" + token + "%' or coalesce(dopo::text, '') like '%token_hash%')");
    OK(tok2 === '0', 'codice e impronta fuori dal registro delle azioni');
    OK(psql("select count(*) from public.avvisi where testo like '%" + token + "%'") === '0', 'codice fuori dagli avvisi');

    // ── 4. Ruoli non ammessi da console ──
    const linkId = psql("select id from public.link_caricamento where commessa_id = " + q(comm) + " and chiuso_il is null");
    const fotoId = psql("select id from public.foto_link_caricamento where commessa_id = " + q(comm) + " limit 1");
    for (const ruolo of ['rappresentante', 'segreteria', 'tecnico', 'commerciale']) {
      const x = await sessioneCome(browser, url, di(ruolo), 1280); sessioni.push(x);
      const e = [await RPC(x, 'crea_link_caricamento', { p_commessa_id: comm, p_subappaltatore_id: rossi }), await RPC(x, 'revoca_link_caricamento', { p_link_id: linkId }), await RPC(x, 'link_caricamento_commessa', { p_commessa_id: comm }),
        await RPC(x, 'assegna_foto_link', { p_foto_id: fotoId, p_posizione_id: p71 }), await RPC(x, 'scarta_foto_link', { p_foto_id: fotoId, p_motivo: 'motivo lungo' }), await RPC(x, 'link_caricamento_apri', { p_token: token }),
        await x.page.evaluate(async () => { const a = await db.from('link_caricamento').select('id'), b = await db.from('link_caricamento').select('token_hash'); return (a.data || []).length + ' ' + (b.error ? b.error.code : 'passato'); })].join(' ');
      OK(e === '42501 42501 42501 42501 42501 42501 0 42501', ruolo + ' da console: rifiutato ⇒ ' + e);
      if (ruolo === 'segreteria') { await apri(x); OK((await testo(x, BOX)) === '', 'segreteria: nessun riquadro'); }
      await chiudi(x);
    }

    // ── 5. Titolare: vede, non crea, revoca ──
    const t = await sessioneCome(browser, url, di('titolare'), 1280); sessioni.push(t);
    await attendiQuiete(t.stato, 2500, 30000); await toastSpia(t); await apri(t);
    OK(/attivo fino a fine lavori/.test(await testo(t, BOX)) && !(await t.page.$('#linkc-crea')), 'titolare: vede il link, non lo crea');
    OK(await RPC(t, 'crea_link_caricamento', { p_commessa_id: comm, p_subappaltatore_id: rossi }) === '42501', 'titolare da console: crea rifiutata');
    await t.page.evaluate(b => document.querySelector(b + ' [data-link] button').click(), BOX); await attendiQuiete(t.stato, 1500);
    OK(/revocato/.test(await t.page.evaluate(b => document.querySelector(b).textContent, BOX)) && psql("select chiuso_motivo from public.link_caricamento where id = " + q(linkId)) === 'revocato', 'titolare: link revocato');
    OK(!(await errori(t)).length && !t.stato.erroriJs.length, 'titolare: nessun errore');
    await chiudi(t);
    // pagina già aperta: al primo invio dice link non valido
    const el = await s.page.$('#carica-foto'); await el.uploadFile(FOTO);
    await s.page.waitForSelector('[data-carica-non-valido]', { timeout: 15000 });
    OK(daAssegnare() === '0', 'pagina già aperta dopo la revoca: niente foto, «link non valido»');
    const nonValido = await testo(s, '[data-carica-non-valido]');
    await chiudi(s);
    // ── 6. Fine lavori, token inesistente, senza sql/182: stessa pagina ──
    const nuovo = await c.page.evaluate(async (a, b) => (await db.rpc('crea_link_caricamento', { p_commessa_id: a, p_subappaltatore_id: b })).data, comm, rossi);
    const pagina = async (tok, opz) => { const x = await apriSito(browser, url + '?carica=' + tok, opz); sessioni.push(x); await x.page.waitForSelector('[data-carica-non-valido], #carica-foto', { timeout: 20000 }); const r = await x.page.evaluate(() => { const e = document.querySelector('[data-carica-non-valido]'); return e ? e.innerText.replace(/\s+/g, ' ').trim() : 'aperto'; }); const js = x.stato.erroriJs.length; await chiudi(x); return r + (js ? ' ERRORI' : ''); };
    OK(await pagina(nuovo) === 'aperto', 'link nuovo: si apre');
    psql("update public.commesse set stato = 'fine_lavori' where id = " + q(comm), 'supabase_admin');
    OK(await pagina(nuovo) === nonValido, 'fine lavori: link non valido');
    psql(R + "update public.commesse set stato = 'in_corso' where id = " + q(comm), 'supabase_admin');
    OK(await pagina(nuovo) === nonValido, 'di nuovo in corso: il link NON si riapre');
    OK(await pagina('f'.repeat(64)) === nonValido && await pagina('abc') === nonValido && await pagina(token) === nonValido, 'inesistente, corto, revocato: stessa pagina ⇒ ' + nonValido);
    OK(await pagina(nuovo, { senza182: true }) === nonValido, 'senza sql/182: la pagina del link dice non valido');
    await chiudi(c);
    const z = await apriSito(browser, url, { senza182: true }); sessioni.push(z);
    await login(z, di('capo_tecnico')); await attendiQuiete(z.stato, 2500, 30000); await toastSpia(z); await apri(z);
    OK((await testo(z, BOX)) === '' && /Giornale di cantiere/.test(await testo(z, '#cmd-giornale')) && await z.page.evaluate(() => LINKC.attivo === false), 'senza sql/182, capo tecnico: giornale come prima, nessun riquadro');
    OK(!(await errori(z)).length && !z.stato.erroriJs.length && !z.stato.console.filter(m => !/PGRST202|404/.test(m)).length, 'senza sql/182: nessun errore');
    await chiudi(z);
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    const pulizia = [
      "delete from public.posizioni_posa where posizione_id in (select id from public.progetti_tecnici_posizioni where scheda_id = " + q(sch || VUOTO) + ")",
      "delete from public.commesse_documenti where id in (select documento_id from public.foto_link_caricamento where commessa_id = " + q(comm) + ")",
      "delete from public.foto_link_caricamento where commessa_id = " + q(comm),
      "delete from public.link_caricamento where commessa_id = " + q(comm),
      "delete from public.avvisi_invii where avviso_id in (select id from public.avvisi where creato_il >= " + q(avvio) + " and rif_id = " + q(comm) + ")",
      "delete from public.avvisi where creato_il >= " + q(avvio) + " and rif_id = " + q(comm),
      "delete from public.progetti_tecnici_posizioni where scheda_id = " + q(sch || VUOTO),
      "delete from public.progetti_tecnici_schede where id = " + q(sch || VUOTO),
      "delete from public.commesse_squadra_persone where giorno_id = " + q(giorno || VUOTO),
      "delete from public.commesse_squadra_giorni where id = " + q(giorno || VUOTO),
      "delete from public.subappaltatori where id = " + q(rossi || VUOTO),
      "update public.commesse set stato = " + q(statoPrima) + " where id = " + q(comm)
    ];
    for (const x of pulizia) { try { psql(R + x, 'supabase_admin'); } catch (e) { console.error('pulizia: ' + e.message); } }
    if (storageFinto) { try { psql('drop table storage.objects', 'supabase_admin'); } catch (e) { console.error('pulizia: ' + e.message); } }
    if (storageAvvio) { try { psql("delete from storage.objects where bucket_id = 'commesse-documenti' and created_at >= " + q(storageAvvio), 'supabase_admin'); } catch (e) { console.error('pulizia: ' + e.message); } }
    if (regolaAggiunta) { try { psql('drop policy foto_link_caricamento on storage.objects', 'supabase_admin'); } catch (e) { console.error('pulizia: ' + e.message); } }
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
