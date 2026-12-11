#!/usr/bin/env node
// F16.15 (js/156, sql/316): voci del preventivo strutturate. Chrome headless
// con puppeteer-core, SOLO DATABASE LOCALE (una COPIA: SMOKE_REST_URL di un
// PostgREST sulla copia e SMOKE_DB_NAME=<copia>, con sql/241 per l'offerta
// per posizione) e il sito di prima in VOCI_SITO_PRIMA (git archive HEAD).
//  1. Acquisti a 390 px: editor con il riquadro in testa e «🧩 Gruppo,
//     posizione, componente» su ogni voce, PDF identico al sito di prima.
//  2. 2 gruppi con le voci sotto (dal campo, come l'utente), maniglione
//     sotto la porta, posizione P-01: intestazioni, voce rientrata, salvataggio
//     (gruppi, voce sopra, posizione nel database; quantità, prezzi e totale
//     invariati); Annulla; ▲▼ fuori dal gruppo rifiutato; voce nuova sotto
//     una voce nuova (voce sopra scritta dopo l'inserimento).
//  3. quantità del rilievo, quantità cambiata senza motivo: avviso giallo e
//     SI SALVA (decisione del 03/12: solo avviso); motivo scelto e salvato.
//  4. tipo di contratto; PDF dopo i gruppi (stesso totale).
//  5. «Usa nel preventivo cliente» con l'offerta per posizione: costo sulla
//     voce della posizione (OK) o voce «a corpo» come sempre (Annulla).
//  6. dopo l'esito: Acquisti in sola lettura, il titolare cambia il gruppo.
//  7. rappresentante da console: 0 voci, tipo di contratto rifiutato.
// Con VOCI_SENZA_SQL=1 (dopo il ROLLBACK di sql/316): editor e PDF identici
// al sito di prima, nessuna richiesta che nomini le colonne nuove, nessun
// errore, «Usa nel preventivo cliente» come prima. Alla fine i dati di
// prova si tolgono.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... VOCI_SITO_PRIMA=... node voci-strutturate.spec.js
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
const CARTELLA_OUT = CONF.VOCI_RISULTATI || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-voci-strutturate');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/316';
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
    // Locale: nessun file vero. I caricamenti riescono e si contano.
    const m = /^\/storage\/v1\/object\/(list|sign|public|authenticated|info)?\/?(.*)$/.exec(p);
    if (metodo === 'POST' && m && m[1] === 'list') return json(200, []);
    if (metodo === 'POST' && m && m[1] === 'sign') return json(200, m[2].includes('/') ? { signedURL: '/object/sign/' + m[2] + '?token=smoke' } : firmeInBloccoProva(m[2], req.postData()));
    if ((metodo === 'POST' || metodo === 'PUT') && m && !m[1]) { stato.caricamenti.push(m[2]); return json(200, { Key: m[2], Id: crypto.randomUUID() }); }
    if (metodo === 'DELETE') return json(200, []);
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

async function apriSito(browser, url) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], funzioni: [], percorso: null, agitoCome: 0, agitoComeValori: new Set() };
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




