#!/usr/bin/env node
// F22.15 abbonamento annuo della sede (sql/370 + js/39, agganci in js/177, js/179, js/43, js/03). Chrome headless,
// SOLO DATABASE LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>, con sql/357-367, 369 e 370).
// Posta, telefono, finestre nuove e richieste esterne bloccate (solo il sito locale e le librerie dei CDN).
// 1. Rappresentante (390 px): cliente con una sede a 8 km e 3 estintori → riquadro «📦 Abbonamento annuo della
//    sede» aperto da solo, proposta 95 € l'anno, PDF «Abbonamento annuo della sede», «✍️ Il cliente ha firmato»:
//    contratto di un anno, fattura annuale in bozza (95 €, origine canone), la visita 1 entra da sola nel giro
//    della zona; riquadro dell'abbonamento con il rinnovo tacito; da console il canone non si cambia.
// 2. Capo tecnico e tecnico: firma rifiutata dal database (console), nessun riquadro.
// 3. Segreteria (1280 px): bozza dal buono della visita con 4 estintori = uscita non spuntata, 1 estintore in
//    più a prezzo Cliente; rinnovo tacito al caricamento della dashboard (anno finito = rinnovato, nuova bozza).
// Con F2215_SENZA=1 (copia SENZA sql/370): nessun riquadro, nessuna richiesta nuova, Periodicità come prima.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> [F2215_SENZA=1] F2215_DOWNLOAD=<cartella> node abbonamento-sede.spec.js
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
const CARTELLA_OUT = CONF.F2215_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f2215');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F22.15';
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
async function apriContratto(s, cliId) {
  await s.page.evaluate(async id => { await apriContrattoCliente(id); }, cliId);
  await attendiQuiete(s.stato, 2500);
}
// chiamata al database dalla console del sito (come un utente che aggira i bottoni)
const daConsole = (s, codice) => s.page.evaluate(new Function('return (async () => {' + codice + '})()'));


