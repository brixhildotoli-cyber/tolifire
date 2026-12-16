#!/usr/bin/env node
// Unità di misura delle voci del preventivo come menu (richiesta di Erika del
// 12/11, js/18, NESSUN SQL), Chrome headless con puppeteer-core, SOLO DATABASE
// LOCALE (test/locale/avvia-db-locale.sh, container toli-smoke-db).
// Acquisti apre una sua bozza (una voce salvata con "mq") e:
//  1. "+ Aggiungi voce": menu su "Scegli…", quantità vuota;
//  2. sceglie m², quantità 133, prezzo 35: totale cliente 4.655,00 e
//     etichetta "€ al m²";
//  3. prezzo con quantità vuota: scritta rossa "Manca la quantità";
//  4. "a corpo": quantità 1 bloccata con la nota; di nuovo m²: riabilitata, 1;
//  5. "Altro (scrivi tu)" + "cad": salvato "cad";
//  6. salva e riapre: valori uguali; la voce con "mq" si vede m² e nel
//     database resta "mq" (non toccata).
// Alla fine il preventivo di prova si toglie.
// Uso: cd test && node voci-um-menu.spec.js   (uscita 0 = TUTTO OK)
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
const CARTELLA_OUT = CONF.VOCI_UM_DOWNLOAD || path.join(os.tmpdir(), 'toli-voci-um-menu');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA UNITA DI MISURA';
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

const VOCE_MQ = 'VOCEUM-MQ Controsoffitto REI 120';
const VOCE_NUOVA = 'VOCEUM-NUOVA Pareti in cartongesso';

