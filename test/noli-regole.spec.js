#!/usr/bin/env node
// F16.19 (js/158, sql/318): noli, domanda «Nolo necessario?» e regole base,
// SOLO AVVISI. Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una
// COPIA: SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>)
// e il sito di prima in NOLI_SITO_PRIMA (git archive HEAD).
//  1. Acquisti: preventivo porte REI con posizione P-01 alta 500 cm (5 m) e
//     P-02 di 210 cm: riquadro «🏗️ Noli» con UNA domanda (PLE, P-01); un
//     preventivo senza progetto: nessuna domanda; editor (fuori dai
//     riquadri) e PDF identici al sito di prima.
//  2. PDF e invio senza risposta: un solo avviso (con sql/317 nello stesso
//     messaggio delle voci obbligatorie); Annulla = non inviato.
//  3. «🚫 No…»: «Altro» senza nota rifiutato, motivo dalla lista salvato,
//     domanda sparita e niente avviso; «↩ Cambia risposta» la rimette.
//  4. «✅ Sì, aggiungi il nolo»: voce Nolo PLE 2 giorni (1 + 1 consegna e
//     ritiro, senza giorni uomo) a 150 €/giorno e voce di consegna e ritiro
//     120 €, prezzo 0; risposta «confermato»; salvate; avviso sparito.
//  5. Acquisti da console: regole 42501; tecnico e rappresentante: 0 regole,
//     risposta rifiutata.
//  6. Titolare: Impostazioni «🏗️ Regole dei noli», 6 regole, regola nuova,
//     PLE non attiva = domanda sparita, riattivata.
// Con NOLI_SENZA_SQL=1 (dopo il ROLLBACK di sql/318): editor e PDF identici
// al sito di prima, nessun errore (solo il 404 di noli_regole_attive),
// nessun avviso dei noli. Dati di prova tolti alla fine.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... NOLI_SITO_PRIMA=... node noli-regole.spec.js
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
const CARTELLA_OUT = CONF.NOLI_RISULTATI || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-noli-regole');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/318';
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




// ── Prova F16.19 (sql/318) ─────────────────────────────────────────────
const SENZA_SQL = CONF.NOLI_SENZA_SQL === '1';
const NOTA = 'PROVA sql/318';
const SITO_PRIMA = CONF.NOLI_SITO_PRIMA ? path.resolve(CONF.NOLI_SITO_PRIMA) : null;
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
  await attendiQuiete(s.stato, 1200);
}
const salva = async s => { const ok = await s.page.evaluate(async () => await salvaVociPreventivo()); await attendiQuiete(s.stato, 1200); return ok; };
// testo dell'editor SENZA i riquadri delle voci obbligatorie e dei noli
const editorSenzaRiquadri = s => s.page.evaluate(() => {
  const b = document.querySelector('#pvd-costi-content').cloneNode(true);
  b.querySelectorAll('#pvv-voci-obbl, .vob-segno, #pvv-noli, #pvv-senza-modello').forEach(x => x.remove());
  document.body.appendChild(b); b.style.position = 'absolute'; b.style.left = '-5000px';
  const t = b.innerText.replace(/\s+/g, ' ').trim(); b.remove(); return t;
});
const vociDb = id => psql(`select coalesce(string_agg(categoria || ':' || descrizione || ':' || quantita::numeric(12,0) || ':' || costo_unitario::numeric(12,2) || ':' || prezzo_unitario::numeric(12,2), ',' order by ordinamento), '') from public.preventivi_voci where preventivo_id = '${id}'`);
const domandeRiquadro = s => s.page.evaluate(() => [...document.querySelectorAll('#pvv-noli .vob-riga')].map(x => x.innerText.replace(/\s+/g, ' ').trim()));
const bottoneNoli = (s, testoBottone) => s.page.evaluate(t => {
  const b = [...document.querySelectorAll('#pvv-noli button')].find(x => x.innerText.includes(t));
  if (!b) return false; b.click(); return true;
}, testoBottone);
const dialoghiNoli = (s, da) => s.stato.dialoghi.slice(da).filter(d => /Noli senza risposta/.test(d));