// ── Prova F16.15 (sql/316) ─────────────────────────────────────────────
const SENZA_SQL = CONF.VOCI_SENZA_SQL === '1';
const NOTA = 'PROVA sql/316';
const SITO_PRIMA = CONF.VOCI_SITO_PRIMA ? path.resolve(CONF.VOCI_SITO_PRIMA) : null;
const DOWNLOAD = path.join(CARTELLA_OUT, 'download');
const testo = (s, sel) => s.page.evaluate(q => { const b = document.querySelector(q); return b ? b.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
const toastTesto = s => s.page.evaluate(() => (ge('toast') || {}).textContent || '');
function attendiDownload(cartella, prima, ms) {
  return new Promise((ok, ko) => {
    const t0 = Date.now();
    const giro = () => {
      const nuovi = fs.readdirSync(cartella).filter(f => f.endsWith('.pdf') && !prima.includes(f));
      if (nuovi.length) return setTimeout(() => ok(nuovi[0]), 500);
      if (Date.now() - t0 > ms) return ko(new Error('nessun PDF scaricato'));
      setTimeout(giro, 200);
    };
    giro();
  });
}
const testoPdf = buf => buf.toString('latin1').replace(/\\/g, '');
function contenutoPdf(t) {
  return t.split(/\r?\n/).filter(r => !/CreationDate|ModDate|^\/ID |Preventivo_\d+_Toli_Fire_\d+/.test(r))
    .map(r => r.replace(/generato il \d\d\/\d\d\/\d{4}, \d\d:\d\d:\d\d/, 'generato il <data>')).join('\n');
}
function testoLeggibilePdf(file) {
  const r = spawnSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('pdftotext: ' + (r.stderr || '').slice(0, 200));
  return r.stdout.replace(/[ \t\u00a0\u202f]+/g, ' ');
}
async function generaPdf(s) {
  const prima = fs.readdirSync(DOWNLOAD);
  await s.page.evaluate(() => { const b = [...document.querySelectorAll('#pvd-costi-content button')].find(x => /generaPreventivoClientePDF/.test(x.getAttribute('onclick') || '')); b.click(); });
  const nome = await attendiDownload(DOWNLOAD, prima, 30000);
  await attendiQuiete(s.stato, 800);
  return path.join(DOWNLOAD, nome);
}
async function apriEditor(s, preventivoId) {
  await s.page.evaluate(async id => { await openPreventivoDetail(id); }, preventivoId);
  await attendiQuiete(s.stato, 1200);
  await s.page.evaluate(() => { const t = [...document.querySelectorAll('#pg-preventivo-detail .tab')].find(x => /pvd-costi/.test(x.getAttribute('onclick') || '')); if (t) t.click(); });
  await s.page.waitForSelector('#pvv-totale-vendita', { timeout: 20000 });
  await attendiQuiete(s.stato, 800);
}
const salva = async s => { const ok = await s.page.evaluate(async () => await salvaVociPreventivo()); await attendiQuiete(s.stato, 1200); return ok; };
const indiceVoce = (s, descr) => s.page.evaluate(d => vociPreventivoDati.findIndex(v => v.descrizione === d), descr);
// campo della voce cambiato come farebbe l'utente (valore + evento change)
async function cambiaCampo(s, indice, selettore, valore) {
  await s.page.evaluate((i, q, x) => {
    const card = ge('pvv-voce-' + i);
    const det = card.querySelector('details.pvv-struttura');
    if (det && !det.open) det.open = true;
    const el = card.querySelector(q);
    el.value = x;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, indice, selettore, valore);
  await attendi(200);
}
async function scriviQuantita(s, indice, valore) {
  await s.page.evaluate((i, x) => {
    const el = ge('pvv-voce-' + i).querySelector('input.pvv-quantita');
    el.value = x;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('blur'));
  }, indice, valore);
  await attendi(200);
}
const vociDb = id => psql(`select coalesce(string_agg(concat_ws('|', descrizione, coalesce(gruppo, '-'), coalesce((select p.descrizione from public.preventivi_voci p where p.id = v.padre_voce_id), '-'),
  coalesce((select ps.codice from public.progetti_tecnici_posizioni ps where ps.id = v.posizione_id), '-'), coalesce(origine, '-'), quantita::numeric(12,2), coalesce(quantita_calcolata::text, '-'), coalesce(quantita_motivo, '-')), ';' order by ordinamento), '')
  from public.preventivi_voci v where preventivo_id = '${id}'`);
const totaleDb = id => psql(`select totale_imponibile::numeric(12,2)::text || '|' || coalesce((select sum(round(quantita * prezzo_unitario, 2))::numeric(12,2)::text from public.preventivi_voci where preventivo_id = '${id}'), '0') from public.preventivi where id = '${id}'`);

(async () => {
  fs.mkdirSync(DOWNLOAD, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  if (!SITO_PRIMA || !fs.existsSync(path.join(SITO_PRIMA, 'index.html'))) fermati('serve VOCI_SITO_PRIMA=<cartella col sito di prima (git archive HEAD)>');
  const con316 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'preventivi_voci' and column_name = 'gruppo'") === '1';
  const con241 = psql("select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'preventivi_fornitori_offerte'") === '1';
  if (SENZA_SQL && con316) fermati('VOCI_SENZA_SQL=1 ma sql/316 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con316) fermati('sql/316 non eseguito nel database di prova (o VOCI_SENZA_SQL=1)');
  if (!con241) fermati('serve anche sql/241 nella copia (offerta per posizione)');

  const srv = await avviaSito();
  const srvPrima = await avviaSito(SITO_PRIMA);
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const urlPrima = 'http://127.0.0.1:' + srvPrima.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante');

  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.preventivi_fornitori_offerta_righe where offerta_id in (select o.id from public.preventivi_fornitori_offerte o join public.preventivi_fornitori f on f.id = o.preventivo_fornitore_id join public.preventivi p on p.id = f.preventivo_id where p.note = '${NOTA}');
    delete from public.preventivi_fornitori_offerte where preventivo_fornitore_id in (select f.id from public.preventivi_fornitori f join public.preventivi p on p.id = f.preventivo_id where p.note = '${NOTA}');
    delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi_fornitori where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi where note = '${NOTA}';
    delete from public.progetti_tecnici_posizioni where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo = '${NOTA}');
    delete from public.progetti_tecnici_schede where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo = '${NOTA}');
    delete from public.progetti_tecnici where titolo = '${NOTA}';
    delete from public.clienti where ragione_sociale like '${NOTA}%';`);
  pulisci();
  const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const cli = uuid(psqlAdmin(`insert into public.clienti (ragione_sociale, citta, stato, rappresentante_id) values ('${NOTA} Cliente', 'Milano', 'attivo', '${rap.id}') returning id`));
  const prog = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato)
    values ('${cli}', '${rap.id}', '${NOTA}', 'porte_rei', 'Prova voci strutturate', 'in_preventivazione') returning id`));
  const scheda = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero) values ('${prog}', 'porte_rei', 1) returning id`));
  psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita) values
    ('${prog}', '${scheda}', 1, 'Piano terra', 2), ('${prog}', '${scheda}', 2, 'Piano primo', 1)`);
  const pos2 = psql(`select id from public.progetti_tecnici_posizioni where progetto_tecnico_id = '${prog}' and numero = 2`);
  const prev = uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi (cliente_id, commerciale_id, rappresentante_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note, data_emissione)
    values ('${cli}', '${com.id}', '${rap.id}', '${prog}', 'bozza', 2100, 22, '${NOTA}', current_date) returning id`));
  psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento) values
    ('${prev}', 'materiale', 'Porta REI 120 PROVA316', 'pz', 2, 400, 700, 0),
    ('${prev}', 'materiale', 'Maniglione PROVA316', 'pz', 2, 80, 150, 1),
    ('${prev}', 'manodopera', 'Posa porte PROVA316', 'pz', 2, 60, 100, 2),
    ('${prev}', 'materiale', 'Vernice intumescente PROVA316', 'kg', 10, 10, 20, 3)`);
  // fornitore con l'offerta per posizione (P-02) per «Usa nel preventivo cliente»
  const forn = psql(`select id from public.fornitori order by ragione_sociale limit 1`);
  const pf = uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi_fornitori (preventivo_id, fornitore_id, tipologia, stato, prezzo_offerto) values ('${prev}', '${forn}', 'porte PROVA316', 'risposta_ricevuta', 250) returning id`));
  const off = uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi_fornitori_offerte (preventivo_fornitore_id, revisione, stato, tipo_prezzo, totale) values ('${pf}', 1, 'in_vigore', 'per_posizione', 250) returning id`));
  psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi_fornitori_offerta_righe (offerta_id, codice_posizione, posizione_id, richiesta_quantita, quotata, prodotto, quantita, unita, prezzo_netto, importo_riga)
    values ('${off}', 'P-02', '${pos2}', 1, true, 'Porta REI 60 fornitore', 1, 'pz', 250, 250)`);
  const totaleIniziale = totaleDb(prev);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const richiesteNuove = [];
  const segui = s => s.page.on('request', r => {
    const u = decodeURIComponent(r.url());
    if (/gruppo|padre_voce|posizione_id|componente_id|quantita_calcolata|quantita_motivo|tipo_contratto|modello_versione/.test(u + ' ' + (r.postData() || ''))) richiesteNuove.push(r.method() + ' ' + u.slice(0, 160));
  });
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    // i controlli «_attive/_attivo» degli SQL non eseguiti nella copia (404) sono di altri moduli
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[eo]$/.test(x.dove)) && !(ammessi || []).some(a => a.test(x.dove + ' ' + x.msg)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  try {
    // ── Sito di prima: editor e PDF di riferimento ───────────────────
    const p0 = await apriSito(browser, urlPrima); sessioni.push(p0);
    await p0.page.setViewport({ width: 390, height: 844 });
    await login(p0, com);
    await apriEditor(p0, prev);
    const paginaPrima = await testo(p0, '#pvd-costi-content');
    const pdfPrima = contenutoPdf(testoPdf(fs.readFileSync(await generaPdf(p0))));
    erroriJs(p0, 'sito di prima');
    await chiudi(p0);
    righe.push('riferimento: sito di prima (git HEAD), Acquisti a 390 px, editor e PDF di un preventivo con 4 voci');

    if (SENZA_SQL) {
      const a = await apriSito(browser, url); sessioni.push(a); segui(a);
      await a.page.setViewport({ width: 390, height: 844 });
      await login(a, com);
      await apriEditor(a, prev);
      const pagina = await testo(a, '#pvd-costi-content');
      const nuovi = await a.page.evaluate(() => document.querySelectorAll('.pvv-struttura, #pvv-struttura-testa, .pvv-gruppo-testa, .pvv-avviso-quantita').length);
      if (pagina !== paginaPrima || nuovi) KO('senza: editor diverso da prima: ' + JSON.stringify({ uguale: pagina === paginaPrima, nuovi }));
      else righe.push('Acquisti senza sql/316 (390 px): editor identico a prima (stesso testo), nessun riquadro nuovo');
      const pdf = contenutoPdf(testoPdf(fs.readFileSync(await generaPdf(a))));
      if (pdf !== pdfPrima) KO('senza: PDF diverso da prima'); else righe.push('senza sql/316: PDF identico a prima');
      // modifiche, Annulla, ▲▼ e salvataggio come prima
      await scriviQuantita(a, 0, '3');
      await a.page.evaluate(() => spostaVocePreventivo(3, -1));
      await a.page.evaluate(() => annullaUltimaModificaPreventivo());
      const okSalva = await salva(a);
      const dopo = psql(`select string_agg(descrizione || ':' || quantita::numeric(12,0), ',' order by ordinamento) from public.preventivi_voci where preventivo_id = '${prev}'`);
      if (!okSalva || dopo !== 'Porta REI 120 PROVA316:3,Maniglione PROVA316:2,Posa porte PROVA316:2,Vernice intumescente PROVA316:10') KO('senza: salvataggio: ' + okSalva + ' ' + dopo);
      else righe.push('senza sql/316: quantità cambiata, ▲▼ e «Annulla ultima modifica», salvataggio come prima (' + dopo + ')');
      await scriviQuantita(a, 0, '2'); await salva(a);
      // «Usa nel preventivo cliente»: voce «a corpo» come sempre
      await a.page.evaluate(async id => { await usaQuotazioneFornitoreNelPreventivo(id); }, pf);
      await attendiQuiete(a.stato, 1500);
      const corpo = psql(`select count(*) || '|' || coalesce(max(unita_misura), '') from public.preventivi_voci where preventivo_id = '${prev}' and preventivo_fornitore_id = '${pf}'`);
      if (corpo !== '1|corpo') KO('senza: «Usa nel preventivo cliente»: ' + corpo); else righe.push('senza sql/316: «Usa nel preventivo cliente» crea la voce «a corpo» come sempre');
      if (a.stato.dialoghi.some(d => /dettaglio per posizione/.test(d))) KO('senza: domanda delle posizioni comparsa');
      if (richiesteNuove.length) KO('senza: richieste con le colonne nuove: ' + richiesteNuove.slice(0, 3).join(' | '));
      else righe.push('senza sql/316: nessuna richiesta che nomini le colonne nuove');
      erroriJs(a, 'Acquisti senza'); erroriRete(a, 'Acquisti senza', [/offerte_fornitori_strutturate_attive/]);
      await chiudi(a);
    } else {
      // ── 1. Acquisti a 390 px ────────────────────────────────────────
      const a = await apriSito(browser, url); sessioni.push(a);
      await a.page.setViewport({ width: 390, height: 844 });
      await login(a, com);
      await apriEditor(a, prev);
      const st1 = await a.page.evaluate(() => ({
        testa: !!ge('pvv-struttura-testa'), dettagli: document.querySelectorAll('.pvv-struttura').length,
        aperti: document.querySelectorAll('.pvv-struttura[open]').length, gruppi: document.querySelectorAll('.pvv-gruppo-testa').length,
        largo: document.documentElement.scrollWidth <= window.innerWidth + 1
      }));
      if (!st1.testa || st1.dettagli !== 4 || st1.aperti || st1.gruppi || !st1.largo) KO('1: editor: ' + JSON.stringify(st1));
      else righe.push('1. Acquisti a 390 px: riquadro «Tipo di contratto» in testa, «🧩 Gruppo, posizione, componente» chiuso su 4 voci, nessun gruppo, niente fuori schermo');
      const pdf1 = contenutoPdf(testoPdf(fs.readFileSync(await generaPdf(a))));
      if (pdf1 !== pdfPrima) KO('1: PDF diverso dal sito di prima'); else righe.push('1. PDF identico al sito di prima');

      // ── 2. due gruppi, componente, posizione ────────────────────────
      await cambiaCampo(a, 0, 'input.pvv-gruppo', 'P-01 Porta REI 120');
      await cambiaCampo(a, await indiceVoce(a, 'Maniglione PROVA316'), 'input.pvv-gruppo', 'P-01 Porta REI 120');
      await cambiaCampo(a, await indiceVoce(a, 'Posa porte PROVA316'), 'input.pvv-gruppo', 'P-01 Porta REI 120');
      await cambiaCampo(a, await indiceVoce(a, 'Vernice intumescente PROVA316'), 'input.pvv-gruppo', '  Verniciatura  ');
      const chiavePorta = await a.page.evaluate(() => vociPreventivoDati[0].id);
      await cambiaCampo(a, await indiceVoce(a, 'Maniglione PROVA316'), 'select.pvv-padre', chiavePorta);
      const pos1 = psql(`select id from public.progetti_tecnici_posizioni where progetto_tecnico_id = '${prog}' and numero = 1`);
      await cambiaCampo(a, 0, 'select.pvv-posizione', pos1);
      const st2 = await a.page.evaluate(() => ({
        testate: [...document.querySelectorAll('.pvv-gruppo-testa')].map(x => x.innerText.replace(/\s+/g, ' ').trim()),
        componente: [...document.querySelectorAll('.card.pvv-componente')].map(x => x.id + ':' + (x.querySelector('.pvv-componente-di') || {}).textContent),
        ordine: vociPreventivoDati.map(v => v.descrizione.replace(' PROVA316', '')).join(','),
        largo: document.documentElement.scrollWidth <= window.innerWidth + 1
      }));
      if (st2.testate.length !== 2 || !/P-01 Porta REI 120 · 3 voci · 1\.?900,00/.test(st2.testate[0]) || !/Verniciatura · 1 voce · 200,00/.test(st2.testate[1]) ||
          st2.componente.length !== 1 || !/componente della voce 1/.test(st2.componente[0]) || !st2.largo) KO('2: gruppi a schermo: ' + JSON.stringify(st2));
      else righe.push('2. 2 gruppi a schermo: «' + st2.testate.join('» e «') + '»; maniglione rientrato «↳ componente della voce 1»; ordine ' + st2.ordine);
      if (CONF.VOCI_FOTO) { await a.page.evaluate(() => { const d = ge('pvv-voce-1').querySelector('details.pvv-struttura'); if (d) d.open = true; }); await a.page.screenshot({ path: path.join(CARTELLA_OUT, 'gruppi-390.png'), fullPage: true }); }
      // Annulla torna indietro di un passo (posizione), poi la si rimette
      await a.page.evaluate(() => annullaUltimaModificaPreventivo());
      const dopoAnnulla = await a.page.evaluate(() => vociPreventivoDati[0].posizione_id || null);
      if (dopoAnnulla !== null) KO('2: Annulla non ha tolto la posizione'); else righe.push('2. «Annulla ultima modifica» toglie la posizione appena messa');
      await cambiaCampo(a, 0, 'select.pvv-posizione', pos1);
      // ▲▼ fuori dal gruppo rifiutato, dentro il gruppo funziona
      const iVern = await indiceVoce(a, 'Vernice intumescente PROVA316');
      await a.page.evaluate(i => spostaVocePreventivo(i, -1), iVern);
      const t1 = await toastTesto(a);
      const ordineDopo = await a.page.evaluate(() => vociPreventivoDati.map(v => v.descrizione.replace(' PROVA316', '')).join(','));
      if (!/dentro il suo gruppo/.test(t1) || ordineDopo !== 'Porta REI 120,Maniglione,Posa porte,Vernice intumescente') KO('2: ▲ fuori dal gruppo: ' + t1 + ' ' + ordineDopo);
      else righe.push('2. ▲ della vernice verso un altro gruppo: «' + t1.slice(0, 60) + '…», ordine invariato');
      if (!(await salva(a))) KO('2: salvataggio non riuscito: ' + await toastTesto(a));
      const db2 = vociDb(prev);
      const atteso2 = 'Porta REI 120 PROVA316|P-01 Porta REI 120|-|P-01|-|2.00|-|-;Maniglione PROVA316|P-01 Porta REI 120|Porta REI 120 PROVA316|-|-|2.00|-|-;Posa porte PROVA316|P-01 Porta REI 120|-|-|-|2.00|-|-;Vernice intumescente PROVA316|Verniciatura|-|-|-|10.00|-|-';
      if (db2 !== atteso2) KO('2: nel database: ' + db2);
      else righe.push('2. salvato: gruppi, voce sopra e posizione nel database; origine vuota per le voci di prima');
      const tot2 = totaleDb(prev);
      if (tot2.split('|')[1] !== totaleIniziale.split('|')[1] || tot2.split('|')[0] !== tot2.split('|')[1]) KO('2: totale cambiato: ' + totaleIniziale + ' -> ' + tot2);
      else righe.push('2. totale invariato: ' + tot2.split('|')[0] + ' € (somma delle voci ' + tot2.split('|')[1] + ')');
      // voce nuova sotto una voce nuova (entrambe senza id al salvataggio)
      await a.page.evaluate(() => aggiungiVoceNelGruppoPreventivo('Verniciatura'));
      await a.page.evaluate(() => { const v = vociPreventivoDati[vociPreventivoDati.length - 1]; v.descrizione = 'Primer PROVA316'; v.quantita = 5; v.costo_unitario = 4; v.prezzo_unitario = 8; disegnaVociPreventivo(); });
      await a.page.evaluate(() => aggiungiVoceNelGruppoPreventivo('Verniciatura'));
      await a.page.evaluate(() => { const v = vociPreventivoDati[vociPreventivoDati.length - 1]; v.descrizione = 'Diluente PROVA316'; v.quantita = 1; v.costo_unitario = 3; v.prezzo_unitario = 6; disegnaVociPreventivo(); });
      const iDil = await indiceVoce(a, 'Diluente PROVA316');
      const chiavePrimer = await a.page.evaluate(() => vociPreventivoDati.find(v => v.descrizione === 'Primer PROVA316')._chiave);
      await cambiaCampo(a, iDil, 'select.pvv-padre', chiavePrimer);
      if (!(await salva(a))) KO('2: salvataggio con voci nuove: ' + await toastTesto(a));
      const nuove = psql(`select string_agg(v.descrizione || ':' || coalesce(v.gruppo, '-') || ':' || coalesce(p.descrizione, '-') || ':' || coalesce(v.origine, '-'), ',' order by v.ordinamento)
        from public.preventivi_voci v left join public.preventivi_voci p on p.id = v.padre_voce_id where v.preventivo_id = '${prev}' and v.descrizione in ('Primer PROVA316', 'Diluente PROVA316')`);
      if (nuove !== 'Primer PROVA316:Verniciatura:-:manuale_senza_modello,Diluente PROVA316:Verniciatura:Primer PROVA316:manuale_senza_modello') KO('2: voci nuove: ' + nuove);
      else righe.push('2. «+ Voce nel gruppo» due volte, il diluente sotto il primer (entrambe nuove): salvate con la voce sopra e origine «manuale (nessun modello)»');

      // ── 3. quantità calcolata e motivo ──────────────────────────────
      await a.page.evaluate(() => { const d = ge('pvv-voce-0').querySelector('details.pvv-struttura'); d.open = true; });
      const bottoneRilievo = await a.page.evaluate(() => !!ge('pvv-voce-0').querySelector('button[onclick^="usaQuantitaPosizioneVoce"]'));
      await a.page.evaluate(() => usaQuantitaPosizioneVoce(0));
      await scriviQuantita(a, 0, '3');
      const avviso = await testo(a, '#pvv-avviso-q-0');
      const giallo = await a.page.evaluate(() => !!document.querySelector('#pvv-avviso-q-0 .al2.w'));
      if (bottoneRilievo || !giallo || !/diversa da quella calcolata \(2\)/.test(avviso)) KO('3: avviso della quantità: ' + JSON.stringify({ bottoneRilievo, giallo, avviso }));
      else righe.push('3. quantità del rilievo (2), poi scritta 3: avviso giallo «' + avviso.slice(0, 70) + '…»');
      const okSenza = await salva(a);
      const q3 = psql(`select quantita::numeric(12,0) || '|' || quantita_calcolata::numeric(12,0) || '|' || coalesce(quantita_motivo, '-') from public.preventivi_voci where preventivo_id = '${prev}' and descrizione = 'Porta REI 120 PROVA316'`);
      if (!okSenza || q3 !== '3|2|-') KO('3: salvataggio senza motivo: ' + okSenza + ' ' + q3);
      else righe.push('3. salvata SENZA motivo (solo avviso, decisione del 03/12): quantità 3, calcolata 2; avviso ancora sulla voce e in testa: ' + (await testo(a, '#pvv-quantita-senza-motivo')).slice(0, 60));
      await a.page.evaluate(() => { const s = ge('pvv-avviso-q-0').querySelector('select'); s.value = 'richiesta_cliente'; s.dispatchEvent(new Event('change', { bubbles: true })); });
      await salva(a);
      const q3b = psql(`select quantita_motivo from public.preventivi_voci where preventivo_id = '${prev}' and descrizione = 'Porta REI 120 PROVA316'`);
      const blu = await a.page.evaluate(() => !!document.querySelector('#pvv-avviso-q-0 .al2.i') && !ge('pvv-quantita-senza-motivo'));
      if (q3b !== 'richiesta_cliente' || !blu) KO('3: motivo: ' + q3b + ' ' + blu); else righe.push('3. motivo «Richiesta del cliente» scelto e salvato, l\'avviso giallo sparisce');
      await scriviQuantita(a, 0, '2'); await salva(a);

      // ── 4. tipo di contratto, PDF ───────────────────────────────────
      await a.page.evaluate(() => { const s = ge('pvv-tipo-contratto'); s.value = 'a_misura'; s.dispatchEvent(new Event('change', { bubbles: true })); });
      await salva(a);
      const tc = psql(`select coalesce(tipo_contratto, '-') from public.preventivi where id = '${prev}'`);
      if (tc !== 'a_misura') KO('4: tipo di contratto: ' + tc); else righe.push('4. tipo di contratto «A misura» salvato');
      const tpdf = testoLeggibilePdf(await generaPdf(a));
      const tot4 = totaleDb(prev);
      if (!/Primer PROVA316/.test(tpdf) || !/Diluente PROVA316/.test(tpdf) || /Verniciatura|P-01 Porta/.test(tpdf) || tot4.split('|')[0] !== tot4.split('|')[1]) KO('4: PDF: ' + tpdf.slice(0, 200) + ' ' + tot4);
      else righe.push('4. PDF dopo i gruppi: stesse colonne di prima, voci nell\'ordine dei gruppi, nessun titolo di gruppo; totale salvato = somma delle voci (' + tot4.split('|')[0] + ')');
      const largo4 = await a.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      if (!largo4) KO('4: a 390 px qualcosa esce dallo schermo');

      // ── 5. «Usa nel preventivo cliente» con l'offerta per posizione ─
      await a.page.evaluate(() => aggiungiVocePreventivo());
      await a.page.evaluate(() => { const v = vociPreventivoDati[vociPreventivoDati.length - 1]; v.descrizione = 'Porta REI 60 PROVA316'; disegnaVociPreventivo(); });
      const pos2id = pos2;
      await cambiaCampo(a, await indiceVoce(a, 'Porta REI 60 PROVA316'), 'select.pvv-posizione', pos2id);
      await salva(a);
      a.stato.dialoghi.length = 0;
      await a.page.evaluate(async id => { await usaQuotazioneFornitoreNelPreventivo(id); }, pf);
      await attendiQuiete(a.stato, 1500);
      const v5 = psql(`select costo_unitario::numeric(12,2) || '|' || prezzo_unitario::numeric(12,2) || '|' || quantita::numeric(12,0) || '|' || coalesce(quantita_calcolata::numeric(12,0)::text, '-') || '|' || coalesce(origine, '-') || '|' || (preventivo_fornitore_id = '${pf}')::text
        from public.preventivi_voci where preventivo_id = '${prev}' and descrizione = 'Porta REI 60 PROVA316'`);
      const corpo5 = psql(`select count(*) from public.preventivi_voci where preventivo_id = '${prev}' and unita_misura = 'corpo'`);
      const domanda = a.stato.dialoghi.find(d => /dettaglio per posizione/.test(d)) || '';
      const [c5, p5, q5, qc5, o5, f5] = v5.split('|');
      if (!domanda || c5 !== '250.00' || !(Number(p5) > 250) || q5 !== '1' || qc5 !== '1' || o5 !== 'fornitore' || f5 !== 'true' || corpo5 !== '0') KO('5: costo sulla voce della posizione: ' + JSON.stringify({ domanda: domanda.slice(0, 80), v5, corpo5 }));
      else righe.push('5. «Usa nel preventivo cliente» con l\'offerta P-02: domanda «' + domanda.split('\n')[0].slice(0, 80) + '…» → OK: costo 250,00 sulla voce della posizione P-02, prezzo ' + p5 + ' (ricarico), quantità calcolata 1, origine fornitore, nessuna voce «a corpo»');
      a.stato.rifiutaConfirm = true;
      await a.page.evaluate(async id => { await usaQuotazioneFornitoreNelPreventivo(id); }, pf);
      await attendiQuiete(a.stato, 1500);
      a.stato.rifiutaConfirm = false;
      const corpo5b = psql(`select count(*) || '|' || coalesce(max(costo_unitario)::numeric(12,2)::text, '-') from public.preventivi_voci where preventivo_id = '${prev}' and unita_misura = 'corpo' and preventivo_fornitore_id = '${pf}'`);
      if (corpo5b !== '1|250.00') KO('5: Annulla → voce a corpo: ' + corpo5b); else righe.push('5. stessa domanda → Annulla: voce «a corpo» come sempre (costo 250,00)');
      erroriJs(a, 'Acquisti'); erroriRete(a, 'Acquisti');
      await chiudi(a);

      // ── 6. dopo l'esito ─────────────────────────────────────────────
      psqlAdmin(`set session_replication_role = replica; update public.preventivi set stato = 'accettato' where id = '${prev}'`);
      const a2 = await apriSito(browser, url); sessioni.push(a2);
      await login(a2, com);
      await apriEditor(a2, prev);
      const bloccato = await a2.page.evaluate(() => ({
        campi: [...document.querySelectorAll('.pvv-struttura input, .pvv-struttura select, #pvv-tipo-contratto')].every(x => x.disabled),
        bottoni: [...document.querySelectorAll('.pvv-gruppo-testa button')].filter(b => b.style.display !== 'none').length
      }));
      if (!bloccato.campi || bloccato.bottoni) KO('6: Acquisti dopo l\'esito: ' + JSON.stringify(bloccato)); else righe.push('6. Acquisti dopo l\'esito: gruppi, componenti e tipo di contratto in sola lettura');
      const console6 = await a2.page.evaluate(async id => {
        const r = await db.from('preventivi_voci').update({ gruppo: 'Da console' }).eq('preventivo_id', id).select('id');
        return r.error ? r.error.code + ' ' + r.error.message : 'righe ' + (r.data || []).length;
      }, prev);
      if (!/42501/.test(console6)) KO('6: Acquisti da console dopo l\'esito: ' + console6); else righe.push('6. Acquisti da console dopo l\'esito: rifiutato dal database (' + console6.slice(0, 90) + ')');
      erroriJs(a2, 'Acquisti dopo l\'esito'); erroriRete(a2, 'Acquisti dopo l\'esito', [/preventivi_voci.*solo il titolare/]);
      await chiudi(a2);
      const t = await apriSito(browser, url); sessioni.push(t);
      await login(t, tit);
      await apriEditor(t, prev);
      await cambiaCampo(t, await indiceVoce(t, 'Vernice intumescente PROVA316'), 'input.pvv-gruppo', 'Verniciatura intumescente');
      await salva(t);
      const g6 = psql(`select gruppo from public.preventivi_voci where preventivo_id = '${prev}' and descrizione = 'Vernice intumescente PROVA316'`);
      const testate6 = await t.page.evaluate(() => document.querySelectorAll('.pvv-gruppo-testa').length);
      if (g6 !== 'Verniciatura intumescente') KO('6: titolare dopo l\'esito: ' + g6); else righe.push('6. titolare dopo l\'esito: cambia il gruppo della vernice e salva (' + testate6 + ' intestazioni di gruppo)');
      erroriJs(t, 'titolare'); erroriRete(t, 'titolare');
      await chiudi(t);

      // ── 7. rappresentante da console ────────────────────────────────
      psqlAdmin(`set session_replication_role = replica; update public.preventivi set stato = 'inviato_a_rappresentante', inviato_a_rappresentante_il = now() where id = '${prev}'`);
      const r = await apriSito(browser, url); sessioni.push(r);
      await login(r, rap);
      const console7 = await r.page.evaluate(async id => {
        const v = await db.from('preventivi_voci').select('*').eq('preventivo_id', id);
        const u = await db.from('preventivi_voci').update({ gruppo: 'X' }).eq('preventivo_id', id).select('id');
        const p = await db.from('preventivi').update({ tipo_contratto: 'a_corpo' }).eq('id', id).select('id');
        return { voci: v.error ? v.error.code : v.data.length, update: u.error ? u.error.code : (u.data || []).length, tipo: p.error ? p.error.code + ' ' + p.error.message : 'righe ' + (p.data || []).length };
      }, prev);
      const tc7 = psql(`select tipo_contratto from public.preventivi where id = '${prev}'`);
      if (console7.voci !== 0 || console7.update !== 0 || !(/42501/.test(console7.tipo) || console7.tipo === 'righe 0') || tc7 !== 'a_misura') KO('7: rappresentante da console: ' + JSON.stringify(console7) + ' ' + tc7);
      else righe.push('7. rappresentante da console: 0 voci lette, 0 voci cambiate, tipo di contratto rifiutato (' + console7.tipo.slice(0, 90) + '), resta «a_misura»');
      erroriJs(r, 'rappresentante'); erroriRete(r, 'rappresentante', [/preventivi.*Acquisti e il titolare/]);
      await chiudi(r);
    }
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close(); srvPrima.close();
    try { pulisci(); righe.push('pulizia: cliente, progetto, preventivo, voci e offerta di prova tolti'); } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/316)' : ' (con sql/316)'));
})();
