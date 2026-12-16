#!/usr/bin/env node
// F20.15 (js/168, sql/344): varianti in cantiere = nuova revisione del
// preventivo da far firmare. Chrome headless con puppeteer-core, SOLO SU UNA
// COPIA del database locale (SMOKE_REST_URL di un PostgREST sulla copia e
// SMOKE_DB_NAME=<copia>, mai postgres).
//  1. Acquisti: commessa in corso, «🔁 Variante» in Cosa puoi fare, finestra
//     con motivo, «Crea la revisione R1»: si apre la R1 in bozza con il
//     riquadro «Variante n. 1»; la R1 è variante della commessa.
//  2. Capo tecnico (telefono, 390 px): in cima al Cantiere «Variante n. 1:
//     NON eseguire» con la voce nuova; lavorazioni ancora della v1; nel box
//     Lavori extra la proposta «Variante = nuova revisione del preventivo»;
//     da console nuova_variante_preventivo rifiutata (42501).
//  3. Rappresentante: registra la variante firmata (accetta_preventivo, la
//     stessa RPC della finestra «Accettato dal cliente», con il PDF firmato).
//  4. Capo tecnico: niente più «NON eseguire», lavorazioni della R1 con il
//     bollino v2. Titolare: commessa con importo della R1, R0 superata,
//     fattura finale con l'importo della R1. Segreteria da console: crea
//     variante rifiutata (42501).
// Con VARIANTI_SENZA_SQL=1 (copia SENZA sql/344): Acquisti e capo tecnico
// aprono la commessa senza errori, nessun bottone né riquadro nuovo (solo il
// 404 di varianti_preventivo_attive).
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node varianti-preventivo.spec.js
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
const CARTELLA_OUT = CONF.VARIANTI_RISULTATI || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-varianti-preventivo');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/344';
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
function avviaSito(cartella) {
  const SITO_DIR = cartella || SITO;
  return new Promise(ok => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/') p = '/index.html';
      const file = path.normalize(path.join(SITO_DIR, p));
      // Niente fuori dal sito e niente cartelle private (sql/, test/, .git)
      if (!file.startsWith(SITO_DIR + path.sep) || /^\/(sql|test|\.git|gestione-task|supabase)(\/|$)/.test(p) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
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
  // Edge Function: nessuna serve a questa prova (404)
  if (p.startsWith('/functions/v1')) {
    stato.funzioni.push(p);
    if (p === '/functions/v1/percorso' && stato.percorso) return json(200, stato.percorso);
    return json(404, { message: 'Function not found (smoke test locale)' });
  }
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
  const stato = { dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], funzioni: [], percorso: null, agitoCome: 0, agitoComeValori: new Set() };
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

// psql come supabase_admin solo per i dati di prova (inserimenti senza
// trigger: preventivi già accettati, come dall'editor SQL)
function psqlAdmin(sql) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}





// ── Prova F20.15 (sql/344) ─────────────────────────────────────────────
const SENZA_SQL = CONF.VARIANTI_SENZA_SQL === '1';
const VOCE = 'Porta REI 120 aggiuntiva PROVA344';
const testo = (s, sel) => s.page.evaluate(q => { const b = document.querySelector(q); return b ? b.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
async function apriCommessa(s, id, tab) {
  await s.page.evaluate(async c => { await openCommessaDetail(c); }, id);
  await attendiQuiete(s.stato, 1500);
  if (tab) { await s.page.evaluate(t => mostraTabCommessa(t), tab); await attendiQuiete(s.stato, 500); }
}
const cosaSiFa = s => s.page.evaluate(() => { const c = [...document.querySelectorAll('#cmd-cantiere .cant-card')].find(x => /Cosa si fa/.test(x.innerText)); return c ? c.innerText.replace(/\s+/g, ' ').trim() : ''; });
const azioniScheda = s => s.page.evaluate(() => (document.getElementById('cmd-scheda-oggetto') || {}).innerText || '');
const rpcConsole = (s, nome, arg) => s.page.evaluate(async (n, a) => { const r = await db.rpc(n, a); return { dati: r.data, errore: r.error ? (r.error.code + ' ' + r.error.message) : null }; }, nome, arg);

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con344 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'preventivi' and column_name = 'variante_commessa_id'") === '1';
  if (SENZA_SQL && con344) fermati('VARIANTI_SENZA_SQL=1 ma sql/344 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con344) fermati('sql/344 non eseguito nella copia (o VARIANTI_SENZA_SQL=1)');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => String(x.nome).localeCompare(String(y.nome)))[0];
  const com = primo('commerciale'), ct = primo('capo_tecnico'), tit = primo('titolare'), seg = primo('segreteria');

  // commessa col preventivo accettato del rappresentante, messa in corso
  const riga = psqlAdmin(`select c.id || '|' || p.id || '|' || p.rappresentante_id || '|' || c.codice from public.commesse c join public.preventivi p on p.id = c.preventivo_id
     join public.utenti u on u.id = p.rappresentante_id and u.ruolo = 'rappresentante' and u.attivo
     where p.stato = 'accettato' and c.stato not in ('chiusa', 'annullata') order by (p.anticipo_fattura_importo is not null) desc, c.codice limit 1`);
  const [comm, r0, rapId, codice] = riga.split('|');
  const rap = BACK.perId[rapId];
  psqlAdmin(`set session_replication_role = replica; update public.commesse set stato = 'in_corso' where id = '${comm}'`);
  righe.push('commessa ' + codice + ' in corso, preventivo accettato del rappresentante ' + rap.nome);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  let storageCreato = false;
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) &&
      !(x.dove === '/preventivi_condizioni_diverse' && /relationship/.test(x.msg)) && !(ammessi || []).some(a => a(x)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  const consoleRpc = x => x.dove.startsWith('/rpc/') && [401, 403].includes(x.status) && /non consentita|42501/i.test(x.msg + ' ' + x.status);
  try {
    if (SENZA_SQL) {
      for (const u of [com, ct]) {
        const s = await apriSito(browser, url); sessioni.push(s);
        await login(s, u);
        await apriCommessa(s, comm, 'cantiere');
        const az = await azioniScheda(s);
        if (/Variante/.test(az)) KO(u.ruolo + ': «Variante» compare senza sql/344');
        if (await testo(s, '#cmd-varianti') || await testo(s, '#cmd-varianti-avviso') || await testo(s, '#cmd-varianti-compatto')) KO(u.ruolo + ': riquadri delle varianti senza sql/344');
        if (/Variante = nuova revisione/.test(await testo(s, '#cmd-lavori-extra'))) KO(u.ruolo + ': proposta della variante senza sql/344');
        if (!/dalle voci del preventivo accettato\./.test(await cosaSiFa(s))) KO(u.ruolo + ': frase di «Cosa si fa» cambiata senza sql/344');
        erroriJs(s, u.ruolo); erroriRete(s, u.ruolo);
        righe.push(u.ruolo + ': commessa aperta senza sql/344, niente di nuovo, nessun errore');
        await chiudi(s);
      }
    } else {
      // 1. Acquisti crea la variante dalla commessa
      const sc = await apriSito(browser, url); sessioni.push(sc);
      await login(sc, com);
      await apriCommessa(sc, comm);
      if (!/Variante \(nuova revisione del preventivo\)/.test(await azioniScheda(sc))) KO('Acquisti: manca «🔁 Variante» in Cosa puoi fare');
      await sc.page.evaluate(async c => { await apriVarianteCommessa(c); }, comm);
      await attendiQuiete(sc.stato, 600);
      const spiega = await testo(sc, '#mvar-spiega');
      if (!/revisione R1/.test(spiega) || !/NON eseguire/.test(spiega)) KO('Acquisti: finestra senza spiegazione della R1: ' + spiega);
      await sc.page.type('#mvar-motivo', 'Il cliente vuole 2 porte REI 120 in più al piano terra');
      await sc.page.click('#mvar-conferma');
      await attendiQuiete(sc.stato, 2500);
      const r1 = psql(`select id from public.preventivi where variante_commessa_id = '${comm}' and stato = 'bozza' limit 1`);
      if (!r1) KO('Acquisti: R1 non creata'); else righe.push('Acquisti: R1 creata in bozza dalla finestra «🔁 Variante»');
      const riquadro = await testo(sc, '#pvd-variante');
      if (!/Variante n\. 1/.test(riquadro)) KO('Acquisti: scheda del preventivo senza il riquadro della variante: ' + riquadro);
      // differenza dal cantiere decisa «variante al cliente»: bottone 🔁 Variante (js/127 avvolta)
      const conBottone = await sc.page.evaluate(c => typeof htmlDifferenza === 'function' &&
        /Variante: revisione del preventivo/.test(htmlDifferenza({ id: 'prova', commessa_id: c, numero: 1, tipo: 'misura', causale: 'richiesta_cliente', stato: 'decisa', decisione: 'variante_cliente', motivo: 'prova', foto_path: 'x' }, false, false)), comm);
      if (!conBottone) KO('Acquisti: differenza «variante al cliente» senza il bottone 🔁 Variante');
      else righe.push('Acquisti: «🔁 Variante: revisione del preventivo» sulla differenza dal cantiere decisa «variante al cliente»');
      erroriJs(sc, 'Acquisti'); erroriRete(sc, 'Acquisti');
      await chiudi(sc);
      // Acquisti prepara il prezzo (voce nuova) e la manda al rappresentante (come dall'editor)
      psqlAdmin(`set session_replication_role = replica;
        insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
          values ('${r1}', 'materiale', '${VOCE}', 'pz', 2, 400, 700, 99);
        update public.preventivi set totale_imponibile = (select round(sum(round(quantita * prezzo_unitario, 2)), 2) from public.preventivi_voci where preventivo_id = '${r1}'),
          stato = 'inviato_a_rappresentante', inviato_a_rappresentante_il = now() where id = '${r1}';`);

      // 2. Capo tecnico al telefono: NON eseguire
      const st = await apriSito(browser, url); sessioni.push(st);
      await st.page.setViewport({ width: 390, height: 844 });
      await login(st, ct);
      await apriCommessa(st, comm, 'cantiere');
      const avviso = await testo(st, '#cmd-varianti-avviso');
      if (!/Variante n\. 1: NON eseguire/.test(avviso) || avviso.indexOf(VOCE) < 0) KO('capo tecnico: manca «Variante n. 1: NON eseguire» con la voce nuova: ' + avviso);
      if ((await cosaSiFa(st)).indexOf(VOCE) >= 0) KO('capo tecnico: la voce della variante è già tra le lavorazioni');
      if (!/Variante = nuova revisione del preventivo/.test(await testo(st, '#cmd-lavori-extra'))) KO('capo tecnico: nel box Lavori extra manca la proposta della variante');
      if (!/Registra|lavoro extra/i.test(await testo(st, '#cmd-lavori-extra'))) KO('capo tecnico: box Lavori extra cambiato');
      const rifiuto = await rpcConsole(st, 'nuova_variante_preventivo', { p_commessa_id: comm, p_motivo: 'da console' });
      if (!rifiuto.errore || !/42501/.test(rifiuto.errore)) KO('capo tecnico da console: variante non rifiutata: ' + JSON.stringify(rifiuto));
      else righe.push('capo tecnico (390 px): «Variante n. 1: NON eseguire» con la voce nuova, lavorazioni della v1, proposta nel box Lavori extra; da console crea variante 42501');
      const largo = await st.page.evaluate(() => document.documentElement.scrollWidth);
      if (largo > 400) KO('capo tecnico: pagina più larga del telefono (' + largo + ' px)');
      erroriJs(st, 'capo tecnico'); erroriRete(st, 'capo tecnico', [consoleRpc]);
      await chiudi(st);

      // 3. Rappresentante: variante firmata con il PDF allegato
      // storage.objects finta solo se manca (stesse colonne usate dagli altri test), tolta alla fine
      if (psqlAdmin(`select to_regclass('storage.objects') is null`) === 't') {
        psqlAdmin(`create schema if not exists storage; create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now()); grant all on storage.objects to public;`);
        storageCreato = true;
      }
      psqlAdmin(`insert into storage.objects (bucket_id, name) values ('preventivi-documenti', '${r1}/accettazione/variante-firmata.pdf');`);
      const sr = await apriSito(browser, url); sessioni.push(sr);
      await login(sr, rap);
      const acc = await rpcConsole(sr, 'accetta_preventivo', { p_preventivo_id: r1, p_allegato_path: r1 + '/accettazione/variante-firmata.pdf', p_allegato_nome: 'variante-firmata.pdf' });
      if (acc.errore) KO('rappresentante: firma non registrata: ' + acc.errore); else righe.push('rappresentante: variante firmata registrata (accetta_preventivo con il PDF firmato)');
      erroriJs(sr, 'rappresentante'); erroriRete(sr, 'rappresentante');
      await chiudi(sr);

      // 4. Capo tecnico: v2
      const st2 = await apriSito(browser, url); sessioni.push(st2);
      await login(st2, ct);
      await apriCommessa(st2, comm, 'cantiere');
      if (/NON eseguire/.test(await testo(st2, '#cmd-varianti-avviso'))) KO('capo tecnico: «NON eseguire» ancora dopo la firma');
      const cosa = await cosaSiFa(st2);
      if (cosa.indexOf(VOCE) < 0 || !/Cosa si fa \(\d+\) v2/.test(cosa)) KO('capo tecnico: lavorazioni senza la voce della R1 o senza il bollino v2: ' + cosa.slice(0, 300));
      else righe.push('capo tecnico: dopo la firma lavorazioni della R1 con il bollino v2, niente più «NON eseguire»');
      erroriJs(st2, 'capo tecnico (dopo)'); erroriRete(st2, 'capo tecnico (dopo)');
      await chiudi(st2);

      // Titolare: commessa, R0 superata, fattura finale
      const stt = await apriSito(browser, url); sessioni.push(stt);
      await login(stt, tit);
      await apriCommessa(stt, comm);
      const comp = await testo(stt, '#cmd-varianti-compatto');
      if (!/v2/.test(comp)) KO('titolare: riquadro in breve senza v2: ' + comp);
      // calcolo della fattura finale: lo chiamano le RPC della segreteria (non il sito direttamente)
      const calc = { dati: JSON.parse(psqlAdmin(`select public.calcolo_fattura_finale_commessa('${comm}')::text`)), errore: null };
      const db1 = psql(`select c.preventivo_id = '${r1}' and c.versione = 2 and c.importo_imponibile = round(p1.totale_imponibile, 2) and p0.sostituito_da = '${r1}' and p0.stato = 'accettato'
         from public.commesse c, public.preventivi p1, public.preventivi p0 where c.id = '${comm}' and p1.id = '${r1}' and p0.id = '${r0}'`);
      const tot1 = Number(psql(`select round(totale_imponibile, 2) from public.preventivi where id = '${r1}'`));
      if (db1 !== 't') KO('commessa non sulla R1 v2 o R0 non superata');
      if (calc.errore || Number(calc.dati.totale_preventivo) !== tot1) KO('fattura finale senza l\'importo della R1: ' + JSON.stringify(calc).slice(0, 200));
      else righe.push('titolare: commessa sulla R1 (v2, importo ' + tot1 + '), R0 superata, fattura finale propone ' + calc.dati.totale_preventivo + ' meno anticipo ' + calc.dati.anticipo_preventivo);
      // scheda della R0: «Superato dalla variante n. 1» (js/88 e riepilogo dell'esito, js/18i)
      await stt.page.evaluate(async id => { await openPreventivoDetail(id); }, r0);
      await attendiQuiete(stt.stato, 1500);
      const schedaR0 = await testo(stt, '#pg-preventivo-detail');
      if (!/Superato dalla variante n\. 1/.test(await testo(stt, '#pvd-revisione'))) KO('titolare: scheda della R0 senza «Superato dalla variante n. 1»: ' + (await testo(stt, '#pvd-revisione')));
      else if (/Nessuna commessa collegata/.test(schedaR0)) KO('titolare: scheda della R0 con «Nessuna commessa collegata»');
      else righe.push('titolare: scheda della R0 «Superato dalla variante n. 1 … commessa ' + codice + '», niente «Nessuna commessa collegata»');
      erroriJs(stt, 'titolare'); erroriRete(stt, 'titolare');
      await chiudi(stt);

      // Segreteria da console: rifiutata
      const ss = await apriSito(browser, url); sessioni.push(ss);
      await login(ss, seg);
      const rs = await rpcConsole(ss, 'nuova_variante_preventivo', { p_commessa_id: comm, p_motivo: 'x' });
      const rc = await rpcConsole(ss, 'chiedi_variante_preventivo', { p_commessa_id: comm, p_motivo: 'x' });
      if (!rs.errore || !/42501/.test(rs.errore) || !rc.errore || !/42501/.test(rc.errore)) KO('segreteria da console non rifiutata: ' + JSON.stringify([rs, rc]));
      else righe.push('segreteria da console: crea e chiedi variante 42501');
      erroriJs(ss, 'segreteria'); erroriRete(ss, 'segreteria', [consoleRpc]);
      await chiudi(ss);
    }
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    if (storageCreato) { try { psqlAdmin('drop table if exists storage.objects'); } catch (e) { KO('storage.objects finta non tolta: ' + e.message); } }
  }
  righe.forEach(r => console.log('ok: ' + r));
  if (fallimenti.length) { fallimenti.forEach(f => console.log('KO: ' + f)); console.log('ESITO: ' + fallimenti.length + ' PROBLEMI'); process.exit(1); }
  console.log('ESITO: TUTTO OK' + (SENZA_SQL ? ' (senza sql/344)' : ''));
})();
