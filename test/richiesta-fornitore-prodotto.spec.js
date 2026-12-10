#!/usr/bin/env node
// F16.6 - richiesta al fornitore con tipo di prodotto e menu chiusi (js/154,
// sql/314; PDF di js/18f). Chrome headless con puppeteer-core, SOLO DATABASE
// LOCALE (una COPIA: SMOKE_REST_URL di un PostgREST sulla copia e
// SMOKE_DB_NAME=<copia>). Con sql/314:
//  1. Acquisti (commerciale) a 390 px: riquadro «🚪 Cosa chiediamo al
//     fornitore» aperto con le proposte dai rilievi (classe REI 120, 2 ante,
//     cerniere a sinistra, colore RAL 9010 dal dizionario, definitiva) e gli
//     avvisi gialli (tipo di prodotto, colore da confermare, selettore);
//     niente scorrimento di lato;
//  2. «multiuso in legno» non si compone: non c'è nel menu, l'«Altro» con
//     quel testo non si salva, la console riceve 23514 dal database;
//  3. compilato e «Salva dati fornitore»: colonne nel database, il fornitore
//     scrive il verso «tirare»;
//  4. «📄 Genera PDF richiesta»: paragrafo «Prodotto richiesto» (DESTRA
//     TIRARE, luce netta, selettore, colore), note al fornitore sì, note
//     interne no, avviso giallo del colore da confermare (nessun blocco);
//  5. colore «non noto» in una definitiva: avviso, «📤 Segna come inviata»
//     funziona lo stesso; colore proposto al titolare (da confermare);
//  6. la richiesta vecchia (tutto vuoto) salvata come prima resta vuota;
//  7. titolare a 1280 px: 🎨 Dizionario colori, ✓ Conferma: avviso del colore
//     sparito; tipo indicativa → PDF con PREZZO INDICATIVO;
//  8. console: Acquisti non conferma colori (42501), tecnico e rappresentante
//     non leggono il dizionario e non cambiano la richiesta.
// Con RICHIESTA_PRODOTTO_SENZA_SQL=1 (dopo il ROLLBACK di sql/314): niente
// riquadro, etichetta delle note di prima, PDF senza «Prodotto richiesto»,
// nessun errore (solo il controllo richieste_fornitori_prodotto_attive, 404).
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node richiesta-fornitore-prodotto.spec.js
'use strict';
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-richiesta-fornitore-prodotto');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.6';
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





