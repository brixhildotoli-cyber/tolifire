#!/usr/bin/env node
// F24.7 Casistica e pulsante «🙋 Ho un problema» (js/194, sql/381). Chrome headless, SOLO DATABASE LOCALE (una copia
// f247_... con sql/381: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta, telefono, finestre nuove e richieste
// esterne bloccate (come test/filtro-rete.js); schermate e download in F247_DOWNLOAD.
// 1. capo tecnico: il pulsante in cima alla dashboard elenca i suoi casi (uguali al database), «Su Dashboard», un caso
//    con il comportamento provvisorio, la ricerca, l'ultima voce «❓ Caso non previsto»;
// 2. tecnico a 390 px: caso non previsto con il cantiere fermo e una foto → domanda al capo tecnico, avviso urgente,
//    «I tuoi casi non previsti»; dalla console salva_caso_casistica rifiutata;
// 3. capo tecnico: avviso urgente, «Domande per me» con «🙋 Apri il caso», scheda del caso con la foto;
// 4. dopo 4 ore lavorative (inizio della scadenza spostato indietro + controllo orario) l'avviso urgente al titolare;
//    il capo tecnico risponde;
// 5. titolare: report del venerdì con i casi non previsti; «📚 Nuova riga della casistica» e modifica (versione 2);
//    Info con la casistica di un altro ruolo;
// 6. Info del capo tecnico con la ricerca; segreteria, Acquisti, rappresentante (390 px), ingegnere: i loro casi;
// 7. senza sql/381 (RPC 404 simulate): niente pulsante, nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_JWT_SECRET=<segreto della copia>
//      SMOKE_DB_NAME=<copia f247_...> F247_DOWNLOAD=<cartella> node casistica.spec.js
// La copia si butta dopo: la prova lascia il caso di prova, la domanda e la riga N… della casistica.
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
const CARTELLA_OUT = CONF.F247_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f247');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F24.7';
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
    // prova «senza sql/381»: casistica_attiva risponde come se mancasse
    if (stato.senza381 && /^\/rest\/v1\/rpc\/(casistica_attiva|segnala_caso_non_previsto|salva_caso_casistica|casistica_da_caso_non_previsto)$/.test(p)) return json(404, { code: 'PGRST202', message: 'Could not find the function public.' + p.split('/').pop() + ' (prova F24.7)' });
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
    // i PDF scaricati (jsPDF) passano da un indirizzo data:/blob: del browser, non da internet
    if (url.protocol === 'data:' || url.protocol === 'blob:') return req.continue();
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
const diProva = u => /(^|[^a-z])(prova|test|smoke)/i.test([u.nome, u.cognome, u.email].join(' '));

async function apriSito(browser, url, senza381) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false, rpc: [], accetta: [], senza381: !!senza381 };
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





