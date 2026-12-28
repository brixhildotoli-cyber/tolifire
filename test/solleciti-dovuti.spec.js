#!/usr/bin/env node
// F23.1 solleciti da inviare e cliente bloccato (sql/372 + js/184, fonte anticipi in js/46). Chrome headless,
// SOLO DATABASE LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia f231_...>).
// Posta, telefono, finestre nuove e richieste esterne bloccate; il bottone «✉️ Mail» NON si preme (si legge il
// testo con testoMailSollecitoDovuto): il gestionale non manda niente.
// 1. Rappresentante (390 px): cliente con una rata scaduta da 31 giorni → «🔒 Cliente bloccato», anticipo
//    proposto 100%; con 50% la conferma della deroga, risposta «Annulla» = niente salvato; con 100% si salva.
//    Da console solleciti_dovuti e registra_sollecito rifiutati (42501).
// 2. Segreteria (1280 px): «📨 Solleciti da inviare» con la rata scaduta da 8 giorni «Sollecito 1 da inviare»,
//    la contestata NON c'è; la rata resta aperta finché non si conferma; spunta + «✅ Conferma invio» = rata
//    sollecitata, riga sparita. «Cosa tocca a me»: solleciti da inviare, fattura d'anticipo «in ritardo».
// 3. Tecnico: cliente_bloccato rifiutato dal database (console).
// Con F231_SENZA=1 (copia SENZA sql/372): nessun riquadro, nessuna richiesta nuova, accettazione come prima.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> [F231_SENZA=1] F231_DOWNLOAD=<cartella> node solleciti-dovuti.spec.js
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
const CARTELLA_OUT = CONF.F231_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f231');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F23.1';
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
  if (!/^f231_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f231_...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const SENZA = CONF.F231_SENZA === '1';
  const conSql = psql("select count(*) from pg_proc where proname = 'solleciti_dovuti_attivo'") === '1';
  if (SENZA === conSql) fermati(SENZA ? 'F231_SENZA=1 ma la copia ha sql/372' : 'la copia non ha sql/372 (usa F231_SENZA=1)');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo,capo_rappresentanti&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), tec = primo('tecnico');
  const rap = utenti.filter(u => u.ruolo === 'rappresentante' && !u.capo_rappresentanti)[0] || primo('rappresentante');
  const R = 'set session_replication_role = replica; ';
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const clienti = [];
  const ALLEGATO = path.join(CARTELLA_OUT, 'preventivo-firmato-prova.pdf');
  fs.writeFileSync(ALLEGATO, '%PDF-1.4\n% PROVA F23.1\n%%EOF\n');
  try {
    // ── Dati di prova (trigger spenti): tre clienti del rappresentante ──
    const nuovoCliente = (nome, email) => { const id = idDi(psql(R + "insert into public.clienti (ragione_sociale, rappresentante_id, referente_email, stato) values (" + q(nome) + ', ' + q(rap.id) + ', ' + (email ? q(email) : 'null') + ", 'attivo') returning id")); clienti.push(id); return id; };
    const c8 = nuovoCliente('PROVA F23.1 Otto giorni Srl', 'prova-f231@example.invalid');
    const cc = nuovoCliente('PROVA F23.1 Contestata Snc', 'prova-f231c@example.invalid');
    const c31 = nuovoCliente('PROVA F23.1 Trentuno giorni Spa', null);
    const fattura = (cli, num, giorni, contestata) => {
      const f = idDi(psql(R + "insert into public.fatture (cliente_id, numero, anno, progressivo, data_emissione, stato, tipo_documento, imponibile, totale, snap_ragione_sociale, contestata, contestata_motivo, contestata_il, split_payment) " +
        'select ' + q(cli) + ', ' + q(num) + ', 2026, ' + (9000 + Math.floor(Math.random() * 900)) + ", current_date - 90, 'emessa', 'fattura', 100, 122, ragione_sociale, " + (contestata ? "true, 'PROVA F23.1 ore contestate', now()" : 'false, null, null') + ', false from public.clienti where id = ' + q(cli) + ' returning id'));
      const r = idDi(psql(R + 'insert into public.fatture_scadenze (fattura_id, numero_rata, data_scadenza, importo, stato) values (' + q(f) + ', 1, current_date - ' + giorni + ", 122, 'aperta') returning id"));
      return { f, r };
    };
    const f8 = fattura(c8, 'PROVA-F231/1', 8, false);
    const fc = fattura(cc, 'PROVA-F231/2', 40, true);
    const f31 = fattura(c31, 'PROVA-F231/3', 31, false);
    psql(R + "insert into public.solleciti (fattura_id, scadenza_id, livello, data_invio, mezzo, esito, oggetto) values (" + q(f31.f) + ', ' + q(f31.r) + ", 1, current_date - 20, 'email', 'inviato', 'PROVA F23.1')");
    psql(R + "update public.fatture_scadenze set stato = 'sollecitata' where id = " + q(f31.r));
    const prev = idDi(psql(R + "insert into public.preventivi (cliente_id, stato, totale_imponibile, anticipo_richiesto, anticipo_tipo, anticipo_valore, note) values (" + q(c31) + ", 'inviato_a_rappresentante', 1000, true, 'percentuale', 50, 'PROVA F23.1') returning id"));

    // ── 1. Rappresentante: accettazione del preventivo del cliente bloccato ──
    const sRap = await apriSito(browser, url); sessioni.push(sRap);
    await sRap.page.setViewport({ width: 390, height: 900 });
    await login(sRap, rap);
    await sRap.page.evaluate(id => apriEsitoPreventivo(id, 'accettato', 'PROVA'), prev);
    await attendiQuiete(sRap.stato, 1500);
    const fin = () => sRap.page.evaluate(() => ({
      box: (() => { const b = document.getElementById('mep-anticipo-bloccato'); return b && b.style.display !== 'none' ? b.innerText : ''; })(),
      si: !!(document.querySelector('input[name="mep-anticipo"][value="si"]') || {}).checked,
      tipo: (document.getElementById('mep-anticipo-tipo') || {}).value, valore: (document.getElementById('mep-anticipo-valore') || {}).value
    }));
    const a1 = await fin();
    if (conSql) {
      if (!/Cliente bloccato/.test(a1.box) || !/31 giorni/.test(a1.box) || !a1.si || a1.tipo !== 'percentuale' || a1.valore !== '100') KO('finestra dell\'accettazione: ' + JSON.stringify(a1));
      else ok('rappresentante: «🔒 Cliente bloccato» (fattura scaduta da 31 giorni), anticipo proposto 100% al posto del 50% di Acquisti');
      { const el = await sRap.page.$('#mep-box-anticipo'); if (el) await el.screenshot({ path: path.join(CARTELLA_OUT, 'cliente-bloccato-rappresentante-390.png') }); }
      // 50%: conferma della deroga, «Annulla» = niente salvato
      const inp = await sRap.page.$('#mep-allegato');
      await inp.uploadFile(ALLEGATO);
      await sRap.page.evaluate(() => { const x = document.getElementById('mep-anticipo-valore'); x.value = '50'; x.dispatchEvent(new Event('input', { bubbles: true })); if (typeof aggiornaAnticipoEsitoPreventivo === 'function') aggiornaAnticipoEsitoPreventivo(); aggiornaBottoneEsitoPreventivo(); });
      sRap.stato.rispondiNo = true;
      const nd = sRap.stato.dialoghi.length;
      await sRap.page.evaluate(() => salvaEsitoPreventivo());
      await attendiQuiete(sRap.stato, 800);
      const stato50 = psql('select stato || coalesce(anticipo_valore::text, \'\') from public.preventivi where id = ' + q(prev));
      if (sRap.stato.dialoghi.length !== nd + 1 || !/deroga del titolare/.test(sRap.stato.dialoghi[nd] || '') || sRap.stato.accetta.length || !/^inviato_a_rappresentante/.test(stato50) || sRap.stato.caricamenti.length)
        KO('50% su cliente bloccato: dialoghi ' + JSON.stringify(sRap.stato.dialoghi.slice(nd)) + ' accetta ' + sRap.stato.accetta.length + ' stato ' + stato50 + ' file ' + sRap.stato.caricamenti.length);
      else ok('con 50% la domanda «Il titolare ha dato la deroga?»; risposta Annulla = nessun file caricato, accetta_preventivo non chiamata, preventivo ancora da accettare');
      // 100%: si salva senza domande in più
      sRap.stato.rispondiNo = false;
      await sRap.page.evaluate(() => { const x = document.getElementById('mep-anticipo-valore'); x.value = '100'; x.dispatchEvent(new Event('input', { bubbles: true })); if (typeof aggiornaAnticipoEsitoPreventivo === 'function') aggiornaAnticipoEsitoPreventivo(); aggiornaBottoneEsitoPreventivo(); });
      const nd2 = sRap.stato.dialoghi.length;
      await sRap.page.evaluate(() => salvaEsitoPreventivo());
      await attendiQuiete(sRap.stato, 1500);
      const corpo = sRap.stato.accetta[0] ? JSON.parse(sRap.stato.accetta[0]) : {};
      if (sRap.stato.dialoghi.slice(nd2).some(d => /deroga/.test(d)) || Number(corpo.p_anticipo_valore) !== 100 || corpo.p_anticipo_tipo !== 'percentuale' || corpo.p_anticipo_richiesto !== true)
        KO('100% su cliente bloccato: ' + JSON.stringify({ dialoghi: sRap.stato.dialoghi.slice(nd2), corpo }));
      else ok('con 100% nessuna domanda: accetta_preventivo chiamata con anticipo percentuale 100');
      // il database locale non ha il file nello Storage: «Allegato non trovato» atteso; l'accettazione si simula qui
      psql(R + "update public.preventivi set stato = 'in_attesa_anticipo', anticipo_valore = 100, esito_registrato_il = now() - interval '5 days', esito_registrato_da = " + q(rap.id) + ' where id = ' + q(prev));
      // console: il rappresentante non legge i solleciti e non li registra
      const c1 = await daConsole(sRap, "const r = await db.rpc('solleciti_dovuti'); return r.error ? r.error.code : 'passato';");
      const c2 = await daConsole(sRap, "const r = await db.rpc('registra_sollecito', { p_scadenza_id: '" + f8.r + "', p_data: dataLocaleISO(), p_mezzo: 'email', p_destinatario: null, p_note: null }); return r.error ? r.error.code : 'passato';");
      if (c1 !== '42501' || c2 !== '42501') KO('console del rappresentante: ' + c1 + ' ' + c2); else ok('rappresentante da console: solleciti_dovuti e registra_sollecito rifiutati dal database (42501)');
    } else {
      if (a1.box) KO('senza sql/372 c\'è l\'avviso del cliente bloccato'); else ok('senza sql/372: finestra dell\'accettazione come prima (anticipo ' + a1.valore + '% di Acquisti, nessun avviso)');
      if (sRap.stato.rpc.includes('cliente_bloccato')) KO('senza sql/372 chiamata cliente_bloccato');
    }
    await chiudi(sRap);

    // ── 2. Segreteria: solleciti da inviare ──
    const sSeg = await apriSito(browser, url); sessioni.push(sSeg);
    await login(sSeg, seg);
    await attendiQuiete(sSeg.stato, 3000);
    const tam = await sSeg.page.evaluate(async () => { const b = document.getElementById('tam-segreteria'); const altre = b && Array.from(b.querySelectorAll('button')).find(x => /Mostra altre/i.test(x.textContent)); if (altre) { altre.click(); await new Promise(r => setTimeout(r, 300)); } if (b) b.querySelectorAll('details').forEach(d => { d.open = true; }); /* F24.5 */ return b ? b.innerText : ''; });
    if (conSql) {
      if (!/Solleciti da inviare/.test(tam)) KO('Cosa tocca a me della segreteria senza «Solleciti da inviare»: ' + tam.slice(0, 400)); else ok('segreteria: in «Cosa tocca a me» la riga «📨 Solleciti da inviare: manda e conferma l\'invio»');
      if (!/fattur[ae] d'anticipo da emettere entro 1 giorno lavorativo · \d+ in ritardo/.test(tam)) KO('riga degli anticipi senza la fattura d\'anticipo in ritardo: ' + (tam.match(/.*nticip.*/g) || []).join(' | '));
      else ok('segreteria: sulla riga degli anticipi «… fatture d\'anticipo da emettere entro 1 giorno lavorativo · N in ritardo»');
    }
    await sSeg.page.evaluate(() => gotoPage('fatture'));
    await attendiQuiete(sSeg.stato, 3000);
    const box = await sSeg.page.evaluate(() => { const b = document.getElementById('fat-solleciti-dovuti-box'); return b && b.style.display !== 'none' ? b.innerText : ''; });
    const riga = id => sSeg.page.evaluate(x => { const r = document.querySelector('[data-sollecito-dovuto="' + x + '"]'); return r ? r.innerText : ''; }, id);
    if (conSql) {
      const r8 = await riga(f8.r), rc = await riga(fc.r), r31 = await riga(f31.r);
      if (!/Sollecito 1 da inviare/.test(r8) || !/scaduta da 8 gg/.test(r8)) KO('riga della rata di 8 giorni: ' + r8 + ' | box: ' + box.slice(0, 300)); else ok('segreteria: la fattura scaduta da 8 giorni è nell\'elenco «Sollecito 1 da inviare»');
      if (rc || /PROVA-F231\/2/.test(box)) KO('la fattura contestata è nell\'elenco'); else ok('la fattura contestata non compare');
      if (!/Sollecito 2 da inviare/.test(r31)) KO('riga della rata di 31 giorni con un sollecito: ' + r31); else ok('la rata di 31 giorni con un sollecito già fatto: «Sollecito 2 da inviare»');
      const prima = psql('select s.stato || \'|\' || (select count(*) from public.solleciti where scadenza_id = s.id) from public.fatture_scadenze s where s.id = ' + q(f8.r));
      if (prima !== 'aperta|0') KO('prima della conferma la rata è ' + prima); else ok('finché non si conferma la rata resta aperta, nessun sollecito registrato');
      const mail = await sSeg.page.evaluate(id => { const i = sollecitiDovutiCorrenti.findIndex(x => x.scadenza_id === id); const r = document.querySelector('[data-sollecito-dovuto="' + id + '"]'); return { t: i >= 0 ? testoMailSollecitoDovuto(sollecitiDovutiCorrenti[i]) : null, bottone: !!(r && Array.from(r.querySelectorAll('button')).some(b => /Mail/.test(b.textContent))), email: i >= 0 ? sollecitiDovutiCorrenti[i].email : '' }; }, f8.r);
      if (!mail.bottone || !mail.t || !/Sollecito di pagamento - fattura n\. PROVA-F231\/1/.test(mail.t.oggetto) || !/122,00/.test(mail.t.corpo) || mail.email !== 'prova-f231@example.invalid') KO('mail preparata: ' + JSON.stringify(mail));
      else ok('«✉️ Mail» c\'è (non premuto): oggetto «' + mail.t.oggetto + '», all\'indirizzo del referente');
      { const el = await sSeg.page.$('#fat-solleciti-dovuti-box'); if (el) await el.screenshot({ path: path.join(CARTELLA_OUT, 'solleciti-da-inviare-segreteria-1280.png') }); }
      // spunta e conferma
      await sSeg.page.evaluate(id => { const c = document.querySelector('[data-sollecito-dovuto="' + id + '"] .fat-sd-spunta'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }, f8.r);
      const bt = await sSeg.page.evaluate(() => { const b = document.getElementById('fat-sd-conferma'); return b ? b.disabled + '|' + b.textContent : ''; });
      if (bt !== 'false|✅ Conferma invio (1)') KO('bottone di conferma: ' + bt);
      const nd = sSeg.stato.dialoghi.length;
      await sSeg.page.click('#fat-sd-conferma');
      await attendiQuiete(sSeg.stato, 2500);
      const dopo = psql('select s.stato || \'|\' || so.livello || \'|\' || so.mezzo || \'|\' || coalesce(so.destinatario, \'\') from public.fatture_scadenze s join public.solleciti so on so.scadenza_id = s.id and so.eliminato_il is null where s.id = ' + q(f8.r));
      if (dopo !== 'sollecitata|1|email|prova-f231@example.invalid') KO('dopo la conferma: ' + dopo + ' dialoghi ' + JSON.stringify(sSeg.stato.dialoghi.slice(nd))); else ok('«✅ Conferma invio»: rata sollecitata, sollecito n. 1 via email al referente (una conferma: ' + (sSeg.stato.dialoghi[nd] || '').split('\n')[0] + ')');
      if (await riga(f8.r)) KO('la rata confermata è ancora nell\'elenco'); else ok('la rata confermata esce dall\'elenco (il sollecito 2 tocca a 30 giorni)');
      // finestra «Registra sollecito» sulla contestata: solo avviso
      await sSeg.page.evaluate(id => apriSollecito(id), fc.r);
      await attendiQuiete(sSeg.stato, 1200);
      const avv = await sSeg.page.evaluate(() => { const a = document.getElementById('msl-contestata'); const b = document.getElementById('msl-salva'); return (a ? a.className + '|' + a.innerText : '') + '|' + (b ? b.disabled : 'manca'); });
      if (!/^al2 w\|.*Fattura contestata.*solleciti sono fermi/.test(avv)) KO('avviso della contestata nella finestra del sollecito: ' + avv); else ok('«📞 Sollecito» su una fattura contestata: avviso giallo «i solleciti sono fermi», nessun blocco');
      await sSeg.page.evaluate(() => closeM('m-sollecito'));
    } else {
      if (box) KO('senza sql/372 c\'è il riquadro dei solleciti da inviare'); else ok('senza sql/372: nessun riquadro «Solleciti da inviare»');
      const vecchio = await sSeg.page.evaluate(() => { const b = document.getElementById('fat-solleciti-box'); return b && b.style.display !== 'none' ? b.innerText : ''; });
      if (!/Insoluti e solleciti/.test(vecchio)) KO('senza sql/372 il riquadro Insoluti e solleciti non c\'è: ' + vecchio.slice(0, 100)); else ok('senza sql/372: «📞 Insoluti e solleciti» come prima');
      if (/Solleciti da inviare/.test(tam)) KO('senza sql/372 la riga in Cosa tocca a me');
    }
    await chiudi(sSeg);

    // ── 3. Tecnico da console ──
    if (conSql) {
      const sTec = await apriSito(browser, url); sessioni.push(sTec);
      await login(sTec, tec);
      const c3 = await daConsole(sTec, "const r = await db.rpc('cliente_bloccato', { p_cliente_id: '" + c31 + "' }); return r.error ? r.error.code : 'passato';");
      const c4 = await daConsole(sTec, "const r = await db.rpc('solleciti_dovuti'); return r.error ? r.error.code : 'passato';");
      if (c3 !== '42501' || c4 !== '42501') KO('console del tecnico: ' + c3 + ' ' + c4); else ok('tecnico da console: cliente_bloccato e solleciti_dovuti rifiutati (42501)');
      await chiudi(sTec);
    }

    // errori del sito
    sessioni.forEach(x => {
      x.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      x.stato.rete.filter(r => !rpcAttivaMancante(r)
        && !(/\/rpc\/(solleciti_dovuti|registra_sollecito|cliente_bloccato)$/.test(r.dove) && r.status === 403)
        && !(/\/rpc\/accetta_preventivo$/.test(r.dove) && /Allegato non trovato/.test(r.msg))).forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
      if (x.stato.bloccate.length) ok('richieste esterne bloccate: ' + [...new Set(x.stato.bloccate)].join(', '));
    });
    if (!conSql) {
      const nuove = sessioni.flatMap(x => x.stato.rpc).filter(n => /^(solleciti_dovuti|cliente_bloccato)$/.test(n));
      if (nuove.length) KO('senza sql/372 richieste nuove: ' + nuove.join(', '));
      else ok('senza sql/372 solo la domanda solleciti_dovuti_attivo (404, il sito nasconde la parte nuova)');
    }
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const x of sessioni) await chiudi(x);
    await browser.close();
    srv.close();
    if (clienti.length) {
      const ids = clienti.map(q).join(', ');
      try {
        psql(R + 'delete from public.solleciti where fattura_id in (select id from public.fatture where cliente_id in (' + ids + ')); ' +
          'delete from public.fatture_scadenze where fattura_id in (select id from public.fatture where cliente_id in (' + ids + ')); ' +
          'delete from public.fatture where cliente_id in (' + ids + '); ' +
          'delete from public.preventivi where cliente_id in (' + ids + '); ' +
          'delete from public.clienti where id in (' + ids + ')');
      } catch (e) { console.error('pulizia: ' + e.message); }
    }
  }
  righe.forEach(r => console.log('ok: ' + r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
