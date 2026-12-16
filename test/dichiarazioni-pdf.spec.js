#!/usr/bin/env node
// Dichiarazioni di fine lavori: corretta posa e DiCo D.M. 37/08 (js/37, F21.2;
// sql/346 facoltativo per l'ingegnere).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>; il test
// mette e toglie i propri dati di prova). Sulla copia servono sql/171, 174,
// 176 (posizioni, checklist di posa, differenze); sql/345 e 346 facoltativi.
// ATTENZIONE: il traguardo «il PDF di 10 porte esce senza scrivere niente a
// mano» richiede sql/345 (firmatari abilitati): senza 345 il responsabile
// tecnico non si propone e nel PDF della corretta posa resta «Nome e cognome»
// da scrivere a mano (il test lo segnala come nota, non come errore).
// Dati: commessa C1 in fine lavori con 10 porte REI (posizioni P-01…P-10 con
// misure e classe, riga d'ordine per posizione con matricola e DoP, checklist
// di posa completa con 2 foto per porta e due posatori, una differenza di
// misura su P-03), un impianto di rilevazione (allegati del progetto e
// documento dell'impresa per la DiCo); commessa C2 con 2 porte senza lotto e
// con la checklist incompleta.
//  1. Titolare: (con sql/346) iscrizione al registro scritta nel modello
//     della DiCo; corretta posa di C1: 10 posizioni, 20 foto, revisione,
//     luogo e data, nessun «manca» e nessun campo da scrivere a mano; DiCo di
//     C1 con allegati trovati e Allegato A.
//  2. Segreteria: stesso PDF, salva corretta posa e DiCo in Chiusura, la
//     dichiarazione successiva è rev. 2; C2: avvisi gialli e «manca» nel PDF,
//     nessun blocco; DiCo con allegati mancanti = avvisi gialli.
//  3. Ingegnere: con sql/346 riquadro in «📜 Certificati», i due PDF solo da
//     scaricare (foto elencate per nome); senza sql/346 nessun riquadro.
//  4. Capo tecnico senza bottone; capo tecnico e tecnico da console
//     rifiutati dal database (42501, con sql/346).
// PDF salvati in SMOKE_RISULTATI/pdf (predefinita: $TMPDIR/toli-dichiarazioni-pdf),
// mai nei Download.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node dichiarazioni-pdf.spec.js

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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-dichiarazioni-pdf');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F21.2';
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
function avviaSito(cartella) {
  const SITO_DIR = cartella || SITO;
  return new Promise(ok => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/') p = '/index.html';
      const file = path.normalize(path.join(SITO_DIR, p));
      // Niente fuori dal sito e niente cartelle private (sql/, test/, .git)
      if (!file.startsWith(SITO_DIR + path.sep) || /^\/(sql|test|\.git|gestione-task|supabase)(\/|$)/.test(p) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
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
    // F21.2: le foto della checklist (link firmati) rispondono con una JPEG di prova
    if (metodo === 'GET' && p.startsWith('/storage/v1/object/sign/')) {
      stato.fotoLette = (stato.fotoLette || 0) + 1;
      return { status: 200, headers: Object.assign({ 'content-type': 'image/jpeg' }, CORS), body: BACK.jpeg };
    }

    // Locale: nessun file vero. I caricamenti riescono e si contano.
    const m = /^\/storage\/v1\/object\/(list|sign|public|authenticated|info)?\/?(.*)$/.exec(p);
    if (metodo === 'POST' && m && m[1] === 'list') return json(200, []);
    if (metodo === 'POST' && m && m[1] === 'sign') return json(200, m[2].includes('/') ? { signedURL: '/object/sign/' + m[2] + '?token=smoke' } : firmeInBloccoProva(m[2], req.postData()));
    if ((metodo === 'POST' || metodo === 'PUT') && m && !m[1]) {
      // finto storage: il file «c'è» per le funzioni del database (owner = chi carica)
      stato.caricamenti.push(m[2]);
      const c = verifica((h.authorization || '').replace(/^Bearer\s+/i, ''));
      const bucket = m[2].split('/')[0], nome = m[2].split('/').slice(1).join('/');
      psqlAdmin(`insert into storage.objects (bucket_id, name, owner_id, metadata) values ('${bucket}', '${nome.replace(/'/g, "''")}', '${c && c.sub}', '{"size":"1234","mimetype":"application/pdf"}')`);
      return json(200, { Key: m[2], Id: crypto.randomUUID() });
    }
    if (metodo === 'DELETE') {
      const bucket = (/^\/storage\/v1\/object\/([^/]+)$/.exec(p) || [])[1];
      let nomi = [];
      try { nomi = JSON.parse(req.postData() || '{}').prefixes || []; } catch (e) { nomi = []; }
      if (bucket && nomi.length) {
        stato.rimossi.push(...nomi);
        psqlAdmin(`delete from storage.objects where bucket_id = '${bucket}' and name in (${nomi.map(n => "'" + String(n).replace(/'/g, "''") + "'").join(',')})`);
      }
      return json(200, []);
    }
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
  const stato = { dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], rimossi: [], funzioni: [], percorso: null, agitoCome: 0, agitoComeValori: new Set() };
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





// ── Prova dichiarazioni di fine lavori (F21.2) ─────────────────────────
const q = x => x === null || x === undefined ? 'null' : "'" + String(x).replace(/'/g, "''") + "'";
const uuid = () => crypto.randomUUID();

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con346 = psql("select count(*) from pg_proc where proname = 'dichiarazioni_ingegnere_attive'") === '1';
  const con345 = psql("select count(*) from pg_proc where proname = 'firmatari_abilitati_attiva'") === '1';
  const conModelli = psql("select count(*) from pg_class where relname = 'modelli_pdf'") === '1';
  righe.push('database: ' + CONF.SMOKE_DB_NAME + (con346 ? ' CON sql/346' : ' SENZA sql/346') + (con345 ? ', con sql/345' : ', senza sql/345'));
  fs.mkdirSync(path.join(CARTELLA_OUT, 'pdf'), { recursive: true });
  // La copia locale non ha lo Storage: una storage.objects minima (solo nella
  // copia) così «Genera e salva in Chiusura» passa da registra_documento_commessa
  psqlAdmin(`create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now())`);

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), seg = primo('segreteria'), ing = primo('ingegnere'), ct = primo('capo_tecnico'), rapp = primo('rappresentante'), tec = primo('tecnico');
  if (!tit || !seg || !ing || !ct || !rapp || !tec) fermati('servono titolare, segreteria, ingegnere, capo tecnico, rappresentante e tecnico attivi');
  const nome = u => ((u.nome || '') + ' ' + (u.cognome || '')).trim();
  const fornitore = psql('select id from public.fornitori order by id limit 1');
  if (!fornitore) fermati('serve almeno un fornitore');
  const punti = psql("select k.id || ':' || k.foto_di_posa from public.lavorazioni_checklist k join public.lavorazioni l on l.id = k.lavorazione_id where l.codice = 'porte_rei' and k.attivo order by k.ordine, k.id").split('\n').filter(Boolean).map(x => ({ id: x.split(':')[0], foto: x.split(':')[1] === 'true' }));
  if (punti.length < 2) fermati('servono i punti della checklist di posa delle porte (sql/174)');

  // ── Dati di prova: commessa C1 con 10 porte complete, C2 con dati mancanti
  const ID = { cli: uuid(), sede: uuid(), pt1: uuid(), pt2: uuid(), sp1: uuid(), sr1: uuid(), sp2: uuid(), prev1: uuid(), prev2: uuid(), c1: uuid(), c2: uuid(), ord1: uuid(), dop: uuid(), diff: uuid(), impresa: uuid() };
  const pos1 = [], pos2 = [], fotoDoc = [];
  const datore = psql('select coalesce(sicurezza_datore_lavoro, \'\') from public.impostazioni where id = 1');
  const blocchiModello = conModelli ? psql("select coalesce((select blocchi::text from public.modelli_pdf where codice = 'dico_37_08'), '')") : '';
  const sqlDati = [];
  sqlDati.push(`set session_replication_role = replica;
    insert into public.clienti (id, ragione_sociale, piva, indirizzo, cap, citta, provincia, stato) values (${q(ID.cli)}, 'PROVA F21.2 Condominio Le Porte', '01234567890', 'Via dei Mille 1', '56100', 'Pisa', 'PI', 'attivo');
    insert into public.sedi_cliente (id, cliente_id, tipo, nome, via, civico, cap, citta, provincia) values (${q(ID.sede)}, ${q(ID.cli)}, 'operativa', 'Magazzino nord', 'Via del Cantiere', '10', '56121', 'Pisa', 'PI');
    insert into public.progetti_tecnici (id, cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato) values
      (${q(ID.pt1)}, ${q(ID.cli)}, ${q(rapp.id)}, 'PROVA F21.2 Dieci porte REI e rilevazione', 'porte_rei', 'Prova F21.2', 'approvato'),
      (${q(ID.pt2)}, ${q(ID.cli)}, ${q(rapp.id)}, 'PROVA F21.2 Due porte incomplete', 'porte_rei', 'Prova F21.2', 'approvato');
    insert into public.progetti_tecnici_schede (id, progetto_tecnico_id, famiglia, numero, dati) values
      (${q(ID.sp1)}, ${q(ID.pt1)}, 'porte_rei', 1, '{"rei":"rei_60"}'),
      (${q(ID.sr1)}, ${q(ID.pt1)}, 'rilevazione_incendi', 1, '{}'),
      (${q(ID.sp2)}, ${q(ID.pt2)}, 'porte_rei', 1, '{}');
    insert into public.progetti_tecnici_allegati (progetto_id, nome_file, storage_path, mime_type, dimensione, caricato_da) values
      (${q(ID.pt1)}, 'Progetto_impianto_rilevazione.pdf', 'prova/progetto.pdf', 'application/pdf', 1234, ${q(rapp.id)}),
      (${q(ID.pt1)}, 'Schema_impianto_as-built.pdf', 'prova/schema.pdf', 'application/pdf', 1234, ${q(rapp.id)});
    insert into public.preventivi (id, cliente_id, stato, totale_imponibile, iva_perc, note, data_emissione, anticipo_richiesto) values
      (${q(ID.prev1)}, ${q(ID.cli)}, 'accettato', 12000, 22, 'PROVA F21.2', current_date, false),
      (${q(ID.prev2)}, ${q(ID.cli)}, 'accettato', 2000, 22, 'PROVA F21.2', current_date, false);
    insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, prezzo_unitario) values
      (${q(ID.prev1)}, 'materiale', 'Porta tagliafuoco EI 60 a un battente, marcatura CE, UNI EN 1634-1', 'pz', 10, 800),
      (${q(ID.prev1)}, 'manodopera', 'Posa in opera di porte tagliafuoco', 'pz', 10, 150),
      (${q(ID.prev1)}, 'materiale', 'Centrale di rilevazione incendi a 2 loop, UNI 9795', 'pz', 1, 1500),
      (${q(ID.prev2)}, 'materiale', 'Porta tagliafuoco EI 60', 'pz', 2, 800);
    insert into public.commesse (id, anno, numero, cliente_id, sede_id, preventivo_id, progetto_tecnico_id, titolo, importo_imponibile, stato, data_inizio, cantiere_piano_zona) values
      (${q(ID.c1)}, 2099, 912, ${q(ID.cli)}, ${q(ID.sede)}, ${q(ID.prev1)}, ${q(ID.pt1)}, 'PROVA F21.2 dieci porte', 12000, 'fine_lavori', current_date - 20, 'Piano terra e primo'),
      (${q(ID.c2)}, 2099, 913, ${q(ID.cli)}, ${q(ID.sede)}, ${q(ID.prev2)}, ${q(ID.pt2)}, 'PROVA F21.2 dati mancanti', 2000, 'fine_lavori', current_date - 5, null);
    insert into public.commesse_storico (commessa_id, a_stato, tipo) values (${q(ID.c1)}, 'approvata', 'nascita'), (${q(ID.c2)}, 'approvata', 'nascita');
    insert into public.commesse_storico (commessa_id, da_stato, a_stato, tipo) values (${q(ID.c1)}, 'in_corso', 'fine_lavori', 'avanti'), (${q(ID.c2)}, 'in_corso', 'fine_lavori', 'avanti');
    insert into public.commesse_documenti (id, commessa_id, cartella, nome_file, storage_path, tipo_mime, caricato_da_nome) values
      (${q(ID.dop)}, ${q(ID.c1)}, 'certificati', 'DoP_porta_EI60_PROVA.pdf', ${q(ID.c1 + '/certificati/dop.pdf')}, 'application/pdf', 'Prova');
    insert into public.ordini_fornitori (id, commessa_id, codice, numero, fornitore_id, fornitore_ragione_sociale, data_ordine, arrivo_previsto, data_arrivo, stato, origine, importo) values
      (${q(ID.ord1)}, ${q(ID.c1)}, 'ORD-PROVA-F212', 99912, ${q(fornitore)}, 'PROVA Porte Srl', current_date - 30, current_date - 25, current_date - 25, 'arrivato', 'libero', 8000);`);
  for (let i = 1; i <= 10; i++) {
    const id = uuid(), cod = 'P-' + String(i).padStart(2, '0');
    pos1.push({ id, cod });
    sqlDati.push(`insert into public.progetti_tecnici_posizioni (id, progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values
      (${q(id)}, ${q(ID.pt1)}, ${q(ID.sp1)}, ${i}, ${q('Piano ' + (i <= 5 ? 'terra' : 'primo') + ', vano scala ' + i)}, 1, ${q(JSON.stringify({ larghezza: 90 + i, altezza: 210, rei: 'rei_60' }))});
      insert into public.ordini_fornitori_voci (ordine_id, posizione, descrizione, unita_misura, quantita, prezzo_unitario, lotto, posizione_codice, dop_documento_id) values
      (${q(ID.ord1)}, ${i}, 'Porta tagliafuoco EI 60 a un battente', 'pz', 1, 800, ${q('MATR-2026-' + String(i).padStart(3, '0'))}, ${q(cod)}, ${q(ID.dop)});`);
    for (const pu of punti) {
      let doc = null, fp = null;
      if (pu.foto) {
        doc = uuid(); fp = ID.c1 + '/cantiere/posa_' + cod + '_' + pu.id + '.jpg';
        fotoDoc.push(doc);
        sqlDati.push(`insert into public.commesse_documenti (id, commessa_id, cartella, nome_file, storage_path, tipo_mime, caricato_da_nome) values (${q(doc)}, ${q(ID.c1)}, 'cantiere', ${q('posa_' + cod + '_' + pu.id + '.jpg')}, ${q(fp)}, 'image/jpeg', 'Mario Posatore');`);
      }
      sqlDati.push(`insert into public.posizioni_posa (commessa_id, posizione_id, punto_id, esito, documento_id, foto_path, segnato_da_nome, segnato_il) values
        (${q(ID.c1)}, ${q(id)}, ${pu.id}, 'fatto', ${q(doc)}, ${q(fp)}, ${q(i % 2 ? 'Mario Posatore' : 'Luca Montatore')}, now() - interval '${12 - i} days');`);
    }
  }
  for (let i = 1; i <= 2; i++) {
    const id = uuid(), cod = 'P-' + String(i).padStart(2, '0');
    pos2.push({ id, cod });
    sqlDati.push(`insert into public.progetti_tecnici_posizioni (id, progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values
      (${q(id)}, ${q(ID.pt2)}, ${q(ID.sp2)}, ${i}, 'Corridoio ${i}', 1, '{"larghezza": 80, "altezza": 200}');`);
  }
  // una posizione di C2 con un solo punto fatto (checklist incompleta, nessun lotto)
  sqlDati.push(`insert into public.posizioni_posa (commessa_id, posizione_id, punto_id, esito, segnato_da_nome, segnato_il) values (${q(ID.c2)}, ${q(pos2[0].id)}, ${punti[punti.length - 1].id}, 'fatto', 'Mario Posatore', now() - interval '1 day');`);
  // differenza di misura su P-03 (misura reale) e documento dell'impresa (abilitazione D.M. 37/08)
  sqlDati.push(`insert into public.differenze_cantiere (id, commessa_id, numero, posizione_id, posizione_codice, tipo, causale, motivo, chi_paga, misura_prevista, larghezza_reale, altezza_reale, scarto_cm, foto_path, stato, segnalata_da_nome)
      values (${q(ID.diff)}, ${q(ID.c1)}, 1, ${q(pos1[2].id)}, 'P-03', 'misura', 'condizioni_cantiere', 'Vano più largo del rilievo', 'nessuno', '93 × 210 cm', 95, 211, 2, ${q(ID.c1 + '/cantiere/differenza_P-03.jpg')}, 'registrata', 'Mario Posatore');
    insert into public.documenti_team_subappalti (id, impresa, tipo, descrizione, nome_file, storage_path, data_rilascio, data_scadenza) values
      (${q(ID.impresa)}, true, 'abilitazione_dm37', 'PROVA F21.2', 'Visura_abilitazione_DM37_PROVA.pdf', 'impresa/toli/prova.pdf', current_date - 100, current_date + 300);
    update public.impostazioni set sicurezza_datore_lavoro = 'PROVA Legale Rappresentante' where id = 1;
    ${con345 ? `delete from public.firmatari_abilitati;
      insert into public.firmatari_abilitati (utente_id, tipo_documento, abilitazione, scadenza, principale) values
        (${q(tit.id)}, 'dichiarazione_posa', 'Responsabile tecnico PROVA F21.2', current_date + 365, true),
        (${q(tit.id)}, 'dichiarazione_conformita', 'Responsabile tecnico DM 37/08 PROVA F21.2', current_date + 365, true);` : ''}`);
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    ${con345 ? 'delete from public.firmatari_abilitati;' : ''}
    update public.impostazioni set sicurezza_datore_lavoro = ${q(datore || null)} where id = 1;
    ${conModelli && blocchiModello ? `update public.modelli_pdf set blocchi = ${q(blocchiModello)}::jsonb, revisione = 1 where codice = 'dico_37_08';` : ''}
    delete from public.documenti_team_subappalti where id = ${q(ID.impresa)};
    delete from public.differenze_cantiere where commessa_id in (${q(ID.c1)}, ${q(ID.c2)});
    delete from public.posizioni_posa where commessa_id in (${q(ID.c1)}, ${q(ID.c2)});
    delete from public.ordini_fornitori_voci where ordine_id = ${q(ID.ord1)};
    delete from public.ordini_fornitori where id = ${q(ID.ord1)};
    delete from public.commesse_documenti where commessa_id in (${q(ID.c1)}, ${q(ID.c2)});
    delete from storage.objects where name like ${q(ID.c1 + '/%')} or name like ${q(ID.c2 + '/%')};
    delete from public.commesse_storico where commessa_id in (${q(ID.c1)}, ${q(ID.c2)});
    delete from public.avvisi where rif_id in (${q(ID.c1)}, ${q(ID.c2)});
    delete from public.commesse where id in (${q(ID.c1)}, ${q(ID.c2)});
    delete from public.preventivi_voci where preventivo_id in (${q(ID.prev1)}, ${q(ID.prev2)});
    delete from public.preventivi where id in (${q(ID.prev1)}, ${q(ID.prev2)});
    delete from public.progetti_tecnici_posizioni where progetto_tecnico_id in (${q(ID.pt1)}, ${q(ID.pt2)});
    delete from public.progetti_tecnici_allegati where progetto_id = ${q(ID.pt1)};
    delete from public.progetti_tecnici_schede where progetto_tecnico_id in (${q(ID.pt1)}, ${q(ID.pt2)});
    delete from public.progetti_tecnici where id in (${q(ID.pt1)}, ${q(ID.pt2)});
    delete from public.sedi_cliente where id = ${q(ID.sede)};
    delete from public.clienti where id = ${q(ID.cli)};`);
  psqlAdmin(sqlDati.join('\n'));

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) && !(ammessi || []).includes(x.dove) && !(x.status === 400 && /relationship/.test(x.msg)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  const entra = async u => { const s = await apriSito(browser, url); sessioni.push(s); await login(s, u); return s; };
  // JPEG di prova per le foto (fatta da Chrome)
  {
    const s0 = await apriSito(browser, url);
    const dataUrl = await s0.page.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#c33'; x.fillRect(0, 0, 400, 300); x.fillStyle = '#fff'; x.font = '40px sans-serif'; x.fillText('FOTO PROVA', 60, 160); return c.toDataURL('image/jpeg', 0.8); });
    BACK.jpeg = Buffer.from(dataUrl.split(',')[1], 'base64');
    await chiudi(s0);
  }
  const apriFinestra = async (s, commessaId, tipo) => {
    await s.page.evaluate(async id => { await openCommessaDetail(id); }, commessaId);
    await attendiQuiete(s.stato, 1500);
    const b = await s.page.$(tipo === 'dico' ? '#cmd-dico-apri' : '#cmd-dichiarazione-apri');
    if (!b) return { bottone: false };
    await b.click();
    await attendiQuiete(s.stato, 2000);
    return statoFinestra(s);
  };
  const statoFinestra = s => s.page.evaluate(() => ({
    bottone: true, aperta: getComputedStyle(ge('m-dichiarazione-posa')).display !== 'none', titolo: ge('dmo-titolo').innerText,
    responsabile: ge('dmo-responsabile').value, gialli: Array.from(document.querySelectorAll('#dmo-avvisi .al2.w')).map(x => x.innerText),
    posizioni: document.querySelectorAll('#dmo-posizioni [data-dmo-posizione]').length,
    manca: Array.from(document.querySelectorAll('#dmo-posizioni [data-dmo-posizione]')).filter(x => /manca/.test(x.innerText)).map(x => x.dataset.dmoPosizione),
    salva: getComputedStyle(ge('dmo-salva')).display !== 'none',
    allegati: Array.from(document.querySelectorAll('#dmo-dico-allegati [data-dmo-allegato]')).map(x => x.dataset.dmoAllegato + (x.querySelector('input').checked ? ':si' : ':no')),
    impianto: ge('dmo-dico-impianto') ? ge('dmo-dico-impianto').value : '', norme: ge('dmo-dico-norme') ? ge('dmo-dico-norme').value : '',
    dichiarante: ge('dmo-dico-dichiarante') ? ge('dmo-dico-dichiarante').value : ''
  }));
  // PDF della finestra: testo grezzo (stringhe dei Tj), immagini; salvato nella cartella delle prove
  const pdfFinestra = async (s, nomeProva) => {
    const r = await s.page.evaluate(async () => {
      const p = await creaPdfDichiarazionePosa();
      if (!p) return null;
      const blob = p.blob || p.doc.output('blob');
      const buf = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return { nome: p.nomeFile, base64: btoa(bin) };
    });
    if (!r) return null;
    const buf = Buffer.from(r.base64, 'base64');
    fs.writeFileSync(path.join(CARTELLA_OUT, 'pdf', nomeProva + '_' + r.nome), buf);
    const testo = buf.toString('latin1');
    // jsPDF scrive il testo in chiaro: si leggono le stringhe dei Tj; le
    // immagini si contano dai disegni (/I.. Do: foto uguali = un solo oggetto)
    const stringhe = [];
    testo.replace(/\(((?:\\.|[^\\)])*)\)\s*Tj/g, (m, x) => { stringhe.push(x.replace(/\\\(/g, '(').replace(/\\\)/g, ')').replace(/\\\\/g, '\\')); return m; });
    return { nome: r.nome, testo: stringhe.join('\n'), immagini: (testo.match(/\/I\d+ Do/g) || []).length, byte: buf.length };
  };
  const contiene = (pdf, cosa) => cosa.filter(c => !pdf.testo.includes(c));

  try {
    // 1. Titolare: testi del modello della DiCo (iscrizione al registro) e i due PDF di C1
    const s1 = await entra(tit);
    if (con346 && conModelli) {
      const r = await s1.page.evaluate(async () => {
        const riga = (await leggiModelliPdf(true) || []).find(x => x.codice === 'dico_37_08');
        if (!riga) return { errore: 'modello dico_37_08 assente' };
        const testi = {}; riga.blocchi.forEach(b => { testi[b.chiave] = b.testo; });
        testi.impresa_registro = 'Camera di commercio di PROVA, n. REA PROVA-123';
        const { data, error } = await db.rpc('salva_testi_modello_pdf', { p_codice: 'dico_37_08', p_titolo: riga.titolo, p_testi: testi });
        await leggiModelliPdf(true);
        return { errore: error && error.message, revisione: data && data.revisione };
      });
      if (r.errore || r.revisione !== 2) KO('1. titolare, testi del modello della DiCo: ' + JSON.stringify(r));
      else righe.push('1. titolare: iscrizione al registro delle imprese scritta nel modello «dico_37_08» (Impostazioni > Modelli dei PDF), rev. 2');
    }
    const f1 = await apriFinestra(s1, ID.c1, 'posa');
    if (!f1.aperta || f1.posizioni !== 10 || f1.manca.length || f1.gialli.some(a => /📍|📷/.test(a))) KO('1. titolare, corretta posa C1: ' + JSON.stringify(f1));
    else righe.push('1. titolare: corretta posa della commessa con 10 porte, 10 posizioni senza «manca», nessun avviso' + (f1.responsabile ? ', responsabile «' + f1.responsabile + '»' : ''));
    const p1 = await pdfFinestra(s1, 'titolare');
    const attese1 = ['POSIZIONI POSATE IN OPERA', 'ALLEGATO FOTOGRAFICO', 'Rev. 1 del', 'P-01', 'P-10', 'MATR-2026-001', 'MATR-2026-010', 'DoP_porta_EI60_PROVA.pdf', 'Mario Posatore', 'Luca Montatore', 'REI 60', '(fonte: rilievo', '(misura reale dal', 'DICH.PROD'];
    if (!p1) KO('1. titolare: PDF della corretta posa non generato');
    else {
      const mancano = contiene(p1, attese1);
      const aMano = /manca/.test(p1.testo) || (con345 && /Nome e cognome/.test(p1.testo));
      if (!con345 && /Nome e cognome/.test(p1.testo)) righe.push('NOTA: senza sql/345 il responsabile tecnico non si propone: nel PDF resta «Nome e cognome» da scrivere a mano');
      if (mancano.length || aMano || p1.immagini !== 20) KO('1. PDF corretta posa C1: mancano ' + JSON.stringify(mancano) + ', da scrivere a mano ' + aMano + ', immagini ' + p1.immagini);
      else righe.push('1. PDF corretta posa (' + p1.nome + ', ' + Math.round(p1.byte / 1024) + ' kB): 10 posizioni con misura, classe con fonte, matricola, DoP, posatore e data, 20 foto della checklist, revisione, luogo e data stampati, nessun «manca» né campo da scrivere a mano');
    }
    await s1.page.evaluate(() => closeM('m-dichiarazione-posa'));
    const d1 = await apriFinestra(s1, ID.c1, 'dico');
    if (!d1.aperta || !/conformit/i.test(d1.titolo) || !/rilevazione/.test(d1.impianto) || !/UNI 9795/.test(d1.norme) || d1.allegati.some(a => /:no$/.test(a)) || d1.dichiarante !== 'PROVA Legale Rappresentante')
      KO('1. titolare, DiCo C1: ' + JSON.stringify(d1));
    else righe.push('1. titolare: DiCo con impianto «' + d1.impianto + '», norme «' + d1.norme + '», allegati trovati ' + d1.allegati.join(' '));
    if (!d1.gialli.some(a => /Uso dell'edificio non scelto/.test(a))) KO('1. titolare, DiCo: manca l\'avviso giallo dell\'uso dell\'edificio non scelto: ' + JSON.stringify(d1.gialli));
    else righe.push('1. titolare: uso dell\'edificio non scelto → avviso giallo «🏢 Uso dell\'edificio non scelto»');
    await s1.page.select('#dmo-dico-uso', 'commercio');
    const gialliDopo = await s1.page.evaluate(() => Array.from(document.querySelectorAll('#dmo-avvisi .al2.w')).map(x => x.innerText));
    if (gialliDopo.some(a => /Uso dell'edificio non scelto/.test(a))) KO('1. titolare, DiCo: avviso dell\'uso ancora visibile dopo la scelta');
    else righe.push('1. titolare: scelto «commercio» → l\'avviso dell\'uso sparisce');
    await s1.page.$eval('#dmo-dico-progettista', e => { e.value = 'Ing. PROVA Progettista'; });
    const pd1 = await pdfFinestra(s1, 'titolare');
    const attese1d = ['DICHIARAZIONE DI CONFORMIT', 'Impresa installatrice', '[X] nuovo impianto', '[X] commercio', 'Progetto_impianto_rilevazione.pdf', 'Schema_impianto_as-built.pdf', 'Visura_abilitazione_DM37_PROVA.pdf', 'Allegato A', 'Centrale di rilevazione', 'PROVA Legale Rappresentante', 'DICH.PROD'];
    attese1d.push('Documento rev. 1 del', 'titolare o legale rappresentante', 'verifiche di sicurezza e funzionalit');
    if (con346 && conModelli) attese1d.push('n. REA PROVA-123', 'Modello rev. 2');
    if (!pd1) KO('1. titolare: DiCo non generata');
    else {
      const mancano = contiene(pd1, attese1d);
      const aMano = /\bmanca\b/.test(pd1.testo);
      if (mancano.length || (con346 && conModelli && aMano) || !/^DiCo_37-08_/.test(pd1.nome)) KO('1. PDF DiCo C1: mancano ' + JSON.stringify(mancano) + ', «manca» ' + aMano + ', nome ' + pd1.nome);
      else righe.push('1. PDF DiCo (' + pd1.nome + '): impresa, impianto, «[X] nuovo impianto», uso, allegati obbligatori con i file, Allegato A con i materiali (le porte non spuntate: non hanno la DiCo)' + (con346 && conModelli ? ', modello rev. 2, nessun «manca»' : ' (senza sql/346: testi predefiniti, iscrizione al registro «manca»)'));
    }
    await s1.page.evaluate(() => closeM('m-dichiarazione-posa'));
    erroriJs(s1, 'titolare'); erroriRete(s1, 'titolare');
    await chiudi(s1);

    // 2. Segreteria: salva i due PDF in Chiusura; la revisione sale
    const s2 = await entra(seg);
    const f2 = await apriFinestra(s2, ID.c1, 'posa');
    if (!f2.aperta || f2.posizioni !== 10 || f2.manca.length || !f2.salva) KO('2. segreteria, corretta posa C1: ' + JSON.stringify(f2));
    const p2 = await pdfFinestra(s2, 'segreteria');
    if (!p2 || p2.immagini !== 20 || contiene(p2, attese1).length) KO('2. segreteria, PDF corretta posa: ' + (p2 ? 'immagini ' + p2.immagini + ' mancano ' + JSON.stringify(contiene(p2, attese1)) : 'non generato'));
    else righe.push('2. segreteria: stesso PDF della corretta posa (10 posizioni, 20 foto)');
    await s2.page.click('#dmo-salva');
    await attendiQuiete(s2.stato, 2500);
    const salvate = psql(`select count(*) from public.commesse_documenti where commessa_id = ${q(ID.c1)} and cartella = 'chiusura' and nome_file like 'Dichiarazione_messa_in_opera_%'`);
    if (salvate !== '1') KO('2. segreteria: corretta posa non salvata in Chiusura (' + salvate + ')');
    const d2 = await apriFinestra(s2, ID.c1, 'dico');
    await s2.page.select('#dmo-dico-uso', 'commercio');
    await s2.page.click('#dmo-salva');
    await attendiQuiete(s2.stato, 2500);
    const dico = psql(`select count(*) from public.commesse_documenti where commessa_id = ${q(ID.c1)} and cartella = 'chiusura' and nome_file like 'DiCo_37-08_%'`);
    if (dico !== '1' || !d2.aperta) KO('2. segreteria: DiCo non salvata in Chiusura (' + dico + ')');
    else righe.push('2. segreteria: «💾 Genera e salva in Chiusura» per la corretta posa e per la DiCo (2 file nella cartella Chiusura)');
    const f2b = await apriFinestra(s2, ID.c1, 'posa');
    const p2b = await pdfFinestra(s2, 'segreteria-rev2');
    if (!p2b || !p2b.testo.includes('Rev. 2 del')) KO('2. segreteria: la seconda dichiarazione non è rev. 2');
    else righe.push('2. segreteria: la dichiarazione generata di nuovo è «Rev. 2»');
    await s2.page.evaluate(() => closeM('m-dichiarazione-posa'));
    // C2: dati mancanti = avvisi gialli e «manca», nessun blocco
    const f3 = await apriFinestra(s2, ID.c2, 'posa');
    const p3 = await pdfFinestra(s2, 'segreteria-dati-mancanti');
    if (!f3.aperta || f3.manca.length !== 2 || !f3.gialli.some(a => /📍/.test(a) && /matricola o lotto|prodotto collegato/.test(a)) || !p3 || !p3.testo.includes('manca:'))
      KO('2. segreteria, commessa con dati mancanti: ' + JSON.stringify(f3) + (p3 ? '' : ' PDF non generato'));
    else righe.push('2. segreteria: commessa con dati mancanti → avviso giallo «📍 …» e «manca: …» nel PDF, che esce lo stesso (nessun blocco)');
    await s2.page.evaluate(() => closeM('m-dichiarazione-posa'));
    const d3 = await apriFinestra(s2, ID.c2, 'dico');
    if (!d3.aperta || !d3.gialli.some(a => /📎/.test(a))) KO('2. segreteria, DiCo con allegati mancanti: ' + JSON.stringify(d3));
    else righe.push('2. segreteria: DiCo senza progetto, schema e requisiti → avvisi gialli «📎 Allegato obbligatorio non trovato», nessun blocco');
    await s2.page.evaluate(() => closeM('m-dichiarazione-posa'));
    erroriJs(s2, 'segreteria'); erroriRete(s2, 'segreteria');
    await chiudi(s2);

    // 3. Ingegnere: pagina «📜 Certificati»
    const s3 = await entra(ing);
    await s3.page.evaluate(() => gotoPage('certificati-ingegnere'));
    await attendiQuiete(s3.stato, 2000);
    const card = await s3.page.evaluate(() => ge('ing-dichiarazioni') ? ge('ing-dichiarazioni').innerText : null);
    if (!con346) {
      if (card) KO('3. ingegnere senza sql/346: riquadro visibile: ' + card.slice(0, 100));
      else righe.push('3. ingegnere senza sql/346: nessun riquadro, pagina come prima');
    } else {
      if (!card || !card.includes('2099-912') && !card.includes('912')) KO('3. ingegnere: riquadro senza la commessa C1: ' + card);
      else righe.push('3. ingegnere: riquadro «📄 Dichiarazioni di fine lavori» con le commesse in fine lavori');
      await s3.page.evaluate(async id => { await apriDichiarazioneIngegnere(id, 'posa'); }, ID.c1);
      await attendiQuiete(s3.stato, 1500);
      const f4 = await statoFinestra(s3);
      const p4 = await pdfFinestra(s3, 'ingegnere');
      const attese4 = ['POSIZIONI POSATE IN OPERA', 'P-01', 'P-10', 'MATR-2026-007', 'Mario Posatore', 'ALLEGATO FOTOGRAFICO', 'posa_P-01_'];
      if (!f4.aperta || f4.salva || f4.posizioni !== 10 || !p4 || contiene(p4, attese4).length || p4.immagini !== 0)
        KO('3. ingegnere, corretta posa: ' + JSON.stringify(f4) + ' ' + (p4 ? JSON.stringify(contiene(p4, attese4)) + ' immagini ' + p4.immagini : 'PDF non generato'));
      else righe.push('3. ingegnere: corretta posa solo da scaricare, 10 posizioni con matricole e posatori, foto elencate per nome (le immagini le apre l\'ufficio)');
      await s3.page.evaluate(() => closeM('m-dichiarazione-posa'));
      await s3.page.evaluate(async id => { await apriDichiarazioneIngegnere(id, 'dico'); }, ID.c1);
      await attendiQuiete(s3.stato, 1500);
      await s3.page.select('#dmo-dico-uso', 'commercio');
      const pd4 = await pdfFinestra(s3, 'ingegnere');
      if (!pd4 || contiene(pd4, ['DICHIARAZIONE DI CONFORMIT', 'Visura_abilitazione_DM37_PROVA.pdf', 'Progetto_impianto_rilevazione.pdf', 'Centrale di rilevazione']).length) KO('3. ingegnere, DiCo: ' + (pd4 ? JSON.stringify(contiene(pd4, ['Visura_abilitazione_DM37_PROVA.pdf'])) : 'non generata'));
      else righe.push('3. ingegnere: DiCo generata dai dati della RPC (allegati del progetto e certificato dei requisiti compresi)' + (con345 && /Responsabile tecnico|\(/.test(pd4.testo) ? '' : ''));
      await s3.page.evaluate(() => closeM('m-dichiarazione-posa'));
      // l'ingegnere non legge le commesse direttamente (RLS invariata)
      const c3 = await s3.page.evaluate(async id => { const r = await db.from('commesse').select('id').eq('id', id); return (r.data || []).length; }, ID.c1);
      if (c3 !== 0) KO('3. ingegnere: legge la tabella commesse');
    }
    erroriJs(s3, 'ingegnere'); erroriRete(s3, 'ingegnere', ['/rpc/dichiarazioni_ingegnere_attive']);
    await chiudi(s3);

    // 4. Ruoli non ammessi: capo tecnico (nessun bottone; RPC rifiutata) e tecnico da console
    const s4 = await entra(ct);
    const f5 = await apriFinestra(s4, ID.c1, 'posa');
    const c4 = await s4.page.evaluate(async id => { const r = await db.rpc('dichiarazioni_dati_commessa', { p_commessa_id: id }); return r.error ? r.error.code : 'passata'; }, ID.c1);
    if (f5.bottone || (con346 && c4 !== '42501')) KO('4. capo tecnico: ' + JSON.stringify({ bottone: f5.bottone, rpc: c4 }));
    else righe.push('4. capo tecnico: nessun bottone delle dichiarazioni' + (con346 ? ', RPC dei dati rifiutata (42501)' : ''));
    erroriJs(s4, 'capo tecnico'); erroriRete(s4, 'capo tecnico', ['/rpc/dichiarazioni_dati_commessa']);
    await chiudi(s4);
    const s5 = await entra(tec);
    const c5 = await s5.page.evaluate(async id => {
      const a = await db.rpc('dichiarazioni_dati_commessa', { p_commessa_id: id });
      const b = await db.rpc('dichiarazioni_commesse_elenco');
      return { dati: a.error ? a.error.code : 'passata', elenco: b.error ? b.error.code : 'passata' };
    }, ID.c1);
    if (con346 && (c5.dati !== '42501' || c5.elenco !== '42501')) KO('4. tecnico da console: ' + JSON.stringify(c5));
    else if (con346) righe.push('4. tecnico da console: dati ed elenco rifiutati dal database (42501)');
    erroriJs(s5, 'tecnico'); erroriRete(s5, 'tecnico', ['/rpc/dichiarazioni_dati_commessa', '/rpc/dichiarazioni_commesse_elenco']);
    await chiudi(s5);
  } catch (e) {
    KO('ECCEZIONE: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try { pulisci(); } catch (e) { KO('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log('PDF di prova in ' + path.join(CARTELLA_OUT, 'pdf'));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