async function sessioneCome(browser, url, u, largo, senza381) {
  const s = await apriSito(browser, url, senza381);
  await s.page.setViewport({ width: largo, height: 900 });
  await login(s, u);
  return s;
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




const RUOLI = ['titolare', 'segreteria', 'capo_tecnico', 'tecnico', 'commerciale', 'rappresentante', 'ingegnere'];
const SEGNO = 'Prova F24.7';

// finestra «🙋 Ho un problema»: casi mostrati (codici), sezione della pagina, totale
async function apriFinestra(s) {
  const c = await s.page.evaluate(() => {
    const b = document.querySelector('.hup-barra .hup-btn');
    if (!b || b.offsetParent === null) return null;
    b.click();
    return true;
  });
  if (!c) return null;
  await s.page.waitForFunction(() => document.getElementById('hup-risultati') && document.querySelector('#hup-risultati .hup-sez-tit'), { timeout: 15000 });
  return s.page.evaluate(() => {
    const qui = [...document.querySelectorAll('#hup-risultati > details.hup-caso')].map(d => d.querySelector('.hup-codice').textContent);
    const tutti = [...document.querySelectorAll('#hup-risultati details.hup-tutti details.hup-caso')].map(d => d.querySelector('.hup-codice').textContent);
    const tit = [...document.querySelectorAll('#hup-risultati .hup-sez-tit')].map(x => x.textContent).join(' | ');
    const tuttiTit = (document.querySelector('#hup-risultati details.hup-tutti > summary') || {}).textContent || '';
    return { qui, tutti, tit, tuttiTit, nonprev: !!document.querySelector('.hup-nonprev .btn') , ultima: (document.querySelector('#hup-contenuto .hup-nonprev') || {}).innerText || '' };
  });
}

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  if (!/^f247_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f247_...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  if (psql("select to_regclass('public.casistica') is not null") !== 't') fermati('la copia non ha sql/381');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r || (r === 'titolare' && u.ruolo === 'informatico'))
    .sort((x, y) => ((y.ruolo === r) - (x.ruolo === r)) || (diProva(y) - diProva(x)) || String(x.id).localeCompare(String(y.id)))[0];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const foto = path.join(CARTELLA_OUT, 'foto-prova.png');
  // una piccola immagine PNG (1x1) per l'allegato
  fs.writeFileSync(foto, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  try {
    const tit = primo('titolare'), ct = primo('capo_tecnico'), tec = primo('tecnico');
    const casiDb = r => psql("select string_agg(codice, ',' order by ordine) from public.casistica where attivo and " + q(r) + " = any (ruoli)").split(',').filter(Boolean);

    // ── 1. capo tecnico: «Ho un problema» dalla dashboard elenca i suoi casi ──
    const sc = await sessioneCome(browser, url, ct, LARGHEZZA);
    sessioni.push(sc);
    await attendiQuiete(sc.stato, 1500);
    const posto = await sc.page.evaluate(() => { const b = document.getElementById('hup-barra-tam-capo-tecnico'), t = document.getElementById('tam-capo-tecnico'); return !!(b && t && b.nextElementSibling === t && b.offsetParent !== null); });
    if (!posto) KO('capo tecnico: «🙋 Ho un problema» non in cima alla dashboard sopra «Cosa tocca a me»'); else ok('capo tecnico: «🙋 Ho un problema» in cima alla dashboard, sopra «📌 Cosa tocca a me»');
    const attesi = casiDb('capo_tecnico');
    const f = await apriFinestra(sc);
    if (!f) KO('capo tecnico: la finestra non si apre');
    else {
      const estranei = f.tutti.filter(c => !attesi.includes(c));
      if (f.tutti.length !== attesi.length || estranei.length || !/Tutti i tuoi casi \(\d+\)/.test(f.tuttiTit)) KO('capo tecnico: casi ' + f.tutti.length + ' su ' + attesi.length + ', estranei ' + estranei.join(','));
      else ok('capo tecnico: «▾ Tutti i tuoi casi (' + attesi.length + ')» = i suoi casi nel database (Capo Operativo, Resp. Service, subappaltatori, Tutti), nessuno di altri ruoli');
      const dash = psql("select count(*) from public.casistica where attivo and 'capo_tecnico' = any (ruoli) and (schede && array['dashboard','ovunque'])");
      if (String(f.qui.length) !== dash || !/Su Dashboard/.test(f.tit)) KO('capo tecnico: «Su Dashboard» ' + f.qui.length + ' casi, attesi ' + dash + ' (' + f.tit + ')');
      else ok('capo tecnico: «📍 Su Dashboard (' + dash + ')» = casi con la scheda dashboard o «qualunque scheda»');
      if (!f.nonprev || !/Caso non previsto/.test(f.ultima)) KO('capo tecnico: manca l\'ultima voce «❓ Caso non previsto»'); else ok('ultima voce «❓ Caso non previsto»: «' + f.ultima.split('\n')[0].slice(0, 90) + '…»');
    }
    // un caso con il provvisorio: si apre e mostra «Dal … rilascio. Fino ad allora»
    const conProv = psql("select codice from public.casistica where attivo and 'capo_tecnico' = any (ruoli) and disponibile_da is not null order by ordine limit 1");
    if (conProv) {
      const pr = await sc.page.evaluate(cod => {
        const d = [...document.querySelectorAll('#hup-risultati details.hup-caso')].find(x => x.querySelector('.hup-codice').textContent === cod);
        if (!d) return null; d.open = true; return d.querySelector('.hup-corpo').textContent;
      }, conProv);
      if (!pr || !/Dal (secondo|terzo) rilascio/.test(pr) || !/Fino ad allora/.test(pr) || !/Poi:/.test(pr)) KO('caso ' + conProv + ' senza provvisorio: ' + String(pr).slice(0, 120));
      else ok('caso ' + conProv + ': «' + pr.slice(0, 110) + '…» e «Poi:» con i passi');
    }
    // ricerca
    const parola = psql("select lower(split_part(caso, ' ', 1)) from public.casistica where attivo and 'capo_tecnico' = any (ruoli) and length(split_part(caso, ' ', 1)) >= 5 order by ordine limit 1");
    await sc.page.type('#hup-cerca', parola);
    await attendi(300);
    const trovati = await sc.page.evaluate(() => ({ t: (document.querySelector('#hup-risultati .hup-sez-tit') || {}).textContent || '', n: document.querySelectorAll('#hup-risultati details.hup-caso').length }));
    const nAttesi = psql("select count(*) from public.casistica where attivo and 'capo_tecnico' = any (ruoli) and lower(concat_ws(' ', codice, caso, passi, provvisorio, dove, avvisati, entro, area, ruolo_piano)) like " + q('%' + parola + '%'));
    if (String(trovati.n) !== nAttesi || !/Trovati/.test(trovati.t)) KO('ricerca «' + parola + '»: ' + trovati.n + ' attesi ' + nAttesi); else ok('🔍 ricerca «' + parola + '»: ' + nAttesi + ' casi');
    await sc.page.screenshot({ path: path.join(CARTELLA_OUT, 'capo-tecnico-ho-un-problema.png') });
    await sc.page.evaluate(() => closeM('m-hup'));

    // ── 2. tecnico a 390 px: caso non previsto con il cantiere fermo e la foto ──
    const st = await sessioneCome(browser, url, tec, 390);
    sessioni.push(st);
    await attendiQuiete(st.stato, 1500);
    const ft = await apriFinestra(st);
    const attesiTec = casiDb('tecnico');
    if (!ft || ft.tutti.length !== attesiTec.length) KO('tecnico: casi ' + (ft && ft.tutti.length) + ' su ' + attesiTec.length); else ok('tecnico (390 px): ' + attesiTec.length + ' casi del caposquadra e del tecnico di manutenzione');
    await st.page.evaluate(() => { const b = document.querySelector('.hup-nonprev .btn'); b.click(); });
    await st.page.waitForFunction(() => document.getElementById('m-hup-nuovo').classList.contains('on'), { timeout: 5000 });
    const larg = await st.page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    if (larg[0] > larg[1] + 1) KO('tecnico 390 px: scorrimento orizzontale ' + larg.join('/'));
    await st.page.type('#hupn-testo', SEGNO + ': manca il collare DN 50, la squadra non può andare avanti');
    // senza la scelta «cantiere fermo» non parte
    await st.page.click('#hupn-invia');
    await attendi(300);
    const nPrima = psql('select count(*) from public.casi_non_previsti');
    if (nPrima !== '0') KO('inviato senza dire se il cantiere è fermo');
    await st.page.evaluate(() => { document.querySelector('input[name="hupn-fermo"][value="si"]').click(); });
    const tempo = await st.page.evaluate(() => document.getElementById('hupn-tempo').innerText);
    const inp = await st.page.$('#hupn-foto');
    await inp.uploadFile(foto);
    await st.page.screenshot({ path: path.join(CARTELLA_OUT, 'tecnico-caso-non-previsto.png') });
    await st.page.click('#hupn-invia');
    await attendiQuiete(st.stato, 2000);
    const caso = psql("select k.id || '|' || k.a_ruolo || '|' || k.cantiere_fermo || '|' || k.pagina || '|' || d.id || '|' || d.regola_codice || '|' || jsonb_array_length(d.allegati) || '|' || a.urgente || '|' || a.destinatario_ruolo || '|' || coalesce(a.rif_tabella, '') " +
      "from public.casi_non_previsti k join public.domande d on d.id = k.domanda_id join public.avvisi a on a.id = d.avviso_id where k.descrizione like " + q(SEGNO + '%')).split('|');
    if (caso.length < 10 || caso[1] !== 'capo_tecnico' || caso[2] !== 'true' || caso[5] !== 'caso_non_previsto_cantiere' || caso[6] !== '1' || caso[7] !== 'true' || caso[8] !== 'capo_tecnico' || caso[9] !== 'casi_non_previsti')
      KO('caso non previsto del tecnico: ' + caso.join('|'));
    else ok('tecnico: «' + tempo.replace(/\s+/g, ' ').slice(0, 100) + '»; inviato → domanda al capo tecnico (regola 4 ore lav.), avviso URGENTE, foto allegata (' + st.stato.caricamenti.filter(x => /domande-allegati/.test(x)).length + ' file)');
    const idCaso = caso[0], idDomanda = caso[4];
    const mio = await st.page.evaluate(async () => { await disegnaMieiCasiNonPrevisti(); return (document.getElementById('hup-miei-casi') || {}).innerText || ''; });
    if (!/I tuoi casi non previsti/.test(mio) || !/In attesa di risposta/.test(mio)) KO('tecnico: «I tuoi casi non previsti» ' + mio.slice(0, 120)); else ok('tecnico: il caso in «🗂 I tuoi casi non previsti» con «⏳ In attesa di risposta»');
    // dalla console non scrive la casistica
    const cons = await daConsole(st, "const x = await db.rpc('salva_caso_casistica', { p_id: null, p_dati: { ruoli: ['tecnico'], caso: 'hack', passi: 'hack' } }); return x.error ? x.error.code : 'SCRITTO';");
    if (cons !== '42501') KO('tecnico dalla console salva_caso_casistica: ' + cons); else ok('tecnico dalla console: salva_caso_casistica rifiutata 42501');
    st.stato.rete = st.stato.rete.filter(z => !/salva_caso_casistica/.test(z.dove));

    // ── 3. il capo tecnico: avviso urgente, domanda e «🙋 Apri il caso» ──
    const avv = await sc.page.evaluate(async id => {
      if (typeof leggiMieiAvvisi === 'function') { const e = await leggiMieiAvvisi(true); const a = (e || []).find(x => x.rif_id === id); return a ? (a.tipo + '|' + a.urgente) : 'nessuno'; }
      return 'senza avvisi';
    }, idCaso);
    if (avv !== 'domanda|true') KO('capo tecnico: avviso del caso ' + avv); else ok('capo tecnico: avviso urgente «❓ Domanda per te» collegato al caso');
    await sc.page.evaluate(() => apriElencoDomande());
    await sc.page.waitForFunction(id => !!document.getElementById('dom-' + id), { timeout: 10000 }, idDomanda);
    const el = await sc.page.evaluate(id => { const c = document.getElementById('dom-' + id); return { t: c.innerText, apri: !!c.querySelector('button[onclick*="apriSchedaCasoNonPrevisto"]') }; }, idDomanda);
    if (!el.apri || !/CANTIERE FERMO/.test(el.t)) KO('Domande per me: ' + JSON.stringify(el).slice(0, 200)); else ok('«❓ Domande per me» del capo tecnico: «' + el.t.split('\n')[0].slice(0, 80) + '» con «🙋 Apri il caso»');
    await sc.page.evaluate(id => document.querySelector('#dom-' + id + ' button[onclick*="apriSchedaCasoNonPrevisto"]').click(), idDomanda);
    await sc.page.waitForFunction(() => document.querySelector('#hupc-contenuto .hup-nonprev-riga'), { timeout: 10000 });
    const scheda = await sc.page.evaluate(() => ({ t: document.getElementById('hupc-contenuto').innerText, risp: !!document.querySelector('#hupc-contenuto button[onclick*="apriRispostaDomanda"]'), foto: document.querySelectorAll('#hupc-contenuto button[onclick*="apriAllegatoDomanda"]').length }));
    if (!scheda.risp || !scheda.foto || !/cantiere fermo/.test(scheda.t)) KO('scheda del caso: ' + JSON.stringify(scheda).slice(0, 200)); else ok('scheda del caso: descrizione, 🚧 cantiere fermo, la foto e «💬 Rispondi»');
    await sc.page.screenshot({ path: path.join(CARTELLA_OUT, 'capo-tecnico-caso.png') });

    // ── 4. dopo 4 ore lavorative senza risposta: al titolare (urgente) ──
    psqlAdmin("update public.scadenze set inizio = inizio - interval '10 days' where id = (select scadenza_id from public.domande where id = " + idDomanda + ")");
    psqlAdmin('select public.genera_avvisi_scadenza()');
    const ris = psql("select destinatario_ruolo || '|' || urgente || '|' || rif_tabella from public.avvisi where tipo = 'scadenza_risalita' and scadenza_id = (select scadenza_id from public.domande where id = " + idDomanda + ")");
    if (ris !== 'titolare|true|casi_non_previsti') KO('risalita dopo 4 ore lav.: ' + ris); else ok('dopo 4 ore lavorative senza risposta: avviso URGENTE al titolare («Risalita: …», collegato al caso)');

    // risposta del capo tecnico dalla finestra
    await sc.page.evaluate(() => document.querySelector('#hupc-contenuto button[onclick*="apriRispostaDomanda"]').click());
    await sc.page.waitForFunction(() => document.getElementById('m-domanda-risposta').classList.contains('on'), { timeout: 8000 });
    const sopra = await sc.page.evaluate(() => { const a = document.getElementById('m-domanda-risposta'), b = document.getElementById('m-hup-caso'); return !!(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING); });
    await sc.page.type('#dmr-testo', SEGNO + ': prendi il collare dal furgone 2');
    await sc.page.click('#dmr-invia');
    await attendiQuiete(sc.stato, 1500);
    const statoDom = psql('select stato from public.domande where id = ' + idDomanda);
    if (statoDom !== 'risposta' || !sopra) KO('risposta del capo tecnico: ' + statoDom + ' finestra sopra ' + sopra); else ok('il capo tecnico risponde con «💬 Rispondi» (finestra sopra il caso): scadenza e avvisi chiusi');

    // ── 5. titolare: report del venerdì e nuova riga della casistica ──
    const sti = await sessioneCome(browser, url, tit, LARGHEZZA);
    sessioni.push(sti);
    await attendiQuiete(sti.stato, 1500);
    const bt = await sti.page.evaluate(() => !!document.querySelector('#hup-barra-tam-titolare .hup-btn'));
    if (!bt) KO('titolare: pulsante assente'); else ok('titolare: pulsante in dashboard');
    await sti.page.evaluate(() => gotoPage('report-venerdi'));
    await sti.page.waitForFunction(() => document.getElementById('rv-casi-non-previsti'), { timeout: 30000 });
    const rv = await sti.page.evaluate(() => ({ t: document.getElementById('rv-casi-non-previsti').innerText.replace(/\s+/g, ' '), testo: (document.getElementById('rv-testo') || {}).value || '' }));
    if (!/1 caso non previsto/.test(rv.t) || !/1 con il cantiere fermo/.test(rv.t) || !/6\. CASI NON PREVISTI/.test(rv.testo)) KO('report del venerdì: ' + rv.t.slice(0, 200));
    else ok('report del venerdì: «' + rv.t.slice(0, 120) + '…» e la riga «6. CASI NON PREVISTI» nel testo');
    await sti.page.evaluate(() => document.getElementById('rv-casi-non-previsti').scrollIntoView());
    await sti.page.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-report-venerdi.png') });
    await sti.page.evaluate(() => apriCasiNonPrevistiTitolare());
    await sti.page.waitForFunction(() => document.querySelector('#hupc-contenuto button[onclick*="trasformaCasoInCasistica"]'), { timeout: 10000 });
    await sti.page.evaluate(() => document.querySelector('#hupc-contenuto button[onclick*="trasformaCasoInCasistica"]').click());
    await sti.page.waitForFunction(() => document.getElementById('m-casistica-caso').classList.contains('on'), { timeout: 10000 });
    const ed = await sti.page.evaluate(() => ({ cod: ge('csc-codice').value, passi: ge('csc-passi').value, ruoli: [...document.querySelectorAll('#csc-ruoli input:checked')].map(i => i.value).join(',') }));
    if (!/^N\d+$/.test(ed.cod) || ed.ruoli !== 'tecnico' || !/collare dal furgone/.test(ed.passi)) KO('nuova riga della casistica: ' + JSON.stringify(ed)); else ok('titolare: «📚 Nuova riga della casistica» → ' + ed.cod + ' per il tecnico, cosa fare = la risposta; si apre l\'editor');
    await sti.page.evaluate(() => { ge('csc-passi').value += '\n2. Segna il collare nei consumi della commessa.'; ge('csc-disponibile-il').value = '2027-02-01'; });
    await sti.page.click('#csc-salva');
    await attendiQuiete(sti.stato, 1500);
    const ver = psql("select versione || '|' || disponibile_il || '|' || (passi like '%consumi della commessa%') from public.casistica where codice = " + q(ed.cod));
    if (ver !== '2|2027-02-01|true') KO('modifica del titolare: ' + ver); else ok('titolare: ✏️ modifica salvata (versione 2, data prevista)');
    // Info del titolare sulla guida del capo tecnico: casistica per ruolo con la ricerca
    await sti.page.evaluate(() => { gotoPage('info'); loadInfo('capo_tecnico'); });
    await sti.page.waitForFunction(() => { const b = document.querySelector('#guida-capo_tecnico .casistica-guida .csg-elenco'); return b && b.querySelector('details.hup-caso'); }, { timeout: 15000 });
    const info = await sti.page.evaluate(() => { const b = document.querySelector('#guida-capo_tecnico .casistica-guida'); return { n: b.querySelectorAll('details.hup-caso').length, mod: b.querySelectorAll('button[onclick*="apriEditorCasistica"]').length }; });
    if (info.n !== attesi.length || !info.mod) KO('Info del titolare (guida capo tecnico): ' + JSON.stringify(info)); else ok('Info, guida del capo tecnico vista dal titolare: ' + info.n + ' casi con «✏️ Modifica»');

    // ── 6. Info del capo tecnico e gli altri ruoli ──
    await sc.page.evaluate(() => { document.querySelectorAll('.mbg.on').forEach(m => m.classList.remove('on')); gotoPage('info'); });
    await sc.page.waitForFunction(() => { const b = document.querySelector('#guida-capo_tecnico .casistica-guida .csg-elenco'); return b && b.querySelector('details.hup-caso'); }, { timeout: 15000 });
    await sc.page.evaluate(p => { const i = document.querySelector('#guida-capo_tecnico .casistica-guida .hup-cerca'); i.value = p; i.dispatchEvent(new Event('input')); }, parola);
    const infoCt = await sc.page.evaluate(() => { const b = document.querySelector('#guida-capo_tecnico .casistica-guida'); return { n: b.querySelectorAll('details.hup-caso').length, mod: b.querySelectorAll('button[onclick*="apriEditorCasistica"]').length }; });
    if (String(infoCt.n) !== nAttesi || infoCt.mod) KO('Info del capo tecnico: ' + JSON.stringify(infoCt)); else ok('Info del capo tecnico: casistica con la ricerca («' + parola + '» = ' + nAttesi + '), senza «Modifica»');
    await sc.page.evaluate(() => document.querySelector('#guida-capo_tecnico .casistica-guida').scrollIntoView());
    await sc.page.screenshot({ path: path.join(CARTELLA_OUT, 'capo-tecnico-info.png') });
    for (const ruolo of ['segreteria', 'commerciale', 'rappresentante', 'ingegnere']) {
      const u = primo(ruolo);
      if (!u) { KO('manca un utente ' + ruolo); continue; }
      const s = await sessioneCome(browser, url, u, ruolo === 'rappresentante' ? 390 : LARGHEZZA);
      sessioni.push(s);
      await attendiQuiete(s.stato, 1500);
      const x = await apriFinestra(s);
      const a = casiDb(ruolo);
      if (!x || x.tutti.length !== a.length || x.tutti.some(c => !a.includes(c))) KO(ruolo + ': ' + (x ? x.tutti.length : 'nessuna finestra') + ' su ' + a.length);
      else ok(ruolo + ': ' + a.length + ' casi del suo ruolo (' + x.qui.length + ' su Dashboard)');
      await chiudi(s);
    }

    // ── 7. senza sql/381 ──
    const sz = await sessioneCome(browser, url, ct, LARGHEZZA, true);
    sessioni.push(sz);
    await attendiQuiete(sz.stato, 1500);
    const z = await sz.page.evaluate(() => ({ btn: !!document.querySelector('.hup-barra'), tam: !!document.querySelector('#tam-capo-tecnico .tam-card') }));
    await sz.page.evaluate(() => gotoPage('info'));
    await attendiQuiete(sz.stato, 800);
    const zi = await sz.page.evaluate(() => (document.querySelector('#guida-capo_tecnico .casistica-guida') || {}).innerText || '');
    if (z.btn || !z.tam || !/aggiornamento del database/.test(zi)) KO('senza sql/381: ' + JSON.stringify(z) + ' ' + zi.slice(0, 80)); else ok('senza sql/381: niente pulsante, «Cosa tocca a me» come prima, in Info «compare con l\'aggiornamento del database»');
    sz.stato.rete = sz.stato.rete.filter(r => !/casistica_attiva/.test(r.dove));

    sessioni.forEach(s => {
      s.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      s.stato.rete.filter(r => !rpcAttivaMancante(r)).forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
      s.stato.console.filter(t => !/404|403|Failed/.test(t)).forEach(t => KO('console: ' + t));
    });
    const bloccate = [...new Set([].concat(...sessioni.map(s => s.stato.bloccate)))];
    if (bloccate.length) ok('richieste esterne bloccate: ' + bloccate.join(', '));
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
  }
  righe.forEach(r => console.log('ok: ' + r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
  process.exit(0);
})();