async function apriEditor(s, preventivoId) {
  await s.page.evaluate(async id => { await openPreventivoDetail(id); }, preventivoId);
  await attendiQuiete(s.stato, 1200);
  await s.page.evaluate(() => { const t = [...document.querySelectorAll('#pg-preventivo-detail .tab')].find(x => /pvd-costi/.test(x.getAttribute('onclick') || '')); if (t) t.click(); });
  await s.page.waitForSelector('#pvd-costi-content .pvv-um', { timeout: 20000 });
  await attendiQuiete(s.stato, 600);
}
// Campi della voce n (0, 1...) nell'editor
async function voce(s, n) {
  return s.page.evaluate(n => {
    const card = [...document.querySelectorAll('#pvd-costi-content .card')].filter(c => c.querySelector('.pvv-um'))[n];
    if (!card) return null;
    const q = card.querySelector('.pvv-quantita'), um = card.querySelector('.pvv-um'), altro = card.querySelector('.pvv-um-altro');
    const avviso = card.querySelector('.pvv-manca-quantita');
    return { um: um.value, umTesto: um.options[um.selectedIndex].text, altro: altro ? altro.value : null, q: q.value, qBloccata: q.disabled,
      notaCorpo: !!card.querySelector('.pvv-nota-corpo'), avviso: !!avviso && avviso.style.display !== 'none',
      totale: (card.querySelector('[id^="pvv-vendita-riga-"]') || {}).textContent || '', testo: card.innerText };
  }, n);
}
async function scegli(s, n, valore) {
  await s.page.evaluate((n, valore) => {
    const card = [...document.querySelectorAll('#pvd-costi-content .card')].filter(c => c.querySelector('.pvv-um'))[n];
    const sel = card.querySelector('.pvv-um'); sel.value = valore; sel.dispatchEvent(new Event('change', { bubbles: true }));
  }, n, valore);
  await attendi(150);
}
async function scriviCampo(s, n, classe, testo) {
  await s.page.evaluate((n, classe, testo) => {
    const card = [...document.querySelectorAll('#pvd-costi-content .card')].filter(c => c.querySelector('.pvv-um'))[n];
    const el = card.querySelector(classe); el.value = testo; el.dispatchEvent(new Event('input', { bubbles: true }));
  }, n, classe, testo);
  await attendi(100);
}
async function scriviDescrizione(s, n, testo) {
  await s.page.evaluate((n, testo) => {
    const card = [...document.querySelectorAll('#pvd-costi-content .card')].filter(c => c.querySelector('.pvv-um'))[n];
    const el = [...card.querySelectorAll('input')].find(i => /'descrizione'/.test(i.getAttribute('oninput') || ''));
    el.value = testo; el.dispatchEvent(new Event('input', { bubbles: true }));
  }, n, testo);
}
async function salva(s) {
  await s.page.evaluate(() => { const b = [...document.querySelectorAll('#pvd-costi-content button')].find(x => /salvaVociPreventivo/.test(x.getAttribute('onclick') || '')); b.click(); });
  await attendiQuiete(s.stato, 1500);
}

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const com = primo('commerciale');
  if (!com) fermati('serve un utente Acquisti attivo');

  const cliente = psql("select id from public.clienti where eliminato_il is null order by ragione_sociale limit 1");
  const prevId = psql("insert into public.preventivi (cliente_id, commerciale_id, stato, totale_imponibile, iva_perc) values (" + q(cliente) + ", " + q(com.id) + ", 'bozza', 200, 22) returning id").split('\n')[0];
  psql("insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento) values (" +
    q(prevId) + ", 'materiale', " + q(VOCE_MQ) + ", 'mq', 10, 12, 20, 0)");
  righe.push('preparato: bozza di Acquisti (' + com.email + ') con una voce salvata con "mq"');

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  let s;
  try {
    s = await apriSito(browser, url);
    await login(s, com);
    await apriEditor(s, prevId);

    // voce esistente "mq" → m², senza toccarla
    let v0 = await voce(s, 0);
    if (!v0 || v0.um !== 'm²' || v0.altro !== null) KO('voce "mq": menu ' + JSON.stringify(v0 && { um: v0.um, altro: v0.altro }));
    else righe.push('voce salvata con "mq": il menu mostra m²');
    if (!/€ al m²/.test(v0.testo)) KO('voce "mq": manca "€ al m²" accanto al prezzo');

    // 1. voce nuova
    await s.page.evaluate(() => aggiungiVocePreventivo());
    await attendi(200);
    let v1 = await voce(s, 1);
    if (!v1 || v1.um !== '' || v1.umTesto !== 'Scegli…' || v1.q !== '') KO('voce nuova: ' + JSON.stringify(v1 && { um: v1.um, t: v1.umTesto, q: v1.q }));
    else righe.push('voce nuova: menu su "Scegli…", quantità vuota');
    await scriviDescrizione(s, 1, VOCE_NUOVA);

    // 3. prezzo con quantità vuota → scritta rossa (prima della quantità)
    await scriviCampo(s, 1, '.pvv-prezzo', '35');
    v1 = await voce(s, 1);
    if (!v1.avviso || !/Manca la quantità: il totale resta 0/.test(v1.testo)) KO('prezzo senza quantità: scritta rossa assente');
    else righe.push('prezzo senza quantità: "Manca la quantità: il totale resta 0"');

    // 2. m², 133 × 35 = 4.655,00
    await scegli(s, 1, 'm²');
    await scriviCampo(s, 1, '.pvv-quantita', '133');
    v1 = await voce(s, 1);
    if (!/4\.?655,00/.test(v1.totale)) KO('m² 133 × 35: totale «' + v1.totale + '»');
    else righe.push('m², 133 × 35: totale cliente ' + v1.totale.trim());
    if (v1.avviso) KO('con la quantità la scritta rossa resta');
    if (!/Prezzo unitario cliente \(€ al m²\)/.test(v1.testo)) KO('etichetta "€ al m²" mancante');
    else righe.push('etichetta: "Prezzo unitario cliente (€ al m²)"');
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'voce-m2.png') });

    // 4. a corpo
    await scegli(s, 1, 'a corpo');
    v1 = await voce(s, 1);
    if (v1.q !== '1' || !v1.qBloccata || !v1.notaCorpo || !/a corpo: il prezzo è quello di tutta la lavorazione/.test(v1.testo)) KO('a corpo: ' + JSON.stringify({ q: v1.q, b: v1.qBloccata, n: v1.notaCorpo }));
    else righe.push('a corpo: quantità 1 bloccata con la nota (totale ' + v1.totale.trim() + ')');
    await scegli(s, 1, 'ore');
    v1 = await voce(s, 1);
    if (v1.q !== '1' || v1.qBloccata) KO('dopo "a corpo" → ore: ' + JSON.stringify({ q: v1.q, b: v1.qBloccata }));
    else righe.push('di nuovo un\'unità (ore): quantità riabilitata e a 1, etichetta ' + (/€ all.ora/.test(v1.testo) ? '"€ all\'ora"' : '?'));

    // 5. Altro "cad"
    await scegli(s, 1, 'altro');
    const focus = await s.page.evaluate(() => document.activeElement && document.activeElement.classList.contains('pvv-um-altro'));
    await scriviCampo(s, 1, '.pvv-um-altro', 'cad');
    v1 = await voce(s, 1);
    if (v1.um !== 'altro' || v1.altro !== 'cad' || !/€ per cad/.test(v1.testo)) KO('Altro: ' + JSON.stringify({ um: v1.um, a: v1.altro }));
    else righe.push('Altro (scrivi tu): campo accanto' + (focus ? ' con il cursore' : '') + ', scritto "cad", etichetta "€ per cad"');
    await scriviCampo(s, 1, '.pvv-quantita', '3');

    // Pagina a 390 px
    await s.page.setViewport({ width: 390, height: 844 });
    await attendi(300);
    const largo = await s.page.evaluate(() => document.documentElement.scrollWidth);
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'voci-390.png') });
    if (largo > 395) KO('a 390 px la pagina scorre di lato (' + largo + ')');
    else righe.push('a 390 px: nessuno scorrimento laterale');
    await s.page.setViewport({ width: LARGHEZZA, height: 900 });

    // 6. salva e riapre
    await salva(s);
    const db = psql("select descrizione || '|' || unita_misura || '|' || quantita || '|' || prezzo_unitario from public.preventivi_voci where preventivo_id = " + q(prevId) + " order by ordinamento");
    const attese = [VOCE_MQ + '|mq|10|20', VOCE_NUOVA + '|cad|3|35'];
    const trovate = db.split('\n').map(r => r.replace(/\.0+(?=\||$)/g, '').replace(/(\.\d*?)0+(?=\||$)/g, '$1'));
    if (JSON.stringify(trovate) !== JSON.stringify(attese)) KO('database dopo il salvataggio: ' + JSON.stringify(trovate));
    else righe.push('salvato: "mq" non toccata resta "mq", la nuova "cad" con 3 × 35');
    await s.page.evaluate(() => gotoPage('dashboard'));
    await attendiQuiete(s.stato, 600);
    await apriEditor(s, prevId);
    v0 = await voce(s, 0); v1 = await voce(s, 1);
    if (v0.um !== 'm²' || v0.q !== '10' || v1.um !== 'altro' || v1.altro !== 'cad' || v1.q !== '3') KO('riaperto: ' + JSON.stringify({ v0: [v0.um, v0.q], v1: [v1.um, v1.altro, v1.q] }));
    else righe.push('riaperto: m² (mq) con 10, Altro "cad" con 3: uguali');
    // risalvato senza toccare nulla: "mq" resta
    await salva(s);
    const mq = psql("select unita_misura from public.preventivi_voci where preventivo_id = " + q(prevId) + " and descrizione = " + q(VOCE_MQ));
    if (mq !== 'mq') KO('risalvata senza toccarla: «' + mq + '»');
    else righe.push('risalvato senza toccare il menu: resta "mq"');

    if (s.stato.erroriJs.length) KO('errori JavaScript: ' + s.stato.erroriJs.join(' | '));
    const rete = s.stato.rete.filter(r => !/sconto_rappresentante_attivo/.test(r.dove)
      && (r.status >= 500 || /does not exist|Could not find/i.test(r.msg) || (r.status >= 400 && /^\/preventivi/.test(r.dove))));
    if (rete.length) KO('errori del database: ' + rete.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    if (s) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      psql("delete from public.preventivi_voci where preventivo_id = " + q(prevId));
      psql("delete from public.preventivi where id = " + q(prevId));
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log(r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
