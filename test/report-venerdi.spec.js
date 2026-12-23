#!/usr/bin/env node
// F24.2 Report del venerdì (js/190, nessun SQL nuovo). Chrome headless, SOLO DATABASE LOCALE (una copia f242_...:
// SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta, telefono, finestre nuove e richieste esterne bloccate.
// 1. preparazione (psql sulla copia): 3 avvisi scaduti di prova, 2 a un tecnico e 1 alla segreteria; un progetto
//    rimandato da integrare a un rappresentante;
// 2. titolare: voce «📊 Report del venerdì» nel menu, la pagina mostra gli avvisi per persona (tecnico 2, segreteria 1,
//    etichetta 🧪 prova), le pratiche ferme per stato, le integrazioni per venditore e le decisioni; testo da copiare
//    con i tre avvisi; nessun errore;
// 3. altri ruoli (segreteria, capo tecnico, tecnico, rappresentante, Acquisti, ingegnere): niente voce nel menu, la
//    pagina non si apre;
// 4. senza la tabella avvisi (risposta 404 simulata): parte 2 «non ancora attivi», nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia f242_...> F242_DOWNLOAD=<cartella>
//      node report-venerdi.spec.js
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
const CARTELLA_OUT = CONF.F242_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f242');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F24.2';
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
    // prova «senza sql/65»: la tabella avvisi e miei_avvisi rispondono come se mancassero
    if (stato.senza65 && (p === '/rest/v1/avvisi' || p === '/rest/v1/rpc/miei_avvisi')) return json(404, { code: 'PGRST205', message: 'Could not find the table public.avvisi in the schema cache (prova F24.2)' });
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

async function apriSito(browser, url, senza65) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false, rpc: [], accetta: [], senza65: !!senza65 };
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





