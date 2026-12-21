#!/usr/bin/env node
// F22.8 reperibilità (js/05, js/42, js/43, js/58; sql/363). Chrome headless, SOLO DATABASE LOCALE (una copia:
// SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta, telefono, finestre nuove e richieste esterne bloccate
// (solo il sito locale e le librerie dei CDN).
// Il capo tecnico mette un tecnico di turno dal Calendario team (doppio tocco = un turno). Una chiamata delle 21:00 arriva
// al reperibile come avviso urgente (database); la segreteria legge nella richiesta delle 22:00 (sede a 30 km) l'uscita
// fuori orario proposta >= 1,5 x D della sede; il buono dell'intervento delle 21:30 riporta la maggiorazione e la bozza
// della fattura ha la riga. Il tecnico vede i suoi turni. Segreteria, tecnico e Acquisti rifiutati dal database (console).
// Con REP_SENZA=1 (database SENZA sql/363): niente turni né avviso; riga fuori orario, proposta e maggiorazione dall'ora,
// nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> [REP_SENZA=1] [REP_LARGO_CT=390] [REP_LARGO_SEG=1280] node reperibilita.spec.js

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
const CARTELLA_OUT = CONF.REP_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-reperibilita');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F22.8';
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
// chiamata al database dalla console del sito (come un utente che aggira i bottoni)
const daConsole = (s, codice) => s.page.evaluate(new Function('return (async () => {' + codice + '})()'));


