#!/usr/bin/env node
// Pagina «💰 Fatture» a gruppi (js/176) e schede in garanzia chiuse senza fattura (js/06, js/03, js/43, js/46).
// Chrome headless, SOLO DATABASE LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>).
// Segreteria a 1280 e 390 px: ricerca, gruppi 📋 Da fare (fatture finali, anticipi, riquadro delle schede da
// fatturare, ✏️ In bozza), ✅ Fatte, ⏰ Scadute; restano Scadenze, RiBa, insoluti e «▾ Tutte le fatture con i
// filtri». Commerciale: pagina come prima. Con sql/359 nel database: scheda in garanzia senza «💜 Passa a
// fatturazione», «✅ Chiudi (in garanzia)» (doppio tocco = una volta), mai contata da fatturare.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> node fatture-segreteria.spec.js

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
const CARTELLA_OUT = CONF.FATTURE_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-fatture-segreteria');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA FZ';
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
      const a = e.target && e.target.closest && e.target.closest('a[href^="mailto:"], a[href^="tel:"]');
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


(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const conGaranzie = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'ordini_lavoro' and column_name = 'garanzia_causale'") === '1';
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), com = primo('commerciale'), tec = primo('tecnico'), tit = primo('titolare');
  // ── Dati di prova (come amministratore, trigger spenti; tolti alla fine) ──
  const [cmId, cliId, cmStato, cmCodice] = psql("select id || '|' || cliente_id || '|' || stato || '|' || coalesce(codice, '') from public.commesse where cliente_id is not null and fattura_finale_numero is null order by creato_il limit 1").split('|');
  const R = "set session_replication_role = replica; ";
  let odlG = null, schedaG = null, schedaG2 = null, odlN = null, schedaN = null, cliNome = '';
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const testo = (s, id) => s.page.evaluate(x => { const e = document.getElementById(x); return e && e.offsetParent !== null ? e.innerText : ''; }, id);
  try {
    psql(R + "update public.commesse set stato = 'fine_lavori' where id = " + q(cmId));
    cliNome = psql("select ragione_sociale from public.clienti where id = " + q(cliId));
    odlN = psql(R + "insert into public.ordini_lavoro (cliente_id, tipo, stato, data_pianificata, note_per_tecnico) values (" + q(cliId) + ", 'ordinario_chiamata', 'completato', current_date, 'PROVA FZ') returning id").match(/[0-9a-f-]{36}/)[0];
    schedaN = psql(R + "insert into public.schede_lavoro (odl_id, tecnico_id, cliente_id, data_intervento, stato, ore_lavorate, lavori_eseguiti) values (" + q(odlN) + ", " + q(tec.id) + ", " + q(cliId) + ", current_date, 'approvata', 1, 'PROVA FZ normale') returning id").match(/[0-9a-f-]{36}/)[0];
    const bozzaId = psql(R + "insert into public.fatture (cliente_id, split_payment, stato, tipo_documento, stato_pagamento, totale, snap_ragione_sociale, note) values (" + q(cliId) + ", false, 'bozza', 'fattura', 'da_pagare', 122, 'PROVA FZ Bozza Srl', 'PROVA FZ') returning id").match(/[0-9a-f-]{36}/)[0];
    const emessaOk = psql(R + "insert into public.fatture (cliente_id, split_payment, stato, tipo_documento, stato_pagamento, totale, numero, anno, progressivo, data_emissione, snap_ragione_sociale, note) values (" + q(cliId) + ", false, 'emessa', 'fattura', 'da_pagare', 244, 'PROVA-FZ-1', 2099, 990001, current_date, 'PROVA FZ Pagante Srl', 'PROVA FZ') returning id").match(/[0-9a-f-]{36}/)[0];
    psql(R + "insert into public.fatture_scadenze (fattura_id, numero_rata, data_scadenza, importo, stato) values (" + q(emessaOk) + ", 1, current_date + 30, 244, 'aperta')");
    const emessaScad = psql(R + "insert into public.fatture (cliente_id, split_payment, stato, tipo_documento, stato_pagamento, totale, numero, anno, progressivo, data_emissione, snap_ragione_sociale, note) values (" + q(cliId) + ", false, 'emessa', 'fattura', 'da_pagare', 1220, 'PROVA-FZ-2', 2099, 990002, current_date - 60, 'PROVA FZ Ritardo Srl', 'PROVA FZ') returning id").match(/[0-9a-f-]{36}/)[0];
    psql(R + "insert into public.fatture_scadenze (fattura_id, numero_rata, data_scadenza, importo, stato) values (" + q(emessaScad) + ", 1, current_date - 20, 1220, 'aperta')");
    if (conGaranzie) {
      odlG = psql(R + "insert into public.ordini_lavoro (cliente_id, tipo, stato, data_pianificata, garanzia_causale, note_per_tecnico) values (" + q(cliId) + ", 'garanzia', 'completato', current_date, 'cortesia', 'PROVA FZ') returning id").match(/[0-9a-f-]{36}/)[0];
      schedaG = psql(R + "insert into public.schede_lavoro (odl_id, tecnico_id, cliente_id, data_intervento, stato, ore_lavorate, lavori_eseguiti) values (" + q(odlG) + ", " + q(tec.id) + ", " + q(cliId) + ", current_date, 'approvata', 1, 'PROVA FZ garanzia') returning id").match(/[0-9a-f-]{36}/)[0];
      schedaG2 = psql(R + "insert into public.schede_lavoro (odl_id, tecnico_id, cliente_id, data_intervento, stato, ore_lavorate, lavori_eseguiti) values (" + q(odlG) + ", " + q(tec.id) + ", " + q(cliId) + ", current_date, 'da_fatturare', 1, 'PROVA FZ garanzia ferma') returning id").match(/[0-9a-f-]{36}/)[0];
    }
    for (const largo of [1280, 390]) {
      const s = await sessioneCome(browser, url, seg, largo); sessioni.push(s);
      await s.page.evaluate(async () => { await gotoPage('fatture'); });
      await attendiQuiete(s.stato, 3500);
      const dafare = await testo(s, 'fz-dafare'), titDaFare = await testo(s, 'fz-tit-dafare');
      const fatte = await testo(s, 'fz-fatte'), scadute = await testo(s, 'fz-scadute');
      if (!/📋 Da fare \(\d+\)/i.test(titDaFare)) KO(largo + ' px: titolo «📋 Da fare (N)» mancante: ' + titDaFare);
      if (!/Fattura finale · Commessa/.test(dafare) || !dafare.includes(cliNome)) KO(largo + ' px: manca la fattura finale della commessa in fine lavori: ' + dafare.slice(0, 300));
      if (!/Anticipo · Preventivo n\./.test(dafare)) KO(largo + ' px: mancano gli anticipi da fatturare');
      if (!/Schede da fatturare senza bozza/.test(dafare)) KO(largo + ' px: il riquadro delle schede da fatturare non è nel gruppo Da fare');
      if (!/✏️ In bozza \(\d+\)/i.test(dafare) || !/PROVA FZ Bozza Srl/.test(dafare)) KO(largo + ' px: sottogruppo «✏️ In bozza» senza la bozza di prova');
      if (!/PROVA FZ Pagante Srl/.test(fatte) || /PROVA FZ Ritardo Srl/.test(fatte)) KO(largo + ' px: ✅ Fatte: ' + fatte.slice(0, 300));
      if (!/PROVA FZ Ritardo Srl/.test(scadute) || !/Scaduta da 20 giorni/.test(scadute) || !/1\.?220,00/.test(scadute) || /Pagante/.test(scadute)) KO(largo + ' px: ⏰ Scadute: ' + scadute.slice(0, 300));
      if (/SDI/.test(fatte) && !/esito non ancora arrivato|SDI: /.test(fatte)) KO('stato SDI non chiaro');
      for (const id of ['fat-scadenze-box', 'fat-riba-box', 'fat-solleciti-box']) {
        const c = await s.page.evaluate(x => { const e = document.getElementById(x); return e ? (e.style.display !== 'none' ? 'si' : 'nascosto') : 'manca'; }, id);
        if (c === 'manca') KO(id + ' sparito');
        else righe.push(largo + ' px: riquadro ' + id + ' ' + (c === 'si' ? 'visibile' : 'nascosto (come prima, senza dati)'));
      }
      const tutte = await s.page.evaluate(() => { const d = document.getElementById('fat-tutte'); return d ? !!d.querySelector('#fat-fil-stato') && !!d.querySelector('#fat-body') : false; });
      if (!tutte) KO('«▾ Tutte le fatture con i filtri» senza filtri o elenco');
      if (conGaranzie && /PROVA FZ garanzia/.test(dafare)) KO('una scheda in garanzia è tra quelle da fare');
      if (largo === 1280) {
        righe.push('segreteria 1280 px: gruppi Da fare (fattura finale, anticipi, schede, In bozza), Fatte, Scadute; filtri in «Tutte le fatture»');
        // filtro dell'elenco: l'elenco si filtra, i gruppi restano
        await s.page.evaluate(async () => { document.getElementById('fat-tutte').open = true; const sel = document.getElementById('fat-fil-stato'); sel.focus(); sel.value = 'bozza'; await loadFatture(); });
        await attendiQuiete(s.stato, 1200);
        const corpo = await testo(s, 'fat-body');
        if (!/PROVA FZ Bozza/.test(corpo) || /PROVA-FZ-1/.test(corpo)) KO('filtro «Solo bozze» dell\'elenco: ' + corpo.slice(0, 200)); else righe.push('filtro «Solo bozze» in «Tutte le fatture con i filtri» funziona');
        await s.page.evaluate(async () => { const sel = document.getElementById('fat-fil-stato'); sel.value = ''; await loadFatture(); document.getElementById('fat-tutte').open = false; document.body.focus(); });
        // ricerca
        await s.page.type('#fat-gruppi-cerca', 'ritardo');
        await attendi(400);
        const esito = await testo(s, 'fat-gruppi-esito');
        const vis = await s.page.evaluate(() => ['fz-dafare', 'fz-fatte', 'fz-scadute'].map(id => { const e = document.getElementById(id); return e.offsetParent !== null ? 1 : 0; }).join(''));
        if (!/^1 risultato/.test(esito) || vis !== '001') KO('ricerca «ritardo»: ' + esito + ' gruppi ' + vis); else righe.push('ricerca «ritardo»: 1 risultato, resta solo ⏰ Scadute');
        await s.page.evaluate(() => { const i = document.getElementById('fat-gruppi-cerca'); i.value = ''; filtraFattureAGruppi(); });
        await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'fatture-segreteria-1280.png'), fullPage: true });
        // workflow e garanzia
        if (conGaranzie) {
          await s.page.evaluate(async () => { await gotoPage('workflow'); });
          await attendiQuiete(s.stato, 2500);
          await s.page.evaluate(async id => { await openScheda(id); }, schedaG);
          await attendiQuiete(s.stato, 2500);
          const az = await s.page.evaluate(() => document.getElementById('ms-actions').innerText);
          if (/Passa a fatturazione|Fatturata/.test(az) || !/Chiudi \(in garanzia\)/.test(az)) KO('azioni della scheda in garanzia: ' + az);
          else righe.push('scheda in garanzia: niente «💜 Passa a fatturazione» né «✅ Fatturata», c\'è «✅ Chiudi (in garanzia)»');
          await s.page.evaluate(async id => { await openScheda(id); }, schedaN);
          await attendiQuiete(s.stato, 1500);
          const azN = await s.page.evaluate(() => document.getElementById('ms-actions').innerText);
          if (!/Passa a fatturazione/.test(azN) || /Chiudi \(in garanzia\)/.test(azN)) KO('scheda normale cambiata: ' + azN); else righe.push('scheda normale: bottoni come prima');
          await s.page.evaluate(async id => { await openScheda(id); }, schedaG);
          await attendiQuiete(s.stato, 1500);
          await s.page.evaluate(() => { const b = document.querySelector('#ms-actions button[onclick^="chiudiSchedaGaranzia"]'); b.click(); b.click(); });
          await attendiQuiete(s.stato, 2500);
          const st = psql("select stato from public.schede_lavoro where id = " + q(schedaG));
          const errori = s.stato.rete.filter(r => /schede_lavoro/.test(r.dove) && r.status >= 400);
          if (st !== 'fatturata' || errori.length) KO('Chiudi (in garanzia): stato ' + st + ' ' + JSON.stringify(errori)); else righe.push('«✅ Chiudi (in garanzia)» (doppio tocco): scheda chiusa una volta, stato finale delle schede');
          const lista = await s.page.evaluate(() => document.getElementById('list-t').innerText);
          if (!/Chiusa \(in garanzia\)/.test(lista)) KO('lista delle fatturate senza «Chiusa (in garanzia)»'); else righe.push('nell\'archivio delle schede: «🛡️ Chiusa (in garanzia)»');
          // conteggi da fatturare: la scheda in garanzia ferma non conta
          await s.page.evaluate(async () => { await gotoPage('dashboard'); });
          await attendiQuiete(s.stato, 4000);
          const k = await s.page.evaluate(() => (document.getElementById('seg-k-fatturare') || {}).textContent);
          const atteso = psql("select count(*) from public.schede_lavoro s left join public.ordini_lavoro o on o.id = s.odl_id where s.stato = 'da_fatturare' and s.eliminato_il is null and s.impossibilitato is not true and coalesce(o.tipo, '') <> 'garanzia'");
          if (String(k).trim() !== atteso) KO('dashboard segreteria: da fatturare ' + k + ' invece di ' + atteso); else righe.push('dashboard segreteria: «da fatturare» ' + k + ' senza la scheda in garanzia');
        }
      } else {
        await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'fatture-segreteria-390.png'), fullPage: true });
        const largo390 = await s.page.evaluate(() => document.documentElement.scrollWidth);
        if (largo390 > 400) KO('390 px: pagina più larga dello schermo (' + largo390 + ')'); else righe.push('segreteria 390 px: gruppi senza scorrimento orizzontale');
      }
      await chiudi(s);
    }
    // Commerciale: pagina come prima
    const s = await sessioneCome(browser, url, com, 1280); sessioni.push(s);
    await s.page.evaluate(async () => { await gotoPage('fatture'); });
    await attendiQuiete(s.stato, 2500);
    const c = await s.page.evaluate(() => ({ gruppi: !!document.getElementById('fat-gruppi'), tutte: !!document.getElementById('fat-tutte'), corpo: !!document.querySelector('#pg-fatture > #fat-body') }));
    if (c.gruppi || c.tutte || !c.corpo) KO('commerciale: pagina Fatture cambiata ' + JSON.stringify(c)); else righe.push('commerciale: pagina Fatture come prima');
    await chiudi(s);
    for (const x of sessioni) {
      if (x.stato.erroriJs.length) KO('errori JavaScript: ' + x.stato.erroriJs.join(' | '));
      if (x.stato.bloccate.length) righe.push('(richieste esterne bloccate: ' + Array.from(new Set(x.stato.bloccate)).join(', ') + ')');
      if (x.stato.console.length) righe.push('(console: ' + x.stato.console.slice(0, 3).join(' | ') + ')');
      const rete = x.stato.rete.filter(r => !rpcAttivaMancante(r) && !(/^\/impianti$/.test(r.dove) && /relationship between 'impianti' and 'impianti'/.test(r.msg)) && !/storage\.objects/.test(r.msg || '') && (r.status >= 500 || /does not exist|Could not find/i.test(r.msg)));
      if (rete.length) KO('errori del database: ' + rete.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
      const r400 = x.stato.rete.filter(r => /fatture|schede_lavoro|commesse|preventivi/.test(r.dove) && !rpcAttivaMancante(r));
      if (r400.length) KO('richieste rifiutate: ' + r400.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    try {
      psql(R + "delete from public.fatture_scadenze where fattura_id in (select id from public.fatture where note = 'PROVA FZ'); " +
        "delete from public.fatture where note = 'PROVA FZ'; " +
        "delete from public.schede_lavoro where lavori_eseguiti like 'PROVA FZ%'; " +
        "delete from public.ordini_lavoro where note_per_tecnico = 'PROVA FZ'; " +
        "update public.commesse set stato = " + q(cmStato) + " where id = " + q(cmId));
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log(r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
