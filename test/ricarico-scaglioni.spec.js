#!/usr/bin/env node
// sql/92 - F16.1: prezzo a scaglioni progressivi sul costo totale, riserva
// imprevisti 3% e blocco del margine 29% dopo la provvigione (js/133, js/18c,
// js/18e). Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una
// COPIA: SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>).
//  1. Acquisti (commerciale): i quattro conti del "Fatto quando" con il
//     bottone "📈 Applica prezzi a scaglioni" e "💾 Salva":
//       1.500 € → costo con riserva 1.545,00, prezzo 2.626,50 (70%)
//       12.000 € con il 5% (due voci) → 19.222,00, margine 30,7%
//       20.000 € con il 5% → pavimento 31.212,12
//       6.000 € con il 10% (contratto di manutenzione) → pavimento 10.131,15
//  2. la riserva NON va nel PDF del cliente (PDF scaricato nella cartella dei
//     risultati, mai nei Download) e resta sul preventivo (budget squadra);
//  3. sotto il pavimento: "Genera PDF cliente" e "Invia" fermati (finestra
//     dello sblocco, richiesta al titolare); da console PDF, sblocco e RPC
//     rifiutati anche dal database;
//  4. il titolare: "Genera PDF cliente" → "🔓 Sblocca e continua" con il
//     motivo → PDF fatto; riquadro degli scaglioni in Impostazioni solo suo;
//     Acquisti non cambia scaglioni né riserva (console);
//  5. il rappresentante: sconto sotto il minimo rifiutato, riepilogo dei
//     costi rifiutato (console).
// Con RICARICO_SENZA_SQL=1 (dopo il ROLLBACK di sql/92): bottone "📈 Applica
// ricarico fornitura" come prima, nessun riquadro, PDF anche sotto il 29%,
// nessuna richiesta in errore (il sito guarda le regole lette al login).
// Alla fine si tolgono preventivi, contratto e progetto di prova.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node ricarico-scaglioni.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-ricarico-scaglioni');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/92';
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
const euroRe = s => new RegExp(s.replace('.', '\\.?').replace(',', ','));

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const SENZA = CONF.RICARICO_SENZA_SQL === '1';
  const c92 = psql("select to_regprocedure('public.riepilogo_prezzo_preventivo(uuid)') is not null");
  if (!SENZA && c92 !== 't') fermati('sql/92 non eseguito nel database di prova');
  if (SENZA && c92 === 't') fermati('RICARICO_SENZA_SQL=1 ma sql/92 c\'è: eseguire prima il ROLLBACK');

  const riga = psql("select c.id || '|' || c.rappresentante_id from public.clienti c join public.utenti u on u.id = c.rappresentante_id and u.ruolo = 'rappresentante' and u.attivo order by c.ragione_sociale limit 1");
  if (!riga) fermati('serve un cliente con un rappresentante attivo');
  const [clienteId, rapId] = riga.split('|');
  const comId = psql("select id from public.utenti where ruolo = 'commerciale' and attivo order by nome, id limit 1");
  const progettoId = psql("insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato) values (" +
    q(clienteId) + ", " + q(rapId) + ", " + q(ETICHETTA) + ", 'porte_rei', 'Prova del prezzo a scaglioni', 'in_preventivazione') returning id").split('\n')[0];
  const creati = [];
  function nuovoPreventivo(voci) {
    const id = psql("insert into public.preventivi (cliente_id, commerciale_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note) values (" +
      q(clienteId) + ", " + q(comId) + ", " + q(progettoId) + ", 'bozza', 0, 22, " + q(ETICHETTA) + ") returning id").split('\n')[0];
    creati.push(id);
    voci.forEach(function(v, i) {
      psql("insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento) values (" +
        q(id) + ", " + q(v[0]) + ", " + q(v[1]) + ", 'pz', 1, " + v[2] + ", 0, " + i + ")");
    });
    return id;
  }
  const pA = nuovoPreventivo([['materiale', 'Estintori a polvere 6 kg', 1500]]);
  const pB = nuovoPreventivo([['materiale', 'Porte REI 120', 8000], ['manodopera', 'Posa in opera porte REI', 4000]]);
  const pC = nuovoPreventivo([['materiale', 'Impianto di rivelazione fumi', 20000]]);
  const pD = nuovoPreventivo([['servizio', 'Manutenzione ordinaria presidi (contratto)', 6000]]);
  const contrattoId = psql("insert into public.clienti_periodicita (cliente_id, preventivo_id) values (" + q(clienteId) + ", " + q(pD) + ") returning id").split('\n')[0];
  const totDb = id => psql('select totale_imponibile from public.preventivi where id = ' + q(id));

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const rap = BACK.perId[rapId];
  const com = BACK.perId[comId];
  const tit = utenti.find(u => u.ruolo === 'titolare');

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  async function apriEditor(s, id) {
    await s.page.evaluate(async id => {
      await openPreventivoDetail(id); await renderCostiPreventivo();
      const tab = document.querySelector('.tab[onclick*="pvd-costi"]');
      if (tab && typeof stab === 'function') stab(tab, 'pvd-costi');
    }, id);
    await attendiQuiete(s.stato, 1200);
  }
  const testoBox = s => s.page.evaluate(() => ((document.getElementById('pvv-ricarico-scaglioni') || {}).textContent || '').replace(/\s+/g, ' '));
  const bottone = s => s.page.evaluate(() => ((document.querySelector('.pvv-bottone-ricarico') || {}).textContent || '').trim());
  try {
    const a = await apriSito(browser, url); sessioni.push(a);
    await login(a, com);

    if (SENZA) {
      await apriEditor(a, pA);
      const b = await bottone(a);
      const box = await testoBox(a);
      if (!/Applica ricarico fornitura \(70%\)/.test(b)) KO('senza sql/92: bottone diverso da prima: ' + b);
      if (box.trim()) KO('senza sql/92: c\'è il riquadro degli scaglioni: ' + box.slice(0, 100));
      await a.page.evaluate(() => document.querySelector('.pvv-bottone-ricarico').click());
      await attendi(400);
      await a.page.evaluate(async () => { await salvaVociPreventivo(); });
      await attendiQuiete(a.stato, 1200);
      if (Number(totDb(pA)) !== 2550) KO('senza sql/92: ricarico di prima 1.500 x 1,70 = 2.550, trovato ' + totDb(pA));
      // sotto il 29% il PDF esce come prima (nessun blocco)
      await a.page.evaluate(() => { aggiornaCampoVocePreventivo(0, 'prezzo_unitario', 1600); });
      const prima = pdfScaricati();
      await a.page.evaluate(async () => { await generaPreventivoClientePDF(); });
      await attendiQuiete(a.stato, 2500);
      const pdf = await attendiPdfNuovo(prima);
      const path0 = psql('select coalesce(preventivo_cliente_pdf_path, \'\') from public.preventivi where id = ' + q(pA));
      if (!pdf || !path0) KO('senza sql/92: PDF a margine basso non fatto (come prima doveva uscire)');
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '0-senza-sql-editor.png'), fullPage: true });
      if (!fallimenti.length) righe.push('Senza sql/92: bottone "Applica ricarico fornitura (70%)", nessun riquadro, 1.500 → 2.550 come prima, PDF anche a margine basso');
    } else {
      // 1. I quattro conti
      const casi = [
        { id: pA, nome: '1.500', costoRis: '1.545,00', prezzo: '2.626,50', tot: 2626.50, comanda: 'comandano gli scaglioni' },
        { id: pB, nome: '12.000 (5%)', costoRis: '12.360,00', prezzo: '19.222,00', tot: 19222, comanda: 'comandano gli scaglioni', margine: '30,7' },
        { id: pC, nome: '20.000 (5%)', costoRis: '20.600,00', prezzo: '31.212,12', tot: 31212.12, comanda: 'comanda il pavimento' },
        { id: pD, nome: '6.000 (10%)', costoRis: '6.180,00', prezzo: '10.131,15', tot: 10131.15, comanda: 'comanda il pavimento' }
      ];
      for (const c of casi) {
        await apriEditor(a, c.id);
        const box = await testoBox(a);
        const b = await bottone(a);
        if (!euroRe(c.costoRis).test(box)) KO('1: ' + c.nome + ': costo con la riserva non ' + c.costoRis + ': ' + box.slice(0, 300));
        if (!euroRe(c.prezzo).test(box) || box.indexOf(c.comanda) < 0) KO('1: ' + c.nome + ': prezzo proposto ' + c.prezzo + ' (' + c.comanda + ') non nel riquadro: ' + box.slice(0, 400));
        if (!/Applica prezzi a scaglioni/.test(b) || !euroRe(c.prezzo).test(b)) KO('1: ' + c.nome + ': bottone ' + b);
        await a.page.evaluate(() => document.querySelector('.pvv-bottone-ricarico').click());
        await attendi(400);
        await a.page.evaluate(async () => { await salvaVociPreventivo(); });
        await attendiQuiete(a.stato, 1500);
        const t = Number(totDb(c.id));
        if (Math.abs(t - c.tot) > 0.001) KO('1: ' + c.nome + ': totale salvato ' + t + ' (atteso ' + c.tot + ')');
        const box2 = await testoBox(a);
        if (c.margine && box2.indexOf(c.margine) < 0) KO('1: ' + c.nome + ': margine dopo la provvigione ' + c.margine + '% non mostrato: ' + box2.slice(-300));
        if (/🔒/.test(box2)) KO('1: ' + c.nome + ': al prezzo proposto risulta bloccato');
        await a.page.evaluate(() => { const b = document.getElementById('pvv-ricarico-scaglioni'); if (b) b.scrollIntoView(); });
        await a.page.screenshot({ path: path.join(CARTELLA_OUT, '1-acquisti-' + c.nome.replace(/[^0-9a-z]+/gi, '_') + '.png') });
        righe.push('1. ' + c.nome + ' → costo con riserva ' + c.costoRis + ', prezzo proposto ' + c.prezzo + ' (' + c.comanda + '), totale salvato ' + t);
      }
      const vociB = psql('select string_agg(prezzo_unitario::text, \',\' order by ordinamento) from public.preventivi_voci where preventivo_id = ' + q(pB));
      righe.push('1b. 12.000 su due voci (8.000 + 4.000): prezzi ' + vociB + ' (in proporzione al costo)');
      if (!/^12814\.6[67],6407\.3[34]$/.test(vociB)) KO('1b: ripartizione sulle voci ' + vociB);

      // 1c. Preventivo GIÀ FATTO prima di sql/92 (segno false come le righe
      // esistenti) sotto il 29%: solo informazione, il PDF esce come oggi
      const pOld = nuovoPreventivo([['materiale', 'Estintori CO2 5 kg (preventivo di prima)', 1000]]);
      psql('update public.preventivi_voci set prezzo_unitario = 1100 where preventivo_id = ' + q(pOld));
      psql('update public.preventivi set totale_imponibile = 1100, controllo_margine = false where id = ' + q(pOld));
      await apriEditor(a, pOld);
      const boxOld = await testoBox(a);
      if (!/prima delle nuove regole/.test(boxOld) || /🔒|Chiedi lo sblocco/.test(boxOld)) KO('1c: preventivo di prima: riquadro non solo informativo: ' + boxOld.slice(-300));
      const primaOld = pdfScaricati();
      await a.page.evaluate(async () => { await generaPreventivoClientePDF(); });
      await attendiQuiete(a.stato, 2500);
      const pdfOld = await attendiPdfNuovo(primaOld);
      const dbOld = psql('select coalesce(preventivo_cliente_pdf_path, \'\') || \'|\' || coalesce(riserva_imprevisti::text, \'\') || \'|\' || totale_imponibile from public.preventivi where id = ' + q(pOld));
      if (!pdfOld || !/\/cliente\/.+\|\|1100(\.00)?$/.test(dbOld)) KO('1c: preventivo di prima sotto il 29%: PDF non uscito come oggi o dati cambiati: ' + dbOld);
      await a.page.evaluate(() => { const b = document.getElementById('pvv-ricarico-scaglioni'); if (b) b.scrollIntoView(); });
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '1c-preventivo-di-prima.png') });
      if (!fallimenti.length) righe.push('1c. preventivo di prima (margine sotto il 29%): riquadro "solo informazione", PDF come oggi, prezzi e riserva non toccati');

      // 2. PDF del preventivo da 1.500: nessuna riserva; riserva scritta sul preventivo
      await apriEditor(a, pA);
      const prima2 = pdfScaricati();
      await a.page.evaluate(async () => { await generaPreventivoClientePDF(); });
      await attendiQuiete(a.stato, 2500);
      const pdf2 = await attendiPdfNuovo(prima2);
      const t2 = pdf2 ? fs.readFileSync(pdf2, 'latin1') : '';
      if (!pdf2) KO('2: PDF del preventivo da 1.500 non fatto');
      else {
        if (/riserva|imprevist|45,00|1\.?545/i.test(t2)) KO('2: nel PDF del cliente compare la riserva o il costo');
        if (!/2\.?626,50/.test(t2)) KO('2: nel PDF manca il prezzo 2.626,50');
        fs.copyFileSync(pdf2, path.join(CARTELLA_OUT, 'pdf-cliente-1500.pdf'));
      }
      const ris = psql('select coalesce(riserva_imprevisti::text, \'\') from public.preventivi where id = ' + q(pA));
      if (ris !== '45.00') KO('2: riserva imprevisti (budget della squadra) sul preventivo: ' + ris + ' (attesa 45,00)');
      righe.push('2. PDF del cliente a 2.626,50 senza riserva né costi; riserva 45,00 scritta sul preventivo (budget della squadra, F18.12)');

      // 3. Sotto il pavimento (B a 15.000): PDF e invio fermati
      await apriEditor(a, pB);
      await a.page.evaluate(() => { aggiornaCampoVocePreventivo(0, 'prezzo_unitario', 10000); aggiornaCampoVocePreventivo(1, 'prezzo_unitario', 5000); });
      const box3 = await testoBox(a);
      if (!/🔒/.test(box3) || !/12,6/.test(box3)) KO('3: a 15.000 il riquadro non dice bloccato al 12,6%: ' + box3.slice(-400));
      if (!/Chiedi lo sblocco al titolare/.test(box3)) KO('3: manca "Chiedi lo sblocco al titolare" per Acquisti');
      const avvisoRiga = await a.page.evaluate(() => document.querySelectorAll('.pvv-avviso-riga-scaglioni').length);
      if (avvisoRiga < 1) KO('3: nessun avviso giallo sulle righe sotto il 29%');
      const prima3 = pdfScaricati();
      await a.page.evaluate(async () => { await generaPreventivoClientePDF(); });
      await attendiQuiete(a.stato, 1500);
      const aperta = await a.page.evaluate(() => document.getElementById('m-sblocco-margine').classList.contains('on'));
      const titolo = await a.page.$eval('#sbm-titolo', e => e.textContent);
      const fino = await a.page.evaluate(() => getComputedStyle(document.getElementById('sbm-campo-fino')).display);
      const pdf3 = await attendiPdfNuovo(prima3, 2500);
      const path3 = psql('select coalesce(preventivo_cliente_pdf_path, \'\') from public.preventivi where id = ' + q(pB));
      if (!aperta || !/Chiedi lo sblocco/.test(titolo) || fino !== 'none') KO('3: finestra dello sblocco di Acquisti non aperta o sbagliata (' + titolo + ', campo margine ' + fino + ')');
      if (pdf3 || path3) KO('3: sotto il minimo il PDF è uscito');
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '3-acquisti-bloccato.png') });
      await a.page.type('#sbm-motivo', 'Cliente storico, la concorrenza è a 15.000');
      await a.page.click('#sbm-conferma');
      await attendiQuiete(a.stato, 1200);
      const avv = psql("select count(*) from public.avvisi where tipo = 'sblocco_margine' and rif_id = " + q(pB));
      if (avv !== '1') KO('3: richiesta di sblocco al titolare non creata (avvisi ' + avv + ')');
      // un PDF di prima (fatto quando il margine andava bene): l'invio deve fermarsi lo stesso
      psql('update public.preventivi set preventivo_cliente_pdf_path = ' + q(pB + '/cliente/vecchio.pdf') + ' where id = ' + q(pB));
      await a.page.evaluate(async () => { closeM('m-sblocco-margine'); await inviaPdfClienteATitolareERappresentante(); });
      await attendiQuiete(a.stato, 1200);
      const aperta2 = await a.page.evaluate(() => document.getElementById('m-sblocco-margine').classList.contains('on'));
      const inv3 = psql('select coalesce(inviato_a_rappresentante_il::text, \'\') from public.preventivi where id = ' + q(pB));
      if (!aperta2 || inv3) KO('3: l\'invio sotto il minimo non è stato fermato');
      await a.page.evaluate(() => closeM('m-sblocco-margine'));
      // console di Acquisti
      const errori = {};
      for (const [chi, corpo] of [['pdf', { preventivo_cliente_pdf_path: pB + '/cliente/console.pdf' }], ['invio', { stato: 'inviato_a_rappresentante', inviato_a_rappresentante_il: new Date().toISOString() }], ['sblocco', { margine_sblocco_fino_a: 10, margine_sblocco_motivo: 'da console', margine_sblocco_il: new Date().toISOString() }]]) {
        try { await rest('/preventivi?id=eq.' + pB, tokenDi(com), { metodo: 'PATCH', corpo: corpo, headers: { Prefer: 'return=representation' } }); errori[chi] = ''; }
        catch (e) { errori[chi] = e.message; }
      }
      if (!/sotto il minimo/.test(errori.pdf)) KO('3: console di Acquisti: PDF non rifiutato: ' + (errori.pdf || 'accettato'));
      if (!/sotto il minimo/.test(errori.invio)) KO('3: console di Acquisti: invio non rifiutato: ' + (errori.invio || 'accettato'));
      if (!/42501/.test(errori.sblocco)) KO('3: console di Acquisti: sblocco a mano non rifiutato con 42501: ' + (errori.sblocco || 'accettato'));
      let errRpc = '';
      try { await rest('/rpc/sblocca_margine_preventivo', tokenDi(com), { metodo: 'POST', corpo: { p_preventivo: pB, p_fino_a: 10, p_motivo: 'da console' } }); } catch (e) { errRpc = e.message; }
      if (!/42501|solo il titolare/.test(errRpc)) KO('3: console di Acquisti: RPC dello sblocco non rifiutata: ' + (errRpc || 'accettata'));
      // scaglioni e riserva: Acquisti non li cambia
      try { await rest('/impostazioni?id=eq.1', tokenDi(com), { metodo: 'PATCH', corpo: { ricarico_scaglioni: [{ fino_a: null, ricarico: 5 }] }, headers: { Prefer: 'return=representation' } }); } catch (e) { /* rifiutato */ }
      const sc = psql("select ricarico_scaglioni::text from public.impostazioni where id = 1");
      if (!/"ricarico": 70/.test(sc)) KO('3: Acquisti ha cambiato gli scaglioni: ' + sc);
      let errReg = '';
      try { await rest('/rpc/salva_regola', tokenDi(com), { metodo: 'POST', corpo: { p_chiave: 'riserva_imprevisti_perc', p_valore: 0, p_nota: 'console' } }); } catch (e) { errReg = e.message; }
      if (!errReg) KO('3: Acquisti ha cambiato la riserva imprevisti');
      const impCom = await a.page.evaluate(async () => { gotoPage('impostazioni'); await new Promise(r => setTimeout(r, 1500)); const c = document.getElementById('si-ricarico-card'); return c ? getComputedStyle(c).display : 'assente'; });
      if (impCom !== 'none' && impCom !== 'assente') KO('3: Acquisti vede il riquadro degli scaglioni in Impostazioni');
      if (!fallimenti.length) righe.push('3. a 15.000 (margine 12,6%): riquadro 🔒, avviso sulle righe, Genera PDF e Invia fermati con la finestra, richiesta al titolare (avviso), console: PDF/invio rifiutati "sotto il minimo", sblocco 42501, scaglioni e riserva invariati');
      await chiudi(a);

      // 4. Titolare: Genera PDF → Sblocca e continua
      const t = await apriSito(browser, url); sessioni.push(t);
      await login(t, tit);
      await apriEditor(t, pB);
      const boxT = await testoBox(t);
      if (!/Sblocca il margine/.test(boxT) || !/12,6/.test(boxT)) KO('4: il titolare non vede "Sblocca il margine" al 12,6%: ' + boxT.slice(-300));
      const prima4 = pdfScaricati();
      await t.page.evaluate(async () => { generaPreventivoClientePDF(); });
      await attendiQuiete(t.stato, 1500);
      const tit4 = await t.page.$eval('#sbm-titolo', e => e.textContent);
      const bott4 = await t.page.$eval('#sbm-conferma', e => e.textContent);
      if (!/Sblocco del margine/.test(tit4) || !/Sblocca e continua/.test(bott4)) KO('4: finestra del titolare sbagliata: ' + tit4 + ' / ' + bott4);
      await t.page.click('#sbm-conferma');
      await attendi(500);
      const ancoraAperta = await t.page.evaluate(() => document.getElementById('m-sblocco-margine').classList.contains('on'));
      if (!ancoraAperta) KO('4: senza motivo lo sblocco è partito');
      await t.page.type('#sbm-motivo', 'Cliente storico, tre sedi in arrivo');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '4-titolare-sblocco.png') });
      await t.page.click('#sbm-conferma');
      await attendiQuiete(t.stato, 3000);
      const pdf4 = await attendiPdfNuovo(prima4);
      const db4 = psql('select margine_sblocco_fino_a || \'|\' || coalesce(preventivo_cliente_pdf_path, \'\') || \'|\' || margine_sblocco_motivo from public.preventivi where id = ' + q(pB));
      if (!pdf4 || /vecchio\.pdf/.test(db4) || !/^12\.6\d?\|.+\/cliente\/.+\|Cliente storico/.test(db4)) KO('4: dopo lo sblocco PDF non fatto o sblocco non scritto: ' + db4);
      const boxT2 = await testoBox(t);
      if (!/Sblocco del titolare/.test(boxT2) || !/tre sedi/.test(boxT2)) KO('4: il riquadro non mostra lo sblocco con il motivo');
      await t.page.evaluate(() => { const b = document.getElementById('pvv-ricarico-scaglioni'); if (b) b.scrollIntoView(); });
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '4-titolare-sbloccato.png') });
      const impT = await t.page.evaluate(async () => { gotoPage('impostazioni'); await loadImp(); await new Promise(r => setTimeout(r, 1500)); const c = document.getElementById('si-ricarico-card'); return { d: getComputedStyle(c).display, t: c.textContent.replace(/\s+/g, ' ') }; });
      if (impT.d === 'none' || !/57,6%/.test(impT.t)) KO('4: Impostazioni del titolare: riquadro degli scaglioni assente o esempi sbagliati: ' + impT.t.slice(0, 300));
      await t.page.evaluate(() => document.getElementById('si-ricarico-card').scrollIntoView());
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '4-titolare-impostazioni.png') });
      if (!fallimenti.length) righe.push('4. titolare: Genera PDF → "🔓 Sblocca e continua" (senza motivo non parte) → sblocco al 12,6% con il motivo e PDF fatto; Impostazioni con gli scaglioni (ricarico medio 57,6% a 10.300)');

      // 5. Rappresentante (console)
      psql("update public.preventivi set stato = 'inviato_a_rappresentante', inviato_a_rappresentante_il = now(), preventivo_cliente_pdf_path = " + q(pC + '/cliente/p.pdf') + " where id = " + q(pC));
      let err5 = '', err5b = '';
      try { await rest('/rpc/applica_sconto_preventivo', tokenDi(rap), { metodo: 'POST', corpo: { p_preventivo: pC, p_sconto: 1, p_motivazione: null } }); } catch (e) { err5 = e.message; }
      try { await rest('/rpc/riepilogo_prezzo_preventivo', tokenDi(rap), { metodo: 'POST', corpo: { p_preventivo: pC } }); } catch (e) { err5b = e.message; }
      if (!/serve lo sblocco del titolare/.test(err5)) KO('5: rappresentante: sconto dell\'1% al pavimento non rifiutato: ' + (err5 || 'accettato'));
      if (/margine del \d/i.test(err5)) KO('5: al rappresentante il messaggio dice il margine');
      if (!/42501|solo Acquisti/.test(err5b)) KO('5: rappresentante: riepilogo dei costi non rifiutato: ' + (err5b || 'letto'));
      if (!fallimenti.length) righe.push('5. rappresentante: sconto dell\'1% al pavimento rifiutato ("serve lo sblocco del titolare", senza numeri), riepilogo dei costi 42501');
    }

    for (const s of sessioni) {
      if (s.stato.erroriJs.length) KO('errori JavaScript (' + s.stato.erroriJs.join(' | ') + ')');
      const rete = s.stato.rete.filter(x => (x.status >= 500 || /does not exist|Could not find/i.test(x.msg)) &&
        !(SENZA && /parametri_ricarico_scaglioni|riepilogo_prezzo_preventivo/.test(x.dove + x.msg)) && !/elenco_clienti_presidi_tecnico/.test(x.dove));
      if (rete.length) KO('errori del database: ' + rete.map(x => x.metodo + ' ' + x.dove + ' ' + x.status + ' ' + x.msg).join(' | '));
      if (SENZA) {
        const altri = s.stato.rete.filter(x => x.status >= 400 && !/elenco_clienti_presidi_tecnico/.test(x.dove));
        if (altri.length) KO('senza sql/92 richieste in errore: ' + altri.map(x => x.metodo + ' ' + x.dove + ' ' + x.status + ' ' + x.msg).join(' | '));
      }
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const s of sessioni) { try { if (!s.chiuso) await s.contesto.close(); } catch (e) { /* già chiuso */ } }
    await browser.close();
    srv.close();
    try {
      psql("delete from public.avvisi where rif_id in (" + creati.map(q).join(',') + ")");
      psql('delete from public.clienti_periodicita where id = ' + q(contrattoId));
      creati.forEach(function(id) {
        psql("update public.preventivi set stato = 'bozza' where id = " + q(id));
        psql('delete from public.preventivi where id = ' + q(id));
      });
      psql('delete from public.progetti_tecnici where id = ' + q(progettoId));
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(x => console.log(x));
  console.log('Schermate e PDF: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
