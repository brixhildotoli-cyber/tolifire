#!/usr/bin/env node
// F23.5 consuntivo e margine reale della commessa (sql/374 + js/186, riquadro in js/26). Chrome headless,
// SOLO DATABASE LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia f235_...>).
// Posta, telefono, finestre nuove e richieste esterne bloccate. Ordini, noli, ore e SAL si scrivono da psql.
// 1. Titolare (e informatico): commessa portata a «chiusa», riquadro «📊 Consuntivo e margine reale» con margine
//    previsto e reale, aree, causali e avvisi gialli (ore da confermare).
// 2. Capo tecnico, tecnico, rappresentante, ingegnere, segreteria, commerciale: nessun riquadro; da console
//    consuntivo_commessa rifiutata dal database (42501).
// 3. Titolare «Entra come» capo tecnico da console: 42501.
// Con F235_SENZA=1 (copia SENZA sql/374): niente riquadro, nessuna richiesta nuova, nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> [F235_SENZA=1] F235_DOWNLOAD=<cartella> node consuntivo-commessa.spec.js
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
const CARTELLA_OUT = CONF.F235_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f235');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F23.5';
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
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false, rpc: [], accetta: [] };
  const page = await preparaPagina(contesto, stato);
  // una seconda volta se il primo caricamento si ferma (librerie dei CDN lente)
  try { await page.goto(url, { waitUntil: 'load', timeout: 90000 }); } catch (e) { await page.goto(url, { waitUntil: 'load', timeout: 120000 }); }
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
async function apriContratto(s, cliId) {
  await s.page.evaluate(async id => { await apriContrattoCliente(id); }, cliId);
  await attendiQuiete(s.stato, 2500);
}
// chiamata al database dalla console del sito (come un utente che aggira i bottoni)
const daConsole = (s, codice) => s.page.evaluate(new Function('return (async () => {' + codice + '})()'));

