#!/usr/bin/env node
// F22.10 Fuori contratto → richiesta al venditore (js/180, agganci in js/42 e js/17; sql/365). Chrome headless, SOLO
// DATABASE LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>, con sql/365). Posta, telefono, finestre
// nuove e richieste esterne bloccate (solo il sito locale e i CDN).
// 1. Capo tecnico (390 px): nel buono «📨 Richiesta al venditore» con il nome del venditore; finestra con i lavori (quelli
//    nuovi spuntati, «senza contratto» no), nota, doppio tocco = un progetto in bozza del venditore collegato al buono,
//    avvisi al venditore e ad Acquisti; il buono dice «✅ Mandata a …».
// 2. Segreteria: stato della richiesta nel buono; cliente senza venditore = avviso giallo e nessun bottone. Titolare:
//    «📂 Apri il progetto» dal buono → riquadro «🧾 Dal buono di lavoro» con le 2 foto del tecnico.
// 3. Rappresentante: il progetto è tra le sue Bozze con «🧾 Dal buono», scheda con le foto, avviso nel 🔔.
// 4. Console: tecnico, rappresentante e Acquisti rifiutati dal database.
// Con F2210_SENZA=1 (copia SENZA sql/365): nessun riquadro nel buono, progetti come prima, nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> [F2210_SENZA=1] [F2210_DOWNLOAD=<cartella>] node fuori-contratto-venditore.spec.js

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
const CARTELLA_OUT = CONF.F2210_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f2210');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F22.10';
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

