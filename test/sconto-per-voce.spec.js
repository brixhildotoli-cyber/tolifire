#!/usr/bin/env node
// sql/309 - Sconto del rappresentante anche sulle voci (js/69, js/18c, js/18e).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE
// (test/locale/avvia-db-locale.sh, poi sql/309 per il tempo della prova).
//  1. il rappresentante, a 390 px, in "I miei preventivi" apre lo sconto: vede
//     le voci; voce A al 5% e voce B all'1% → bottone spento finché manca la
//     motivazione (5% > 2%); con la motivazione e il 2% sul totale salva:
//     (10.000 − 200 − 60) × 0,98 = 9.545,20 €; PDF rifatto con le colonne
//     "Sconto" e "Prezzo scontato", "Sconti sulle voci", "Sconto 2% sul
//     totale", senza la motivazione (scaricato nella cartella dei risultati,
//     mai nei Download);
//  2. Acquisti e segreteria dalla console: applica_sconto_preventivo_voci e
//     update diretto dello sconto della voce rifiutati (42501);
//  3. scheda del preventivo: il titolare vede voci scontate e motivazione,
//     Acquisti le voci scontate (e la riga nell'editor) senza motivazione;
//  4. sconto di ACQUISTI per voce (aggiunta di Erika del 03/12): in bozza
//     (10% su una voce: totale ai prezzi al cliente), dopo l'invio sopra lo
//     sconto del rappresentante (totale ricalcolato, PDF di Acquisti con il
//     solo prezzo finale e gli sconti del rappresentante), rifiutato dopo
//     l'accettazione (42501), sconto sul totale rifiutato; segreteria e
//     rappresentante dalla console senza effetto.
//  5. (con e senza sql/309) totale con quantità decimali: 1,5 x 34,87 =
//     52,305 → il sito scrive 52,31 (prima 52.30499999999999) e lo sconto del
//     rappresentante passa; con sql/309 anche il margine per categoria di
//     «Cosa tocca a me» del titolare con lo sconto di Acquisti (10% su una
//     voce al 25% di margine → in lista).
// Con SCONTO_VOCE_SENZA_SQL=1 (senza sql/309): la finestra è quella di prima
// (nessun elenco delle voci), 1,5% → 9.850 € come prima, nessun errore.
// Alla fine (solo database locale) si tolgono preventivo e progetto di prova.
// Uso: cd test && node sconto-per-voce.spec.js   (uscita 0 = TUTTO OK)
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const puppeteer = require('puppeteer-core');
const { creaStorageProva } = require('./storage-prova');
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
// storage.objects della copia della produzione: i caricamenti diventano righe (tolte alla fine), vedi storage-prova.js
const STORAGE = creaStorageProva(CONF);
const CHROME = CONF.SMOKE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-sconto-per-voce');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/309';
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
    if ((metodo === 'POST' || metodo === 'PUT') && m && !m[1]) {
      stato.caricamenti.push(m[2]);
      const chi = verifica((h.authorization || '').replace(/^Bearer\s+/i, ''));
      try { STORAGE.registra(m[2], chi && chi.sub, { mimetype: h['content-type'] || 'application/pdf', size: 1234 }); } catch (e) { return json(400, { statusCode: '403', error: 'Unauthorized', message: e.message.slice(0, 200) }); }
      return json(200, { Key: m[2], Id: crypto.randomUUID() });
    }
    if (metodo === 'DELETE') {
      try { const c = JSON.parse(req.postData() || '{}'); if (m && m[2] && Array.isArray(c.prefixes)) STORAGE.togli(m[2].replace(/\/$/, ''), c.prefixes); } catch (e) { /* corpo non leggibile */ }
      return json(200, []);
    }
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
  page.on('dialog', d => { stato.dialoghi.push(d.message()); d.accept(d.type() === 'prompt' ? (d.defaultValue() || ETICHETTA) : undefined); });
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
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [] };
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
const q = s => "'" + String(s).replace(/'/g, "''") + "'";

const MOTIVO = 'Cliente storico: la concorrenza offre 9.400 euro';
const pdfScaricati = () => {
  const d = path.join(CARTELLA_OUT, 'download');
  return fs.existsSync(d) ? fs.readdirSync(d).filter(f => /\.pdf$/i.test(f)).map(f => path.join(d, f)) : [];
};
async function attendiPdfNuovo(prima, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const nuovi = pdfScaricati().filter(f => !prima.includes(f) && fs.statSync(f).size > 0);
    if (nuovi.length) { await attendi(400); return nuovi[0]; }
    await attendi(200);
  }
  return null;
}
async function apriMieiPreventivi(s) {
  await s.page.evaluate(async () => { gotoPage('preventivi-rapp'); await loadPreventiviRappresentante(); });
  await attendiQuiete(s.stato, 1200);
}


