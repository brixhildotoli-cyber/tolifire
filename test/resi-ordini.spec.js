#!/usr/bin/env node
// F18.21 resi (sql/147 + js/84 + js/27 + js/80), Chrome headless, SOLO DATABASE LOCALE.
// Il capo tecnico (390 px) segnala una porta danneggiata di un ordine arrivato; Acquisti ha la riga
// in Cosa tocca a me, segna "Reso al fornitore", riordina con l'ordine libero già compilato (collegato
// al reso) e chiude "sostituito"; il titolare sceglie la causale; console di tecnico e Acquisti
// rifiutate dove non possono. Uso: cd test && node resi-ordini.spec.js   (uscita 0 = TUTTO OK)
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
const CARTELLA_OUT = CONF.RESI_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-resi-ordini');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA RESI';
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
  page.on('dialog', d => d.accept(d.type() === 'prompt' ? (d.defaultValue() || ETICHETTA) : undefined));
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
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set() };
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

async function apriCommessa(s, id) {
  await s.page.evaluate(async x => { await openCommessaDetail(x); }, id);
  await attendiQuiete(s.stato, 2500);
}

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (psql("select to_regprocedure('public.resi_ordini_attivi()') is not null") !== 't') fermati('sql/147 non eseguito nel database locale');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), ct = primo('capo_tecnico'), tec = primo('tecnico'), com = primo('commerciale');
  const comm = psql("select id from public.commesse where stato not in ('chiusa','annullata') order by creato_il limit 1");
  const codiceComm = psql("select codice from public.commesse where id = " + q(comm));
  const forn = psql("select id || '|' || ragione_sociale from public.fornitori order by ragione_sociale limit 1").split('|');
  psql("set session_replication_role = replica; insert into public.ordini_fornitori (commessa_id, numero, codice, fornitore_id, fornitore_ragione_sociale, data_ordine, arrivo_previsto, stato, data_arrivo, importo, note) values (" + q(comm) + ", 990, " + q(codiceComm + '/990') + ", " + q(forn[0]) + ", " + q(forn[1]) + ", current_date - 10, current_date - 2, 'arrivato', current_date - 2, 600, 'PROVA RESI')");
  const ord = psql("select id from public.ordini_fornitori where note = 'PROVA RESI'");
  psql("set session_replication_role = replica; insert into public.ordini_fornitori_voci (ordine_id, posizione, descrizione, unita_misura, quantita, prezzo_unitario) values (" + q(ord) + ", 1, 'Porta REI 60 90x210 PROVA', 'pz', 2, 300)");
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    // 1. capo tecnico a 390 px segnala
    let s = await sessioneCome(browser, url, ct, 390); sessioni.push(s);
    await apriCommessa(s, comm);
    await s.page.evaluate(() => { const t = [...document.querySelectorAll('button')].find(b => /Commessa e documenti/.test(b.textContent) && b.offsetParent); if (t) t.click(); });
    await attendiQuiete(s.stato, 1500);
    const ha = await s.page.evaluate(id => !!document.querySelector('[data-ordine-id="' + id + '"] [data-resi-ordine] button'), ord);
    if (!ha) KO('capo tecnico: manca «⚠️ Segnala problema» sotto l\'ordine'); else righe.push('capo tecnico (390 px): «⚠️ Segnala problema» sotto l\'ordine arrivato');
    await s.page.evaluate(id => apriSegnalaReso(id), ord);
    await s.page.evaluate(() => { ge('rso-descrizione').value = 'Porta ammaccata sul montante'; document.querySelector('#rso-voci input[data-quantita="0"]').value = '1'; });
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'capo-tecnico-segnala-390.png') });
    await s.page.evaluate(() => salvaSegnalaReso());
    await attendiQuiete(s.stato, 2000);
    const reso = psql("select id || '|' || stato || '|' || (voci->0->>'quantita') from public.ordini_fornitori_resi where ordine_id = " + q(ord)).split('|');
    const avv = psql("select count(*) from public.avvisi where tipo = 'reso_segnalato' and rif_id = " + q(ord) + " and stato = 'aperto'");
    if (reso[1] !== 'segnalato' || reso[2] !== '1' || avv !== '1') KO('segnalazione: ' + reso.join('|') + ' avvisi ' + avv); else righe.push('segnalato: 1 porta danneggiata, avviso ad Acquisti');
    const vista = await s.page.evaluate(id => (document.querySelector('[data-ordine-id="' + id + '"]') || {}).innerText || '', ord);
    if (!/Segnalato ad Acquisti/.test(vista)) KO('riga dopo la segnalazione: ' + vista.slice(0, 200));
    await chiudi(s);
    // 2. Acquisti
    s = await sessioneCome(browser, url, com, 1280); sessioni.push(s);
    const cdp = await s.page.target().createCDPSession();
    await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: CARTELLA_OUT });
    await attendiQuiete(s.stato, 3000);
    let t = await s.page.evaluate(() => document.body.innerText);
    if (!/Resi da gestire/.test(t)) KO('Acquisti: manca «Resi da gestire»'); else righe.push('Acquisti: «Resi da gestire» in Cosa tocca a me');
    await apriCommessa(s, comm);
    await s.page.evaluate(id => apriReso(id), reso[0]);
    await s.page.evaluate(() => { ge('rso-nota').value = 'Ritirata dal corriere del fornitore'; });
    await s.page.evaluate(() => azioneReso('reso_inviato'));
    await attendiQuiete(s.stato, 2000);
    if (psql("select stato from public.ordini_fornitori_resi where id = " + q(reso[0])) !== 'reso_inviato') KO('reso al fornitore non segnato'); else righe.push('«📦 Reso al fornitore» con la nota');
    await s.page.evaluate(id => apriReso(id), reso[0]);
    await s.page.evaluate(() => riordinaReso());
    await attendiQuiete(s.stato, 1500);
    const pre = await s.page.evaluate(() => ({ forn: ge('mof-libero-fornitore').value, voci: vociNuovoOrdine.map(x => x.descrizione + '×' + x.quantita + '@' + x.prezzo_unitario).join(';'), titolo: ge('mof-titolo').textContent }));
    if (pre.forn !== forn[0] || pre.voci !== 'Porta REI 60 90x210 PROVA×1@300') KO('riordino non compilato: ' + JSON.stringify(pre)); else righe.push('«🔁 Riordina»: ordine libero già compilato (' + pre.voci + ')');
    await s.page.evaluate(() => { ge('mof-arrivo').value = aggiungiGgLav(dataLocaleISO(), 5); });
    await s.page.click('#mof-conferma');
    await attendiQuiete(s.stato, 4000);
    const link = psql("select coalesce(r.riordine_ordine_id::text, '') || '|' || coalesce(o.origine, '') from public.ordini_fornitori_resi r left join public.ordini_fornitori o on o.id = r.riordine_ordine_id where r.id = " + q(reso[0])).split('|');
    if (!link[0] || link[1] !== 'libero') KO('riordino non collegato: ' + link.join('|')); else righe.push('nuovo ordine libero collegato al reso');
    await s.page.evaluate(id => apriReso(id), reso[0]);
    await s.page.evaluate(() => { ge('rso-esito').value = 'sostituito'; ge('rso-nota').value = 'Arrivata la porta nuova'; });
    await s.page.evaluate(() => azioneReso('chiudi'));
    await attendiQuiete(s.stato, 2000);
    if (psql("select stato || '|' || esito from public.ordini_fornitori_resi where id = " + q(reso[0])) !== 'chiuso|sostituito') KO('chiusura non riuscita'); else righe.push('«✅ Chiudi il reso»: sostituito');
    await chiudi(s);
    // 3. titolare: causale
    s = await sessioneCome(browser, url, tit, 1280); sessioni.push(s);
    await attendiQuiete(s.stato, 3000);
    t = await s.page.evaluate(() => document.body.innerText);
    if (!/Resi: causale da decidere/.test(t)) KO('titolare: manca «Resi: causale da decidere»'); else righe.push('titolare: «Resi: causale da decidere» in Cosa tocca a me');
    await apriCommessa(s, comm);
    await s.page.evaluate(id => apriReso(id), reso[0]);
    await s.page.evaluate(() => { ge('rso-causale').value = 'trasporto'; ge('rso-causale-nota').value = 'Danno del corriere'; });
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-causale.png') });
    await s.page.evaluate(() => salvaCausaleReso());
    await attendiQuiete(s.stato, 2000);
    const caus = psql("select coalesce(causale,'') || '|' || coalesce(causale_da_nome,'') from public.ordini_fornitori_resi where id = " + q(reso[0]));
    if (!caus.startsWith('trasporto|')) KO('causale: ' + caus); else righe.push('titolare: causale «Trasporto» (' + caus.split('|')[1] + ')');
    const riga = await s.page.evaluate(id => (document.querySelector('[data-ordine-id="' + id + '"]') || {}).innerText || '', ord);
    if (!/Causale: Trasporto/.test(riga)) KO('la causale non compare nella commessa: ' + riga.slice(0, 200)); else righe.push('la causale compare nella commessa, sotto l\'ordine');
    await chiudi(s);
    // 4. console
    try { await rest('/rpc/segnala_reso_ordine', tokenDi(tec), { metodo: 'POST', corpo: { p_ordine_id: ord, p_problema: 'sbagliato', p_descrizione: 'prova console', p_voci: [{ descrizione: 'x', quantita: 1 }] } }); KO('il tecnico ha segnalato un reso'); }
    catch (e) { righe.push('console del tecnico (segnala): rifiutata (' + e.message.slice(0, 50) + ')'); }
    try { await rest('/rpc/imposta_causale_reso', tokenDi(com), { metodo: 'POST', corpo: { p_id: reso[0], p_causale: 'fornitore' } }); KO('Acquisti ha scelto la causale'); }
    catch (e) { righe.push('console di Acquisti (causale): rifiutata (' + e.message.slice(0, 50) + ')'); }
    for (const x of sessioni) {
      if (x.stato.erroriJs.length) KO('errori JavaScript: ' + x.stato.erroriJs.join(' | '));
      const rete = x.stato.rete.filter(r => !rpcAttivaMancante(r) && !/_attiv[oie]$|stati_fornitore_controlli|elimina_richiesta_acquisto/.test(r.dove) && !/storage\.objects/.test(r.msg || '') && (r.status >= 500 || /does not exist|Could not find/i.test(r.msg)));
      if (rete.length) KO('errori del database: ' + rete.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    try {
      psql("delete from public.avvisi where tipo in ('reso_segnalato', 'ordine_da_approvare', 'ordine_libero_esito')");
      psql("alter table public.ordini_fornitori_resi disable trigger trg_registro_azioni; delete from public.ordini_fornitori_resi where ordine_id = " + q(ord) + "; alter table public.ordini_fornitori_resi enable trigger trg_registro_azioni");
      psql("delete from public.ordini_fornitori_voci where ordine_id in (select id from public.ordini_fornitori where commessa_id = " + q(comm) + " and (note = 'PROVA RESI' or note like 'Riordino per il materiale%'))");
      psql("delete from public.ordini_fornitori where commessa_id = " + q(comm) + " and (note = 'PROVA RESI' or note like 'Riordino per il materiale%')");
      psql("delete from public.commesse_documenti where commessa_id = " + q(comm) + " and cartella = 'ordini' and nome_file like 'Ordine_%'");
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log(r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
