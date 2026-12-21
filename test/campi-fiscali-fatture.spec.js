#!/usr/bin/env node
// CA.9 Campi fiscali delle fatture attive (sql/308 + js/132), Chrome headless, SOLO DATABASE LOCALE.
// 1. SENZA sql/308: la segreteria fa la bozza come prima (nessun «Aliquote diverse», nessun dato fiscale),
//    totali di prima; emette una fattura normale e una in split payment (PDF di riferimento).
// 2. applica sql/308 (+ -REGISTRO, notify pgrst): la segreteria fa una fattura con DUE ALIQUOTE e una in SPLIT
//    PAYMENT dalla maschera, le salva e le rilegge; una in inversione contabile N6.7; segna un cliente condominio;
//    il rappresentante vede il segno ma non lo cambia (maschera senza segni, console rifiutata, anche
//    «contestata»); il titolare segna contestata con il motivo dal bottone della fattura; PDF: riepilogo per
//    aliquota e diciture di legge nelle fatture nuove, PDF delle fatture di prima IDENTICI a quelli del codice
//    di prima (js/43 e js/45 di fa5567e^, prima di CA.9, senza js/132).
// 3. pulizia dei dati di prova, ROLLBACK di sql/308 (+ notify pgrst): il sito torna come prima.
// Uso: cd test && node campi-fiscali-fatture.spec.js   (uscita 0 = TUTTO OK)
// Copia della produzione (sql/308 già eseguito): SMOKE_REST_URL=... SMOKE_DB_NAME=<copia> CAMPI_FISCALI_TOGLI_308=1
'use strict';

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
const CARTELLA_OUT = CONF.CAMPI_FISCALI_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-campi-fiscali');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA CA9';
// file del sito serviti al posto di quelli della cartella (per il PDF «di prima»): percorso -> testo, null = 404
const SOSTITUZIONI = {};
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
      if (Object.prototype.hasOwnProperty.call(SOSTITUZIONI, p)) {
        if (SOSTITUZIONI[p] === null) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': TIPI[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
        return res.end(SOSTITUZIONI[p]);
      }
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
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set() };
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


