#!/usr/bin/env node
// sql/95 - F16.4: storico dei costi, avviso quando il costo cambia oltre la
// soglia e preventivi da rivalidare (js/135, righe in js/46, bottoni in
// js/14 e js/18c, salvataggio in js/18e, messaggio in js/134). Chrome
// headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA con sql/92,
// sql/94 e sql/95: SMOKE_REST_URL di un PostgREST sulla copia e
// SMOKE_DB_NAME=<copia>).
//  1. Acquisti: preventivo in bozza, "📦 Dal catalogo" → voce con codice,
//     costo 100, prezzo cliente del catalogo, salvata con prodotto_id;
//  2. titolare: 🏷️ Fasce, ultimo costo da 100 a 105 (+5%): fasce aggiornate
//     152,40 / 170,10 / 192,30, storico +5,00% oltre la soglia, messaggio con
//     1 preventivo da rivalidare, preventivo inviato NON riscritto; Cosa tocca
//     a me con le due righe, finestra con il preventivo al 26,93%; 📈 Costi
//     nel catalogo con lo storico;
//  3. Acquisti (390 px): le due righe, "✓ Visto" (sparisce la riga dei
//     costi, resta il preventivo), editor del preventivo inviato con
//     l'avviso "da rivalidare", voce della bozza con "Usa il costo di oggi"
//     (cambia solo se premuto);
//  4. rappresentante (ruolo non ammesso) da console: avvisi, elenco e
//     storico rifiutati dal database; nessuna riga dei costi.
// Con COSTI_SENZA_SQL=1 (dopo il ROLLBACK di sql/95, sql/94 resta): niente
// bottone 📦, niente righe, niente messaggio, nessuna richiesta in errore.
// Alla fine si tolgono preventivi, storico e prodotti di prova.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node costi-catalogo.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-costi-catalogo');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.4';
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
  page.on('dialog', d => {
    stato.dialoghi.push(d.message());
    if (d.type() === 'confirm' && stato.rifiutaConfirm) return d.dismiss();
    if (d.type() === 'prompt' && stato.rispostaPrompt !== undefined) { const x = stato.rispostaPrompt; stato.rispostaPrompt = undefined; return d.accept(String(x)); }
    return d.accept(d.type() === 'prompt' ? (d.defaultValue() || ETICHETTA) : undefined);
  });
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
const SOLO = (CONF.SMOKE_SOLO_RUOLI || 'titolare').split(',').map(x => x.trim()).filter(Boolean);
const diProva = u => /(^|[^a-z])(prova|test|smoke)/i.test([u.nome, u.cognome, u.email].join(' '));

async function apriSito(browser, url) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set() };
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
function psql(sql) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', 'postgres', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}
const attendi = ms => new Promise(r => setTimeout(r, ms));


async function chiudi(s) { if (s.chiuso) return; s.chiuso = true; try { await s.contesto.close(); } catch (e) { /* già chiuso */ } }

// ── Prova F16.4 ────────────────────────────────────────────────────────
const SENZA_SQL = CONF.COSTI_SENZA_SQL === '1';
const COD_A = '000-PROVA164-A';
const NOTA = 'PROVA F16.4';

function pulisci() {
  psql(`do $p$ begin
    if to_regclass('public.storico_costi') is not null then
      execute 'delete from public.storico_costi where codice like ''000-PROVA164-%''';
    end if;
  end $p$`);
  psql(`delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}')`);
  psql(`update public.preventivi set sostituito_da = null where sostituito_da in (select id from public.preventivi where note = '${NOTA}')`);
  psql(`delete from public.preventivi where note = '${NOTA}'`);
  psql(`delete from public.progetti_tecnici where titolo = '${NOTA}'`);
  psql(`delete from public.prodotti_catalogo where codice like '000-PROVA164-%'`);
}

