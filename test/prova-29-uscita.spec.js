#!/usr/bin/env node
// sql/116 - F16.38: prova automatica del 29% sull'uscita (js/141 finestra
// m-prova-29 e bottone 🧪 nelle Regole, js/10 aggancio al salvataggio).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>, con
// sql/96, 114, 115 e 116).
//  1. titolare: Impostazioni > Regole, «🧪 Prova del 29%»: superata, 29,85%
//     (viaggio come le mappe) e 29,15% (viaggio +25%); scrive K viaggio 10
//     (1,10) e prova senza salvare: NON superata, nel database ancora 25;
//     💾 Salva regole: finestra con il caso (km, pezzi, tecnici, provvigione,
//     margine), regola non salvata; motivo corto rifiutato; «Salva lo stesso
//     con il motivo»: K 10 salvato, registro con PROVA DEL 29% FORZATA e il
//     motivo; poi K 25 di nuovo (passa senza finestra).
//  2. Acquisti (390 px) e rappresentante: niente bottone; da console esito e
//     salva_regola_con_motivo rifiutati dal database (42501).
// Con PROVA29_SENZA_SQL=1 (dopo il ROLLBACK di sql/116): niente bottone, K 30
// si salva come prima, nessuna richiesta in errore.
// Alla fine le regole tornano come prima.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node prova-29-uscita.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-prova-29-uscita');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.38';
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
  const stato = { dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set() };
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

// ── Prova F16.38 ───────────────────────────────────────────────────────
const SENZA_SQL = CONF.PROVA29_SENZA_SQL === '1';
const MOTIVO = 'PROVA F16.38';
const MOTIVO_FORZA = 'Prova F16.38: un mese sui clienti vicini';

