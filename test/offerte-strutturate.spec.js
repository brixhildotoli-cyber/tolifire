#!/usr/bin/env node
// sql/241 - F16.10: offerta del fornitore per posizione (testata e righe),
// js/148. Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una
// COPIA: SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>).
//  0. Acquisti a 390 px, regressione: l'offerta col prezzo unico di oggi
//     (salvaDettagliFornitorePreventivo, stesso bottone «Salva dati
//     fornitore») si salva come prima, nessuna revisione nasce da sola.
//  1. Acquisti: «📋 Dettaglio per posizione» sotto il prezzo; P-01 listino
//     100 sconto 50+10 (netto 45,0000 nella finestra e nel database), P-02
//     netto diretto 20 x 2, P-03 non conforme SENZA differenza → non salva
//     (nessuna revisione), con differenza → revisione 1, trasporto a parte
//     10 → prezzo offerto 145,00; la finestra sta nei 390 px.
//  2. «📑 Salva come nuova revisione» (P-01 sconto 50) → revisione 2 in
//     vigore, prezzo offerto 150,00; la revisione 1 resta in archivio con le
//     sue 3 righe e si apre in sola lettura dal menu Revisione.
//  3. titolare: vede le revisioni, salva la revisione in vigore, aggiunge un
//     certificato alla libreria e lo sceglie nella posizione.
//  4. da console: rappresentante, capo tecnico e ingegnere non leggono
//     testate né righe (0 righe) e la RPC li rifiuta (42501); nessun bottone.
//  5. voci e stato del preventivo al cliente invariati.
// Con OFFERTE_SENZA_SQL=1 (dopo il ROLLBACK di sql/241): riquadro dei
// fornitori come prima, nessuna riga 📋, prezzo unico che si salva, nessuna
// richiesta alle tabelle nuove, nessun errore. Alla fine i dati di prova si
// tolgono.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node offerte-strutturate.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-offerte-strutturate');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.10';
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
  // Edge Function: nessuna serve a questa prova (404)
  if (p.startsWith('/functions/v1')) {
    stato.funzioni.push(p);
    if (p === '/functions/v1/percorso' && stato.percorso) return json(200, stato.percorso);
    return json(404, { message: 'Function not found (smoke test locale)' });
  }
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
  const stato = { dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], funzioni: [], percorso: null, agitoCome: 0, agitoComeValori: new Set() };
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

// psql come supabase_admin solo per i dati di prova (inserimenti senza
// trigger: preventivi già accettati, come dall'editor SQL)
function psqlAdmin(sql) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}