const SENZA = CONF.F2210_SENZA === '1';
const P = 'PROVA F22.10';
const uuid = t => (String(t).match(/[0-9a-f]{8}-[0-9a-f-]{27}/) || [])[0];

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const c365 = psql("select count(*) from pg_proc where proname = 'crea_progetto_da_buono'");
  if (SENZA && c365 !== '0') fermati('F2210_SENZA=1 ma sql/365 è nel database');
  if (!SENZA && c365 !== '1') fermati('sql/365 non eseguito nel database locale');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), ct = primo('capo_tecnico'), tec = primo('tecnico'), rap = primo('rappresentante'), com = primo('commerciale');
  const nomeRap = [rap.nome, rap.cognome].filter(Boolean).join(' ');
  const R = 'set session_replication_role = replica; ';
  const oggi = psql("select (now() at time zone 'Europe/Rome')::date");
  const ins = sql => uuid(psql(R + sql));
  const avvisoPrima = psql('select coalesce(max(id), 0) from public.avvisi');
  // ── Dati di prova: cliente del venditore senza contratto, buono con anomalie, straordinario e 2 foto; cliente senza venditore
  const cliA = ins("insert into public.clienti (ragione_sociale, rappresentante_id) values (" + q(P + ' Venditore Srl') + ", " + q(rap.id) + ") returning id");
  const odlA = ins("insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, stato, note_per_tecnico) values (" + q(cliA) + ", 'ordinario_programmato', " + q(tec.id) + ", " + q(oggi) + ", 'completato', " + q(P + ' A') + ") returning id");
  const schedaA = ins("insert into public.schede_lavoro (odl_id, tecnico_id, cliente_id, data_intervento, lavori_eseguiti, anomalie_rilevate, intervento_straordinario_richiesto, urgenza_straordinario, descrizione_intervento_necessario, stato) values (" +
    q(odlA) + ", " + q(tec.id) + ", " + q(cliA) + ", " + q(oggi) + ", " + q(P + ' controllo') + ", 'Porta REI del magazzino che non si chiude', true, 'entro_30_giorni', 'Sostituire il chiudiporta della porta REI', 'firmata') returning id");
  psql(R + "insert into public.schede_foto (scheda_id, odl_id, storage_path, nome_file, didascalia, tipo, caricato_da) values (" + q(schedaA) + ", " + q(odlA) + ", 'odl/" + odlA + "/f2210_0.jpg', 'porta.jpg', 'Porta REI', 'foto', " + q(tec.id) + "), (" +
    q(schedaA) + ", " + q(odlA) + ", 'odl/" + odlA + "/f2210_1.jpg', 'chiudiporta.jpg', null, 'foto', " + q(tec.id) + ")");
  const cliB = ins("insert into public.clienti (ragione_sociale) values (" + q(P + ' Senza venditore Snc') + ") returning id");
  const odlB = ins("insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, stato, note_per_tecnico) values (" + q(cliB) + ", 'ordinario_programmato', " + q(tec.id) + ", " + q(oggi) + ", 'completato', " + q(P + ' B') + ") returning id");
  const schedaB = ins("insert into public.schede_lavoro (odl_id, tecnico_id, cliente_id, data_intervento, lavori_eseguiti, anomalie_rilevate, stato) values (" +
    q(odlB) + ", " + q(tec.id) + ", " + q(cliB) + ", " + q(oggi) + ", " + q(P + ' controllo B') + ", 'Manichetta UNI 45 forata', 'firmata') returning id");

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const testoDi = (s, id) => s.page.evaluate(x => (document.getElementById(x) || {}).innerText || '', id);
  try {
    // ── 1. Capo tecnico a 390 px ─────────────────────────────────────
    const sCt = await sessioneCome(browser, url, ct, 390); sessioni.push(sCt);
    await sCt.page.evaluate(async x => { await openScheda(x); }, schedaA);
    await attendiQuiete(sCt.stato, 3000);
    let t = await testoDi(sCt, 'ms-buono');
    if (SENZA) {
      if (!/Richiesta al venditore/.test(t) && /Lavori fuori contratto/i.test(t)) ok('capo tecnico senza sql/365: buono come prima (lavori fuori contratto, nessun riquadro del venditore)');
      else KO('buono senza sql/365: ' + t.slice(0, 600));
    } else {
      if (/📨 Richiesta al venditore/.test(t) && t.includes(nomeRap) && /2 foto del tecnico/.test(t)) ok('capo tecnico (390 px): nel buono «📨 Richiesta al venditore» con il venditore del cliente (' + nomeRap + ') e le 2 foto');
      else KO('riquadro venditore: ' + t.slice(0, 900));
      await sCt.page.evaluate(() => ge('ms-buono-venditore-btn').click());
      await attendi(400);
      const voci = await sCt.page.evaluate(() => Array.from(document.querySelectorAll('#fv-lavori .fv-voce')).map(c => (c.checked ? 'SI ' : 'NO ') + c.closest('label').innerText.trim().slice(0, 40)));
      const senzaContratto = voci.find(x => /senza contratto/i.test(x)), straord = voci.find(x => /straordinario/i.test(x));
      if (senzaContratto && senzaContratto.startsWith('NO') && straord && straord.startsWith('SI')) ok('finestra: «Cliente senza contratto» non spuntato (riguarda la fattura), «Intervento straordinario» spuntato');
      else KO('voci della finestra: ' + JSON.stringify(voci));
      const tecTesto = await testoDi(sCt, 'fv-tecnico');
      if (/Porta REI del magazzino/.test(tecTesto) && /Sostituire il chiudiporta/.test(tecTesto)) ok('finestra: anomalie e intervento necessario del tecnico'); else KO('finestra tecnico: ' + tecTesto);
      await sCt.page.screenshot({ path: path.join(CARTELLA_OUT, 'finestra-venditore-390.png') });
      await sCt.page.evaluate(() => { ge('fv-note').value = 'Il cliente chiede il prezzo entro venerdì'; const b = ge('fv-manda'); b.click(); b.click(); });
      await attendiQuiete(sCt.stato, 2500);
      const pr = psql("select count(*) || '|' || coalesce(max(stato), '') || '|' || coalesce(max(rappresentante_id::text), '') from public.progetti_tecnici where scheda_lavoro_id = " + q(schedaA)).split('|');
      if (pr[0] === '1' && pr[1] === 'bozza' && pr[2] === rap.id) ok('doppio tocco: UN progetto in bozza del venditore, collegato al buono'); else KO('progetti dal buono: ' + pr.join('|'));
      const descr = psql("select descrizione_tecnica from public.progetti_tecnici where scheda_lavoro_id = " + q(schedaA));
      if (/Da proporre al cliente:\n- Intervento straordinario/.test(descr) && !/senza contratto/i.test(descr) && /Note dell'ufficio: Il cliente chiede il prezzo entro venerdì/.test(descr) && /Foto del tecnico: 2/.test(descr)) ok('progetto: lavori spuntati, nota dell\'ufficio e «Foto del tecnico: 2» nella descrizione');
      else KO('descrizione: ' + descr.slice(0, 600));
      const avv = psql("select string_agg(tipo || ':' || coalesce(destinatario_id::text, destinatario_ruolo), ',' order by tipo) from public.avvisi where id > " + avvisoPrima + " and tipo like 'fuori_contratto%'");
      if (avv === 'fuori_contratto:' + rap.id + ',fuori_contratto_prezzo:commerciale') ok('avvisi: al venditore e ad Acquisti (prezzo)'); else KO('avvisi: ' + avv);
      t = await testoDi(sCt, 'ms-buono');
      if (/✅ Mandata a/.test(t) && !/Apri il progetto/.test(t) && sCt.stato.dialoghi.length === 0) ok('capo tecnico: il buono dice «✅ Mandata a ' + nomeRap + '», senza «Apri il progetto» (non legge i progetti)');
      else KO('buono dopo: ' + t.slice(0, 700) + ' dialoghi ' + JSON.stringify(sCt.stato.dialoghi));
      await sCt.page.screenshot({ path: path.join(CARTELLA_OUT, 'buono-mandato-390.png') });
    }

    // ── 2. Segreteria ────────────────────────────────────────────────
    const sSeg = await sessioneCome(browser, url, seg, 1280); sessioni.push(sSeg);
    await sSeg.page.evaluate(async x => { await openScheda(x); }, schedaB);
    await attendiQuiete(sSeg.stato, 3000);
    t = await testoDi(sSeg, 'ms-buono');
    if (SENZA) { if (!/Richiesta al venditore/.test(t)) ok('segreteria senza sql/365: nessun riquadro'); else KO('segreteria senza sql/365: ' + t.slice(0, 300)); }
    else if (/non ha un venditore/.test(t) && !(await sSeg.page.evaluate(() => !!ge('ms-buono-venditore-btn')))) ok('segreteria: cliente senza venditore = avviso giallo, nessun bottone');
    else KO('buono senza venditore: ' + t.slice(0, 600));
    if (!SENZA) {
      await sSeg.page.evaluate(async x => { closeM('m-scheda'); await openScheda(x); }, schedaA);
      await attendiQuiete(sSeg.stato, 3000);
      t = await testoDi(sSeg, 'ms-buono-venditore');
      if (/✅ Mandata a/.test(t) && !/Apri il progetto/.test(t)) ok('segreteria: nel buono lo stato della richiesta («✅ Mandata a …, in bozza dal venditore»)');
      else KO('buono (segreteria): ' + t.slice(0, 400));
      // Titolare: «📂 Apri il progetto» dal buono
      const sTit = await sessioneCome(browser, url, primo('titolare'), 1280); sessioni.push(sTit);
      await sTit.page.evaluate(async x => { await openScheda(x); }, schedaA);
      await attendiQuiete(sTit.stato, 3000);
      await sTit.page.evaluate(() => { const b = Array.from(document.querySelectorAll('#ms-buono-venditore button')).find(x => /Apri il progetto/.test(x.innerText)); b.click(); });
      await attendiQuiete(sTit.stato, 3000);
      t = await testoDi(sTit, 'pd-buono-origine');
      if (/Dal buono di lavoro n\./.test(t) && /Foto del tecnico \(2\)/.test(t) && (await sTit.page.evaluate(() => document.querySelectorAll('#pd-buono-origine .fv-foto').length)) === 2) ok('titolare: «📂 Apri il progetto» dal buono → «🧾 Dal buono di lavoro» con le 2 foto del tecnico');
      else KO('scheda progetto (titolare): ' + t.slice(0, 500));
    }

    // ── 3. Rappresentante ────────────────────────────────────────────
    const sRap = await sessioneCome(browser, url, rap, 390); sessioni.push(sRap);
    await sRap.page.evaluate(() => gotoPage('progetti'));
    await attendiQuiete(sRap.stato, 3000);
    t = await testoDi(sRap, 'progetti-lista');
    if (SENZA) { if (!/Dal buono/.test(t) && !/Errore/.test(t)) ok('rappresentante senza sql/365: elenco dei progetti come prima'); else KO('progetti senza sql/365: ' + t.slice(0, 300)); }
    else {
      if (/Bozze/i.test(t) && /Fuori contratto – buono n\./.test(t) && /🧾 Dal buono/.test(t)) ok('rappresentante (390 px): la richiesta è tra le sue Bozze con «🧾 Dal buono»'); else KO('elenco progetti: ' + t.slice(0, 800));
      const idP = psql("select id from public.progetti_tecnici where scheda_lavoro_id = " + q(schedaA));
      await sRap.page.evaluate(async x => { await openProgettoDetail(x); }, idP);
      await attendiQuiete(sRap.stato, 3000);
      t = await testoDi(sRap, 'pd-buono-origine');
      if (/Foto del tecnico \(2\)/.test(t) && /Porta REI del magazzino/.test(t)) ok('rappresentante: nella scheda del progetto il buono di origine con anomalie e 2 foto'); else KO('scheda progetto (rappresentante): ' + t.slice(0, 500));
      await sRap.page.screenshot({ path: path.join(CARTELLA_OUT, 'progetto-rappresentante-390.png') });
      const avvisi = await sRap.page.evaluate(async () => { const a = await leggiMieiAvvisi(true); return (a || []).filter(x => x.tipo === 'fuori_contratto').map(x => (TIPI_AVVISO[x.tipo] || {}).nome + ': ' + x.testo); });
      if (avvisi.length === 1 && /Lavoro fuori contratto da proporre/.test(avvisi[0])) ok('rappresentante: avviso «' + avvisi[0].slice(0, 90) + '…»'); else KO('avvisi del venditore: ' + JSON.stringify(avvisi));
    }

    // ── 4. Console: ruoli non ammessi ────────────────────────────────
    for (const [u, nome] of [[tec, 'tecnico'], [rap, 'rappresentante'], [com, 'Acquisti (commerciale)']]) {
      try { await rest('/rpc/crea_progetto_da_buono', tokenDi(u), { metodo: 'POST', corpo: { p_scheda_id: schedaB, p_lavori: '- console', p_note: null } }); KO(nome + ': richiesta creata da console'); }
      catch (e) { ok('console di ' + nome + ': richiesta rifiutata dal database (' + e.message.slice(0, 80) + ')'); }
    }
    if (!SENZA) {
      try { await rest('/progetti_tecnici?id=eq.' + psql("select id from public.progetti_tecnici where scheda_lavoro_id = " + q(schedaA)), tokenDi(rap), { metodo: 'PATCH', corpo: { scheda_lavoro_id: schedaB } }); KO('rappresentante: collegamento al buono cambiato da console'); }
      catch (e) { ok('console del rappresentante: collegamento a un altro buono rifiutato (' + e.message.slice(0, 80) + ')'); }
    }
    // ── Errori ───────────────────────────────────────────────────────
    sessioni.forEach((s, i) => {
      if (s.stato.erroriJs.length) KO('errori JavaScript (sessione ' + i + '): ' + s.stato.erroriJs.join(' | '));
      const rete = s.stato.rete.filter(r => !rpcAttivaMancante(r) && !/storage\.objects/.test(r.msg || '') && !/^\/object\/sign\//.test(r.dove) && !(/^\/impianti$/.test(r.dove) && /relationship between 'impianti' and 'impianti'/.test(r.msg)));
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
      const cl = [cliA, cliB].map(q).join(',');
      psql(R + "delete from public.avvisi where id > " + avvisoPrima + " and tipo like 'fuori_contratto%'");
      if (!SENZA) psql(R + "delete from public.progetti_tecnici where scheda_lavoro_id in (" + [schedaA, schedaB].map(q).join(',') + ")");
      psql(R + "delete from public.schede_foto where odl_id in (" + [odlA, odlB].map(q).join(',') + ")");
      psql(R + "delete from public.schede_lavoro where cliente_id in (" + cl + ")");
      psql(R + "delete from public.ordini_lavoro where cliente_id in (" + cl + ")");
      psql(R + "delete from public.clienti where id in (" + cl + ")");
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('ok  ' + r));
  fallimenti.forEach(r => console.log('FALLITO ' + r));
  console.log('Schermate: ' + CARTELLA_OUT);
  console.log(fallimenti.length ? 'FALLITO: ' + fallimenti.length : 'TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
