#!/usr/bin/env node
// F20.9 fine lavori (sql/177 + js/128), SOLO DATABASE LOCALE. Commessa in corso da 10 giorni lavorativi con la fine
// prevista 5 giorni lavorativi fa (ritardo); scheda porte REI con P-71 posata (checklist completa) e P-72 non posata.
// Capo tecnico a 390 px: «Stato e storico» → «Fine lavori» con l'elenco delle non posate, motivo e causa del ritardo
// obbligatori (bottone spento finché mancano), poi fine lavori nel database con l'avviso al titolare; «📝 Prepara il
// verbale di consegna» → PDF nella cartella Chiusura, mail al cliente (mailto). Segreteria: dopo 5 giorni lavorativi
// senza risposta (silenzio-assenso SPENTO) il verbale resta da firmare ed è in «Cosa tocca a me» da sollecitare;
// «📣 Sollecita»; «⚠️ Riserve del cliente» con la foto → avvisi al capo tecnico e al rappresentante; nuovo verbale
// «✅ Firmato dal cliente» con il file. Rappresentante e tecnico da console: rifiutati dal database. Senza sql/177
// (PGRST202): finestra e scheda come prima, «Fine lavori» con cambia_stato_commessa, nessun errore. Alla fine il
// database è come prima (conteggio delle righe di tutte le tabelle).
// Uso: cd test && node fine-lavori.spec.js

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
// Data del browser fissa al 18/11/2026 (il tempo scorre da lì): fotografia uguale ogni giorno
const DATA_FISSA_JS = `(() => { const D = Date, fisso = D.parse('2026-11-18T10:00:00'), avvio = D.now();
  class DF extends D { constructor(...a) { if (a.length) super(...a); else super(fisso + (D.now() - avvio)); } static now() { return fisso + (D.now() - avvio); } }
  window.Date = DF; })();`;
const CHROME = CONF.SMOKE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CARTELLA_OUT = CONF.PROM_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-richiesta-cliente');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA FINE';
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
  // «senza sql/177»: le funzioni della fine lavori non ci sono
  if (stato.senza177 && /^\/rest\/v1\/rpc\/(fine_lavori_attiva|fine_lavori_commessa|verbali_da_sollecitare|segna_fine_lavori|registra_verbale_consegna|registra_risposta_verbale|sollecita_verbale_consegna|annulla_verbale_consegna)$/.test(p)) {
    return json(404, { code: 'PGRST202', message: 'Could not find the function (prova senza sql/177)' });
  }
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
    // F20.5: il file firmato si scarica (per «📥 Tieni sul telefono»)
    if (metodo === 'GET' && m && m[1] === 'sign') { stato.scaricati.push(m[2]); return { status: 200, headers: Object.assign({ 'content-type': 'application/pdf' }, CORS), body: '%PDF-1.4 prova F20.5' }; }
    if (metodo === 'POST' && m && m[1] === 'sign') return json(200, m[2].includes('/') ? { signedURL: '/object/sign/' + m[2] + '?token=smoke' } : firmeInBloccoProva(m[2], req.postData()));
    if ((metodo === 'POST' || metodo === 'PUT') && m && !m[1]) {
      // F20.5: il file c'è anche nel deposito locale (registra_documento_commessa lo controlla)
      const sl = m[2].indexOf('/');
      const chi = verifica((h.authorization || '').replace(/^Bearer\s+/i, ''));
      try { psql("insert into storage.objects (bucket_id, name, owner_id) values ('" + m[2].slice(0, sl).replace(/'/g, "''") + "', '" + m[2].slice(sl + 1).replace(/'/g, "''") + "', '" + ((chi && chi.sub) || '') + "')", 'supabase_admin'); } catch (e) { /* già c'è */ }
      stato.caricamenti.push(m[2]); return json(200, { Key: m[2], Id: crypto.randomUUID() }); }
    if (metodo === 'DELETE') return json(200, []);
    return json(400, { statusCode: '404', error: 'not_found', message: 'Object not found (smoke test locale)' });
  }
  if (p.startsWith('/functions/v1')) return json(200, {});
  return json(404, { message: 'smoke test: percorso non gestito ' + p });
}

async function preparaPagina(contesto, stato) {
  const page = await contesto.newPage();
  await page.evaluateOnNewDocument(DATA_FISSA_JS);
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
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], scaricati: [], agitoCome: 0, agitoComeValori: new Set() };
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


