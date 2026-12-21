#!/usr/bin/env node
// F22.11 Giri per zona con riconferma (js/181, agganci in js/08 e js/41; sql/366). Chrome headless, SOLO DATABASE
// LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>, con sql/366). Posta, telefono, finestre nuove e
// richieste esterne bloccate (solo il sito locale e i CDN): la riconferma non manda MAI messaggi.
// 1. Capo tecnico: Piano mensile → «🚐 Giri per zona» → «➕ Nuovo giro» (10 km), doppio tocco su «💾 Salva il giro» = un
//    giro; dalla lista di attesa 6 clienti da 40 € = 🟡 GIALLO (costo 242,54 €, servono 341,61 €).
// 2. Segreteria (390 px): in dashboard «🔁 Giri da riconfermare»; aggiunge 4 clienti dalla lista di attesa = 🟢 VERDE
//    (375,41 €); riconferma = confermato; 5 rinunce = di nuovo giallo e da riconfermare; riconferma gialla = aspetta il
//    titolare (una decisione).
// 3. Titolare: pagina ⚖️ Decisioni «Giro giallo alla riconferma» → ✅ Approva con il motivo = il giro parte.
// 4. Console: tecnico, rappresentante, Acquisti, segreteria (decisione) e scrittura diretta rifiutati dal database.
// Con F2211_SENZA=1 (copia SENZA sql/366): niente giri nel Piano mensile né in dashboard, nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> [F2211_SENZA=1] [F2211_DOWNLOAD=<cartella>] node giri-zona.spec.js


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
const CARTELLA_OUT = CONF.F2211_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f2211');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F22.11';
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