const MOTIVO_VOCI = 'Porte REI: il cliente ha un listino concorrente';
async function apriFinestraSconto(r, sel) {
  await r.page.waitForSelector(sel + ' button', { timeout: 10000 });
  await r.page.click(sel + ' button');
  await attendi(600);
  await attendiQuiete(r.stato, 600);
}

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const SENZA = CONF.SCONTO_VOCE_SENZA_SQL === '1';
  const c309 = psql("select to_regprocedure('public.applica_sconto_preventivo_voci(uuid,numeric,jsonb,text)') is not null");
  if (!SENZA && c309 !== 't') fermati('sql/309 non eseguito nel database locale');
  if (SENZA && c309 === 't') fermati('SCONTO_VOCE_SENZA_SQL=1 ma sql/309 c\'è: eseguire prima il ROLLBACK di sql/309');

  const riga = psql("select c.id || '|' || c.rappresentante_id from public.clienti c join public.utenti u on u.id = c.rappresentante_id and u.ruolo = 'rappresentante' and u.attivo order by c.ragione_sociale limit 1");
  if (!riga) fermati('serve un cliente con un rappresentante attivo');
  const [clienteId, rapId] = riga.split('|');
  const comId = psql("select id from public.utenti where ruolo = 'commerciale' and attivo order by nome, id limit 1");
  const progettoId = psql("insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato) values (" +
    q(clienteId) + ", " + q(rapId) + ", " + q(ETICHETTA) + ", 'porte_rei', 'Prova dello sconto per voce', 'in_preventivazione') returning id").split('\n')[0];
  const preventivoId = psql("insert into public.preventivi (cliente_id, commerciale_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note, inviato_a_rappresentante_il, preventivo_cliente_pdf_path, preventivo_cliente_pdf_nome, preventivo_cliente_pdf_generato_il) values (" +
    q(clienteId) + ", " + q(comId) + ", " + q(progettoId) + ", 'inviato_a_rappresentante', 10000, 22, " + q(ETICHETTA) + ", now() - interval '1 hour', 'x/cliente/vecchio.pdf', 'vecchio.pdf', now() - interval '1 hour') returning id").split('\n')[0];
  psql("insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento) values (" +
    q(preventivoId) + ", 'materiale', 'Porta REI 60 90x210', 'pz', 4, 600, 1000, 1), (" + q(preventivoId) + ", 'manodopera', 'Posa in opera', 'pz', 1, 3000, 6000, 2)");
  const voceA = psql('select id from public.preventivi_voci where preventivo_id = ' + q(preventivoId) + ' and ordinamento = 1');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const rap = BACK.perId[rapId];
  const com = BACK.perId[comId];
  const seg = utenti.find(u => u.ruolo === 'segreteria');
  const tit = utenti.find(u => u.ruolo === 'titolare');

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const bozzaExtra = [];
  const statoDb = () => psql('select coalesce(sconto_perc, 0) || \'|\' || totale_imponibile from public.preventivi where id = ' + q(preventivoId));
  try {
    const r = await apriSito(browser, url); sessioni.push(r);
    await r.page.setViewport({ width: 390, height: 844 });
    await login(r, rap);
    await apriMieiPreventivi(r);
    const sel = '.sconto-rapp[data-preventivo="' + preventivoId + '"]';

    if (SENZA) {
      await apriFinestraSconto(r, sel);
      const vociVisibili = await r.page.evaluate(() => { const b = document.getElementById('scr-voci'); return !!(b && b.style.display !== 'none' && b.innerHTML.trim()); });
      const etichetta = await r.page.evaluate(() => document.getElementById('scr-perc').closest('.f').querySelector('label').textContent);
      if (vociVisibili) KO('senza sql/309 la finestra mostra l\'elenco delle voci');
      if (!/Sconto in %/.test(etichetta)) KO('senza sql/309 l\'etichetta è cambiata: ' + etichetta);
      await r.page.type('#scr-perc', '1,5');
      const ant = await r.page.$eval('#scr-anteprima', e => e.textContent);
      if (!/9\.?850,00/.test(ant)) KO('senza sql/309 anteprima 1,5% sbagliata: ' + ant);
      await r.page.screenshot({ path: path.join(CARTELLA_OUT, '0-senza-sql-390.png') });
      const prima = pdfScaricati();
      await r.page.click('#scr-salva');
      await attendiQuiete(r.stato, 2500);
      const pdf0 = await attendiPdfNuovo(prima);
      const db0 = statoDb();
      if (!/^1\.50?\|9850(\.00)?$/.test(db0)) KO('senza sql/309: nel database ' + db0 + ' (atteso 1,5% e 9.850)');
      const t0 = pdf0 ? fs.readFileSync(pdf0, 'latin1') : '';
      if (!pdf0 || !/Sconto 1,5%/.test(t0) || /Prezzo scontato/.test(t0)) KO('senza sql/309: PDF diverso da prima');
      if (!fallimenti.length) righe.push('Senza sql/309: finestra di prima (nessuna voce), 1,5% → 9.850 €, PDF come prima');
    } else {
      // 1. voci 5% e 1%, poi 2% sul totale
      await apriFinestraSconto(r, sel);
      const nVoci = await r.page.$$eval('.scr-voce-perc', x => x.length);
      if (nVoci !== 2) KO('1: nella finestra ' + nVoci + ' voci (attese 2)');
      const testoVoci = await r.page.$eval('#scr-voci', e => e.textContent);
      if (/(^|[^\d.,])600,00|(^|[^\d.,])3\.?000,00/.test(testoVoci)) KO('1: nella finestra compare un costo: ' + testoVoci.replace(/\s+/g, ' ').slice(0, 200));
      await r.page.type('#scr-voce-0', '5');
      await r.page.type('#scr-voce-1', '1');
      const ant1 = await r.page.$eval('#scr-anteprima', e => e.textContent);
      const spento1 = await r.page.$eval('#scr-salva', e => e.disabled);
      const etich1 = await r.page.$eval('#scr-motivo-etichetta', e => e.textContent);
      if (!/9\.?740,00/.test(ant1) || !/260,00/.test(ant1)) KO('1: anteprima delle voci sbagliata: ' + ant1);
      if (!spento1 || !/obbligatoria/.test(etich1)) KO('1: voce al 5% senza motivazione: bottone non spento o etichetta senza "obbligatoria"');
      const dopoA = await r.page.$eval('#scr-voce-dopo-0', e => e.textContent);
      if (!/3\.?800,00/.test(dopoA)) KO('1: prezzo scontato della voce A: ' + dopoA);
      await r.page.screenshot({ path: path.join(CARTELLA_OUT, '1-voci-senza-motivazione-390.png') });
      await r.page.type('#scr-motivo', MOTIVO_VOCI);
      await r.page.type('#scr-perc', '2');
      const ant2 = await r.page.$eval('#scr-anteprima', e => e.textContent);
      const spento2 = await r.page.$eval('#scr-salva', e => e.disabled);
      if (spento2 || !/9\.?545,20/.test(ant2) || !/2%/.test(ant2)) KO('1: con motivazione e 2% sul totale: ' + ant2 + ' spento=' + spento2);
      await r.page.screenshot({ path: path.join(CARTELLA_OUT, '2-voci-e-totale-390.png'), fullPage: true });
      const larga = await r.page.evaluate(() => document.documentElement.scrollWidth);
      if (larga > 392) KO('1: a 390 px la pagina scorre in orizzontale (' + larga + ' px)');
      const prima = pdfScaricati();
      await r.page.click('#scr-salva');
      await attendiQuiete(r.stato, 2500);
      const pdf1 = await attendiPdfNuovo(prima);
      const db1 = statoDb();
      if (!/^2(\.0+)?\|9545\.20$/.test(db1)) KO('1: nel database ' + db1 + ' (atteso 2% e 9.545,20)');
      const vociDb = psql('select string_agg(sconto_perc::text, \',\' order by ordinamento) from public.preventivi_voci where preventivo_id = ' + q(preventivoId));
      if (!/^5(\.00)?,1(\.00)?$/.test(vociDb)) KO('1: sconti delle voci nel database ' + vociDb + ' (attesi 5 e 1)');
      const t1 = pdf1 ? fs.readFileSync(pdf1, 'latin1') : '';
      if (!pdf1) KO('1: PDF non rifatto');
      else {
        // (l'intestazione "Prezzo scontato" va su due righe; 4 cifre senza punto)
        [/\(Sconto\)/, /\(Prezzo\)/, /\(scontato\)/, /\(5%\)/, /\(1%\)/, /3\.?800,00/, /5\.?940,00/, /Sconti sulle voci: - 260,00/,
         /Sconto 2% sul totale/, /Imponibile scontato: 9\.?545,20/].forEach(function(x) {
          if (!x.test(t1)) KO('1: nel PDF manca ' + x);
        });
        if (/concorrente/.test(t1)) KO('1: la motivazione è nel PDF del cliente');
      }
      const pdfDb = psql('select (preventivo_cliente_pdf_generato_il >= sconto_il)::text from public.preventivi where id = ' + q(preventivoId));
      if (pdfDb !== 'true') KO('1: PDF non registrato dopo lo sconto');
      if (pdf1) fs.copyFileSync(pdf1, path.join(CARTELLA_OUT, 'pdf-sconto-per-voce.pdf'));
      await apriMieiPreventivi(r);
      const riq = await r.page.$eval(sel, e => e.textContent.replace(/\s+/g, ' '));
      if (!/sulle voci/.test(riq) || !/9\.?545,20/.test(riq) || !/La tua motivazione/.test(riq)) KO('1: riquadro dopo lo sconto: ' + riq.slice(0, 200));
      await r.page.screenshot({ path: path.join(CARTELLA_OUT, '3-dopo-sconto-390.png') });
      if (!fallimenti.length) righe.push('1. rappresentante a 390 px: voci 5% e 1% (motivazione richiesta), poi 2% sul totale → 9.545,20 €; PDF con Sconto / Prezzo scontato, "Sconti sulle voci", "Sconto 2% sul totale", senza motivazione');

      // 2. Console di Acquisti e segreteria
      for (const u of [com, seg]) {
        let rifiutato = '';
        try { await rest('/rpc/applica_sconto_preventivo_voci', tokenDi(u), { metodo: 'POST', corpo: { p_preventivo: preventivoId, p_sconto: 10, p_sconti_voci: [{ id: voceA, sconto: 50 }], p_motivazione: 'console' } }); }
        catch (e) { rifiutato = e.message; }
        if (!/42501/.test(rifiutato) && !/non consentita/.test(rifiutato)) KO('2: ' + u.ruolo + ': RPC non rifiutata con 42501: ' + (rifiutato || 'accettata'));
        let diretto = '';
        try { await rest('/preventivi_voci?id=eq.' + voceA, tokenDi(u), { metodo: 'PATCH', corpo: { sconto_perc: 50 }, headers: { Prefer: 'return=representation' } }); }
        catch (e) { diretto = e.message; }
        const dopo = psql('select sconto_perc from public.preventivi_voci where id = ' + q(voceA));
        if (!/^5(\.00)?$/.test(dopo)) KO('2: ' + u.ruolo + ' ha cambiato lo sconto della voce: ' + dopo);
        if (u === com && !/42501/.test(diretto)) KO('2: Acquisti: update diretto non rifiutato con 42501: ' + (diretto || 'accettato'));
        const mot = await rest('/preventivi_sconti?select=motivazione&preventivo_id=eq.' + preventivoId, tokenDi(u));
        if (mot.length) KO('2: ' + u.ruolo + ' legge la motivazione');
        righe.push('2. ' + u.ruolo + ' dalla console: RPC rifiutata (' + (rifiutato.match(/4\d\d/) || [''])[0] + ' 42501), update diretto ' + (diretto ? 'rifiutato' : 'senza effetto (RLS)') + ', motivazione illeggibile');
      }
      if (!/^2(\.0+)?\|9545\.20$/.test(statoDb())) KO('2: lo sconto è cambiato dopo le prove da console: ' + statoDb());

      // 3. Scheda del preventivo: titolare con la motivazione, Acquisti senza
      for (const [u, deve] of [[tit, true], [com, false]]) {
        const s = await apriSito(browser, url); sessioni.push(s);
        await login(s, u);
        await s.page.evaluate(async id => { await openPreventivoDetail(id); }, preventivoId);
        await attendiQuiete(s.stato, 1500);
        const box = await s.page.evaluate(() => (document.getElementById('pvd-sconto') || {}).textContent || '');
        const b = box.replace(/\s+/g, ' ');
        if (!/sulle voci/.test(b) || !/Porta REI 60/.test(b) || !/9\.?545,20/.test(b)) KO('3: ' + u.ruolo + ': riquadro dello sconto incompleto: ' + b.slice(0, 240));
        if (deve !== /concorrente/.test(b)) KO('3: ' + u.ruolo + (deve ? ' non legge' : ' legge') + ' la motivazione nella scheda');
        if (u === com) {
          await s.page.evaluate(async () => { if (typeof renderCostiPreventivo === 'function') await renderCostiPreventivo(); });
          await attendiQuiete(s.stato, 800);
          const ed = await s.page.evaluate(() => (document.getElementById('pvd-costi-content') || {}).textContent || '');
          if (!/Sconto del rappresentante su questa voce/.test(ed)) KO('3: nell\'editor di Acquisti manca la riga dello sconto della voce');
        }
        await s.page.screenshot({ path: path.join(CARTELLA_OUT, '4-scheda-' + u.ruolo + '.png'), fullPage: true });
        await chiudi(s);
      }
      righe.push('3. scheda del preventivo: il titolare legge voci scontate, totali e motivazione; Acquisti voci scontate e totali (e la riga nell\'editor), senza motivazione');

      // 4. Sconto di Acquisti per voce
      const bozzaId = psql("insert into public.preventivi (cliente_id, commerciale_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note) values (" +
        q(clienteId) + ", " + q(comId) + ", " + q(progettoId) + ", 'bozza', 1500, 22, " + q(ETICHETTA) + ") returning id").split('\n')[0];
      bozzaExtra.push(bozzaId);
      psql("insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento) values (" +
        q(bozzaId) + ", 'materiale', 'Rilevatore di fumo', 'pz', 10, 40, 100, 0), (" + q(bozzaId) + ", 'manodopera', 'Collaudo', 'pz', 1, 200, 500, 1)");
      const sa = await apriSito(browser, url); sessioni.push(sa);
      await login(sa, com);
      async function scontoAcquisti(id, indice, valore) {
        await sa.page.evaluate(async id => { await openPreventivoDetail(id); await renderCostiPreventivo(); }, id);
        await attendiQuiete(sa.stato, 1200);
        await sa.page.waitForSelector('#pvv-sconto-acquisti-' + indice, { timeout: 8000 });
        await sa.page.evaluate((i, x) => {
          const el = ge('pvv-sconto-acquisti-' + i);
          el.value = x;
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }, indice, valore);
        const netto = await sa.page.$eval('#pvv-netto-' + indice, e => e.textContent);
        const ok = await sa.page.evaluate(async () => await salvaVociPreventivo());
        await attendiQuiete(sa.stato, 1200);
        return { netto, ok };
      }
      const b1 = await scontoAcquisti(bozzaId, 0, '10');
      if (!/90,00/.test(b1.netto)) KO('4: in bozza il prezzo al cliente mostrato non è 90: ' + b1.netto);
      const dbB = psql('select (select sconto_acquisti_perc from public.preventivi_voci where preventivo_id = ' + q(bozzaId) + ' and ordinamento = 0) || \'|\' || totale_imponibile from public.preventivi where id = ' + q(bozzaId));
      if (!/^10(\.00)?\|1400(\.00)?$/.test(dbB)) KO('4: in bozza nel database ' + dbB + ' (atteso 10% e 1.400)');
      await sa.page.screenshot({ path: path.join(CARTELLA_OUT, '5-acquisti-bozza.png'), fullPage: true });
      righe.push('4a. Acquisti in bozza: 10% sulla voce → prezzo al cliente 90 €, totale 1.400 € (' + dbB + ')');

      // dopo l'invio, sopra lo sconto del rappresentante (A 5%, B 1%, 2% sul totale)
      const prima4 = pdfScaricati();
      const b2 = await scontoAcquisti(preventivoId, 0, '10');
      const db4 = statoDb();
      if (!/^2(\.0+)?\|9172\.80$/.test(db4)) KO('4: dopo l\'invio: nel database ' + db4 + ' (atteso (9.600 − 180 − 60) × 0,98 = 9.172,80)');
      await sa.page.evaluate(async () => { await generaPreventivoClientePDF(); });
      await attendiQuiete(sa.stato, 2500);
      const pdf4 = await attendiPdfNuovo(prima4);
      const t4 = pdf4 ? fs.readFileSync(pdf4, 'latin1') : '';
      if (!pdf4) KO('4: PDF di Acquisti non fatto');
      else {
        if (/10%/.test(t4)) KO('4: il PDF del cliente dice lo sconto di Acquisti (10%)');
        [/\(5%\)/, /\(1%\)/, /\(Prezzo\)/, /\(scontato\)/, /Sconti sulle voci/, /\(900,00 /, /Imponibile scontato: 9\.?172,80/].forEach(function(x) {
          if (!x.test(t4)) KO('4: nel PDF di Acquisti manca ' + x);
        });
        if (/\(1\.?000,00 /.test(t4)) KO('4: nel PDF di Acquisti c\'è il prezzo pieno 1.000,00');
        fs.copyFileSync(pdf4, path.join(CARTELLA_OUT, 'pdf-acquisti-e-rappresentante.pdf'));
      }
      righe.push('4b. Acquisti dopo l\'invio: 10% sulla voce A sopra gli sconti del rappresentante → 9.172,80 €; PDF senza il 10%, con gli sconti del rappresentante (prezzo mostrato ' + b2.netto.replace(/\s+/g, ' ').slice(0, 40) + ')');

      // console: sconto sul totale di Acquisti rifiutato; segreteria e rappresentante senza effetto
      let totAcq = '';
      try { await rest('/preventivi?id=eq.' + preventivoId, tokenDi(com), { metodo: 'PATCH', corpo: { sconto_perc: 5 }, headers: { Prefer: 'return=representation' } }); }
      catch (e) { totAcq = e.message; }
      if (!/42501/.test(totAcq)) KO('4: Acquisti: sconto sul totale non rifiutato con 42501: ' + (totAcq || 'accettato'));
      for (const u of [seg, rap]) {
        try { await rest('/preventivi_voci?id=eq.' + voceA, tokenDi(u), { metodo: 'PATCH', corpo: { sconto_acquisti_perc: 50 }, headers: { Prefer: 'return=representation' } }); } catch (e) { /* rifiutato */ }
      }
      const saA = psql('select sconto_acquisti_perc from public.preventivi_voci where id = ' + q(voceA));
      if (!/^10(\.00)?$/.test(saA)) KO('4: segreteria o rappresentante hanno cambiato lo sconto di Acquisti: ' + saA);
      // dopo l'esito del cliente (qui "rifiutato", come l'accettazione per sql/25): rifiutato
      psql("update public.preventivi set stato = 'rifiutato', motivo_rifiuto = " + q(ETICHETTA) + " where id = " + q(preventivoId));
      let dopoEsito = '';
      try { await rest('/preventivi_voci?id=eq.' + voceA, tokenDi(com), { metodo: 'PATCH', corpo: { sconto_acquisti_perc: 30 }, headers: { Prefer: 'return=representation' } }); }
      catch (e) { dopoEsito = e.message; }
      if (!/42501/.test(dopoEsito)) KO('4: dopo l\'accettazione Acquisti non rifiutato con 42501: ' + (dopoEsito || 'accettato'));
      await sa.page.evaluate(async id => { await openPreventivoDetail(id); await renderCostiPreventivo(); }, preventivoId);
      await attendiQuiete(sa.stato, 1200);
      const spentoEsito = await sa.page.evaluate(() => { const e = document.getElementById('pvv-sconto-acquisti-0'); return e ? e.disabled : 'manca'; });
      if (spentoEsito !== true) KO('4: dopo l\'accettazione il campo dello sconto di Acquisti non è bloccato: ' + spentoEsito);
      righe.push('4c. console: sconto sul totale di Acquisti rifiutato (42501), segreteria e rappresentante senza effetto; dopo l\'esito del cliente Acquisti rifiutato (42501) e campo bloccato');
    }

    // 5. Quantità decimali: totale scritto al centesimo come il database
    {
      const pid = psql("insert into public.preventivi (cliente_id, commerciale_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note) values (" +
        q(clienteId) + ", " + q(comId) + ", " + q(progettoId) + ", 'bozza', 0, 22, " + q(ETICHETTA) + ") returning id").split('\n')[0];
      bozzaExtra.push(pid);
      psql("insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento) values (" +
        q(pid) + ", 'materiale', 'Sigillante intumescente', 'pz', 1.5, 20, 34.87, 0)");
      const s5 = await apriSito(browser, url); sessioni.push(s5);
      await login(s5, com);
      await s5.page.evaluate(async id => { await openPreventivoDetail(id); await renderCostiPreventivo(); await salvaVociPreventivo(); }, pid);
      await attendiQuiete(s5.stato, 1200);
      const tot5 = psql('select totale_imponibile from public.preventivi where id = ' + q(pid));
      if (tot5 !== '52.31') KO('5: 1,5 x 34,87: totale scritto ' + tot5 + ' (atteso 52,31 come il database)');
      psql("update public.preventivi set stato = 'inviato_a_rappresentante', inviato_a_rappresentante_il = now() where id = " + q(pid));
      let err5 = '';
      try { await rest('/rpc/applica_sconto_preventivo', tokenDi(rap), { metodo: 'POST', corpo: { p_preventivo: pid, p_sconto: 1, p_motivazione: null } }); }
      catch (e) { err5 = e.message; }
      if (err5) KO('5: sconto 1% su 52,31 rifiutato: ' + err5);
      const dopo5 = psql('select totale_imponibile from public.preventivi where id = ' + q(pid));
      if (!err5 && dopo5 !== '51.79') KO('5: 52,31 con l\'1% = ' + dopo5 + ' (atteso 51,79)');
      if (!fallimenti.length) righe.push('5. 1,5 x 34,87: il sito scrive 52,31 (come il database) e lo sconto dell\'1% passa (51,79)');
      if (!SENZA) {
        const pm = psql("insert into public.preventivi (cliente_id, commerciale_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note, inviato_a_titolare_il, preventivo_cliente_pdf_path) values (" +
          q(clienteId) + ", " + q(comId) + ", " + q(progettoId) + ", 'bozza', 1000, 22, " + q(ETICHETTA) + ", now(), 'x/cliente/m.pdf') returning id").split('\n')[0];
        bozzaExtra.push(pm);
        psql("insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento) values (" +
          q(pm) + ", 'nolo', 'Nolo piattaforma', 'pz', 10, 75, 100, 0)");
        const s6 = await apriSito(browser, url); sessioni.push(s6);
        await login(s6, tit);
        const prima6 = await s6.page.evaluate(async () => await preventiviConCategoriaSottoSoglia());
        psql('update public.preventivi_voci set sconto_acquisti_perc = 10 where preventivo_id = ' + q(pm));
        const dopo6 = await s6.page.evaluate(async () => await preventiviConCategoriaSottoSoglia());
        if (!Array.isArray(prima6) || prima6.includes(pm)) KO('5: margine 25% già in lista o errore: ' + JSON.stringify(prima6));
        if (!Array.isArray(dopo6) || !dopo6.includes(pm)) KO('5: con il 10% di Acquisti (margine 16,7%) il preventivo non è nella lista del titolare');
        else righe.push('5b. margine per categoria del titolare: 25% fuori dalla lista, con il 10% di Acquisti (16,7%) in lista');
      }
    }

    for (const s of sessioni) {
      if (s.stato.erroriJs.length) KO('errori JavaScript (' + s.stato.erroriJs.join(' | ') + ')');
      const rete = s.stato.rete.filter(x => !rpcAttivaMancante(x) && (x.status >= 500 || /does not exist|Could not find/i.test(x.msg)) &&
        !(SENZA && /sconto_per_voce_attivo/.test(x.dove + x.msg)) && !/elenco_clienti_presidi_tecnico/.test(x.dove));
      if (rete.length) KO('errori del database: ' + rete.map(x => x.metodo + ' ' + x.dove + ' ' + x.status + ' ' + x.msg).join(' | '));
      if (SENZA) {
        const altri = s.stato.rete.filter(x => x.status >= 400 && !rpcAttivaMancante(x) && !/sconto_per_voce_attivo|elenco_clienti_presidi_tecnico/.test(x.dove));
        if (altri.length) KO('senza sql/309 richieste in errore: ' + altri.map(x => x.metodo + ' ' + x.dove + ' ' + x.status + ' ' + x.msg).join(' | '));
      }
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const s of sessioni) { try { if (!s.chiuso) await s.contesto.close(); } catch (e) { /* già chiuso */ } }
    await browser.close();
    srv.close();
    try { STORAGE.pulisci(); } catch (e) { KO('pulizia di storage.objects: ' + e.message); }
    try {
      bozzaExtra.forEach(function(id) { psql('delete from public.preventivi where id = ' + q(id)); });
      psql("update public.preventivi set stato = 'bozza' where id = " + q(preventivoId));
      psql('delete from public.preventivi where id = ' + q(preventivoId));
      psql('delete from public.progetti_tecnici where id = ' + q(progettoId));
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(x => console.log(x));
  console.log('Schermate e PDF: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
