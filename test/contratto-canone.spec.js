#!/usr/bin/env node
// F22.5 contratto di manutenzione (sql/361 + js/177, js/39, js/08, js/43, js/176). Chrome headless, SOLO
// DATABASE LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta, telefono, finestre
// nuove e richieste esterne bloccate (solo il sito locale e le librerie dei CDN).
// Segreteria (1280 px): contratto a canone a 120 km senza giro fisso = D intero per ogni uscita (D da
// calcola_uscita se c'è sql/114), clausola mancante = avviso, rate senza buono e avviso al capo tecnico, sede a
// 320 km = conferma (con «Annulla» non si salva), rata nel gruppo «📋 Da fare» delle Fatture e bozza (doppio
// tocco = una), disdetta anticipata con la data di fine (cicli dopo la fine annullati, recupero di sql/58).
// Capo tecnico (390 px): solo la modalità, contratto scaduto da 31 giorni bloccato (anche da console), a 29
// giorni sì, «🙋 Chiedi lo sblocco». Segreteria: appuntamento rifiutato da console. Rappresentante (390 px):
// contratto nei «Contratti in scadenza» con «⛔ manutenzioni bloccate», campi in sola lettura, console rifiutata.
// Titolare: decisione nella pagina Decisioni, «🔓 Sblocca» dalla scheda, poi l'appuntamento si fissa.
// Tecnico e ingegnere: rifiutati dal database. Senza sql/361 nella copia: nessun riquadro, tutto come prima.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> node contratto-canone.spec.js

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
const CARTELLA_OUT = CONF.CANONE_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-contratto-canone');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F22.5';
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
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false };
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

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const conSql = psql("select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'rate_canone'") === '1';
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), ct = primo('capo_tecnico'), rap = primo('rappresentante'), tit = primo('titolare'), tec = primo('tecnico'), ing = primo('ingegnere');
  const R = "set session_replication_role = replica; ";
  const [c1, c2] = psql("select string_agg(id::text, ',' order by creato_il) from (select id, creato_il from public.clienti where eliminato_il is null and rappresentante_id = " + q(rap.id) + " order by creato_il limit 2) x").split(',');
  const nome1 = psql('select ragione_sociale from public.clienti where id = ' + q(c1));
  const nome2 = psql('select ragione_sociale from public.clienti where id = ' + q(c2));
  const conKm = psql("select count(*) from information_schema.columns where table_name = 'sedi_cliente' and column_name = 'km_base'") === '1';
  const conD = psql("select count(*) from public.regole where chiave in ('costo_km_euro', 'giornata_prezzo_ore')") === '2';
  const prima = psql("select coalesce(json_agg(p), '[]') from public.clienti_periodicita p where cliente_id in (" + q(c1) + ',' + q(c2) + ')');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const testo = (s, id) => s.page.evaluate(x => { const e = document.getElementById(x); return e && e.offsetParent !== null ? e.innerText : ''; }, id);
  let sede1 = null;
  try {
    // ── Dati di prova: due contratti del rappresentante ─────────────────
    psql(R + 'delete from public.clienti_periodicita where cliente_id in (' + q(c1) + ',' + q(c2) + ')');
    psql(R + "insert into public.clienti_periodicita (cliente_id, durata_contratto, data_inizio_contratto, data_fine_contratto, estintore, presidi_contratto, note_contratto) values " +
      '(' + q(c1) + ", 'annuale', current_date - 100, current_date + 264, 'semestrale', '{\"estintore\": 10}', 'PROVA F22.5'), " +
      '(' + q(c2) + ", 'annuale', current_date - 396, current_date - 31, 'semestrale', '{\"estintore\": 4}', 'PROVA F22.5')");
    psql(R + 'update public.clienti_periodicita set pianificazione_generata = true where cliente_id = ' + q(c1));
    psql(R + "insert into public.cicli_pianificati (cliente_id, tipo_presidio, data_prevista, mese_anno, stato) select " + q(c1) + ", 'estintore', d, to_char(d, 'YYYY-MM'), 'pianificato' from (values (current_date + 10), (current_date + 40), (current_date + 150)) v(d)");
    sede1 = psql(R + "insert into public.sedi_cliente (cliente_id, tipo, nome, via, citta, principale) values (" + q(c1) + ", 'operativa', 'PROVA F22.5 sede', 'Via Prova 1', 'Lontano', true) returning id").match(/[0-9a-f-]{36}/)[0];
    if (conKm) psql(R + 'update public.sedi_cliente set km_base = 120, durata_base_min = 90 where id = ' + q(sede1));
    const odl2 = psql(R + "insert into public.ordini_lavoro (cliente_id, tipo, stato, note_per_tecnico) values (" + q(c2) + ", 'ordinario_programmato', 'da_pianificare', 'PROVA F22.5') returning id").match(/[0-9a-f-]{36}/)[0];

    // ── 1. Segreteria (1280): contratto a canone, D intero a 120 km ───────
    let s = await sessioneCome(browser, url, seg, 1280); sessioni.push(s);
    await apriContratto(s, c1);
    const box = await testo(s, 'perio-canone-box');
    if (!conSql) {
      if (box) KO('senza sql/361 c\'è il riquadro del canone'); else ok('senza sql/361: nessun riquadro del canone');
      await s.page.evaluate(() => { document.getElementById('perio-note').value = 'PROVA F22.5 senza'; });
      await s.page.evaluate(async () => { await savePeriodicita(); });
      await attendiQuiete(s.stato, 2500);
      if (psql('select note_contratto from public.clienti_periodicita where cliente_id = ' + q(c1)) !== 'PROVA F22.5 senza') KO('senza sql/361 la periodicità non si salva'); else ok('senza sql/361: «Salva periodicità» come prima');
      await s.page.evaluate(async () => { await gotoPage('fatture'); });
      await attendiQuiete(s.stato, 3000);
      ok('senza sql/361: pagina Fatture caricata');
      await chiudi(s);
      const r2 = await sessioneCome(browser, url, rap, 390); sessioni.push(r2);
      const scad = await testo(r2, 'rap-contratti-scadenza');
      if (!scad.includes(nome2)) KO('senza sql/361: il contratto scaduto non è nei Contratti in scadenza del rappresentante'); else ok('senza sql/361: contratto scaduto nei Contratti in scadenza del rappresentante, senza la riga del blocco');
      if (/manutenzioni bloccate/.test(scad)) KO('senza sql/361 compare il blocco');
      await chiudi(r2);
      const richieste = sessioni.flatMap(x => x.stato.rete).filter(r => /rate_canone|contratto_bloccato|genera_rate|sblocc/.test(r.dove));
      if (richieste.length) KO('senza sql/361 richieste nuove: ' + JSON.stringify(richieste));
    } else {
      if (!/Fatturazione del contratto/.test(box)) KO('manca «💶 Fatturazione del contratto»: ' + box.slice(0, 200));
      await s.page.evaluate(() => {
        const m = document.getElementById('perio-modalita'); m.value = 'canone'; m.dispatchEvent(new Event('change', { bubbles: true }));
        const p = document.getElementById('perio-canone-periodicita'); p.value = 'trimestrale'; p.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await attendi(300);
      const prezzo = await s.page.$('#perio-canone-prezzo-estintore');
      if (!prezzo) KO('manca il prezzo per controllo degli estintori');
      else { await prezzo.type('5'); }
      if (!conKm) await s.page.evaluate(() => { document.getElementById('perio-canone-km').value = '120'; document.getElementById('perio-canone-min').value = '90'; aggiornaCanoneContratto(); });
      if (!conD) await s.page.evaluate(() => { document.getElementById('perio-canone-d').value = '120'; aggiornaCanoneContratto(); });
      await attendi(300);
      const conto = await testo(s, 'perio-canone-conto');
      ok('calcolo nella scheda: ' + conto.replace(/\s+/g, ' '));
      // clausole: ne manca una = solo avviso giallo
      await s.page.evaluate(() => ['adeguamento', 'penale_annullamento', 'attesa', 'spese_accesso'].forEach(k => { document.getElementById('perio-clausola-' + k).click(); }));
      const avv = await testo(s, 'perio-canone-avvisi');
      if (!/Clausole da mettere nel contratto: quota di giro condizionata/.test(avv)) KO('avviso delle clausole: ' + avv); else ok('clausola mancante: solo avviso giallo «Clausole da mettere nel contratto: quota di giro condizionata»');
      if (!/oltre 60 km senza giro fisso/.test(avv)) KO('avviso dei 120 km senza giro: ' + avv);
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'canone-segreteria-1280.png'), fullPage: true });
      // doppio tocco su Salva: una volta sola le rate
      await s.page.evaluate(async () => { await savePeriodicita(); });
      await attendiQuiete(s.stato, 3500);
      const p1 = JSON.parse(psql('select row_to_json(p) from public.clienti_periodicita p where cliente_id = ' + q(c1)));
      const dDb = conD ? Number(psql("select (public.calcola_uscita(null, 1, 0, 0, 0, 120, 90) ->> 'diritto_uscita')")) : 120;
      const atteso = Math.round((10 * 2 * 5 + 2 * dDb) * 100) / 100;
      if (p1.modalita_fatturazione !== 'canone' || Number(p1.canone_importo) !== atteso || p1.canone_periodicita !== 'trimestrale') KO('contratto salvato: ' + JSON.stringify({ m: p1.modalita_fatturazione, i: p1.canone_importo, atteso }));
      else ok('contratto a canone salvato: ' + atteso.toFixed(2) + ' € = 10 estintori × 2 controlli × 5 € + 2 uscite × D ' + dDb + ' € (D intero: 120 km senza giro fisso' + (conD ? ', D da calcola_uscita' : ', D scritto a mano') + ')');
      const det = p1.canone_dettaglio || {};
      if (det.giro_fisso !== false || Number(det.per_uscita) !== dDb || Number(det.km) !== 120 || (conD && det.d_fonte !== 'calcola_uscita')) KO('dettaglio del canone: ' + JSON.stringify(det));
      if (!p1.clausole_contratto || p1.clausole_contratto.adeguamento !== true || p1.clausole_contratto.quota_giro !== false) KO('clausole: ' + JSON.stringify(p1.clausole_contratto));
      const rate = psql("select count(*) || '|' || coalesce(sum(importo), 0) from public.rate_canone where cliente_id = " + q(c1) + " and stato = 'da_fatturare'");
      if (rate !== '4|' + atteso.toFixed(2)) KO('rate del canone: ' + rate); else ok('4 rate trimestrali generate senza buono (totale ' + atteso.toFixed(2) + ' €)');
      const avvCt = psql("select count(*) from public.avvisi where tipo = 'contratto_canone' and destinatario_ruolo = 'capo_tecnico' and stato = 'aperto' and rif_id = " + q(p1.id));
      if (avvCt !== '1') KO('avviso al capo tecnico: ' + avvCt); else ok('avviso «Contratto a canone» al capo tecnico');
      const rateBox = await testo(s, 'perio-rate-box');
      if (!/Rate del canone \(4/.test(rateBox)) KO('riquadro delle rate: ' + rateBox.slice(0, 200)); else ok('riquadro «🧾 Rate del canone (4, …)» nella scheda');
      // sede oltre 300 km: conferma; con «No» non si salva
      await s.page.evaluate(() => { document.getElementById('perio-canone-km').value = '320'; document.getElementById('perio-canone-min').value = '200'; aggiornaCanoneContratto(); });
      const avv3 = await testo(s, 'perio-canone-avvisi');
      if (!/oltre 300 km dalla base niente manutenzione ordinaria/.test(avv3)) KO('avviso dei 300 km: ' + avv3);
      s.stato.rispondiNo = true; s.stato.dialoghi = [];
      await s.page.evaluate(async () => { await savePeriodicita(); });
      await attendiQuiete(s.stato, 2500);
      s.stato.rispondiNo = false;
      const km2 = psql("select canone_dettaglio ->> 'km' from public.clienti_periodicita where cliente_id = " + q(c1));
      if (!s.stato.dialoghi.some(d => /oltre 300 km/.test(d)) || km2 !== '120') KO('sede oltre 300 km: dialoghi ' + JSON.stringify(s.stato.dialoghi) + ' km salvati ' + km2);
      else ok('sede a 320 km (nessuna base entro 300 km): conferma «Salvare lo stesso?», con «Annulla» il contratto non si salva');
      await s.page.evaluate(() => { document.getElementById('perio-canone-km').value = '120'; document.getElementById('perio-canone-min').value = '90'; aggiornaCanoneContratto(); });
      // ── Fatture: rata da fare, bozza (doppio tocco) ──
      await s.page.evaluate(async () => { await gotoPage('fatture'); });
      await attendiQuiete(s.stato, 3500);
      const dafare = await testo(s, 'fz-dafare');
      if (!/Rata del canone/.test(dafare) || !dafare.includes(nome1)) KO('gruppo Da fare senza la rata del canone: ' + dafare.slice(0, 300)); else ok('Fatture, «📋 Da fare»: «📄 Rata del canone · ' + nome1 + '»');
      await s.page.evaluate(() => { const b = document.querySelector('#fz-dafare button[onclick^="preparaBozzaRataCanone"]'); b.click(); b.click(); });
      await attendiQuiete(s.stato, 3500);
      const fat = psql("select count(*) || '|' || coalesce(min(f.origine), '') || '|' || coalesce(min(f.stato), '') from public.fatture f where f.cliente_id = " + q(c1) + " and f.origine = 'canone' and f.eliminato_il is null");
      const aperta = await s.page.evaluate(() => document.getElementById('m-fattura').classList.contains('on'));
      if (fat !== '1|canone|bozza' || !aperta) KO('bozza della rata: ' + fat + ' finestra ' + aperta); else ok('«🧾 Prepara la bozza» (doppio tocco): una bozza origine canone, finestra della fattura aperta');
      await s.page.evaluate(() => closeM('m-fattura'));
      // ── Con una rata in bozza si passa a rate mensili: niente rifatturazione ──
      await apriContratto(s, c1);
      await s.page.evaluate(() => { const p = document.getElementById('perio-canone-periodicita'); p.value = 'mensile'; p.dispatchEvent(new Event('change', { bubbles: true })); });
      await s.page.evaluate(async () => { await savePeriodicita(); });
      await attendiQuiete(s.stato, 3500);
      const viveMens = psql("select coalesce(sum(importo), 0) || '|' || count(*) filter (where stato = 'fatturata') || '|' || count(*) filter (where stato = 'da_fatturare') from public.rate_canone where cliente_id = " + q(c1) + " and stato <> 'annullata'");
      const doppi = psql("select count(*) from public.rate_canone a join public.rate_canone b on b.periodicita_id = a.periodicita_id and b.id <> a.id where a.cliente_id = " + q(c1) + " and a.stato <> 'annullata' and b.stato <> 'annullata' and a.periodo_da <= b.periodo_a and b.periodo_da <= a.periodo_a");
      if (viveMens.split('|')[0] !== atteso.toFixed(2) || viveMens.split('|')[1] !== '1' || doppi !== '0') KO('rate dopo il passaggio a mensile con una rata in bozza: ' + viveMens + ' periodi doppi ' + doppi);
      else ok('rata in bozza, poi rate mensili e «Salva periodicità»: bozza + ' + viveMens.split('|')[2] + ' rate mensili nuove = ' + atteso.toFixed(2) + ' € (nessun periodo fatturato due volte)');
      // ── Disdetta anticipata con la data di fine (D16) ──
      await apriContratto(s, c1);
      await s.page.evaluate(async id => { await apriRinnovoContratto(id, 'non_rinnovato'); }, c1);
      await attendi(500);
      const disd = await s.page.evaluate(() => document.getElementById('rnc-disdetta-box').style.display !== 'none');
      if (!disd) KO('nella finestra manca la fine della disdetta');
      const fineD = psql("select to_char(current_date + 20, 'YYYY-MM-DD')");
      await s.page.evaluate(f => {
        document.getElementById('rnc-motivo').value = 'PROVA F22.5 chiude l\'attività';
        const d = document.getElementById('rnc-fine-disdetta'); d.value = f; aggiornaRinnovoContratto(false);
      }, fineD);
      const aiuto = await testo(s, 'rnc-aiuto');
      await s.page.evaluate(async () => { await salvaRinnovoContratto(); });
      await attendiQuiete(s.stato, 3000);
      const dopo = psql("select data_fine_contratto || '|' || contratto_stato || '|' || recupero_stato from public.clienti_periodicita where cliente_id = " + q(c1));
      const cicli = psql("select string_agg(stato, ',' order by data_prevista) from public.cicli_pianificati where cliente_id = " + q(c1));
      if (dopo !== fineD + '|non_rinnovato|da_richiamare' || cicli !== 'pianificato,annullato,annullato') KO('disdetta: ' + dopo + ' cicli ' + cicli + ' aiuto ' + aiuto);
      else ok('disdetta anticipata al ' + fineD + ': contratto non rinnovato e «da richiamare» (sql/58), i 2 controlli dopo la fine annullati da soli; aiuto: «' + aiuto + '»');
      const cavallo = psql("select count(*) from public.rate_canone where cliente_id = " + q(c1) + " and stato = 'da_fatturare' and periodo_a > " + q(fineD) + '::date');
      const ridotta = psql("select coalesce(min(periodo_a)::text, '') from public.rate_canone where cliente_id = " + q(c1) + " and stato = 'da_fatturare' and periodo_da <= " + q(fineD) + "::date and periodo_a = " + q(fineD) + '::date');
      if (cavallo !== '0') KO('disdetta: rate da fatturare oltre la fine ' + cavallo); else ok('disdetta: nessuna rata da fatturare oltre la fine' + (ridotta ? ' (quella a cavallo accorciata al ' + ridotta + ', importo in proporzione)' : ''));
      // recupero del contratto (sql/58): i controlli annullati non si vedono nel piano del contratto nuovo
      await apriContratto(s, c1);
      const pianoPrima = await testo(s, 'perio-piano-preview');
      const rRinn = await daConsole(s, 'const r = await db.rpc("registra_rinnovo_contratto", { p_cliente_id: "' + c1 + '", p_esito: "rinnovato", p_nuova_fine: aggiungiGiorniISO("' + fineD + '", 365), p_nuova_durata: "annuale", p_nuovo_inizio: aggiungiGiorniISO("' + fineD + '", 1) }); return r.error ? r.error.message : "ok";');
      await apriContratto(s, c1);
      const pianoDopo = await testo(s, 'perio-piano-preview');
      const annDb = psql("select count(*) from public.cicli_pianificati where cliente_id = " + q(c1) + " and stato = 'annullato'");
      if (rRinn !== 'ok' || !/annullato/.test(pianoPrima) || /annullato/.test(pianoDopo) || annDb !== '2') KO('piano dopo il recupero: rinnovo ' + rRinn + ' prima ' + /annullato/.test(pianoPrima) + ' dopo ' + /annullato/.test(pianoDopo) + ' nel database ' + annDb);
      else ok('recupero del contratto: i 2 controlli annullati restano nel database ma non si vedono più nel piano del contratto nuovo');
      await chiudi(s);

      // ── 2. Capo tecnico (390): solo la modalità; contratto bloccato ──
      s = await sessioneCome(browser, url, ct, 390); sessioni.push(s);
      psql(R + "update public.clienti_periodicita set modalita_fatturazione = 'canone' where cliente_id = " + q(c2));
      await apriContratto(s, c2);
      const boxCt = await testo(s, 'perio-canone-box');
      const prezziCt = await s.page.evaluate(() => !!document.getElementById('perio-canone-importo'));
      if (!/A canone/.test(boxCt) || prezziCt) KO('capo tecnico: ' + boxCt + ' prezzi ' + prezziCt); else ok('capo tecnico (390 px): vede «A canone» senza prezzi');
      const blocco = await testo(s, 'perio-blocco-box');
      if (!/Contratto scaduto da 31 giorni/.test(blocco) || !/Chiedi lo sblocco/.test(blocco)) KO('riquadro del blocco (capo tecnico): ' + blocco); else ok('capo tecnico: «⛔ Contratto scaduto da 31 giorni …» con «🙋 Chiedi lo sblocco al titolare»');
      const ins = 'const r = await db.from("ordini_lavoro").insert({ cliente_id: "' + c2 + '", tipo: "ordinario_programmato", data_pianificata: dataLocaleISO(), stato: "pianificato", note_per_tecnico: "PROVA F22.5" }).select("id"); return r.error ? r.error.code + " " + r.error.hint + " " + r.error.message : "ok";';
      const r31 = await daConsole(s, ins);
      if (!/^23514 contratto_bloccato Contratto scaduto da 31 giorni/.test(r31)) KO('31 giorni, console del capo tecnico: ' + r31); else ok('scaduto da 31 giorni: la manutenzione programmata non nasce nemmeno da console (23514 «' + r31.slice(26, 110) + '…»)');
      const rPian = await daConsole(s, 'const r = await db.from("ordini_lavoro").update({ data_pianificata: dataLocaleISO(), stato: "pianificato" }).eq("id", "' + odl2 + '").select("id"); return r.error ? r.error.code : "ok";');
      if (rPian !== '23514') KO('31 giorni, pianificazione: ' + rPian); else ok('scaduto da 31 giorni: non si pianifica (piano mensile) nemmeno da console');
      await s.page.evaluate(() => { document.getElementById('perio-sblocco-motivo').value = 'PROVA F22.5 rinnovo in firma'; document.querySelector('#perio-blocco-box button').click(); document.querySelector('#perio-blocco-box button').click(); });
      await attendiQuiete(s.stato, 2000);
      const dec = psql("select count(*) from public.avvisi where tipo = 'decisione_sblocco_contratto' and stato = 'aperto' and destinatario_ruolo = 'titolare'");
      if (dec !== '1') KO('richiesta di sblocco: ' + dec); else ok('«🙋 Chiedi lo sblocco al titolare» (doppio tocco): una decisione al titolare');
      psql(R + 'update public.clienti_periodicita set data_fine_contratto = current_date - 29 where cliente_id = ' + q(c2));
      const r29 = await daConsole(s, ins);
      if (r29 !== 'ok') KO('29 giorni: ' + r29); else ok('scaduto da 29 giorni: la manutenzione programmata nasce');
      psql(R + 'update public.clienti_periodicita set data_fine_contratto = current_date - 31 where cliente_id = ' + q(c2));
      const rGen = await daConsole(s, 'const r = await db.rpc("genera_rate_canone", { p_cliente_id: "' + c1 + '" }); return r.error ? r.error.code : "ok";');
      const rSbl = await daConsole(s, 'const r = await db.rpc("sblocca_contratto_scaduto", { p_cliente_id: "' + c2 + '", p_fino_al: dataLocaleISO(), p_motivo: "da console" }); return r.error ? r.error.code : "ok";');
      const rUp = await daConsole(s, 'const r = await db.from("clienti_periodicita").update({ canone_importo: 1 }).eq("cliente_id", "' + c1 + '").select("id"); return r.error ? r.error.code : "ok";');
      if (rGen !== '42501' || rSbl !== '42501' || rUp !== '42501') KO('capo tecnico da console: genera ' + rGen + ' sblocca ' + rSbl + ' canone ' + rUp); else ok('capo tecnico da console: rate, sblocco e canone rifiutati dal database (42501)');
      await chiudi(s);

      // ── 3. Segreteria: appuntamento bloccato da console ──
      s = await sessioneCome(browser, url, seg, 1280); sessioni.push(s);
      const fissa = 'const r = await db.rpc("fissa_appuntamento_intervento", { p_odl_id: "' + odl2 + '", p_giorno: aggiungiGiorniISO(dataLocaleISO(), 3), p_ora: "09:00", p_contatto: "PROVA F22.5", p_contattato_il: new Date().toISOString(), p_nota: null }); return r.error ? r.error.code : "ok";';
      const rF = await daConsole(s, fissa);
      if (rF !== '23514') KO('appuntamento a 31 giorni: ' + rF); else ok('scaduto da 31 giorni: «fissa l\'appuntamento» rifiutato anche da console (segreteria)');
      const rS = await daConsole(s, 'const r = await db.rpc("sblocca_contratto_scaduto", { p_cliente_id: "' + c2 + '", p_fino_al: dataLocaleISO(), p_motivo: "da console" }); return r.error ? r.error.code : "ok";');
      if (rS !== '42501') KO('segreteria sblocca: ' + rS); else ok('segreteria: sblocco rifiutato dal database (solo titolare)');
      await chiudi(s);

      // ── 4. Rappresentante (390): contratti in scadenza e sola lettura ──
      s = await sessioneCome(browser, url, rap, 390); sessioni.push(s);
      const scad = await testo(s, 'rap-contratti-scadenza');
      if (!scad.includes(nome2) || !/manutenzioni bloccate/.test(scad)) KO('Contratti in scadenza del rappresentante: ' + scad.slice(0, 300)); else ok('rappresentante (390 px): il contratto scaduto è in «📄 Contratti in scadenza» con «⛔ manutenzioni bloccate»');
      await apriContratto(s, c1);
      const disab = await s.page.evaluate(() => { const m = document.getElementById('perio-modalita'); return m ? m.disabled : null; });
      const rateR = await testo(s, 'perio-rate-box');
      if (disab !== true || !/Rate del canone/.test(rateR)) KO('rappresentante, scheda: modalità ' + disab + ' rate ' + rateR.slice(0, 100)); else ok('rappresentante: campi del canone in sola lettura, vede le rate dei suoi clienti');
      const rGr = await daConsole(s, 'const r = await db.rpc("genera_rate_canone", { p_cliente_id: "' + c1 + '" }); return r.error ? r.error.code : "ok";');
      const rUr = await daConsole(s, 'const r = await db.from("clienti_periodicita").update({ canone_importo: 1 }).eq("cliente_id", "' + c1 + '").select("id"); return r.error ? r.error.code : String(r.data.length);');
      if (rGr !== '42501' || rUr !== '0') KO('rappresentante da console: genera ' + rGr + ' canone ' + rUr); else ok('rappresentante da console: rate rifiutate (42501), canone non scritto (0 righe)');
      const larg = await s.page.evaluate(() => document.documentElement.scrollWidth);
      if (larg > 400) KO('390 px: pagina larga ' + larg);
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'canone-rappresentante-390.png'), fullPage: true });
      await chiudi(s);

      // ── 5. Titolare: sblocco dalla scheda, poi passa ──
      s = await sessioneCome(browser, url, tit, 1280); sessioni.push(s);
      await s.page.evaluate(async () => { await gotoPage('decisioni'); });
      await attendiQuiete(s.stato, 3000);
      const pagDec = await s.page.evaluate(() => (document.getElementById('pg-decisioni') || {}).innerText || '');
      if (!/Sblocco del contratto scaduto/.test(pagDec)) KO('pagina Decisioni senza lo sblocco: ' + pagDec.slice(0, 300)); else ok('titolare: la richiesta è nella pagina ⚖️ Decisioni («Sblocco del contratto scaduto»)');
      await apriContratto(s, c2);
      await s.page.evaluate(() => { document.getElementById('perio-sblocco-motivo').value = 'PROVA F22.5 rinnovo firmato domani'; const b = document.querySelector('#perio-blocco-box button'); b.click(); b.click(); });
      await attendiQuiete(s.stato, 2500);
      const sb = psql("select coalesce(sblocco_scaduto_fino_al::text, '') || '|' || (select count(*) from public.avvisi where tipo = 'decisione_sblocco_contratto' and stato = 'aperto') from public.clienti_periodicita where cliente_id = " + q(c2));
      const testoSb = await testo(s, 'perio-blocco-box');
      if (!/\|0$/.test(sb) || sb.startsWith('|') || !/sbloccato dal titolare/.test(testoSb)) KO('sblocco del titolare: ' + sb + ' ' + testoSb); else ok('titolare «🔓 Sblocca» (fino al ' + sb.split('|')[0] + '): decisione chiusa, riquadro «🔓 … sbloccato dal titolare»');
      await chiudi(s);
      s = await sessioneCome(browser, url, seg, 1280); sessioni.push(s);
      const rF2 = await daConsole(s, fissa);
      if (rF2 !== 'ok') KO('appuntamento dopo lo sblocco: ' + rF2); else ok('con lo sblocco del titolare l\'appuntamento si fissa');
      await chiudi(s);

      // ── 6. Ruoli non ammessi da console ──
      for (const u of [tec, ing]) {
        s = await sessioneCome(browser, url, u, 390); sessioni.push(s);
        const a = await daConsole(s, 'const r = await db.rpc("genera_rate_canone", { p_cliente_id: "' + c1 + '" }); return r.error ? r.error.code : "ok";');
        const b = await daConsole(s, 'const r = await db.rpc("contratto_bloccato", { p_cliente_id: "' + c2 + '" }); return r.error ? r.error.code : "ok";');
        const c = await daConsole(s, 'const r = await db.from("rate_canone").select("id"); return r.error ? r.error.code : String(r.data.length);');
        if (a !== '42501' || b !== '42501' || c !== '0') KO(u.ruolo + ' da console: ' + [a, b, c].join(' ')); else ok(u.ruolo + ' da console: genera_rate_canone e contratto_bloccato 42501, rate_canone 0 righe');
        await chiudi(s);
      }
    }
    for (const x of sessioni) {
      if (x.stato.erroriJs.length) KO('errori JavaScript: ' + x.stato.erroriJs.join(' | '));
      if (x.stato.bloccate.length) righe.push('(richieste esterne bloccate: ' + Array.from(new Set(x.stato.bloccate)).join(', ') + ')');
      if (x.stato.console.length) righe.push('(console: ' + x.stato.console.slice(0, 3).join(' | ') + ')');
      // le RPC di altri SQL che mancano nella copia di prova non c'entrano: conta solo quelle di sql/361
      const rete = x.stato.rete.filter(r => !rpcAttivaMancante(r) && !(r.status === 404 && /^\/rpc\//.test(r.dove) && !/rate_canone|contratto|sblocc/.test(r.dove)) && !(/^\/impianti$/.test(r.dove) && /relationship between 'impianti' and 'impianti'/.test(r.msg)) && !/storage\.objects/.test(r.msg || '') && (r.status >= 500 || /does not exist|Could not find/i.test(r.msg)));
      if (rete.length) KO('errori del database: ' + rete.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    try {
      psql(R + (conSql ? "delete from public.rate_canone where cliente_id in (" + q(c1) + ',' + q(c2) + "); " : '') +
        "delete from public.fatture_righe where fattura_id in (select id from public.fatture where cliente_id in (" + q(c1) + ',' + q(c2) + ") and origine = 'canone'); " +
        "delete from public.fatture where cliente_id in (" + q(c1) + ',' + q(c2) + ") and origine = 'canone'; " +
        "delete from public.avvisi where tipo in ('contratto_canone', 'decisione_sblocco_contratto'); " +
        "delete from public.ordini_lavoro where note_per_tecnico like 'PROVA F22.5%' and cliente_id in (" + q(c1) + ',' + q(c2) + "); " +
        "delete from public.cicli_pianificati where cliente_id in (" + q(c1) + ',' + q(c2) + "); " +
        "delete from public.clienti_periodicita_rinnovi where cliente_id in (" + q(c1) + ',' + q(c2) + "); " +
        (sede1 ? "delete from public.sedi_cliente where id = " + q(sede1) + "; " : '') +
        "delete from public.clienti_periodicita where cliente_id in (" + q(c1) + ',' + q(c2) + "); " +
        "insert into public.clienti_periodicita select * from json_populate_recordset(null::public.clienti_periodicita, " + q(prima) + "::json)");
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log(r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
