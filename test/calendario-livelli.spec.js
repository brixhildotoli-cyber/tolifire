#!/usr/bin/env node
// F24.10 Calendario unico a livelli (js/12 con js/05 e js/16, sql/383). Chrome headless, SOLO DATABASE LOCALE (una copia
// f2410_... o f2410c_... con sql/383: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta, telefono, finestre nuove e
// richieste esterne bloccate (come test/filtro-rete.js); schermate e download in F2410_DOWNLOAD.
// Dati di prova (oggi, testi «PROVA F24.10»): assenza di un tecnico, giorno di cantiere con un altro tecnico in squadra,
// sopralluogo dell'ingegnere, appuntamento di un rappresentante, scadenza del tecnico.
// 1. capo tecnico (Capo Operativo) in 📅 Calendario: la STESSA assenza c'è anche in 👥 Calendari team (Resp. Service);
//    livello spento/acceso, filtri Persona e Ruolo; clic sul cantiere → commessa sulla scheda 🏗️ Cantiere (#/cantiere/…);
//    in Calendari team il cantiere nella riga del tecnico in squadra;
// 2. titolare: livelli 📐 Sopralluoghi ingegnere e 🤝 Appuntamenti venditori (accesi a mano), clic → riepilogo / cliente;
// 3. segreteria: assenza nel Calendario, clic → riepilogo (non segna assenze);
// 4. tecnico: Il mio calendario con Service, Corsi, Cantieri, Scadenze; la sua scadenza nell'elenco; Cantieri spento;
// 5. rappresentante: I miei appuntamenti, livello Appuntamenti spento → nascosti; niente livelli che non legge;
// 6. ingegnere: Il mio calendario, livello Sopralluoghi spento → nascosti;
// 7. commerciale e contabile: nessun calendario, nessun errore;
// 8. senza sql/383 (RPC 404 simulate): il titolare non ha il livello dei sopralluoghi, il resto c'è.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_JWT_SECRET=<segreto della copia>
//      SMOKE_DB_NAME=<copia f2410_...> F2410_DOWNLOAD=<cartella> node calendario-livelli.spec.js
// La copia si butta dopo: la prova lascia assenza, cantiere, appuntamento e calendario di prova.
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
const CARTELLA_OUT = CONF.F2410_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f2410');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F24.10';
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
    // prova «senza sql/383»: le funzioni di sql/383 rispondono come se mancassero
    if (stato.senza383 && /^\/rest\/v1\/rpc\/(calendario_livelli_attivo|sopralluoghi_ingegnere_periodo)$/.test(p)) return json(404, { code: 'PGRST202', message: 'Could not find the function public.' + p.split('/').pop() + ' (prova F24.10)' });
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

async function apriSito(browser, url, senza383) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false, rpc: [], accetta: [], senza383: !!senza383 };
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