(async () => {
  fs.mkdirSync(DOWNLOAD, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  if (!SITO_PRIMA || !fs.existsSync(path.join(SITO_PRIMA, 'index.html'))) fermati('serve NOLI_SITO_PRIMA=<cartella col sito di prima (git archive HEAD)>');
  const con318 = psql("select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'regole_noli'") === '1';
  const con317 = psql("select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'voci_obbligatorie'") === '1';
  if (SENZA_SQL && con318) fermati('NOLI_SENZA_SQL=1 ma sql/318 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con318) fermati('sql/318 non eseguito nel database di prova (o NOLI_SENZA_SQL=1)');

  const srv = await avviaSito();
  const srvPrima = await avviaSito(SITO_PRIMA);
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const urlPrima = 'http://127.0.0.1:' + srvPrima.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante'), tec = primo('tecnico');

  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    ${con318 ? `delete from public.preventivi_noli_risposte where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.regole_noli where descrizione_voce like '%PROVA318%';
    update public.regole_noli set costo_giorno = 0, costo_trasporto = 0, attiva = true where componente = 'ple';` : ''}
    ${con317 ? `delete from public.voci_obbligatorie_escluse where preventivo_id in (select id from public.preventivi where note = '${NOTA}');` : ''}
    delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi where note = '${NOTA}';
    delete from public.progetti_tecnici_posizioni where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo = '${NOTA}');
    delete from public.progetti_tecnici_schede where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo = '${NOTA}');
    delete from public.progetti_tecnici where titolo = '${NOTA}';
    delete from public.clienti where ragione_sociale like '${NOTA}%';`);
  pulisci();
  const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const cli = uuid(psqlAdmin(`insert into public.clienti (ragione_sociale, citta, stato, rappresentante_id) values ('${NOTA} Cliente', 'Milano', 'attivo', '${rap.id}') returning id`));
  const prog = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato)
    values ('${cli}', '${rap.id}', '${NOTA}', 'Porte REI / tagliafuoco', 'Prova noli', 'in_preventivazione') returning id`));
  const sch = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati) values ('${prog}', 'porte_rei', 1, '{"tipo_intervento":"fornitura_e_posa"}') returning id`));
  // seconda scheda: rilevazione con «uffici 2 m» (sotto 2,5 m: nessuna domanda)
  psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati) values ('${prog}', 'rilevazione_incendi', 1, '{"altezza":"uffici 2 m"}')`);
  psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values
    ('${prog}', '${sch}', 1, 'Portone magazzino', 1, '{"larghezza":400,"altezza":500}'),
    ('${prog}', '${sch}', 2, 'Uscita uffici', 1, '{"larghezza":90,"altezza":210}')`);
  const nuovoPrev = conProgetto => uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi (cliente_id, commerciale_id, rappresentante_id, progetto_tecnico_id, tipo, stato, totale_imponibile, iva_perc, note, data_emissione)
    values ('${cli}', '${com.id}', '${rap.id}', ${conProgetto ? `'${prog}'` : 'null'}, 'fornitura_e_posa', 'bozza', 1600, 22, '${NOTA}', current_date) returning id`));
  const prev = nuovoPrev(true), prevSenza = nuovoPrev(false);
  [prev, prevSenza].forEach(p => psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento) values
    ('${p}', 'materiale', 'Portone REI 120 PROVA318', 'pz', 1, 2000, 3200, 0),
    ('${p}', 'manodopera', 'Posa in opera portone PROVA318', 'pz', 1, 300, 500, 1)`));
  if (con318) psqlAdmin(`update public.regole_noli set costo_giorno = 150, costo_trasporto = 120 where componente = 'ple' and campo = 'altezza'`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[eo]$/.test(x.dove)) &&
      !(x.dove === '/preventivi_condizioni_diverse' && /relationship/.test(x.msg)) &&
      // js/18 (di prima): preventivo SENZA progetto tecnico = allegati con progetto_id «null» (400)
      !(x.dove === '/progetti_tecnici_allegati' && /uuid: "null"/.test(x.msg)) && !(ammessi && ammessi(x)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  try {
    // ── Sito di prima: editor e PDF di riferimento ───────────────────
    const p0 = await apriSito(browser, urlPrima); sessioni.push(p0);
    await login(p0, com);
    await apriEditor(p0, prev);
    const paginaPrima = await editorSenzaRiquadri(p0);
    const pdfPrima = contenutoPdf(testoPdf(fs.readFileSync(await generaPdf(p0))));
    erroriJs(p0, 'sito di prima');
    await chiudi(p0);
    righe.push('riferimento: sito di prima (git HEAD), Acquisti, editor e PDF di un preventivo porte REI con 2 voci' + (con317 ? ' (con sql/317)' : ''));

    if (SENZA_SQL) {
      const a = await apriSito(browser, url); sessioni.push(a);
      await login(a, com);
      await apriEditor(a, prev);
      const pagina = await editorSenzaRiquadri(a);
      const nuovi = await a.page.evaluate(() => document.querySelectorAll('#pvv-noli').length);
      if (pagina !== paginaPrima || nuovi) KO('senza: editor diverso da prima: ' + JSON.stringify({ uguale: pagina === paginaPrima, nuovi }));
      else righe.push('Acquisti senza sql/318: editor identico a prima, nessun riquadro dei noli');
      const d0 = a.stato.dialoghi.length;
      const pdf = contenutoPdf(testoPdf(fs.readFileSync(await generaPdf(a))));
      if (pdf !== pdfPrima) KO('senza: PDF diverso da prima'); else righe.push('senza sql/318: PDF identico a prima');
      if (dialoghiNoli(a, d0).length) KO('senza: avviso dei noli comparso');
      a.stato.rifiutaConfirm = true;
      const d1 = a.stato.dialoghi.length;
      await a.page.evaluate(async () => { await inviaPdfClienteATitolareERappresentante(); });
      await attendiQuiete(a.stato, 800);
      a.stato.rifiutaConfirm = false;
      if (dialoghiNoli(a, d1).length) KO('senza: avviso dei noli all\'invio');
      else righe.push('senza sql/318: invio senza avvisi dei noli (dialoghi: ' + a.stato.dialoghi.slice(d1).map(x => x.slice(0, 40)).join(' | ') + ')');
      await a.page.evaluate(() => gotoPage('impostazioni'));
      erroriJs(a, 'Acquisti senza sql/318');
      erroriRete(a, 'Acquisti senza sql/318');
      const rpc = a.stato.rete.filter(x => /nol/.test(x.dove));
      righe.push('senza sql/318: richieste dei noli in errore solo ' + JSON.stringify(rpc.map(x => x.status + ' ' + x.dove)));
      if (rpc.length > 1) KO('senza: più di una richiesta per sapere se c\'è sql/318');
      await chiudi(a);
      const t = await apriSito(browser, url); sessioni.push(t);
      await login(t, tit);
      await t.page.evaluate(() => gotoPage('impostazioni'));
      await attendiQuiete(t.stato, 1200);
      const card = await t.page.evaluate(() => ge('si-noli-card').style.display);
      if (card !== 'none') KO('senza: card delle regole dei noli visibile'); else righe.push('titolare senza sql/318: card «Regole dei noli» nascosta');
      erroriJs(t, 'titolare senza sql/318');
      await chiudi(t);
    } else {
      // 1. Acquisti: una domanda (PLE per P-01 a 5 m), niente per 210 cm e 2 m
      const a = await apriSito(browser, url); sessioni.push(a);
      await login(a, com);
      await apriEditor(a, prev);
      const dom = await domandeRiquadro(a);
      if (dom.length !== 1 || !/Nolo necessario\? 🏗️ PLE/.test(dom[0]) || !/P-01: altezza 5 m/.test(dom[0])) KO('1. domande: ' + JSON.stringify(dom));
      else righe.push('1. Acquisti: riquadro «🏗️ Noli: 1 domanda senza risposta» → «' + dom[0].slice(0, 110) + '»; niente per P-02 (210 cm) né per «uffici 2 m»');
      const pagina = await editorSenzaRiquadri(a);
      if (pagina !== paginaPrima) KO('1. editor (fuori dai riquadri) diverso dal sito di prima');
      else righe.push('1. editor fuori dal riquadro identico al sito di prima (voci e totali)');
      // 2. PDF: un solo avviso; PDF identico
      const d0 = a.stato.dialoghi.length;
      const pdf = contenutoPdf(testoPdf(fs.readFileSync(await generaPdf(a))));
      const dlgPdf = a.stato.dialoghi.slice(d0);
      const nol = dlgPdf.filter(d => /Noli senza risposta/.test(d));
      if (nol.length !== 1 || !/PLE/.test(nol[0]) || !/OK = genero il PDF lo stesso/.test(nol[0])) KO('2. avviso prima del PDF: ' + JSON.stringify(dlgPdf));
      if (con317 && !/mancano voci obbligatorie/.test(nol[0] || '')) KO('2. con sql/317 l\'avviso dei noli non è nello stesso messaggio: ' + JSON.stringify(dlgPdf));
      if (pdf !== pdfPrima) KO('2. PDF diverso dal sito di prima');
      else righe.push('2. PDF: ' + dlgPdf.length + ' avviso («Noli senza risposta» ' + (con317 ? 'nello stesso messaggio delle voci obbligatorie' : 'da solo') + ', OK = PDF), PDF identico al sito di prima');
      // invio con Annulla
      a.stato.rifiutaConfirm = true;
      const d1 = a.stato.dialoghi.length;
      await a.page.evaluate(async () => { await inviaPdfClienteATitolareERappresentante(); });
      await attendiQuiete(a.stato, 800);
      a.stato.rifiutaConfirm = false;
      const dlg = a.stato.dialoghi.slice(d1);
      const inviato = psql(`select coalesce(inviato_a_titolare_il::text, '-') from public.preventivi where id = '${prev}'`);
      if (dlg.filter(d => /Noli senza risposta/.test(d)).length !== 1 || inviato !== '-') KO('2. invio: ' + JSON.stringify({ dlg, inviato }));
      else righe.push('2. invio: avviso dei noli (' + dlg.length + ' messaggi in tutto), con Annulla non parte');

      // 3. «🚫 No…»
      if (!(await bottoneNoli(a, 'No…'))) KO('3. bottone No… non trovato');
      await attendi(300);
      await a.page.evaluate(() => { ge('mnn-motivo').value = 'altro'; ge('mnn-nota').value = ''; });
      await a.page.evaluate(async () => { await salvaNoNolo(); });
      if (!/Con «Altro» scrivi la nota/.test(await toastTesto(a))) KO('3. «Altro» senza nota accettato');
      await a.page.evaluate(() => { ge('mnn-motivo').value = 'attrezzatura_cliente'; ge('mnn-nota').value = 'PLE  del cliente'; });
      await a.page.evaluate(async () => { await salvaNoNolo(); });
      await attendiQuiete(a.stato, 800);
      const risp = psql(`select risposta || '|' || motivo || '|' || coalesce(nota, '') || '|' || risposto_da_nome || '|' || gruppo_nome from public.preventivi_noli_risposte where preventivo_id = '${prev}'`);
      const pres = await testo(a, '#pvv-noli .vob-presenti');
      if (!/^escluso\|attrezzatura_cliente\|PLE del cliente\|/.test(risp) || (await domandeRiquadro(a)).length || !/PLE non serve/.test(pres)) KO('3. No: ' + JSON.stringify({ risp, pres }));
      else righe.push('3. «🚫 No…»: «Altro» senza nota rifiutato; «Attrezzatura del cliente» salvato (' + risp + '); riquadro: «' + pres.slice(0, 90) + '»');
      const d2 = a.stato.dialoghi.length;
      await generaPdf(a);
      if (dialoghiNoli(a, d2).length) KO('3. avviso dei noli dopo la risposta No'); else righe.push('3. PDF dopo la risposta: nessun avviso dei noli');
      // ↩ Cambia risposta
      const d3 = a.stato.dialoghi.length;
      await bottoneNoli(a, 'Cambia risposta');
      await attendiQuiete(a.stato, 800);
      if (!/Togliere la risposta/.test(a.stato.dialoghi[d3] || '') || psql(`select count(*) from public.preventivi_noli_risposte where preventivo_id = '${prev}'`) !== '0' || (await domandeRiquadro(a)).length !== 1) KO('3. Cambia risposta');
      else righe.push('3. «↩ Cambia risposta»: risposta tolta, la domanda torna');

      // 4. «✅ Sì, aggiungi il nolo»
      await bottoneNoli(a, 'Sì, aggiungi il nolo');
      await attendiQuiete(a.stato, 800);
      const nuove = await a.page.evaluate(() => vociPreventivoDati.slice(-2).map(v => [v.categoria, v.descrizione, v.unita_misura, v.quantita, v.costo_unitario, v.prezzo_unitario].join('|')));
      const attese = ['nolo|Nolo piattaforma di lavoro elevabile (PLE): 2 giorni (compresi 1 per consegna e ritiro)|giorni|2|150|0',
        'nolo|Nolo piattaforma di lavoro elevabile (PLE) - consegna e ritiro|a corpo|1|120|0'];
      if (nuove.join('\n') !== attese.join('\n')) KO('4. voci aggiunte: ' + JSON.stringify(nuove));
      const conf = psql(`select risposta || '|' || risposto_da_nome from public.preventivi_noli_risposte where preventivo_id = '${prev}'`);
      if (!/^confermato\|/.test(conf) || (await domandeRiquadro(a)).length) KO('4. risposta Sì: ' + conf);
      if (!(await salva(a))) KO('4. salvataggio');
      const vdb = vociDb(prev);
      if (!/nolo:Nolo piattaforma di lavoro elevabile \(PLE\): 2 giorni[^:]*:2:150\.00:/.test(vdb) || !/consegna e ritiro:1:120\.00:/.test(vdb)) KO('4. voci nel database: ' + vdb);
      else righe.push('4. «✅ Sì»: voci «' + attese[0].split('|')[1] + '» (2 gg × 150 €) e «consegna e ritiro» (120 €), prezzo 0, risposta ' + conf + ', salvate');
      const d4 = a.stato.dialoghi.length;
      a.stato.rifiutaConfirm = true;
      await a.page.evaluate(async () => { await inviaPdfClienteATitolareERappresentante(); });
      await attendiQuiete(a.stato, 800);
      a.stato.rifiutaConfirm = false;
      if (dialoghiNoli(a, d4).length) KO('4. avviso dei noli con la voce presente'); else righe.push('4. invio con la voce del nolo: nessun avviso dei noli');
      // preventivo senza progetto: nessuna domanda
      await apriEditor(a, prevSenza);
      if (await a.page.evaluate(() => !!ge('pvv-noli'))) KO('1. preventivo senza progetto: riquadro dei noli');
      else righe.push('1. preventivo senza progetto tecnico: nessun riquadro dei noli');

      // 5. Acquisti da console
      const cons = await a.page.evaluate(async () => {
        const r1 = await db.from('regole_noli').update({ costo_giorno: 1 }).eq('componente', 'ple');
        const r2 = await db.from('regole_noli').insert({ componente: 'ple', campo: 'altezza', da: 3, descrizione_voce: 'Console', riconosci: 'console' });
        const r3 = await db.from('regole_noli').delete().eq('componente', 'ple').select('id');
        return [r1.error && r1.error.code, r2.error && r2.error.code, (r3.data || []).length];
      });
      if (cons.join() !== '42501,42501,0') KO('5. console di Acquisti: ' + JSON.stringify(cons));
      else righe.push('5. Acquisti da console: regola cambiata 42501, nuova 42501, cancellazione 0 righe');
      erroriJs(a, 'Acquisti');
      erroriRete(a, 'Acquisti', x => (x.status === 403 || x.status === 401) && /regole_noli/.test(x.dove));
      await chiudi(a);
      const regTec = await rest('/regole_noli?select=id', tokenDi(tec));
      const regRap = await rest('/regole_noli?select=id', tokenDi(rap));
      let rifiuto = '';
      try { await rest('/preventivi_noli_risposte', tokenDi(tec), { metodo: 'POST', corpo: { preventivo_id: prev, gruppo_chiave: 'x', componente: 'ple', risposta: 'confermato' } }); rifiuto = 'ACCETTATA'; }
      catch (e) { rifiuto = e.message.slice(0, 120); }
      if (regTec.length || regRap.length || !/403|42501/.test(rifiuto)) KO('5. tecnico/rappresentante: ' + JSON.stringify({ regTec: regTec.length, regRap: regRap.length, rifiuto }));
      else righe.push('5. tecnico e rappresentante da console: 0 regole; risposta del tecnico rifiutata (' + rifiuto.slice(0, 60) + ')');

      // 6. Titolare: Impostazioni e regole
      const t = await apriSito(browser, url); sessioni.push(t);
      await login(t, tit);
      await t.page.evaluate(() => gotoPage('impostazioni'));
      await attendiQuiete(t.stato, 1500);
      const card = await t.page.evaluate(() => ge('si-noli-card').style.display);
      await t.page.evaluate(async () => { await apriRegoleNoli(); });
      await attendiQuiete(t.stato, 600);
      const nRegole = await t.page.evaluate(() => document.querySelectorAll('#mrn-elenco .card').length);
      if (card === 'none' || nRegole !== 6) KO('6. Impostazioni: ' + JSON.stringify({ card, nRegole }));
      else righe.push('6. titolare: card «🏗️ Regole dei noli» in Impostazioni, 6 regole base');
      await t.page.evaluate(async () => {
        await apriRegolaNolo();
        ge('mrn1-componente').value = 'altro'; ge('mrn1-campo').value = 'Peso'; ge('mrn1-tipo').value = 'soglia';
        ge('mrn1-da').value = '50'; ge('mrn1-sotto').value = '30';
        ge('mrn1-descrizione').value = 'Nolo PROVA318'; ge('mrn1-riconosci').value = 'Prova318';
        await salvaRegolaNolo();
      });
      const errSoglie = await toastTesto(t);
      await t.page.evaluate(async () => { ge('mrn1-sotto').value = '80'; ge('mrn1-costo-giorno').value = '12,5'; await salvaRegolaNolo(); });
      await attendiQuiete(t.stato, 600);
      const nuovaReg = psql(`select campo || '|' || da || '|' || sotto || '|' || costo_giorno || '|' || riconosci || '|' || creato_da_nome from public.regole_noli where descrizione_voce = 'Nolo PROVA318'`);
      if (!/più piccolo/.test(errSoglie) || !/^peso\|50\.00\|80\.00\|12\.50\|prova318\|/.test(nuovaReg)) KO('6. regola nuova: ' + JSON.stringify({ errSoglie, nuovaReg }));
      else righe.push('6. regola nuova: soglie al contrario rifiutate, poi salvata (' + nuovaReg + ')');
      // PLE non attiva: la domanda sparisce (sul preventivo nuovo senza voce)
      const prev3 = nuovoPrev(true);
      psqlAdmin(`set session_replication_role = replica; insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento) values ('${prev3}', 'materiale', 'Portone PROVA318', 'pz', 1, 100, 200, 0)`);
      const idPle = psql(`select string_agg(id::text, ',') from public.regole_noli where componente = 'ple'`).split(',');
      await t.page.evaluate(() => closeM('m-regole-noli'));
      await apriEditor(t, prev3);
      const conPle = await domandeRiquadro(t);
      for (const id of idPle) await t.page.evaluate(async x => { await cambiaAttivaRegolaNolo(x, false); }, id);
      await apriEditor(t, prev3);
      const senzaPle = await domandeRiquadro(t);
      for (const id of idPle) await t.page.evaluate(async x => { await cambiaAttivaRegolaNolo(x, true); }, id);
      if (conPle.length !== 1 || senzaPle.length !== 0) KO('6. PLE non attiva: ' + JSON.stringify({ conPle, senzaPle }));
      else righe.push('6. titolare vede la domanda; regole PLE «non attive» = domanda sparita; riattivate');
      erroriJs(t, 'titolare'); erroriRete(t, 'titolare');
      await chiudi(t);
    }
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close(); srvPrima.close();
    try { pulisci(); } catch (e) { KO('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
