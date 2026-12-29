#!/usr/bin/env node
// F24.8 Scheda cliente e scheda sede complete (js/09, js/195, sql/382). Chrome headless, SOLO DATABASE LOCALE (una copia
// f248_... con sql/96, 114, 124 e 382: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta, telefono, finestre
// nuove e richieste esterne bloccate (come test/filtro-rete.js); schermate e download in F248_DOWNLOAD.
// 1. titolare: tab nuove del cliente; dal cliente un tocco apre un suo preventivo (Preventivi › Apri) e una sua commessa
//    (Commesse › Apri); «🏢 Apri la scheda della sede» con l'indirizzo #/sede/<id>, Collegati, tab;
// 2. titolare: ZTL 20 € dalla scheda della sede (📍 Dati della sede) → diritto di uscita del preventivo con 20 €; ZTL a
//    35 € → il diritto di uscita successivo propone 35 € e il conto cambia; registro delle modifiche con prima e dopo;
// 3. segreteria: «✏️ Cambia referente» con «aggiorna nelle pratiche aperte» → la commessa aperta mostra il nuovo;
// 4. capo tecnico: avviso «👤 Referente della sede cambiato», si apre la scheda della sede, la scheda Cantiere della
//    commessa mostra il nuovo referente; niente «Cambia referente», niente tab Preventivi e Fatture;
// 5. rappresentante a 390 px: Preventivi › Apri («I miei preventivi»), Commesse › Apri, Fatture e incassi, cambio
//    referente SENZA aggiornare le pratiche (Annulla): la commessa resta com'era;
// 6. titolare: Modifica cliente con referente e IBAN nuovi → avviso «🧾 Dati del cliente cambiati»;
// 7. senza sql/382 (RPC 404 simulate): scheda della sede senza referente e senza avvisi, salvataggio del cliente come prima.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_JWT_SECRET=<segreto della copia>
//      SMOKE_DB_NAME=<copia f248_...> F248_DOWNLOAD=<cartella> node scheda-sede.spec.js
// La copia si butta dopo: la prova lascia referenti, avvisi e dati della sede di prova.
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
const CARTELLA_OUT = CONF.F248_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f248');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F24.8';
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
    // prova «senza sql/382»: le funzioni di sql/382 rispondono come se mancassero
    if (stato.senza382 && /^\/rest\/v1\/rpc\/(scheda_sede_attiva|cambia_referente_sede|avvisa_cambio_cliente|registro_sede)$/.test(p)) return json(404, { code: 'PGRST202', message: 'Could not find the function public.' + p.split('/').pop() + ' (prova F24.8)' });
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

async function apriSito(browser, url, senza382) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false, rpc: [], accetta: [], senza382: !!senza382 };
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