async function sessioneCome(browser, url, u, largo, senza383) {
  const s = await apriSito(browser, url, senza383);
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




async function aspettaPagina(s, id, ms) { await s.page.waitForFunction(i => { const p = document.getElementById(i); return p && p.classList.contains('on'); }, { timeout: ms || 15000 }, id); await attendiQuiete(s.stato, 500); }
async function vai(s, pagina) {
  await s.page.evaluate(p => gotoPage(p), pagina);
  await aspettaPagina(s, 'pg-' + pagina);
  await attendiQuiete(s.stato, 900);
}
// bottoni dei livelli della vista: { id: acceso }
const chip = (s, vista) => s.page.evaluate(v => {
  const o = {};
  document.querySelectorAll('#cl-barra-' + v + ' .cl-chip').forEach(b => { o[b.dataset.liv] = b.classList.contains('on'); });
  return o;
}, vista);
async function tocca(s, vista, liv) {
  await s.page.evaluate((v, l) => { const b = document.querySelector('#cl-barra-' + v + ' .cl-chip[data-liv="' + l + '"]'); if (b) b.click(); }, vista, liv);
  await attendiQuiete(s.stato, 700);
}
// testi degli elementi visibili di un selettore
const visibili = (s, sel) => s.page.evaluate(x => [...document.querySelectorAll(x)].filter(e => e.offsetParent !== null).map(e => e.textContent.trim()), sel);
async function schermata(s, nome) { try { await s.page.screenshot({ path: path.join(CARTELLA_OUT, nome + '.png'), fullPage: false }); } catch (e) { /* niente */ } }
const riepilogo = s => s.page.evaluate(() => { const m = document.getElementById('m-evento-livello'); return m && m.classList.contains('on') ? m.innerText : ''; });

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  if (!/^f2410c?_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f2410_... o f2410c_...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  if (psql("select to_regprocedure('public.sopralluoghi_ingegnere_periodo(date,date)') is not null and to_regprocedure('public.assenze_personale_attive()') is not null and to_regclass('public.commesse_squadra_giorni') is not null") !== 't') fermati('la copia non ha sql/35, sql/69 e sql/383');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const tutti = r => utenti.filter(u => u.ruolo === r || (r === 'titolare' && u.ruolo === 'informatico'))
    .sort((x, y) => ((y.ruolo === r) - (x.ruolo === r)) || String(x.id).localeCompare(String(y.id)));
  const primo = r => tutti(r)[0];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const nuova = async (u, senza383) => { const s = await sessioneCome(browser, url, u, LARGHEZZA, senza383); sessioni.push(s); return s; };
  try {
    const tit = primo('titolare'), seg = primo('segreteria'), ct = primo('capo_tecnico'), rap = primo('rappresentante');
    const ing = primo('ingegnere'), com = primo('commerciale'), con = primo('contabile');
    const [tec, tec2] = tutti('tecnico');
    if (!tit || !seg || !ct || !rap || !ing || !tec || !tec2) throw new Error('servono titolare, segreteria, capo tecnico, rappresentante, ingegnere e 2 tecnici attivi');
    const G = psql("select (now() at time zone 'Europe/Rome')::date");
    const [K, codiceK, C] = psql("select c.id || '|' || c.codice || '|' || c.cliente_id from public.commesse c where c.stato not in ('chiusa','annullata') order by c.creato_il limit 1").split('|');
    if (!K) throw new Error('nessuna commessa aperta nella copia');
    psqlAdmin(
      "insert into public.calendario_personale (utente_id, titolo, data, tipo) values (" + q(tec.id) + ", 'Assente · PROVA F24.10', " + q(G) + ", 'assenza') on conflict do nothing;" +
      "insert into public.calendario_personale (utente_id, titolo, data, ora_inizio, tipo) values (" + q(ing.id) + ", 'PROVA F24.10 sopralluogo', " + q(G) + ", '09:30', 'sopralluogo');" +
      "insert into public.calendario_personale (utente_id, titolo, data, tipo) values (" + q(tec.id) + ", 'PROVA F24.10 scadenza patentino', " + q(G) + ", 'scadenza');" +
      "insert into public.appuntamenti_commerciali (rappresentante_id, creato_da, cliente_id, titolo, tipo, stato, inizio) values (" + q(rap.id) + ", " + q(rap.id) + ", " + q(C) + ", 'PROVA F24.10 visita', 'visita', 'pianificato', (" + q(G) + "::date + time '10:00') at time zone 'Europe/Rome');" +
      "with g as (insert into public.commesse_squadra_giorni (commessa_id, data, orario) values (" + q(K) + ", " + q(G) + ", '08:00-17:00') on conflict (commessa_id, data) do update set orario = excluded.orario returning id) " +
      "insert into public.commesse_squadra_persone (giorno_id, utente_id, caposquadra) select id, u, false from g, unnest(array[" + q(tec2.id) + ", " + q(tec.id) + "]::uuid[]) u on conflict do nothing;");
    // un altro giorno dello stesso mese con 5 sopralluoghi: la casella mostra «+1 altri ›»
    const D2 = psql("select case when extract(day from " + q(G) + "::date) <= 15 then " + q(G) + "::date + 1 else " + q(G) + "::date - 1 end");
    psqlAdmin("insert into public.calendario_personale (utente_id, titolo, data, ora_inizio, tipo) select " + q(ing.id) + ", 'PROVA F24.10 giro ' || n, " + q(D2) + ", make_time(8 + n, 0, 0), 'verifica_tecnica' from generate_series(1, 5) n;");
    const nomeTec = [tec.nome, tec.cognome].filter(Boolean).join(' ');
    ok('dati di prova del ' + G + ': assenza di un tecnico, cantiere ' + codiceK + ' con un altro tecnico, sopralluogo, appuntamento, scadenza');

    // ── 1. capo tecnico: stessa assenza in Calendario e Calendari team; cantiere → commessa ──
    const sc = await nuova(ct);
    await vai(sc, 'calendario');
    const chipCt = await chip(sc, 'calendario');
    if (['service', 'cantieri', 'assenze', 'corsi', 'scadenze', 'ingegnere'].some(l => !(l in chipCt)) || 'appuntamenti' in chipCt) KO('capo tecnico: livelli del Calendario ' + JSON.stringify(chipCt));
    else if (!chipCt.service || !chipCt.corsi || !chipCt.cantieri || !chipCt.assenze || chipCt.ingegnere || chipCt.scadenze) KO('capo tecnico: livelli accesi la prima volta ' + JSON.stringify(chipCt));
    else ok('capo tecnico, 📅 Calendario: livelli ' + Object.keys(chipCt).join(', ') + ' (accesi Service, Corsi, Cantieri, Assenze); niente Appuntamenti venditori');
    const selG = '#cal-body [data-giorno="' + G + '"]';
    const assCal = await visibili(sc, selG + ' .cl-ev[data-liv="assenze"]');
    if (!assCal.some(t => t.includes(nomeTec))) KO('capo tecnico: assenza non nel Calendario ' + JSON.stringify(assCal)); else ok('capo tecnico, 📅 Calendario: «' + assCal.find(t => t.includes(nomeTec)) + '» nel giorno ' + G);
    await schermata(sc, '1-capo-tecnico-calendario');
    await tocca(sc, 'calendario', 'assenze');
    const spento = await visibili(sc, selG + ' .cl-ev[data-liv="assenze"]');
    await tocca(sc, 'calendario', 'assenze');
    const riacceso = await visibili(sc, selG + ' .cl-ev[data-liv="assenze"]');
    if (spento.length || !riacceso.length) KO('capo tecnico: livello Assenze spento ' + spento.length + ' riacceso ' + riacceso.length); else ok('capo tecnico: 🚫 Assenze spento → sparisce, riacceso → torna');
    await sc.page.evaluate(id => cambiaFiltroLivelli('calendario', 'persona', id), tec2.id);
    await attendiQuiete(sc.stato, 700);
    const conFiltro = { ass: (await visibili(sc, selG + ' .cl-ev[data-liv="assenze"]')).length, cant: (await visibili(sc, selG + ' .cl-ev[data-liv="cantieri"]')).length, sel: await sc.page.evaluate(() => document.querySelectorAll('#cl-barra-calendario select').length) };
    await sc.page.evaluate(() => { cambiaFiltroLivelli('calendario', 'persona', ''); cambiaFiltroLivelli('calendario', 'ruolo', 'rappresentante'); });
    await attendiQuiete(sc.stato, 700);
    const ruoloRap = (await visibili(sc, selG + ' .cl-ev')).length;
    await sc.page.evaluate(() => togliFiltriLivelli('calendario'));
    await attendiQuiete(sc.stato, 700);
    if (conFiltro.sel !== 2 || conFiltro.ass !== 0 || conFiltro.cant !== 1 || ruoloRap !== 0) KO('capo tecnico: filtri ' + JSON.stringify(conFiltro) + ' ruolo rappresentante ' + ruoloRap);
    else ok('capo tecnico: filtro Persona (l\'altro tecnico) → resta solo il suo cantiere; filtro Ruolo Rappresentante → nessun evento nel giorno');
    const cliccato = await sc.page.evaluate(s => { const e = document.querySelector(s + ' .cl-ev[data-liv="cantieri"]'); if (!e) return false; e.click(); return true; }, selG);
    if (!cliccato) KO('capo tecnico: nessun cantiere nel Calendario');
    else {
      await aspettaPagina(sc, 'pg-commessa-detail', 20000);
      const h = await sc.page.evaluate(() => location.hash);
      if (h !== '#/cantiere/' + K) KO('capo tecnico: cantiere aperto con indirizzo ' + h); else ok('capo tecnico: clic sul cantiere → commessa ' + codiceK + ' sulla scheda 🏗️ Cantiere (#/cantiere/…)');
    }
    await vai(sc, 'calendario-team');
    const team = await sc.page.evaluate((t, t2, g) => {
      const a = document.querySelector('#cal-team-body td[data-giorno="' + g + '"][data-persona="' + t + '"] [data-liv="assenze"]');
      const conta = sel => document.querySelectorAll(sel).length;
      return { ass: !!(a && a.offsetParent !== null),
        cant2: conta('#cal-team-body td[data-giorno="' + g + '"][data-persona="' + t2 + '"] .cl-ev[data-liv="cantieri"]'),
        // il tecnico assente è anche in squadra: il cantiere UNA volta, fuori dal riquadro «Assente»
        cantAss: conta('#cal-team-body td[data-giorno="' + g + '"][data-persona="' + t + '"] .cl-ev[data-liv="cantieri"]'),
        dentroAss: conta('#cal-team-body [data-liv="assenze"] .cl-ev'),
        senzaPersona: conta('#cal-team-body td:not([data-persona]) .cl-ev[data-liv="cantieri"]') };
    }, tec.id, tec2.id, G);
    if (!team.ass || team.cant2 !== 1 || team.cantAss !== 1 || team.dentroAss || team.senzaPersona) KO('capo tecnico, Calendari team: ' + JSON.stringify(team));
    else ok('capo tecnico, 👥 Calendari team: la stessa assenza nella riga del tecnico; il cantiere una volta sola nella riga di ognuno dei due in squadra (anche dell\'assente, fuori dal riquadro «Assente»), niente in «Non assegnati»');
    await schermata(sc, '1-capo-tecnico-team');
    await tocca(sc, 'calendario-team', 'assenze');
    const assTeamSpenta = await visibili(sc, '#cal-team-body [data-liv="assenze"]');
    await tocca(sc, 'calendario-team', 'assenze');
    if (assTeamSpenta.length) KO('capo tecnico: Calendari team con Assenze spento mostra ancora ' + assTeamSpenta.length); else ok('capo tecnico: in Calendari team anche il livello Assenze si spegne');
    await sc.page.evaluate(() => setCalTeamVista('mese'));
    await attendiQuiete(sc.stato, 900);
    const mese = await sc.page.evaluate(g => ({ ass: !!document.querySelector('#cal-team-body [data-giorno="' + g + '"] [data-liv="assenze"]'), cant: !!document.querySelector('#cal-team-body [data-giorno="' + g + '"] .cl-ev[data-liv="cantieri"]') }), G);
    if (!mese.ass || !mese.cant) KO('capo tecnico, Calendari team in Mese: ' + JSON.stringify(mese)); else ok('capo tecnico, Calendari team in Mese: assenza e cantiere nel giorno');
    await sc.page.evaluate(() => setCalTeamVista('settimana'));
    await attendiQuiete(sc.stato, 600);

    // ── 2. titolare: sopralluoghi dell'ingegnere e appuntamenti dei venditori ──
    const st = await nuova(tit);
    await vai(st, 'calendario');
    const chipTit = await chip(st, 'calendario');
    if (!('ingegnere' in chipTit) || !('appuntamenti' in chipTit) || chipTit.ingegnere || chipTit.appuntamenti) KO('titolare: livelli ' + JSON.stringify(chipTit));
    await tocca(st, 'calendario', 'ingegnere');
    await tocca(st, 'calendario', 'appuntamenti');
    const selT = '#cal-body [data-giorno="' + G + '"]';
    const sopr = await visibili(st, selT + ' .cl-ev[data-liv="ingegnere"]');
    const app = await visibili(st, selT + ' .cl-ev[data-liv="appuntamenti"]');
    if (!sopr.some(t => t.includes('PROVA F24.10 sopralluogo')) || !app.some(t => t.includes('PROVA F24.10 visita'))) KO('titolare: sopralluogo ' + JSON.stringify(sopr) + ' appuntamento ' + JSON.stringify(app));
    else ok('titolare: accesi 📐 Sopralluoghi ingegnere e 🤝 Appuntamenti venditori → «' + sopr[0] + '», «' + app[0] + '»');
    await schermata(st, '2-titolare-calendario');
    await st.page.evaluate(s => { const e = document.querySelector(s + ' .cl-ev[data-liv="ingegnere"]'); if (e) e.click(); }, selT);
    await attendiQuiete(st.stato, 500);
    const riep = await riepilogo(st);
    if (!/PROVA F24\.10 sopralluogo/.test(riep) || /Apri ›/.test(riep)) KO('titolare: riepilogo del sopralluogo ' + riep.slice(0, 160)); else ok('titolare: clic sul sopralluogo → riepilogo (giorno, ora, ingegnere), senza scheda da aprire');
    await st.page.evaluate(() => closeM('m-evento-livello'));
    await st.page.evaluate(s => { const e = document.querySelector(s + ' .cl-ev[data-liv="appuntamenti"]'); if (e) e.click(); }, selT);
    await attendiQuiete(st.stato, 500);
    const riepApp = await riepilogo(st);
    const apriApp = await st.page.evaluate(() => { const b = [...document.querySelectorAll('#m-evento-livello button')].find(x => /Apri/.test(x.textContent)); if (!b) return false; b.click(); return true; });
    if (!apriApp) KO('titolare: riepilogo dell\'appuntamento senza «Apri ›» ' + riepApp.slice(0, 120));
    else {
      await aspettaPagina(st, 'pg-cliente-detail', 20000);
      const h = await st.page.evaluate(() => location.hash);
      if (h !== '#/cliente/' + C) KO('titolare: cliente dell\'appuntamento con indirizzo ' + h); else ok('titolare: clic sull\'appuntamento → riepilogo con «Apri ›» → scheda del cliente (#/cliente/…)');
    }
    await vai(st, 'calendario');
    const chipDopo = await chip(st, 'calendario');
    const altri = await st.page.evaluate(d => { const a = document.querySelector('#cal-body [data-giorno="' + d + '"] .cl-altri'); if (!a) return null; const t = a.textContent; a.click(); return t; }, D2);
    await attendiQuiete(st.stato, 400);
    const giornoTutti = await st.page.evaluate(() => document.querySelectorAll('#m-evento-livello .cl-ev').length);
    if (altri !== '+1 altri ›' || giornoTutti !== 5) KO('titolare: casella piena ' + altri + ', nella finestra ' + giornoTutti);
    else ok('titolare: 5 sopralluoghi in un giorno → 4 nella casella e «+1 altri ›», che apre la finestra con tutti e 5');
    await st.page.evaluate(() => closeM('m-evento-livello'));
    if (!chipDopo.ingegnere || !chipDopo.appuntamenti) KO('titolare: scelte non ricordate ' + JSON.stringify(chipDopo)); else ok('titolare: tornando al Calendario i livelli accesi restano (salvati sul dispositivo)');

    // ── 3. segreteria ──
    const ss = await nuova(seg);
    await vai(ss, 'calendario');
    const assSeg = await visibili(ss, '#cal-body [data-giorno="' + G + '"] .cl-ev[data-liv="assenze"]');
    if (!assSeg.some(t => t.includes(nomeTec))) KO('segreteria: assenza non nel Calendario ' + JSON.stringify(assSeg));
    else {
      await ss.page.evaluate(g => document.querySelector('#cal-body [data-giorno="' + g + '"] .cl-ev[data-liv="assenze"]').click(), G);
      await attendiQuiete(ss.stato, 500);
      const r = { riep: !!(await riepilogo(ss)), segna: await ss.page.evaluate(() => ge('m-assenza-personale').classList.contains('on')) };
      if (!r.riep || r.segna) KO('segreteria: clic sull\'assenza ' + JSON.stringify(r)); else ok('segreteria: assenza nel Calendario; clic → riepilogo (le assenze le segnano capo tecnico e titolare)');
    }

    // ── 4. tecnico ──
    const sx = await nuova(tec);
    await vai(sx, 'calendario-tec');
    const chipTec = await chip(sx, 'calendario-tec');
    const elenco = await visibili(sx, '#cl-elenco-calendario-tec .cl-ev');
    const filtriTec = await sx.page.evaluate(() => !!document.querySelector('#cl-barra-calendario-tec select'));
    if (Object.keys(chipTec).sort().join() !== 'cantieri,corsi,scadenze,service' || filtriTec) KO('tecnico: livelli ' + JSON.stringify(chipTec) + ' filtri ' + filtriTec);
    else if (!elenco.some(t => t.includes('PROVA F24.10 scadenza patentino'))) KO('tecnico: scadenza non nell\'elenco ' + JSON.stringify(elenco));
    else ok('tecnico: livelli Service, Cantieri, Corsi, Scadenze (niente assenze degli altri, niente filtri); «' + elenco[0] + '» in «📌 Altri livelli del mese»');
    await schermata(sx, '4-tecnico');
    await tocca(sx, 'calendario-tec', 'cantieri');
    const cantNasc = await sx.page.evaluate(() => getComputedStyle(ge('cal-tec-cantieri')).display === 'none');
    await tocca(sx, 'calendario-tec', 'scadenze');
    const elencoVuoto = (await visibili(sx, '#cl-elenco-calendario-tec .cl-ev')).length === 0;
    if (!cantNasc || !elencoVuoto) KO('tecnico: Cantieri spento ' + cantNasc + ', Scadenze spento ' + elencoVuoto); else ok('tecnico: 🏗️ Cantieri e ⏰ Scadenze spenti → nascosti');

    // ── 5. rappresentante ──
    const sr = await nuova(rap);
    await vai(sr, 'calendario-appuntamenti');
    const chipRap = await chip(sr, 'calendario-appuntamenti');
    const appRap = await visibili(sr, '#app-cal-body [data-giorno="' + G + '"] [data-liv="appuntamenti"]');
    await tocca(sr, 'calendario-appuntamenti', 'appuntamenti');
    const appRapSpenti = await visibili(sr, '#pg-calendario-appuntamenti [data-liv="appuntamenti"]:not(.cl-chip)');
    if (Object.keys(chipRap).sort().join() !== 'appuntamenti,scadenze' || !appRap.some(t => t.includes('PROVA F24.10 visita')) || appRapSpenti.length) KO('rappresentante: ' + JSON.stringify({ chipRap, appRap, spenti: appRapSpenti.length }));
    else ok('rappresentante: livelli Appuntamenti e Scadenze; il suo appuntamento nel giorno; livello spento → calendario ed elenco senza appuntamenti');
    await tocca(sr, 'calendario-appuntamenti', 'appuntamenti');

    // ── 6. ingegnere ──
    const si = await nuova(ing);
    await vai(si, 'calendario-ingegnere');
    const chipIng = await chip(si, 'calendario-ingegnere');
    const soprIng = await visibili(si, '#cal-ing-lista [data-giorno="' + G + '"] [data-liv="ingegnere"]');
    await tocca(si, 'calendario-ingegnere', 'ingegnere');
    const soprIngSpenti = await visibili(si, '#cal-ing-lista [data-liv="ingegnere"]');
    if (Object.keys(chipIng).sort().join() !== 'ingegnere,scadenze' || !soprIng.some(t => t.includes('PROVA F24.10 sopralluogo')) || soprIngSpenti.length) KO('ingegnere: ' + JSON.stringify({ chipIng, soprIng, spenti: soprIngSpenti.length }));
    else ok('ingegnere: livelli Sopralluoghi e Scadenze; il suo sopralluogo nel giorno; livello spento → nascosto');
    await tocca(si, 'calendario-ingegnere', 'ingegnere');

    // ── 7. commerciale e contabile: nessun calendario ──
    for (const u of [com, con].filter(Boolean)) {
      const s = await nuova(u);
      const pagine = await s.page.evaluate(() => ['calendario', 'calendario-team', 'calendario-tec', 'calendario-appuntamenti', 'calendario-ingegnere'].filter(p => canAccessPage(p)));
      if (pagine.length) KO(u.ruolo + ': calendari aperti ' + pagine.join()); else ok(u.ruolo + ': nessun calendario (come prima), nessun errore');
    }

    // ── 8. senza sql/383 ──
    const sz = await nuova(tit, true);
    await vai(sz, 'calendario');
    const chipZ = await chip(sz, 'calendario');
    const assZ = await visibili(sz, '#cal-body [data-giorno="' + G + '"] .cl-ev[data-liv="assenze"]');
    if ('ingegnere' in chipZ || !('appuntamenti' in chipZ) || !assZ.length) KO('senza sql/383: ' + JSON.stringify({ chipZ, ass: assZ.length }));
    else ok('senza sql/383: il titolare non ha il livello dei sopralluoghi; Assenze, Cantieri e Appuntamenti ci sono');
    sz.stato.rete = sz.stato.rete.filter(r => !/calendario_livelli_attivo|sopralluoghi_ingegnere_periodo/.test(r.dove));

    sessioni.forEach(s => {
      s.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      // la copia del template f2110_base non ha i SQL di altri moduli: le loro RPC rispondono 404 come prima di questa task
      const altroModulo = r => Number(r.status) === 404 && /Could not find the function/.test(r.msg) && !/calendario_livelli_attivo|sopralluoghi_ingegnere_periodo/.test(r.dove);
      s.stato.rete.filter(r => !rpcAttivaMancante(r) && !altroModulo(r)).forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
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