const idDi = t => { const m = String(t).match(/[0-9a-f]{8}-[0-9a-f-]{27}/); if (!m) throw new Error('id non trovato: ' + t); return m[0]; };

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  if (!/^f235_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f235_...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const SENZA = CONF.F235_SENZA === '1';
  const conSql = psql("select count(*) from pg_proc where proname = 'consuntivo_commessa_attivo'") === '1';
  if (SENZA === conSql) fermati(SENZA ? 'F235_SENZA=1 ma la copia ha sql/374' : 'la copia non ha sql/374 (usa F235_SENZA=1)');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo,capo_rappresentanti&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), inf = primo('informatico'), ct = primo('capo_tecnico'), tec = primo('tecnico'), rap = primo('rappresentante'),
    ing = primo('ingegnere'), seg = primo('segreteria'), com = primo('commerciale');
  const R = 'set session_replication_role = replica; ';
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  let comm = null, statoPrima = null; const giornali = [];
  try {
    // ── Dati di prova (trigger spenti): commessa 2026-007 portata a chiusa ──
    comm = psql("select id from public.commesse where preventivo_id is not null order by codice desc limit 1");
    statoPrima = psql('select stato from public.commesse where id = ' + q(comm));
    const forn = psql('select id from public.fornitori order by id limit 1');
    const base = psql("select round(coalesce(c.importo_imponibile, 0), 2) || '|' || round(coalesce(sum(v.quantita * v.costo_unitario), 0), 2) from public.commesse c left join public.preventivi_voci v on v.preventivo_id = c.preventivo_id where c.id = " + q(comm) + ' group by c.id').split('|').map(Number);
    psql(R + "update public.commesse set stato = 'chiusa' where id = " + q(comm));
    psql(R + "insert into public.ordini_fornitori (commessa_id, numero, codice, fornitore_id, fornitore_ragione_sociale, importo, data_ordine, arrivo_previsto, stato, data_arrivo) values (" + q(comm) + ", 9235, 'PROVA-F235/A', " + q(forn) + ", 'PROVA F23.5 Porte REI srl', 1900, current_date - 20, current_date - 6, 'arrivato', current_date - 6)");
    psql(R + "insert into public.commesse_richieste_integrazione (commessa_id, numero, tipo, descrizione, costo, stato, arrivo_previsto) values (" + q(comm) + ", 9235, 'nolo', 'PROVA F23.5 piattaforma', 250, 'evasa', current_date - 3)");
    const g1 = idDi(psql(R + 'insert into public.commesse_giornale (commessa_id, giorno) values (' + q(comm) + ', current_date - 2) returning id'));
    const g2 = idDi(psql(R + 'insert into public.commesse_giornale (commessa_id, giorno) values (' + q(comm) + ', current_date - 1) returning id'));
    giornali.push(g1, g2);
    psql(R + 'insert into public.commesse_giornale_ore (giornale_id, commessa_id, giorno, utente_id, persone, ore, da_confermare) values (' +
      q(g1) + ', ' + q(comm) + ', current_date - 2, ' + q(tec.id) + ', 1, 16, false), (' + q(g2) + ', ' + q(comm) + ', current_date - 1, ' + q(tec.id) + ', 1, 8, true)');
    // costo reale atteso: 1900 + 250 + 16 ore × 150/8 = 300 → 2450
    const costoReale = 2450, margineReale = Math.round((base[0] - costoReale) * 100) / 100, marginePrev = Math.round((base[0] - base[1]) * 100) / 100;
    const eu = n => Number(n).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' }).replace(/\s/g, ' ');
    const box = s => s.page.evaluate(() => { const b = document.getElementById('cmd-consuntivo'); return b ? b.innerText : null; });
    const apri = async s => { await s.page.evaluate(id => openCommessaDetail(id), comm); await attendiQuiete(s.stato, 4500); };
    const norm = t => String(t || '').replace(/\s/g, ' ');

    // ── 1. Titolare e informatico ──
    for (const u of [tit, inf].filter(Boolean)) {
      const s = await apriSito(browser, url); sessioni.push(s);
      await login(s, u);
      await apri(s);
      const t = norm(await box(s));
      if (conSql) {
        if (!/Consuntivo e margine reale/.test(t) || !/Margine previsto/.test(t) || !/Margine reale/.test(t) || /finora/.test(t)) KO(u.ruolo + ': riquadro ' + t.slice(0, 400));
        else ok(u.ruolo + ': riquadro «📊 Consuntivo e margine reale» con «Margine previsto» e «Margine reale» (commessa chiusa)');
        if (!t.includes(norm(eu(marginePrev))) || !t.includes(norm(eu(margineReale))) || !t.includes(norm(eu(costoReale)))) KO(u.ruolo + ': importi attesi ' + eu(marginePrev) + ' / ' + eu(margineReale) + ' / ' + eu(costoReale) + ' in ' + t.slice(0, 500));
        else ok(u.ruolo + ': margine previsto ' + eu(marginePrev) + ', costo reale ' + eu(costoReale) + ' (ordine 1.900 + nolo 250 + 2 giorni uomo 300), margine reale ' + eu(margineReale));
        if (!/Causali degli scostamenti/.test(t) || !/Consumabili e noli: \+250,00 € rispetto al previsto/.test(t) || !/8 ore del giornale ancora da confermare/.test(t)) KO(u.ruolo + ': causali e avvisi ' + t.slice(0, 900));
        else ok(u.ruolo + ': causale «🧰 Consumabili e noli: +250,00 € rispetto al previsto» e avviso giallo «8 ore del giornale ancora da confermare»');
        if (u.ruolo === 'titolare') { const el = await s.page.$('#cmd-consuntivo'); if (el) await el.screenshot({ path: path.join(CARTELLA_OUT, 'consuntivo-titolare-1280.png') }); }
        if (u.ruolo === 'titolare' && ct) {
          const c2 = await s.page.evaluate(async (id, come) => {
            const r = await fetch(SU + '/rest/v1/rpc/consuntivo_commessa', { method: 'POST', headers: { apikey: SK, Authorization: 'Bearer ' + (await db.auth.getSession()).data.session.access_token, 'Content-Type': 'application/json', 'x-agito-come': come }, body: JSON.stringify({ p_commessa_id: id }) });
            const j = await r.json(); return r.status + ' ' + (j.code || '');
          }, comm, ct.id);
          if (!/^403 42501$/.test(c2)) KO('titolare «come» capo tecnico: ' + c2); else ok('titolare «Entra come» capo tecnico da console: rifiutato dal database (403, 42501)');
        }
      } else {
        if (t) KO('senza sql/374 c\'è il riquadro: ' + t.slice(0, 200)); else ok(u.ruolo + ' senza sql/374: nessun riquadro del consuntivo, scheda come prima');
      }
      await chiudi(s);
    }

    // ── 2. Ruoli non ammessi ──
    for (const u of [ct, tec, rap, ing, seg, com].filter(Boolean)) {
      const s = await apriSito(browser, url); sessioni.push(s);
      await login(s, u);
      await apri(s);
      const t = await box(s);
      if (t) KO(u.ruolo + ': vede il riquadro ' + t.slice(0, 200));
      if (conSql) {
        const c = await daConsole(s, "const r = await db.rpc('consuntivo_commessa', { p_commessa_id: '" + comm + "' }); return r.error ? (r.error.code || r.error.message) : 'passato';");
        if (c !== '42501') KO(u.ruolo + ' da console: ' + c); else ok(u.ruolo + ': nessun riquadro; da console consuntivo_commessa rifiutata dal database (42501)');
      } else if (!t) ok(u.ruolo + ' senza sql/374: nessun riquadro');
      await chiudi(s);
    }

    sessioni.forEach(x => {
      x.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      x.stato.rete.filter(r => !rpcAttivaMancante(r) && !(/\/rpc\/consuntivo_commessa$/.test(r.dove) && r.status === 403))
        .forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
      if (x.stato.bloccate.length) ok('richieste esterne bloccate: ' + [...new Set(x.stato.bloccate)].join(', '));
    });
    if (!conSql) {
      const nuove = sessioni.flatMap(x => x.stato.rpc).filter(n => n === 'consuntivo_commessa');
      if (nuove.length) KO('senza sql/374 richieste nuove: ' + nuove.join(', ')); else ok('senza sql/374 solo la domanda consuntivo_commessa_attivo (404, il sito nasconde il riquadro)');
    }
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const x of sessioni) await chiudi(x);
    await browser.close();
    srv.close();
    try {
      psql(R + (giornali.length ? 'delete from public.commesse_giornale_ore where giornale_id in (' + giornali.map(q).join(', ') + '); delete from public.commesse_giornale where id in (' + giornali.map(q).join(', ') + '); ' : '') +
        "delete from public.commesse_richieste_integrazione where descrizione = 'PROVA F23.5 piattaforma'; delete from public.ordini_fornitori where codice = 'PROVA-F235/A'; " +
        (statoPrima ? 'update public.commesse set stato = ' + q(statoPrima) + ' where id = ' + q(comm) : 'select 1'));
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('ok: ' + r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
