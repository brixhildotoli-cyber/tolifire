#!/usr/bin/env node
// F23.7 Avviso di incoerenza tra il regime IVA della fattura e il cliente (js/188, solo sito). Chrome headless,
// SOLO DATABASE LOCALE (una copia f237_...: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta, telefono,
// finestre nuove e richieste esterne bloccate; i file scaricati vanno in F237_DOWNLOAD.
// Dati di prova: test/avviso-regime-iva-dati.sql (fatture salvate ed emesse dalle funzioni del sito come segreteria).
// 1. segreteria: fatture emesse con il riquadro giallo «⚠️ Regime IVA da controllare» e il testo giusto per ogni caso
//    (inversione contabile a un cliente ordinario e a un privato, cliente in reverse charge con l'IVA, split payment
//    nei due versi, condominio senza ritenuta, ritenuta a chi non è condominio, cliente in procedura); nessun
//    riquadro per le fatture in regola; bozza: la spunta Split payment e «IVA delle righe» N6.7 fanno comparire
//    l'avviso, tolte lo fanno sparire, il salvataggio non è bloccato; riga gialla nella finestra di emissione;
// 2. titolare: stesso riquadro; tecnico, rappresentante, commerciale, capo tecnico: nessun riquadro (chi apre la
//    fattura) e gli importi fiscali della fattura negati anche dalla console (RLS: null o nessuna riga).
// 3. senza i campi fiscali del database (F237_SENZA=1, campi_fiscali_fatture_attivi risposta 404 simulata): nessun
//    riquadro, nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia f237_...> F237_DOWNLOAD=<cartella> node avviso-regime-iva.spec.js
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
const CARTELLA_OUT = CONF.F237_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f237');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F23.7';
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
    // prova «senza i campi fiscali del database»: la funzione che lo dice risponde come se mancasse
    if (stato.senza308 && p === '/rest/v1/rpc/campi_fiscali_fatture_attivi') return json(404, { code: 'PGRST202', message: 'Could not find the function (prova F23.7)' });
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

async function apriSito(browser, url, senza308) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false, rpc: [], accetta: [], senza308: !!senza308 };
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





