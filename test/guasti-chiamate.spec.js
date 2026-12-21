#!/usr/bin/env node
// F22.7 guasti e chiamate (js/05, js/46, js/58; sql/362). Chrome headless, SOLO DATABASE LOCALE (una copia:
// SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta, telefono, finestre nuove e richieste esterne bloccate
// (solo il sito locale e le librerie dei CDN).
// Una chiamata dal portale (link segreto, anon) arriva «normale»; la segreteria (1280 px) legge «entro 3 giorni
// lavorativi», prezzi del listino (cliente senza contratto) e la mette urgente: avviso urgente al capo tecnico. Il capo
// tecnico (390 px) la trova in Cosa tocca a me, crea l'intervento (doppio tocco = uno solo), fissa l'appuntamento e il
// tecnico lo vede. Chiamata normale senza contratto: conferma del listino (Annulla = nessun intervento), accettazione
// scritta registrata (doppio tocco = una), conferma della data oltre la scadenza. Cliente con contratto: prezzi del
// contratto. Acquisti e tecnico rifiutati dal database (console).
// Con GUASTI_SENZA=1 (database SENZA sql/362): tempi e prezzi sì, niente accettazione né conferma del listino né
// avviso, nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> [GUASTI_SENZA=1] [GUASTI_LARGO=390] node guasti-chiamate.spec.js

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
const CARTELLA_OUT = CONF.GUASTI_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-guasti-chiamate');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F22.7';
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
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false };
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
// chiamata al database dalla console del sito (come un utente che aggira i bottoni)
const daConsole = (s, codice) => s.page.evaluate(new Function('return (async () => {' + codice + '})()'));