async function sessioneCome(browser, url, u, largo, senza382) {
  const s = await apriSito(browser, url, senza382);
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




const SEGNO = 'Prova F24.8';
const visibile = (s, id) => s.page.evaluate(i => { const e = document.getElementById(i); return !!(e && e.offsetParent !== null); }, id);
const paginaOn = s => s.page.evaluate(() => (document.querySelector('.page.on') || {}).id || '');
async function aspettaPagina(s, id, ms) { await s.page.waitForFunction(i => { const p = document.getElementById(i); return p && p.classList.contains('on'); }, { timeout: ms || 15000 }, id); await attendiQuiete(s.stato, 500); }
async function clicTab(s, testo) {
  const ok2 = await s.page.evaluate(t => { const b = [...document.querySelectorAll('.page.on .tabs .tab')].find(x => x.textContent.includes(t) && x.offsetParent !== null); if (!b) return false; b.click(); return true; }, testo);
  await attendiQuiete(s.stato, 500);
  return ok2;
}
async function apriCliente(s, id) { await s.page.evaluate(i => openClienteDetail(i), id); await aspettaPagina(s, 'pg-cliente-detail'); await attendiQuiete(s.stato, 800); }
async function apriSede(s, id) {
  const fatto = await s.page.evaluate(i => { const b = document.querySelector('[data-apri-sede="' + i + '"]'); if (!b || b.offsetParent === null) return false; b.click(); return true; }, id);
  if (!fatto) return false;
  await aspettaPagina(s, 'pg-sede-detail');
  await s.page.waitForFunction(() => document.getElementById('sd-registro') && !document.querySelector('#sd-registro .load'), { timeout: 15000 });
  await attendiQuiete(s.stato, 600);
  return true;
}
async function salvaZtl(s, sede, euroZtl) {
  await s.page.evaluate(() => { const b = document.querySelector('#sd-dati [data-dati-sede-riga] button'); b.click(); });
  await s.page.waitForFunction(() => document.getElementById('m-dati-sede') && document.getElementById('m-dati-sede').classList.contains('on'), { timeout: 10000 });
  await s.page.evaluate(e => { ge('ds-km').value = '50'; ge('ds-min').value = '60'; ge('ds-ztl').checked = true; ge('ds-ztl-euro').value = e; }, euroZtl);
  await s.page.click('#ds-salva');
  await s.page.waitForFunction(() => !document.getElementById('m-dati-sede').classList.contains('on'), { timeout: 10000 });
  await attendiQuiete(s.stato, 1000);
}
async function dirittoUscita(s, prev, sede) {
  await s.page.evaluate(p => openPreventivoDetail(p), prev);
  await aspettaPagina(s, 'pg-preventivo-detail');
  await attendiQuiete(s.stato, 800);
  await s.page.evaluate(() => apriDirittoUscita({ origine: 'preventivo' }));
  await s.page.waitForFunction(() => document.getElementById('m-diritto-uscita').classList.contains('on') && document.querySelector('#du-sede option[value]:not([value=""])'), { timeout: 10000 });
  return s.page.evaluate(id => { ge('du-sede').value = id; sedeDirittoUscitaScelta(); return { spese: ge('du-spese').value, km: ge('du-km').value, conto: ge('du-risultato').innerText }; }, sede);
}

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  if (!/^f248_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f248_...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  if (psql("select to_regprocedure('public.cambia_referente_sede(uuid,text,text,text,text,boolean)') is not null and to_regprocedure('public.salva_dati_sede(uuid,jsonb)') is not null") !== 't') fermati('la copia non ha sql/124 e sql/382');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r || (r === 'titolare' && u.ruolo === 'informatico'))
    .sort((x, y) => ((y.ruolo === r) - (x.ruolo === r)) || (diProva(y) - diProva(x)) || String(x.id).localeCompare(String(y.id)))[0];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    const tit = primo('titolare'), seg = primo('segreteria'), ct = primo('capo_tecnico'), rap = primo('rappresentante');
    // dati di prova: una commessa aperta con la sede, il suo preventivo e il suo cliente (del rappresentante)
    const riga = psql("select c.id || '|' || c.sede_id || '|' || c.cliente_id || '|' || c.preventivo_id || '|' || c.codice from public.commesse c where c.sede_id is not null and c.stato not in ('chiusa','annullata') order by c.creato_il limit 1").split('|');
    const [K, S, C, P, codice] = riga;
    if (!K) throw new Error('nessuna commessa aperta con la sede nella copia');
    psqlAdmin("update public.clienti set rappresentante_id = " + q(rap.id) + ", referente_nome = 'Mario Vecchio', referente_telefono = '050 111' where id = " + q(C) + ";" +
      "update public.preventivi set rappresentante_id = " + q(rap.id) + " where id = " + q(P) + ";" +
      "update public.commesse set cantiere_referente_nome = 'Mario Vecchio', cantiere_referente_telefono = '050 111' where id = " + q(K) + ";" +
      "update public.avvisi set stato = 'annullato', esito = 'prova', chiuso_il = now() where stato = 'aperto' and tipo in ('referente_sede_cambiato','dati_cliente_cambiati');");
    const numeroP = psql('select numero from public.preventivi where id = ' + q(P));

    // ── 1. titolare: tab nuove, preventivo e commessa in un tocco, scheda della sede ──
    const st = await sessioneCome(browser, url, tit, LARGHEZZA);
    sessioni.push(st);
    await apriCliente(st, C);
    const tabs = await st.page.evaluate(() => ['cd-tab-preventivi', 'cd-tab-fatture', 'cd-tab-richieste', 'cd-tab-fascicolo'].map(i => !!(ge(i) && ge(i).offsetParent !== null)));
    if (tabs.some(x => !x)) KO('titolare: tab nuove non tutte visibili ' + JSON.stringify(tabs)); else ok('titolare: tab 🧾 Preventivi, 💶 Fatture e incassi, 📨 Richieste e reclami, 📚 Fascicolo');
    await clicTab(st, 'Preventivi');
    await st.page.waitForFunction(() => !document.querySelector('#cd-preventivi .load'), { timeout: 10000 });
    const nPrev = await st.page.evaluate(p => { const b = document.querySelector('#cd-preventivi button[data-apri="preventivo"][data-id="' + p + '"]'); return { n: document.querySelectorAll('#cd-preventivi .cd-riga-tab').length, b: !!b }; }, P);
    const attesiPrev = psql('select count(*) from public.preventivi where cliente_id = ' + q(C));
    if (String(nPrev.n) !== attesiPrev || !nPrev.b) KO('titolare: preventivi del cliente ' + JSON.stringify(nPrev) + ' attesi ' + attesiPrev);
    await st.page.click('#cd-preventivi button[data-apri="preventivo"][data-id="' + P + '"]');
    await aspettaPagina(st, 'pg-preventivo-detail');
    const hashP = await st.page.evaluate(() => location.hash);
    if (hashP !== '#/preventivo/' + P) KO('titolare: preventivo aperto con indirizzo ' + hashP); else ok('titolare: dal cliente un tocco su «Apri ›» apre il preventivo n. ' + numeroP + ' (#/preventivo/…), ' + attesiPrev + ' preventivi nella tab');
    await apriCliente(st, C);
    await clicTab(st, 'Commesse');
    await st.page.waitForFunction(() => !document.querySelector('#cd-commesse-lista .load'), { timeout: 10000 });
    const bk = await st.page.evaluate(k => { const b = [...document.querySelectorAll('#cd-commesse-lista button')].find(x => (x.getAttribute('onclick') || '').includes(k)); if (!b) return false; b.click(); return true; }, K);
    if (!bk) KO('titolare: commessa non trovata nella tab Commesse');
    else {
      await aspettaPagina(st, 'pg-commessa-detail');
      const h = await st.page.evaluate(() => location.hash);
      if (!/^#\/(commessa|cantiere)\//.test(h) || !h.endsWith(K)) KO('titolare: commessa con indirizzo ' + h); else ok('titolare: un tocco su «Apri» apre la commessa ' + codice);
    }
    // fatture e incassi, richieste, fascicolo
    await apriCliente(st, C);
    await clicTab(st, 'Fatture e incassi');
    await st.page.waitForFunction(() => !document.querySelector('#cd-fatture .load'), { timeout: 10000 });
    const fat = await st.page.evaluate(() => ge('cd-fatture').innerText);
    if (!/Da incassare/.test(fat) || !/Fatture/.test(fat)) KO('titolare: tab Fatture e incassi ' + fat.slice(0, 120)); else ok('titolare: 💶 Fatture e incassi (fatturato, da incassare, scaduto, rate, fatture)');
    await clicTab(st, 'Richieste e reclami');
    await st.page.waitForFunction(() => !document.querySelector('#cd-richieste .load'), { timeout: 10000 });
    await clicTab(st, 'Fascicolo');
    await st.page.waitForFunction(() => !document.querySelector('#cd-fascicolo .load'), { timeout: 10000 });
    const fasc = await st.page.evaluate(s => !!document.querySelector('#cd-fascicolo [data-apri-sede="' + s + '"]'), S);
    if (!fasc) KO('titolare: fascicolo senza la sede'); else ok('titolare: 📚 Fascicolo diviso per sede con «🏢 Apri la sede»');
    await clicTab(st, 'Anagrafica');
    if (!(await apriSede(st, S))) KO('titolare: manca «🏢 Apri la scheda della sede»');
    const sedeInfo = await st.page.evaluate(() => ({ h: location.hash, tit: ge('sd-nome').textContent, col: !!document.querySelector('#sd-scheda-oggetto [data-collegato^="cliente:"]'), dati: !!document.querySelector('#sd-dati [data-dati-sede-riga] button'), ref: !!ge('sd-btn-referente') }));
    if (sedeInfo.h !== '#/sede/' + S || !sedeInfo.col || !sedeInfo.dati || !sedeInfo.ref) KO('titolare: scheda della sede ' + JSON.stringify(sedeInfo)); else ok('titolare: scheda della sede «' + sedeInfo.tit + '» (#/sede/…), Collegati col cliente, «📍 Dati della sede», «✏️ Cambia referente»');
    for (const [tab, box] of [['Presidi', 'sd-presidi-content'], ['Interventi', 'sd-interventi-content'], ['Commesse', 'sd-commesse-content'], ['Fascicolo', 'sd-fascicolo-content']]) {
      await clicTab(st, tab);
      await st.page.waitForFunction(b => !document.querySelector('#' + b + ' .load'), { timeout: 10000 }, box);
    }
    const comm = await st.page.evaluate(k => !!document.querySelector('#sd-commesse-content [data-referente-commessa="' + k + '"]'), K);
    const presDb = psql('select count(*) from public.impianti where sede_id = ' + q(S) + ' and eliminato_il is null');
    await clicTab(st, 'Presidi');
    const presSito = await st.page.evaluate(() => document.querySelectorAll('#sd-presidi-content tbody tr').length);
    if (!comm || String(presSito) !== presDb) KO('titolare: tab della sede (commessa ' + comm + ', presidi ' + presSito + '/' + presDb + ')'); else ok('titolare: tab della sede: ' + presDb + ' presidi (filtro sede), interventi, commesse col referente del cantiere, fascicolo');
    await clicTab(st, 'Sede e accessi');

    // ── 2. ZTL dalla scheda della sede → diritto di uscita del preventivo ──
    await salvaZtl(st, S, '20');
    const ztl1 = psql('select accesso_ztl_euro || \'|\' || spese_accesso_euro from public.sedi_cliente where id = ' + q(S));
    const u1 = await dirittoUscita(st, P, S);
    await st.page.evaluate(() => closeM('m-diritto-uscita'));
    await st.page.evaluate(i => apriCollegatoScheda('sede', i), S);
    await aspettaPagina(st, 'pg-sede-detail');
    await st.page.waitForFunction(() => document.querySelector('#sd-dati [data-dati-sede-riga] button'), { timeout: 10000 });
    await salvaZtl(st, S, '35');
    const u2 = await dirittoUscita(st, P, S);
    await st.page.evaluate(() => closeM('m-diritto-uscita'));
    if (!/^20(\.00)?\|20/.test(ztl1) || !/^20/.test(u1.spese) || !/^35/.test(u2.spese) || u1.conto === u2.conto) KO('ZTL → diritto di uscita: db ' + ztl1 + ', prima ' + JSON.stringify(u1) + ', dopo ' + JSON.stringify(u2));
    else ok('ZTL dalla scheda della sede: 20 € → il diritto di uscita del preventivo propone 20 € di spese di accesso; ZTL a 35 € → il successivo propone 35 € e il conto cambia');
    await st.page.evaluate(i => apriCollegatoScheda('sede', i), S);
    await aspettaPagina(st, 'pg-sede-detail');
    await st.page.waitForFunction(() => document.querySelector('#sd-registro [data-registro-campo="accesso_ztl_euro"]'), { timeout: 10000 }).catch(() => {});
    const reg = await st.page.evaluate(() => [...document.querySelectorAll('#sd-registro [data-registro-campo="accesso_ztl_euro"]')].map(r => r.innerText));
    if (!reg.some(t => /20.*→.*35/.test(t))) KO('registro della sede senza la ZTL da 20 a 35: ' + JSON.stringify(reg)); else ok('registro delle modifiche nella scheda della sede: ZTL «20 → 35» con chi e quando');
    await st.page.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-scheda-sede.png'), fullPage: true });
    await chiudi(st);

    // ── 3. segreteria: cambia referente e aggiorna nelle pratiche aperte ──
    const ss = await sessioneCome(browser, url, seg, LARGHEZZA);
    sessioni.push(ss);
    await ss.page.evaluate(i => apriCollegatoScheda('sede', i), S);
    await aspettaPagina(ss, 'pg-sede-detail');
    await ss.page.waitForFunction(() => ge('sd-btn-referente'), { timeout: 10000 });
    await ss.page.click('#sd-btn-referente');
    await ss.page.evaluate(() => { ge('sd-ref-nome').value = 'Bruno Nuovo'; ge('sd-ref-ruolo').value = 'Responsabile manutenzione'; ge('sd-ref-tel').value = '333 1234567'; ge('sd-ref-email').value = 'bruno@esempio.it'; });
    ss.stato.dialoghi.length = 0;
    await ss.page.click('#sd-ref-salva');
    await attendiQuiete(ss.stato, 1500);
    const domanda = ss.stato.dialoghi.join(' ');
    const kRef = psql('select cantiere_referente_nome from public.commesse where id = ' + q(K));
    const avvCt = psql("select count(*) from public.avvisi where tipo = 'referente_sede_cambiato' and destinatario_ruolo = 'capo_tecnico' and stato = 'aperto' and rif_id = " + q(S));
    if (!/pratiche aperte/.test(domanda) || kRef !== 'Bruno Nuovo' || avvCt !== '1') KO('segreteria: cambio referente (domanda «' + domanda.slice(0, 80) + '», commessa ' + kRef + ', avvisi ' + avvCt + ')');
    else ok('segreteria: «✏️ Cambia referente» → «Aggiornare il referente anche nelle pratiche aperte?» OK → la commessa ' + codice + ' ha Bruno Nuovo, avviso al capo tecnico');
    await clicTab(ss, 'Commesse');
    await ss.page.waitForFunction(() => !document.querySelector('#sd-commesse-content .load'), { timeout: 10000 });
    const refSito = await ss.page.evaluate(k => (document.querySelector('[data-referente-commessa="' + k + '"]') || {}).textContent, K);
    if (refSito !== 'Bruno Nuovo') KO('segreteria: tab Commesse della sede con ' + refSito); else ok('segreteria: tab 📁 Commesse della sede mostra il nuovo referente del cantiere');
    await chiudi(ss);

    // ── 4. capo tecnico: avviso, scheda della sede, scheda Cantiere ──
    const sc = await sessioneCome(browser, url, ct, LARGHEZZA);
    sessioni.push(sc);
    const av = await sc.page.evaluate(async s => { const r = await db.rpc('miei_avvisi', { p_tutti: false, p_chiusi: false }); return (r.data || []).filter(a => a.tipo === 'referente_sede_cambiato' && a.rif_id === s).map(a => a.testo); }, S);
    if (av.length !== 1 || !/Bruno Nuovo/.test(av[0]) || !/Aggiornato in 1 commessa/.test(av[0])) KO('capo tecnico: avviso ' + JSON.stringify(av)); else ok('capo tecnico: avviso «👤 Referente della sede cambiato»: «' + av[0].slice(0, 110) + '…»');
    const apribile = await sc.page.evaluate(() => { const x = schedaRecordAvviso({ rif_tabella: 'sedi_cliente', rif_id: 'x' }); return x ? x.oggetto : null; });
    await sc.page.evaluate(i => apriCollegatoScheda('sede', i), S);
    await aspettaPagina(sc, 'pg-sede-detail');
    await attendiQuiete(sc.stato, 1000);
    const ctSede = await sc.page.evaluate(() => ({ ref: (ge('sd-referente-testo') || {}).textContent || '', btn: !!ge('sd-btn-referente'), reg: !document.querySelector('#sd-registro .al2') && !!document.querySelector('#sd-registro [data-registro-campo]') }));
    if (apribile !== 'sede' || !/Bruno Nuovo/.test(ctSede.ref) || ctSede.btn || !ctSede.reg) KO('capo tecnico: scheda della sede ' + JSON.stringify(ctSede) + ' apribile ' + apribile);
    else ok('capo tecnico: l\'avviso apre la scheda della sede: referente Bruno Nuovo, registro leggibile, senza «Cambia referente»');
    await sc.page.evaluate(k => openCommessaDetail(k), K);
    await aspettaPagina(sc, 'pg-commessa-detail');
    await attendiQuiete(sc.stato, 1500);
    const cant = await sc.page.evaluate(() => document.getElementById('pg-commessa-detail').innerText);
    if (!/Bruno Nuovo/.test(cant)) KO('capo tecnico: la commessa aperta non mostra il nuovo referente'); else ok('capo tecnico: la commessa aperta (scheda Cantiere) mostra il referente nuovo Bruno Nuovo');
    await sc.page.screenshot({ path: path.join(CARTELLA_OUT, 'capo-tecnico-commessa.png') });
    await apriCliente(sc, C);
    const tabsCt = await sc.page.evaluate(() => ['cd-tab-preventivi', 'cd-tab-fatture', 'cd-tab-richieste', 'cd-tab-fascicolo'].map(i => !!(ge(i) && ge(i).offsetParent !== null)));
    if (JSON.stringify(tabsCt) !== '[false,false,true,true]') KO('capo tecnico: tab del cliente ' + JSON.stringify(tabsCt)); else ok('capo tecnico: tab Richieste e reclami e Fascicolo, niente Preventivi né Fatture');
    const consoleCt = await daConsole(sc, "const r = await db.rpc('cambia_referente_sede', { p_sede_id: '" + S + "', p_nome: 'Console', p_ruolo: null, p_telefono: null, p_email: null, p_aggiorna_pratiche: true }); return r.error ? r.error.code : 'riuscita';");
    if (consoleCt !== '42501') KO('capo tecnico: cambia_referente_sede da console ' + consoleCt); else ok('capo tecnico: cambio del referente dalla console rifiutato (42501)');
    sc.stato.rete = sc.stato.rete.filter(r => !/cambia_referente_sede/.test(r.dove));
    await chiudi(sc);

    // ── 5. rappresentante a 390 px ──
    const sr = await sessioneCome(browser, url, rap, 390);
    sessioni.push(sr);
    await apriCliente(sr, C);
    await clicTab(sr, 'Preventivi');
    await sr.page.waitForFunction(() => !document.querySelector('#cd-preventivi .load'), { timeout: 10000 });
    const bp = await sr.page.evaluate(p => { const b = document.querySelector('#cd-preventivi button[data-apri="preventivo"][data-id="' + p + '"]'); if (!b) return false; b.click(); return true; }, P);
    if (!bp) KO('rappresentante: preventivo non nella tab');
    else {
      await aspettaPagina(sr, 'pg-preventivi-rapp');
      const cerca = await sr.page.evaluate(() => (ge('cerca-prev-preventivi-rapp') || {}).value);
      if (cerca !== numeroP) KO('rappresentante: «I miei preventivi» cercato ' + cerca); else ok('rappresentante (390 px): un tocco su «Apri ›» porta a «I miei preventivi» col preventivo n. ' + numeroP);
    }
    await apriCliente(sr, C);
    await clicTab(sr, 'Commesse');
    await sr.page.waitForFunction(() => !document.querySelector('#cd-commesse-lista .load'), { timeout: 10000 });
    const bkr = await sr.page.evaluate(k => { const b = [...document.querySelectorAll('#cd-commesse-lista button')].find(x => (x.getAttribute('onclick') || '').includes(k)); if (!b) return false; b.click(); return true; }, K);
    if (!bkr) KO('rappresentante: commessa non nella tab'); else { await aspettaPagina(sr, 'pg-commessa-detail'); ok('rappresentante: un tocco apre la commessa ' + codice); }
    await apriCliente(sr, C);
    await clicTab(sr, 'Fatture e incassi');
    await sr.page.waitForFunction(() => !document.querySelector('#cd-fatture .load'), { timeout: 10000 });
    const tabsR = await sr.page.evaluate(() => ['cd-tab-preventivi', 'cd-tab-fatture', 'cd-tab-richieste', 'cd-tab-fascicolo'].map(i => !!(ge(i) && ge(i).style.display !== 'none')));
    if (JSON.stringify(tabsR) !== '[true,true,false,true]') KO('rappresentante: tab ' + JSON.stringify(tabsR)); else ok('rappresentante: tab Preventivi, Fatture e incassi, Fascicolo (niente Richieste e reclami)');
    await clicTab(sr, 'Anagrafica');
    if (!(await apriSede(sr, S))) KO('rappresentante: scheda della sede non si apre');
    await sr.page.click('#sd-btn-referente');
    await sr.page.evaluate(() => { ge('sd-ref-nome').value = 'Carlo Rappresentante'; ge('sd-ref-tel').value = '348 000111'; });
    sr.stato.rispondiNo = true;
    await sr.page.click('#sd-ref-salva');
    await attendiQuiete(sr.stato, 1500);
    sr.stato.rispondiNo = false;
    const kRef2 = psql('select cantiere_referente_nome from public.commesse where id = ' + q(K));
    const sRef2 = psql('select referente_nome from public.sedi_cliente where id = ' + q(S));
    const avv2 = psql("select testo from public.avvisi where tipo = 'referente_sede_cambiato' and destinatario_ruolo = 'capo_tecnico' and stato = 'aperto' and rif_id = " + q(S));
    if (sRef2 !== 'Carlo Rappresentante' || kRef2 !== 'Bruno Nuovo' || !/da controllare/.test(avv2)) KO('rappresentante: referente senza pratiche (sede ' + sRef2 + ', commessa ' + kRef2 + ', avviso ' + avv2.slice(0, 80) + ')');
    else ok('rappresentante: cambio referente con «Annulla» = solo la sede; la commessa resta con Bruno Nuovo; l\'avviso dice «da controllare»');
    await sr.page.screenshot({ path: path.join(CARTELLA_OUT, 'rappresentante-scheda-sede.png'), fullPage: true });
    await chiudi(sr);

    // ── 6. titolare: referente e IBAN del cliente ──
    const st2 = await sessioneCome(browser, url, tit, LARGHEZZA);
    sessioni.push(st2);
    await apriCliente(st2, C);
    await st2.page.evaluate(i => editCliById(i), C);
    await st2.page.waitForFunction(() => ge('m-cli').classList.contains('on'), { timeout: 10000 });
    await attendiQuiete(st2.stato, 600);
    await st2.page.evaluate(() => { ge('mc4').value = 'Dario Dopo'; ge('mc5').value = '0587 444'; ge('mf10').value = 'IT60X0542811101000000123456'; });
    st2.stato.dialoghi.length = 0;
    await st2.page.evaluate(() => saveCli());
    await attendiQuiete(st2.stato, 2000);
    const avv3 = psql("select count(*) from public.avvisi where tipo = 'dati_cliente_cambiati' and stato = 'aperto' and rif_id = " + q(C) + " and testo like '%referente e dati di fatturazione%' and testo like '%Dario Dopo%'");
    if (avv3 !== '2' || !st2.stato.dialoghi.some(d => /pratiche aperte/.test(d))) KO('titolare: avviso dei dati del cliente ' + avv3 + ' ' + JSON.stringify(st2.stato.dialoghi));
    else ok('titolare: Modifica cliente con referente e IBAN nuovi → conferma per le commesse aperte e avviso «🧾 Dati del cliente cambiati» a capo tecnico e segreteria');
    await chiudi(st2);

    // ── 7. senza sql/382 ──
    const sz = await sessioneCome(browser, url, seg, LARGHEZZA, true);
    sessioni.push(sz);
    await apriCliente(sz, C);
    if (!(await apriSede(sz, S))) KO('senza sql/382: la scheda della sede non si apre');
    const z = await sz.page.evaluate(() => ({ btn: !!ge('sd-btn-referente'), ref: ge('sd-referente').innerText, reg: ge('sd-registro').innerText }));
    await sz.page.evaluate(i => editCliById(i), C);
    await sz.page.waitForFunction(() => ge('m-cli').classList.contains('on'), { timeout: 10000 });
    await attendiQuiete(sz.stato, 600);
    await sz.page.evaluate(() => { ge('mc4').value = 'Elena Senza'; });
    sz.stato.dialoghi.length = 0;
    await sz.page.evaluate(() => saveCli());
    await attendiQuiete(sz.stato, 1500);
    const salvato = psql('select referente_nome from public.clienti where id = ' + q(C));
    if (z.btn || !/aggiornamento del database/.test(z.ref) || !/aggiornamento del database/.test(z.reg) || salvato !== 'Elena Senza' || sz.stato.dialoghi.length || sz.stato.rpc.includes('avvisa_cambio_cliente'))
      KO('senza sql/382: ' + JSON.stringify(z).slice(0, 200) + ' salvato ' + salvato + ' dialoghi ' + sz.stato.dialoghi.length);
    else ok('senza sql/382: scheda della sede senza «Cambia referente» (referente del cliente), registro «con l\'aggiornamento del database», cliente salvato come prima senza domande né avvisi');
    sz.stato.rete = sz.stato.rete.filter(r => !/scheda_sede_attiva/.test(r.dove));

    sessioni.forEach(s => {
      s.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      // la copia del template f2110_base non ha i SQL di altri moduli già in produzione (es. sql/120, 146, 161): le loro
      // RPC rispondono 404 aprendo cliente e preventivo, come prima di questa task. Restano errori quelle di sql/382.
      const altroModulo = r => Number(r.status) === 404 && /Could not find the function/.test(r.msg) && !/scheda_sede_attiva|cambia_referente_sede|avvisa_cambio_cliente|registro_sede|salva_dati_sede/.test(r.dove);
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