async function apriRegole(s) {
  await s.page.evaluate(() => gotoPage('impostazioni'));
  await attendiQuiete(s.stato, 900);
  await s.page.waitForFunction(() => !document.querySelector('#si-regole .load') && document.querySelector('#si-regole .regola-riga'), { timeout: 30000 });
  await attendiQuiete(s.stato, 500);
}
async function scriviRegola(s, chiave, valore) {
  await s.page.evaluate((k, x) => { const el = ge('reg-' + k); el.value = x; el.dispatchEvent(new Event('input', { bubbles: true })); }, chiave, valore);
  await attendi(250);
}
async function salvaRegole(s) {
  await s.page.evaluate(m => { ge('si-regole-motivo').value = m; ge('toast').textContent = ''; }, MOTIVO);
  await s.page.click('#si-regole-salva');
  await s.page.waitForFunction(() => ge('toast').textContent.trim() !== '' || ge('m-prova-29').classList.contains('on') || getComputedStyle(ge('m-prova-29')).display !== 'none', { timeout: 30000 });
  await attendiQuiete(s.stato, 900);
  return s.page.evaluate(() => ({ toast: ge('toast').textContent + ' [' + ge('toast').className + ']',
    finestra: getComputedStyle(ge('m-prova-29')).display !== 'none', testo: ge('mp29-testo').innerText.replace(/\s+/g, ' ') }));
}
async function esitoBottone(s) {
  await s.page.click('#si-prova29-bt');
  await s.page.waitForFunction(() => ge('si-prova29-esito').style.display !== 'none' && !ge('si-prova29-esito').querySelector('.load'), { timeout: 30000 });
  await attendiQuiete(s.stato, 300);
  return s.page.evaluate(() => ge('si-prova29-esito').innerText.replace(/\s+/g, ' '));
}
const regola = k => psql(`select coalesce(valore::text, 'vuota') from public.regole where chiave = '${k}'`);
// ritorno a 25 senza passare dalla prova (solo database di prova)
const rimettiK = x => psql(`begin; select set_config('toli.prova_29_fatta', '1', true); update public.regole set valore = ${x} where chiave = 'maggiorazione_viaggio_perc'; commit;`);

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const con116 = psql("select count(*) from public.regole where chiave = 'margine_prova_uscita'") === '1';
  if (SENZA_SQL && con116) fermati('PROVA29_SENZA_SQL=1 ma sql/116 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con116) fermati('sql/116 non eseguito nel database di prova (o PROVA29_SENZA_SQL=1)');
  const kPrima = regola('maggiorazione_viaggio_perc');
  const storicoPrima = psql('select coalesce(max(id), 0) from public.regole_storico');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    // ── 1. titolare ──────────────────────────────────────────────────────
    const t = await apriSito(browser, url); sessioni.push(t);
    await login(t, tit);
    const pronta = await t.page.evaluate(() => provaUscita29Pronta());
    if (pronta !== !SENZA_SQL) KO('1: provaUscita29Pronta() = ' + pronta);
    await apriRegole(t);
    const bt = await t.page.evaluate(() => ge('si-prova29-bt').style.display !== 'none');
    if (SENZA_SQL) {
      if (bt) KO('1: senza sql/116 il bottone si vede');
      else righe.push('1. titolare senza sql/116: nessun bottone 🧪, Regole come prima');
      await scriviRegola(t, 'maggiorazione_viaggio_perc', '30');
      const m = await salvaRegole(t);
      if (!/1 regola salvata ✓/.test(m.toast) || m.finestra || regola('maggiorazione_viaggio_perc') !== '30') KO('1: senza sql/116 il salvataggio: ' + JSON.stringify(m));
      else righe.push('   K viaggio 30: "' + m.toast + '" (come prima)');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-senza-sql116.png'), fullPage: false });
    } else {
      if (!bt) KO('1: bottone 🧪 non visibile');
      const e0 = await esitoBottone(t);
      if (!/Prova superata/.test(e0) || !/29,85%/.test(e0) || !/29,15%/.test(e0) || !/Con le regole salvate/.test(e0)) KO('1: esito di partenza: ' + e0);
      else righe.push('1. titolare, 🧪 Prova del 29%: "' + e0.slice(0, 420) + '"');
      await t.page.evaluate(() => ge('si-regole-card').scrollIntoView());
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-prova-superata.png'), fullPage: false });
      await scriviRegola(t, 'maggiorazione_viaggio_perc', '10');
      const e1 = await esitoBottone(t);
      if (!/NON superata/.test(e1) || !/Con 1 valore scritto/.test(e1) || regola('maggiorazione_viaggio_perc') !== '25') KO('1: esito con K 10 scritto: ' + e1);
      else righe.push('   K viaggio scritto 10 (non salvato): "' + e1.slice(0, 300) + '"; nel database ancora 25');
      const m = await salvaRegole(t);
      if (!m.finestra || !/Prova del 29% sull.uscita: con questo valore il margine peggiore scende al/.test(m.testo) || !/\d+ km, \d+ pezzi/.test(m.testo)
          || !/tecnic/.test(m.testo) || !/provvigione/.test(m.testo) || regola('maggiorazione_viaggio_perc') !== '25') KO('1: rifiuto al salvataggio: ' + JSON.stringify(m));
      else righe.push('   💾 Salva regole: finestra "' + m.testo.slice(0, 380) + '"; regola non salvata (25)');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-finestra-rifiuto.png'), fullPage: false });
      // motivo corto
      await t.page.evaluate(() => { ge('mp29-motivo').value = 'corto'; ge('toast').textContent = ''; });
      await t.page.click('#mp29-salva');
      await t.page.waitForFunction(() => ge('toast').textContent.trim() !== '', { timeout: 10000 });
      const corto = await t.page.evaluate(() => ge('toast').textContent);
      if (!/almeno 10/.test(corto) || regola('maggiorazione_viaggio_perc') !== '25') KO('1: motivo corto: ' + corto);
      else righe.push('   motivo corto: "' + corto + '"');
      await t.page.evaluate(m => { ge('mp29-motivo').value = m; ge('toast').textContent = ''; }, MOTIVO_FORZA);
      await t.page.click('#mp29-salva');
      await t.page.waitForFunction(() => /salvat/.test(ge('toast').textContent) || /err/.test(ge('toast').className), { timeout: 30000 });
      await attendiQuiete(t.stato, 900);
      const forz = await t.page.evaluate(() => ({ toast: ge('toast').textContent, finestra: getComputedStyle(ge('m-prova-29')).display !== 'none' }));
      const nota = psql(`select nota || ' | ' || coalesce(modificata_da_ruolo, '') from public.regole_storico where chiave = 'maggiorazione_viaggio_perc' and id > ${storicoPrima} order by id desc limit 1`);
      if (!/forzata/.test(forz.toast) || forz.finestra || regola('maggiorazione_viaggio_perc') !== '10' || !/^PROVA DEL 29% FORZATA: margine peggiore .*Motivo: Prova F16\.38: un mese sui clienti vicini — PROVA F16\.38 \| titolare$/.test(nota))
        KO('1: salva lo stesso: ' + JSON.stringify(forz) + ' K ' + regola('maggiorazione_viaggio_perc') + ' nota ' + nota);
      else righe.push('   «Salva lo stesso con il motivo»: "' + forz.toast + '"; K 10; registro: "' + nota + '"');
      // il registro delle modifiche nel sito mostra la nota
      await t.page.evaluate(() => apriRegistroRegole());
      await attendiQuiete(t.stato, 800);
      const reg = await t.page.evaluate(() => ge('mrr-elenco').innerText.replace(/\s+/g, ' '));
      if (!/PROVA DEL 29% FORZATA/.test(reg)) KO('1: registro nel sito: ' + reg.slice(0, 300));
      else righe.push('   📜 Registro: la nota della forzatura si vede');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-registro.png'), fullPage: false });
      await t.page.evaluate(() => closeM('m-registro-regole'));
      // di nuovo 25: passa senza finestra
      await apriRegole(t);
      await scriviRegola(t, 'maggiorazione_viaggio_perc', '25');
      const m25 = await salvaRegole(t);
      if (m25.finestra || !/1 regola salvata ✓/.test(m25.toast) || regola('maggiorazione_viaggio_perc') !== '25') KO('1: ritorno a 25: ' + JSON.stringify(m25));
      else righe.push('   K 25 di nuovo: "' + m25.toast + '" (prova superata, nessuna finestra)');
    }
    if (t.stato.erroriJs.length) KO('errori JavaScript del titolare: ' + t.stato.erroriJs.join(' | '));
    const reteT = t.stato.rete.filter(x => !(x.status === 400 && /salva_regola/.test(x.dove) && /Prova del 29/.test(x.msg)));
    if (reteT.length) KO('richieste in errore del titolare: ' + JSON.stringify(reteT.slice(0, 5)));
    await chiudi(t);

    // ── 2. ruoli non ammessi: Acquisti (390 px) e rappresentante ─────────
    for (const [u, nome, largo] of [[com, 'Acquisti', 390], [rap, 'rappresentante', 1280]]) {
      const s = await apriSito(browser, url); sessioni.push(s);
      await s.page.setViewport({ width: largo, height: 844 });
      await login(s, u);
      const r = await s.page.evaluate(async () => {
        const a = await db.rpc('prova_margine_uscita_esito', { p_regole: {} });
        const b = await db.rpc('salva_regola_con_motivo', { p_chiave: 'maggiorazione_viaggio_perc', p_valore: 10, p_motivo: 'tentativo da console' });
        const c = await db.rpc('prova_margine_uscita');
        return { esito: a.error ? a.error.code : 'letto', salva: b.error ? b.error.code : 'salvata', interna: c.error ? c.error.code : 'eseguita',
          bottone: !!(ge('si-prova29-bt') && ge('si-prova29-bt').offsetParent) };
      });
      const atteso = SENZA_SQL ? (r.esito !== 'letto' && r.salva !== 'salvata') : (r.esito === '42501' && r.salva === '42501' && r.interna !== 'eseguita');
      if (!atteso || r.bottone) KO('2: ' + nome + ' da console: ' + JSON.stringify(r));
      else righe.push('2. ' + nome + ' (' + largo + ' px): nessun bottone; da console esito ' + r.esito + ', salva con il motivo ' + r.salva + ', prova interna ' + r.interna);
      if (regola('maggiorazione_viaggio_perc') !== (SENZA_SQL ? '30' : '25')) KO('2: ' + nome + ' ha cambiato le regole');
      if (s.stato.erroriJs.length) KO('errori JavaScript di ' + nome + ': ' + s.stato.erroriJs.join(' | '));
      const rete = s.stato.rete.filter(x => !/prova_margine_uscita|salva_regola_con_motivo/.test(x.dove));
      if (rete.length) KO('richieste in errore di ' + nome + ': ' + JSON.stringify(rete.slice(0, 5)));
      if (largo === 390) await s.page.screenshot({ path: path.join(CARTELLA_OUT, '2-acquisti-390.png'), fullPage: false });
      await chiudi(s);
    }
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      if (regola('maggiorazione_viaggio_perc') !== kPrima) rimettiK(kPrima);
      psql(`delete from public.regole_storico where id > ${storicoPrima} and (nota like '%PROVA F16.38%' or nota = '${MOTIVO}')`);
      righe.push('pulizia: K viaggio ' + regola('maggiorazione_viaggio_perc') + ', registro di prova tolto');
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/116)' : ' (con sql/116)'));
})();
