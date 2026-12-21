#!/usr/bin/env node
// F22.1 stato 'da riprogrammare' (sql/357 + js/11, js/46), Chrome headless, SOLO DATABASE LOCALE.
// Il tecnico (390 px) non completa un intervento con l'appuntamento fissato: motivo «Cliente assente» dalla
// lista; l'intervento torna da pianificare con il motivo; il capo tecnico lo vede con il motivo e il
// contatore; il titolare decide l'uscita a vuoto (80 €); da console tecnico e capo tecnico rifiutati.
// Con RIPROG_SENZA=1 (database SENZA sql/357): stesso giro, solo il testo del motivo, nessun errore.
// Uso: cd test && node stato-riprogrammare.spec.js   (uscita 0 = TUTTO OK)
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
const CARTELLA_OUT = CONF.RIPROG_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-stato-riprogrammare');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F22.1';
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





async function apriCommessa(s, id) {
  await s.page.evaluate(async x => { await openCommessaDetail(x); }, id);
  await attendiQuiete(s.stato, 3000);
}

const SENZA = CONF.RIPROG_SENZA === '1';
(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const c357 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'schede_lavoro' and column_name = 'motivo_codice'");
  if (SENZA && c357 !== '0') fermati('RIPROG_SENZA=1 ma sql/357 è nel database');
  if (!SENZA && c357 !== '1') fermati('sql/357 non eseguito nel database locale');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), ct = primo('capo_tecnico'), tec = primo('tecnico');
  const cli = psql("select id from public.clienti where eliminato_il is null order by creato_il limit 1");
  // Intervento di manutenzione di oggi con l'appuntamento fissato dalla segreteria (scritto come amministratore)
  const odl = psql("set session_replication_role = replica; insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, stato, note_per_tecnico, appuntamento_richiesto, appuntamento_giorno, appuntamento_ora, appuntamento_contatto, appuntamento_fissato_il, appuntamento_fissato_da_nome) values (" + q(cli) + ", 'ordinario_programmato', " + q(tec.id) + ", current_date, 'pianificato', 'PROVA F22.1', true, current_date, '09:00', 'Sig. Rossi', now(), 'Segreteria di prova') returning id").split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    // 1. Tecnico a 390 px: Esegui intervento, «Non ho potuto completare», motivo dalla lista
    let s = await sessioneCome(browser, url, tec, 390); sessioni.push(s);
    await s.page.evaluate(() => gotoPage('tecnico'));
    await attendiQuiete(s.stato, 1500);
    await s.page.evaluate(async id => { await disegnaTendinaInterventiTecnico(); ge('tc-odl').value = id; await preloadFromOdl(); }, odl);
    await attendiQuiete(s.stato, 1500);
    const scelto = await s.page.evaluate(() => v('tc-odl'));
    if (scelto !== odl) KO('tecnico: l\'intervento con appuntamento non è nella tendina');
    await s.page.evaluate(() => { tnext(0); });
    await attendi(300);
    await s.page.evaluate(() => { ge('tc-impossibilitato').checked = true; toggleImpossibilitato(); });
    // senza motivo non va avanti (come prima)
    const passoPrima = await s.page.evaluate(() => { tnext(1); return ge('ts1').classList.contains('on'); });
    if (!passoPrima) KO('tecnico: è andato avanti senza motivo');
    const opzioni = await s.page.evaluate(() => Array.from(ge('tc-imp-codice').options).map(o => o.value).filter(Boolean).join(','));
    if (opzioni !== 'cliente_assente,sede_chiusa,accesso_negato,meteo,mezzo_guasto,materiale_mancante,tempo_insufficiente,tecnico_malato,altro') KO('lista dei motivi: ' + opzioni);
    else righe.push('tecnico (390 px): lista dei 9 motivi (cliente assente … altro); senza motivo non va avanti');
    // «Altro» senza testo: non va avanti
    const altro = await s.page.evaluate(() => { ge('tc-imp-codice').value = 'altro'; aggiornaMotivoImpossibilitato(); tnext(1); return ge('ts1').classList.contains('on') && /Scrivi il motivo/.test(ge('tc-imp-motivo-lbl').textContent); });
    if (!altro) KO('«Altro» senza testo accettato');
    await s.page.evaluate(() => { ge('tc-imp-codice').value = 'cliente_assente'; aggiornaMotivoImpossibilitato(); ge('tc-imp-motivo').value = 'Citofonato alle 9:10, nessuno risponde'; });
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'tecnico-motivo-390.png') });
    await s.page.evaluate(() => tnext(1));
    await attendi(300);
    await s.page.evaluate(() => salvaInt());
    await attendiQuiete(s.stato, 2500);
    const r = psql("select o.stato || '|' || coalesce(o.data_pianificata::text, 'senza data') || '|' || s.motivo_impossibilitato" + (SENZA ? '' : " || '|' || coalesce(s.motivo_codice, '-') || '|' || coalesce(s.uscita_vuoto, '-')") + " from public.ordini_lavoro o join public.schede_lavoro s on s.odl_id = o.id where o.id = " + q(odl));
    const atteso = 'da_pianificare|senza data|Cliente assente — Citofonato alle 9:10, nessuno risponde' + (SENZA ? '' : '|cliente_assente|da_decidere');
    if (r !== atteso) KO('salvataggio del tecnico: ' + r); else righe.push('tecnico: salvato, l\'intervento torna da pianificare senza data con «Cliente assente — Citofonato…»' + (SENZA ? ' (senza sql/357: solo il testo)' : '; il database propone l\'uscita a vuoto'));
    await chiudi(s);
    // 2. Capo tecnico: il motivo nella lista Da pianificare e il contatore
    s = await sessioneCome(browser, url, ct, 1280); sessioni.push(s);
    await attendiQuiete(s.stato, 3000);
    let t = await s.page.evaluate(() => (ge('ct-list-content') || {}).innerText || '');
    if (!/Da riprogrammare/.test(t) || !/Cliente assente — Citofonato/.test(t)) KO('capo tecnico: motivo non visibile in Da pianificare: ' + t.slice(0, 200));
    else righe.push('capo tecnico: in «📋 Da pianificare» la card «↻ Da riprogrammare» con «Cliente assente — Citofonato…»');
    t = await s.page.evaluate(() => document.body.innerText);
    if (!SENZA) {
      if (!/ultimi 7 giorni: \d+ \(.*Cliente assente \d+/.test(t)) KO('capo tecnico: manca il contatore in Cosa tocca a me'); else righe.push('capo tecnico: in Cosa tocca a me «… · ultimi 7 giorni: N (Cliente assente …)»');
    } else if (/ultimi 7 giorni/.test(t)) KO('senza sql/357 il contatore non deve comparire');
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'capo-tecnico.png') });
    await chiudi(s);
    // 3. Titolare: riga in Cosa tocca a me e decisione
    s = await sessioneCome(browser, url, tit, 1280); sessioni.push(s);
    await attendiQuiete(s.stato, 3000);
    t = await s.page.evaluate(() => document.body.innerText);
    const scheda = SENZA ? null : psql("select id from public.schede_lavoro where odl_id = " + q(odl));
    if (SENZA) {
      if (/Interventi a vuoto/.test(t)) KO('senza sql/357 la riga del titolare non deve comparire'); else righe.push('titolare senza sql/357: nessuna riga «Interventi a vuoto»');
    } else {
      if (!/Interventi a vuoto \(cliente assente all'appuntamento\)/.test(t)) KO('titolare: manca la riga in Cosa tocca a me'); else righe.push('titolare: «💶 Interventi a vuoto (cliente assente all\'appuntamento): decidere l\'addebito» in Cosa tocca a me');
      await s.page.evaluate(() => vaiToccaAMe('uscite-vuoto-interventi'));
      await attendiQuiete(s.stato, 2000);
      t = await s.page.evaluate(() => (ge('m-uscite-vuoto') || {}).innerText || '');
      if (!/Cliente assente — Citofonato/.test(t) || !/Interventi non completati negli ultimi 7 giorni/.test(t)) KO('finestra del titolare: ' + t.slice(0, 300));
      await s.page.evaluate(id => { ge('usv-imp-' + id).value = '80'; ge('usv-nota-' + id).value = 'Appuntamento confermato al telefono'; }, scheda);
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-uscite.png') });
      await s.page.evaluate(id => decidiUscitaAVuoto(id, 'addebitare'), scheda);
      await attendiQuiete(s.stato, 2000);
      t = await s.page.evaluate(() => (ge('usv-lista') || {}).innerText || '');
      const d = psql("select uscita_vuoto || '|' || uscita_vuoto_importo from public.schede_lavoro where id = " + q(scheda));
      if (d !== 'addebitare|80.00' || !/da addebitare 80,00/.test(t)) KO('decisione del titolare: ' + d + ' ' + t.slice(0, 200)); else righe.push('titolare: «💶 Addebita al cliente» 80 €, nell\'elenco «da addebitare 80,00 €»');
      // 4. Console: tecnico e capo tecnico rifiutati dal database
      for (const [u, nome] of [[tec, 'tecnico'], [ct, 'capo tecnico']]) {
        try { await rest('/rpc/decidi_uscita_a_vuoto', tokenDi(u), { metodo: 'POST', corpo: { p_scheda_id: scheda, p_decisione: 'non_addebitare' } }); KO(nome + ': ha deciso l\'addebito da console'); }
        catch (e) { righe.push('console del ' + nome + ': decidi_uscita_a_vuoto rifiutata (' + e.message.slice(0, 60) + ')'); }
      }
      try { await rest('/schede_lavoro?id=eq.' + scheda, tokenDi(tec), { metodo: 'PATCH', corpo: { uscita_vuoto: 'non_addebitare' }, headers: { Prefer: 'return=representation' } }); KO('tecnico: update diretto dell\'addebito passato'); }
      catch (e) { righe.push('console del tecnico: update diretto di uscita_vuoto rifiutato (' + e.message.slice(0, 60) + ')'); }
      try { await rest('/rpc/riprogrammati_conteggio', tokenDi(tec), { metodo: 'POST', corpo: { p_dal: '2026-01-01', p_al: '2026-12-31' } }); KO('tecnico: contatore letto da console'); }
      catch (e) { righe.push('console del tecnico: riprogrammati_conteggio rifiutato'); }
    }
    await chiudi(s);
    for (const x of sessioni) {
      if (x.stato.erroriJs.length) KO('errori JavaScript: ' + x.stato.erroriJs.join(' | '));
      if (x.stato.console.length) righe.push('(console: ' + x.stato.console.slice(0, 3).join(' | ') + ')');
      const rete = x.stato.rete.filter(r => !/_attiv[oie]$|stati_fornitore_controlli|elimina_richiesta_acquisto|emetti_nota_credito_parziale/.test(r.dove) && !/storage\.objects/.test(r.msg || '') && (r.status >= 500 || /does not exist|Could not find/i.test(r.msg)));
      if (rete.length) KO('errori del database: ' + rete.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
      const r400 = x.stato.rete.filter(r => /schede_lavoro|riprogramm|uscita/.test(r.dove) && !/riprogrammare_attivo/.test(r.dove));
      if (r400.length) KO('richieste rifiutate del sito: ' + r400.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    try {
      psql("set session_replication_role = replica; delete from public.schede_lavoro where odl_id = " + q(odl) + "; delete from public.ordini_lavoro_appuntamenti where odl_id = " + q(odl) + "; delete from public.ordini_lavoro where id = " + q(odl));
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log(r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