async function sessioneCome(browser, url, u, largo, senza65) {
  const s = await apriSito(browser, url, senza65);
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

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  if (!/^f242_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f242_...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  if (psql("select to_regclass('public.avvisi') is not null") !== 't') fermati('la copia non ha sql/65');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.id).localeCompare(String(y.id)))[0];
  const tec = utenti.filter(u => u.ruolo === 'tecnico').sort((x, y) => String(x.id).localeCompare(String(y.id)))[0];
  const seg = primo('segreteria');
  const nome = u => [u.nome, u.cognome].filter(Boolean).join(' ').trim();
  // ── 1. tre avvisi scaduti di prova: 2 al tecnico (uno risalito al capo tecnico), 1 alla segreteria ──
  psqlAdmin("update public.avvisi set stato = 'annullato', chiuso_il = now(), esito = 'prova F24.2 rifatta' where stato = 'aperto' and testo like 'Prova F24.2:%'");
  psqlAdmin("insert into public.avvisi (tipo, testo, destinatario_id, scadenza, stato, prova, responsabile_ruolo, risalito_responsabile_il) values " +
    "('prova', 'Prova F24.2: chiama il cliente per il sopralluogo', " + q(tec.id) + ", now() - interval '6 days', 'aperto', true, 'capo_tecnico', now() - interval '1 day'), " +
    "('prova', 'Prova F24.2: carica il rapportino', " + q(tec.id) + ", now() - interval '2 days', 'aperto', true, null, null), " +
    "('prova', 'Prova F24.2: manda il sollecito di pagamento', " + q(seg.id) + ", now() - interval '3 days', 'aperto', true, null, null)");
  ok('preparati 3 avvisi scaduti di prova: 2 a ' + nome(tec) + ' (tecnico), 1 a ' + nome(seg) + ' (segreteria)');
  // attesi dal database (stesse regole della pagina)
  const attesiAvvisi = {};
  psql("select k || '|' || n from (select coalesce(destinatario_id::text, 'r:' || destinatario_ruolo) k, count(*) n from public.avvisi where stato = 'aperto' and scadenza is not null and scadenza <= now() group by 1) x")
    .split('\n').filter(Boolean).forEach(r => { const [k, n] = r.split('|'); attesiAvvisi[k.startsWith('r:') ? k : 'u:' + k] = Number(n); });
  const attesiInt = {};
  psql("select k || '|' || n from (select rappresentante_id::text k, count(*) n from public.progetti_tecnici where stato = 'da_integrare' group by 1) x")
    .split('\n').filter(Boolean).forEach(r => { const [k, n] = r.split('|'); attesiInt[k] = Number(n); });
  const attesiCom = {};
  psql("select k || '|' || n from (select stato k, count(*) n from public.commesse where stato not in ('chiusa', 'annullata') group by 1) x")
    .split('\n').filter(Boolean).forEach(r => { const [k, n] = r.split('|'); attesiCom[k] = Number(n); });

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const apriReport = async s => { await s.page.evaluate(() => gotoPage('report-venerdi')); await s.page.waitForFunction(() => { const b = document.getElementById('rv-contenuto'); return b && !/Preparo il report/.test(b.innerText); }, { timeout: 30000 }); await attendiQuiete(s.stato, 1500); };
  try {
    // ── 2. titolare ──
    for (const largo of [LARGHEZZA, 390]) {
      const st = await sessioneCome(browser, url, primo('titolare'), largo);
      sessioni.push(st);
      const voce = await st.page.evaluate(() => NAV.titolare.map(x => x.l).join(' | '));
      if (!/⚖️ Decisioni \| 📊 Report del venerdì/.test(voce)) KO('titolare: voce del menu mancante «' + voce.slice(0, 120) + '»'); else if (largo === LARGHEZZA) ok('titolare: «📊 Report del venerdì» nel menu dopo «⚖️ Decisioni»');
      await apriReport(st);
      const pag = await st.page.evaluate(() => {
        const t = id => (document.getElementById(id) || {}).innerText || '';
        const persone = {};
        document.querySelectorAll('#rv-avvisi tr[data-persona]').forEach(tr => { persone[tr.dataset.persona] = { n: Number(tr.cells[2].innerText.match(/\d+/)[0]), testo: tr.innerText }; });
        const venditori = [...document.querySelectorAll('#rv-integrazioni tbody tr')].map(tr => [tr.cells[0].innerText, Number(tr.cells[1].innerText)]);
        const stati = [...document.querySelectorAll('#rv-ferme table')][0];
        const com = stati ? [...stati.querySelectorAll('tbody tr')].map(tr => [tr.cells[0].innerText, Number(tr.cells[1].innerText)]) : [];
        return { avvisi: t('rv-avvisi'), riepilogo: t('rv-riepilogo'), ferme: t('rv-ferme'), integr: t('rv-integrazioni'), dec: t('rv-decisioni'), testo: document.getElementById('rv-testo').value, persone, venditori, com, pagina: document.querySelector('.page.on').id };
      });
      if (pag.pagina !== 'pg-report-venerdi') KO('titolare: pagina non aperta (' + pag.pagina + ')');
      const pt = pag.persone['u:' + tec.id], ps = pag.persone['u:' + seg.id];
      if (!pt || pt.n !== attesiAvvisi['u:' + tec.id] || pt.n < 2 || pt.testo.indexOf(nome(tec)) < 0) KO('titolare: riga del tecnico «' + JSON.stringify(pt) + '» attesi ' + attesiAvvisi['u:' + tec.id]);
      else if (!ps || ps.n !== attesiAvvisi['u:' + seg.id] || ps.testo.indexOf(nome(seg)) < 0) KO('titolare: riga della segreteria «' + JSON.stringify(ps) + '»');
      else if (Object.keys(pag.persone).length !== Object.keys(attesiAvvisi).length || Object.keys(attesiAvvisi).some(k => !pag.persone[k] || pag.persone[k].n !== attesiAvvisi[k])) KO('titolare: avvisi per persona diversi dal database ' + JSON.stringify(attesiAvvisi) + ' / ' + JSON.stringify(Object.fromEntries(Object.entries(pag.persone).map(([k, v]) => [k, v.n]))));
      else if (!/🧪/.test(pag.avvisi) || !/1 risalito/.test(pag.avvisi)) KO('titolare: etichetta prova o risalito mancante');
      else if (largo === LARGHEZZA) ok('titolare: avvisi scaduti per persona come nel database (' + Object.keys(attesiAvvisi).length + ' righe; ' + nome(tec) + ' ' + pt.n + ' con 1 risalito, ' + nome(seg) + ' ' + ps.n + ', etichetta 🧪 prova)');
      // apri il dettaglio del tecnico: i suoi avvisi di prova
      const det = await st.page.evaluate(id => { const d = document.querySelector('#rv-avvisi details[data-persona="u:' + id + '"]'); if (!d) return ''; d.open = true; d.querySelectorAll('details').forEach(x => x.open = true); return d.innerText; }, tec.id);
      if (!/chiama il cliente per il sopralluogo/.test(det) || !/carica il rapportino/.test(det) || !/risalito a Capo tecnico/.test(det)) KO('titolare: dettaglio del tecnico «' + det.slice(0, 300) + '»'); else if (largo === LARGHEZZA) ok('titolare: dettaglio del tecnico con i 2 avvisi, il ritardo e «risalito a Capo tecnico»');
      const venAtt = Object.keys(attesiInt).length, nInt = pag.venditori.reduce((s, x) => s + x[1], 0), nIntAtt = Object.values(attesiInt).reduce((s, x) => s + x, 0);
      if (pag.venditori.length !== venAtt || nInt !== nIntAtt) KO('titolare: integrazioni per venditore ' + JSON.stringify(pag.venditori) + ' attese ' + JSON.stringify(attesiInt));
      else if (largo === LARGHEZZA) ok('titolare: «Pratiche rimandate da integrare, per venditore» ' + pag.venditori.map(x => x[0] + ' ' + x[1]).join(', ') + ' (come nel database)');
      const nCom = pag.com.reduce((s, x) => s + x[1], 0), nComAtt = Object.values(attesiCom).reduce((s, x) => s + x, 0);
      if (nCom !== nComAtt || pag.com.length !== Object.keys(attesiCom).length) KO('titolare: commesse per stato ' + JSON.stringify(pag.com) + ' attese ' + JSON.stringify(attesiCom));
      else if (largo === LARGHEZZA) ok('titolare: pratiche ferme per stato, commesse ' + pag.com.map(x => x[0] + ' ' + x[1]).join(', ') + ' (come nel database)');
      if (!/Decisioni del titolare in attesa/.test(pag.dec) || !/Vai alle Decisioni/.test(pag.dec)) KO('titolare: sezione decisioni «' + pag.dec.slice(0, 200) + '»'); else if (largo === LARGHEZZA) ok('titolare: sezione decisioni «' + pag.dec.split('\n').filter(Boolean).slice(1, 3).join(' / ').slice(0, 140) + '»');
      if (!/2\. AVVISI SCADUTI PER PERSONA/.test(pag.testo) || !/\[prova\] Prova F24\.2: manda il sollecito/.test(pag.testo) || !/PRATICHE RIMANDATE DA INTEGRARE, PER VENDITORE/.test(pag.testo)) KO('titolare: testo per la riunione «' + pag.testo.slice(0, 300) + '»');
      else if (largo === LARGHEZZA) { ok('titolare: testo per la riunione con le 4 parti e i 3 avvisi di prova'); fs.writeFileSync(path.join(CARTELLA_OUT, 'testo-riunione.txt'), pag.testo); }
      if (!/avvisi scaduti di \d+ persone/.test(pag.riepilogo)) KO('titolare: riepilogo «' + pag.riepilogo + '»');
      await st.page.screenshot({ path: path.join(CARTELLA_OUT, 'report-' + largo + '.png'), fullPage: true });
      if (largo === LARGHEZZA) {
        // Apri › su un avviso: scheda/barra dell'avviso, nessun errore
        await st.page.evaluate(() => { const b = document.querySelector('#rv-avvisi details[open] .avv-card button'); if (b) b.click(); });
        await attendiQuiete(st.stato, 2000);
        const dopo = await st.page.evaluate(() => location.hash + ' ' + ((document.getElementById('avviso-barra') || {}).innerText || ''));
        if (!/avviso\/\d+|F24\.2/.test(dopo)) KO('titolare: Apri › dell\'avviso «' + dopo.slice(0, 160) + '»'); else ok('titolare: «Apri ›» dell\'avviso apre il collegamento #/avviso/…');
        // il venerdì l'etichetta in Cosa tocca a me
        const fonte = await st.page.evaluate(async () => { const f = FONTI_TOCCA_A_ME.find(x => x.id === 'report-venerdi'); const r = f ? await f.conta() : 'manca'; return JSON.stringify(r) + ' giorno ' + new Date().getDay(); });
        if (/manca/.test(fonte) || (/giorno 5$/.test(fonte) ? !/aprilo/.test(fonte) : !/^null/.test(fonte))) KO('fonte di Cosa tocca a me: ' + fonte); else ok('Cosa tocca a me: etichetta «📊 Report del venerdì» solo il venerdì (' + fonte + ')');
      }
      await chiudi(st);
    }
    // ── 3. gli altri ruoli: niente voce, niente pagina ──
    for (const ruolo of ['segreteria', 'capo_tecnico', 'tecnico', 'rappresentante', 'commerciale', 'ingegnere']) {
      const u = primo(ruolo);
      if (!u) { KO('manca un utente ' + ruolo); continue; }
      const s = await sessioneCome(browser, url, u, LARGHEZZA);
      sessioni.push(s);
      const r = await s.page.evaluate(() => { gotoPage('report-venerdi'); const voce = (NAV[ROLE] || []).some(x => x.id === 'report-venerdi'); return voce + '/' + document.getElementById('pg-report-venerdi').classList.contains('on') + '/' + document.getElementById('rv-contenuto').innerText.length; });
      if (r !== 'false/false/0') KO(ruolo + ': report raggiungibile ' + r); else ok(ruolo + ': niente voce nel menu, la pagina non si apre');
      await chiudi(s);
    }
    // ── 4. senza sql/65 ──
    const sz = await sessioneCome(browser, url, primo('titolare'), LARGHEZZA, true);
    sessioni.push(sz);
    await apriReport(sz);
    const t = await sz.page.evaluate(() => document.getElementById('rv-avvisi').innerText + ' || ' + document.getElementById('rv-decisioni').innerText);
    if (!/non sono ancora attivi/.test(t)) KO('senza sql/65: «' + t.slice(0, 200) + '»'); else ok('senza sql/65: avvisi e decisioni «non ancora attivi», il resto del report c\'è');
    sz.stato.rete = sz.stato.rete.filter(r => !(r.status === 404 && /^\/(avvisi|rpc\/miei_avvisi)$/.test(r.dove)));
    sz.stato.console = sz.stato.console.filter(c => !/avvisi|Avvisi/.test(c));
    await chiudi(sz);
    sessioni.forEach(x => {
      x.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      x.stato.rete.filter(r => !rpcAttivaMancante(r)).forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
      x.stato.console.filter(t => !/404|403|Failed/.test(t)).forEach(t => KO('console: ' + t));
      if (x.stato.bloccate.length) ok('richieste esterne bloccate: ' + [...new Set(x.stato.bloccate)].join(', '));
    });
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const x of sessioni) await chiudi(x);
    await browser.close();
    srv.close();
    try { psqlAdmin("update public.avvisi set stato = 'annullato', chiuso_il = now(), esito = 'fine prova F24.2' where stato = 'aperto' and testo like 'Prova F24.2:%'"); } catch (e) { /* copia già tolta */ }
  }
  righe.forEach(r => console.log('ok: ' + r));
  console.log('Schermate e file: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
