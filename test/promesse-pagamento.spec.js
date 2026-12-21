#!/usr/bin/env node
// Promessa di pagamento sulle rate delle fatture emesse (sql/272 + js/98), Chrome headless, SOLO
// DATABASE LOCALE. La segreteria (390 px) apre la fattura emessa, scrive "entro il" e la nota, la cambia;
// la vede in Scadenze e incassi; il contabile la legge senza bottone; il capo tecnico da console no.
// Uso: cd test && node promesse-pagamento.spec.js   (uscita 0 = TUTTO OK)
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
const CARTELLA_OUT = CONF.PROM_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-promesse-pagamento');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA PROM';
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
function psql(sql, utente) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', utente || 'postgres', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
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
  if (psql("select to_regclass('public.fatture_promesse_pagamento') is not null") !== 't') fermati('sql/272 non eseguito nel database locale');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const seg = utenti.find(u => u.ruolo === 'segreteria'), cont = utenti.find(u => u.ruolo === 'contabile'), ct = utenti.find(u => u.ruolo === 'capo_tecnico');
  // Una rata NON pagata di una fattura emessa (la promessa ha senso solo lì). Se il database non ne ha (es. la copia
  // della produzione ha una sola fattura, già pagata), la prova ne crea una sua, copia di quella emessa, e alla fine la toglie.
  let r = psql("select f.id || '|' || s.id from public.fatture f join public.fatture_scadenze s on s.fattura_id = f.id where f.stato = 'emessa' and f.eliminato_il is null " +
    "and s.stato in ('aperta', 'sollecitata', 'insoluta') and f.stato_pagamento <> 'pagata' order by s.data_scadenza limit 1");
  let fatturaProva = null;
  if (!r) {
    const base = psql("select id from public.fatture where stato = 'emessa' and eliminato_il is null and tipo_documento = 'fattura' order by creato_il limit 1");
    if (!base) fermati("nel database manca una fattura emessa da copiare");
    const prog = Number(psql("select coalesce(max(progressivo), 0) + 900 from public.fatture where anno = 2099"));
    fatturaProva = psql("set session_replication_role = replica; create temp table x_f as select * from public.fatture where id = " + q(base) + "; " +
      "update x_f set id = gen_random_uuid(), numero = 'PROVA-PROM-' || " + prog + ", anno = 2099, progressivo = " + prog + ", stato_pagamento = 'da_pagare', data_pagamento = null, " +
      "pdf_url = null, scheda_lavoro_id = null, contestata = false, contestata_motivo = null, contestata_da = null, contestata_da_nome = null, contestata_il = null, creato_il = now(); " +
      "insert into public.fatture select * from x_f returning id", 'supabase_admin').match(/[0-9a-f]{8}-[0-9a-f-]{27}/)[0];
    psql("set session_replication_role = replica; insert into public.fatture_scadenze (fattura_id, numero_rata, data_scadenza, importo, stato) " +
      "select " + q(fatturaProva) + ", 1, current_date + 30, coalesce(nullif(totale, 0), 100), 'aperta' from public.fatture where id = " + q(fatturaProva), 'supabase_admin');
    r = psql("select f.id || '|' || s.id from public.fatture f join public.fatture_scadenze s on s.fattura_id = f.id where f.id = " + q(fatturaProva));
    righe.push('nessuna rata aperta nel database: creata la fattura di prova PROVA-PROM-' + prog + ' con una rata aperta (tolta alla fine)');
  }
  const [fat, rata] = r.split('|');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const rigaRata = (s) => s.page.evaluate(id => (document.querySelector('#mfat-emessa [data-scadenza-id="' + id + '"]') || {}).innerText || '', rata);
  try {
    let s = await sessioneCome(browser, url, seg, 390); sessioni.push(s);
    await s.page.evaluate(() => gotoPage('fatture'));
    await attendiQuiete(s.stato, 2500);
    await s.page.evaluate(async id => { await apriFattura(id); }, fat);
    await attendiQuiete(s.stato, 3000);
    let t = await rigaRata(s);
    if (!/Paga il…/.test(t)) KO('segreteria: manca «📅 Paga il…» nella rata: ' + t.slice(0, 200)); else righe.push('segreteria (390 px): nella rata della fattura emessa c\'è «📅 Paga il…»');
    await s.page.evaluate(id => apriPromessaPagamento(id), rata);
    await attendi(300);
    await s.page.evaluate(() => { const g = new Date(); g.setDate(g.getDate() + 10); ge('ppg-data').value = dataLocaleISO(g); ge('ppg-nota').value = 'Ha detto che paga a fine mese'; });
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-promessa-390.png') });
    await s.page.evaluate(() => salvaPromessaPagamento(false));
    await attendiQuiete(s.stato, 2500);
    const db1 = psql("select (data_promessa = current_date + 10) || '|' || nota from public.fatture_promesse_pagamento where scadenza_id = " + q(rata));
    if (db1 !== 'true|Ha detto che paga a fine mese') KO('promessa salvata: ' + db1); else righe.push('segreteria: promessa salvata (entro 10 giorni + nota)');
    t = await rigaRata(s);
    if (!/Paga il \d\d\/\d\d\/\d{4}/.test(t) || !/fine mese/.test(t)) KO('la rata non mostra la promessa: ' + t.slice(0, 200)); else righe.push('la rata mostra «📅 Paga il … · Ha detto che paga a fine mese» e il bottone «📅 Paga il gg/mm/aaaa»');
    await s.page.evaluate(id => apriPromessaPagamento(id), rata);
    await s.page.evaluate(() => { ge('ppg-nota').value = 'Richiamare il 25'; });
    await s.page.evaluate(() => salvaPromessaPagamento(false));
    await attendiQuiete(s.stato, 2500);
    if (psql("select nota from public.fatture_promesse_pagamento where scadenza_id = " + q(rata)) !== 'Richiamare il 25') KO('modifica non salvata'); else righe.push('segreteria: ✏️ nota cambiata (fattura emessa ma promessa modificabile)');
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-fattura-390.png') });
    await s.page.evaluate(() => closeM('m-fattura'));
    await s.page.evaluate(async () => { const sel = ge('fat-scad-filtro'); if (sel) sel.value = 'aperte'; filtroScadenzeRichiesto = 'aperte'; await caricaScadenzeFatture(); });
    await attendiQuiete(s.stato, 2500);
    t = await s.page.evaluate(id => (document.querySelector('#fat-scadenze-box [data-scadenza-id="' + id + '"]') || {}).innerText || '', rata);
    if (!/Richiamare il 25/.test(t)) KO('Scadenze e incassi: ' + t.slice(0, 200)); else righe.push('«💶 Scadenze e incassi»: la data compare sotto la rata');
    const ordine = await s.page.evaluate(id => Array.from(document.querySelectorAll('#fat-scadenze-box [data-scadenza-id="' + id + '"] button')).map(b => b.innerText.trim()), rata);
    if (!/^📅 Paga il \d/.test(ordine[0] || '') || !/Registra pagamento/.test(ordine[1] || '')) KO('Scadenze e incassi, bottoni: ' + JSON.stringify(ordine)); else righe.push('«💶 Scadenze e incassi»: bottoni ' + ordine.join(' | '));
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-scadenze-390.png') });
    await chiudi(s);
    s = await sessioneCome(browser, url, cont, 1280); sessioni.push(s);
    await s.page.evaluate(() => gotoPage('fatture'));
    await attendiQuiete(s.stato, 2500);
    await s.page.evaluate(async id => { await apriFattura(id); }, fat);
    await attendiQuiete(s.stato, 3000);
    const v = await s.page.evaluate(id => { const r = document.querySelector('#mfat-emessa [data-promessa-rata="' + id + '"]'); return { t: r ? r.innerText : '', b: !!(r && r.querySelector('button')) }; }, rata);
    if (!/Richiamare il 25/.test(v.t) || v.b) KO('contabile: ' + JSON.stringify(v)); else righe.push('contabile: legge la promessa, senza bottone');
    await chiudi(s);
    try { await rest('/rpc/imposta_promessa_pagamento', tokenDi(ct), { metodo: 'POST', corpo: { p_scadenza_id: rata, p_data_promessa: null, p_nota: 'x' } }); KO('il capo tecnico ha scritto'); }
    catch (e) { righe.push('console del capo tecnico: rifiutata (' + e.message.slice(0, 40) + ')'); }
    for (const x of sessioni) {
      if (x.stato.erroriJs.length) KO('errori JavaScript: ' + x.stato.erroriJs.join(' | '));
      const rete = x.stato.rete.filter(r => !rpcAttivaMancante(r) && !/_attiv[oie]$|stati_fornitore_controlli|elimina_richiesta_acquisto|emetti_nota_credito_parziale/.test(r.dove) && !/storage\.objects/.test(r.msg || '') && (r.status >= 500 || /does not exist|Could not find/i.test(r.msg)));
      if (rete.length) KO('errori del database: ' + rete.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    try { psql("delete from public.fatture_promesse_pagamento where scadenza_id = " + q(rata)); } catch (e) { console.error('pulizia: ' + e.message); }
    if (fatturaProva) {
      for (const x of ["delete from public.fatture_scadenze where fattura_id = " + q(fatturaProva), "delete from public.fatture where id = " + q(fatturaProva)]) {
        try { psql("set session_replication_role = replica; " + x, 'supabase_admin'); } catch (e) { console.error('pulizia: ' + e.message); }
      }
    }
  }
  righe.forEach(r => console.log(r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