(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const SENZA = CONF.F2215_SENZA === '1';
  const conSql = psql("select count(*) from pg_proc where proname = 'abbonamento_sede_attivo'") === '1';
  if (SENZA === conSql) fermati(SENZA ? 'F2215_SENZA=1 ma la copia ha sql/370' : 'la copia non ha sql/370 (usa F2215_SENZA=1)');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo,capo_rappresentanti&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), ct = primo('capo_tecnico'), tec = primo('tecnico'), tit = primo('titolare');
  const rap = utenti.filter(u => u.ruolo === 'rappresentante' && !u.capo_rappresentanti)[0] || primo('rappresentante');
  const R = 'set session_replication_role = replica; ';
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const testo = (s, id) => s.page.evaluate(x => { const e = document.getElementById(x); return e && e.offsetParent !== null ? e.innerText : ''; }, id);
  let cli = null, sede = null;
  try {
    // ── Dati di prova: piccolo cliente del rappresentante, sede a 8 km nella zona Z9, 3 estintori ──
    cli = psql(R + "insert into public.clienti (ragione_sociale, rappresentante_id, citta, stato) values ('PROVA F22.15 Bar Sport', " + q(rap.id) + ", 'Provalandia', 'attivo') returning id").match(/[0-9a-f-]{36}/)[0];
    sede = psql(R + "insert into public.sedi_cliente (cliente_id, tipo, nome, via, civico, citta, zona, principale) values (" + q(cli) + ", 'sede_operativa', 'Bar', 'Via Prova', '1', 'Provalandia', 'Z9', true) returning id").match(/[0-9a-f-]{36}/)[0];
    psql(R + "insert into public.impianti (cliente_id, sede_id, tipo, matricola, ubicazione) select " + q(cli) + ', ' + q(sede) + ", 'estintore', 'PROVA2215-E' || g, 'Locale ' || g from generate_series(1, 3) g");
    if (conSql) {
      // regole del conto dei giri che mancano nella copia (come nel file -PROVA)
      psql("insert into public.regole (chiave, gruppo, ordine, valore, valore_predefinito, unita, verso, valore_minimo, valore_massimo, intero, vuota_ammessa, descrizione) " +
        "select v.k, 'prova_370', 900, v.n, v.n, v.u, 'valore', 0, 100000, false, false, 'Regola di prova (F22.15)' from (values ('costo_mezzo_giorno', 30::numeric, 'euro_giorno'), ('costo_km_euro', 0.154, 'euro'), " +
        "('costo_pasto', 25, 'euro'), ('pasto_oltre_ore', 3, 'ore'), ('giornata_prezzo_ore', 8, 'ore'), ('pratica_ufficio_euro', 6, 'euro'), ('giro_minimo_clienti', 4, 'numero')) v(k, n, u) " +
        'where not exists (select 1 from public.regole r where r.chiave = v.k)');
      psql("insert into public.giri (data, zona, tecnico_id, km_percorso, note) values (current_date + 20, 'Z9', " + q(tec.id) + ", 40, 'PROVA F22.15')");
    }

    // ── 1. Rappresentante (390 px) ─────────────────────────────────────
    let s = await sessioneCome(browser, url, rap, 390); sessioni.push(s);
    await apriContratto(s, cli);
    const box = await testo(s, 'perio-abbonamento-box');
    if (!conSql) {
      if (box) KO('senza sql/370 c\'è il riquadro dell\'abbonamento'); else ok('senza sql/370: nessun riquadro dell\'abbonamento');
      const perio = await testo(s, 'cd-periodicita');
      if (!/Frequenza|Estintori/i.test(perio)) KO('senza sql/370 la Periodicità non si vede: ' + perio.slice(0, 100)); else ok('senza sql/370: Periodicità come prima');
      await chiudi(s);
      const sSeg = await sessioneCome(browser, url, seg, 1280); sessioni.push(sSeg);
      await attendiQuiete(sSeg.stato, 2000);
      ok('senza sql/370: dashboard della segreteria caricata');
      await chiudi(sSeg);
    } else {
      if (!/Abbonamento annuo della sede/.test(box)) KO('manca il riquadro «📦 Abbonamento annuo della sede»: ' + box.slice(0, 200));
      const aperto = await s.page.evaluate(() => !!(document.getElementById('abb-proposta') || {}).open);
      if (!aperto) KO('la proposta non è aperta da sola (cliente con 3 presidi)'); else ok('rappresentante: proposta aperta da sola (3 presidi nel registro)');
      const est = await s.page.evaluate(() => document.getElementById('abb-estintori').value);
      if (est !== '3') KO('estintori della sede dal registro: ' + est); else ok('estintori della sede letti dal registro: 3');
      await s.page.type('#abb-km', '8');
      await attendi(700); await attendiQuiete(s.stato, 800);
      const prezzo = await testo(s, 'abb-risultato');
      if (!/95,00\s*€ l'anno \+ IVA/.test(prezzo)) KO('prezzo della proposta: ' + prezzo); else ok('sede a 8 km con 3 estintori: proposta «💶 95,00 € l\'anno + IVA»');
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'proposta-rappresentante-390.png'), fullPage: true });
      // PDF della proposta
      const cartellaPdf = path.join(CARTELLA_OUT, 'download');
      const primaPdf = new Set(fs.existsSync(cartellaPdf) ? fs.readdirSync(cartellaPdf) : []);
      await s.page.evaluate(async () => { await pdfAbbonamentoSede(false); });
      await attendi(2500);
      const nuovi = (fs.existsSync(cartellaPdf) ? fs.readdirSync(cartellaPdf) : []).filter(f => !primaPdf.has(f) && /\.pdf$/.test(f));
      if (!nuovi.length) KO('PDF della proposta non scaricato');
      else {
        const pdf = fs.readFileSync(path.join(cartellaPdf, nuovi[0])).toString('latin1');
        if (!/Abbonamento/.test(nuovi[0])) KO('nome del PDF: ' + nuovi[0]); else ok('PDF «' + nuovi[0] + '» scaricato (' + pdf.length + ' byte)');
      }
      // Agente al 10%: 115 €
      await s.page.type('#abb-provv', '10');
      await attendi(700); await attendiQuiete(s.stato, 800);
      const prezzoAg = await testo(s, 'abb-risultato');
      if (!/115,00\s*€/.test(prezzoAg)) KO('prezzo con l\'agente al 10%: ' + prezzoAg); else ok('con l\'agente al 10%: 115,00 € (prezzo base 95 € con la provvigione)');
      await s.page.evaluate(() => { const i = document.getElementById('abb-provv'); i.value = ''; });
      await s.page.evaluate(async () => { await calcolaPropostaAbbonamento(); });
      await attendiQuiete(s.stato, 600);
      // Firma (conferma: Sì)
      await s.page.evaluate(() => { document.getElementById('abb-firma-btn').click(); });
      await attendiQuiete(s.stato, 4000);
      const p = JSON.parse(psql('select row_to_json(p) from public.clienti_periodicita p where cliente_id = ' + q(cli)) || '{}');
      if (p.modalita_fatturazione !== 'abbonamento' || Number(p.canone_importo) !== 95 || p.estintore !== 'semestrale') KO('contratto dopo la firma: ' + JSON.stringify({ m: p.modalita_fatturazione, c: p.canone_importo, e: p.estintore }));
      else ok('firma del rappresentante: abbonamento di un anno a 95 €, estintori semestrali (2 visite)');
      const fatt = psql("select count(*) || '|' || coalesce(max(f.imponibile), 0) || '|' || coalesce(max(f.origine), '') || '|' || coalesce(max(f.stato), '') from public.fatture f where f.cliente_id = " + q(cli));
      if (fatt !== '1|95.00|canone|bozza') KO('fattura annuale alla firma: ' + fatt); else ok('la fattura annuale parte alla firma: bozza da 95 € (origine canone) per la segreteria');
      const tappa = psql("select count(*) from public.giri_tappe t join public.giri g on g.id = t.giro_id join public.ordini_lavoro o on o.id = t.odl_id where g.zona = 'Z9' and o.cliente_id = " + q(cli) + " and t.tolta_il is null and o.data_pianificata = current_date + 20");
      if (tappa !== '1') KO('visita nel giro Z9: ' + tappa); else ok('la visita 1 è entrata da sola nel giro della zona Z9 (giorno e tecnico del giro)');
      const attivo = await testo(s, 'perio-abbonamento-box');
      if (!/Si rinnova da solo il/.test(attivo)) KO('riquadro dell\'abbonamento attivo: ' + attivo.slice(0, 300)); else ok('riquadro dell\'abbonamento: «🔁 Si rinnova da solo il …», disdetta con ❌ Non rinnovato');
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'abbonamento-attivo-rappresentante-390.png'), fullPage: true });
      // Console: il rappresentante non cambia il canone
      const cons = await daConsole(s, "const r = await db.from('clienti_periodicita').update({ canone_importo: 10 }).eq('cliente_id', '" + cli + "').select('id'); return r.error ? 'errore ' + r.error.code : 'righe ' + (r.data || []).length;");
      if (psql('select canone_importo from public.clienti_periodicita where cliente_id = ' + q(cli)) !== '95.00') KO('il rappresentante ha cambiato il canone da console (' + cons + ')'); else ok('rappresentante da console: canone non cambiato (' + cons + ')');
      await chiudi(s);

      // ── 2. Capo tecnico e tecnico: rifiutati dal database ───────────
      for (const u of [ct, tec]) {
        const sx = await sessioneCome(browser, url, u, 390); sessioni.push(sx);
        const r = await daConsole(sx, "const r = await db.rpc('attiva_abbonamento_sede', { p_cliente_id: '" + cli + "', p_sede_id: '" + sede + "', p_data_firma: dataLocaleISO(), p_km: 8, p_estintori: 3 }); return r.error ? r.error.code : 'passato';");
        if (r !== '42501') KO(u.ruolo + ': firma da console ' + r); else ok(u.ruolo + ': firma da console rifiutata dal database (42501)');
        if (u.ruolo === 'capo_tecnico') {
          await apriContratto(sx, cli);
          const b = await testo(sx, 'perio-abbonamento-box');
          const can = await testo(sx, 'perio-canone-box');
          if (b) KO('il capo tecnico vede il riquadro dell\'abbonamento');
          if (!/Abbonamento annuo della sede/.test(can)) KO('capo tecnico, fatturazione del contratto: ' + can.slice(0, 200)); else ok('capo tecnico: «Abbonamento annuo della sede» nella fatturazione (senza prezzi), niente proposta');
        }
        await chiudi(sx);
      }

      // ── 3. Segreteria: buono della visita con 4 estintori ─────────────
      const odl = psql("select o.id from public.ordini_lavoro o where o.cliente_id = " + q(cli) + " limit 1");
      if (!/^[0-9a-f-]{36}$/.test(odl)) throw new Error('Nessun intervento dell\'abbonamento: buono non provato');
      psql(R + "insert into public.impianti (cliente_id, sede_id, tipo, matricola, ubicazione) values (" + q(cli) + ', ' + q(sede) + ", 'estintore', 'PROVA2215-E4', 'Retro')");
      psql(R + 'update public.impianti set data_ultimo_controllo = current_date where cliente_id = ' + q(cli));
      psql(R + "update public.ordini_lavoro set stato = 'completato', data_pianificata = current_date where id = " + q(odl));
      const scheda = psql(R + "insert into public.schede_lavoro (odl_id, tecnico_id, cliente_id, data_intervento, lavori_eseguiti, stato) values (" + q(odl) + ', ' + q(tec.id) + ', ' + q(cli) + ", current_date, 'PROVA F22.15 visita', 'approvata') returning id").match(/[0-9a-f-]{36}/)[0];
      const sSeg = await sessioneCome(browser, url, seg, 1280); sessioni.push(sSeg);
      await sSeg.page.evaluate(async x => { await apriBozzaDaScheda(x); }, scheda);
      await attendiQuiete(sSeg.stato, 3000);
      const rb = await sSeg.page.evaluate(() => fatBozza.righe.map(r => ({ d: r.descrizione, incl: !!r.incl, q: r.quantita, p: r.prezzo_unitario, f: r.f229 })));
      const est4 = rb.find(r => /oltre i 3 compresi nell'abbonamento/.test(r.d));
      const pc = await sSeg.page.evaluate(async () => { const x = await prezzoClienteControlloEstintore(); return x ? x.prezzo : null; });
      if (!est4 || !est4.incl || est4.q !== 1 || !(est4.p > 0) || est4.p !== pc) KO('riga del 4° estintore: ' + JSON.stringify(est4) + ' prezzo Cliente ' + pc);
      else ok('bozza dal buono: «' + est4.d + '» spuntata, 1 × ' + est4.p + ' € (prezzo Cliente del catalogo)');
      const usc = rb.filter(r => r.f === 'uscita' && r.incl);
      if (usc.length) KO('diritto di uscita spuntato in un abbonamento'); else ok('diritto di uscita ' + (rb.some(r => r.f === 'uscita') ? 'proposto NON spuntato' : 'non proposto') + ': la visita è nell\'abbonamento');
      const avvBozza = await sSeg.page.evaluate(() => (fatBozza.fuori || []).map(x => x.testo).join(' | '));
      if (!/Abbonamento annuo della sede/.test(avvBozza)) KO('avviso nella bozza: ' + avvBozza); else ok('avviso nella bozza: «Abbonamento annuo della sede: … Fattura solo gli estintori in più»');
      await sSeg.page.screenshot({ path: path.join(CARTELLA_OUT, 'bozza-buono-segreteria-1280.png'), fullPage: false });
      await sSeg.page.evaluate(() => { fatBozza = null; closeM('m-fattura'); });
      await chiudi(sSeg);

      // ── 4. Rinnovo tacito al caricamento della dashboard della segreteria ──
      psql(R + 'update public.clienti_periodicita set data_inizio_contratto = current_date - 370, data_fine_contratto = current_date - 6 where cliente_id = ' + q(cli));
      const sSeg2 = await sessioneCome(browser, url, seg, 1280); sessioni.push(sSeg2);
      await attendiQuiete(sSeg2.stato, 3000);
      const rin = psql("select data_inizio_contratto = current_date - 5 and canone_importo = 95 from public.clienti_periodicita where cliente_id = " + q(cli));
      const nuova = psql("select count(*) from public.rate_canone r join public.fatture f on f.id = r.fattura_id where r.cliente_id = " + q(cli) + " and r.periodo_da = current_date - 5 and f.stato = 'bozza'");
      if (rin !== 't' || nuova !== '1') KO('rinnovo tacito: ' + rin + ' fattura ' + nuova); else ok('rinnovo tacito al caricamento della dashboard: un anno in più dal giorno dopo la fine, nuova fattura annuale in bozza');

      // ── 5. Segreteria: durata cambiata a mano (solo avviso) e menu per tornare a un contratto normale ──
      await apriContratto(sSeg2, cli);
      const menu = await sSeg2.page.evaluate(() => { const m = document.getElementById('perio-modalita-abbonamento'); return m ? Array.from(m.options).map(o => o.value).join(',') : ''; });
      if (!/^abbonamento,intervento,canone/.test(menu)) KO('menu della modalità per l\'abbonamento: ' + menu); else ok('segreteria: nell\'abbonamento c\'è il menu «Modalità di fatturazione» per tornare a intervento o canone');
      await sSeg2.page.evaluate(() => { const pd = document.getElementById('perio-durata'); pd.value = 'quinquennale'; pd.dispatchEvent(new Event('change', { bubbles: true })); });
      const avvDur = await sSeg2.page.evaluate(() => { const a = document.getElementById('abb-durata-avviso'); return a ? a.className + '|' + a.textContent : ''; });
      if (!/al2 w\|.*dura un anno/.test(avvDur)) KO('avviso giallo della durata: ' + avvDur); else ok('durata quinquennale su un abbonamento: avviso giallo, nessun blocco');
      const nd = sSeg2.stato.dialoghi.length;
      const conf = await sSeg2.page.evaluate(() => confermaDurataAbbonamento({ durata_contratto: 'quinquennale' }));
      if (!conf || sSeg2.stato.dialoghi.length !== nd + 1 || !/abbonamento annuo della sede/.test(sSeg2.stato.dialoghi[nd])) KO('conferma della durata al salvataggio: ' + conf + ' ' + sSeg2.stato.dialoghi.slice(nd).join(' | '));
      else ok('al salvataggio solo una conferma («Salvare lo stesso?»), accettata = si salva');
      await sSeg2.page.evaluate(() => { const m = document.getElementById('perio-modalita-abbonamento'); m.value = 'canone'; m.dispatchEvent(new Event('change', { bubbles: true })); });
      const dopoMenu = await sSeg2.page.evaluate(() => ({ modo: (document.getElementById('perio-modalita') || {}).value || '', avviso: !!document.getElementById('abb-durata-avviso') }));
      if (dopoMenu.modo !== 'canone' || dopoMenu.avviso) KO('ritorno a canone: ' + JSON.stringify(dopoMenu)); else ok('«A canone» scelto dal menu: torna il riquadro normale del canone (si salva con 💾 Salva), avviso della durata tolto');
      await chiudi(sSeg2);

      // ── 6. Titolare: riga «📦 abbonamento della sede» nei Contratti in scadenza (aspetta il rinnovo in corso) ──
      psql(R + 'update public.clienti_periodicita set data_inizio_contratto = current_date - 335, data_fine_contratto = current_date + 30 where cliente_id = ' + q(cli));
      const sTit = await sessioneCome(browser, url, tit, 1280); sessioni.push(sTit);
      await attendiQuiete(sTit.stato, 3000);
      const scad = await testo(sTit, 'tit-contratti-scadenza');
      if (!/📦 abbonamento della sede: si rinnova da solo/.test(scad)) KO('Contratti in scadenza del titolare: ' + scad.slice(0, 300)); else ok('titolare: nei Contratti in scadenza la riga «📦 abbonamento della sede: si rinnova da solo il …»');
      await chiudi(sTit);
    }
    // errori del sito
    sessioni.forEach(x => {
      x.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      x.stato.rete.filter(r => !rpcAttivaMancante(r) && !(/attiva_abbonamento_sede/.test(r.dove) && (r.status === 400 || (r.status === 403 && /capo_tecnico|tecnico/.test(r.msg)))) && !(/^\/prodotti_catalogo$/.test(r.dove) && /fascia_attiva does not exist/.test(r.msg)) && !(/^\/impianti$/.test(r.dove) && /relationship between 'impianti' and 'impianti'/.test(r.msg))).forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
      if (x.stato.bloccate.length) ok('richieste esterne bloccate: ' + [...new Set(x.stato.bloccate)].join(', '));
    });
    if (!conSql) {
      const nuove = sessioni.flatMap(x => x.stato.rete).filter(r => /abbonament/.test(r.dove) && !rpcAttivaMancante(r));
      if (nuove.length) KO('senza sql/370 richieste nuove: ' + JSON.stringify(nuove));
    }
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const x of sessioni) await chiudi(x);
    await browser.close();
    srv.close();
    if (cli) {
      try {
        psql(R + "delete from public.giri_tappe where odl_id in (select id from public.ordini_lavoro where cliente_id = " + q(cli) + "); " +
          "delete from public.giri where note = 'PROVA F22.15'; " +
          "delete from public.schede_lavoro where cliente_id = " + q(cli) + "; " +
          "delete from public.rate_canone where cliente_id = " + q(cli) + "; " +
          "delete from public.fatture_righe where fattura_id in (select id from public.fatture where cliente_id = " + q(cli) + "); " +
          "delete from public.fatture where cliente_id = " + q(cli) + "; " +
          "delete from public.avvisi where tipo in ('abbonamento_sede', 'abbonamento_rinnovo'); " +
          "delete from public.cicli_pianificati where cliente_id = " + q(cli) + "; " +
          "delete from public.ordini_lavoro where cliente_id = " + q(cli) + "; " +
          "delete from public.clienti_periodicita_rinnovi where cliente_id = " + q(cli) + "; " +
          "delete from public.clienti_periodicita where cliente_id = " + q(cli) + "; " +
          "delete from public.impianti where cliente_id = " + q(cli) + "; " +
          "delete from public.sedi_cliente where cliente_id = " + q(cli) + "; " +
          "delete from public.clienti where id = " + q(cli));
      } catch (e) { console.error('pulizia: ' + e.message); }
    }
  }
  righe.forEach(r => console.log('ok: ' + r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