const testo = (s, sel) => s.page.evaluate(sel => { const e = document.querySelector(sel); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
const messaggi = s => s.page.evaluate(() => (window.__toast || []).slice());

const toastSpia = s => s.page.evaluate(() => { window.__toast = []; const t = window.toast; window.toast = function(m, k) { window.__toast.push((k || '') + ': ' + m); return t.apply(this, arguments); }; });
// clic su un bottone (testo) dentro un contenitore
async function premi(s, cont, testoBottone, dentro) {
  const ok = await s.page.evaluate((cont, testoBottone, dentro) => {
    const base = document.querySelector(cont);
    const zona = base && dentro ? base.querySelector(dentro) : base;
    const b = zona && Array.from(zona.querySelectorAll('button')).find(x => x.textContent.includes(testoBottone) && x.offsetParent !== null);
    if (!b) return false;
    b.setAttribute('data-prova-clic', '1');
    return true;
  }, cont, testoBottone, dentro || null);
  if (!ok) return false;
  await s.page.click('[data-prova-clic="1"]');
  await s.page.evaluate(() => { const b = document.querySelector('[data-prova-clic]'); if (b) b.removeAttribute('data-prova-clic'); });
  await attendiQuiete(s.stato, 900);
  return true;
}
async function compila(s, valori) {
  await s.page.evaluate(v => {
    Object.keys(v).forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      if (el.type === 'checkbox') el.checked = !!v[id]; else el.value = v[id];
      el.dispatchEvent(new Event(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', { bubbles: true }));
    });
  }, valori);
}
const FOTO = path.join(CARTELLA_OUT, 'riserva-prova-fine-lavori.png');
const FIRMATO = path.join(CARTELLA_OUT, 'verbale-firmato-prova.pdf');
const CONTA_TUTTE = "select string_agg(t || '=' || n, ',' order by t) from (select c.relname t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', c.relname), false, true, '')))[1]::text n " +
  "from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'registro_azioni') x";
// mailto: nessuna navigazione, si annota
const spiaMail = s => s.page.evaluate(() => { window.__mail = []; window.apriMailFine = function(e, t) { window.__mail.push(e + ' | ' + t.oggetto); }; });
const conferma = s => s.page.evaluate(() => { const b = ge('msc-conferma'); return b ? !b.disabled : null; });

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const OK = (cond, msg) => { if (cond) righe.push('ok: ' + msg); else KO(msg); };
  if (psql("select to_regprocedure('public.fine_lavori_attiva()') is not null") !== 't') { console.log('TEST NON AVVIATO: manca sql/177 nel database locale'); process.exit(2); }
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const di = r => utenti.find(u => u.ruolo === r);
  const ct = di('capo_tecnico'), tec = di('tecnico'), seg = di('segreteria');
  const [comm, prog, statoPrima, rapId, inizioPrima, finePrima] = psql("select c.id || '|' || c.progetto_tecnico_id || '|' || c.stato || '|' || coalesce(p.rappresentante_id, pt.rappresentante_id, cl.rappresentante_id) || '|' || coalesce(c.data_inizio::text, '') || '|' || coalesce(c.data_fine_prevista::text, '') from public.commesse c " +
    "left join public.preventivi p on p.id = c.preventivo_id left join public.progetti_tecnici pt on pt.id = c.progetto_tecnico_id left join public.clienti cl on cl.id = c.cliente_id " +
    "where c.progetto_tecnico_id is not null and c.stato not in ('chiusa','annullata') and coalesce(p.rappresentante_id, pt.rappresentante_id, cl.rappresentante_id) is not null order by c.creato_il limit 1").split('|');
  const rap = BACK.perId[rapId] || di('rappresentante');
  const id36 = t => (String(t).match(/[0-9a-f-]{36}/) || [''])[0];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 120000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const VUOTO = '00000000-0000-0000-0000-000000000000';
  let sch = '', storageFinto = false;
  const avvio = psql("select now()::text");
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  fs.writeFileSync(FOTO, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  fs.writeFileSync(FIRMATO, '%PDF-1.4 verbale firmato di prova');
  const prima = psql(CONTA_TUTTE, 'supabase_admin');
  const verbDb = () => psql("select coalesce(string_agg(numero || ':' || stato, ',' order by numero), '') from public.verbali_consegna where commessa_id = " + q(comm));
  const avvisoDb = (tipo, ruolo) => psql("select coalesce(string_agg(testo, ' || '), '') from public.avvisi where tipo = " + q(tipo) + " and destinatario_ruolo = " + q(ruolo) + " and rif_id = " + q(comm) + " and stato = 'aperto'");
  try {
    if (psql("select to_regclass('storage.objects') is null", 'supabase_admin') === 't') {
      psql("create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now())", 'supabase_admin');
      storageFinto = true;
    }
    psql("set session_replication_role = replica; update public.commesse set stato = 'in_corso', data_inizio = public.aggiungi_gg_lav((now() at time zone 'Europe/Rome')::date, -10), " +
      "data_fine_prevista = public.aggiungi_gg_lav((now() at time zone 'Europe/Rome')::date, -5) where id = " + q(comm), 'supabase_admin');
    sch = id36(psql("set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati, stato) values (" + q(prog) + ", 'porte_rei', 93, '{\"nome_scheda\":\"Prova fine lavori\"}', 'completata') returning id"));
    psql("set session_replication_role = replica; insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values (" +
      q(prog) + ", " + q(sch) + ", 71, 'Uscita magazzino', 1, '{\"larghezza\":90,\"altezza\":210}'), (" + q(prog) + ", " + q(sch) + ", 72, 'Corridoio', 1, '{\"larghezza\":120,\"altezza\":215}')");
    // P-71 posata: tutti i punti della checklist (foto «non fotografabile» con il motivo)
    psql("set session_replication_role = replica; insert into public.posizioni_posa (commessa_id, posizione_id, punto_id, esito, motivo) " +
      "select " + q(comm) + ", p.id, k.id, case when k.foto_di_posa then 'non_fotografabile' else 'fatto' end, case when k.foto_di_posa then 'Prova fine lavori' end " +
      "from public.progetti_tecnici_posizioni p join public.lavorazioni l on l.codice = 'porte_rei' join public.lavorazioni_checklist k on k.lavorazione_id = l.id and k.attivo where p.scheda_id = " + q(sch) + " and p.numero = 71");

    // ── Capo tecnico, telefono: Fine lavori ──
    const c = await sessioneCome(browser, url, ct, 390); sessioni.push(c);
    await attendiQuiete(c.stato, 2500, 30000);
    await toastSpia(c); await spiaMail(c);
    await c.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(c.stato, 4000);
    await c.page.evaluate(async id => { await apriStatoCommessa(id, ''); }, comm);
    await attendiQuiete(c.stato, 1500);
    const fin = await testo(c, '#msc-fine-lavori');
    OK(/1 posizione non posata/.test(fin) && /P-72 · Corridoio \(0 su 4\)/.test(fin) && !/P-71/.test(fin) && /stimati 6, effettivi 11/.test(fin) && /in ritardo di 5/.test(fin),
      'capo tecnico: «Fine lavori» con P-72 non posata e giorni 6 contro 11 ⇒ "' + fin.slice(0, 220) + '"');
    OK(await c.page.evaluate(() => v('msc-stato') === 'fine_lavori' && ge('msc-fine-lavori').style.display !== 'none'), 'riquadro visibile con «Fine lavori» scelto');
    OK(await conferma(c) === false, 'senza motivo e causa: «Conferma» spento');
    await compila(c, { 'msc-fl-motivo': 'Il cliente non ha liberato il corridoio' });
    OK(await conferma(c) === false, 'con il motivo ma senza la causa del ritardo: ancora spento');
    await compila(c, { 'msc-fl-causa': 'altro' });
    OK(await c.page.evaluate(() => ge('msc-fl-altro').style.display !== 'none') && await conferma(c) === false, 'causa «altro»: chiede quale, ancora spento');
    await compila(c, { 'msc-fl-causa': 'cliente' });
    OK(await conferma(c) === true, 'motivo e causa: «Conferma» acceso');
    await c.page.click('#msc-conferma');
    await attendiQuiete(c.stato, 4000);
    const riga = psql("select f.non_posate::text || '|' || f.giorni_stimati || '|' || f.giorni_effettivi || '|' || f.causa_ritardo || '|' || f.motivo_non_posate from public.commesse_fine_lavori f where f.commessa_id = " + q(comm));
    OK(psql("select stato from public.commesse where id = " + q(comm)) === 'fine_lavori' && riga === '{P-72}|6|11|cliente|Il cliente non ha liberato il corridoio', 'database: fine lavori con P-72, giorni 6/11, causa cliente ⇒ ' + riga);
    OK(/1 posizione non posata: P-72\. Motivo: Il cliente/.test(avvisoDb('fine_lavori_non_posate', 'titolare')), 'avviso al titolare con la posizione non posata e il motivo');
    OK(/Fine lavori/.test(avvisoDb('commessa_passo', 'segreteria')) || psql("select count(*) from public.avvisi where tipo = 'commessa_passo' and rif_id = " + q(comm) + " and stato = 'aperto' and destinatario_ruolo = 'segreteria'") === '1', 'la commessa passa alla segreteria (avviso del passo come prima)');
    await c.page.evaluate(() => mostraTabCommessa('commessa'));
    const box = await testo(c, '#cmd-verbale-consegna');
    OK(/Verbale di consegna/.test(box) && /stimati 6, effettivi 11 · ritardo: Cliente/.test(box) && /Posizioni non posate: P-72/.test(box) && /Prepara il verbale di consegna/.test(box), 'scheda: riquadro «📝 Verbale di consegna» con giorni e non posate ⇒ "' + box.slice(0, 220) + '"');
    OK(/Fine lavori: ora tocca alla segreteria/.test(await testo(c, '#cmd-chiusura')), 'box «🏁 Fine lavori: ora tocca alla segreteria» come prima');
    OK(await premi(c, '#cmd-verbale-consegna', '📝 Prepara il verbale di consegna'), 'capo tecnico: «📝 Prepara il verbale di consegna»');
    const fin2 = await testo(c, '#m-verbale-consegna');
    OK(/Posizioni posate \(1\)/.test(fin2) && /P-71/.test(fin2) && /Posizioni non posate \(1\)/.test(fin2) && /Motivo: Il cliente/.test(fin2), 'finestra del verbale: P-71 posata, P-72 non posata con il motivo');
    await compila(c, { 'vcf-email': '', 'vcf-referente': 'Sig. Bianchi' });
    await c.page.click('#vcf-salva'); await attendiQuiete(c.stato, 800);
    OK((await messaggi(c)).some(m => /Scrivi l'email del cliente/.test(m)), 'senza email: «Scrivi l\'email del cliente»');
    await compila(c, { 'vcf-email': 'referente@cliente-prova.it' });
    await c.page.click('#vcf-salva'); await attendiQuiete(c.stato, 4000);
    OK(verbDb() === '1:da_firmare', 'verbale n. 1 da firmare ⇒ ' + verbDb());
    OK(psql("select count(*) from public.commesse_documenti d join public.verbali_consegna v on v.documento_id = d.id where v.commessa_id = " + q(comm) + " and d.cartella = 'chiusura' and d.nome_file like 'Verbale_consegna_%'") === '1', 'PDF nella cartella Chiusura della commessa');
    OK(c.stato.caricamenti.some(p => new RegExp('commesse-documenti/' + comm + '/chiusura/\\d+_Verbale_consegna_').test(p)), 'PDF caricato in commesse-documenti/<commessa>/chiusura/');
    OK((await c.page.evaluate(() => window.__mail.slice())).some(m => /^referente@cliente-prova\.it \| Verbale di consegna dei lavori/.test(m)), 'mail al cliente aperta (mailto)');
    const boxC = await testo(c, '#cmd-verbale-consegna');
    OK(/Da firmare/.test(boxC) && /Rimanda la mail/.test(boxC) && !/Firmato dal cliente/.test(boxC) && !/Prepara/.test(boxC), 'capo tecnico: da firmare, «✉️ Rimanda la mail», non registra la risposta ⇒ "' + boxC.slice(0, 200) + '"');
    const consC = await c.page.evaluate(async id => { const r = await db.rpc('registra_risposta_verbale', { p_verbale_id: id, p_esito: 'con_riserve', p_storage_path: null, p_riserve: 'Prova da console', p_foto: [] }); return r.error ? r.error.code : 'passato'; },
      psql("select id from public.verbali_consegna where commessa_id = " + q(comm) + " and numero = 1"));
    OK(consC === '42501', 'console: il capo tecnico non registra la risposta del cliente (42501) ⇒ ' + consC);
    const errC = (await messaggi(c)).filter(m => /^err/.test(m) && !/Scrivi l'email/.test(m));
    OK(!errC.length, 'capo tecnico: nessun messaggio di errore ⇒ ' + errC.join(' / '));
    if (c.stato.erroriJs.length) KO('capo tecnico: errori JavaScript: ' + c.stato.erroriJs.join(' | '));
    await chiudi(c);

    // ── 5 giorni lavorativi dopo, nessuna risposta (silenzio-assenso spento) ──
    psql("update public.verbali_consegna set inviato_il = now() - interval '8 days', scadenza_silenzio = now() - interval '1 hour' where commessa_id = " + q(comm), 'supabase_admin');
    const g = await sessioneCome(browser, url, seg, 1280); sessioni.push(g);
    await attendiQuiete(g.stato, 2500, 30000);
    await toastSpia(g); await spiaMail(g);
    const tam = await g.page.evaluate(async () => { const f = FONTI_TOCCA_A_ME.find(x => x.id === 'verbali_da_sollecitare'); return f ? JSON.stringify(await f.conta()) : 'manca'; });
    OK(/"n":1/.test(tam), 'segreteria: «Cosa tocca a me» con 1 verbale da sollecitare ⇒ ' + tam.slice(0, 80));
    OK(verbDb() === '1:da_firmare', 'silenzio-assenso spento: il verbale resta da firmare ⇒ ' + verbDb());
    await g.page.evaluate(async () => { await apriVerbaliDaSollecitare(); });
    await attendiQuiete(g.stato, 1500);
    OK(await premi(g, '#vsf-elenco', '📣 Sollecita'), 'segreteria: «📣 Sollecita» dalla finestra');
    OK(psql("select solleciti from public.verbali_consegna where commessa_id = " + q(comm) + " and numero = 1") === '1' && (await g.page.evaluate(() => window.__mail.slice())).some(m => /Sollecito: Verbale di consegna/.test(m)), 'sollecito registrato e mail di sollecito aperta');
    OK(/Nessun verbale da sollecitare/.test(await testo(g, '#vsf-elenco')), 'dopo il sollecito: niente da sollecitare');
    await g.page.evaluate(() => closeM('m-verbali-sollecito'));
    await g.page.evaluate(async id => { await openCommessaDetail(id); mostraTabCommessa('commessa'); }, comm);
    await attendiQuiete(g.stato, 4000);
    OK(await premi(g, '#cmd-verbale-consegna', '⚠️ Riserve del cliente'), 'segreteria: «⚠️ Riserve del cliente»');
    await compila(g, { 'rvf-riserve': 'Porta P-71 rigata sul battente' });
    await (await g.page.$('#rvf-foto')).uploadFile(FOTO);
    await g.page.click('#rvf-salva'); await attendiQuiete(g.stato, 3500);
    OK(verbDb() === '1:con_riserve' && psql("select cardinality(riserve_foto) from public.verbali_consegna where commessa_id = " + q(comm) + " and numero = 1") === '1', 'verbale con riserve e la foto ⇒ ' + verbDb());
    OK(/con riserve: Porta P-71 rigata/.test(avvisoDb('verbale_riserve', 'capo_tecnico')) && psql("select count(*) from public.avvisi where tipo = 'verbale_riserve' and destinatario_id = " + q(rap.id) + " and stato = 'aperto' and rif_id = " + q(comm)) === '1',
      'avvisi delle riserve al capo tecnico e al rappresentante del cliente');
    OK(/Riserve del cliente: Porta P-71/.test(await testo(g, '#cmd-verbale-consegna')), 'scheda: riserve con la foto');
    OK(await premi(g, '#cmd-verbale-consegna', '📝 Prepara un nuovo verbale'), 'segreteria: «📝 Prepara un nuovo verbale»');
    await g.page.click('#vcf-salva'); await attendiQuiete(g.stato, 4000);
    OK(verbDb() === '1:con_riserve,2:da_firmare', 'verbale n. 2 da firmare ⇒ ' + verbDb());
    OK(await premi(g, '#cmd-verbale-consegna [data-verbale-consegna="' + psql("select id from public.verbali_consegna where commessa_id = " + q(comm) + " and numero = 2") + '"]', '✅ Firmato dal cliente'), 'segreteria: «✅ Firmato dal cliente»');
    await g.page.click('#rvf-salva'); await attendiQuiete(g.stato, 800);
    OK((await messaggi(g)).some(m => /Allega il verbale firmato/.test(m)), 'senza file: «Allega il verbale firmato»');
    await (await g.page.$('#rvf-file')).uploadFile(FIRMATO);
    await g.page.click('#rvf-salva'); await attendiQuiete(g.stato, 3500);
    OK(verbDb() === '1:con_riserve,2:firmato' && psql("select count(*) from public.commesse_documenti d join public.verbali_consegna v on v.firmato_documento_id = d.id where v.commessa_id = " + q(comm) + " and d.cartella = 'chiusura'") === '1',
      'verbale n. 2 firmato, file allegato alla commessa (cartella Chiusura) ⇒ ' + verbDb());
    const errG = (await messaggi(g)).filter(m => /^err/.test(m) && !/Allega il verbale firmato/.test(m));
    OK(!errG.length, 'segreteria: nessun messaggio di errore ⇒ ' + errG.join(' / '));
    if (g.stato.erroriJs.length) KO('segreteria: errori JavaScript: ' + g.stato.erroriJs.join(' | '));
    await chiudi(g);

    // ── Rappresentante: vede, non scrive; tecnico rifiutato (console) ──
    const r = await sessioneCome(browser, url, rap, 1280); sessioni.push(r);
    await attendiQuiete(r.stato, 2000, 30000);
    const rif = await r.page.evaluate(async (c, v2) => {
      const a = await db.rpc('fine_lavori_commessa', { p_commessa_id: c });
      const b = await db.rpc('segna_fine_lavori', { p_commessa_id: c, p_motivo_non_posate: 'Prova da console', p_causa_ritardo: 'meteo', p_causa_testo: null, p_nota: null });
      const d = await db.rpc('registra_risposta_verbale', { p_verbale_id: v2, p_esito: 'con_riserve', p_storage_path: null, p_riserve: 'Prova da console', p_foto: [] });
      const e = await db.rpc('sollecita_verbale_consegna', { p_verbale_id: v2, p_nota: null });
      return [a.error ? a.error.code : (a.data && a.data.verbali ? a.data.verbali.length : '?'), b.error ? b.error.code : 'passato', d.error ? d.error.code : 'passato', e.error ? e.error.code : 'passato'].join('|');
    }, comm, psql("select id from public.verbali_consegna where commessa_id = " + q(comm) + " and numero = 2"));
    OK(rif === '2|42501|42501|42501', 'rappresentante da console: legge i 2 verbali, fine lavori, risposta e sollecito rifiutati (42501) ⇒ ' + rif);
    await chiudi(r);
    const t = await sessioneCome(browser, url, tec, 390); sessioni.push(t);
    await attendiQuiete(t.stato, 2000, 30000);
    const rifT = await t.page.evaluate(async c => {
      const a = await db.rpc('fine_lavori_commessa', { p_commessa_id: c });
      const b = await db.rpc('segna_fine_lavori', { p_commessa_id: c });
      const d = await db.rpc('registra_verbale_consegna', { p_commessa_id: c, p_storage_path: c + '/chiusura/x.pdf', p_email: 'a@b.it', p_nota: null });
      return [a.error ? a.error.code : 'passato', b.error ? b.error.code : 'passato', d.error ? d.error.code : 'passato'].join('|');
    }, comm);
    OK(rifT === '42501|42501|42501', 'tecnico da console: lettura, fine lavori e verbale rifiutati (42501) ⇒ ' + rifT);
    await chiudi(t);

    // ── Senza sql/177: il sito come prima ──
    psql("set session_replication_role = replica; update public.commesse set stato = 'in_corso' where id = " + q(comm), 'supabase_admin');
    const s = await apriSito(browser, url); sessioni.push(s);
    s.stato.senza177 = true;
    await s.page.setViewport({ width: 390, height: 900 });
    await login(s, ct);
    await attendiQuiete(s.stato, 2500, 30000);
    await toastSpia(s);
    await s.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(s.stato, 4000);
    await s.page.evaluate(async id => { await apriStatoCommessa(id, ''); }, comm);
    await attendiQuiete(s.stato, 1500);
    const senza = await s.page.evaluate(() => ({ fine: !!ge('msc-fine-lavori'), stato: v('msc-stato'), conferma: !ge('msc-conferma').disabled, attiva: FINE.attiva, verbale: (ge('cmd-verbale-consegna') || {}).innerHTML || '' }));
    OK(!senza.fine && senza.stato === 'fine_lavori' && senza.conferma && senza.attiva === false && senza.verbale === '', 'senza sql/177: finestra come prima, nessun riquadro ⇒ ' + JSON.stringify(senza));
    await s.page.click('#msc-conferma'); await attendiQuiete(s.stato, 3000);
    OK(psql("select stato from public.commesse where id = " + q(comm)) === 'fine_lavori' && psql("select count(*) from public.commesse_fine_lavori where commessa_id = " + q(comm)) === '1',
      'senza sql/177: «Fine lavori» con cambia_stato_commessa, come prima');
    OK(await s.page.evaluate(() => (ge('cmd-verbale-consegna') || {}).innerHTML === ''), 'senza sql/177: nessun riquadro del verbale dopo la fine lavori');
    const errS = (await messaggi(s)).filter(m => /^err/.test(m));
    OK(!errS.length && !s.stato.erroriJs.length && !s.stato.console.filter(m => !/PGRST202|404/.test(m)).length, 'senza sql/177: nessun errore ⇒ ' + errS.concat(s.stato.erroriJs, s.stato.console).join(' / '));
    await chiudi(s);
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    // Pulizia (con replica i cascade non partono: prima le righe che puntano)
    const pulizia = [
      "delete from public.verbali_consegna where commessa_id = " + q(comm),
      "delete from public.commesse_fine_lavori where commessa_id = " + q(comm),
      "delete from public.commesse_documenti where commessa_id = " + q(comm) + " and cartella = 'chiusura' and caricato_il >= " + q(avvio),
      "delete from public.posizioni_posa where commessa_id = " + q(comm) + " and posizione_id in (select id from public.progetti_tecnici_posizioni where scheda_id = " + q(sch || VUOTO) + ")",
      "delete from public.avvisi_invii where avviso_id in (select id from public.avvisi where creato_il >= " + q(avvio) + ")",
      "delete from public.avvisi where creato_il >= " + q(avvio),
      "update public.avvisi set stato = 'aperto', chiuso_il = null, chiuso_da = null, chiuso_da_nome = null, chiuso_da_ruolo = null, esito = null where rif_id = " + q(comm) + " and chiuso_il >= " + q(avvio),
      "delete from public.commesse_storico where commessa_id = " + q(comm) + " and cambiato_il >= " + q(avvio),
      "delete from public.scadenze where oggetto_id = " + q(comm) + " and inizio >= " + q(avvio),
      "delete from public.progetti_tecnici_posizioni where scheda_id = " + q(sch || VUOTO),
      "delete from public.progetti_tecnici_schede where id = " + q(sch || VUOTO),
      "update public.commesse set stato = " + q(statoPrima) + ", data_inizio = " + (inizioPrima ? q(inizioPrima) : 'null') + ", data_fine_prevista = " + (finePrima ? q(finePrima) : 'null') + " where id = " + q(comm)
    ];
    for (const x of pulizia) { try { psql("set session_replication_role = replica; " + x, 'supabase_admin'); } catch (e) { console.error('pulizia: ' + e.message); } }
    try { psql(storageFinto ? "drop table storage.objects" : "delete from storage.objects where name like " + q(comm + '/chiusura/%'), 'supabase_admin'); } catch (e) { console.error('pulizia: ' + e.message); }
    // Nessuna riga orfana: ogni tabella con le righe di prima
    try {
      const dopo = psql(CONTA_TUTTE, 'supabase_admin');
      const mp = Object.fromEntries(prima.split(',').map(x => x.split('='))), md = Object.fromEntries(dopo.split(',').map(x => x.split('=')));
      const diverse = Object.keys(Object.assign({}, mp, md)).filter(k => mp[k] !== md[k]).map(k => k + ' ' + (mp[k] || '-') + '→' + (md[k] || '-'));
      if (diverse.length) KO('righe rimaste dopo la prova: ' + diverse.join(', ')); else righe.push('ok: nessuna riga rimasta (tutte le tabelle come prima)');
    } catch (e) { KO('conteggio finale: ' + e.message); }
  }
  righe.forEach(x => console.log(x));
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