const SENZA = CONF.REP_SENZA === '1';
const LARGO_CT = Number(CONF.REP_LARGO_CT || 390), LARGO_SEG = Number(CONF.REP_LARGO_SEG || 1280);
const euroDa = t => { const m = /€\s*([\d.]+,\d\d)/.exec(t || ''); return m ? Number(m[1].replace(/\./g, '').replace(',', '.')) : NaN; };
(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const c363 = psql("select count(*) from pg_class where oid = to_regclass('public.turni_reperibilita')");
  if (SENZA && c363 !== '0') fermati('REP_SENZA=1 ma sql/363 è nel database');
  if (!SENZA && c363 !== '1') fermati('sql/363 non eseguito nel database locale');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), ct = primo('capo_tecnico'), com = primo('commerciale'), tec = primo('tecnico');
  const R = 'set session_replication_role = replica; ';
  // Cliente senza contratto con una sede: km e minuti dalla base messi a 30 (rimessi alla fine)
  const sede = psql("select s.id || '|' || s.cliente_id || '|' || coalesce(s.km_base::text, '') || '|' || coalesce(s.durata_base_min::text, '') from public.sedi_cliente s join public.clienti c on c.id = s.cliente_id where c.eliminato_il is null and not exists (select 1 from public.clienti_periodicita p where p.cliente_id = c.id) order by c.creato_il, s.tipo limit 1").split('|');
  const [sedeId, cliId, kmPrima, durPrima] = sede;
  if (!sedeId) fermati('serve un cliente senza contratto con una sede');
  const haKm = psql("select count(*) from information_schema.columns where table_name = 'sedi_cliente' and column_name = 'km_base'") === '1';
  if (!haKm) fermati('serve sql/124 (km della sede) nel database di prova');
  psql(R + "update public.sedi_cliente set km_base = 30, durata_base_min = 30 where id = " + q(sedeId));
  const D = Number(psql("select public.calcola_uscita(" + q(sedeId) + "::uuid) ->> 'diritto_uscita'"));
  const oggi = psql("select (now() at time zone 'Europe/Rome')::date");
  const nuovaChiamata = (titolo, ora) => psql("insert into public.ticket_clienti (cliente_id, sede_id, tipo, titolo, stato, priorita, creato_il) values (" + q(cliId) + ", " + q(sedeId) +
    ", 'intervento', " + q(titolo) + ", 'aperto', 'normale', (" + q(oggi) + "::date + time " + q(ora) + ") at time zone 'Europe/Rome') returning id").match(/[0-9a-f-]{36}/)[0];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  let schedaId = null, odlId = null, schedaProg = null, odlProg = null;
  const testoDi = (s, id) => s.page.evaluate(x => (document.getElementById(x) || {}).innerText || '', id);
  try {
    // ── Capo tecnico: turno dal Calendario team ──────────────────────
    const sCt = await sessioneCome(browser, url, ct, LARGO_CT); sessioni.push(sCt);
    await sCt.page.evaluate(() => gotoPage('calendario-team'));
    await attendiQuiete(sCt.stato, 1800);
    const bottone = await sCt.page.evaluate(() => { const b = document.getElementById('cteam-reperibilita-btn'); return !!b && b.style.display !== 'none'; });
    if (SENZA) {
      if (!bottone) ok('senza sql/363: nessun bottone «📟 Turno di reperibilità», calendario come prima'); else KO('senza sql/363: bottone dei turni presente');
    } else if (!bottone) KO('capo tecnico: manca «📟 Turno di reperibilità» nel Calendario team');
    else {
      await sCt.page.evaluate(() => document.getElementById('cteam-reperibilita-btn').click());
      await attendiQuiete(sCt.stato, 1500);
      await sCt.page.evaluate(id => { document.getElementById('rep-persona').value = id; }, tec.id);
      await sCt.page.evaluate(() => { [...document.querySelectorAll('#m-turno-reperibilita button')].find(b => /Stasera/.test(b.textContent)).click(); });
      await attendiQuiete(sCt.stato, 800);
      const dalAl = await sCt.page.evaluate(() => document.getElementById('rep-dal').value + '|' + document.getElementById('rep-al').value);
      await sCt.page.evaluate(() => { document.getElementById('rep-nota').value = 'PROVA F22.8 turno'; });
      await sCt.page.screenshot({ path: path.join(CARTELLA_OUT, 'capo-tecnico-turno-' + LARGO_CT + '.png') });
      await sCt.page.evaluate(() => { const b = document.getElementById('rep-salva'); b.click(); b.click(); });
      await attendiQuiete(sCt.stato, 2200);
      const n = Number(psql("select count(*) from public.turni_reperibilita where nota = 'PROVA F22.8 turno' and utente_id = " + q(tec.id)));
      if (n === 1 && /T17:00\|.*T08:00$/.test(dalAl)) ok('capo tecnico: «🌙 Stasera → domattina» (17:00 → 08:00) e «📟 Salva il turno» = un solo turno anche con doppio tocco');
      else KO('capo tecnico: turni salvati=' + n + ' dal/al=' + dalAl);
      const cal = await testoDi(sCt, 'cal-team-body');
      if (/Reperibilità in questo periodo/.test(cal) && /📟 Reperibile/.test(cal)) ok('capo tecnico: il turno è nel calendario («📟 Reperibile» nella riga del tecnico e riepilogo sopra)');
      else KO('capo tecnico: calendario senza il turno: ' + cal.slice(0, 300));
      await sCt.page.screenshot({ path: path.join(CARTELLA_OUT, 'capo-tecnico-calendario-' + LARGO_CT + '.png') });
      // secondo turno sovrapposto: conferma, Annulla = nessun turno
      await sCt.page.evaluate(() => document.getElementById('cteam-reperibilita-btn').click());
      await attendiQuiete(sCt.stato, 1500);
      await sCt.page.evaluate(id => { document.getElementById('rep-persona').value = id; }, ct.id);
      await sCt.page.evaluate(() => { [...document.querySelectorAll('#m-turno-reperibilita button')].find(b => /Stasera/.test(b.textContent)).click(); });
      await attendiQuiete(sCt.stato, 1200);
      sCt.stato.dialoghi = []; sCt.stato.rispondiNo = true;
      await sCt.page.evaluate(() => document.getElementById('rep-salva').click());
      await attendiQuiete(sCt.stato, 1500);
      sCt.stato.rispondiNo = false;
      const nTot = Number(psql("select count(*) from public.turni_reperibilita"));
      if (sCt.stato.dialoghi.some(d => /turno iniziato per ultimo/.test(d)) && nTot === 1) ok('capo tecnico: turno sovrapposto = solo conferma; con «Annulla» nessun turno nuovo');
      else KO('turno sovrapposto: dialoghi=' + JSON.stringify(sCt.stato.dialoghi) + ' turni=' + nTot);
      await sCt.page.evaluate(() => closeM('m-turno-reperibilita'));
    }
    // ── Chiamate fuori orario (come dal portale, alle 21:00 e alle 22:00) ──
    const idA = nuovaChiamata('PROVA F22.8 idrante che perde', '21:00');
    const idB = nuovaChiamata('PROVA F22.8 centrale in guasto', '22:00');
    if (!SENZA) {
      const rA = psql("select coalesce(fuori_orario, '') || '|' || coalesce(reperibile_id::text, '') from public.ticket_clienti where id = " + q(idA)).split('|');
      const avv = psql("select count(*) || '|' || bool_and(urgente) || '|' || coalesce(min(testo), '') from public.avvisi where tipo = 'chiamata_reperibile' and rif_id = " + q(idA) + " and destinatario_id = " + q(tec.id) + " and stato = 'aperto'").split('|');
      if (rA[0] && rA[1] === tec.id) ok('database: chiamata delle 21:00 fuori orario (' + rA[0] + '), reperibile = il tecnico del turno');
      else KO('database: chiamata delle 21:00: ' + rA.join('|'));
      if (avv[0] === '1' && ['t', 'true'].includes(avv[1]) && /Sei il reperibile del turno/.test(avv[2])) ok('database: avviso URGENTE «📟 Chiamata fuori orario» al reperibile: «' + avv[2].slice(0, 90) + '…»');
      else KO('avviso al reperibile: ' + avv.join('|'));
    }
    // ── Tecnico: i suoi turni e l'avviso ─────────────────────────────
    const sTec = await sessioneCome(browser, url, tec, 390); sessioni.push(sTec);
    await sTec.page.evaluate(() => gotoPage('calendario-tec'));
    await attendiQuiete(sTec.stato, 1800);
    const tTec = await sTec.page.evaluate(() => (document.getElementById('cal-tec-reperibilita') || {}).innerText || '');
    if (SENZA ? !tTec : /I tuoi turni di reperibilità del mese/.test(tTec)) ok('tecnico: ' + (SENZA ? 'senza sql/363 nessun riquadro dei turni' : '«📟 I tuoi turni di reperibilità del mese» nel suo calendario'));
    else KO('tecnico: riquadro turni: ' + tTec.slice(0, 200));
    if (!SENZA) {
      await sTec.page.evaluate(async () => { await apriAvvisi(); });
      await attendiQuiete(sTec.stato, 1500);
      const tAvv = await testoDi(sTec, 'm-avvisi');
      if (/Chiamata fuori orario/.test(tAvv) && /PROVA F22\.8 idrante/.test(tAvv)) ok('tecnico: l\'avviso «📟 Chiamata fuori orario» è nella sua campanella');
      else KO('tecnico: campanella: ' + tAvv.slice(0, 300));
      await sTec.page.screenshot({ path: path.join(CARTELLA_OUT, 'tecnico-avviso-390.png') });
      await sTec.page.evaluate(() => closeM('m-avvisi'));
    }
    // ── Segreteria: richiesta delle 22:00, sede a 30 km ──────────────
    const sSeg = await sessioneCome(browser, url, seg, LARGO_SEG); sessioni.push(sSeg);
    await sSeg.page.evaluate(async x => { await apriTicket(x); }, idB);
    await attendiQuiete(sSeg.stato, 1800);
    let t = await testoDi(sSeg, 'm-ticket-body');
    const prezzo = euroDa((/Uscita fuori orario proposta:[^\n]*/.exec(t) || [''])[0]);
    if (/Chiamata fuori orario/.test(t) && prezzo >= 1.5 * D - 0.001 && D > 0) ok('segreteria: richiesta delle 22:00, sede a 30 km: uscita fuori orario proposta ' + prezzo + ' € >= 1,5 × D (D della sede ' + D + ' €)');
    else KO('segreteria: proposta prezzo=' + prezzo + ' D=' + D + ' testo: ' + t.slice(0, 500));
    if (SENZA ? !/Reperibile del turno/.test(t) : new RegExp('Reperibile del turno: ' + tec.nome).test(t)) ok('segreteria: ' + (SENZA ? 'senza sql/363 nessuna riga del reperibile' : 'nella richiesta «📟 Reperibile del turno: ' + tec.nome + ' …»'));
    else KO('segreteria: riga del reperibile: ' + t.slice(0, 400));
    await sSeg.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-chiamata-' + LARGO_SEG + (SENZA ? '-senza' : '') + '.png') });
    await sSeg.page.evaluate(() => closeM('m-ticket'));
    // ── Intervento delle 21:30 sulla chiamata A e buono ──────────────
    odlId = psql(R + "insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, sede_id, stato, note_per_tecnico) values (" + q(cliId) + ", 'ordinario_chiamata', " + q(tec.id) + ", " + q(oggi) + ", " + q(sedeId) + ", 'completato', 'PROVA F22.8 intervento') returning id").match(/[0-9a-f-]{36}/)[0];
    psql("update public.ticket_clienti set odl_id = " + q(odlId) + ", stato = 'in_lavorazione' where id = " + q(idA));
    if (!SENZA) {
      const chiuso = psql("select count(*) from public.avvisi where tipo = 'chiamata_reperibile' and rif_id = " + q(idA) + " and stato = 'fatto' and esito = 'Intervento pianificato'");
      if (chiuso === '1') ok('database: con l\'intervento collegato l\'avviso del reperibile si chiude da solo'); else KO('avviso non chiuso: ' + chiuso);
    }
    schedaId = psql(R + "insert into public.schede_lavoro (odl_id, tecnico_id, cliente_id, data_intervento, ora_inizio, ora_fine, ore_lavorate, lavori_eseguiti, stato) values (" + q(odlId) + ", " + q(tec.id) + ", " + q(cliId) + ", " + q(oggi) + ", '21:30', '23:30', 2, 'PROVA F22.8 sostituita la guarnizione dell''idrante', 'approvata') returning id").match(/[0-9a-f-]{36}/)[0];
    await sSeg.page.evaluate(async x => { await openScheda(x); }, schedaId);
    await attendiQuiete(sSeg.stato, 2500);
    t = await testoDi(sSeg, 'ms-buono');
    const magg = euroDa((/Maggiorazione: [^\n]*/.exec(t) || [''])[0]);
    const uscita = euroDa((/uscita fuori orario [^\n]*/.exec(t) || [''])[0].replace(/^[^€]*€/, '€'));
    if (/Intervento fuori orario/.test(t) && magg > 0 && magg >= 0.5 * D - 0.001) ok('segreteria: il buono riporta la maggiorazione fuori orario (' + magg + ' €; uscita fuori orario >= D × 1,5)');
    else KO('buono: maggiorazione=' + magg + ' D=' + D + ' testo: ' + t.slice(0, 600));
    if (/Intervento fuori orario \([^)]*\): maggiorazione da fatturare/.test(t)) ok('segreteria: «Intervento fuori orario: maggiorazione da fatturare» nei lavori fuori contratto');
    else KO('buono: manca la riga nei lavori fuori contratto');
    await sSeg.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-buono-' + LARGO_SEG + (SENZA ? '-senza' : '') + '.png') });
    await sSeg.page.evaluate(async x => { closeM('m-scheda'); await apriBozzaDaScheda(x); }, schedaId);
    await attendiQuiete(sSeg.stato, 2500);
    const riga = await sSeg.page.evaluate(() => (typeof fatBozza !== 'undefined' && fatBozza && fatBozza.righe || []).filter(r => /Maggiorazione intervento fuori orario/.test(r.descrizione)).map(r => r.incl + '|' + r.prezzo_unitario));
    if (riga.length === 1 && riga[0] === 'true|' + magg) ok('segreteria: intervento su chiamata: nella bozza della fattura la riga «Maggiorazione intervento fuori orario» (' + magg + ' €, SPUNTATA, da cambiare o togliere)');
    else KO('bozza: righe maggiorazione=' + JSON.stringify(riga));
    await sSeg.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-bozza-' + LARGO_SEG + '.png') });
    await sSeg.page.evaluate(() => closeM('m-fattura'));
    // Manutenzione ordinaria programmata con l'ora di inizio 07:40 (riempita all'apertura dell'app): solo avviso, riga NON spuntata
    odlProg = psql(R + "insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, sede_id, stato, note_per_tecnico) values (" + q(cliId) + ", 'ordinario_programmato', " + q(tec.id) + ", " + q(oggi) + ", " + q(sedeId) + ", 'completato', 'PROVA F22.8 programmata') returning id").match(/[0-9a-f-]{36}/)[0];
    schedaProg = psql(R + "insert into public.schede_lavoro (odl_id, tecnico_id, cliente_id, data_intervento, ora_inizio, ora_fine, ore_lavorate, lavori_eseguiti, stato) values (" + q(odlProg) + ", " + q(tec.id) + ", " + q(cliId) + ", " + q(oggi) + ", '07:40', '09:00', 1.3, 'PROVA F22.8 manutenzione programmata', 'approvata') returning id").match(/[0-9a-f-]{36}/)[0];
    await sSeg.page.evaluate(async x => { await openScheda(x); }, schedaProg);
    await attendiQuiete(sSeg.stato, 2500);
    t = await testoDi(sSeg, 'ms-buono');
    if (/non è su chiamata/.test(t) && /Ora di inizio fuori orario/.test(t) && !/maggiorazione da fatturare/.test(t)) ok('segreteria: buono di una manutenzione programmata iniziata alle 07:40 = solo avviso, niente «maggiorazione da fatturare»');
    else KO('buono programmata: ' + t.slice(0, 600));
    await sSeg.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-buono-programmata-' + LARGO_SEG + (SENZA ? '-senza' : '') + '.png') });
    await sSeg.page.evaluate(async x => { closeM('m-scheda'); await apriBozzaDaScheda(x); }, schedaProg);
    await attendiQuiete(sSeg.stato, 2500);
    const rigaProg = await sSeg.page.evaluate(() => (typeof fatBozza !== 'undefined' && fatBozza && fatBozza.righe || []).filter(r => /Maggiorazione intervento fuori orario/.test(r.descrizione)).map(r => r.incl + '|' + /Spunta la riga se/.test(r.nota || '')));
    if (rigaProg.length === 1 && rigaProg[0] === 'false|true') ok('segreteria: bozza della manutenzione programmata delle 07:40: riga della maggiorazione presente ma NON spuntata («Spunta la riga se l\'intervento era fuori orario su chiamata»)');
    else KO('bozza programmata: ' + JSON.stringify(rigaProg));
    await sSeg.page.evaluate(() => closeM('m-fattura'));
    // Capo tecnico: niente euro nel buono
    await sCt.page.evaluate(async x => { await openScheda(x); }, schedaId);
    await attendiQuiete(sCt.stato, 2500);
    t = await testoDi(sCt, 'ms-buono');
    if (/Intervento fuori orario/.test(t) && /Maggiorazione fuori orario da fatturare/.test(t) && !/€/.test((/Intervento fuori orario[\s\S]*?Lavori fuori contratto/.exec(t) || [''])[0])) ok('capo tecnico: nel buono «🌙 Intervento fuori orario», maggiorazione da fatturare senza euro');
    else KO('capo tecnico: buono: ' + t.slice(0, 400));
    await sCt.page.evaluate(() => closeM('m-scheda'));
    // ── Console: ruoli non ammessi ───────────────────────────────────
    if (!SENZA) {
      const corpo = { utente_id: tec.id, dal: new Date().toISOString(), al: new Date(Date.now() + 3600000).toISOString(), nota: 'PROVA F22.8 console' };
      for (const [u, nome] of [[seg, 'segreteria'], [tec, 'tecnico'], [com, 'Acquisti (commerciale)']]) {
        try { await rest('/turni_reperibilita', tokenDi(u), { metodo: 'POST', corpo }); KO(nome + ': turno scritto da console'); }
        catch (e) { ok('console di ' + nome + ': turno rifiutato dal database (' + e.message.slice(0, 80) + ')'); }
      }
      const letti = await rest('/turni_reperibilita?select=id', tokenDi(com));
      if (letti.length === 0) ok('console di Acquisti: nessun turno letto (RLS)'); else KO('Acquisti legge ' + letti.length + ' turni');
      try { await rest('/ticket_clienti?id=eq.' + idA, tokenDi(seg), { metodo: 'PATCH', corpo: { reperibile_id: seg.id, fuori_orario: 'festivo' } }); } catch (e) { /* va bene anche il rifiuto */ }
      const dopo = psql("select coalesce(fuori_orario, '') || '|' || coalesce(reperibile_id::text, '') from public.ticket_clienti where id = " + q(idA)).split('|');
      if (dopo[1] === tec.id && dopo[0] !== 'festivo') ok('console della segreteria: reperibile e fascia della chiamata non si cambiano a mano'); else KO('reperibile cambiato a mano: ' + dopo.join('|'));
      // Capo tecnico toglie il turno
      const idTurno = psql("select id from public.turni_reperibilita where nota = 'PROVA F22.8 turno'");
      await sCt.page.evaluate(async x => { await apriTurnoReperibilita(x); }, idTurno);
      await attendiQuiete(sCt.stato, 1500);
      await sCt.page.evaluate(() => { const b = document.getElementById('rep-togli'); b.click(); b.click(); });
      await attendiQuiete(sCt.stato, 1800);
      if (psql("select count(*) from public.turni_reperibilita where id = " + q(idTurno)) === '0') ok('capo tecnico: «🗑️ Togli il turno» (doppio tocco senza errori)'); else KO('turno non tolto');
    }
    // ── Errori ───────────────────────────────────────────────────────
    sessioni.forEach((s, i) => {
      if (s.stato.erroriJs.length) KO('errori JavaScript (sessione ' + i + '): ' + s.stato.erroriJs.join(' | '));
      // /impianti: relazione dei presidi sostituiti (js/51) che il PostgREST locale non risolve, come in fatture-segreteria.spec.js
      const rete = s.stato.rete.filter(r => !rpcAttivaMancante(r) && !/storage\.objects/.test(r.msg || '') && !(/^\/impianti$/.test(r.dove) && /relationship between 'impianti' and 'impianti'/.test(r.msg)));
      if (rete.length) KO('errori di rete (sessione ' + i + '): ' + JSON.stringify(rete.slice(0, 6)));
      if (s.stato.bloccate.length) ok('richieste esterne bloccate (sessione ' + i + '): ' + [...new Set(s.stato.bloccate)].join(', '));
    });
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | '));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      if (schedaId) psql(R + "delete from public.schede_lavoro where id = " + q(schedaId));
      if (schedaProg) psql(R + "delete from public.schede_lavoro where id = " + q(schedaProg));
      if (odlProg) psql(R + "delete from public.ordini_lavoro where id = " + q(odlProg));
      psql(R + "delete from public.avvisi where rif_id in (select id::text from public.ticket_clienti where titolo like 'PROVA F22.8%')");
      psql(R + "delete from public.ticket_clienti where titolo like 'PROVA F22.8%'");
      if (odlId) psql(R + "delete from public.ordini_lavoro where id = " + q(odlId));
      if (!SENZA) psql(R + "delete from public.turni_reperibilita where nota like 'PROVA F22.8%'");
      psql(R + "update public.sedi_cliente set km_base = " + (kmPrima ? q(kmPrima) : 'null') + ", durata_base_min = " + (durPrima ? q(durPrima) : 'null') + " where id = " + q(sedeId));
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('ok  ' + r));
  fallimenti.forEach(r => console.log('FALLITO ' + r));
  console.log('Schermate: ' + CARTELLA_OUT);
  console.log(fallimenti.length ? 'FALLITO: ' + fallimenti.length : 'TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