const SQLDIR = path.join(REPO, 'sql');
const F308 = path.join(SQLDIR, '308-fatture-campi-fiscali');
function psqlFile(file) {
  const r = spawnSync('bash', ['-c', `docker exec -i ${CONTAINER} psql -U postgres -d ${CONF.SMOKE_DB_NAME || 'postgres'} -X -q -v ON_ERROR_STOP=1 < "${file}"`],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error(path.basename(file) + ': ' + (r.stderr || r.stdout).trim().slice(0, 300));
}
const con308 = () => psql("select to_regclass('public.fatture_parametri_fiscali') is not null") === 't';
// codice di prima di CA.9 (commit fa5567e = primo commit di CA.9): il PDF di prima si fa con quello
const PRIMA_CA9 = 'fa5567e^';
function headDi(file) { return spawnSync('git', ['-C', REPO, 'show', PRIMA_CA9 + ':' + file], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout; }
// index.html con js/132 (finché il tag non è nel file, lo aggiunge il test prima di 19-init)
function indexCon132() {
  const t = fs.readFileSync(path.join(SITO, 'index.html'), 'utf8');
  if (/js\/132-campi-fiscali-fatture\.js/.test(t)) return null;
  return t.replace(/(<script defer src="js\/19-init\.js[^"]*"><\/script>)/, '<script defer src="js/132-campi-fiscali-fatture.js"></script>\n$1');
}
const pulito = t => String(t).replace(/\/CreationDate \(D:[^)]*\)/g, '').replace(/\/ID \[[^\]]*\]/g, '').replace(/\/ModDate \(D:[^)]*\)/g, '');
async function pdfDi(s, id) {
  const r = await s.page.evaluate(async x => {
    const avvisi = [], prima = window.toast;
    window.toast = function(m) { avvisi.push(String(m)); return prima.apply(this, arguments); };
    try { const r = await generaPdfFattura(x); return r ? r.doc.output() : 'NESSUN PDF: ' + avvisi.join(' | '); } finally { window.toast = prima; }
  }, id);
  if (/^NESSUN PDF/.test(r)) { console.log(r); return null; }
  return r;
}
async function bozzaDaScheda(s, scheda) {
  await s.page.evaluate(async x => { await apriBozzaDaScheda(x); }, scheda);
  await attendiQuiete(s.stato, 2500);
  await s.page.waitForFunction(() => fatBozza && fatBozza.righe && fatBozza.righe.length > 0, { timeout: 15000 });
  await attendiQuiete(s.stato, 1200);
}
async function righeDiProva(s, righe) {
  // righe: [{descrizione, prezzo, aliquota}] al posto di quelle proposte dal buono
  await s.page.evaluate(rr => {
    fatBozza.righe = [];
    rr.forEach(function(x) { aggiungiRigaFattura(); const i = fatBozza.righe.length - 1; cambiaRigaFattura(i, 'descrizione', x.descrizione); cambiaRigaFattura(i, 'prezzo_unitario', String(x.prezzo)); });
    disegnaRigheFattura();
  }, righe);
}
const scelta = (s, sel) => s.page.$eval(sel, el => el.value);

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  // Sulla COPIA della produzione (sql/308 già eseguito) con CAMPI_FISCALI_TOGLI_308=1 la prova toglie prima sql/308
  // con il suo ROLLBACK e alla fine lo rimette (i dati fiscali delle fatture già presenti nella copia si perdono:
  // solo su una copia usa e getta, mai sul database postgres).
  let tolto308 = false;
  if (con308() && CONF.CAMPI_FISCALI_TOGLI_308 === '1') {
    if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('CAMPI_FISCALI_TOGLI_308 solo su una copia: serve SMOKE_DB_NAME=<copia> (non postgres)');
    psqlFile(F308 + '-ROLLBACK.sql'); psql("notify pgrst, 'reload schema'"); await attendi(2500);
    tolto308 = true; righe.push('sql/308 tolto dalla copia ' + CONF.SMOKE_DB_NAME + ' con il suo ROLLBACK (lo rimette alla fine)');
  }
  if (con308()) fermati('sql/308 è già nel database locale: serve il database senza (il test lo applica e lo toglie). Su una copia della produzione: CAMPI_FISCALI_TOGLI_308=1 SMOKE_DB_NAME=<copia>');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), tit = primo('titolare'), rap = primo('rappresentante'), tec = primo('tecnico');
  // dati di prova (l'editor): due clienti e sei schede approvate
  psql(`insert into public.clienti (ragione_sociale, piva, rappresentante_id) values ('${ETICHETTA} Rossi Srl', '00000000071', ${q(rap.id)});
        insert into public.clienti (ragione_sociale, piva, split_payment) values ('${ETICHETTA} Comune di Prova', '00000000072', true);`);
  const cliSrl = psql(`select id from public.clienti where ragione_sociale = '${ETICHETTA} Rossi Srl'`);
  const cliCom = psql(`select id from public.clienti where ragione_sociale = '${ETICHETTA} Comune di Prova'`);
  const schede = [];
  for (const c of [cliSrl, cliCom, cliSrl, cliCom, cliSrl, cliSrl]) {
    schede.push(psql(`insert into public.schede_lavoro (tecnico_id, cliente_id, data_intervento, stato) values (${q(tec.id)}, ${q(c)}, current_date - 1, 'approvata') returning id`).split('\n')[0]);
  }
  const fattDi = sc => psql(`select id from public.fatture where scheda_lavoro_id = ${q(sc)} and tipo_documento = 'fattura'`);
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 120000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  let applicato = false;
  try {
    // ── 1. SENZA sql/308 ────────────────────────────────────────────────
    const idx = indexCon132();
    if (idx) SOSTITUZIONI['/index.html'] = idx;
    let s = await sessioneCome(browser, url, seg, 1280); sessioni.push(s);
    await bozzaDaScheda(s, schede[0]);
    await righeDiProva(s, [{ descrizione: 'Manutenzione estintori', prezzo: 1000 }, { descrizione: 'Ricarica', prezzo: 500 }]);
    const senza = await s.page.evaluate(() => ({ box: ge('mfat-fiscali') ? ge('mfat-fiscali').innerHTML.trim() : '', bottone: /Aliquote diverse/.test(document.body.innerText) }));
    if (senza.box || senza.bottone) KO('senza sql/308 compare «Aliquote diverse» o il riquadro dei dati fiscali'); else righe.push('senza sql/308: maschera della fattura come prima (nessun «Aliquote diverse», nessun dato fiscale)');
    await s.page.evaluate(async () => { await salvaBozzaFattura(); });
    await attendiQuiete(s.stato, 2000);
    let t = psql(`select totale_imponibile || '|' || totale_iva || '|' || totale from public.fatture where id = ${q(fattDi(schede[0]))}`);
    if (t !== '1500.00|330.00|1830.00') KO('senza sql/308 totali diversi: ' + t); else righe.push('senza sql/308: bozza salvata come prima (1.500 + IVA 22% 330 = 1.830)');
    await bozzaDaScheda(s, schede[1]);
    await righeDiProva(s, [{ descrizione: 'Manutenzione impianti comune', prezzo: 10000 }]);
    await s.page.evaluate(async () => { await salvaBozzaFattura(); });
    await attendiQuiete(s.stato, 2000);
    t = psql(`select split_payment || '|' || totale from public.fatture where id = ${q(fattDi(schede[1]))}`);
    if (t !== 'true|10000.00') KO('senza sql/308 split diverso: ' + t); else righe.push('senza sql/308: bozza del comune in split payment come prima (totale 10.000)');
    if (s.stato.erroriJs.length) KO('senza sql/308, errori JavaScript: ' + s.stato.erroriJs.join(' | '));
    await chiudi(s);
    for (const sc of [schede[0], schede[1]]) await rest('/rpc/emetti_fattura', tokenDi(seg), { metodo: 'POST', corpo: { p_fattura_id: fattDi(sc), p_data: null, p_modalita_pagamento: null, p_scadenze: null } });
    righe.push('emesse le due fatture di prima (riferimento per il PDF)');

    // ── 2. CON sql/308 ──────────────────────────────────────────────────
    psqlFile(F308 + '.sql'); psqlFile(F308 + '-REGISTRO-CANCELLAZIONI.sql'); applicato = true;
    psql("notify pgrst, 'reload schema'"); await attendi(2500);
    righe.push('sql/308 applicato al database locale (con -REGISTRO-CANCELLAZIONI)');
    // PDF delle fatture di prima: codice di prima (HEAD, senza js/132) e codice nuovo = stesso PDF
    const vecchi = {};
    SOSTITUZIONI['/js/45-fatture-riba-solleciti.js'] = headDi('js/45-fatture-riba-solleciti.js');
    SOSTITUZIONI['/js/43-fatture-bozze.js'] = headDi('js/43-fatture-bozze.js');
    SOSTITUZIONI['/js/132-campi-fiscali-fatture.js'] = null;
    if (idx) delete SOSTITUZIONI['/index.html'];
    s = await sessioneCome(browser, url, seg, 1280); sessioni.push(s);
    const anticipo = psql("select id from public.fatture where stato <> 'bozza' and snap_ragione_sociale not like 'PROVA CA9%' order by creato_il limit 1");
    const confronto = [fattDi(schede[0]), fattDi(schede[1])].concat(anticipo ? [anticipo] : []);
    for (const id of confronto) vecchi[id] = await pdfDi(s, id);
    await chiudi(s);
    delete SOSTITUZIONI['/js/45-fatture-riba-solleciti.js']; delete SOSTITUZIONI['/js/43-fatture-bozze.js']; delete SOSTITUZIONI['/js/132-campi-fiscali-fatture.js'];
    if (idx) SOSTITUZIONI['/index.html'] = idx;
    s = await sessioneCome(browser, url, seg, 1280); sessioni.push(s);
    let uguali = 0;
    for (const id of confronto) {
      const nuovo = await pdfDi(s, id);
      if (!vecchi[id] || !nuovo) KO('PDF non generato per il confronto ' + id);
      else if (pulito(vecchi[id]) !== pulito(nuovo)) KO('PDF della fattura di prima ' + id + ' diverso con il codice nuovo');
      else uguali++;
    }
    if (uguali === confronto.length) righe.push('PDF delle fatture di prima identici al codice di prima: ' + uguali + ' (normale, split payment' + (anticipo ? ', anticipo già nel database' : '') + ')');
    // 2a. due aliquote dalla maschera
    await bozzaDaScheda(s, schede[2]);
    await righeDiProva(s, [{ descrizione: 'Manutenzione estintori', prezzo: 1000 }, { descrizione: 'Ricarica idranti', prezzo: 500 }]);
    const bott = await s.page.evaluate(() => /Aliquote diverse/.test((ge('mfat-fiscali') || {}).innerText || ''));
    if (!bott) KO('con sql/308 manca «➕ Aliquote diverse»');
    await s.page.evaluate(() => cambiaAliquoteDiverse());
    await s.page.waitForSelector('[data-cf-aliquota="1"] select', { timeout: 5000 });
    await s.page.select('[data-cf-aliquota="1"] select', '10');
    const tot = await s.page.evaluate(() => ge('mfat-totali').innerText);
    if (!/Imponibile al 22%/.test(tot) || !/IVA 10%/.test(tot) || !/1\.?770,00/.test(tot)) KO('totali della maschera con due aliquote: ' + tot.replace(/\s+/g, ' '));
    else righe.push('maschera: «➕ Aliquote diverse», riga 2 al 10%, riepilogo 22% e 10%, totale 1.770,00');
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-due-aliquote.png') });
    await s.page.evaluate(async () => { await salvaBozzaFattura(); });
    await attendiQuiete(s.stato, 2000);
    const f2 = fattDi(schede[2]);
    t = psql(`select totale_imponibile || '|' || totale_iva || '|' || totale || '|' || esigibilita_iva || '|' || (select string_agg(coalesce(aliquota_iva::text, '-'), ',' order by ordine_riga) from public.fatture_righe where fattura_id = f.id) from public.fatture f where id = ${q(f2)}`);
    if (t !== '1500.00|270.00|1770.00|I|-,10.00') KO('fattura con due aliquote salvata male: ' + t); else righe.push('fattura con due aliquote salvata: 1.500 + IVA 220 + 50 = 1.770, righe 22% (della fattura) e 10%');
    await s.page.evaluate(async x => { await apriFattura(x); }, f2);
    await attendiQuiete(s.stato, 2500);
    const riletta = await s.page.evaluate(() => ({ diverse: fatBozza.aliquoteDiverse, sel: (document.querySelector('[data-cf-aliquota="1"] select') || {}).value }));
    if (!riletta.diverse || riletta.sel !== '10') KO('fattura con due aliquote riletta male: ' + JSON.stringify(riletta)); else righe.push('fattura con due aliquote riletta: «Aliquote diverse» acceso, riga 2 al 10%');
    // 2b. split payment
    await bozzaDaScheda(s, schede[3]);
    await righeDiProva(s, [{ descrizione: 'Manutenzione impianti comune', prezzo: 10000 }]);
    const fis = await s.page.evaluate(() => (ge('mfat-fiscali') || {}).textContent || '');
    if (!/Scissione dei pagamenti/.test(fis)) KO('split: esigibilità non mostrata: ' + fis.slice(0, 200));
    await s.page.evaluate(async () => { await salvaBozzaFattura(); });
    await attendiQuiete(s.stato, 2000);
    const fs4 = fattDi(schede[3]);
    t = psql(`select split_payment || '|' || esigibilita_iva || '|' || totale_iva || '|' || totale from public.fatture where id = ${q(fs4)}`);
    if (t !== 'true|S|2200.00|10000.00') KO('fattura in split payment salvata male: ' + t); else righe.push('fattura in split payment salvata: esigibilità S, IVA 2.200 scritta, totale 10.000');
    await s.page.evaluate(async x => { await apriFattura(x); }, fs4);
    await attendiQuiete(s.stato, 2000);
    const rs = await s.page.evaluate(() => ({ split: !!fatBozza.split, tot: ge('mfat-totali').innerText }));
    if (!rs.split || !/10\.000,00/.test(rs.tot)) KO('fattura in split riletta male: ' + JSON.stringify(rs)); else righe.push('fattura in split payment riletta: spunta split e netto 10.000,00');
    // 2c. inversione contabile N6.7
    await bozzaDaScheda(s, schede[4]);
    await righeDiProva(s, [{ descrizione: 'Installazione impianto di rilevazione incendi', prezzo: 8000 }]);
    await s.page.select('#mfat-cf-inversione', 'N6.7');
    await s.page.evaluate(async () => { await salvaBozzaFattura(); });
    await attendiQuiete(s.stato, 2000);
    const f5 = fattDi(schede[4]);
    t = psql(`select totale_iva || '|' || totale || '|' || (select string_agg(natura_iva, ',') from public.fatture_righe where fattura_id = f.id) from public.fatture f where id = ${q(f5)}`);
    if (t !== '0.00|8000.00|N6.7') KO('inversione contabile salvata male: ' + t); else righe.push('fattura in inversione contabile N6.7 salvata: IVA 0, totale 8.000');
    // 2d. segreteria segna il cliente condominio dalla maschera del cliente
    await s.page.evaluate(async x => { await editCliById(x); }, cliSrl);
    await attendiQuiete(s.stato, 2000);
    const box = await s.page.evaluate(() => { const b = ge('mf-fiscali-box'); return b ? b.style.display : 'manca'; });
    if (box !== '') KO('segreteria: segni fiscali non visibili nella maschera del cliente (' + box + ')');
    await s.page.evaluate(() => { ge('mf-cf-condominio_ritenuta').checked = true; });
    await s.page.evaluate(async () => { await saveCli(); });
    await attendiQuiete(s.stato, 2500);
    t = psql(`select condominio_ritenuta from public.clienti where id = ${q(cliSrl)}`);
    if (t !== 't') KO('segreteria: condominio non salvato'); else righe.push('segreteria: «🏢 Condominio sostituto d\'imposta» salvato dalla maschera del cliente (scheda Fatturazione)');
    if (s.stato.erroriJs.length) KO('segreteria, errori JavaScript: ' + s.stato.erroriJs.join(' | '));
    await chiudi(s);
    // emissione delle tre fatture nuove
    for (const id of [f2, fs4, f5]) await rest('/rpc/emetti_fattura', tokenDi(seg), { metodo: 'POST', corpo: { p_fattura_id: id, p_data: null, p_modalita_pagamento: null, p_scadenze: null } });
    // 2e. rappresentante a 390 px: vede il segno, non lo cambia
    s = await sessioneCome(browser, url, rap, 390); sessioni.push(s);
    await s.page.evaluate(async x => { await openClienteDetail(x); }, cliSrl);
    await attendiQuiete(s.stato, 2500);
    const vede = await s.page.evaluate(() => (document.querySelector('.cd-segni-fiscali') || {}).innerText || '');
    if (!/Condominio sostituto/.test(vede) || !/Li cambiano segreteria e titolare/.test(vede)) KO('rappresentante: segno non visibile nella scheda del cliente: ' + vede);
    else righe.push('rappresentante (390 px): vede «🏢 Condominio sostituto d\'imposta» nella scheda del cliente, «Li cambiano segreteria e titolare»');
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'rappresentante-scheda-cliente-390.png') });
    await s.page.evaluate(async x => { await editCliById(x); }, cliSrl);
    await attendiQuiete(s.stato, 2000);
    const boxRap = await s.page.evaluate(() => { const b = ge('mf-fiscali-box'); return b ? b.style.display : 'manca'; });
    if (boxRap !== 'none' && boxRap !== 'manca') KO('rappresentante: segni fiscali modificabili nella maschera'); else righe.push('rappresentante: nella maschera del cliente i segni fiscali non ci sono');
    if (s.stato.erroriJs.length) KO('rappresentante, errori JavaScript: ' + s.stato.erroriJs.join(' | '));
    await chiudi(s);
    for (const [cosa, fn] of [
      ['toglie il condominio', () => rest('/clienti?id=eq.' + cliSrl, tokenDi(rap), { metodo: 'PATCH', corpo: { condominio_ritenuta: false } })],
      ['segna in procedura', () => rest('/clienti?id=eq.' + cliSrl, tokenDi(rap), { metodo: 'PATCH', corpo: { in_procedura: true } })],
      ['segna contestata', () => rest('/rpc/segna_fattura_contestata', tokenDi(rap), { metodo: 'POST', corpo: { p_fattura_id: f2, p_contestata: true, p_motivo: 'prova da console' } })]]) {
      try { await fn(); KO('console del rappresentante: ' + cosa + ' riuscito'); } catch (e) { righe.push('console del rappresentante (' + cosa + '): rifiutata (' + e.message.slice(0, 60) + ')'); }
    }
    if (psql(`select condominio_ritenuta || '|' || in_procedura from public.clienti where id = ${q(cliSrl)}`) !== 'true|false') KO('il rappresentante ha cambiato i segni da console');
    // 2f. titolare segna contestata dal bottone
    s = await sessioneCome(browser, url, tit, 1280); sessioni.push(s);
    await s.page.evaluate(async x => { await apriFattura(x); }, f2);
    await attendiQuiete(s.stato, 3000);
    const btn = await s.page.waitForSelector('#mfat-cf-contestata button', { timeout: 8000 }).catch(() => null);
    if (!btn) KO('titolare: manca «⚠️ Segna contestata» nella fattura emessa');
    else {
      await btn.click();
      await s.page.waitForSelector('#mfat-cf-motivo', { timeout: 5000 });
      await s.page.click('#mfat-cf-conferma');
      const er = await s.page.evaluate(() => (ge('mfat-cf-errore') || {}).innerText || '');
      if (!/motivo/.test(er)) KO('titolare: senza motivo non si ferma');
      await s.page.type('#mfat-cf-motivo', 'Il cliente contesta le ore di manodopera');
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-contestata.png') });
      await s.page.click('#mfat-cf-conferma');
      await attendiQuiete(s.stato, 3000);
      t = psql(`select contestata || '|' || contestata_motivo || '|' || (contestata_da = ${q(tit.id)}) from public.fatture where id = ${q(f2)}`);
      if (t !== 'true|Il cliente contesta le ore di manodopera|true') KO('titolare: contestata non salvata: ' + t); else righe.push('titolare: «⚠️ Segna contestata» con il motivo obbligatorio (senza motivo si ferma), salvato con chi e quando');
      const ban = await s.page.evaluate(() => (ge('mfat-fiscali') || {}).innerText || '');
      if (!/Fattura contestata/.test(ban)) KO('titolare: la fattura non mostra «Fattura contestata»');
    }
    // 2g. PDF delle fatture nuove
    const p2 = await pdfDi(s, f2), p4 = await pdfDi(s, fs4), p5 = await pdfDi(s, f5);
    const dentro = (p, x) => p && p.replace(/\\([()\\])/g, '$1').indexOf(x) >= 0;   // nel PDF le parentesi sono scritte \( \)
    if (!dentro(p2, 'Imponibile al 22%') || !dentro(p2, 'IVA 10%') || !dentro(p2, '(IVA 10%)')) KO('PDF con due aliquote senza riepilogo per aliquota');
    else righe.push('PDF della fattura con due aliquote: riepilogo «Imponibile al 22%», «IVA 10%», aliquota sulla riga');
    const oldSplit = vecchi[fattDi(schede[1])];
    if (!dentro(p4, 'Scissione dei pagamenti') || pulito(p4).length === 0) KO('PDF split senza dicitura');
    else righe.push('PDF della fattura in split payment del 2026: come prima (dicitura «Scissione dei pagamenti … art. 17-ter»)' + (oldSplit ? '' : ''));
    // la riga lunga va a capo nel PDF: si cercano i pezzi della norma
    const norma = new Date().getFullYear() < 2027 ? ['lett. a-ter)', '633/1972'] : ['lett. c)', '10/2026'];
    if (p5) fs.writeFileSync(path.join(CARTELLA_OUT, 'pdf-inversione-contabile.txt'), p5);
    if (!dentro(p5, 'inversione contabile') || !norma.every(x => dentro(p5, x)) || !dentro(p5, 'N6.7')) KO('PDF in inversione contabile senza dicitura o norma');
    else righe.push('PDF in inversione contabile: «inversione contabile», N6.7 e la norma ' + norma.join(' … ') + ' (dal database)');
    if (s.stato.erroriJs.length) KO('titolare, errori JavaScript: ' + s.stato.erroriJs.join(' | '));
    await chiudi(s);
    for (const x of sessioni) {
      const rete = x.stato.rete.filter(r => !rpcAttivaMancante(r) && !/_attiv[oie]$|stati_fornitore_controlli|elimina_richiesta_acquisto|emetti_nota_credito_parziale/.test(r.dove) && (r.status >= 500 || /does not exist|Could not find/i.test(r.msg)));
      if (rete.length) KO('errori del database: ' + rete.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    // ── 3. pulizia e ROLLBACK ───────────────────────────────────────────
    try {
      // l'editor toglie i dati di prova (anche le fatture emesse: trigger spenti solo in questa transazione)
      const pulizia = spawnSync(process.env.DOCKER || 'docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-X', '-q', '-v', 'ON_ERROR_STOP=1'], {
        encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }),
        input: `begin; set local session_replication_role = replica;
          delete from public.fatture_pagamenti where fattura_id in (select id from public.fatture where cliente_id in (${q(cliSrl)}, ${q(cliCom)}));
          delete from public.fatture_scadenze where fattura_id in (select id from public.fatture where cliente_id in (${q(cliSrl)}, ${q(cliCom)}));
          delete from public.fatture_righe where fattura_id in (select id from public.fatture where cliente_id in (${q(cliSrl)}, ${q(cliCom)}));
          delete from public.fatture where cliente_id in (${q(cliSrl)}, ${q(cliCom)});
          delete from public.schede_lavoro where cliente_id in (${q(cliSrl)}, ${q(cliCom)});
          delete from public.clienti where id in (${q(cliSrl)}, ${q(cliCom)}); commit;` });
      if (pulizia.status !== 0) throw new Error('pulizia: ' + (pulizia.stderr || '').slice(0, 300));
      if (applicato) { psqlFile(F308 + '-ROLLBACK.sql'); psql("notify pgrst, 'reload schema'"); righe.push('dati di prova tolti, ROLLBACK di sql/308 eseguito'); }
    } catch (e) { KO('pulizia o ROLLBACK: ' + e.message); }
    if (con308()) KO('sql/308 è rimasto nel database locale');
  }
  // ── dopo il ROLLBACK: il sito di oggi funziona come prima ──────────────
  if (!con308()) {
    try {
      await attendi(2500);
      const s = await sessioneCome(browser, url, seg, 1280);
      await s.page.evaluate(() => gotoPage('fatture'));
      await attendiQuiete(s.stato, 3000);
      const attivo = await s.page.evaluate(async () => await verificaCampiFiscali());
      if (attivo !== false) KO('dopo il ROLLBACK il sito crede che sql/308 ci sia');
      else righe.push('dopo il ROLLBACK: pagina Fatture aperta, campi fiscali spenti, nessun errore');
      if (s.stato.erroriJs.length) KO('dopo il ROLLBACK, errori JavaScript: ' + s.stato.erroriJs.join(' | '));
      await chiudi(s);
    } catch (e) { KO('dopo il ROLLBACK: ' + e.message); }
  }
  await browser.close();
  srv.close();
  if (tolto308) {
    try {
      if (!con308()) { psqlFile(F308 + '.sql'); psqlFile(F308 + '-REGISTRO-CANCELLAZIONI.sql'); psql("notify pgrst, 'reload schema'"); }
      righe.push('sql/308 rimesso nella copia ' + CONF.SMOKE_DB_NAME);
    } catch (e) { KO('sql/308 non rimesso nella copia: ' + e.message); }
  }
  righe.forEach(r => console.log(r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
