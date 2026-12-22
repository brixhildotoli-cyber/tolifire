#!/usr/bin/env node
// F22.13 tempi reali dei buoni e ritaratura (js/183 con agganci in js/11 e js/42; sql/368). Chrome headless, SOLO DATABASE
// LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>, con sql/94, 96, 114, 124, 357-367 e 368). Posta,
// telefono, finestre nuove e richieste esterne bloccate (solo il sito locale e i CDN).
// 1. Tecnico a 390 px: riquadro «⏱️ Tempi dell'uscita» con 🚐 Parto → 📍 Arrivato → ✅ Finito → 🏠 Rientrato in ordine;
//    senza tocchi il buono chiede conferma (Annulla = nessun buono); senza rientro si salva con l'avviso giallo e resta
//    «da completare»; «🏠 Sono rientrato» da Cosa tocca a me lo completa.
// 2. Due uscite con il viaggio reale +20% (36 minuti su 30) alzano da sole la durata della sede (registro e avviso ad
//    Acquisti); due più veloci (24) = solo una proposta: il titolare la approva dalla finestra «📊 Tempi reali».
// 3. Capo tecnico: buono con gli orari mancanti in Cosa tocca a me, «✏️ Correggi orari» con il motivo; riquadro nel buono.
// 4. Console: tecnico, segreteria e capo tecnico rifiutati dal database dove non ammessi.
// Con F2213_SENZA=1 (copia SENZA sql/368): niente riquadro, il buono si chiude come prima, nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> [F2213_SENZA=1] node tempi-reali.spec.js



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
const CARTELLA_OUT = CONF.F2213_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f2213');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F22.13';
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