const SENZA = CONF.GUASTI_SENZA === '1';
const LARGO_CT = Number(CONF.GUASTI_LARGO_CT || 390), LARGO_SEG = Number(CONF.GUASTI_LARGO_SEG || 1280);
(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const c362 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'ticket_clienti' and column_name = 'accettazione_listino_il'");
  if (SENZA && c362 !== '0') fermati('GUASTI_SENZA=1 ma sql/362 è nel database');
  if (!SENZA && c362 !== '1') fermati('sql/362 non eseguito nel database locale');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), ct = primo('capo_tecnico'), com = primo('commerciale'), tec = primo('tecnico');
  const R = 'set session_replication_role = replica; ';
  // cliente senza contratto di manutenzione e cliente con il contratto in vigore
  const cliSenza = psql("select id from public.clienti c where eliminato_il is null and not exists (select 1 from public.clienti_periodicita p where p.cliente_id = c.id) order by creato_il limit 1");
  const cliCon = psql("select c.id from public.clienti c join public.clienti_periodicita p on p.cliente_id = c.id where c.eliminato_il is null and (p.data_fine_contratto is null or p.data_fine_contratto >= current_date) and (p.data_inizio_contratto is null or p.data_inizio_contratto <= current_date) order by c.creato_il limit 1");
  if (!cliSenza || !cliCon) fermati('servono un cliente senza contratto e uno con il contratto in vigore');
  const oggi = psql("select (now() at time zone 'Europe/Rome')::date");
  const lontano = psql("select (now() at time zone 'Europe/Rome')::date + 20");
  // Portale del cliente: link segreto di prova (riga tolta alla fine)
  const TOKEN = 'provaf227provaf227provaf227provaf227';
  const giaPortale = psql("select token from public.portale_clienti where cliente_id = " + q(cliSenza));
  let token = giaPortale;
  if (!giaPortale) { psql("insert into public.portale_clienti (cliente_id, email, token) values (" + q(cliSenza) + ", 'provaf227@example.invalid', " + q(TOKEN) + ")"); token = TOKEN; }
  const idA = await rest('/rpc/portale_invia_ticket', tokenAnon(), { metodo: 'POST', corpo: { p_token: token, p_tipo: 'intervento', p_titolo: 'PROVA F22.7 centrale in allarme guasto', p_descrizione: 'La centrale antincendio segnala guasto' } });
  const idC = await rest('/rpc/portale_invia_ticket', tokenAnon(), { metodo: 'POST', corpo: { p_token: token, p_tipo: 'intervento', p_titolo: 'PROVA F22.7 ricarica 3 estintori' } });
  const idB = psql("insert into public.ticket_clienti (cliente_id, tipo, titolo, assegnato_a, stato, priorita) values (" + q(cliCon) + ", 'segnalazione', 'PROVA F22.7 porta REI con contratto', 'segreteria', 'aperto', 'normale') returning id").match(/[0-9a-f-]{36}/)[0];
  const riga = id => psql("select coalesce(priorita,'') || '|' || coalesce(odl_id::text,'') || '|' || stato from public.ticket_clienti where id = " + q(id)).split('|');
  const odlCliente = cli => Number(psql("select count(*) from public.ordini_lavoro where cliente_id = " + q(cli) + " and creato_il > now() - interval '30 minutes' and note_per_tecnico like 'Intervento da richiesta cliente%'"));
  const avvisi = (id, stato) => SENZA ? 0 : Number(psql("select count(*) from public.avvisi where tipo = 'chiamata_urgente' and rif_id = " + q(id) + (stato ? " and stato = " + q(stato) : '')));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const testoTicket = s => s.page.evaluate(() => (document.getElementById('m-ticket-body') || {}).innerText || '');
  const apri = async (s, id) => { await s.page.evaluate(async x => { closeM('m-ticket'); await apriTicket(x); }, id); await attendiQuiete(s.stato, 1200); };
  try {
    if (riga(idA)[0] !== 'normale') KO('il portale non manda «normale»: ' + riga(idA)[0]); else ok('portale (anon, link segreto): la chiamata arriva «normale», assegnata come prima');
    // ── Segreteria ───────────────────────────────────────────────────
    const sSeg = await sessioneCome(browser, url, seg, LARGO_SEG); sessioni.push(sSeg);
    await sSeg.page.evaluate(async () => { await loadDashTicket(); });
    await attendiQuiete(sSeg.stato, 1000);
    const lista = await sSeg.page.evaluate(() => (document.getElementById('dash-ticket-lista') || {}).innerText || '');
    if (/PROVA F22\.7 centrale/.test(lista) && /Intervento entro il \d\d\/\d\d\/\d{4} \(3 giorni lavorativi\)/.test(lista)) ok('segreteria: nella lista delle richieste «⏱️ Intervento entro il … (3 giorni lavorativi)»');
    else KO('segreteria: lista senza la scadenza: ' + lista.slice(0, 300));
    await apri(sSeg, idA);
    let t = await testoTicket(sSeg);
    if (/CHIAMATA/.test(t) && /prezzi del listino/.test(t) && /accettazione scritta/.test(t)) ok('segreteria: riquadro CHIAMATA con «prezzi del listino» e l\'accettazione scritta da chiedere');
    else KO('segreteria: riquadro chiamata: ' + t.slice(0, 400));
    const form = await sSeg.page.evaluate(() => !!document.querySelector('button[onclick^="registraAccettazioneListino"]'));
    if (SENZA ? !form : form) ok('segreteria: «✍️ Registra accettazione scritta» ' + (SENZA ? 'assente senza sql/362' : 'presente'));
    else KO('segreteria: bottone accettazione ' + (SENZA ? 'presente senza sql/362' : 'mancante'));
    await sSeg.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-chiamata' + (SENZA ? '-senza' : '') + '.png') });
    await sSeg.page.evaluate(() => { document.getElementById('ticket-priorita').value = 'urgente'; });
    sSeg.stato.dialoghi = [];
    await sSeg.page.evaluate(async x => { await salvaTicket(x); }, idA);
    await attendiQuiete(sSeg.stato, 1200);
    if (riga(idA)[0] === 'urgente') ok('segreteria: priorità urgente salvata'); else KO('segreteria: priorità non salvata');
    if (SENZA) { ok('senza sql/362: nessun avviso (nessuna tabella toccata)'); }
    else if (avvisi(idA, 'aperto') === 1) ok('database: avviso urgente «chiamata_urgente» al capo tecnico (uno)');
    else KO('avviso urgente: ' + avvisi(idA));
    await apri(sSeg, idB);
    t = await testoTicket(sSeg);
    if (/Contratto di manutenzione in vigore/.test(t) && /prezzi del contratto/.test(t) && !/Registra accettazione/.test(t)) ok('segreteria: cliente con contratto = «prezzi del contratto», nessuna accettazione da chiedere');
    else KO('segreteria: cliente con contratto: ' + t.slice(0, 400));
    if (!SENZA) {
      // accettazione scritta sulla chiamata C (doppio tocco: una sola)
      await apri(sSeg, idC);
      await sSeg.page.evaluate(() => { document.getElementById('chm-modo').value = 'email'; document.getElementById('chm-nota').value = 'Mail del sig. Verdi (PROVA F22.7)'; });
      await sSeg.page.evaluate(() => { const b = document.querySelector('button[onclick^="registraAccettazioneListino"]'); b.click(); b.click(); });
      await attendiQuiete(sSeg.stato, 2000);
      const acc = psql("select coalesce(accettazione_listino_modo,'') || '|' || coalesce(accettazione_listino_nota,'') || '|' || (accettazione_listino_da_nome is not null) from public.ticket_clienti where id = " + q(idC));
      t = await testoTicket(sSeg);
      const errAcc = sSeg.stato.rete.filter(r => /registra_accettazione_listino/.test(r.dove));
      if (acc === 'email|Mail del sig. Verdi (PROVA F22.7)|true' && /Accettazione scritta registrata il/.test(t) && !errAcc.length) ok('segreteria: «✍️ Registra accettazione scritta» (doppio tocco = una registrazione), la finestra mostra «✅ Accettazione scritta registrata»');
      else KO('accettazione: ' + acc + ' errori=' + JSON.stringify(errAcc) + ' ' + t.slice(0, 200));
      await sSeg.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-accettazione.png') });
      // Togli e rimetti (per la prova della conferma del listino si toglie)
      await sSeg.page.evaluate(() => { document.querySelector('button[onclick^="togliAccettazioneListino"]').click(); });
      await attendiQuiete(sSeg.stato, 1800);
      if (psql("select accettazione_listino_il is null from public.ticket_clienti where id = " + q(idC)) === 't') ok('segreteria: «Togli» toglie l\'accettazione'); else KO('segreteria: togli non riuscito');
    }
    await sSeg.page.evaluate(() => closeM('m-ticket'));
    // ── Capo tecnico ─────────────────────────────────────────────────
    const sCt = await sessioneCome(browser, url, ct, LARGO_CT); sessioni.push(sCt);
    await attendiQuiete(sCt.stato, 2500);
    t = await sCt.page.evaluate(() => document.body.innerText);
    if (/Chiamate urgenti o in scadenza da pianificare/.test(t)) ok('capo tecnico: «🔴 Chiamate urgenti o in scadenza da pianificare» in Cosa tocca a me');
    else KO('capo tecnico: manca la riga in Cosa tocca a me');
    await sCt.page.evaluate(() => vaiToccaAMe('chiamate-urgenti'));
    await attendiQuiete(sCt.stato, 1500);
    t = await sCt.page.evaluate(() => (document.getElementById('m-chiamate') || {}).innerText || '');
    if (/PROVA F22\.7 centrale/.test(t) && /Urgente: intervento in giornata/.test(t)) ok('capo tecnico: elenco delle chiamate con «🔴 Urgente: intervento in giornata (oggi)»');
    else KO('capo tecnico: elenco chiamate: ' + t.slice(0, 300));
    await sCt.page.screenshot({ path: path.join(CARTELLA_OUT, 'capo-tecnico-chiamate' + (SENZA ? '-senza' : '') + '.png') });
    if (!SENZA) {
      const avvApre = await sCt.page.evaluate(async x => {
        closeM('m-chiamate');
        const az = (AZIONI_RAPIDE_AVVISO.chiamata_urgente || [])[0];
        const a = { tipo: 'chiamata_urgente', rif_tabella: 'ticket_clienti', rif_id: x };
        if (!az || !az.puo(a)) return 'azione mancante';
        await az.fai(a);
        return (document.getElementById('m-ticket') || {}).classList.contains('on') ? 'ok' : 'finestra chiusa';
      }, idA);
      await attendiQuiete(sCt.stato, 1200);
      if (avvApre === 'ok') ok('capo tecnico: «🎫 Apri la richiesta» dall\'avviso apre la chiamata'); else KO('avviso: ' + avvApre);
    }
    // Chiamata urgente A: intervento per oggi (doppio tocco: uno solo, niente conferma del listino)
    await apri(sCt, idA);
    await sCt.page.evaluate((d, tecId) => { document.getElementById('ticket-piano-data').value = d; document.getElementById('ticket-piano-tec').value = tecId; }, oggi, tec.id);
    sCt.stato.dialoghi = [];
    await sCt.page.evaluate(() => { const b = document.querySelector('button[onclick^="pianificaDaTicketBottone"]'); b.click(); b.click(); });
    await attendiQuiete(sCt.stato, 2500);
    const rA = riga(idA);
    const nA = odlCliente(cliSenza);
    if (nA === 1 && rA[1] && rA[2] === 'in_lavorazione' && !sCt.stato.dialoghi.some(d => /listino/.test(d))) ok('capo tecnico: «✅ Crea ordine di lavoro e pianifica» = un solo intervento su chiamata anche con doppio tocco, nessuna domanda sul listino (urgente)');
    else KO('capo tecnico: interventi=' + nA + ' riga=' + rA.join('|') + ' dialoghi=' + JSON.stringify(sCt.stato.dialoghi));
    const odlA = rA[1];
    if (!SENZA) { if (avvisi(idA, 'fatto') === 1 && avvisi(idA, 'aperto') === 0) ok('database: avviso chiuso «Intervento pianificato»'); else KO('avviso non chiuso'); }
    const vede = async () => (await rest('/ordini_lavoro?select=id&id=eq.' + odlA, tokenDi(tec))).length;
    if (await vede() === 0) ok('tecnico: senza appuntamento non vede ancora l\'intervento (regola di sql/43 e sql/50)'); else KO('tecnico: vede l\'intervento senza appuntamento');
    await apri(sCt, idA);
    t = await testoTicket(sCt);
    if (/Intervento collegato/.test(t) && /Appuntamento con il cliente da fissare/.test(t)) ok('capo tecnico: la richiesta mostra «🔧 Intervento collegato» e «📞 Fissa appuntamento»'); else KO('intervento collegato: ' + t.slice(0, 300));
    await sCt.page.evaluate(() => { document.querySelector('#chm-riquadro button[onclick*="apriFissaAppuntamento"]').click(); });
    await attendiQuiete(sCt.stato, 1500);
    await sCt.page.evaluate(() => { document.getElementById('fap-ora').value = '14:00'; document.getElementById('fap-contatto').value = 'sig. Rossi (PROVA F22.7)'; });
    await sCt.page.evaluate(async () => { await salvaAppuntamento(); });
    await attendiQuiete(sCt.stato, 2000);
    if (await vede() === 1) ok('tecnico: dopo «📞 Fissa appuntamento» l\'intervento è nel suo calendario (oggi alle 14:00)'); else KO('tecnico: non vede l\'intervento dopo l\'appuntamento');
    // Chiamata normale C senza contratto e senza accettazione: conferma del listino
    await apri(sCt, idC);
    await sCt.page.evaluate((d, tecId) => { document.getElementById('ticket-piano-data').value = d; document.getElementById('ticket-piano-tec').value = tecId; }, oggi, tec.id);
    sCt.stato.dialoghi = []; sCt.stato.rispondiNo = true;
    await sCt.page.evaluate(() => { document.querySelector('button[onclick^="pianificaDaTicketBottone"]').click(); });
    await attendiQuiete(sCt.stato, 1500);
    sCt.stato.rispondiNo = false;
    const domListino = sCt.stato.dialoghi.some(d => /prezzi del listino/.test(d) && /accettazione scritta/.test(d));
    if (SENZA) {
      if (!domListino && odlCliente(cliSenza) === 2) ok('senza sql/362: nessuna domanda sul listino, intervento creato come prima');
      else KO('senza sql/362: dialoghi=' + JSON.stringify(sCt.stato.dialoghi) + ' interventi=' + odlCliente(cliSenza));
    } else {
      if (domListino && odlCliente(cliSenza) === 1) ok('capo tecnico: cliente senza contratto e senza accettazione = conferma; con «Annulla» nessun intervento');
      else KO('conferma listino: dialoghi=' + JSON.stringify(sCt.stato.dialoghi) + ' interventi=' + odlCliente(cliSenza));
      // accettazione registrata dal capo tecnico, poi data oltre la scadenza: conferma della data
      await sCt.page.evaluate(() => { document.getElementById('chm-modo').value = 'firma'; });
      await sCt.page.evaluate(() => { document.querySelector('button[onclick^="registraAccettazioneListino"]').click(); });
      await attendiQuiete(sCt.stato, 1800);
      await sCt.page.evaluate((d, tecId) => { document.getElementById('ticket-piano-data').value = d; document.getElementById('ticket-piano-tec').value = tecId; }, lontano, tec.id);
      sCt.stato.dialoghi = []; sCt.stato.rispondiNo = true;
      await sCt.page.evaluate(() => { document.querySelector('button[onclick^="pianificaDaTicketBottone"]').click(); });
      await attendiQuiete(sCt.stato, 1500);
      sCt.stato.rispondiNo = false;
      const domData = sCt.stato.dialoghi.some(d => /va fatto entro il/.test(d) && /Pianificarlo lo stesso/.test(d));
      if (domData && !sCt.stato.dialoghi.some(d => /prezzi del listino/.test(d)) && odlCliente(cliSenza) === 1) ok('capo tecnico: con l\'accettazione registrata nessuna domanda sul listino; data oltre i 3 giorni lavorativi = conferma, «Annulla» = nessun intervento');
      else KO('conferma data: ' + JSON.stringify(sCt.stato.dialoghi));
      sCt.stato.dialoghi = [];
      await sCt.page.evaluate(() => { document.querySelector('button[onclick^="pianificaDaTicketBottone"]').click(); });
      await attendiQuiete(sCt.stato, 2000);
      if (odlCliente(cliSenza) === 2) ok('capo tecnico: con «OK» l\'intervento si crea lo stesso (nessun blocco)'); else KO('capo tecnico: intervento C non creato');
    }
    // ── Console: ruoli non ammessi ───────────────────────────────────
    if (!SENZA) {
      for (const [u, nome] of [[com, 'Acquisti (commerciale)'], [tec, 'tecnico']]) {
        try { await rest('/rpc/registra_accettazione_listino', tokenDi(u), { metodo: 'POST', corpo: { p_ticket_id: idB, p_modo: 'email' } }); KO(nome + ': accettazione registrata da console'); }
        catch (e) { ok('console di ' + nome + ': registra_accettazione_listino rifiutata dal database (' + e.message.slice(0, 70) + ')'); }
      }
      try { await rest('/ticket_clienti?id=eq.' + idB, tokenDi(com), { metodo: 'PATCH', corpo: { accettazione_listino_il: new Date().toISOString(), accettazione_listino_modo: 'email' }, headers: { Prefer: 'return=representation' } }); KO('Acquisti: accettazione scritta a mano'); }
      catch (e) { ok('console di Acquisti: update diretto dell\'accettazione rifiutato (' + e.message.slice(0, 60) + ')'); }
      try { await rest('/rpc/togli_accettazione_listino', tokenDi(ct), { metodo: 'POST', corpo: { p_ticket_id: idC } }); KO('capo tecnico: ha tolto l\'accettazione'); }
      catch (e) { ok('console del capo tecnico: togli_accettazione_listino rifiutata (solo titolare e segreteria)'); }
    }
    // ── Errori ───────────────────────────────────────────────────────
    sessioni.forEach((s, i) => {
      if (s.stato.erroriJs.length) KO('errori JavaScript (sessione ' + i + '): ' + s.stato.erroriJs.join(' | '));
      const rete = s.stato.rete.filter(r => !rpcAttivaMancante(r) && !/storage\.objects/.test(r.msg || ''));
      if (rete.length) KO('errori di rete (sessione ' + i + '): ' + JSON.stringify(rete.slice(0, 6)));
      if (s.stato.bloccate.length) ok('richieste esterne bloccate (sessione ' + i + '): ' + [...new Set(s.stato.bloccate)].join(', '));
    });
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | '));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      try { psql(R + "delete from public.ordini_lavoro_appuntamenti where odl_id in (select odl_id from public.ticket_clienti where titolo like 'PROVA F22.7%')"); } catch (e) { /* tabella assente */ }
      psql(R + "delete from public.ordini_lavoro where cliente_id = " + q(cliSenza) + " and creato_il > now() - interval '30 minutes' and note_per_tecnico like 'Intervento da richiesta cliente%'");
      if (!SENZA) psql(R + "delete from public.avvisi where tipo = 'chiamata_urgente' and rif_id in (select id::text from public.ticket_clienti where titolo like 'PROVA F22.7%')");
      psql(R + "delete from public.ticket_allegati where ticket_id in (select id from public.ticket_clienti where titolo like 'PROVA F22.7%')");
      psql(R + "delete from public.ticket_clienti where titolo like 'PROVA F22.7%'");
      psql("delete from public.portale_clienti where email = 'provaf227@example.invalid'");
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('ok  ' + r));
  fallimenti.forEach(r => console.log('FALLITO ' + r));
  console.log('Schermate: ' + CARTELLA_OUT);
  console.log(fallimenti.length ? 'FALLITO: ' + fallimenti.length : 'TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
