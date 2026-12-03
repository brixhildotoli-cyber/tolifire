#!/usr/bin/env node
// sql/104 - F16.18: rese delle lavorazioni e giorni uomo del preventivo
// (js/137, agganci in js/18c, js/18e, js/35, js/10). Chrome headless con
// puppeteer-core, SOLO DATABASE LOCALE (una COPIA: SMOKE_REST_URL di un
// PostgREST sulla copia e SMOKE_DB_NAME=<copia>).
//  1. capo tecnico: finestra "📏 Rese e fattori": aggiunge la resa delle
//     porte REI (3 pz al giorno con 2 persone, fonte stima del capo
//     tecnico) e il fattore altezza x 1,2; da console non legge i giorni
//     del preventivo (costi) e non li salva (rifiuto del database).
//  2. Acquisti (commerciale): editor del preventivo con 6 porte: riquadro
//     "👷 Giorni squadra e manodopera" con l'avviso giallo; "👷 Calcola
//     dalle rese": resa proposta da sola, 2 gg x 2 persone = 4 giorni uomo,
//     voce proposta 4 x costo_operaio_giorno; resa provvisoria della vernice
//     con la fonte; correzione senza motivo rifiutata dal sito; salva senza
//     tempi di consegna: avviso all'invio (Annulla = nessun invio, OK =
//     prosegue: mai blocco); "➕ Salva e aggiungi la voce": voce NUOVA di
//     manodopera, le voci di prima identiche nel database; 390 px.
//  3. capo tecnico: commessa del preventivo, "Lavorazioni e ore stimate":
//     proposta "dalla resa" con 4 x ore della giornata, nulla salvato da
//     solo; titolare: Impostazioni > "📏 Rese e giorni uomo", conferma la
//     resa provvisoria.
//  4. ruolo non ammesso (tecnico e rappresentante da console): rese non
//     lette, insert rifiutato, salva_giorni_uomo_preventivo rifiutata.
// Con RESE_SENZA_SQL=1 (dopo il ROLLBACK di sql/104): niente riquadro,
// bottoni, avviso, card; nessuna richiesta in errore.
// Alla fine i dati di prova si tolgono.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node rese-giorni-uomo.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-rese-giorni-uomo');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.18';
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

// ── Prova F16.18 ───────────────────────────────────────────────────────
const SENZA_SQL = CONF.RESE_SENZA_SQL === '1';
const NOTA = 'PROVA F16.18';