async function apriEditor(s, id) {
  await s.page.evaluate(async id => { await openPreventivoDetail(id); await renderCostiPreventivo(); }, id);
  await attendiQuiete(s.stato, 900);
}
async function testoTAM(s) {
  await s.page.evaluate(() => { gotoPage('dashboard'); });
  await attendiQuiete(s.stato, 1500);
  await s.page.waitForFunction(() => typeof toccaAMeInCaricamento !== 'undefined' && !toccaAMeInCaricamento, { timeout: 30000 });
  return s.page.evaluate(() => ({
    costi: risultatiToccaAMe['costi-cambiati'] ? risultatiToccaAMe['costi-cambiati'].n : null,
    rivalidare: risultatiToccaAMe['preventivi-da-rivalidare'] ? risultatiToccaAMe['preventivi-da-rivalidare'].n : null
  }));
}

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const con95 = psql("select count(*) from pg_class where oid = to_regclass('public.storico_costi')") === '1';
  const con94 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'prodotti_catalogo' and column_name = 'costo_ultimo'") === '1';
  if (!con94) fermati('serve sql/94 nel database di prova');
  if (SENZA_SQL && con95) fermati('COSTI_SENZA_SQL=1 ma sql/95 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con95) fermati('sql/95 non eseguito nel database di prova (o COSTI_SENZA_SQL=1)');
  pulisci();

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante');
  if (!tit || !com || !rap) fermati('servono utenti titolare, commerciale e rappresentante');

  // dati di prova: prodotto acceso con costo 100, preventivo INVIATO (148 €,
  // 30,41%) con la voce del prodotto, preventivo in BOZZA vuoto
  psql(`insert into public.prodotti_catalogo (codice, articolo, um, listino_base, prezzo_cliente, prezzo_non_cliente, prezzo_grandi_quantita, categoria, foglio, fascia_attiva, costo_ultimo, tipo_provvigione)
        values ('${COD_A}', 'Estintore CO2 5 kg (prova F16.4)', 'NR', 300, 1, 1, 1, '${NOTA}', '${NOTA}', true, 100, 'fornitura_lavori')`);
  const idA = psql(`select id from public.prodotti_catalogo where codice = '${COD_A}'`);
  const cli = psql(`select c.id from public.clienti c where c.rappresentante_id is null and c.eliminato_il is null order by c.ragione_sociale limit 1`);
  if (!cli) fermati('serve un cliente senza venditore');
  // progetto tecnico di prova (come ricarico-scaglioni): il cliente resta senza venditore (provvigione 0)
  const prog = psql(`insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato)
        values ('${cli}', '${rap.id}', '${NOTA}', 'porte_rei', 'Prova dei costi cambiati', 'in_preventivazione') returning id`).split('\n')[0];
  const p1 = psql(`insert into public.preventivi (cliente_id, commerciale_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note)
        values ('${cli}', '${com.id}', '${prog}', 'bozza', 148, 22, '${NOTA}') returning id`).split('\n')[0];
  psql(`insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento${SENZA_SQL ? '' : ', prodotto_id'})
        values ('${p1}', 'materiale', 'Estintore CO2 5 kg (prova F16.4)', 'pz', 1, 100, 148, 0${SENZA_SQL ? '' : `, '${idA}'`})`);
  psql(`update public.preventivi set stato = 'inviato' where id = '${p1}'`);
  const numero1 = psql(`select numero from public.preventivi where id = '${p1}'`);
  const p2 = psql(`insert into public.preventivi (cliente_id, commerciale_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note)
        values ('${cli}', '${com.id}', '${prog}', 'bozza', 0, 22, '${NOTA}') returning id`).split('\n')[0];
  const impronta = () => psql(`select md5(string_agg(t::text, '|' order by t::text)) from (select totale_imponibile, stato from public.preventivi where id = '${p1}'
        union all select costo_unitario * 1000 + prezzo_unitario, descrizione from public.preventivi_voci where preventivo_id = '${p1}') t`);
  const improntaP1 = impronta();

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    // ── 1. Acquisti: voce dal catalogo ────────────────────────────────────
    const a = await apriSito(browser, url); sessioni.push(a);
    await login(a, com);
    const pronti = await a.page.evaluate(() => costiCatalogoPronti());
    if (pronti !== !SENZA_SQL) KO('1: costiCatalogoPronti() = ' + pronti);
    await apriEditor(a, p2);
    const haBottone = await a.page.evaluate(() => /📦 Dal catalogo/.test(ge('pvd-costi-content').innerText));
    if (SENZA_SQL) {
      if (haBottone) KO('1: senza sql/95 il bottone 📦 Dal catalogo non deve esserci');
      else righe.push('1. Acquisti senza sql/95: editor delle voci come prima (nessun 📦 Dal catalogo)');
    } else if (!haBottone) KO('1: manca il bottone 📦 Dal catalogo');
    else {
      await a.page.evaluate(() => apriCatalogoVocePreventivo(false));
      await a.page.waitForFunction(() => ge('m-catalogo-voce').classList.contains('on'), { timeout: 8000 });
      await attendiQuiete(a.stato, 1200);
      await a.page.type('#cv-cerca', COD_A);
      await a.page.waitForSelector('#cv-risultati .cv-riga', { timeout: 15000 });
      const riga = await a.page.evaluate(() => ge('cv-risultati').innerText);
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '1-acquisti-dal-catalogo.png') });
      await a.page.click('#cv-risultati .cv-riga');
      await attendi(400);
      const voce = await a.page.evaluate(() => vociPreventivoDati[vociPreventivoDati.length - 1]);
      if (!voce || voce.prodotto_id !== idA || Number(voce.costo_unitario) !== 100 || Number(voce.prezzo_unitario) !== 162 || voce.unita_misura !== 'pz')
        KO('1: voce dal catalogo inattesa: ' + JSON.stringify(voce));
      else righe.push('1. Acquisti, 📦 Dal catalogo: "' + riga.replace(/\s+/g, ' ').slice(0, 120) + '" → voce costo 100, prezzo 162 (cliente del catalogo), unità pz');
      const tag = await a.page.evaluate(() => (document.querySelector('.pvv-prodotto-catalogo') || {}).innerText || '');
      if (!/Dal catalogo/.test(tag)) KO('1: manca la riga 📦 Dal catalogo sotto la voce');
      await a.page.evaluate(async () => { await salvaVociPreventivo(); });
      await attendiQuiete(a.stato, 1500);
      const salvata = psql(`select count(*) from public.preventivi_voci where preventivo_id = '${p2}' and prodotto_id = '${idA}'`);
      if (salvata !== '1') KO('1: voce non salvata con prodotto_id (' + salvata + ')');
      else righe.push('   salvata: preventivi_voci.prodotto_id = prodotto ' + COD_A);
    }
    if (a.stato.erroriJs.length) KO('errori JavaScript di Acquisti (1): ' + a.stato.erroriJs.join(' | '));
    if (a.stato.rete.length) KO('richieste in errore di Acquisti (1): ' + JSON.stringify(a.stato.rete.slice(0, 5)));
    await chiudi(a);

    // ── 2. titolare: costo da 100 a 105 ───────────────────────────────────
    const t = await apriSito(browser, url); sessioni.push(t);
    await login(t, tit);
    await t.page.evaluate(() => { _catalogo = []; gotoPage('catalogo'); });
    await attendiQuiete(t.stato, 900);
    await t.page.waitForFunction(() => !document.querySelector('#catalogo-content .load'), { timeout: 30000 });
    await t.page.evaluate(id => apriFasceProdotto(id), idA);
    await t.page.waitForFunction(() => ge('m-fasce-prodotto').classList.contains('on'), { timeout: 8000 });
    await t.page.evaluate(() => { ge('fp-costo-ultimo').value = ''; });
    await t.page.type('#fp-costo-ultimo', '105');
    await t.page.click('#fp-salva');
    await attendiQuiete(t.stato, 4500);
    const prezzi = psql(`select prezzo_grandi_quantita::numeric(10,2) || '|' || prezzo_cliente::numeric(10,2) || '|' || prezzo_non_cliente::numeric(10,2) from public.prodotti_catalogo where id = '${idA}'`);
    if (prezzi !== '152.40|170.10|192.30') KO('2: fasce dopo il costo 105: ' + prezzi);
    else righe.push('2. titolare, 🏷️ Fasce costo 100 → 105: fasce aggiornate 152,40 / 170,10 / 192,30');
    if (impronta() !== improntaP1) KO('2: il preventivo inviato è stato riscritto');
    else righe.push('   preventivo inviato n. ' + numero1 + ': totale, stato e voci identici (nessun ricalcolo automatico)');
    const messaggi = await t.page.evaluate(() => Array.from(document.querySelectorAll('.toast, #toast, [class*="toast"]')).map(x => x.innerText).join(' | '));
    if (!SENZA_SQL) {
      const st = psql(`select costo_prima::numeric(10,2) || '|' || costo::numeric(10,2) || '|' || variazione_perc || '|' || oltre_soglia || '|' || origine || '|' || (utente_id = '${tit.id}') from public.storico_costi where prodotto_id = '${idA}' and costo_prima is not null`);
      if (st !== '100.00|105.00|5.00|true|catalogo|true') KO('2: storico inatteso: ' + st);
      else righe.push('   storico_costi: 100 → 105, +5,00%, oltre la soglia, origine catalogo, utente il titolare');
      righe.push('   messaggio dopo il salvataggio: "' + messaggi.replace(/\s+/g, ' ').slice(0, 200) + '"');
      if (!/\+5,00%/.test(messaggi) || !/1 preventivo inviato da rivalidare/.test(messaggi)) KO('2: messaggio del cambio di costo inatteso: ' + messaggi);
      const tam = await testoTAM(t);
      if (tam.costi !== 1 || tam.rivalidare !== 1) KO('2: Cosa tocca a me del titolare: ' + JSON.stringify(tam));
      else righe.push('   Cosa tocca a me del titolare: 📈 costi cambiati 1, 🔁 preventivi da rivalidare 1');
      await t.page.evaluate(() => vaiToccaAMe('preventivi-da-rivalidare'));
      await t.page.waitForFunction(() => ge('m-costi-cambiati').classList.contains('on') && !ge('cc-contenuto').querySelector('.load'), { timeout: 15000 });
      const fin = await t.page.evaluate(() => ge('cc-contenuto').innerText);
      if (!new RegExp('N\\. ' + numero1).test(fin) || !/26,93%/.test(fin) || !/30,41%/.test(fin) || !/\+5,00%/.test(fin) || !/Fasce del catalogo già ricalcolate/.test(fin)) KO('2: finestra dei costi cambiati: ' + fin);
      else righe.push('   finestra: "' + fin.replace(/\s+/g, ' ').slice(0, 260) + '"');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '2-titolare-costi-cambiati.png') });
      await t.page.evaluate(() => closeM('m-costi-cambiati'));
      await t.page.evaluate(() => { _catalogo = []; gotoPage('catalogo'); });
      await attendiQuiete(t.stato, 900);
      await t.page.waitForFunction(() => !document.querySelector('#catalogo-content .load'), { timeout: 30000 });
      await t.page.evaluate(id => apriStoricoCostiProdotto(id), idA);
      await t.page.waitForFunction(() => ge('m-storico-costi').classList.contains('on') && !ge('sc-contenuto').querySelector('.load'), { timeout: 15000 });
      const sto = await t.page.evaluate(() => ge('sc-contenuto').innerText);
      if (!/\+5,00%/.test(sto) || !/105,00/.test(sto)) KO('2: storico del prodotto: ' + sto);
      else righe.push('   📦 Catalogo → 📈 Costi: "' + sto.replace(/\s+/g, ' ').slice(0, 160) + '"');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '2-titolare-storico.png') });
    } else {
      if (/rivalidare|Costo \+/.test(messaggi)) KO('2: senza sql/95 nessun messaggio dei costi: ' + messaggi);
      const tam = await testoTAM(t);
      if (tam.costi !== null || tam.rivalidare !== null) KO('2: senza sql/95 righe dei costi presenti: ' + JSON.stringify(tam));
      else righe.push('2. titolare senza sql/95: salvataggio del costo come prima (nessun messaggio, nessuna riga in Cosa tocca a me)');
    }
    if (t.stato.erroriJs.length) KO('errori JavaScript del titolare: ' + t.stato.erroriJs.join(' | '));
    if (t.stato.rete.length) KO('richieste in errore del titolare: ' + JSON.stringify(t.stato.rete.slice(0, 5)));
    await chiudi(t);

    // ── 3. Acquisti a 390 px ──────────────────────────────────────────────
    const c = await apriSito(browser, url); sessioni.push(c);
    await c.page.setViewport({ width: 390, height: 844 });
    await login(c, com);
    if (!SENZA_SQL) {
      const tam = await testoTAM(c);
      if (tam.costi !== 1 || tam.rivalidare !== 1) KO('3: Cosa tocca a me di Acquisti: ' + JSON.stringify(tam));
      else righe.push('3. Acquisti (390 px), Cosa tocca a me: 📈 costi cambiati 1, 🔁 preventivi da rivalidare 1');
      await c.page.evaluate(() => vaiToccaAMe('costi-cambiati'));
      await c.page.waitForFunction(() => ge('m-costi-cambiati').classList.contains('on') && !ge('cc-contenuto').querySelector('.load'), { timeout: 15000 });
      await c.page.screenshot({ path: path.join(CARTELLA_OUT, '3-acquisti-costi-cambiati.png') });
      await c.page.evaluate(() => { const b = Array.from(document.querySelectorAll('#cc-contenuto button')).find(x => /Visto/.test(x.textContent)); b.click(); });
      await attendiQuiete(c.stato, 1500);
      const dopo = await c.page.evaluate(() => ge('cc-contenuto').innerText);
      const visto = psql(`select count(*) from public.storico_costi where prodotto_id = '${idA}' and oltre_soglia and visto_da = '${com.id}'`);
      if (visto !== '1' || !/Nessun costo cambiato da vedere/.test(dopo) || !new RegExp('N\\. ' + numero1).test(dopo)) KO('3: ✓ Visto: ' + visto + ' / ' + dopo);
      else righe.push('   ✓ Visto: avviso del costo segnato da Acquisti, il preventivo resta da rivalidare');
      await c.page.evaluate(() => closeM('m-costi-cambiati'));
      await apriEditor(c, p1);
      const ed1 = await c.page.evaluate(() => ({ banner: (document.querySelector('.pvv-da-rivalidare') || {}).innerText || '', tag: (document.querySelector('.pvv-prodotto-catalogo') || {}).innerText || '' }));
      if (!/da rivalidare/.test(ed1.banner) || !/26,93%/.test(ed1.banner) || !/Costo salito/.test(ed1.tag) || !/105,00/.test(ed1.tag)) KO('3: editor del preventivo inviato: ' + JSON.stringify(ed1));
      else righe.push('   editor del preventivo inviato: "' + ed1.banner.replace(/\s+/g, ' ').slice(0, 200) + '" e sotto la voce "' + ed1.tag.replace(/\s+/g, ' ') + '"');
      await c.page.evaluate(() => {
        const b = Array.from(document.querySelectorAll('#pg-preventivo-detail button')).find(x => /Voci e PDF/.test(x.textContent));
        if (b) b.click();
      });
      await attendiQuiete(c.stato, 900);
      await c.page.evaluate(() => { const x = document.querySelector('.pvv-da-rivalidare'); if (x) x.scrollIntoView({ block: 'start' }); });
      await c.page.screenshot({ path: path.join(CARTELLA_OUT, '3-acquisti-editor-da-rivalidare.png'), fullPage: false });
      await apriEditor(c, p2);
      const ed2 = await c.page.evaluate(() => ({ banner: !!document.querySelector('.pvv-da-rivalidare'), tag: (document.querySelector('.pvv-prodotto-catalogo') || {}).innerText || '' }));
      if (ed2.banner || !/Usa il costo di oggi/.test(ed2.tag)) KO('3: editor della bozza: ' + JSON.stringify(ed2));
      await c.page.evaluate(() => { const b = Array.from(document.querySelectorAll('.pvv-prodotto-catalogo button')).find(x => /Usa il costo/.test(x.textContent)); b.click(); });
      await attendi(400);
      const costoVoce = await c.page.evaluate(() => vociPreventivoDati[0].costo_unitario);
      const costoDb = psql(`select costo_unitario::numeric(10,2) from public.preventivi_voci where preventivo_id = '${p2}'`);
      if (Number(costoVoce) !== 105 || costoDb !== '100.00') KO('3: Usa il costo di oggi: editor ' + costoVoce + ', database ' + costoDb);
      else righe.push('   bozza: "Usa il costo di oggi" premuto → costo della voce 105 nell\'editor (nel database resta 100 finché non si salva)');
    } else {
      const tam = await testoTAM(c);
      if (tam.costi !== null || tam.rivalidare !== null) KO('3: senza sql/95 righe dei costi presenti');
      await apriEditor(c, p1);
      const ed = await c.page.evaluate(() => !!document.querySelector('.pvv-da-rivalidare, .pvv-prodotto-catalogo'));
      if (ed) KO('3: senza sql/95 avvisi nell\'editor');
      else righe.push('3. Acquisti senza sql/95: dashboard ed editor come prima');
    }
    if (c.stato.erroriJs.length) KO('errori JavaScript di Acquisti: ' + c.stato.erroriJs.join(' | '));
    if (c.stato.rete.length) KO('richieste in errore di Acquisti: ' + JSON.stringify(c.stato.rete.slice(0, 5)));
    await chiudi(c);

    // ── 4. rappresentante (ruolo non ammesso): rifiuto dal database ───────
    const r = await apriSito(browser, url); sessioni.push(r);
    await login(r, rap);
    const prova = await r.page.evaluate(async (idA) => {
      const av = await db.rpc('avvisi_costi');
      const pr = await db.rpc('preventivi_da_rivalidare');
      const st = await db.from('storico_costi').select('id').eq('prodotto_id', idA);
      return { avvisi: av.error && (av.error.code + ' ' + av.error.message), elenco: pr.error && (pr.error.code + ' ' + pr.error.message),
               storico: st.error ? 'errore ' + st.error.code : (st.data || []).length, bottone: typeof bottoneCatalogoVociPreventivo === 'function' ? bottoneCatalogoVociPreventivo() : '' };
    }, idA);
    if (SENZA_SQL) {
      righe.push('4. rappresentante senza sql/95: ' + JSON.stringify(prova).slice(0, 200));
    } else if (!/42501/.test(prova.avvisi || '') || !/42501/.test(prova.elenco || '') || prova.storico !== 0 || prova.bottone !== '') KO('4: console del rappresentante: ' + JSON.stringify(prova));
    else righe.push('4. rappresentante da console: avvisi_costi "' + prova.avvisi + '", preventivi_da_rivalidare "' + prova.elenco + '", storico 0 righe, nessun bottone');
    if (r.stato.erroriJs.length) KO('errori JavaScript del rappresentante: ' + r.stato.erroriJs.join(' | '));
    const reteR = r.stato.rete.filter(x => !/avvisi_costi|preventivi_da_rivalidare|storico_costi/.test(x.dove));
    if (reteR.length) KO('richieste in errore del rappresentante: ' + JSON.stringify(reteR.slice(0, 5)));
    await chiudi(r);
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      pulisci();
      righe.push('preventivi, storico e prodotti di prova tolti');
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/95)' : ' (con sql/95)'));
})();