// ── Prova F16.10 ───────────────────────────────────────────────────────
const SENZA_SQL = CONF.OFFERTE_SENZA_SQL === '1';
const NOTA = 'PROVA F16.10';
const testo = (s, sel) => s.page.evaluate(q => { const b = document.querySelector(q); return b ? b.innerText.replace(/\s+/g, ' ') : ''; }, sel);
const tabellaNuova = x => /preventivi_fornitori_offert|fornitori_certificati|salva_offerta_fornitore/.test(x);
async function apriFornitori(s, preventivoId) {
  await s.page.evaluate(async id => { await openPreventivoDetail(id); }, preventivoId);
  await attendiQuiete(s.stato, 1200);
  await s.page.evaluate(() => { const t = [...document.querySelectorAll('#pg-preventivo-detail .tab')].find(x => /Fornitori/.test(x.textContent)); if (t) t.click(); });
  await attendiQuiete(s.stato, 1500);
}
async function scrivi(s, campi) {
  await s.page.evaluate(c => {
    Object.keys(c).forEach(id => {
      const el = ge(id); if (!el) throw new Error('manca il campo ' + id);
      el.value = c[id]; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
  }, campi);
  await attendi(150);
}
const toastTesto = s => s.page.evaluate(() => (ge('toast') || {}).textContent || '');

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con241 = psql("select to_regclass('public.preventivi_fornitori_offerte') is not null") === 't';
  if (SENZA_SQL && con241) fermati('OFFERTE_SENZA_SQL=1 ma sql/241 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con241) fermati('sql/241 non eseguito nel database di prova (o OFFERTE_SENZA_SQL=1)');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante'), ct = primo('capo_tecnico'), ing = primo('ingegnere');

  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    ${con241 ? `delete from public.fornitori_certificati where fornitore_id in (select id from public.fornitori where ragione_sociale like '${NOTA}%');
    delete from public.preventivi_fornitori_offerta_righe where offerta_id in (select o.id from public.preventivi_fornitori_offerte o join public.preventivi_fornitori pf on pf.id = o.preventivo_fornitore_id join public.preventivi p on p.id = pf.preventivo_id where p.note = '${NOTA}');
    delete from public.preventivi_fornitori_offerte where preventivo_fornitore_id in (select pf.id from public.preventivi_fornitori pf join public.preventivi p on p.id = pf.preventivo_id where p.note = '${NOTA}');` : ''}
    delete from public.preventivi_fornitori_allegati where preventivo_fornitore_id in (select pf.id from public.preventivi_fornitori pf join public.preventivi p on p.id = pf.preventivo_id where p.note = '${NOTA}');
    delete from public.preventivi_fornitori where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi where note = '${NOTA}';
    delete from public.fornitori where ragione_sociale like '${NOTA}%';
    delete from public.clienti where ragione_sociale like '${NOTA}%';`);
  pulisci();
  const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const cli = uuid(psqlAdmin(`insert into public.clienti (ragione_sociale, citta, stato) values ('${NOTA} Cliente', 'Milano', 'attivo') returning id`));
  const prev = uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi (cliente_id, commerciale_id, stato, totale_imponibile, iva_perc, note, data_emissione)
    values ('${cli}', '${com.id}', 'bozza', 1200, 22, '${NOTA}', current_date) returning id`));
  psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
    values ('${prev}', 'materiale', 'Porta REI 120 PROVA F16.10', 'pz', 3, 300, 400, 0)`);
  const fA = uuid(psqlAdmin(`insert into public.fornitori (ragione_sociale) values ('${NOTA} Porte Alfa') returning id`));
  const fB = uuid(psqlAdmin(`insert into public.fornitori (ragione_sociale) values ('${NOTA} Porte Beta') returning id`));
  const pfA = uuid(psqlAdmin(`insert into public.preventivi_fornitori (preventivo_id, fornitore_id, tipologia, stato, prezzo_offerto) values ('${prev}', '${fA}', 'Porte REI', 'richiesta_inviata', 999) returning id`));
  const pfB = uuid(psqlAdmin(`insert into public.preventivi_fornitori (preventivo_id, fornitore_id, tipologia, stato) values ('${prev}', '${fB}', 'Porte REI', 'richiesta_inviata') returning id`));
  psqlAdmin(`insert into public.preventivi_fornitori_allegati (preventivo_fornitore_id, nome_file, storage_path) values ('${pfA}', 'offerta-alfa.pdf', 'prova/offerta-alfa.pdf')`);
  const prezzo = pf => psql(`select coalesce(prezzo_offerto::text, '-') from public.preventivi_fornitori where id = '${pf}'`);
  const improntaVoci = () => psql(`select md5(string_agg(t::text, '|' order by t.id)) from (select v.* from public.preventivi_voci v where v.preventivo_id = '${prev}') t`) +
    psql(`select md5(string_agg(t::text, '|' order by t.id)) from (select id, stato, totale_imponibile from public.preventivi where id = '${prev}') t`);
  const impronta0 = improntaVoci();

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const richiesteNuove = [];
  const segui = s => s.page.on('request', r => { if (tabellaNuova(r.url())) richiesteNuove.push(r.method() + ' ' + r.url()); });
  // regressione: l'offerta col prezzo unico, come oggi
  async function prezzoUnico(s, pf, valore) {
    await scrivi(s, { ['pvf-prezzo-' + pf]: valore, ['pvf-consegna-' + pf]: '4 settimane' });
    await s.page.evaluate(async id => { await salvaDettagliFornitorePreventivo(id); }, pf);
    await attendiQuiete(s.stato, 1200);
  }
  try {
    if (SENZA_SQL) {
      const a = await apriSito(browser, url); sessioni.push(a); segui(a);
      await a.page.setViewport({ width: 390, height: 844 });
      await login(a, com);
      await apriFornitori(a, prev);
      const riga = await a.page.evaluate(() => document.querySelectorAll('[data-off-str]').length);
      const box = await testo(a, '#pvd-fornitori-content');
      if (riga || !/Porte Alfa/.test(box) || !/Prezzo offerto/.test(box)) KO('senza: riquadro dei fornitori: ' + JSON.stringify({ riga, box: box.slice(0, 200) }));
      else righe.push('Acquisti senza sql/241: riquadro dei fornitori come prima, nessuna riga «📋 Dettaglio per posizione»');
      await prezzoUnico(a, pfB, '480');
      if (prezzo(pfB) !== '480.00') KO('senza: prezzo unico non salvato: ' + prezzo(pfB)); else righe.push('prezzo unico di oggi salvato come prima: 480,00');
      if (a.stato.erroriJs.length) KO('errori JavaScript (Acquisti): ' + a.stato.erroriJs.join(' | '));
      await chiudi(a);
      const t = await apriSito(browser, url); sessioni.push(t); segui(t);
      await login(t, tit);
      await apriFornitori(t, prev);
      const rigaT = await t.page.evaluate(() => document.querySelectorAll('[data-off-str]').length);
      if (rigaT) KO('senza: titolare vede la riga'); else righe.push('titolare senza sql/241: come prima');
      if (t.stato.erroriJs.length) KO('errori JavaScript (titolare): ' + t.stato.erroriJs.join(' | '));
      await chiudi(t);
      const tabelle = richiesteNuove.filter(x => !/rpc\/offerte_fornitori_strutturate_attive/.test(x));
      if (tabelle.length) KO('senza sql/241 il sito chiede le tabelle nuove: ' + tabelle.slice(0, 3).join(' '));
      else righe.push('nessuna richiesta alle tabelle nuove (solo il controllo offerte_fornitori_strutturate_attive, 404)');
    } else {
      // ── 0. Acquisti a 390 px: regressione del prezzo unico ─────────────
      const a = await apriSito(browser, url); sessioni.push(a); segui(a);
      await a.page.setViewport({ width: 390, height: 844 });
      await login(a, com);
      await apriFornitori(a, prev);
      const nRighe = await a.page.evaluate(() => document.querySelectorAll('[data-off-str]').length);
      await prezzoUnico(a, pfB, '480');
      const nOff = psql(`select count(*) from public.preventivi_fornitori_offerte where preventivo_fornitore_id in ('${pfA}', '${pfB}')`);
      if (nRighe !== 2 || prezzo(pfB) !== '480.00' || nOff !== '0') KO('0: regressione: ' + JSON.stringify({ nRighe, p: prezzo(pfB), nOff }));
      else righe.push('0. Acquisti a 390 px: riga «📋 Dettaglio per posizione» sotto il prezzo dei 2 fornitori; prezzo unico di Beta salvato come prima (480,00), nessuna revisione nata da sola');

      // ── 1. dettaglio per posizione ─────────────────────────────────────
      await a.page.evaluate(id => document.querySelector('[data-off-str="' + id + '"] button').click(), pfA);
      await attendiQuiete(a.stato, 1000);
      for (let i = 0; i < 3; i++) { await a.page.evaluate(() => aggiungiRigaOfferta()); await attendi(100); }
      await scrivi(a, {
        'oft-numero': 'OF-123', 'oft-validita': '2026-12-31', 'oft-trasporto': 'a_parte', 'oft-trasporto-importo': '10', 'oft-allegato': psql(`select id from public.preventivi_fornitori_allegati where preventivo_fornitore_id = '${pfA}'`),
        'ofr-rich-desc-0': 'Porta REI 120 1 anta', 'ofr-prodotto-0': 'Porta EI 120 Alfa', 'ofr-q-0': '1', 'ofr-unita-0': 'pz', 'ofr-listino-0': '100', 'ofr-sconto-0': '50+10', 'ofr-conforme-0': 'si',
        'ofr-prodotto-1': 'Maniglione antipanico', 'ofr-q-1': '2', 'ofr-unita-1': 'pz', 'ofr-netto-1': '20',
        'ofr-prodotto-2': 'Porta EI 60 Alfa', 'ofr-q-2': '1', 'ofr-unita-2': 'pz', 'ofr-listino-2': '50', 'ofr-conforme-2': 'no'
      });
      const codici = await a.page.evaluate(() => [0, 1, 2].map(i => ge('ofr-codice-' + i).value).join(','));
      const netto0 = await a.page.evaluate(() => ge('ofr-netto-0').value);
      const tot = await testo(a, '#ofs-totale');
      const largo = await a.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '1-acquisti-dettaglio-390.png'), fullPage: false });
      await a.page.click('#ofs-salva');
      await attendiQuiete(a.stato, 1000);
      const t1 = await toastTesto(a);
      const nOff1 = psql(`select count(*) from public.preventivi_fornitori_offerte where preventivo_fornitore_id = '${pfA}'`);
      if (codici !== 'P-01,P-02,P-03' || netto0 !== '45' || !/Totale 145,00/.test(tot) || !largo || nOff1 !== '0' || !/differenza/.test(t1))
        KO('1a: finestra e rifiuto senza differenza: ' + JSON.stringify({ codici, netto0, tot, largo, nOff1, t1 }));
      else righe.push('1a. finestra a 390 px: P-01..P-03, netto P-01 45 (100 con 50+10), totale 145,00; P-03 non conforme senza differenza → "' + t1 + '", nessuna revisione');
      // anche il database la rifiuta (prova da console come Acquisti)
      const daConsole = await a.page.evaluate(async id => {
        const r = await db.rpc('salva_offerta_fornitore', { p_preventivo_fornitore: id, p_nuova_revisione: false, p_testata: {}, p_righe: [{ codice_posizione: 'P-03', conforme: false }] });
        return r.error ? r.error.code : 'salvato';
      }, pfA);
      if (daConsole !== '22023') KO('1b: database senza differenza: ' + daConsole); else righe.push('1b. da console la stessa riga → rifiutata dal database (' + daConsole + ')');
      await scrivi(a, { 'ofr-differenza-2': 'Classe EI 60 invece di EI 120' });
      await a.page.click('#ofs-salva');
      await attendiQuiete(a.stato, 1500);
      const db1 = psql(`select string_agg(r.codice_posizione || '=' || coalesce(r.prezzo_netto::text, '-') || 'x' || coalesce(r.quantita::text, '-'), ',' order by r.ordine)
        from public.preventivi_fornitori_offerta_righe r join public.preventivi_fornitori_offerte o on o.id = r.offerta_id where o.preventivo_fornitore_id = '${pfA}' and o.revisione = 1`);
      const off1 = psql(`select concat_ws(':', revisione, stato, totale, metodo, numero_offerta, (allegato_id is not null)) from public.preventivi_fornitori_offerte where preventivo_fornitore_id = '${pfA}'`);
      if (db1 !== 'P-01=45.0000x1.000,P-02=20.0000x2.000,P-03=50.0000x1.000' || off1 !== '1:in_vigore:145.00:manuale:OF-123:t' || prezzo(pfA) !== '145.00')
        KO('1c: salvataggio: ' + JSON.stringify({ db1, off1, p: prezzo(pfA) }));
      else righe.push('1c. con la differenza: revisione 1 (' + off1 + '), righe ' + db1 + ', prezzo offerto 999 → ' + prezzo(pfA));
      const rigaCard = await testo(a, '[data-off-str="' + pfA + '"]');
      const campoPrezzo = await a.page.evaluate(id => ge('pvf-prezzo-' + id).value, pfA);
      if (!/Revisione 1 in vigore · 3 posizioni · totale 145,00/.test(rigaCard) || Number(campoPrezzo) !== 145) KO('1d: riquadro aggiornato: ' + JSON.stringify({ rigaCard, campoPrezzo }));
      else righe.push('1d. riquadro del fornitore: "' + rigaCard.slice(0, 80) + '", campo Prezzo offerto ' + campoPrezzo);

      // ── 2. nuova revisione ─────────────────────────────────────────────
      await scrivi(a, { 'ofr-sconto-0': '50' });
      await a.page.click('#ofs-nuova');
      await attendiQuiete(a.stato, 1500);
      const revs = psql(`select string_agg(revisione || ':' || stato || ':' || coalesce(totale::text, '-') || ':' || (select count(*) from public.preventivi_fornitori_offerta_righe r where r.offerta_id = o.id), ',' order by revisione) from public.preventivi_fornitori_offerte o where preventivo_fornitore_id = '${pfA}'`);
      if (revs !== '1:sostituita:145.00:3,2:in_vigore:150.00:3' || prezzo(pfA) !== '150.00') KO('2a: nuova revisione: ' + JSON.stringify({ revs, p: prezzo(pfA) }));
      else righe.push('2a. «📑 Salva come nuova revisione» (P-01 sconto 50): ' + revs + ', prezzo offerto ' + prezzo(pfA));
      const idRev1 = psql(`select id from public.preventivi_fornitori_offerte where preventivo_fornitore_id = '${pfA}' and revisione = 1`);
      await a.page.select('#oft-revisione', idRev1);
      await attendiQuiete(a.stato, 1200);
      const ro = await a.page.evaluate(() => ({ dis: ge('ofr-sconto-0').disabled && ge('oft-numero').disabled, salva: !!ge('ofs-salva'), banner: (document.querySelector('#m-offerta-strutturata .al2.w') || {}).innerText || '', sconto: ge('ofr-sconto-0').value }));
      if (!ro.dis || ro.salva || !/archivio/.test(ro.banner) || ro.sconto !== '50+10') KO('2b: archivio in sola lettura: ' + JSON.stringify(ro));
      else righe.push('2b. revisione 1 dal menu: sola lettura (sconto 50+10, nessun 💾), "' + ro.banner.slice(0, 70) + '"');
      if (a.stato.erroriJs.length) KO('errori JavaScript (Acquisti): ' + a.stato.erroriJs.join(' | '));
      await a.page.evaluate(() => closeM('m-offerta-strutturata'));
      await chiudi(a);

      // ── 3. titolare ────────────────────────────────────────────────────
      const t = await apriSito(browser, url); sessioni.push(t); segui(t);
      await login(t, tit);
      await apriFornitori(t, prev);
      await t.page.evaluate(id => apriOffertaStrutturata(id), pfA);
      await attendiQuiete(t.stato, 1200);
      const nRev = await t.page.evaluate(() => ge('oft-revisione').options.length);
      await t.page.evaluate(() => { document.querySelector('#ofs-certificati details').open = true; });
      await scrivi(t, { 'ofc-codice': 'PEI120-ALFA', 'ofc-classe': 'EI 120', 'ofc-norma': 'EN 1634-1', 'ofc-scadenza': '2028-01-31' });
      await t.page.evaluate(async () => { await aggiungiCertificatoFornitore(); });
      await attendiQuiete(t.stato, 1000);
      const idCert = psql(`select id from public.fornitori_certificati where fornitore_id = '${fA}'`);
      await scrivi(t, { 'ofr-doc-tipo-2': 'certificato', 'ofr-doc-2': 'c:' + idCert, 'ofr-prodotto-2': 'Porta EI 120 Alfa', 'ofr-conforme-2': 'si', 'ofr-differenza-2': '' });
      await t.page.click('#ofs-salva');
      await attendiQuiete(t.stato, 1500);
      const db3 = psql(`select concat_ws(':', r.conforme, coalesce(r.differenza, '-'), r.documento_tipo, (r.documento_certificato_id = '${idCert}')) from public.preventivi_fornitori_offerta_righe r join public.preventivi_fornitori_offerte o on o.id = r.offerta_id where o.preventivo_fornitore_id = '${pfA}' and o.revisione = 2 and r.codice_posizione = 'P-03'`);
      const nRev3 = psql(`select count(*) from public.preventivi_fornitori_offerte where preventivo_fornitore_id = '${pfA}'`);
      if (nRev !== 2 || db3 !== 't:-:certificato:t' || nRev3 !== '2') KO('3: titolare: ' + JSON.stringify({ nRev, db3, nRev3 }));
      else righe.push('3. titolare: 2 revisioni nel menu; certificato PEI120-ALFA nella libreria e scelto su P-03 (conforme), salvato nella revisione 2 (nessuna revisione nuova)');
      if (t.stato.erroriJs.length) KO('errori JavaScript (titolare): ' + t.stato.erroriJs.join(' | '));
      await chiudi(t);

      // ── 4. ruoli non ammessi, da console ───────────────────────────────
      for (const [u, nome] of [[rap, 'rappresentante'], [ct, 'capo tecnico'], [ing, 'ingegnere']]) {
        if (!u) { KO('manca un utente ' + nome); continue; }
        const x = await apriSito(browser, url); sessioni.push(x);
        await login(x, u);
        const esito = await x.page.evaluate(async id => {
          const a = await db.from('preventivi_fornitori_offerte').select('id');
          const b = await db.from('preventivi_fornitori_offerta_righe').select('id,prezzo_netto');
          const c = await db.from('fornitori_certificati').select('id');
          const d = await db.rpc('salva_offerta_fornitore', { p_preventivo_fornitore: id, p_nuova_revisione: true, p_testata: {}, p_righe: [] });
          return { testate: a.error ? a.error.code : a.data.length, righe: b.error ? b.error.code : b.data.length, certificati: c.error ? c.error.code : c.data.length,
                   rpc: d.error ? d.error.code : 'salvato', bottone: typeof puoOfferteStrutturate === 'function' && puoOfferteStrutturate() };
        }, pfA);
        if (esito.testate !== 0 || esito.righe !== 0 || esito.certificati !== 0 || esito.rpc !== '42501' || esito.bottone) KO('4: ' + nome + ': ' + JSON.stringify(esito));
        else righe.push('4. ' + nome + ' da console: testate 0, righe 0, certificati 0, salva_offerta_fornitore → ' + esito.rpc + ', nessun bottone');
        await chiudi(x);
      }
      if (improntaVoci() !== impronta0) KO('5: voci o stato del preventivo al cliente cambiati'); else righe.push('5. voci e stato del preventivo al cliente invariati (nessun prezzo al cliente riscritto)');
    }
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try { pulisci(); righe.push('pulizia: cliente, preventivo, fornitori e offerte di prova tolti'); } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/241)' : ' (con sql/241)'));
})();