async function scrivi(s, id, valore) {
  await s.page.evaluate((i, x) => { const el = ge(i); el.value = x; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, id, valore);
  await attendi(150);
}
async function apriEditor(s, id) {
  await s.page.evaluate(async id => {
    await openPreventivoDetail(id); await renderCostiPreventivo();
    const tab = document.querySelector('.tab[onclick*="pvd-costi"]');
    if (tab && typeof stab === 'function') stab(tab, 'pvd-costi');
  }, id);
  await attendiQuiete(s.stato, 1200);
}
const testo = (s, id) => s.page.evaluate(i => { const b = ge(i); return b ? b.innerText.replace(/\s+/g, ' ') : ''; }, id);
async function toastDopo(s, fn) {
  await s.page.evaluate(() => { ge('toast').textContent = ''; });
  await fn();
  await s.page.waitForFunction(() => ge('toast').textContent.trim() !== '', { timeout: 15000 }).catch(() => {});
  await attendiQuiete(s.stato, 700);
  return s.page.evaluate(() => ge('toast').textContent + ' [' + ge('toast').className + ']');
}

// Solo le richieste di questa task contano (le altre letture della pagina
// sono quelle di sempre, uguali con e senza sql/104).
const miaRichiesta = x => /^\/rese\b|fattori_resa|giorni_uomo/.test(x.dove);

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const con104 = psql("select count(*) from public.regole where chiave = 'giorni_uomo_arrotondamento'") === '1';
  if (SENZA_SQL && con104) fermati('RESE_SENZA_SQL=1 ma sql/104 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con104) fermati('sql/104 non eseguito nel database di prova (o RESE_SENZA_SQL=1)');
  const costoGiorno = Number(psql("select valore from public.regole where chiave = 'costo_operaio_giorno'"));
  const oreGiornata = Number(psql("select coalesce((select valore from public.regole where chiave = 'giornata_prezzo_ore'), 8)"));

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), ct = primo('capo_tecnico'), tec = primo('tecnico'), rap = primo('rappresentante');

  // dati di prova: preventivo di Acquisti con 6 porte e 6 maniglioni, commessa collegata
  const pulisci = () => {
    psql(`delete from public.commesse where anno = 2099 and numero = 9918`);
    psql(`delete from public.preventivi where note = '${NOTA}'`);
    if (con104) {
      psql(`delete from public.rese where fonte_nota = '${NOTA}'`);
      psql(`delete from public.fattori_resa where descrizione like '%${NOTA}%'`);
    }
  };
  pulisci();
  const cli = psql('select id from public.clienti order by ragione_sociale limit 1');
  const prev = psql(`insert into public.preventivi (cliente_id, commerciale_id, stato, totale_imponibile, iva_perc, note) values ('${cli}', '${com.id}', 'bozza', 4440, 22, '${NOTA}') returning id`).split('\n')[0];
  psql(`insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento) values
        ('${prev}', 'materiale', 'Porta REI 60 a una anta 900x2100', 'pz', 6, 350, 600, 0),
        ('${prev}', 'materiale', 'Maniglione antipanico', 'pz', 6, 80, 140, 1)`);
  const comm = psql(`insert into public.commesse (anno, numero, cliente_id, preventivo_id) values (2099, 9918, '${cli}', '${prev}') returning id`).split('\n')[0];
  const vociPrima = () => psql(`select md5(string_agg(id::text || descrizione || quantita || costo_unitario || prezzo_unitario, '|' order by id)) from public.preventivi_voci where preventivo_id = '${prev}' and categoria <> 'manodopera'`);
  const impronta0 = vociPrima();

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    // ── 1. capo tecnico: rese e fattori ─────────────────────────────────
    const c = await apriSito(browser, url); sessioni.push(c);
    await login(c, ct);
    const prontoC = await c.page.evaluate(() => reseGiorniUomoPronte());
    if (prontoC !== !SENZA_SQL) KO('1: reseGiorniUomoPronte() = ' + prontoC);
    if (!SENZA_SQL) {
      await c.page.evaluate(() => apriReseFattori());
      await attendiQuiete(c.stato, 800);
      await c.page.evaluate(() => apriFormResa(null, false));
      await scrivi(c, 'rsf-lav', 'porte_rei'); await scrivi(c, 'rsf-um', 'pz'); await scrivi(c, 'rsf-qg', '3'); await scrivi(c, 'rsf-pers', '2');
      await scrivi(c, 'rsf-fonte', 'capo_tecnico'); await scrivi(c, 'rsf-nota', NOTA);
      const msg = await toastDopo(c, () => c.page.click('#rsf-salva'));
      const r = psql(`select quantita_giorno || '/' || persone || '/' || fonte || '/' || provvisoria || '/' || versione from public.rese where fonte_nota = '${NOTA}' and lavorazione_codice = 'porte_rei'`);
      if (!/Resa salvata/.test(msg) || r !== '3.00/2/capo_tecnico/false/1') KO('1: resa delle porte: ' + msg + ' ' + r);
      else righe.push('1. capo tecnico: resa porte REI salvata dalla finestra (' + r + ')');
      await c.page.evaluate(() => apriFormFattore(null));
      await scrivi(c, 'rff-cond', 'altezza'); await scrivi(c, 'rff-molt', '1,2'); await scrivi(c, 'rff-desc', 'Oltre 3 m ' + 'PROVA F16.18');
      const msgF = await toastDopo(c, () => c.page.click('#rff-salva'));
      const f = psql(`select condizione || '/' || moltiplicatore from public.fattori_resa where descrizione like '%${NOTA}%'`);
      if (!/Fattore salvato/.test(msgF) || f !== 'altezza/1.20') KO('1: fattore: ' + msgF + ' ' + f);
      else righe.push('   fattore altezza × 1,2 salvato');
      const lista = await testo(c, 'rs-contenuto');
      if (!/3 pz al giorno con 2 persone/.test(lista) || !/Stima del capo tecnico/.test(lista)) KO('1: elenco rese: ' + lista.slice(0, 300));
      await c.page.screenshot({ path: path.join(CARTELLA_OUT, '1-capo-tecnico-rese.png'), fullPage: false });
      const cons = await c.page.evaluate(async p => {
        const a = await db.from('preventivi_giorni_uomo').select('id');
        const b = await db.rpc('salva_giorni_uomo_preventivo', { p_preventivo: p, p_righe: [], p_fattori: null, p_giorni_uomo: null, p_motivo: null, p_tempi_consegna: null });
        return { lette: a.error ? a.error.code : a.data.length, salva: b.error ? b.error.code : 'passato' };
      }, prev);
      if (cons.lette !== 0 || cons.salva !== '42501') KO('1: capo tecnico da console: ' + JSON.stringify(cons));
      else righe.push('   da console: giorni del preventivo (costi) 0 righe, salvataggio rifiutato 42501');
    }
    if (c.stato.erroriJs.length) KO('errori JavaScript del capo tecnico: ' + c.stato.erroriJs.join(' | '));
    if (c.stato.rete.filter(x => miaRichiesta(x) && !(/salva_giorni_uomo/.test(x.dove) && x.status === 403)).length) KO('richieste in errore del capo tecnico: ' + JSON.stringify(c.stato.rete.slice(0, 5)));
    await chiudi(c);

    // ── 2. Acquisti: giorni uomo nel preventivo ─────────────────────────
    const a = await apriSito(browser, url); sessioni.push(a);
    await login(a, com);
    await apriEditor(a, prev);
    const riq0 = await testo(a, 'pvv-giorni-uomo');
    if (SENZA_SQL) {
      const extra = await a.page.evaluate(() => ({ riq: (ge('pvv-giorni-uomo') || {}).innerHTML || '', bott: !!ge('pvv-giorni-uomo-apri'), avviso: null }));
      const av = await a.page.evaluate(async p => await avvisoGiorniSquadraPrimaInvio(p), prev);
      if (extra.riq || extra.bott || av !== true || a.stato.dialoghi.length) KO('2: senza sql/104 compare qualcosa: ' + JSON.stringify(extra) + ' ' + av);
      else righe.push('2. Acquisti senza sql/104: editor come prima (nessun riquadro, nessun avviso all\'invio)');
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '2-acquisti-senza-sql104.png'), fullPage: false });
    } else {
      if (!/Giorni squadra e manodopera/.test(riq0) || !/Mancano i giorni squadra e i tempi di consegna/.test(riq0)) KO('2: riquadro di partenza: ' + riq0);
      else righe.push('2. Acquisti: riquadro "' + riq0.slice(0, 160) + '"');
      await a.page.click('#pvv-giorni-uomo-apri');
      await attendiQuiete(a.stato, 900);
      const sel = await a.page.evaluate(() => Array.from(document.querySelectorAll('#gu-contenuto .gu-resa')).map(x => x.options[x.selectedIndex].text));
      const tot = await testo(a, 'gu-totale');
      const ant = await testo(a, 'gu-anteprima-voce');
      if (!/Porte e portoni REI/.test(sel[0] || '') || !/nessuna/.test(sel[1] || '') || !/Calcolati: 4 giorni uomo \(2 giorni squadra\)/.test(tot)) KO('2: proposta: ' + JSON.stringify(sel) + ' ' + tot);
      else righe.push('   resa proposta da sola per la porta, nessuna per il maniglione; "' + tot + '"');
      const euroAtteso = (4 * costoGiorno).toLocaleString('it-IT', { minimumFractionDigits: 2 });
      if (!ant.includes(euroAtteso)) KO('2: anteprima della voce: ' + ant + ' (atteso ' + euroAtteso + ')');
      else righe.push('   "' + ant.slice(0, 170) + '"');
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '2-acquisti-giorni-uomo.png'), fullPage: false });
      // fattore altezza: 6 x 1,2 / 3 = 2,4 → 2,5 x 2 = 5
      await a.page.evaluate(() => { const x = document.querySelector('#gu-contenuto .gu-fattore'); x.checked = true; x.dispatchEvent(new Event('change')); });
      const tot2 = await testo(a, 'gu-totale');
      if (!/Calcolati: 5 giorni uomo \(2,5 giorni squadra\)/.test(tot2)) KO('2: con altezza: ' + tot2);
      else righe.push('   con il fattore altezza: "' + tot2 + '"');
      await a.page.evaluate(() => { const x = document.querySelector('#gu-contenuto .gu-fattore'); x.checked = false; x.dispatchEvent(new Event('change')); });
      // resa provvisoria per una lavorazione senza resa (vernice)
      await a.page.evaluate(() => apriFormResa(null, true));
      const provDis = await a.page.evaluate(() => ge('rsf-prov').checked && ge('rsf-prov').disabled);
      await scrivi(a, 'rsf-lav', 'vernice_intumescente'); await scrivi(a, 'rsf-um', 'm²'); await scrivi(a, 'rsf-qg', '40'); await scrivi(a, 'rsf-pers', '2'); await scrivi(a, 'rsf-nota', NOTA);
      const noFonte = await toastDopo(a, () => a.page.click('#rsf-salva')).catch(() => '');
      const avvisoFonte = await testo(a, 'rsf-avviso');
      await scrivi(a, 'rsf-fonte', 'scheda_fornitore');
      const msgP = await toastDopo(a, () => a.page.click('#rsf-salva'));
      const rp = psql(`select provvisoria || '/' || fonte from public.rese where fonte_nota = '${NOTA}' and lavorazione_codice = 'vernice_intumescente'`);
      if (!provDis || !/fonte/.test(avvisoFonte) || !/Resa salvata/.test(msgP) || rp !== 'true/scheda_fornitore') KO('2: resa provvisoria: ' + JSON.stringify({ provDis, avvisoFonte, msgP, rp, noFonte }));
      else righe.push('   resa provvisoria della vernice: senza fonte "' + avvisoFonte + '", poi salvata (' + rp + ', provvisoria fissa per Acquisti)');
      // correzione senza motivo: il sito la ferma
      await scrivi(a, 'gu-corretti', '5');
      await a.page.evaluate(() => { ge('gu-corretti').dispatchEvent(new Event('change')); });
      await a.page.evaluate(() => salvaGiorniUomoPreventivo(false));
      await attendiQuiete(a.stato, 500);
      const avvisoM = await testo(a, 'gu-avviso');
      if (!/motivo dalla lista/.test(avvisoM) || psql(`select count(*) from public.preventivi_giorni_uomo where preventivo_id = '${prev}'`) !== '0') KO('2: correzione senza motivo: ' + avvisoM);
      else righe.push('   correzione a 5 senza motivo: "' + avvisoM + '", niente salvato');
      await scrivi(a, 'gu-corretti', '');
      await a.page.evaluate(() => { scriviCorrezioneGiorniUomo(''); });
      const msgS = await toastDopo(a, () => a.page.click('#gu-salva'));
      const g1 = psql(`select giorni_uomo || '/' || giorni_squadra || '/' || persone || '/' || costo_giorno || '/' || costo_manodopera || '/' || coalesce(tempi_consegna, '-') from public.preventivi_giorni_uomo where preventivo_id = '${prev}'`);
      const atteso1 = ['4.00', '2.00', '2', costoGiorno.toFixed(2), (4 * costoGiorno).toFixed(2), '-'].join('/');
      if (!/salvati/.test(msgS) || g1 !== atteso1) KO('2: salvataggio: ' + msgS + ' ' + g1 + ' (atteso ' + atteso1 + ')');
      else righe.push('   💾 Salva: database ' + g1 + ' (giorni uomo/giorni squadra/persone/costo giorno/costo/tempi)');
      const riq1 = await testo(a, 'pvv-giorni-uomo');
      if (!/2 gg × 2 persone/.test(riq1) || !/Mancano i tempi di consegna/.test(riq1)) KO('2: riquadro dopo il salvataggio: ' + riq1);
      // avviso all'invio: Annulla = niente invio; OK = prosegue
      a.stato.rifiutaConfirm = true; a.stato.dialoghi = [];
      const no = await a.page.evaluate(async p => await avvisoGiorniSquadraPrimaInvio(p), prev);
      a.stato.rifiutaConfirm = false;
      const si = await a.page.evaluate(async p => await avvisoGiorniSquadraPrimaInvio(p), prev);
      const dlg = a.stato.dialoghi[0] || '';
      if (no !== false || si !== true || !/tempi di consegna/.test(dlg) || !/Non è un blocco/.test(dlg) || /giorni squadra/.test(dlg)) KO('2: avviso all\'invio: ' + JSON.stringify({ no, si, dlg }));
      else righe.push('   avviso all\'invio: "' + dlg.replace(/\s+/g, ' ') + '" (Annulla = resta, OK = invia: mai blocco)');
      const statoP = psql(`select stato from public.preventivi where id = '${prev}'`);
      if (statoP !== 'bozza') KO('2: lo stato è cambiato: ' + statoP);
      // tempi e voce di manodopera
      await a.page.click('#pvv-giorni-uomo-apri');
      await attendiQuiete(a.stato, 900);
      await scrivi(a, 'gu-tempi', '4 settimane dall\'ordine');
      const nPrima = await a.page.evaluate(() => vociPreventivoDati.length);
      const msgV = await toastDopo(a, () => a.page.click('#gu-salva-voce'));
      const voce = await a.page.evaluate(() => { const v = vociPreventivoDati[vociPreventivoDati.length - 1]; return { n: vociPreventivoDati.length, id: v.id, cat: v.categoria, um: v.unita_misura, q: v.quantita, costo: v.costo_unitario, desc: v.descrizione }; });
      if (!/voce di manodopera aggiunta/.test(msgV) || voce.n !== nPrima + 1 || voce.id || voce.cat !== 'manodopera' || voce.um !== 'giorni' || voce.q !== 4 || voce.costo !== costoGiorno) KO('2: voce di manodopera: ' + msgV + ' ' + JSON.stringify(voce));
      else righe.push('   ➕ Salva e aggiungi: voce NUOVA "' + voce.desc + '" ' + voce.q + ' ' + voce.um + ' a ' + voce.costo + ' € (non ancora salvata)');
      if (vociPrima() !== impronta0) KO('2: le voci di prima sono cambiate nel database');
      else righe.push('   voci di prima identiche nel database (nessuna voce cambiata da sola)');
      const tempi = psql(`select tempi_consegna from public.preventivi_giorni_uomo where preventivo_id = '${prev}'`);
      if (tempi !== '4 settimane dall\'ordine') KO('2: tempi di consegna ' + tempi);
      await a.page.evaluate(() => ge('pvv-giorni-uomo').scrollIntoView({ block: 'center' }));
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '2-acquisti-dopo-voce.png'), fullPage: false });
      const av2 = await a.page.evaluate(async p => await avvisoGiorniSquadraPrimaInvio(p), prev);
      if (av2 !== true) KO('2: avviso con tutto compilato');
      // 390 px
      await a.page.setViewport({ width: 390, height: 844 });
      await a.page.click('#pvv-giorni-uomo-apri');
      await attendiQuiete(a.stato, 900);
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '2-acquisti-390.png'), fullPage: false });
      await a.page.evaluate(() => closeM('m-giorni-uomo'));
    }
    if (a.stato.erroriJs.length) KO('errori JavaScript di Acquisti: ' + a.stato.erroriJs.join(' | '));
    if (a.stato.rete.filter(miaRichiesta).length) KO('richieste in errore di Acquisti: ' + JSON.stringify(a.stato.rete.slice(0, 5)));
    await chiudi(a);

    // ── 3. capo tecnico: ore proposte nella commessa; titolare ──────────
    const c2 = await apriSito(browser, url); sessioni.push(c2);
    await login(c2, ct);
    await c2.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(c2.stato, 1500);
    await c2.page.waitForFunction(id => typeof giornaleAperto !== 'undefined' && giornaleAperto && giornaleAperto.commessa && giornaleAperto.commessa.id === id, { timeout: 20000 }, comm).catch(() => {});
    await c2.page.evaluate(() => apriLavorazioniOre());
    await attendiQuiete(c2.stato, 1200);
    const prop = await testo(c2, 'lvo-proposte');
    const bott = await c2.page.evaluate(() => ge('lvo-rese').style.display !== 'none');
    if (SENZA_SQL) {
      if (/dalla resa/.test(prop) || bott) KO('3: senza sql/104 proposte o bottone: ' + prop);
      else righe.push('3. capo tecnico senza sql/104: finestra Lavorazioni e ore stimate come prima');
    } else {
      const oreAtt = (4 * oreGiornata).toLocaleString('it-IT');
      const spunta = await c2.page.evaluate(() => Array.from(document.querySelectorAll('#lvo-proposte input[type=checkbox]')).map(x => x.checked));
      if (!/dalla resa: 2 gg × 2 persone/.test(prop) || !prop.includes(oreAtt) || !bott || spunta[0] !== true || spunta.slice(1).some(Boolean)) KO('3: proposte: ' + prop.slice(0, 400) + ' ' + JSON.stringify(spunta) + ' bottone ' + bott);
      else righe.push('3. capo tecnico: "' + prop.slice(0, 200) + '" (spuntata solo quella dalla resa, bottone 📏 Rese)');
      if (psql(`select count(*) from public.commesse_lavorazioni where commessa_id = '${comm}'`) !== '0') KO('3: lavorazioni scritte da sole');
      else righe.push('   nessuna lavorazione della commessa scritta (solo proposta)');
      await c2.page.screenshot({ path: path.join(CARTELLA_OUT, '3-capo-tecnico-ore-dalla-resa.png'), fullPage: false });
    }
    if (c2.stato.erroriJs.length) KO('errori JavaScript del capo tecnico (commessa): ' + c2.stato.erroriJs.join(' | '));
    if (c2.stato.rete.filter(miaRichiesta).length) KO('richieste in errore del capo tecnico (commessa): ' + JSON.stringify(c2.stato.rete.slice(0, 5)));
    await chiudi(c2);

    const t = await apriSito(browser, url); sessioni.push(t);
    await login(t, tit);
    await t.page.evaluate(() => gotoPage('impostazioni'));
    await attendiQuiete(t.stato, 1500);
    const card = await t.page.evaluate(() => ge('si-rese-card').style.display !== 'none');
    if (SENZA_SQL) {
      if (card) KO('3: card del titolare visibile senza sql/104');
      else righe.push('   titolare senza sql/104: nessuna card in Impostazioni');
    } else {
      if (!card) KO('3: card del titolare nascosta');
      await t.page.evaluate(() => apriReseFattori());
      await attendiQuiete(t.stato, 900);
      const idProv = psql(`select id from public.rese where fonte_nota = '${NOTA}' and lavorazione_codice = 'vernice_intumescente'`);
      const msgC = await toastDopo(t, () => t.page.evaluate(id => cambiaResa(id, { provvisoria: false }), idProv));
      const dopo = psql(`select provvisoria || '/' || versione from public.rese where id = '${idProv}'`);
      if (!/confermata/.test(msgC) || dopo !== 'false/2') KO('3: conferma del titolare: ' + msgC + ' ' + dopo);
      else righe.push('   titolare: Impostazioni > 📏 Rese e giorni uomo, ✅ Conferma della resa provvisoria (provvisoria/versione ' + dopo + ')');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '3-titolare-rese.png'), fullPage: false });
    }
    if (t.stato.erroriJs.length) KO('errori JavaScript del titolare: ' + t.stato.erroriJs.join(' | '));
    if (t.stato.rete.filter(miaRichiesta).length) KO('richieste in errore del titolare: ' + JSON.stringify(t.stato.rete.slice(0, 5)));
    await chiudi(t);

    // ── 4. ruoli non ammessi da console ─────────────────────────────────
    for (const [u, nome] of [[tec, 'tecnico'], [rap, 'rappresentante']]) {
      const s = await apriSito(browser, url); sessioni.push(s);
      await login(s, u);
      const r = await s.page.evaluate(async p => {
        const a = await db.from('rese').select('id');
        const b = await db.from('rese').insert({ lavorazione_codice: 'estintori', unita_misura: 'pz', quantita_giorno: 9, persone: 1, fonte: 'titolare', provvisoria: true });
        const c = await db.rpc('salva_giorni_uomo_preventivo', { p_preventivo: p, p_righe: [], p_fattori: null, p_giorni_uomo: null, p_motivo: null, p_tempi_consegna: null });
        const d = await db.rpc('giorni_uomo_commessa', { p_commessa: p });
        return { lette: a.error ? a.error.code : a.data.length, ins: b.error ? b.error.code : 'passato', salva: c.error ? c.error.code : 'passato', comm: d.error ? d.error.code : 'passato',
          bottoni: !!(typeof puoVedereRese === 'function' && puoVedereRese()) };
      }, prev);
      const ok = SENZA_SQL
        ? r.ins !== 'passato' && r.salva !== 'passato' && !r.bottoni
        : r.lette === 0 && r.ins === '42501' && r.salva === '42501' && r.comm === '42501' && !r.bottoni;
      if (!ok) KO('4: ' + nome + ' da console: ' + JSON.stringify(r));
      else righe.push('4. ' + nome + ' da console: rese lette ' + r.lette + ', insert ' + r.ins + ', salva_giorni_uomo_preventivo ' + r.salva + ', giorni_uomo_commessa ' + r.comm);
      if (s.stato.erroriJs.length) KO('errori JavaScript di ' + nome + ': ' + s.stato.erroriJs.join(' | '));
      await chiudi(s);
    }
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try { pulisci(); righe.push('pulizia: preventivo, commessa, rese e fattori di prova tolti'); } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/104)' : ' (con sql/104)'));
})();