const SENZA = CONF.F2213_SENZA === '1';
const P = 'PROVA F22.13';
const uuid = t => (String(t).match(/[0-9a-f]{8}-[0-9a-f-]{27}/) || [])[0];
async function contaToccaAMe(s, id) {
  return s.page.evaluate(async x => { await caricaToccaAMe(); const r = risultatiToccaAMe[x]; return r ? r.n : null; }, id);
}

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const c368 = psql("select count(*) from pg_proc where proname = 'tempi_reali_attivo'");
  if (SENZA && c368 !== '0') fermati('F2213_SENZA=1 ma sql/368 è nel database');
  if (!SENZA && c368 !== '1') fermati('sql/368 non eseguito nel database locale');
  if (psql("select count(*) from information_schema.columns where table_name = 'sedi_cliente' and column_name = 'durata_base_min'") !== '1') fermati('serve sql/124 (durata della sede)');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), ct = primo('capo_tecnico'), tec = primo('tecnico'), tit = primo('titolare'), com = primo('commerciale');
  const R = 'set session_replication_role = replica; ';
  const oggi = psql("select (now() at time zone 'Europe/Rome')::date");
  const ieri = psql("select ((now() at time zone 'Europe/Rome') - interval '1 day')::date");
  const ins = sql => uuid(psql(R + sql));
  // ── Dati di prova: sede a 20 km e 30 minuti ──────────────────────────
  const cli = ins("insert into public.clienti (ragione_sociale) values (" + q(P + ' Srl') + ") returning id");
  const sede = ins("insert into public.sedi_cliente (cliente_id, tipo, nome, via, citta, principale, km_base, durata_base_min) values (" + q(cli) + ", 'operativa', 'Magazzino', 'Via Prova 1', 'Pisa', true, 20, 30) returning id");
  const nuovoOdl = nota => ins("insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, sede_id, stato, note_per_tecnico) values (" + q(cli) + ", 'ordinario_programmato', " + q(tec.id) + ", " + q(oggi) + ", " + q(sede) + ", 'pianificato', " + q(P + ' ' + nota) + ") returning id");
  const odl = [1, 2, 3, 4, 5].map(i => nuovoOdl('uscita ' + i));
  const presidio = ins("insert into public.impianti (cliente_id, sede_id, tipo, matricola, stato, periodicita_mesi) values (" + q(cli) + ", " + q(sede) + ", 'estintore', 'P2213-1', 'ok', 6) returning id");
  const durata = () => psql("select durata_base_min from public.sedi_cliente where id = " + q(sede));

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const testoDi = (s, id) => s.page.evaluate(x => (document.getElementById(x) || {}).innerText || '', id);
  // Apre l'intervento nella pagina del tecnico e va al passo Chiusura
  async function apriIntervento(s, id) {
    await s.page.evaluate(async x => { await disegnaTendinaInterventiTecnico(); ge('tc-odl').value = x; await preloadFromOdl(); }, id);
    await attendiQuiete(s.stato, 1200);
  }
  async function vaiAllaChiusura(s) {
    for (const n of [0, 1, 2, 3]) { await s.page.evaluate(x => tnext(x), n); await attendiQuiete(s.stato, 700); }
  }
  // Tocchi con l'ora simulata: partenza fra 'oreFa' ore, viaggio 'viaggio' minuti, lavoro 60
  async function tocchiSimulati(s, oreFa, viaggio, rientro) {
    await s.page.evaluate((h, m, r) => {
      const p = Date.now() - h * 3600000;
      TEMPI_REALI.stato.tocchi = { partenza: new Date(p).toISOString(), arrivo: new Date(p + m * 60000).toISOString(), fine: new Date(p + (m + 60) * 60000).toISOString() };
      if (r) TEMPI_REALI.stato.tocchi.rientro = new Date(p + (m + 90) * 60000).toISOString();
      TEMPI_REALI.stato.partenzaDa = 'base';
      scriviTempiUscita(); disegnaTempiUscitaTecnico();
    }, oreFa, viaggio, rientro);
  }
  try {
    // ── 1. Tecnico a 390 px ───────────────────────────────────────────
    const sTec = await sessioneCome(browser, url, tec, 390); sessioni.push(sTec);
    await sTec.page.evaluate(() => gotoPage('tecnico'));
    await attendiQuiete(sTec.stato, 1500);
    await apriIntervento(sTec, odl[0]);
    const vis = await sTec.page.evaluate(() => { const b = ge('tc-tempi-uscita'); return b ? b.style.display : 'manca'; });
    if (SENZA) {
      if (vis === 'none') ok('senza sql/368: nessun riquadro «Tempi dell\'uscita»'); else KO('senza sql/368 il riquadro si vede: ' + vis);
      await vaiAllaChiusura(sTec);
      const vis4 = await sTec.page.evaluate(() => ge('tc-tempi-uscita-chiusura').style.display);
      if (vis4 === 'none') ok('senza sql/368: niente riquadro nemmeno nel passo Chiusura'); else KO('senza: chiusura ' + vis4);
      await sTec.page.evaluate(() => { ge('tc18').value = 'Sig. Rossi'; ge('tc4').value = '09:00'; ge('tc17').value = '10:00'; });
      sTec.stato.dialoghi = [];
      await sTec.page.evaluate(() => salvaInt());
      await attendiQuiete(sTec.stato, 3500);
      const st = psql("select o.stato || '|' || s.stato from public.ordini_lavoro o join public.schede_lavoro s on s.odl_id = o.id where o.id = " + q(odl[0]));
      if (st === 'completato|firmata' && !sTec.stato.dialoghi.some(d => /toccato/.test(d))) ok('senza sql/368: il tecnico chiude il buono come prima, senza conferme nuove'); else KO('senza sql/368 salvataggio: ' + st + ' ' + JSON.stringify(sTec.stato.dialoghi));
      const sch = psql("select id from public.schede_lavoro where odl_id = " + q(odl[0]));
      const sCt = await sessioneCome(browser, url, ct, 1280); sessioni.push(sCt);
      await sCt.page.evaluate(async x => { await openScheda(x); }, sch);
      await attendiQuiete(sCt.stato, 3000);
      const t = await testoDi(sCt, 'ms-buono');
      if (/Buono di lavoro/.test(t) && !/Tempi dell'uscita/i.test(t)) ok('senza sql/368: il buono si apre come prima, senza riquadro nuovo'); else KO('buono senza 368: ' + t.slice(0, 300));
      const tam = await sCt.page.evaluate(async () => { await caricaToccaAMe(); return ['tempi-rientro', 'tempi-mancanti'].map(x => risultatiToccaAMe[x] ? risultatiToccaAMe[x].n : null); });
      if (tam.every(x => x === null)) ok('senza sql/368: nessuna riga nuova in Cosa tocca a me del capo tecnico'); else KO('cosa tocca a me senza 368: ' + JSON.stringify(tam));
      const sTit = await sessioneCome(browser, url, tit, 1280); sessioni.push(sTit);
      const tamT = await sTit.page.evaluate(async () => { await caricaToccaAMe(); return risultatiToccaAMe['tempi-proposte'] ? risultatiToccaAMe['tempi-proposte'].n : null; });
      if (tamT === null) ok('senza sql/368: nessuna riga «Tempi reali» per il titolare'); else KO('titolare senza 368: ' + tamT);
    } else {
      if (vis === 'block') ok('tecnico (390 px): riquadro «⏱️ Tempi dell\'uscita» nel passo Dati'); else KO('riquadro tempi: ' + vis);
      // tocco fuori ordine: Arrivato prima di Parto
      await sTec.page.click('#tc-tempi-uscita button[data-k="arrivo"]');
      const t0 = await sTec.page.evaluate(() => Object.keys(TEMPI_REALI.stato.tocchi).length);
      await sTec.page.click('#tc-tempi-uscita button[data-k="partenza"]');
      await attendi(300);
      const dopoParto = await testoDi(sTec, 'tc-tempi-uscita');
      const prossimo = await sTec.page.evaluate(() => { const b = document.querySelector('#tc-tempi-uscita button.p'); return b ? { k: b.dataset.k } : null; });
      if (t0 === 0 && /Partito alle \d\d:\d\d/.test(dopoParto) && prossimo && prossimo.k === 'arrivo') ok('tecnico: «📍 Arrivato» prima di «🚐 Parto» non si registra; dopo «🚐 Parto» il bottone dice «Partito alle HH:MM» e il prossimo è «📍 Arrivato»');
      else KO('tocchi: ' + t0 + ' ' + dopoParto.slice(-200) + ' ' + JSON.stringify(prossimo));
      await sTec.page.click('#tc-tempi-uscita button[data-k="arrivo"]');
      await attendi(200);
      const tc4 = await sTec.page.evaluate(() => ge('tc4').value);
      if (/^\d\d:\d\d$/.test(tc4)) ok('tecnico: «📍 Arrivato» scrive anche «Ora inizio» (' + tc4 + ')'); else KO('ora inizio: ' + tc4);
      // i tocchi restano sul telefono ricaricando la pagina
      await sTec.page.reload({ waitUntil: 'load' });
      await sTec.page.waitForFunction(() => typeof ROLE !== 'undefined' && ROLE && ME && document.querySelector('.page.on'), { timeout: 25000 });
      await attendiQuiete(sTec.stato, 1500);
      await sTec.page.evaluate(() => gotoPage('tecnico'));
      await attendiQuiete(sTec.stato, 1500);
      const restano = await sTec.page.evaluate(() => TEMPI_REALI.stato && Object.keys(TEMPI_REALI.stato.tocchi).join(','));
      if (restano === 'partenza,arrivo') ok('tecnico: ricaricando la pagina i tocchi restano sul telefono'); else KO('tocchi dopo il ricaricamento: ' + restano);
      // 1b. Nessun tocco: conferma, Annulla = nessun buono
      await sTec.page.evaluate(() => { TEMPI_REALI.stato.tocchi = {}; scriviTempiUscita(); disegnaTempiUscitaTecnico(); });
      await apriIntervento(sTec, odl[4]);
      await vaiAllaChiusura(sTec);
      await sTec.page.evaluate(() => { ge('tc18').value = 'Sig. Rossi'; });
      sTec.stato.rispondiNo = true; sTec.stato.dialoghi = [];
      await sTec.page.evaluate(() => salvaInt());
      await attendiQuiete(sTec.stato, 1500);
      sTec.stato.rispondiNo = false;
      const n5 = psql("select count(*) from public.schede_lavoro where odl_id = " + q(odl[4]));
      if (n5 === '0' && sTec.stato.dialoghi.some(d => /Non hai toccato/.test(d))) ok('tecnico: senza i tocchi il buono chiede conferma; con Annulla nessun buono salvato');
      else KO('conferma senza tocchi: schede=' + n5 + ' ' + JSON.stringify(sTec.stato.dialoghi));
      // 1c. Primo buono: viaggio 36 minuti (+20%), senza rientro
      await apriIntervento(sTec, odl[0]);
      await tocchiSimulati(sTec, 3, 36, false);
      await sTec.page.evaluate(() => { const cb = document.querySelector('#pcl input[type=checkbox]'); if (cb) { cb.checked = true; } });
      await vaiAllaChiusura(sTec);
      await sTec.page.evaluate(() => { const cb = document.querySelector('#pcl input[type=checkbox]'); if (cb && !cb.checked) { cb.checked = true; } ge('tc18').value = 'Sig. Rossi'; });
      const avvChiusura = await testoDi(sTec, 'tc-tempi-uscita-chiusura');
      await sTec.page.screenshot({ path: path.join(CARTELLA_OUT, 'tecnico-tempi-390.png'), fullPage: true });
      if (/Manca «🏠 Rientrato»/.test(avvChiusura)) ok('tecnico: nel passo Chiusura avviso giallo «Manca 🏠 Rientrato: il buono resta da completare»'); else KO('avviso chiusura: ' + avvChiusura.slice(0, 300));
      sTec.stato.dialoghi = [];
      await sTec.page.evaluate(() => { salvaInt(); salvaInt(); });
      await attendiQuiete(sTec.stato, 3500);
      const b1 = psql("select count(*) || '|' || max(viaggio_min) || '|' || bool_and(rientro_il is null) || '|' || coalesce(max(presidi_per_tipo::text), 'vuoto') from public.schede_lavoro where odl_id = " + q(odl[0]));
      if (b1 === '1|36|true|{"estintore": 1}' && !sTec.stato.dialoghi.some(d => /toccato/.test(d))) ok('tecnico: buono senza rientro salvato senza conferme (doppio tocco = uno): viaggio 36 minuti, rientro vuoto, presidi per tipo {estintore: 1}');
      else KO('primo buono: ' + b1 + ' ' + JSON.stringify(sTec.stato.dialoghi));
      if (durata() === '30') ok('una sola uscita lenta: la durata della sede resta 30 minuti'); else KO('durata dopo 1: ' + durata());
      const tocchiDopo = await sTec.page.evaluate(() => Object.keys(TEMPI_REALI.stato.tocchi).length);
      if (tocchiDopo === 0) ok('tecnico: dopo il salvataggio i tocchi ripartono da zero'); else KO('tocchi dopo il salvataggio: ' + tocchiDopo);
      const nRientro = await contaToccaAMe(sTec, 'tempi-rientro');
      if (nRientro === 1) ok('Cosa tocca a me del tecnico: «🏠 Buoni senza l\'ora di rientro» = 1'); else KO('rientro in cosa tocca a me: ' + nRientro);
      await sTec.page.evaluate(() => apriRientroTecnico());
      await attendiQuiete(sTec.stato, 1200);
      await sTec.page.evaluate(() => { const b = Array.from(document.querySelectorAll('#m-rientro button')).find(x => /Sono rientrato/.test(x.textContent)); b.click(); });
      await attendiQuiete(sTec.stato, 1500);
      const r1 = psql("select rientro_il is not null from public.schede_lavoro where odl_id = " + q(odl[0]));
      const nRientro2 = await contaToccaAMe(sTec, 'tempi-rientro');
      if (r1 === 't' && nRientro2 === 0) ok('tecnico: «🏠 Sono rientrato adesso» mette l\'ora di rientro, la riga sparisce'); else KO('sono rientrato: ' + r1 + ' / ' + nRientro2);
      // 2. Seconda uscita lenta (+20%) con il rientro: la durata si alza da sola
      await apriIntervento(sTec, odl[1]);
      await tocchiSimulati(sTec, 2, 36, true);
      await vaiAllaChiusura(sTec);
      await sTec.page.evaluate(() => { ge('tc18').value = 'Sig. Rossi'; });
      await sTec.page.evaluate(() => salvaInt());
      await attendiQuiete(sTec.stato, 3500);
      const reg = psql("select count(*) || '|' || max(valore_prima) || '|' || max(valore_dopo) from public.ritarature_tempi where sede_id = " + q(sede) + " and tipo = 'durata_sede_alzata' and stato = 'applicata'");
      const avv = psql("select count(*) from public.avvisi where tipo = 'durata_sede_alzata' and destinatario_ruolo = 'commerciale' and rif_tabella = 'ritarature_tempi' and testo like '%da 30 a 36 minuti%'");
      if (durata() === '36' && reg === '1|30.00|36.00' && avv === '1') ok('due uscite con il viaggio reale +20%: durata della sede alzata da sola da 30 a 36 minuti, registro con prima e dopo, avviso ad Acquisti');
      else KO('ritaratura: durata=' + durata() + ' registro=' + reg + ' avviso=' + avv);
      // 2b. Due uscite più veloci (24 minuti): solo una proposta
      for (const i of [2, 3]) {
        await apriIntervento(sTec, odl[i]);
        await tocchiSimulati(sTec, 1.5 - i * 0.1, 24, true);
        await vaiAllaChiusura(sTec);
        await sTec.page.evaluate(() => { ge('tc18').value = 'Sig. Rossi'; });
        await sTec.page.evaluate(() => salvaInt());
        await attendiQuiete(sTec.stato, 3000);
      }
      const prop = psql("select count(*) || '|' || max(valore_dopo) from public.ritarature_tempi where sede_id = " + q(sede) + " and tipo = 'durata_sede_ribasso' and stato = 'da_decidere'");
      if (durata() === '36' && prop === '1|24.00') ok('due uscite più veloci (24 minuti): la durata NON cambia da sola, solo una proposta al titolare (36 → 24)');
      else KO('proposta al ribasso: durata=' + durata() + ' proposta=' + prop);
      // 4. Console del tecnico
      const sch1 = psql("select id from public.schede_lavoro where odl_id = " + q(odl[0]));
      const propId = psql("select id from public.ritarature_tempi where sede_id = " + q(sede) + " and tipo = 'durata_sede_ribasso' and stato = 'da_decidere'");
      const c1 = await daConsole(sTec, "const r = await db.from('schede_lavoro').update({ partenza_il: new Date(Date.now() - 7200000).toISOString() }).eq('id', '" + sch1 + "').select('id'); return r.error ? r.error.code : 'passato';");
      const c2 = await daConsole(sTec, "const r = await db.rpc('decidi_ritaratura_tempi', { p_id: '" + propId + "', p_scelta: 'accetta', p_motivo: 'da console' }); return r.error ? r.error.code : 'passato';");
      const c3 = await daConsole(sTec, "const r = await db.rpc('correggi_tempi_buono', { p_scheda_id: '" + sch1 + "', p_partenza: null, p_arrivo: null, p_fine: null, p_rientro: null, p_partenza_da: null, p_motivo: 'da console' }); return r.error ? r.error.code : 'passato';");
      const c4 = await daConsole(sTec, "const r = await db.rpc('tempi_reali_riepilogo', { p_dal: '" + ieri + "', p_al: '" + oggi + "' }); return r.error ? r.error.code : 'passato';");
      if ([c1, c2, c3, c4].join() === '42501,42501,42501,42501') ok('console del tecnico: orari del buono, decisione, correzione e riepilogo rifiutati dal database (42501)'); else KO('console tecnico: ' + [c1, c2, c3, c4].join());

      // ── 3. Capo tecnico ─────────────────────────────────────────────
      // buono di ieri senza orari (come uno salvato senza toccare i bottoni)
      const odlIeri = ins("insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, sede_id, stato) values (" + q(cli) + ", 'ordinario_programmato', " + q(tec.id) + ", " + q(ieri) + ", " + q(sede) + ", 'completato') returning id");
      const schIeri = uuid(psql("insert into public.schede_lavoro (odl_id, tecnico_id, cliente_id, data_intervento, stato, esito) values (" + q(odlIeri) + ", " + q(tec.id) + ", " + q(cli) + ", " + q(ieri) + ", 'firmata', 'conforme') returning id"));
      const sCt = await sessioneCome(browser, url, ct, 1280); sessioni.push(sCt);
      const nMan = await contaToccaAMe(sCt, 'tempi-mancanti');
      if (nMan >= 1) ok('Cosa tocca a me del capo tecnico: «⏱️ Buoni con gli orari mancanti» (' + nMan + ')'); else KO('orari mancanti: ' + nMan);
      await sCt.page.evaluate(() => apriTempiMancanti());
      await attendiQuiete(sCt.stato, 1500);
      const tMan = await testoDi(sCt, 'm-tempi-mancanti');
      if (/Parto manca/.test(tMan) && /Correggi orari/.test(tMan)) ok('capo tecnico: elenco con «Parto manca» e «✏️ Correggi orari»'); else KO('elenco mancanti: ' + tMan.slice(0, 300));
      await sCt.page.evaluate(x => apriCorreggiTempi(x), schIeri);
      await attendiQuiete(sCt.stato, 1200);
      sCt.stato.dialoghi = [];
      await sCt.page.evaluate(d => {
        ge('tcor-partenza').value = d + 'T08:00'; ge('tcor-arrivo').value = d + 'T08:30'; ge('tcor-fine').value = d + 'T09:30'; ge('tcor-rientro').value = d + 'T10:00';
        ge('tcor-da').value = 'cliente';
      }, ieri);
      await sCt.page.evaluate(() => { const b = Array.from(document.querySelectorAll('#m-tempi-correggi button')).find(x => /Salva la correzione/.test(x.textContent)); b.click(); });
      await attendiQuiete(sCt.stato, 1000);
      const senzaMot = psql("select partenza_il is null from public.schede_lavoro where id = " + q(schIeri));
      await sCt.page.evaluate(() => { ge('tcor-motivo').value = 'Telefono scarico tutto il giorno'; const b = Array.from(document.querySelectorAll('#m-tempi-correggi button')).find(x => /Salva la correzione/.test(x.textContent)); b.click(); });
      await attendiQuiete(sCt.stato, 1500);
      const cor = psql("select to_char(partenza_il at time zone 'Europe/Rome', 'HH24:MI') || '|' || to_char(rientro_il at time zone 'Europe/Rome', 'HH24:MI') || '|' || tempi_corretti_motivo || '|' || (tempi_corretti_da = " + q(ct.id) + ") from public.schede_lavoro where id = " + q(schIeri));
      if (senzaMot === 't' && cor === '08:00|10:00|Telefono scarico tutto il giorno|true') ok('capo tecnico: senza motivo non salva; con il motivo gli orari sono corretti (08:00 → 10:00) con il suo nome');
      else KO('correzione: ' + senzaMot + ' / ' + cor);
      // riquadro nel buono
      await sCt.page.evaluate(async x => { closeM('m-tempi-correggi'); closeM('m-tempi-mancanti'); await openScheda(x); }, sch1);
      await attendiQuiete(sCt.stato, 3000);
      const tb = await testoDi(sCt, 'ms-buono');
      if (/Tempi dell'uscita/i.test(tb) && /viaggio 36 min/.test(tb) && /Correggi orari/.test(tb) && /Presidi controllati: .*Estintori: 1/.test(tb)) ok('buono (capo tecnico): riquadro «⏱️ Tempi dell\'uscita» con viaggio 36 min, presidi per tipo e «✏️ Correggi orari»');
      else KO('riquadro nel buono: ' + tb.slice(0, 500));
      const c5 = await daConsole(sCt, "const r = await db.rpc('decidi_ritaratura_tempi', { p_id: '" + propId + "', p_scelta: 'accetta', p_motivo: 'da console' }); return r.error ? r.error.code : 'passato';");
      if (c5 === '42501') ok('console del capo tecnico: la proposta al titolare non si decide (42501)'); else KO('capo tecnico decide: ' + c5);
      const sSeg = await sessioneCome(browser, url, seg, 1280); sessioni.push(sSeg);
      const c6 = await daConsole(sSeg, "const r = await db.rpc('correggi_tempi_buono', { p_scheda_id: '" + sch1 + "', p_partenza: null, p_arrivo: null, p_fine: null, p_rientro: null, p_partenza_da: null, p_motivo: 'da console segreteria' }); return r.error ? r.error.code : 'passato';");
      const c7 = await daConsole(sSeg, "const r = await db.from('schede_lavoro').update({ rientro_il: null }).eq('id', '" + sch1 + "').select('id'); return r.error ? r.error.code : 'passato';");
      if (c6 === '42501' && c7 === '42501') ok('console della segreteria: correzione e update degli orari rifiutati (42501)'); else KO('segreteria: ' + c6 + ' / ' + c7);
      const sCom = await sessioneCome(browser, url, com, 1280); sessioni.push(sCom);
      const c8 = await daConsole(sCom, "const r = await db.from('ritarature_tempi').select('id,tipo'); return r.error ? r.error.code : String((r.data || []).length);");
      if (Number(c8) >= 1) ok('Acquisti (commerciale) legge il registro delle durate (' + c8 + ' righe)'); else KO('commerciale registro: ' + c8);

      // ── Titolare: proposta nella finestra «📊 Tempi reali» ──────────
      const sTit = await sessioneCome(browser, url, tit, 1280); sessioni.push(sTit);
      const nProp = await contaToccaAMe(sTit, 'tempi-proposte');
      if (nProp >= 1) ok('Cosa tocca a me del titolare: «📊 Tempi reali: proposte da decidere» (' + nProp + ')'); else KO('proposte titolare: ' + nProp);
      await sTit.page.evaluate(() => apriTempiReali());
      await attendiQuiete(sTit.stato, 2000);
      const tTr = await testoDi(sTit, 'm-tempi-reali');
      if (/Durata della sede alzata da sola/.test(tTr) && /Proposta: durata della sede più bassa/.test(tTr) && /36 min → 24 min/.test(tTr)) ok('titolare: finestra «📊 Tempi reali» con il registro (alzata 30 → 36, proposta 36 → 24)');
      else KO('finestra tempi reali: ' + tTr.slice(0, 600));
      await sTit.page.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-tempi-reali.png'), fullPage: false });
      await sTit.page.evaluate(id => { ge('tr-mot-' + id).value = 'Strada nuova più veloce'; const b = document.querySelector('#m-tempi-reali button[data-id="' + id + '"].p'); b.click(); }, propId);
      await attendiQuiete(sTit.stato, 2000);
      const dec = psql("select stato || '|' || motivo from public.ritarature_tempi where id = " + q(propId));
      if (durata() === '24' && dec === 'accettata|Strada nuova più veloce') ok('titolare: «✅ Approva» con il motivo, durata della sede 24 minuti'); else KO('decisione titolare: ' + durata() + ' ' + dec);
      const rDec = await sTit.page.evaluate(async () => { const r = await db.from('avvisi').select('id').eq('tipo', 'decisione_durata_sede').eq('stato', 'aperto'); return (r.data || []).length; });
      if (rDec === 0) ok('titolare: la decisione «⬇️ Durata della sede più bassa» è chiusa'); else KO('decisione aperta: ' + rDec);
    }
    // ── Errori ─────────────────────────────────────────────────────────
    for (const s of sessioni) {
      const js = s.stato.erroriJs;
      const reti = s.stato.rete.filter(r => !rpcAttivaMancante(r)).filter(r => !(r.status === 400 || r.status === 401 || r.status === 403 || r.status === 404) || /tempi|ritarature/.test(r.dove) && !/rpc\/(decidi_ritaratura_tempi|correggi_tempi_buono|tempi_reali_riepilogo)|schede_lavoro/.test(r.dove));
      if (js.length) KO('errori JavaScript: ' + js.join(' | '));
      if (reti.length) KO('richieste fallite: ' + JSON.stringify(reti.slice(0, 5)));
      if (s.stato.bloccate.length) ok('richieste esterne bloccate: ' + [...new Set(s.stato.bloccate)].join(', '));
    }
    if (!sessioni.some(s => s.stato.erroriJs.length)) ok('nessun errore JavaScript nelle pagine');
  } catch (e) {
    KO('ERRORE DELLA PROVA: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    // pulizia dei dati di prova
    try {
      psql(R + (SENZA ? '' : "delete from public.ritarature_tempi where cliente_id = " + q(cli) + "; delete from public.avvisi where rif_tabella = 'ritarature_tempi'; ") +
        "delete from public.schede_foto where scheda_id in (select id from public.schede_lavoro where cliente_id = " + q(cli) + ")" +
        "; delete from public.schede_lavoro where cliente_id = " + q(cli) + "; delete from public.ordini_lavoro where cliente_id = " + q(cli) +
        "; delete from public.impianti where cliente_id = " + q(cli) + "; delete from public.sedi_cliente where cliente_id = " + q(cli) + "; delete from public.clienti where id = " + q(cli));
    } catch (e) { console.warn('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK (' + righe.length + ' controlli)');
  process.exit(fallimenti.length ? 1 : 0);
})();
