#!/usr/bin/env node
// F24.4 Ricerca globale (js/192, sql/378). Chrome headless, SOLO DATABASE LOCALE (una copia f244... del template
// con sql/378: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta, telefono, finestre nuove e richieste
// esterne bloccate; eventuali file scaricati in F244_DOWNLOAD.
// Prepara nella copia (come supabase_admin, trigger spenti): due clienti «PROVA378» (Alfa del rappresentante
// seguito dal capo, P.IVA 0937800000; Beta di nessuno), una sede, i presidi PROVA378-A1 (Alfa) e PROVA378-B1 (Beta),
// un intervento del tecnico di prova su Alfa, preventivo, commessa, fattura, DDT del tecnico, fornitore, progetto.
// 1. ogni ruolo (8 + capo dei rappresentanti) a 390 px: bottone 🔍 nella barra senza scorrimento orizzontale,
//    «PROVA378» → solo i gruppi dei tipi che il ruolo apre (tecnico: solo il presidio A1), nessun importo;
// 2. aperture: titolare cliente da 3 cifre della P.IVA (#/cliente/<id>), con Invio il primo risultato; tecnico
//    presidio A1 (pagina Presidi cercata sulla matricola); segreteria DDT (Documenti, riga evidenziata);
//    rappresentante preventivo (I miei preventivi); Acquisti fornitore (#/fornitore/<id>); a 1280 px «🔍 Cerca»;
// 3. senza sql/378 (ricerca_globale_attiva e cerca 404 simulati): nessun bottone, nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia f244...> F244_DOWNLOAD=<cartella>
//      node ricerca-globale.spec.js
'use strict';
//      node novita-emergenza.spec.js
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
const CARTELLA_OUT = CONF.F244_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f244');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F24.4';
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
    // prova «senza sql/378»: ricerca_globale_attiva e cerca rispondono come se mancassero
    if (stato.senzaSql && (p === '/rest/v1/rpc/ricerca_globale_attiva' || p === '/rest/v1/rpc/cerca')) return json(404, { code: 'PGRST202', message: 'Could not find the function public.' + p.split('/').pop() + ' (prova F24.4)' });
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
const SOLO = (CONF.SMOKE_SOLO_RUOLI || 'commerciale').split(',').map(x => x.trim()).filter(Boolean);
const diProva = u => /(^|[^a-z])(prova|test|smoke)/i.test([u.nome, u.cognome, u.email].join(' '));

async function apriSito(browser, url, senzaSql) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false, rpc: [], accetta: [], senzaSql: !!senzaSql };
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