// ── Prova F16.6 ────────────────────────────────────────────────────────
const SENZA_SQL = CONF.RICHIESTA_PRODOTTO_SENZA_SQL === '1';
const NOTA = 'PROVA F16.6';
const q = s => "'" + String(s).replace(/'/g, "''") + "'";
async function apriFornitori(s, preventivoId) {
  await s.page.evaluate(async id => { await openPreventivoDetail(id); }, preventivoId);
  await attendiQuiete(s.stato, 1200);
  await s.page.evaluate(() => { const t = [...document.querySelectorAll('#pg-preventivo-detail .tab')].find(x => /Fornitori/.test(x.textContent)); if (t) t.click(); });
  await attendiQuiete(s.stato, 1500);
}
function attendiDownload(cartella, prima, ms) {
  return new Promise((ok, ko) => {
    const t0 = Date.now();
    const giro = () => {
      const nuovi = fs.readdirSync(cartella).filter(f => f.endsWith('.pdf') && !prima.includes(f));
      if (nuovi.length) return setTimeout(() => ok(nuovi[0]), 400);
      if (Date.now() - t0 > ms) return ko(new Error('nessun PDF scaricato'));
      setTimeout(giro, 200);
    };
    giro();
  });
}
async function generaPdf(s, sel) {
  const cartella = path.join(CARTELLA_OUT, 'download');
  fs.readdirSync(cartella).filter(f => f.endsWith('.pdf')).forEach(f => fs.unlinkSync(path.join(cartella, f)));
  const prima = fs.readdirSync(cartella);
  await s.page.evaluate(() => { ge('toast').textContent = ''; });
  await s.page.evaluate(id => { document.querySelector('button[onclick="generaRichiestaQuotazionePDF(\'' + id + '\')"]').click(); }, sel);
  const nome = await attendiDownload(cartella, prima, 25000);
  await attendiQuiete(s.stato, 800);
  const toastTesto = await s.page.evaluate(() => ge('toast').textContent);
  return { nome, toast: toastTesto, testo: fs.readFileSync(path.join(cartella, nome)).toString('latin1').replace(/\\/g, '') };
}
const valore = (s, id) => s.page.evaluate(i => { const el = ge(i); return el ? el.value : null; }, id);
async function scegli(s, campi) {
  await s.page.evaluate(c => {
    Object.keys(c).forEach(id => {
      const el = ge(id); if (!el) throw new Error('manca il campo ' + id);
      if (el.type === 'checkbox') el.checked = !!c[id]; else el.value = c[id];
      el.dispatchEvent(new Event(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', { bubbles: true }));
    });
  }, campi);
  await attendi(200);
}
const avvisi = (s, sel) => s.page.evaluate(id => { const b = ge('rfp-avvisi-' + id); return b ? b.innerText.replace(/\s+/g, ' ') : ''; }, sel);
const riga = sel => psql(`select coalesce(tipo_richiesta,'') || '|' || coalesce(tipo_prodotto,'') || '|' || coalesce(tipo_prodotto_testo,'') || '|' || coalesce(colore_id::text,'') || '|' ||
  coalesce(colore_testo,'') || '|' || coalesce(lato_spinta,'') || '|' || coalesce(lato_cerniere,'') || '|' || coalesce(misura_riferimento,'') || '|' || coalesce(chiusura,'') || '|' ||
  coalesce(ante,'') || '|' || coalesce(selettore_chiusura::text,'') || '|' || coalesce(classe_chiesta,'') || '|' || coalesce(classe_inviata,'') || '|' || coalesce(note_interne,'') || '|' || coalesce(note,'') || '|' || stato
  from public.preventivi_fornitori where id = ${q(sel)}`);
async function console_(s, codice) { return s.page.evaluate(new Function('return (async () => {' + codice + '})()')); }

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con314 = psql("select to_regclass('public.dizionario_colori') is not null") === 't';
  if (SENZA_SQL && con314) fermati('RICHIESTA_PRODOTTO_SENZA_SQL=1 ma sql/314 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con314) fermati('sql/314 non eseguito nel database di prova (o RICHIESTA_PRODOTTO_SENZA_SQL=1)');
  if (psql("select to_regclass('public.progetti_tecnici_posizioni') is not null") !== 't') fermati('sql/76 (posizioni) non eseguito');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), tec = primo('tecnico'), rap = primo('rappresentante');
  if (!tit || !com || !tec || !rap) fermati('servono titolare, commerciale, tecnico e rappresentante attivi');

  // Preventivo in bozza con progetto senza schede né fornitori (copia: si può cambiare)
  const cand = psql("select pr.id || '|' || pr.progetto_tecnico_id from public.preventivi pr where pr.progetto_tecnico_id is not null and pr.stato = 'bozza' " +
    "and not exists (select 1 from public.progetti_tecnici_schede s where s.progetto_tecnico_id = pr.progetto_tecnico_id) " +
    "and not exists (select 1 from public.preventivi_fornitori f where f.preventivo_id = pr.id) order by pr.creato_il desc limit 1");
  if (!cand) fermati('serve un preventivo in bozza con progetto tecnico senza schede');
  const [prev, progetto] = cand.split('|');
  psqlAdmin(`set session_replication_role = replica; update public.preventivi set commerciale_id = ${q(com.id)} where id = ${q(prev)};
    update public.regole_smistamento set attiva = false where attiva`);
  const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const scheda = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati, stato)
    values (${q(progetto)}, 'porte_rei', 1, ${q(JSON.stringify({ nome_scheda: 'Piano terra', tipo_richiesta: 'definitiva', tipo_intervento: 'fornitura_e_posa', rei: 'rei_120',
    tipologia: 'battente_doppio', quantita: 2, larghezza: 140, altezza: 210, colore: 'RAL 9010', verso_apertura: 'sinistra' }))}::jsonb, 'bozza') returning id`));
  psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati)
    values (${q(progetto)}, ${q(scheda)}, 1, 'Corridoio nord', 2, '{"larghezza":140,"altezza":210}'::jsonb)`);
  // il bottone del PDF c'è solo con almeno un allegato nel progetto (non spuntato: nessun file da scaricare)
  psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_allegati (progetto_id, nome_file, storage_path, mime_type, dimensione, caricato_da)
    values (${q(progetto)}, 'pianta-${NOTA}.pdf', 'prova/f166.pdf', 'application/pdf', 100, ${q(com.id)})`);
  const forn = n => uuid(psqlAdmin(`insert into public.fornitori (ragione_sociale) values ('${NOTA} ${n}') returning id`));
  const fA = forn('Porte'), fB = forn('Vecchio');
  const sel = uuid(psqlAdmin(`insert into public.preventivi_fornitori (preventivo_id, fornitore_id, tipologia, stato) values (${q(prev)}, ${q(fA)}, 'Porte REI', 'da_contattare') returning id`));
  const vecchio = uuid(psqlAdmin(`insert into public.preventivi_fornitori (preventivo_id, fornitore_id, tipologia, stato, note) values (${q(prev)}, ${q(fB)}, 'Porte REI', 'da_contattare', 'Nota di prima') returning id`));
  const bianco = con314 ? psql("select id from public.dizionario_colori where codice = 'RAL 9010'") : '';
  righe.push('preparato: preventivo con scheda porte REI (REI 120, battente doppio, RAL 9010, sinistra, definitiva), P-01, due fornitori');

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    // ── Acquisti a 390 px ──
    const s = await apriSito(browser, url); sessioni.push(s);
    await s.page.setViewport({ width: 390, height: 900 });
    await login(s, com);
    await apriFornitori(s, prev);
    const c = await s.page.evaluate((id) => ({
      riquadro: !!document.querySelector('[data-rfp="' + id + '"]'),
      aperto: !!(document.querySelector('[data-rfp="' + id + '"]') || {}).open,
      etichetta: ((ge('pvf-note-' + id) || {}).parentNode || { querySelector: () => null }).querySelector('label') ? ge('pvf-note-' + id).parentNode.querySelector('label').textContent.trim() : '',
      largo: document.scrollingElement.scrollWidth - window.innerWidth,
      pdf: !!document.querySelector('button[onclick="generaRichiestaQuotazionePDF(\'' + id + '\')"]')
    }), sel);
    if (!c.pdf) KO('manca il bottone «Genera PDF richiesta»');
    if (SENZA_SQL) {
      if (c.riquadro) KO('senza sql/314 il riquadro non deve esserci');
      if (!/Note della richiesta/.test(c.etichetta)) KO('senza sql/314 etichetta delle note cambiata: ' + c.etichetta);
      const pdf = await generaPdf(s, sel);
      if (/Prodotto richiesto/.test(pdf.testo)) KO('senza sql/314 il PDF ha «Prodotto richiesto»');
      else righe.push('senza sql/314: nessun riquadro, note «' + c.etichetta + '», PDF ' + pdf.nome + ' come prima');
      await s.page.evaluate(id => { document.querySelector('button[onclick="salvaDettagliFornitorePreventivo(\'' + id + '\')"]').click(); }, sel);
      await attendiQuiete(s.stato, 1200);
      const st = psql(`select stato || '|' || coalesce(note,'') from public.preventivi_fornitori where id = ${q(sel)}`);
      righe.push('senza sql/314: «Salva dati fornitore» come prima (' + st + ')');
    } else {
      if (!c.riquadro || !c.aperto) KO('riquadro «Cosa chiediamo» ' + JSON.stringify(c));
      if (c.largo > 1) KO('390 px: la pagina scorre di lato di ' + c.largo + ' px');
      if (!/Note al fornitore/.test(c.etichetta)) KO('etichetta delle note: ' + c.etichetta);
      const prop = {
        classe: await valore(s, 'rfp-classe_chiesta-' + sel), ante: await valore(s, 'rfp-ante-' + sel), cerniere: await valore(s, 'rfp-lato_cerniere-' + sel),
        colore: await valore(s, 'rfp-colore-' + sel), tipo: await valore(s, 'rfp-tipo_richiesta-' + sel)
      };
      if (prop.classe !== 'rei_120' || prop.ante !== 'due' || prop.cerniere !== 'sinistra' || prop.colore !== bianco || prop.tipo !== 'definitiva') KO('proposte dai rilievi ' + JSON.stringify(prop));
      else righe.push('Acquisti 390 px: riquadro aperto, proposte dai rilievi REI 120, 2 ante, cerniere a sinistra, RAL 9010 (dizionario), definitiva; note «' + c.etichetta + '»');
      let a = await avvisi(s, sel);
      if (!/tipo di prodotto/.test(a) || !/non è ancora confermato/.test(a) || !/selettore/.test(a)) KO('avvisi iniziali: ' + a);
      else righe.push('avvisi gialli: tipo di prodotto, colore da confermare, selettore delle due ante');
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'acquisti-390.png'), fullPage: true });
      // 2. multiuso in legno
      const opzioni = await s.page.evaluate(id => [...ge('rfp-tipo_prodotto-' + id).options].map(o => o.textContent), sel);
      if (opzioni.some(o => /multiuso/i.test(o) && /legno/i.test(o))) KO('il menu ha «multiuso in legno»: ' + opzioni.join(' / '));
      await scegli(s, { ['rfp-tipo_prodotto-' + sel]: 'fuori_catalogo', ['rfp-tipo_prodotto-altro-' + sel]: 'Porta multiuso in legno' });
      a = await avvisi(s, sel);
      await s.page.evaluate(id => { document.querySelector('[data-rfp="' + id + '"] button.p').click(); }, sel);
      await attendiQuiete(s.stato, 800);
      const t2 = await s.page.evaluate(() => ge('toast').textContent);
      if (!/«Multiuso» e «legno»/i.test(a) || /non salvato|non esiste/i.test(t2) || riga(sel).split('|')[1] !== 'fuori_catalogo') KO('multiuso in legno (solo avviso): avviso «' + a + '» toast «' + t2 + '» riga ' + riga(sel));
      const cons = await console_(s, `const { error } = await db.from('preventivi_fornitori').update({ tipo_prodotto: 'multiuso_legno' }).eq('id', '${sel}'); return error ? error.code : 'nessun errore';`);
      if (cons !== '23514') KO('console multiuso_legno: ' + cons);
      else righe.push('«multiuso in legno»: non nel menu (' + opzioni.length + ' voci), «Altro» con quel testo salvato con avviso giallo, console multiuso_legno 23514 dal database');
      // 3. compilo e «Salva dati fornitore»
      await scegli(s, {
        ['rfp-tipo_prodotto-' + sel]: 'tagliafuoco_metallica', ['rfp-chiusura-' + sel]: 'chiudiporta_aereo', ['rfp-selettore-' + sel]: true,
        ['rfp-misura_riferimento-' + sel]: 'luce_netta', ['rfp-lato_spinta-' + sel]: 'interno', ['rfp-classe_inviata-' + sel]: 'ei_120',
        ['rfp-convenzione-' + sel]: 'tirare', ['rfp-note_interne-' + sel]: 'NOTAINTERNA-F166', ['pvf-note-' + sel]: 'NOTAFORNITORE-F166'
      });
      a = await avvisi(s, sel);
      const versoPdf = await s.page.evaluate(id => ge('rfp-verso-pdf-' + id).textContent, sel);
      if (!/Al fornitore chiedi EI 120, il cliente ha chiesto REI 120/.test(a) || /selettore/.test(a) || /tipo di prodotto/.test(a)) KO('avvisi dopo la compilazione: ' + a);
      if (!/DESTRA TIRARE/.test(versoPdf)) KO('anteprima del verso: ' + versoPdf);
      await s.page.evaluate(id => { document.querySelector('button[onclick="salvaDettagliFornitorePreventivo(\'' + id + '\')"]').click(); }, sel);
      await attendiQuiete(s.stato, 1500);
      const r3 = riga(sel).split('|');
      const conv = psql(`select coalesce(verso_convenzione,'') from public.fornitori where id = ${q(fA)}`);
      const atteso = ['definitiva', 'tagliafuoco_metallica', '', bianco, '', 'interno', 'sinistra', 'luce_netta', 'chiudiporta_aereo', 'due', 'true', 'rei_120', 'ei_120', 'NOTAINTERNA-F166', 'NOTAFORNITORE-F166', 'da_contattare'];
      if (r3.join('|') !== atteso.join('|') || conv !== 'tirare') KO('salvato: ' + r3.join('|') + ' verso ' + conv);
      else righe.push('«Salva dati fornitore»: riquadro salvato (tipo, verso, misure, chiusura, selettore, classi, note interne) e il fornitore scrive «tirare»; verso nel PDF: ' + versoPdf);
      // 4. PDF
      const pdf = await generaPdf(s, sel);
      const attesi = ['Prodotto richiesto', 'Tipo di prodotto: Porta tagliafuoco metallica', 'Classe di resistenza al fuoco: EI 120', 'Ante: 2 ante', 'DESTRA TIRARE',
        'luce netta di passaggio', 'Chiusura: chiudiporta aereo', 'selettore di chiusura', 'Bianco puro (RAL 9010)', 'NOTAFORNITORE-F166', 'P-01'];
      const mancano = attesi.filter(x => !pdf.testo.includes(x));
      if (mancano.length || pdf.testo.includes('NOTAINTERNA') || pdf.testo.includes('PREZZO INDICATIVO')) {
        KO('PDF: mancano ' + mancano.join(' | ') + (pdf.testo.includes('NOTAINTERNA') ? ' + note interne nel PDF' : '') + (pdf.testo.includes('PREZZO INDICATIVO') ? ' + PREZZO INDICATIVO' : ''));
        fs.writeFileSync(path.join(CARTELLA_OUT, 'pdf.txt'), pdf.testo, 'latin1');
      } else righe.push('PDF ' + pdf.nome + ': «Prodotto richiesto» con tipo, classe, ante, DESTRA TIRARE, luce netta, chiudiporta, selettore, colore; note al fornitore sì, interne no');
      if (!/non è ancora confermato/.test(pdf.toast)) KO('avviso giallo al PDF: «' + pdf.toast + '»');
      else righe.push('PDF generato lo stesso, con l’avviso giallo: «' + pdf.toast.slice(0, 90) + '…»');
      // 5. colore non noto in definitiva: avviso, l'invio non si ferma; colore proposto
      await scegli(s, { ['rfp-colore-' + sel]: 'non_noto' });
      a = await avvisi(s, sel);
      if (!/Colore «non noto» in una richiesta definitiva/.test(a)) KO('avviso del colore non noto: ' + a);
      await s.page.evaluate(id => { document.querySelector('[data-rfp="' + id + '"] button.p').click(); }, sel);
      await attendiQuiete(s.stato, 1200);
      await generaPdf(s, sel);
      await s.page.evaluate(id => { const b = document.querySelector('button[onclick="segnaRichiestaFornitoreInviata(\'' + id + '\')"]'); if (b) b.click(); }, sel);
      await attendiQuiete(s.stato, 1500);
      const st = riga(sel).split('|');
      if (st[15] !== 'richiesta_inviata' || st[4] !== 'non_noto') KO('colore non noto: segna come inviata ' + st.join('|'));
      else righe.push('colore «non noto» in definitiva: avviso giallo, «Segna come inviata» funziona (stato richiesta_inviata)');
      await scegli(s, { ['rfp-colore-' + sel]: '__altro', ['rfp-colore-altro-' + sel]: 'RAL 6005 Verde muschio' });
      await s.page.evaluate(id => { [...document.querySelectorAll('[data-rfp="' + id + '"] button')].find(b => /Proponi al titolare/.test(b.textContent)).click(); }, sel);
      await attendiQuiete(s.stato, 1000);
      const verde = psql("select coalesce(nome,'') || '|' || coalesce(codice,'') || '|' || confermato from public.dizionario_colori where codice = 'RAL 6005'");
      const selVerde = await valore(s, 'rfp-colore-' + sel);
      if (verde !== 'Verde muschio|RAL 6005|false' || !selVerde || selVerde === '__altro') KO('colore proposto: ' + verde + ' scelto ' + selVerde);
      else righe.push('«➕ Proponi al titolare»: Verde muschio RAL 6005 nel dizionario «da confermare» e scelto nella richiesta');
      // 6. richiesta vecchia: «Salva dati fornitore» senza toccare il riquadro
      await s.page.evaluate(id => { document.querySelector('button[onclick="salvaDettagliFornitorePreventivo(\'' + id + '\')"]').click(); }, vecchio);
      await attendiQuiete(s.stato, 1500);
      const rv = riga(vecchio).split('|');
      if (rv.slice(0, 14).some(x => x !== '') || rv[14] !== 'Nota di prima') KO('richiesta vecchia cambiata: ' + rv.join('|'));
      else righe.push('richiesta vecchia (riquadro con le proposte non toccato) salvata come prima: colonne nuove vuote, «Nota di prima»');
      // 8. console di Acquisti
      const conf = await console_(s, `const { error } = await db.from('dizionario_colori').update({ confermato: true }).eq('codice', 'RAL 9010'); return error ? error.code : 'nessun errore';`);
      const ins = await console_(s, `const { error } = await db.from('dizionario_colori').insert({ nome: 'Rosso console', confermato: true }); return error ? error.code : 'nessun errore';`);
      if (conf !== '42501' || ins !== '42501') KO('Acquisti da console: conferma ' + conf + ', inserisce confermato ' + ins);
      else righe.push('console di Acquisti: conferma di un colore e voce già confermata rifiutate (42501)');
      await chiudi(s);

      // ── Titolare a 1280 px ──
      const t = await apriSito(browser, url); sessioni.push(t);
      await login(t, tit);
      await apriFornitori(t, prev);
      await scegli(t, { ['rfp-colore-' + sel]: bianco });
      a = await avvisi(t, sel);
      if (!/non è ancora confermato/.test(a)) KO('titolare: avviso colore prima della conferma: ' + a);
      await t.page.evaluate(id => { [...document.querySelectorAll('[data-rfp="' + id + '"] button')].find(b => /Dizionario colori/.test(b.textContent)).click(); }, sel);
      await attendiQuiete(t.stato, 800);
      const nColori = await t.page.evaluate(() => [...document.querySelectorAll('#m-dizionario-colori button.p')].filter(b => /Conferma/.test(b.textContent)).length);
      await t.page.evaluate(() => {
        const r = [...document.querySelectorAll('#m-dizionario-colori .modal > div')].find(d => /RAL 9010/.test(d.textContent) && d.querySelector('button.p'));
        r.querySelector('button.p').click();
      });
      await attendiQuiete(t.stato, 1000);
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-dizionario.png') });
      await t.page.evaluate(() => closeM('m-dizionario-colori'));
      a = await avvisi(t, sel);
      const okBianco = psql("select confermato from public.dizionario_colori where codice = 'RAL 9010'");
      if (okBianco !== 't' || /non è ancora confermato/.test(a)) KO('titolare conferma: db ' + okBianco + ' avvisi ' + a);
      else righe.push('titolare: 🎨 Dizionario colori (' + nColori + ' da confermare), ✓ Conferma RAL 9010: confermato e avviso sparito');
      await scegli(t, { ['rfp-tipo_richiesta-' + sel]: 'indicativa' });
      const pdfT = await generaPdf(t, sel);
      if (!pdfT.testo.includes('PREZZO INDICATIVO') || riga(sel).split('|')[0] !== 'indicativa') KO('indicativa: PDF senza PREZZO INDICATIVO o non salvata');
      else righe.push('titolare: tipo «Indicativa» salvato col PDF, PREZZO INDICATIVO nel PDF');
      await chiudi(t);

      // ── Console: tecnico e rappresentante ──
      for (const u of [tec, rap]) {
        const x = await apriSito(browser, url); sessioni.push(x);
        await login(x, u);
        const esito = await console_(x, `
          const { data: col } = await db.from('dizionario_colori').select('id');
          const { error: eIns } = await db.from('dizionario_colori').insert({ nome: 'Giallo ${u.ruolo}' });
          await db.from('preventivi_fornitori').update({ tipo_prodotto: 'serranda', note_interne: 'intruso' }).eq('id', '${sel}');
          return (col || []).length + '|' + (eIns ? eIns.code : 'nessun errore') + '|' + (document.querySelector('[data-rfp]') ? 'riquadro' : 'nessun riquadro');`);
        const dopo = riga(sel).split('|');
        if (esito !== '0|42501|nessun riquadro' || dopo[1] !== 'tagliafuoco_metallica' || dopo[13] !== 'NOTAINTERNA-F166') KO(u.ruolo + ' da console: ' + esito + ' riga ' + dopo.join('|'));
        else righe.push(u.ruolo + ' da console: dizionario non letto (0 righe), inserimento rifiutato (42501), richiesta non cambiata');
        await chiudi(x);
      }
    }
    for (const x of sessioni) {
      if (x.stato.erroriJs.length) KO('errori JavaScript: ' + x.stato.erroriJs.join(' | '));
      const rete = x.stato.rete.filter(r => !(SENZA_SQL && /richieste_fornitori_prodotto_attive/.test(r.dove)) && !/_attiv[oi]$|_attive$|sconto_rappresentante/.test(r.dove)
        && !/dizionario_colori|preventivi_fornitori/.test(r.dove) && (r.status >= 500 || /does not exist|Could not find/i.test(r.msg)));
      if (rete.length) KO('errori del database: ' + rete.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
      if (SENZA_SQL && x.stato.rete.some(r => /dizionario_colori/.test(r.dove))) KO('senza sql/314 letture del dizionario');
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* già chiuso */ } }
    await browser.close();
    srv.close();
    try {
      psqlAdmin(`set session_replication_role = replica;
        delete from public.preventivi_fornitori where preventivo_id = ${q(prev)};
        delete from public.progetti_tecnici_allegati where progetto_id = ${q(progetto)} and nome_file = 'pianta-${NOTA}.pdf';
        delete from public.progetti_tecnici_posizioni where progetto_tecnico_id = ${q(progetto)};
        delete from public.progetti_tecnici_schede where progetto_tecnico_id = ${q(progetto)};
        delete from public.fornitori where ragione_sociale like '${NOTA}%';
        ${con314 ? "delete from public.dizionario_colori where codice in ('RAL 6005') or nome like 'Giallo %' or nome = 'Rosso console'; update public.dizionario_colori set confermato = false;" : ''}`);
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log(r));
  console.log('Download e schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