const SENZA = CONF.F2211_SENZA === '1';
const P = 'PROVA F22.11';
const uuid = t => (String(t).match(/[0-9a-f]{8}-[0-9a-f-]{27}/) || [])[0];

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const c366 = psql("select count(*) from pg_proc where proname = 'riconferma_giro'");
  if (SENZA && c366 !== '0') fermati('F2211_SENZA=1 ma sql/366 è nel database');
  if (!SENZA && c366 !== '1') fermati('sql/366 non eseguito nel database locale');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), ct = primo('capo_tecnico'), tec = primo('tecnico'), rap = primo('rappresentante'), com = primo('commerciale'), tit = primo('titolare');
  const R = 'set session_replication_role = replica; ';
  const avvisoPrima = psql('select coalesce(max(id), 0) from public.avvisi');
  const COMUNE = 'Comune Prova F2211';
  // Regole ai valori di partenza (il conto della prova non dipende dalla copia)
  psql("update public.regole set valore = x.v from (values ('costo_operaio_giorno', 150), ('costo_mezzo_giorno', 30), ('costo_km_euro', 0.154), " +
    "('costo_pasto', 25), ('pasto_oltre_ore', 3), ('giornata_prezzo_ore', 8), ('pratica_ufficio_euro', 6), ('giro_minimo_clienti', 4), " +
    "('margine_minimo_totale', 29)) as x(c, v) where chiave = x.c");
  // ── Dati: 10 clienti senza contratto nel comune di prova, un intervento da pianificare ciascuno
  const clienti = [];
  for (let i = 1; i <= 10; i++) {
    const n = String(i).padStart(2, '0');
    const c = uuid(psql("insert into public.clienti (ragione_sociale, referente_nome, referente_telefono, referente_email) values (" +
      q(P + ' Cliente ' + n) + ", 'Referente " + n + "', '0587000" + n + "', 'cliente" + n + "@esempio.invalid') returning id"));
    const s = uuid(psql("insert into public.sedi_cliente (cliente_id, tipo, nome, via, civico, citta, principale) values (" + q(c) + ", 'operativa', 'Sede', 'Via della Prova', " + q(n) + ", " + q(COMUNE) + ", true) returning id"));
    psql("insert into public.ordini_lavoro (cliente_id, sede_id, tipo, stato, note_per_tecnico) values (" + q(c) + ", " + q(s) + ", 'ordinario_programmato', 'da_pianificare', " + q(P + ' ' + n) + ")");
    clienti.push(c);
  }
  const cl = clienti.map(q).join(',');
  const giroDb = () => psql("select coalesce(string_agg(stato || '|' || coalesce(decisione, '') , ','), '') from public.giri where comune = " + q(COMUNE));

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const testoDi = (s, id) => s.page.evaluate(x => (document.getElementById(x) || {}).innerText || '', id);
  // aggiunge dalla lista di attesa il primo intervento con il fatturato scritto
  async function aggiungiDallaLista(s, quanti, euroTappa) {
    await s.page.evaluate(() => ge('giro-attesa-btn').click());
    await attendiQuiete(s.stato, 1500);
    for (let k = 0; k < quanti; k++) {
      const c = await s.page.evaluate(e => { const f = ge('ga-f-0'); if (!f) return false; f.value = e; ge('ga-b-0').click(); return true; }, String(euroTappa));
      if (!c) { KO('lista di attesa vuota dopo ' + k + ' aggiunte'); return; }
      await attendiQuiete(s.stato, 1200);
    }
  }
  try {
    // ── 1. Capo tecnico: Piano mensile ───────────────────────────────
    const sCt = await sessioneCome(browser, url, ct, 1280); sessioni.push(sCt);
    const dataGiro = await sCt.page.evaluate(() => aggiungiGgLav(dataLocaleISO(), 2));
    await sCt.page.evaluate(() => gotoPage('piano-mensile'));
    await attendiQuiete(sCt.stato, 2500);
    const meseOggi = await sCt.page.evaluate(() => dataLocaleISO().slice(0, 7));
    if (dataGiro.slice(0, 7) !== meseOggi) { await sCt.page.evaluate(() => pianoCambiaM(+1)); await attendiQuiete(sCt.stato, 2500); }
    let t = await testoDi(sCt, 'piano-mensile-content');
    if (SENZA) {
      if (!/Giri per zona/i.test(t) && !(await sCt.page.evaluate(() => !!ge('piano-giri')))) ok('capo tecnico senza sql/366: Piano mensile come prima, nessun riquadro dei giri');
      else KO('Piano mensile senza sql/366: ' + t.slice(0, 300));
    } else {
      if (/🚐 Giri per zona \(0\)/i.test(t)) ok('capo tecnico: nel Piano mensile «🚐 Giri per zona (0)» con «➕ Nuovo giro»'); else KO('Piano mensile: ' + t.slice(0, 400));
      await sCt.page.evaluate(() => Array.from(document.querySelectorAll('#piano-giri button')).find(b => /Nuovo giro/.test(b.innerText)).click());
      await attendiQuiete(sCt.stato, 1200);
      await sCt.page.evaluate((d, tecId, comune) => {
        ge('giro-data').value = d; ge('giro-zona').value = 'ZF2211'; ge('giro-comune').value = comune;
        ge('giro-tecnico').value = tecId; ge('giro-km').value = '10'; ge('giro-km').dispatchEvent(new Event('input'));
        const b = ge('giro-salva'); b.click(); b.click();
      }, dataGiro, tec.id, COMUNE);
      await attendiQuiete(sCt.stato, 2500);
      const nGiri = psql("select count(*) from public.giri where comune = " + q(COMUNE));
      if (nGiri === '1') ok('doppio tocco su «💾 Salva il giro»: UN giro (' + dataGiro + ', 10 km)'); else KO('giri creati: ' + nGiri);
      await aggiungiDallaLista(sCt, 6, 40);
      t = await testoDi(sCt, 'giro-conto');
      if (/🟡 Giro giallo · 6 clienti/.test(t) && /242,54/.test(t) && /341,61/.test(t)) ok('6 clienti per 240 € a 10 km = 🟡 GIALLO (costo 242,54 €, servono 341,61 €)');
      else KO('conto con 6 clienti: ' + t);
      const odl = psql("select count(*) from public.ordini_lavoro where cliente_id in (" + cl + ") and data_pianificata = " + q(dataGiro) + " and tecnico_id = " + q(tec.id) + " and stato = 'pianificato'");
      if (odl === '6') ok('i 6 interventi prendono il giorno e il tecnico del giro'); else KO('interventi del giro: ' + odl);
      t = await testoDi(sCt, 'giro-corpo');
      if (/Il giro è giallo\. Prima della riconferma puoi/.test(t) && /mezza giornata/.test(t) && /quota di giro/.test(t)) ok('finestra: i modi per rimediare al giallo (lista di attesa, mezza giornata, spostare entro la scadenza, quota di giro)');
      else KO('avviso giallo nella finestra: ' + t.slice(0, 600));
      await sCt.page.screenshot({ path: path.join(CARTELLA_OUT, 'giro-giallo-capo-tecnico.png') });
      await sCt.page.evaluate(() => closeM('m-giro'));
    }

    // ── 2. Segreteria a 390 px ───────────────────────────────────────
    const sSeg = await sessioneCome(browser, url, seg, 390); sessioni.push(sSeg);
    await attendiQuiete(sSeg.stato, 2500);
    t = await testoDi(sSeg, 'giri-riconferma-segreteria');
    if (SENZA) {
      const dash = await sSeg.page.evaluate(() => document.querySelector('.page.on').innerText);
      if (!/Giri da riconfermare/i.test(dash)) ok('segreteria senza sql/366: dashboard come prima'); else KO('dashboard senza sql/366: giri presenti');
    } else {
      if (/🔁 Giri da riconfermare \(1\)/i.test(t) && /ZF2211/.test(t) && /Riconferma entro le 12/.test(t)) ok('segreteria (390 px): in dashboard «🔁 Giri da riconfermare (1)» con «Riconferma entro le 12…»');
      else KO('dashboard segreteria: ' + t.slice(0, 400));
      await sSeg.page.evaluate(() => ge('giri-riconferma-segreteria').querySelector('button').click());
      await attendiQuiete(sSeg.stato, 2000);
      await aggiungiDallaLista(sSeg, 4, 40);
      t = await testoDi(sSeg, 'giro-conto');
      if (/🟢 Giro verde · 10 clienti/.test(t) && /375,41/.test(t) && /400,00/.test(t)) ok('con 4 clienti dalla lista di attesa = 🟢 VERDE (10 clienti, 400 € contro 375,41 €)');
      else KO('conto con 10 clienti: ' + t);
      await sSeg.page.screenshot({ path: path.join(CARTELLA_OUT, 'giro-verde-segreteria-390.png') });
      // il primo cliente conferma al telefono
      await sSeg.page.evaluate(() => { ge('gt-c-' + document.querySelector('.giro-tappa').dataset.tappa).value = 'sig. Rossi al telefono'; });
      await sSeg.page.evaluate(() => { const i = ge('gt-c-' + document.querySelector('.giro-tappa').dataset.tappa); i.dispatchEvent(new Event('change')); });
      await attendiQuiete(sSeg.stato, 1200);
      await sSeg.page.evaluate(() => Array.from(document.querySelectorAll('.giro-tappa')[0].querySelectorAll('button')).find(b => /Il cliente conferma/.test(b.innerText)).click());
      await attendiQuiete(sSeg.stato, 1200);
      const conf = psql("select count(*) from public.giri_tappe t join public.giri g on g.id = t.giro_id where g.comune = " + q(COMUNE) + " and t.riconferma_cliente = 'confermata' and t.riconferma_contatto = 'sig. Rossi al telefono' and t.riconferma_da_nome is not null");
      if (conf === '1') ok('segreteria: «✅ Il cliente conferma» con chi ha risposto e il suo nome'); else KO('riconferma della tappa: ' + conf);
      sSeg.stato.dialoghi.length = 0;
      await sSeg.page.evaluate(() => { const b = ge('giro-riconferma'); b.click(); b.click(); });
      await attendiQuiete(sSeg.stato, 2000);
      if (giroDb() === 'confermato|' && psql("select count(*) from public.avvisi where id > " + avvisoPrima + " and tipo = 'decisione_giro'") === '0') ok('riconferma verde (9 clienti da sentire: solo una conferma) = giro CONFERMATO, nessuna decisione al titolare');
      else KO('dopo la riconferma verde: ' + giroDb());
      if (sSeg.stato.dialoghi.some(d => /9 clienti non sono ancora segnati/.test(d))) ok('conferma «9 clienti non sono ancora segnati come sentiti» (non un blocco)'); else KO('dialoghi: ' + JSON.stringify(sSeg.stato.dialoghi));
      // 5 clienti rinunciano
      for (let k = 5; k < 10; k++) {
        await sSeg.page.evaluate(n => Array.from(document.querySelectorAll('.giro-tappa')[n].querySelectorAll('button')).find(b => /Rinuncia/.test(b.innerText)).click(), k);
        await attendiQuiete(sSeg.stato, 1000);
      }
      t = await testoDi(sSeg, 'giro-conto');
      if (giroDb() === 'pianificato|' && /🟡 Giro giallo · 5 clienti/.test(t)) ok('5 rinunce: 🟡 giallo con 5 clienti, il giro torna da riconfermare'); else KO('dopo le rinunce: ' + giroDb() + ' ' + t);
      sSeg.stato.dialoghi.length = 0;
      await sSeg.page.evaluate(() => { const b = ge('giro-riconferma'); b.click(); b.click(); });
      await attendiQuiete(sSeg.stato, 2000);
      const dec = psql("select count(*) || '|' || coalesce(max(destinatario_ruolo), '') || '|' || coalesce(bool_and(urgente)::text, '') from public.avvisi where id > " + avvisoPrima + " and tipo = 'decisione_giro' and stato = 'aperto'");
      if (giroDb() === 'attesa_titolare|' && dec === '1|titolare|true') ok('riconferma gialla (doppio tocco) = il giro ASPETTA IL TITOLARE, UNA decisione urgente nella sua pagina Decisioni');
      else KO('dopo la riconferma gialla: ' + giroDb() + ' decisioni ' + dec);
      if (sSeg.stato.dialoghi.some(d => /Il giro è GIALLO: va al titolare/.test(d))) ok('prima di mandarlo la segreteria legge «Il giro è GIALLO: va al titolare…»'); else KO('dialoghi riconferma gialla: ' + JSON.stringify(sSeg.stato.dialoghi));
      t = await testoDi(sSeg, 'giro-corpo');
      if (/⏸️ Aspetta il titolare/.test(t) && !/aspetta la tua decisione/.test(t)) ok('segreteria: «⏸️ Aspetta il titolare», nessun bottone della decisione'); else KO('finestra dopo: ' + t.slice(0, 300));
      await sSeg.page.screenshot({ path: path.join(CARTELLA_OUT, 'giro-attesa-titolare-390.png') });
      // in attesa del titolare la segreteria alza il fatturato fino al verde: la riconferma NON conferma da sola
      for (let k = 0; k < 4; k++) {
        await sSeg.page.evaluate(n => { const id = document.querySelectorAll('.giro-tappa')[n].dataset.tappa; const i = ge('gt-f-' + id); i.value = '100'; i.dispatchEvent(new Event('change')); }, k);
        await attendiQuiete(sSeg.stato, 1000);
      }
      t = await testoDi(sSeg, 'giro-conto');
      sSeg.stato.dialoghi.length = 0;
      await sSeg.page.evaluate(() => ge('giro-riconferma').click());
      await attendiQuiete(sSeg.stato, 2000);
      const decV = psql("select count(*) || '|' || coalesce(max(case when testo like 'Giro giallo alla riconferma, ora VERDE%440,00%' then 'verde' end), '') from public.avvisi where id > " + avvisoPrima + " and tipo = 'decisione_giro' and stato = 'aperto'");
      if (/🟢 Giro verde · 5 clienti/.test(t) && giroDb() === 'attesa_titolare|' && decV === '1|verde' && sSeg.stato.dialoghi.some(d => /già passato dal titolare.*parte solo quando lo approva/.test(d)))
        ok('in attesa del titolare: fatturato alzato fino al 🟢 verde e riconferma = resta al titolare, la decisione aperta ha i numeri nuovi («ora VERDE», 440,00 €)');
      else KO('verde in attesa del titolare: ' + giroDb() + ' ' + decV + ' ' + t + ' ' + JSON.stringify(sSeg.stato.dialoghi));
    }

    // ── 3. Titolare: pagina Decisioni ────────────────────────────────
    if (!SENZA) {
      const sTit = await sessioneCome(browser, url, tit, 1280); sessioni.push(sTit);
      await sTit.page.evaluate(() => gotoPage('decisioni'));
      await attendiQuiete(sTit.stato, 3000);
      t = await sTit.page.evaluate(() => document.getElementById('pg-decisioni').innerText);
      if (/Giro giallo alla riconferma/.test(t) && /Clienti 5 \(minimo 4\)/.test(t) && /🚐 Apri il giro/.test(t)) ok('titolare: in ⚖️ Decisioni «🚐 Giro giallo alla riconferma» con il conto e «🚐 Apri il giro»');
      else KO('pagina Decisioni: ' + t.slice(0, 800));
      await sTit.page.screenshot({ path: path.join(CARTELLA_OUT, 'decisioni-titolare.png') });
      const idAvv = psql("select id from public.avvisi where id > " + avvisoPrima + " and tipo = 'decisione_giro' and stato = 'aperto'");
      await sTit.page.evaluate(async id => { await apriDecisione(Number(id), 'approva'); ge('dec-m-motivo').value = 'cliente importante, parte lo stesso'; await confermaDecisione('approva'); }, idAvv);
      await attendiQuiete(sTit.stato, 2000);
      const chiuso = psql("select stato || '|' || coalesce(esito, '') from public.avvisi where id = " + idAvv);
      if (giroDb() === 'confermato|confermato' && /^fatto\|✅ Il giro parte: cliente importante/.test(chiuso)) ok('titolare: ✅ Approva con il motivo = il giro PARTE, decisione chiusa');
      else KO('dopo la decisione: ' + giroDb() + ' ' + chiuso);
      const idGiro = psql("select id from public.giri where comune = " + q(COMUNE));
      await sTit.page.evaluate(async id => { await apriGiro(id); }, idGiro);
      await attendiQuiete(sTit.stato, 1500);
      t = await testoDi(sTit, 'giro-corpo');
      if (/✅ Confermato/.test(t) && /titolare: parte/.test(t)) ok('titolare: la finestra del giro dice «✅ Confermato · titolare: parte»'); else KO('finestra titolare: ' + t.slice(0, 300));
      // secondo giro giallo: ❌ Rifiuta = da spostare, poi niente riconferma finché non si sceglie il giorno nuovo
      const odlX = uuid(psql("insert into public.ordini_lavoro (cliente_id, tipo, stato, note_per_tecnico) values (" + q(clienti[0]) + ", 'ordinario_programmato', 'da_pianificare', " + q(P + ' secondo giro') + ") returning id"));
      const g2 = await rest('/rpc/salva_giro', tokenDi(ct), { metodo: 'POST', corpo: { p_id: null, p_dati: { data: dataGiro, comune: COMUNE + ' bis', km_percorso: '20' } } });
      await rest('/rpc/aggiungi_tappa_giro', tokenDi(ct), { metodo: 'POST', corpo: { p_giro_id: g2.id, p_odl_id: odlX, p_dati: { fatturato_previsto: 50 } } });
      await rest('/rpc/riconferma_giro', tokenDi(seg), { metodo: 'POST', corpo: { p_giro_id: g2.id, p_nota: null } });
      const idAvv2 = psql("select id from public.avvisi where tipo = 'decisione_giro' and stato = 'aperto' and rif_id = " + q(g2.id));
      await sTit.page.evaluate(async id => { closeM('m-giro'); await apriDecisione(Number(id), 'rifiuta'); ge('dec-m-motivo').value = 'aspettiamo il giro di marzo'; await confermaDecisione('rifiuta'); }, idAvv2);
      await attendiQuiete(sTit.stato, 2000);
      const st2 = psql("select stato || '|' || coalesce(decisione, '') from public.giri where id = " + q(g2.id));
      if (st2 === 'da_spostare|spostato') ok('titolare: ❌ Rifiuta con il motivo = giro «da spostare»'); else KO('secondo giro dopo il rifiuto: ' + st2);
      const tappa2 = psql("select id from public.giri_tappe where giro_id = " + q(g2.id));
      await rest('/rpc/salva_tappa_giro', tokenDi(seg), { metodo: 'POST', corpo: { p_tappa_id: tappa2, p_dati: { fatturato_previsto: 5000 } } });
      try { await rest('/rpc/riconferma_giro', tokenDi(seg), { metodo: 'POST', corpo: { p_giro_id: g2.id, p_nota: null } }); KO('giro da spostare riconfermato'); }
      catch (e) {
        if (/Il titolare ha detto di spostarlo: scegli prima il giorno nuovo/.test(e.message) && psql("select stato from public.giri where id = " + q(g2.id)) === 'da_spostare') ok('giro da spostare con il fatturato alzato: la riconferma è rifiutata «Il titolare ha detto di spostarlo: scegli prima il giorno nuovo»');
        else KO('riconferma del giro da spostare: ' + e.message);
      }
      const sSeg2 = await sessioneCome(browser, url, seg, 390); sessioni.push(sSeg2);
      await sSeg2.page.evaluate(async id => { await apriGiro(id); }, g2.id);
      await attendiQuiete(sSeg2.stato, 1500);
      const daSp = await sSeg2.page.evaluate(() => ({ testo: (ge('giro-da-spostare') || {}).innerText || '', bottone: !!ge('giro-riconferma') }));
      if (/Il titolare ha detto di spostarlo: scegli prima il giorno nuovo/.test(daSp.testo) && !daSp.bottone) ok('segreteria: nella finestra il testo «Il titolare ha detto di spostarlo…» al posto di «🔁 Riconferma il giro»');
      else KO('finestra del giro da spostare: ' + JSON.stringify(daSp));
      // caso B: giorno avanti e indietro sul giorno rifiutato = di nuovo da spostare; giorno nuovo e riconferma = torna al titolare
      const piuGiorni = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
      const datiG2 = d => ({ p_id: g2.id, p_dati: { data: d, comune: COMUNE + ' bis', km_percorso: '20' } });
      await rest('/rpc/salva_giro', tokenDi(seg), { metodo: 'POST', corpo: datiG2(piuGiorni(dataGiro, 1)) });
      await rest('/rpc/salva_giro', tokenDi(seg), { metodo: 'POST', corpo: datiG2(dataGiro) });
      try { await rest('/rpc/riconferma_giro', tokenDi(seg), { metodo: 'POST', corpo: { p_giro_id: g2.id, p_nota: null } }); KO('caso B: giro riconfermato nel giorno rifiutato'); }
      catch (e) {
        if (/Il titolare ha detto di spostarlo/.test(e.message) && psql("select stato || '|' || decisione from public.giri where id = " + q(g2.id)) === 'da_spostare|spostato') ok('caso B: data avanti e indietro sul giorno rifiutato = ancora da spostare, riconferma rifiutata, «spostato» resta');
        else KO('caso B: ' + e.message);
      }
      await rest('/rpc/salva_giro', tokenDi(seg), { metodo: 'POST', corpo: datiG2(piuGiorni(dataGiro, 7)) });
      await rest('/rpc/riconferma_giro', tokenDi(seg), { metodo: 'POST', corpo: { p_giro_id: g2.id, p_nota: null } });
      const stB = psql("select g.stato || '|' || g.richiede_titolare || '|' || (select count(*) from public.avvisi a where a.tipo = 'decisione_giro' and a.stato = 'aperto' and a.rif_id = g.id::text) from public.giri g where g.id = " + q(g2.id));
      if (stB === 'attesa_titolare|true|1') ok('caso B: giorno nuovo e fatturato alto, riconferma = torna al titolare (non parte da solo)'); else KO('caso B dopo il giorno nuovo: ' + stB);
      // caso C: giro annullato e rifatto con lo stesso intervento = il giro nuovo passa dal titolare
      await rest('/rpc/annulla_giro', tokenDi(seg), { metodo: 'POST', corpo: { p_id: g2.id, p_motivo: 'lo rifacciamo' } });
      const g3 = await rest('/rpc/salva_giro', tokenDi(seg), { metodo: 'POST', corpo: { p_id: null, p_dati: { data: dataGiro, comune: COMUNE + ' bis', km_percorso: '20' } } });
      await rest('/rpc/aggiungi_tappa_giro', tokenDi(seg), { metodo: 'POST', corpo: { p_giro_id: g3.id, p_odl_id: odlX, p_dati: { fatturato_previsto: 5000 } } });
      const stC = psql("select stato || '|' || richiede_titolare from public.giri where id = " + q(g3.id));
      let rifC = '';
      try { await rest('/rpc/riconferma_giro', tokenDi(seg), { metodo: 'POST', corpo: { p_giro_id: g3.id, p_nota: null } }); } catch (e) { rifC = e.message; }
      if (stC === 'da_spostare|true' && /Il titolare ha detto di spostarlo/.test(rifC)) ok('caso C: giro annullato e rifatto con lo stesso intervento nel giorno rifiutato = da spostare, riconferma rifiutata');
      else KO('caso C: ' + stC + ' ' + rifC);
      await sSeg2.page.evaluate(async id => { closeM('m-giro'); await apriGiro(id); }, g3.id);
      await attendiQuiete(sSeg2.stato, 1500);
      const daSpC = await sSeg2.page.evaluate(() => ({ testo: (ge('giro-da-spostare') || {}).innerText || '', bottone: !!ge('giro-riconferma') }));
      if (/scegli prima il giorno nuovo/.test(daSpC.testo) && !daSpC.bottone) ok('caso C: la segreteria vede «Il titolare ha detto di spostarlo…» anche nel giro rifatto'); else KO('caso C finestra: ' + JSON.stringify(daSpC));
    }

    // ── 4. Console: ruoli non ammessi ────────────────────────────────
    const idG = SENZA ? null : psql("select id from public.giri where comune = " + q(COMUNE));
    for (const [u, nome, perc, corpo] of [
      [tec, 'tecnico', '/rpc/salva_giro', { p_id: null, p_dati: { data: '2027-02-15', comune: 'x' } }],
      [com, 'Acquisti (commerciale)', '/rpc/salva_giro', { p_id: null, p_dati: { data: '2027-02-15', comune: 'x' } }],
      [rap, 'rappresentante', '/rpc/giri_del_periodo', { p_dal: '2027-01-01', p_al: '2027-12-31' }],
      [seg, 'segreteria (decisione del titolare)', '/rpc/decidi_giro_titolare', { p_giro_id: idG || '00000000-0000-0000-0000-000000000000', p_scelta: 'conferma', p_motivo: 'da console', p_nuova_data: null }],
      [ct, 'capo tecnico (scrittura diretta nella tabella)', '/giri', { data: '2027-02-15', comune: 'x', stato: 'confermato' }]]) {
      try { await rest(perc, tokenDi(u), { metodo: 'POST', corpo }); KO(nome + ': accettato da console'); }
      catch (e) { ok('console di ' + nome + ': rifiutato dal database (' + e.message.slice(0, 90) + ')'); }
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
      psql(R + "delete from public.avvisi where id > " + avvisoPrima + " and tipo = 'decisione_giro'");
      if (!SENZA) {
        psql(R + "delete from public.giri_tappe where giro_id in (select id from public.giri where comune = " + q(COMUNE) + ")");
        psql(R + "delete from public.giri_tappe where giro_id in (select id from public.giri where comune = " + q(COMUNE + ' bis') + ")");
        psql(R + "delete from public.giri where comune in (" + q(COMUNE) + ", " + q(COMUNE + ' bis') + ")");
      }
      psql(R + "delete from public.ordini_lavoro where cliente_id in (" + cl + ")");
      psql(R + "delete from public.sedi_cliente where cliente_id in (" + cl + ")");
      psql(R + "delete from public.clienti where id in (" + cl + ")");
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('ok  ' + r));
  fallimenti.forEach(r => console.log('FALLITO ' + r));
  console.log('Schermate: ' + CARTELLA_OUT);
  console.log(fallimenti.length ? 'FALLITO: ' + fallimenti.length : 'TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