async function sessioneCome(browser, url, u, largo, senzaSql) {
  const s = await apriSito(browser, url, senzaSql);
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



// ── Prova F24.4 ────────────────────────────────────────────────────────
const ATTESI = {
  titolare: 'cliente,sede,presidio,preventivo,progetto,commessa,fattura,fornitore',
  segreteria: 'cliente,sede,presidio,commessa,fattura,fornitore',
  contabile: 'fattura',
  capo_tecnico: 'cliente,sede,presidio,commessa',
  tecnico: 'presidio',
  commerciale: 'cliente,sede,preventivo,progetto,commessa,fattura,fornitore',
  rappresentante: 'cliente,sede,presidio,preventivo,progetto,commessa',
  capo_rappresentanti: 'cliente,sede,presidio,preventivo,progetto,commessa',
  ingegnere: 'cliente,sede,progetto'
};

async function cercaNelSito(s, testo) {
  await s.page.evaluate(() => apriRicercaGlobale());
  await s.page.waitForFunction(() => document.getElementById('m-ricerca').classList.contains('on'), { timeout: 5000 });
  await s.page.evaluate(() => { document.getElementById('ricerca-testo').value = ''; });
  await s.page.type('#ricerca-testo', testo);
  // risultati del testo scritto (non di un pezzo scritto prima)
  await s.page.waitForFunction(t => document.getElementById('ricerca-risultati').dataset.testo === t, { timeout: 15000 }, testo)
    .catch(async e => { throw new Error('ricerca «' + testo + '»: ' + await s.page.evaluate(() => document.getElementById('ricerca-testo').value + ' | ' + document.getElementById('ricerca-risultati').innerText.slice(0, 200))); });
  return s.page.evaluate(() => ({
    gruppi: [...document.querySelectorAll('#ricerca-risultati .ricerca-gruppo')].map(g => g.dataset.tipo),
    righe: [...document.querySelectorAll('#ricerca-risultati .ricerca-riga')].map(b => b.innerText.replace(/\s+/g, ' ').trim()),
    testo: document.getElementById('ricerca-risultati').innerText
  }));
}
const clicca = (s, re) => s.page.evaluate(src => {
  const r = new RegExp(src);
  const b = [...document.querySelectorAll('#ricerca-risultati .ricerca-riga')].find(x => r.test(x.innerText));
  if (b) b.click();
  return !!b;
}, re.source);

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  if (!/^f244/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f244...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  if (psql("select to_regprocedure('public.cerca(text)') is not null") !== 't') fermati('la copia non ha sql/378');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo,capo_rappresentanti&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.id).localeCompare(String(y.id)))[0];
  const rapp = utenti.filter(u => u.ruolo === 'rappresentante').sort((x, y) => (y.capo_rappresentanti - x.capo_rappresentanti) || String(x.id).localeCompare(String(y.id)));
  const capo = rapp[0], seguito = rapp[1];
  const tec = utenti.filter(u => u.ruolo === 'tecnico').sort((x, y) => String(x.id).localeCompare(String(y.id)))[0];
  if (!capo || !seguito || !tec) fermati('servono due rappresentanti e un tecnico');
  // dati di prova nella copia (prima si tolgono quelli di un giro precedente: solo nella copia f244)
  psqlAdmin(`set session_replication_role = replica;
    create temp table c378 as select id from public.clienti where ragione_sociale like 'PROVA378%';
    delete from public.fatture where cliente_id in (select id from c378);
    delete from public.commesse where cliente_id in (select id from c378);
    delete from public.preventivi where cliente_id in (select id from c378);
    delete from public.progetti_tecnici where cliente_id in (select id from c378);
    delete from public.ddt where cliente_id in (select id from c378);
    delete from public.ordini_lavoro where cliente_id in (select id from c378);
    delete from public.impianti where cliente_id in (select id from c378);
    delete from public.sedi_cliente where cliente_id in (select id from c378);
    delete from public.clienti where id in (select id from c378);
    delete from public.fornitori where ragione_sociale like 'PROVA378%';`);
  const ids = psqlAdmin(`set session_replication_role = replica;
    update public.utenti set capo_rappresentanti = true, seguito_dal_capo = false where id = ${q(capo.id)};
    update public.utenti set capo_rappresentanti = false, seguito_dal_capo = true where id = ${q(seguito.id)};
    with a as (insert into public.clienti (ragione_sociale, piva, citta, rappresentante_id) values ('PROVA378 Alfa Srl', '0937800000', 'Bergamo', ${q(seguito.id)}) returning id),
         b as (insert into public.clienti (ragione_sociale, piva, citta) values ('PROVA378 Beta Spa', '0555500000', 'Milano') returning id)
    select (select id from a) || ',' || (select id from b);`).split('\n').pop().split(',');
  const [cliA, cliB] = ids;
  const prev = psqlAdmin(`set session_replication_role = replica;
    insert into public.sedi_cliente (cliente_id, nome, via, citta) values (${q(cliA)}, 'PROVA378 Magazzino', 'Via Roma', 'Bergamo');
    insert into public.impianti (cliente_id, tipo, matricola, ubicazione, stato) values (${q(cliA)}, 'estintore', 'PROVA378-A1', 'Ingresso', 'ok'), (${q(cliB)}, 'estintore', 'PROVA378-B1', 'Scala', 'ok');
    insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, stato) values (${q(cliA)}, 'manutenzione', ${q(tec.id)}, 'completato');
    insert into public.ddt (cliente_id, tecnico_id, numero, data_emissione, causale) values (${q(cliA)}, ${q(tec.id)}, 99378011, current_date, 'Prova F24.4');
    insert into public.fornitori (ragione_sociale) values ('PROVA378 Ferramenta');
    insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato) values (${q(cliA)}, ${q(seguito.id)}, 'PROVA378 rilievo porte', 'porte_rei', 'Prova', 'bozza');
    insert into public.preventivi (cliente_id, numero, oggetto, rappresentante_id, stato, totale_imponibile) values (${q(cliA)}, 9937802, 'PROVA378 porte REI', ${q(seguito.id)}, 'inviato', 12345.67) returning id;`).split('\n').pop();
  psqlAdmin(`set session_replication_role = replica;
    insert into public.commesse (anno, numero, cliente_id, preventivo_id, titolo, stato, origine, importo_imponibile) values (2026, 937803, ${q(cliA)}, ${q(prev)}, 'PROVA378 porte REI magazzino', 'approvata', 'accettazione', 12345.67);
    insert into public.fatture (cliente_id, numero, data_emissione, stato, split_payment, origine, tipo_documento, totale, stato_pagamento) values (${q(cliA)}, 'PROVA378/F', current_date, 'bozza', false, 'scheda', 'fattura', 999.99, 'da_pagare');`);
  const fornitore = psql("select id from public.fornitori where ragione_sociale = 'PROVA378 Ferramenta'");
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const controllaErrori = (s, chi) => {
    const rete = s.stato.rete.filter(r => !rpcAttivaMancante(r) && r.status >= 500 || /\/rpc\/(cerca|ricerca_globale_attiva)/.test(r.dove));
    if (s.stato.erroriJs.length || rete.length) KO(chi + ': errori ' + JSON.stringify({ js: s.stato.erroriJs.slice(0, 3), rete: rete.slice(0, 3) }));
    if (s.stato.bloccate.length) ok(chi + ': richieste esterne bloccate ' + [...new Set(s.stato.bloccate)].join(', '));
  };
  try {
    // ── 1. ogni ruolo a 390 px ──
    const prove = Object.keys(ATTESI).map(r => [r, r === 'capo_rappresentanti' ? capo : r === 'rappresentante' ? seguito : r === 'tecnico' ? tec : primo(r)]);
    const soloRuoli = (CONF.RICERCA_SOLO_RUOLI || '').split(',').filter(Boolean);
    for (const [ruolo, u] of prove.filter(x => !soloRuoli.length || soloRuoli.includes(x[0]))) {
      if (!u) { KO('manca un utente ' + ruolo); continue; }
      const s = await sessioneCome(browser, url, u, 390);
      sessioni.push(s);
      const barra = await s.page.evaluate(() => { const b = document.getElementById('nav-cerca'); const r = b && b.getBoundingClientRect();
        return { c: !!b && getComputedStyle(b).display !== 'none', dentro: !!r && r.right <= window.innerWidth && r.left >= 0, largo: document.documentElement.scrollWidth, testo: b ? b.innerText.trim() : '' }; });
      if (!barra.c || !barra.dentro || barra.largo > 390) KO(ruolo + ': bottone 🔍 nella barra ' + JSON.stringify(barra));
      const r = await cercaNelSito(s, 'PROVA378');
      const gruppi = r.gruppi.join(',');
      if (gruppi !== ATTESI[ruolo]) KO(ruolo + ': gruppi «' + gruppi + '» invece di «' + ATTESI[ruolo] + '» ' + JSON.stringify(r.righe).slice(0, 300));
      else if (/€|12\.?345|999,99|999\.99/.test(r.testo)) KO(ruolo + ': importo nei risultati ' + r.testo.slice(0, 200));
      else if (ruolo === 'tecnico' && (r.righe.length !== 1 || !/PROVA378-A1/.test(r.righe[0]))) KO('tecnico: presidi trovati ' + JSON.stringify(r.righe));
      else if (/rappresentanti|rappresentante/.test(ruolo) && r.testo.includes('Beta')) KO(ruolo + ': trova il cliente di nessuno');
      else ok(ruolo + ' (390 px): 🔍 «' + barra.testo + '» nella barra, «PROVA378» → ' + gruppi + ' (' + r.righe.length + ' righe, nessun importo)' + (ruolo === 'tecnico' ? ': solo ' + r.righe[0] : ''));
      // matricola: il tecnico solo A1, gli altri ruoli con i presidi anche B1 (salvo il rappresentante)
      if (['tecnico', 'capo_tecnico', 'rappresentante'].includes(ruolo)) {
        const m = await cercaNelSito(s, 'PROVA378-');
        const attese = ruolo === 'capo_tecnico' ? 2 : 1;
        if (m.righe.length !== attese) KO(ruolo + ': matricole ' + JSON.stringify(m.righe)); else ok(ruolo + ': matricola «PROVA378-» → ' + m.righe.map(x => x.split(' ')[1]).join(', '));
      }
      if (ruolo === 'tecnico') {
        await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'ricerca-tecnico-390.png') });
        await cercaNelSito(s, 'PROVA378-A1');
        await clicca(s, /PROVA378-A1/);
        await attendi(600);
        await attendiQuiete(s.stato, 800, 20000);
        await s.page.waitForFunction(() => document.getElementById('psearch').value === 'PROVA378-A1', { timeout: 20000 }).catch(() => {});
        const p = await s.page.evaluate(() => ({ pag: document.querySelector('.page.on').id, cerca: document.getElementById('psearch').value, tab: document.getElementById('tc-pt').classList.contains('on'), righe: [...document.querySelectorAll('#ptbody tr')].map(t => t.innerText.replace(/\s+/g, ' ')) }));
        if (p.pag !== 'pg-presidi' || p.cerca !== 'PROVA378-A1' || !p.tab || p.righe.length !== 1 || !/PROVA378-A1/.test(p.righe[0])) KO('tecnico: apertura del presidio ' + JSON.stringify(p).slice(0, 300));
        else ok('tecnico: il presidio apre Presidi, vista tabella, cercata su PROVA378-A1 (1 riga)');
        const d = await cercaNelSito(s, '9937801');
        if (d.righe.length !== 1 || !/DDT n\. 99378011/.test(d.righe[0])) KO('tecnico: DDT ' + JSON.stringify(d.righe)); else ok('tecnico: il suo DDT dal numero');
      }
      if (ruolo === 'titolare') {
        const c = await cercaNelSito(s, '378');
        if (!c.righe.some(x => /PROVA378 Alfa Srl/.test(x) && /P\.IVA 0937800000/.test(x))) KO('titolare: P.IVA da 3 cifre ' + JSON.stringify(c.righe).slice(0, 300));
        await clicca(s, /PROVA378 Alfa Srl/);
        await attendiQuiete(s.stato, 900);
        const a = await s.page.evaluate(() => ({ pag: document.querySelector('.page.on').id, hash: location.hash, finestra: document.getElementById('m-ricerca').classList.contains('on') }));
        if (a.pag !== 'pg-cliente-detail' || a.hash !== '#/cliente/' + cliA || a.finestra) KO('titolare: apertura del cliente ' + JSON.stringify(a));
        else ok('titolare: «378» (3 cifre della P.IVA) → PROVA378 Alfa Srl, apre la scheda cliente ' + a.hash.replace(cliA, '<id>'));
        // Invio = primo risultato
        await cercaNelSito(s, 'PROVA378 Magazz');
        await s.page.keyboard.press('Enter');
        await attendiQuiete(s.stato, 900);
        const e = await s.page.evaluate(() => location.hash);
        if (e !== '#/cliente/' + cliA) KO('titolare: Invio sulla sede ' + e); else ok('titolare: Invio apre il primo risultato (la sede → scheda del suo cliente)');
        // freccia indietro
        await s.page.goBack(); await attendiQuiete(s.stato, 900);
      }
      if (ruolo === 'segreteria') {
        await cercaNelSito(s, '99378011');
        await clicca(s, /DDT n\. 99378011/);
        await s.page.waitForFunction(() => document.querySelector('#dtbody tr.ricerca-evidenzia'), { timeout: 20000 }).catch(() => {});
        const d = await s.page.evaluate(() => ({ pag: document.querySelector('.page.on').id, tab: document.getElementById('tc-dd').classList.contains('on'), ev: (document.querySelector('#dtbody tr.ricerca-evidenzia') || {}).innerText || '' }));
        if (d.pag !== 'pg-documenti' || !d.tab || !/99378011/.test(d.ev)) KO('segreteria: apertura del DDT ' + JSON.stringify(d)); else ok('segreteria: il DDT apre Documenti › DDT con la riga evidenziata');
      }
      if (ruolo === 'rappresentante') {
        const trovato = await cercaNelSito(s, '9937802');
        const cliccato = await clicca(s, /Preventivo n\. 9937802/);
        await attendiQuiete(s.stato, 1200);
        const p = await s.page.evaluate(() => ({ pag: document.querySelector('.page.on').id, cerca: (document.getElementById('cerca-prev-preventivi-rapp') || {}).value, toast: (document.getElementById('toast') || {}).innerText }));
        p.trovato = trovato.righe; p.cliccato = cliccato;
        if (p.pag !== 'pg-preventivi-rapp' || p.cerca !== '9937802') KO('rappresentante: apertura del preventivo ' + JSON.stringify(p)); else ok('rappresentante: il preventivo apre «I miei preventivi» cercato sul numero');
      }
      if (ruolo === 'commerciale') {
        await cercaNelSito(s, 'PROVA378 Ferr');
        await clicca(s, /PROVA378 Ferramenta/);
        await attendiQuiete(s.stato, 900);
        const f = await s.page.evaluate(() => ({ pag: document.querySelector('.page.on').id, hash: location.hash }));
        if (f.pag !== 'pg-fornitore-detail' || f.hash !== '#/fornitore/' + fornitore) KO('Acquisti: apertura del fornitore ' + JSON.stringify(f)); else ok('Acquisti: il fornitore apre la sua scheda');
      }
      controllaErrori(s, ruolo);
      await chiudi(s);
    }
    // ── 2b. titolare a 1280 px: «🔍 Cerca» con la scritta ──
    const sl = await sessioneCome(browser, url, primo('titolare'), 1280);
    sessioni.push(sl);
    const t = await sl.page.evaluate(() => document.getElementById('nav-cerca').innerText.trim());
    if (t !== '🔍 Cerca') KO('1280 px: bottone «' + t + '»'); else ok('titolare a 1280 px: bottone «🔍 Cerca»');
    await cercaNelSito(sl, 'PROVA378');
    await sl.page.screenshot({ path: path.join(CARTELLA_OUT, 'ricerca-titolare-1280.png') });
    controllaErrori(sl, 'titolare 1280');
    await chiudi(sl);
    // ── 3. senza sql/378 ──
    for (const ruolo of ['titolare', 'tecnico']) {
      const s = await sessioneCome(browser, url, ruolo === 'tecnico' ? tec : primo(ruolo), 390, true);
      sessioni.push(s);
      await attendi(800);
      const b = await s.page.evaluate(() => { const x = document.getElementById('nav-cerca'); return x ? getComputedStyle(x).display : 'assente'; });
      await s.page.evaluate(() => apriRicercaGlobale());
      const aperta = await s.page.evaluate(() => document.getElementById('m-ricerca').classList.contains('on'));
      if (b !== 'none' && b !== 'assente' || aperta || s.stato.erroriJs.length) KO('senza sql/378 ' + ruolo + ': ' + JSON.stringify({ b, aperta, js: s.stato.erroriJs }));
      else ok('senza sql/378 (' + ruolo + '): nessun bottone 🔍, nessun errore');
      await chiudi(s);
    }
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('FALLITO  ' + r));
  console.log(fallimenti.length ? 'FALLITO (' + fallimenti.length + ')' : 'TUTTO OK (' + righe.length + ' controlli)');
  process.exit(fallimenti.length ? 1 : 0);
})();
