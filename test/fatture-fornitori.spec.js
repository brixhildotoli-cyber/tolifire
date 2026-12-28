#!/usr/bin/env node
// F23.2 fatture dei fornitori pagabili, acconti con l'OK del titolare (sql/373 + js/185, riga in js/27). Chrome headless,
// SOLO DATABASE LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia f232_...>, con sql/304-306).
// Posta, telefono, finestre nuove e richieste esterne bloccate. Le fatture e il collegamento con l'ordine si scrivono
// da psql (in produzione: import di CA.7 e abbinamento di CA.26).
// 1. Segreteria: «Cosa tocca a me» con «Fatture dei fornitori non pagabili»; in Fatture il riquadro con la fattura
//    del fornitore «⛔ Non pagabile · DoP mancante», netto e scadenza; SAL al 50% «✅ Pagabile» con la proposta.
// 2. Acquisti: stesso motivo senza importi; «💶 Acconto al fornitore» sull'ordine, 30% = 3.000 €, da approvare.
// 3. Titolare: «Acconti ai fornitori da approvare», «✅ OK all'acconto» = approvato.
// 4. Capo tecnico, tecnico, rappresentante, contabile da console: fatture_fornitori_pagabili rifiutata (42501),
//    acconti non leggibili; capo tecnico senza la riga dell'acconto nell'ordine.
// Con F232_SENZA=1 (copia SENZA sql/373): niente riquadro, niente bottone, nessuna richiesta nuova, nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> [F232_SENZA=1] F232_DOWNLOAD=<cartella> node fatture-fornitori.spec.js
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
const CARTELLA_OUT = CONF.F232_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f232');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F23.2';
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
  if (!/^f232_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f232_...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const SENZA = CONF.F232_SENZA === '1';
  const conSql = psql("select count(*) from pg_proc where proname = 'fatture_fornitori_pagabili_attivo'") === '1';
  if (SENZA === conSql) fermati(SENZA ? 'F232_SENZA=1 ma la copia ha sql/373' : 'la copia non ha sql/373 (usa F232_SENZA=1)');
  if (psql("select count(*) from pg_class where relname = 'fatture_fornitori'") !== '1') fermati('la copia non ha sql/306');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo,capo_rappresentanti&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), com = primo('commerciale'), tit = primo('titolare'), ct = primo('capo_tecnico'), tec = primo('tecnico'), rap = primo('rappresentante'), con = primo('contabile');
  const R = 'set session_replication_role = replica; ';
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  let comm = null;
  try {
    // ── Dati di prova (trigger spenti) ──
    comm = psql("select id from public.commesse where stato not in ('chiusa', 'annullata', 'fine_lavori') order by creato_il limit 1");
    const forn = psql('select id from public.fornitori order by id limit 1');
    if (!comm || !forn) fermati('servono una commessa aperta e un fornitore');
    const ord = idDi(psql(R + "insert into public.ordini_fornitori (commessa_id, numero, codice, fornitore_id, fornitore_ragione_sociale, importo, data_ordine, arrivo_previsto, stato, data_arrivo) values (" + q(comm) + ", 9232, 'PROVA-F232/A', " + q(forn) + ", 'PROVA F23.2 Porte REI srl', 1780, current_date - 20, current_date - 6, 'arrivato', current_date - 6) returning id"));
    const ordB = idDi(psql(R + "insert into public.ordini_fornitori (commessa_id, numero, codice, fornitore_id, fornitore_ragione_sociale, importo, data_ordine, arrivo_previsto, stato) values (" + q(comm) + ", 9233, 'PROVA-F232/B', " + q(forn) + ", 'PROVA F23.2 Serrande srl', 10000, current_date - 3, current_date + 30, 'confermato') returning id"));
    const dop = idDi(psql(R + "insert into public.commesse_documenti (commessa_id, cartella, nome_file, storage_path, caricato_da_nome) values (" + q(comm) + ", 'certificati', 'DoP_porta.pdf', " + q(comm + '/certificati/prova-f232.pdf') + ", 'PROVA F23.2') returning id"));
    psql(R + "insert into public.ordini_fornitori_voci (ordine_id, posizione, descrizione, quantita, prezzo_unitario, dop_documento_id) values (" + q(ord) + ", 1, 'Porta REI 120 1 anta', 2, 800, " + q(dop) + "), (" + q(ord) + ", 2, 'Maniglione antipanico EN 1125', 2, 90, null), (" + q(ordB) + ", 1, 'Serranda tagliafuoco', 10, 1000, null)");
    const fattura = (numero, imponibile, iva) => {
      const x = idDi(psql(R + "insert into public.fatture_xml (sha256, nome_file, dimensione, canale, esito, nuove) values (encode(sha256(convert_to(" + q('prova-f232-' + numero + Date.now()) + ", 'UTF8')), 'hex'), " + q('PROVA_F232_' + numero + '.xml') + ", 100, 'aruba', 'importato', 1) returning id"));
      const f = idDi(psql(R + "insert into public.fatture_fornitori (file_id, corpo, formato, cedente_paese, cedente_piva, cedente_denominazione, tipo, numero, numero_chiave, data, totale, imponibile, iva, iva_split, ritenuta, esigibilita, reverse_charge, riepilogo, ritenute, riferimenti) values (" +
        q(x) + ", 1, 'FPR12', 'IT', '00000000232', 'PROVA F23.2 Porte REI srl', 'TD01', " + q(numero) + ', public.fattura_numero_chiave(' + q(numero) + '), current_date - 5, ' + (imponibile + iva) + ', ' + imponibile + ', ' + iva + ", 0, 0, 'I', " + (iva === 0) + ", '[]', '[]', '{\"collegate\":[],\"ordini\":[],\"ddt\":[]}') returning id"));
      psql(R + 'update public.fatture_xml set fattura_id = ' + q(f) + ' where id = ' + q(x));
      psql(R + 'insert into public.fatture_fornitori_scadenze (fattura_id, numero, data_scadenza, importo, condizioni, modalita) values (' + q(f) + ', 1, current_date + 25, ' + (imponibile + iva) + ", 'TP02', 'MP05')");
      return f;
    };
    const fA = fattura('PROVA-F232/1', 1780, 391.6);
    let fS = null;
    if (conSql) {
      psql(R + "insert into public.fatture_fornitori_ordini (fattura_id, ordine_id, metodo) values (" + q(fA) + ', ' + q(ord) + ", 'automatico')");
      // subappaltatore: ordine da 10.000 € con ritenuta 5%, SAL al 50%
      const sub = idDi(psql(R + "insert into public.subappaltatori (ragione_sociale, partita_iva) values ('PROVA F23.2 Subappalti srl', 'IT99999999232') returning id"));
      const osub = idDi(psql(R + "insert into public.ordini_subappalto (commessa_id, numero, codice, subappaltatore_id, subappaltatore_ragione_sociale, data_ordine, righe, importo_totale, ritenuta_perc, stato) values (" + q(comm) + ", 9232, 'PROVA-F232/S', " + q(sub) + ", 'PROVA F23.2 Subappalti srl', current_date - 30, '[{\"descrizione\":\"Posa porte REI\",\"importo\":10000}]', 10000, 5, 'emesso') returning id"));
      const sal = idDi(psql(R + "insert into public.ordini_subappalto_sal (ordine_id, numero, percentuale, importo_lordo, ritenuta, netto, data_sal) values (" + q(osub) + ', 1, 50, 5000, 250, 4750, current_date - 2) returning id'));
      fS = fattura('PROVA-F232/2', 5000, 0);
      psql(R + "insert into public.fatture_fornitori_ordini (fattura_id, ordine_subappalto_id, sal_id, metodo) values (" + q(fS) + ', ' + q(osub) + ', ' + q(sal) + ", 'automatico')");
    }

    const leggiTam = (s, id) => s.page.evaluate(async x => { const b = document.getElementById(x); const altre = b && Array.from(b.querySelectorAll('button')).find(y => /Mostra altre/i.test(y.textContent)); if (altre) { altre.click(); await new Promise(r => setTimeout(r, 300)); } if (b) b.querySelectorAll('details').forEach(d => { d.open = true; }); /* F24.5 */ return b ? b.innerText : ''; }, id);
    const leggiTamTutte = s => s.page.evaluate(() => Array.from(document.querySelectorAll('[id^="tam-"]')).map(b => b.innerText).join('\n'));
    const vaiFatture = async s => {
      await s.page.evaluate(() => gotoPage('fatture'));
      await attendiQuiete(s.stato, 3500);
      if (conSql) { try { await s.page.waitForFunction(() => { const b = document.getElementById('fat-fornitori-box'); return b && b.style.display !== 'none'; }, { timeout: 15000 }); } catch (e) { /* controllato dopo */ } }
      await attendiQuiete(s.stato, 500);
    };
    const boxForn = s => s.page.evaluate(() => { const b = document.getElementById('fat-fornitori-box'); return b && b.style.display !== 'none' ? b.innerText : ''; });
    const rigaForn = (s, id) => s.page.evaluate(x => { const r = document.querySelector('[data-fattura-fornitore="' + x + '"]'); return r ? r.innerText : ''; }, id);
    const filtra = async (s, f) => { await s.page.evaluate(v => { const sel = document.getElementById('fat-forn-filtro'); if (sel) { sel.value = v; caricaFattureFornitori(); } }, f); await attendiQuiete(s.stato, 1200); };

    // ── 1. Segreteria ──
    const sSeg = await apriSito(browser, url); sessioni.push(sSeg);
    await login(sSeg, seg);
    await attendiQuiete(sSeg.stato, 3000);
    const tamSeg = await leggiTamTutte(sSeg);
    await vaiFatture(sSeg);
    const bSeg = await boxForn(sSeg);
    if (conSql) {
      if (!/Fatture dei fornitori non pagabili/.test(tamSeg)) KO('Cosa tocca a me della segreteria: ' + tamSeg.slice(0, 300)); else ok('segreteria: in «Cosa tocca a me» la riga «🧾 Fatture dei fornitori non pagabili»');
      const r = await rigaForn(sSeg, fA);
      if (!/Non pagabile/.test(r) || !/DoP mancante su 1 riga \(Maniglione antipanico EN 1125\)/.test(r) || !/2\.?171,60/.test(r) || !/scade il/.test(r)) KO('riga della fattura con DoP mancante: ' + r + ' | box: ' + bSeg.slice(0, 300));
      else ok('segreteria: fattura PROVA-F232/1 «⛔ Non pagabile» con il motivo «Ordine PROVA-F232/A: DoP mancante su 1 riga (Maniglione antipanico EN 1125)», netto 2.171,60 € e scadenza');
      { const el = await sSeg.page.$('#fat-fornitori-box'); if (el) await el.screenshot({ path: path.join(CARTELLA_OUT, 'fatture-fornitori-segreteria-1280.png') }); }
      await filtra(sSeg, 'pagabile');
      const rs = await rigaForn(sSeg, fS);
      if (!/Pagabile/.test(rs) || !/SAL 1 al 50%: lordo 5\.?000,00\s€ − ritenuta 250,00\s€ = netto 4\.?750,00\s€/.test(rs) || !/Proposta: 4\.?750,00\s€/.test(rs)) KO('riga del SAL al 50%: ' + rs);
      else ok('segreteria: SAL al 50% del subappaltatore «✅ Pagabile», «lordo 5.000,00 € − ritenuta 250,00 € = netto 4.750,00 €», proposta 4.750,00 €');
      await filtra(sSeg, 'non_pagabile');
    } else {
      if (bSeg) KO('senza sql/373 c\'è il riquadro delle fatture dei fornitori'); else ok('senza sql/373: nessun riquadro «Fatture dei fornitori» nella pagina Fatture');
      if (/Fatture dei fornitori non pagabili/.test(tamSeg)) KO('senza sql/373 la riga in Cosa tocca a me');
    }
    await chiudi(sSeg);

    // ── 2. Acquisti ──
    const sCom = await apriSito(browser, url); sessioni.push(sCom);
    await login(sCom, com);
    await attendiQuiete(sCom.stato, 3000);
    const tamCom = await leggiTamTutte(sCom);
    await vaiFatture(sCom);
    if (conSql) {
      if (!/Fatture dei fornitori ferme per i documenti/.test(tamCom)) KO('Cosa tocca a me di Acquisti: ' + tamCom.slice(0, 300)); else ok('Acquisti: in «Cosa tocca a me» la riga «🧾 Fatture dei fornitori ferme per i documenti»');
      const r = await rigaForn(sCom, fA);
      if (!/Non pagabile/.test(r) || !/DoP mancante/.test(r) || /2\.?171,60|Netto da pagare|scade il/.test(r)) KO('riga di Acquisti: ' + r); else ok('Acquisti: stesso motivo, senza netto né scadenza');
      const imp = await daConsole(sCom, "const r = await db.rpc('fatture_fornitori_pagabili'); if (r.error) return r.error.code; return JSON.stringify(r.data.map(x => [x.da_pagare, x.proposta, (x.collegamenti || []).map(c => Object.keys(c).filter(k => /^(acconto|sal_lordo|sal_ritenuta|sal_netto)$/.test(k)))]));");
      if (/\d|acconto|sal_/.test(imp.replace(/null/g, ''))) KO('Acquisti da console riceve importi: ' + imp); else ok('Acquisti da console: nessun importo (netto, proposta, acconto, lordo/ritenuta/netto del SAL)');
    } else if (await boxForn(sCom)) KO('senza sql/373 Acquisti vede il riquadro');
    await sCom.page.evaluate(id => openCommessaDetail(id), comm);
    await attendiQuiete(sCom.stato, 4000);
    const accB = () => sCom.page.evaluate(x => { const p = document.querySelector('.acconto-ordine[data-ordine-id="' + x + '"]'); return p ? p.innerText : null; }, ordB);
    const a0 = await accB();
    if (conSql) {
      if (!a0 || !/Acconto al fornitore/.test(a0)) KO('riga dell\'acconto sull\'ordine: ' + a0);
      else {
        await sCom.page.evaluate(x => apriAccontoOrdine(x), ordB);
        await sCom.page.type('#macc-perc', '30');
        const ant = await sCom.page.evaluate(() => document.getElementById('macc-anteprima').innerText);
        await sCom.page.type('#macc-nota', 'PROVA F23.2 offerta con acconto 30%');
        { const el = await sCom.page.$('#m-acconto-ordine .modal'); if (el) await el.screenshot({ path: path.join(CARTELLA_OUT, 'acconto-acquisti-1280.png') }); }
        await sCom.page.click('#macc-salva');
        await attendiQuiete(sCom.stato, 2000);
        const db1 = psql('select percentuale || \'|\' || importo || \'|\' || stato from public.ordini_fornitori_acconti where ordine_id = ' + q(ordB));
        const a1 = await accB();
        if (!/3\.?000,00/.test(ant) || db1 !== '30.00|3000.00|da_approvare' || !/Da approvare dal titolare/.test(a1 || '')) KO('acconto chiesto: ' + ant + ' | ' + db1 + ' | ' + a1);
        else ok('Acquisti: «💶 Acconto al fornitore» 30% → «Acconto 3.000,00 € IVA esclusa», salvato «⏳ Da approvare dal titolare»');
      }
    } else {
      if (a0 !== null && a0 !== '') KO('senza sql/373 la riga dell\'acconto: ' + a0); else ok('senza sql/373: ordini ai fornitori come prima, nessun bottone dell\'acconto');
    }
    await chiudi(sCom);

    // ── 3. Titolare ──
    if (conSql) {
      const sTit = await apriSito(browser, url); sessioni.push(sTit);
      await login(sTit, tit);
      await attendiQuiete(sTit.stato, 3000);
      const tamTit = await leggiTamTutte(sTit);
      if (!/Acconti ai fornitori da approvare/.test(tamTit)) KO('Cosa tocca a me del titolare: ' + tamTit.slice(0, 300)); else ok('titolare: in «Cosa tocca a me» la riga «💶 Acconti ai fornitori da approvare»');
      await sTit.page.evaluate(() => apriAccontiDaApprovare());
      await attendiQuiete(sTit.stato, 1500);
      const fin = await sTit.page.evaluate(() => (document.getElementById('m-acconti-da-approvare') || {}).innerText || '');
      if (!/PROVA-F232\/B/.test(fin) || !/3\.?000,00/.test(fin)) KO('finestra degli acconti: ' + fin.slice(0, 300));
      await sTit.page.evaluate(() => { const b = Array.from(document.querySelectorAll('#m-acconti-da-approvare button')).find(x => /OK all/.test(x.textContent)); if (b) b.click(); });
      await attendiQuiete(sTit.stato, 2500);
      const db2 = psql('select stato || \'|\' || (deciso_da = ' + q(tit.id) + ') from public.ordini_fornitori_acconti where ordine_id = ' + q(ordB));
      if (db2 !== 'approvato|true') KO('OK del titolare: ' + db2 + ' dialoghi ' + JSON.stringify(sTit.stato.dialoghi)); else ok('titolare: «✅ OK all\'acconto» (con conferma) = acconto approvato, deciso dal titolare');
      await chiudi(sTit);
    }

    // ── 4. Ruoli non ammessi da console ──
    for (const u of [ct, tec, rap, con].filter(Boolean)) {
      const s = await apriSito(browser, url); sessioni.push(s);
      await login(s, u);
      if (conSql) {
        const c1 = await daConsole(s, "const r = await db.rpc('fatture_fornitori_pagabili'); return r.error ? (r.error.code || r.error.message) : 'passato';");
        const c2 = await daConsole(s, "const r = await db.from('ordini_fornitori_acconti').select('id'); return r.error ? (r.error.code || 'errore') : String((r.data || []).length);");
        if (c1 !== '42501' || c2 !== '0') KO(u.ruolo + ' da console: ' + c1 + ' ' + c2); else ok(u.ruolo + ' da console: fatture_fornitori_pagabili rifiutata dal database (42501), acconti non leggibili (0 righe)');
      }
      if (u.ruolo === 'capo_tecnico') {
        await s.page.evaluate(id => openCommessaDetail(id), comm);
        await attendiQuiete(s.stato, 4000);
        const n = await s.page.evaluate(() => document.querySelectorAll('.acconto-ordine').length);
        if (n) KO('capo tecnico: righe dell\'acconto negli ordini ' + n); else ok('capo tecnico: nella commessa nessuna riga dell\'acconto (prezzi d\'acquisto)');
      }
      await chiudi(s);
    }

    // errori del sito
    sessioni.forEach(x => {
      x.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      x.stato.rete.filter(r => !rpcAttivaMancante(r)
        && !(/\/rpc\/fatture_fornitori_pagabili$/.test(r.dove) && r.status === 403)
).forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
      if (x.stato.bloccate.length) ok('richieste esterne bloccate: ' + [...new Set(x.stato.bloccate)].join(', '));
    });
    if (!conSql) {
      const nuove = sessioni.flatMap(x => x.stato.rpc).filter(n => /^(fatture_fornitori_pagabili|richiedi_acconto_ordine|decidi_acconto_ordine)$/.test(n));
      if (nuove.length) KO('senza sql/373 richieste nuove: ' + nuove.join(', '));
      else ok('senza sql/373 solo la domanda fatture_fornitori_pagabili_attivo (404, il sito nasconde la parte nuova)');
    }
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const x of sessioni) await chiudi(x);
    await browser.close();
    srv.close();
    try {
      psql(R + (conSql ? "delete from public.fatture_fornitori_ordini where fattura_id in (select id from public.fatture_fornitori where numero like 'PROVA-F232/%'); " +
        "delete from public.ordini_fornitori_acconti where ordine_id in (select id from public.ordini_fornitori where codice like 'PROVA-F232/%'); " : '') +
        "delete from public.fatture_fornitori_scadenze where fattura_id in (select id from public.fatture_fornitori where numero like 'PROVA-F232/%'); " +
        "update public.fatture_xml set fattura_id = null where nome_file like 'PROVA_F232_%'; " +
        "delete from public.fatture_fornitori where numero like 'PROVA-F232/%'; delete from public.fatture_xml where nome_file like 'PROVA_F232_%'; " +
        "delete from public.ordini_subappalto_sal where ordine_id in (select id from public.ordini_subappalto where codice = 'PROVA-F232/S'); delete from public.ordini_subappalto where codice = 'PROVA-F232/S'; " +
        "delete from public.subappaltatori where ragione_sociale = 'PROVA F23.2 Subappalti srl'; " +
        "delete from public.ordini_fornitori_voci where ordine_id in (select id from public.ordini_fornitori where codice like 'PROVA-F232/%'); delete from public.ordini_fornitori where codice like 'PROVA-F232/%'; " +
        "delete from public.commesse_documenti where caricato_da_nome = 'PROVA F23.2'");
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('ok: ' + r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