async function sessioneCome(browser, url, u, largo, senza308) {
  const s = await apriSito(browser, url, senza308);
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
function psqlAdmin(sql, file) {
  const args = ['exec', '-i', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', CONF.SMOKE_DB_NAME, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At'];
  if (!file) args.push('-c', sql);
  const r = spawnSync(process.env.DOCKER || 'docker', args,
    { encoding: 'utf8', input: file ? fs.readFileSync(file, 'utf8') : undefined, env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}
const NUMERI = {};   // nome della scheda di prova -> { id, numero }
const ATTESI = {
  rc_ordinario: /inversione contabile N6\.7[^]*reverse charge non c'è/,
  rc_privato: /inversione contabile N6\.3[^]*privato/,
  rc_con_iva: /reverse charge N6\.7[^]*la fattura ha l'IVA/,
  rc_giusto: null,
  split_no: /Il cliente è in split payment/,
  split_si: /La fattura è in split payment[^]*non c'è/,
  condo_senza: /condominio sostituto d'imposta[^]*senza ritenuta[^]*non è sicuro/,
  condo_rit: /ritenuta del condominio[^]*non è segnato condominio/,
  procedura: /in procedura concorsuale/,
  regolare: null
};

(async () => {
  const CARTELLA_DL = path.join(CARTELLA_OUT, 'download');
  fs.mkdirSync(CARTELLA_DL, { recursive: true });
  if (!/^f237_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f237_...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  if (psql("select count(*) from pg_proc where proname = 'campi_fiscali_fatture_attivi'") !== '1') fermati('la copia non ha i campi fiscali delle fatture (sql/308)');
  if (psql("select count(*) from pg_class where relname = 'f237_schede'") === '0') psqlAdmin(null, path.join(TEST, 'avviso-regime-iva-dati.sql'));
  psql("select s.nome || '|' || f.id || '|' || coalesce(f.numero, '') from public.f237_schede s join public.fatture f on f.scheda_lavoro_id = s.scheda").split('\n').forEach(r => {
    const [nome, id, numero] = r.split('|');
    NUMERI[nome] = { id, numero };
  });
  const impronta = () => psql("select md5(string_agg(f.id || f.stato || f.totale || coalesce(f.totale_iva, 0) || coalesce(f.split_payment, false) || coalesce(f.ritenuta_importo, 0) || " +
    "(select coalesce(string_agg(r.descrizione || r.totale_riga || coalesce(r.natura_iva, ''), ',' order by r.ordine_riga), '') from public.fatture_righe r where r.fattura_id = f.id), ';' order by f.id)) " +
    "from public.fatture f join public.f237_schede s on s.scheda = f.scheda_lavoro_id where s.nome <> 'bozza'");
  const improntaPrima = impronta();
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), tit = primo('titolare');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const testoAvviso = s => s.page.evaluate(() => { const b = document.getElementById('mfat-regime'); return b ? b.innerText.trim() : ''; });
  const apri = async (s, nome) => { await s.page.evaluate(id => apriFattura(id), NUMERI[nome].id); await attendiQuiete(s.stato, 1500); return testoAvviso(s); };
  const controllaEmesse = async (s, chi) => {
    for (const nome of Object.keys(ATTESI)) {
      const t = await apri(s, nome);
      const re = ATTESI[nome];
      if (re === null) { if (t) KO(chi + ', ' + nome + ': avviso non atteso «' + t.slice(0, 200) + '»'); else ok(chi + ': fattura ' + NUMERI[nome].numero + ' (' + nome + ') in regola, nessun avviso'); }
      else if (!/Regime IVA da controllare/.test(t) || !re.test(t)) KO(chi + ', ' + nome + ': avviso mancante o diverso «' + t.slice(0, 300) + '»');
      else {
        ok(chi + ': fattura ' + NUMERI[nome].numero + ' (' + nome + ') «' + (t.split('\n').find(x => re.test(x)) || t).slice(0, 170) + '»');
        if (nome === 'rc_ordinario' && chi === 'segreteria') { const el = await s.page.$('#m-fattura .modal'); if (el) await el.screenshot({ path: path.join(CARTELLA_OUT, 'emessa-rc-ordinario.png') }); }
      }
      await s.page.evaluate(() => closeM('m-fattura'));
    }
  };
  try {
    // ── 1. Segreteria ──
    const s = await sessioneCome(browser, url, seg, LARGHEZZA);
    sessioni.push(s);
    await s.page.evaluate(() => gotoPage('fatture'));
    await attendiQuiete(s.stato, 2000);
    await controllaEmesse(s, 'segreteria');
    // bozza del cliente ordinario
    let t = await apri(s, 'bozza');
    const modificabile = await s.page.evaluate(() => !!(fatBozza && fatBozza.modificabile));
    if (!modificabile) KO('bozza non modificabile per la segreteria');
    if (t) KO('bozza in regola con un avviso: ' + t.slice(0, 200)); else ok('bozza del cliente ordinario con IVA normale: nessun avviso');
    await s.page.evaluate(() => { const c = document.getElementById('mfat-split'); c.checked = true; c.dispatchEvent(new Event('change')); });
    t = await testoAvviso(s);
    if (!/La fattura è in split payment/.test(t)) KO('bozza: spunta Split payment senza avviso: ' + t); else ok('bozza: spunta «Split payment» → «' + t.split('\n').find(x => /split payment/.test(x)).slice(0, 120) + '»');
    await s.page.evaluate(() => { const c = document.getElementById('mfat-split'); c.checked = false; c.dispatchEvent(new Event('change')); });
    t = await testoAvviso(s);
    if (t) KO('bozza: tolta la spunta l\'avviso resta: ' + t); else ok('bozza: tolta la spunta l\'avviso sparisce');
    await s.page.evaluate(() => { const x = document.getElementById('mfat-cf-inversione'); x.value = 'N6.7'; x.dispatchEvent(new Event('change')); });
    await attendiQuiete(s.stato, 500);
    t = await testoAvviso(s);
    if (!ATTESI.rc_ordinario.test(t)) KO('bozza: N6.7 per il cliente ordinario senza avviso: ' + t); else ok('bozza: «IVA delle righe» N6.7 → avviso dell\'inversione contabile per il cliente ordinario');
    { const el = await s.page.$('#m-fattura .modal'); if (el) await el.screenshot({ path: path.join(CARTELLA_OUT, 'bozza-n67-ordinario.png') }); }
    // il salvataggio non è bloccato
    await s.page.evaluate(() => salvaBozzaFattura());
    await attendiQuiete(s.stato, 2000);
    const natura = psql("select string_agg(distinct coalesce(natura_iva, '-'), ',') from public.fatture_righe where fattura_id = '" + NUMERI.bozza.id + "'");
    if (natura !== 'N6.7') KO('bozza con N6.7 non salvata: ' + natura); else ok('bozza salvata con l\'avviso (non blocca): righe in N6.7');
    t = await apri(s, 'bozza');
    if (!ATTESI.rc_ordinario.test(t)) KO('bozza riaperta senza avviso: ' + t); else ok('bozza riaperta: avviso presente');
    // finestra di emissione: riga gialla, poi chiusa senza emettere
    await s.page.evaluate(() => apriEmissioneDaBozza());
    await attendiQuiete(s.stato, 2000);
    const riga = await s.page.evaluate(() => { const d = document.querySelector('#mef-dati .mef-regime'); return d ? d.innerText : ''; });
    if (!/1 avviso nella bozza/.test(riga)) KO('finestra di emissione senza la riga dell\'avviso: ' + riga); else ok('finestra «Emetti fattura»: «' + riga.slice(0, 120) + '»');
    { const el = await s.page.$('#m-emetti-fattura .modal'); if (el) await el.screenshot({ path: path.join(CARTELLA_OUT, 'emissione-avviso.png') }); }
    await s.page.evaluate(() => { closeM('m-emetti-fattura'); });
    const stato = psql("select stato from public.fatture where id = '" + NUMERI.bozza.id + "'");
    if (stato !== 'bozza') KO('la bozza è stata emessa: ' + stato);
    // bozza rimessa com'era (IVA normale) dalla maschera
    await apri(s, 'bozza');
    await s.page.evaluate(() => { const x = document.getElementById('mfat-cf-inversione'); x.value = ''; x.dispatchEvent(new Event('change')); });
    await s.page.evaluate(() => salvaBozzaFattura());
    await attendiQuiete(s.stato, 2000);
    if (psql("select count(*) from public.fatture_righe where fattura_id = '" + NUMERI.bozza.id + "' and natura_iva is not null") !== '0') KO('bozza non rimessa con IVA normale');
    await s.page.evaluate(() => closeM('m-fattura'));
    await chiudi(s);

    // ── 2. Titolare e ruoli non ammessi ──
    const st = await sessioneCome(browser, url, tit, LARGHEZZA);
    sessioni.push(st);
    await controllaEmesse(st, 'titolare');
    await chiudi(st);
    for (const u of ['tecnico', 'rappresentante', 'commerciale', 'capo_tecnico', 'contabile'].map(primo).filter(Boolean)) {
      const x = await sessioneCome(browser, url, u, LARGHEZZA);
      sessioni.push(x);
      const t2 = await apri(x, 'rc_ordinario');
      if (t2) KO(u.ruolo + ': vede l\'avviso «' + t2.slice(0, 120) + '»'); else ok(u.ruolo + ': nessun avviso del regime IVA');
      const c = await daConsole(x, "const r = await db.rpc('fattura_importi_fiscali', { p_fattura_id: '" + NUMERI.rc_ordinario.id + "' }); return r.error ? 'errore ' + r.error.code : (r.data ? 'importi letti' : 'null');");
      ok(u.ruolo + ' da console, importi fiscali della fattura: ' + c + (c === 'importi letti' ? ' (legge le fatture per le sue regole di oggi, nessun avviso)' : ' (negato dal database)'));
      if (u.ruolo === 'tecnico' && c === 'importi letti') KO('tecnico: importi fiscali letti dalla console');
      await chiudi(x);
    }

    // ── 3. Senza i campi fiscali del database ──
    const sz = await sessioneCome(browser, url, seg, LARGHEZZA, true);
    sessioni.push(sz);
    const t3 = await apri(sz, 'rc_ordinario');
    if (t3) KO('senza i campi fiscali: avviso presente'); else ok('senza i campi fiscali del database: nessun avviso, fattura come prima');
    const t4 = await apri(sz, 'bozza');
    if (t4) KO('senza i campi fiscali: avviso nella bozza'); else ok('senza i campi fiscali del database: bozza come prima');
    await chiudi(sz);

    sessioni.forEach(x => {
      x.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      x.stato.rete.filter(r => !rpcAttivaMancante(r)
        && !(/\/rpc\/emetti_nota_credito_parziale$/.test(r.dove) && /Fattura non trovata|non consentita per il ruolo/.test(r.msg))   // js/52: domanda «c'è la nota parziale?» (di oggi, non di F23.7)
      ).forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
      x.stato.console.filter(t => !/404|403|Failed/.test(t)).forEach(t => KO('console: ' + t));
      if (x.stato.bloccate.length) ok('richieste esterne bloccate: ' + [...new Set(x.stato.bloccate)].join(', '));
    });
    if (impronta() !== improntaPrima) KO('fatture emesse cambiate dalla prova'); else ok('fatture emesse identiche prima e dopo (importi, righe, split, ritenuta)');
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const x of sessioni) await chiudi(x);
    await browser.close();
    srv.close();
  }
  righe.forEach(r => console.log('ok: ' + r));
  console.log('Schermate e file: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
