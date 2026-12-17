#!/usr/bin/env node
// Dichiarazione parziale (js/37 e js/173, F21.6; sql/351).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>; il test
// mette e toglie i propri dati di prova). Servono sql/171 (posizioni) e
// sql/350 (documenti finali). Da far girare CON sql/351 e SENZA (dopo il
// 351-...-ROLLBACK): il test capisce da solo quale dei due.
// Dati: commessa in fine lavori (3.000 €) con 3 porte REI; P-01 e P-02 con
// matricola e DoP, P-03 con la matricola ma SENZA DoP (porta senza
// certificato).
// Con sql/351:
//  1. Segreteria: nella finestra della dichiarazione toglie P-03: motivo
//     proposto «Manca il certificato», avviso «Dichiarazione PARZIALE»; senza
//     motivo conferma (Annulla = niente PDF); il PDF esce «DICHIARAZIONE
//     PARZIALE» con la tabella delle escluse e il motivo stampato; «Genera e
//     salva in Chiusura» registra l'esclusa sul documento finale (aperta);
//     riquadro «📑 Documenti finali» con «🚫 Dichiarazione PARZIALE»;
//     avviso mensile: con il promemoria del mese scaduto riga in Cosa tocca a
//     me, «🔁 Ricordamelo tra un mese» la sposta.
//  2. Ingegnere: in «✍️ Da firmare» la riga dice che è parziale e quale
//     posizione è esclusa; da console non registra (42501).
//  3. Titolare: sotto la soglia nessuna riga; soglia della regola abbassata
//     → «Dichiarazioni parziali sopra la soglia» in Cosa tocca a me e in
//     ⚖️ Decisioni, «👁 Visto» la toglie.
//  4. Segreteria: dichiarazione completa → l'esclusa si chiude («Escluse poi
//     dichiarate»), niente più riga del mese.
//  5. Tecnico, rappresentante, Acquisti, capo tecnico da console: 42501.
// Senza sql/351: finestra e PDF come prima (nessun motivo, nessun «PARZIALE»),
// salvataggio come prima, nessuna riga nuova, nessun errore (solo il 404 di
// rpc/dichiarazione_parziale_attiva).
// PDF salvati in SMOKE_RISULTATI/pdf, mai nei Download.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node dichiarazione-parziale.spec.js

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
const PDF_PROVA = '%PDF-1.4\n% PROVA F21.6 dichiarazione parziale\n%%EOF\n';
const CONF = Object.assign({}, leggiEnv(process.env.SMOKE_ENV_FILE || '.smoke-locale.env'), process.env);
const CHROME = CONF.SMOKE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-dichiarazione-parziale');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F21.6';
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
    // F21.5: i link firmati restituiscono sempre lo stesso PDF di prova (impronta nota)
    if (metodo === 'GET' && p.startsWith('/storage/v1/object/sign/')) {
      stato.fotoLette = (stato.fotoLette || 0) + 1;
      return { status: 200, headers: Object.assign({ 'content-type': 'application/pdf' }, CORS), body: PDF_PROVA };
    }

    // F21.4: scaricare un file (download di supabase-js) = un PDF di prova
    if (metodo === 'GET' && /^\/storage\/v1\/object\/(authenticated\/)?[^/]+\/.+/.test(p) && !/^\/storage\/v1\/object\/(sign|public|info|list)\//.test(p)) {
      stato.scaricati = (stato.scaricati || 0) + 1;
      return { status: 200, headers: Object.assign({ 'content-type': 'application/pdf' }, CORS), body: PDF_PROVA };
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
  await page.setViewport({ width: stato.larghezza || LARGHEZZA, height: 900 });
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

async function apriSito(browser, url, larghezza) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { larghezza: larghezza, dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], rimossi: [], funzioni: [], percorso: null, agitoCome: 0, agitoComeValori: new Set() };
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






// ── Prova dichiarazione parziale (F21.6) ───────────────────────────────
const q = x => x === null || x === undefined ? 'null' : "'" + String(x).replace(/'/g, "''") + "'";
const uuid = () => crypto.randomUUID();
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  if (psql("select count(*) from pg_proc where proname = 'documenti_finali_attiva'") !== '1') fermati('serve sql/350 sulla copia');
  if (psql("select count(*) from pg_proc where proname = 'posizioni_cantiere_commessa'") !== '1') fermati('serve sql/171 sulla copia');
  const con351 = psql("select count(*) from pg_proc where proname = 'dichiarazione_parziale_attiva'") === '1';
  righe.push('database: ' + CONF.SMOKE_DB_NAME + (con351 ? ' CON sql/351' : ' SENZA sql/351'));
  fs.mkdirSync(path.join(CARTELLA_OUT, 'pdf'), { recursive: true });
  const storageCreato = psql("select to_regclass('storage.objects') is null") === 't';
  psqlAdmin(`create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now())`);
  const sogliaPrima = con351 ? psql("select coalesce(valore::text, 'null') from public.regole where chiave = 'soglia_parziale_titolare'") : '';

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), com = primo('commerciale'), ct = primo('capo_tecnico'), tec = primo('tecnico'), rapp = primo('rappresentante'),
        ing = primo('ingegnere'), tit = primo('titolare');
  if (!seg || !com || !ct || !tec || !rapp || !ing || !tit) fermati('servono segreteria, commerciale, capo tecnico, tecnico, rappresentante, ingegnere e titolare attivi');
  const fornitore = psql('select id from public.fornitori order by id limit 1');
  if (!fornitore) fermati('serve almeno un fornitore');

  // ── Dati di prova: 3 porte, P-03 senza certificato (DoP); P-04 rivelatore
  // di fumo (impianto di rilevazione: coperto dalla DiCo)
  const ID = { cli: uuid(), sede: uuid(), pt: uuid(), sp: uuid(), spr: uuid(), prev: uuid(), c: uuid(), ord: uuid(), dop: uuid() };
  const sqlDati = [`set session_replication_role = replica;
    insert into public.clienti (id, ragione_sociale, piva, indirizzo, cap, citta, provincia, stato) values (${q(ID.cli)}, 'PROVA F21.6 Condominio Arno', '01234567892', 'Via Arno 1', '56100', 'Pisa', 'PI', 'attivo');
    insert into public.sedi_cliente (id, cliente_id, tipo, nome, via, civico, cap, citta, provincia) values (${q(ID.sede)}, ${q(ID.cli)}, 'operativa', 'Palazzina B', 'Via Arno', '1', '56100', 'Pisa', 'PI');
    insert into public.progetti_tecnici (id, cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato) values
      (${q(ID.pt)}, ${q(ID.cli)}, ${q(rapp.id)}, 'PROVA F21.6 tre porte REI', 'porte_rei', 'Prova F21.6', 'approvato');
    insert into public.progetti_tecnici_schede (id, progetto_tecnico_id, famiglia, numero, dati) values (${q(ID.sp)}, ${q(ID.pt)}, 'porte_rei', 1, '{"rei":"rei_60"}'),
      (${q(ID.spr)}, ${q(ID.pt)}, 'rilevazione_incendi', 1, '{}');
    insert into public.progetti_tecnici_posizioni (id, progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values
      (${q(uuid())}, ${q(ID.pt)}, ${q(ID.spr)}, 4, 'Scala B, piano 1, corridoio', 1, '{}');
    insert into public.preventivi (id, cliente_id, stato, totale_imponibile, iva_perc, note, data_emissione, anticipo_richiesto) values
      (${q(ID.prev)}, ${q(ID.cli)}, 'accettato', 3000, 22, 'PROVA F21.6', current_date - 60, false);
    insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, prezzo_unitario) values
      (${q(ID.prev)}, 'materiale', 'Porta tagliafuoco EI 60 a un battente, marcatura CE', 'pz', 3, 800),
      (${q(ID.prev)}, 'manodopera', 'Posa in opera di porte tagliafuoco', 'pz', 3, 150);
    insert into public.commesse (id, anno, numero, cliente_id, sede_id, preventivo_id, progetto_tecnico_id, titolo, importo_imponibile, stato, data_inizio) values
      (${q(ID.c)}, 2099, 961, ${q(ID.cli)}, ${q(ID.sede)}, ${q(ID.prev)}, ${q(ID.pt)}, 'PROVA F21.6 tre porte', 3000, 'fine_lavori', current_date - 30);
    insert into public.commesse_storico (commessa_id, a_stato, tipo) values (${q(ID.c)}, 'approvata', 'nascita');
    insert into public.commesse_storico (commessa_id, da_stato, a_stato, tipo) values (${q(ID.c)}, 'in_corso', 'fine_lavori', 'avanti');
    insert into public.commesse_documenti (id, commessa_id, cartella, nome_file, storage_path, tipo_mime, caricato_da_nome) values
      (${q(ID.dop)}, ${q(ID.c)}, 'certificati', 'DoP_porta_EI60_PROVA.pdf', ${q(ID.c + '/certificati/dop.pdf')}, 'application/pdf', 'Prova');
    insert into public.ordini_fornitori (id, commessa_id, codice, numero, fornitore_id, fornitore_ragione_sociale, data_ordine, arrivo_previsto, data_arrivo, stato, origine, importo) values
      (${q(ID.ord)}, ${q(ID.c)}, 'ORD-PROVA-F216', 99961, ${q(fornitore)}, 'PROVA Porte Srl', current_date - 30, current_date - 25, current_date - 25, 'arrivato', 'libero', 2400);`];
  for (let i = 1; i <= 3; i++) {
    const cod = 'P-0' + i;
    sqlDati.push(`insert into public.progetti_tecnici_posizioni (id, progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values
      (${q(uuid())}, ${q(ID.pt)}, ${q(ID.sp)}, ${i}, ${q('Scala B, piano ' + i)}, 1, ${q(JSON.stringify({ larghezza: 90, altezza: 210, rei: 'rei_60' }))});
      insert into public.ordini_fornitori_voci (ordine_id, posizione, descrizione, unita_misura, quantita, prezzo_unitario, lotto, posizione_codice, dop_documento_id) values
      (${q(ID.ord)}, ${i}, 'Porta tagliafuoco EI 60 a un battente', 'pz', 1, 800, ${q('MATR-F216-00' + i)}, ${q(cod)}, ${i === 3 ? 'null' : q(ID.dop)});`);
  }
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    ${con351 && sogliaPrima ? `update public.regole set valore = ${sogliaPrima} where chiave = 'soglia_parziale_titolare';` : ''}
    delete from public.avvisi where rif_id in (${q(ID.c)}, ${q(ID.cli)});
    delete from public.scadenze where oggetto_tipo = 'commessa' and oggetto_id = ${q(ID.c)};
    delete from public.documenti_finali_storico where commessa_id = ${q(ID.c)};
    delete from public.documenti_finali where commessa_id = ${q(ID.c)};
    delete from storage.objects where name like ${q(ID.c + '/%')};
    delete from public.ordini_fornitori_voci where ordine_id = ${q(ID.ord)};
    delete from public.ordini_fornitori where id = ${q(ID.ord)};
    delete from public.commesse_documenti where commessa_id = ${q(ID.c)};
    delete from public.commesse_storico where commessa_id = ${q(ID.c)};
    delete from public.commesse where id = ${q(ID.c)};
    delete from public.preventivi_voci where preventivo_id = ${q(ID.prev)};
    delete from public.preventivi where id = ${q(ID.prev)};
    delete from public.progetti_tecnici_posizioni where progetto_tecnico_id = ${q(ID.pt)};
    delete from public.progetti_tecnici_schede where progetto_tecnico_id = ${q(ID.pt)};
    delete from public.progetti_tecnici where id = ${q(ID.pt)};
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
  const entra = async (u, larghezza) => { const s = await apriSito(browser, url, larghezza); sessioni.push(s); await login(s, u); return s; };
  const apriCommessa = async s => { await s.page.evaluate(async id => { await openCommessaDetail(id); }, ID.c); await attendiQuiete(s.stato, 2500); };
  const toccaAMe = async s => {
    await s.page.evaluate(async () => { if (typeof caricaToccaAMe === 'function') await caricaToccaAMe(); });
    await attendiQuiete(s.stato, 1500);
    return s.page.evaluate(() => Array.from(document.querySelectorAll('[id^="tam-"]')).map(x => x.innerText).join('\n'));
  };
  const box = s => s.page.evaluate(() => ge('cmd-documenti-finali') ? ge('cmd-documenti-finali').innerText : '');
  const clic = async (s, sel) => { await s.page.waitForSelector(sel, { timeout: 15000 }); await s.page.evaluate(x => document.querySelector(x).click(), sel); await attendiQuiete(s.stato, 1500); };
  const riga = () => con351 ? psql(`select coalesce((select parziale || '|' || coalesce(esclusioni -> 0 ->> 'posizione', '-') || '|' || coalesce(esclusioni -> 0 ->> 'motivo', '-') || '|' ||
      coalesce(esclusioni -> 0 ->> 'nota', '-') || '|' || jsonb_array_length(esclusioni_chiuse) || '|' || stato from public.documenti_finali where commessa_id = ${q(ID.c)} and tipo = 'corretta_posa'), 'nessuna')`) : '-';
  const finestra = s => s.page.evaluate(() => ({
    aperta: getComputedStyle(ge('m-dichiarazione-posa')).display !== 'none',
    posizioni: document.querySelectorAll('#dmo-posizioni [data-dmo-posizione]').length,
    aiuto: !!document.querySelector('[data-dmo-parziale-aiuto]'),
    motivo: document.querySelector('#dmo-posizioni [data-dmo-motivo]') ? document.querySelector('#dmo-posizioni [data-dmo-motivo]').value : null,
    gialli: Array.from(document.querySelectorAll('#dmo-avvisi .al2.w')).map(x => x.innerText)
  }));
  const togliP03 = s => s.page.evaluate(() => { document.querySelector('#dmo-posizioni [data-dmo-posizione="P-03"] input').click(); });
  // PDF della finestra: testo grezzo (stringhe dei Tj), salvato nella cartella delle prove
  const pdfFinestra = async (s, nomeProva) => {
    const r = await s.page.evaluate(async () => {
      const p = await creaPdfDichiarazionePosa();
      if (!p) return null;
      const blob = p.blob || p.doc.output('blob');
      const buf = new Uint8Array(await blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return { nome: p.nomeFile, base64: btoa(bin), esclusioni: p.esclusioni || null };
    });
    if (!r) return null;
    const buf = Buffer.from(r.base64, 'base64');
    fs.writeFileSync(path.join(CARTELLA_OUT, 'pdf', nomeProva + '_' + r.nome), buf);
    const stringhe = [];
    buf.toString('latin1').replace(/\(((?:\\.|[^\\)])*)\)\s*Tj/g, (m, x) => { stringhe.push(x.replace(/\\\(/g, '(').replace(/\\\)/g, ')').replace(/\\\\/g, '\\')); return m; });
    return { nome: r.nome, testo: stringhe.join('\n'), esclusioni: r.esclusioni };
  };
  const contiene = (pdf, cosa) => cosa.filter(c => !pdf.testo.includes(c));
  // quantità delle voci nelle tabelle LAVORAZIONI ESEGUITE e PRODOTTI E MATERIALI POSATI
  const quantita = pdf => ['Posa in opera di porte tagliafuoco', 'Porta tagliafuoco EI 60 a un battente, marcatura CE'].map(v => {
    const t = pdf.testo.split('\n'); const i = t.indexOf(v); return i >= 0 ? t[i + 1] + ' ' + t[i + 2] : 'manca';
  }).join(' / ');

  try {
    // 1. Segreteria: dichiarazione con P-03 esclusa
    const s1 = await entra(seg);
    await apriCommessa(s1);
    await clic(s1, '#cmd-dichiarazione-apri');
    await attendiQuiete(s1.stato, 1500);
    const f1 = await finestra(s1);
    if (!f1.aperta || f1.posizioni !== 4) KO('1. finestra della dichiarazione: ' + JSON.stringify(f1));
    await togliP03(s1);
    const f1b = await finestra(s1);
    if (con351) {
      if (!f1.aiuto || f1b.motivo !== 'manca_certificato' || !f1b.gialli.some(a => /Dichiarazione PARZIALE: una posizione esclusa \(P-03\)/.test(a)))
        KO('1. P-03 tolta: ' + JSON.stringify(f1b));
      else righe.push('1. segreteria: P-03 (porta senza DoP) tolta → motivo proposto «Manca il certificato o la DoP del prodotto», avviso giallo «Dichiarazione PARZIALE»');
      // senza motivo: conferma, Annulla = niente PDF
      await s1.page.evaluate(() => { const x = document.querySelector('#dmo-posizioni [data-dmo-motivo]'); x.value = ''; x.dispatchEvent(new Event('change')); });
      const f1c = await finestra(s1);
      s1.stato.dialoghi = []; s1.stato.rifiutaConfirm = true;
      const nullo = await s1.page.evaluate(async () => (await creaPdfDichiarazionePosa()) === null);
      s1.stato.rifiutaConfirm = false;
      if (!nullo || !s1.stato.dialoghi.some(d => /senza motivo: P-03/.test(d)) || !f1c.gialli.some(a => /Scegli il motivo dell'esclusione per P-03/.test(a)))
        KO('1. senza motivo: ' + JSON.stringify({ nullo, dialoghi: s1.stato.dialoghi, gialli: f1c.gialli }));
      else righe.push('1. segreteria: senza motivo avviso giallo e conferma «Creare lo stesso la dichiarazione parziale?» (Annulla = nessun PDF, nessun blocco)');
      await s1.page.evaluate(() => { const x = document.querySelector('#dmo-posizioni [data-dmo-motivo]'); x.value = 'manca_certificato'; x.dispatchEvent(new Event('change')); });
      await s1.page.type('#dmo-posizioni [data-dmo-nota-esclusione]', 'certificato EI 60 in arrivo');
      // P-04 (rivelatore, impianto con la DiCo): motivo proposto «Coperta da altra dichiarazione»
      await s1.page.evaluate(() => { document.querySelector('#dmo-posizioni [data-dmo-posizione="P-04"] input').click(); });
      const m4 = await s1.page.evaluate(() => { const x = document.querySelector('#dmo-posizioni [data-dmo-posizione="P-04"] [data-dmo-motivo]') ||
        document.querySelectorAll('#dmo-posizioni [data-dmo-motivo]')[1]; return x ? x.value : null; });
      if (m4 !== 'coperta_altra_dichiarazione') KO('1. P-04 (rilevazione) tolta: motivo proposto ' + m4);
      else righe.push('1. segreteria: P-04 (rivelatore, impianto con la DiCo) tolta → motivo proposto «Coperta da altra dichiarazione (es. DiCo dell\'impianto)»');
      const p1 = await pdfFinestra(s1, 'con351');
      const attese = ['DICHIARAZIONE PARZIALE DI CORRETTA MESSA IN OPERA', 'POSIZIONI ESCLUSE DALLA PRESENTE DICHIARAZIONE', 'Motivo dell\'esclusione', 'P-03', 'Manca il certificato o la DoP', 'P-01', 'MATR-F216-001',
        'P-04', 'Coperta da altra dichiarazione (es. DiCo dell\'impianto)'];
      if (!p1 || contiene(p1, attese).length || !/^Dichiarazione_messa_in_opera_PARZIALE_/.test(p1.nome) || /MATR-F216-003/.test(p1.testo)
          || !p1.esclusioni || p1.esclusioni.length !== 2 || p1.esclusioni[0].nota !== 'certificato EI 60 in arrivo' || quantita(p1) !== '2 pz / 2 pz')
        KO('1. PDF parziale: ' + JSON.stringify(p1 ? { nome: p1.nome, mancano: contiene(p1, attese), esclusioni: p1.esclusioni, quantita: quantita(p1) } : null));
      else righe.push('1. PDF «' + p1.nome + '»: titolo DICHIARAZIONE PARZIALE, tabella delle POSIZIONI ESCLUSE con P-03 (Manca il certificato) e P-04 (Coperta da altra dichiarazione) e il motivo stampato; lavorazioni e prodotti 2 pz su 3 (senza P-03)');
      s1.stato.dialoghi = [];
      await clic(s1, '#dmo-salva');
      await attendiQuiete(s1.stato, 3000);
      const r1 = riga();
      const nomeSalvato = psql(`select nome_file from public.commesse_documenti where commessa_id = ${q(ID.c)} and cartella = 'chiusura' order by caricato_il desc limit 1`);
      const n1 = psql(`select jsonb_array_length(esclusioni) from public.documenti_finali where commessa_id = ${q(ID.c)} and tipo = 'corretta_posa'`);
      if (r1 !== 'true|P-03|manca_certificato|certificato EI 60 in arrivo|0|in_raccolta' || n1 !== '2' || !/PARZIALE/.test(nomeSalvato)) KO('1. salvataggio: ' + r1 + ' ' + n1 + ' ' + nomeSalvato);
      else righe.push('1. segreteria: «Genera e salva in Chiusura» → ' + nomeSalvato + ', P-03 esclusa e aperta, P-04 coperta registrata (in raccolta, giro di F21.5 invariato)');
      const b1 = await box(s1);
      if (!/Dichiarazione PARZIALE/.test(b1) || !/P-03 · Scala B, piano 3: Manca il certificato o la DoP del prodotto — certificato EI 60 in arrivo/.test(b1)) KO('1. riquadro della commessa: ' + b1.slice(0, 700));
      else righe.push('1. riquadro «📑 Documenti finali»: «🚫 Dichiarazione PARZIALE» con P-03, motivo e nota, prossimo promemoria');
      // avviso mensile
      await s1.page.evaluate(() => gotoPage('dashboard'));
      await attendiQuiete(s1.stato, 2500);
      const t1 = await toccaAMe(s1);
      if (/Dichiarazioni parziali/.test(t1)) KO('1. riga del mese prima del mese: ' + t1.slice(0, 300));
      psqlAdmin(`set session_replication_role = replica; update public.documenti_finali set esclusioni_promemoria_il = current_date - 1 where commessa_id = ${q(ID.c)};`);
      const t1b = await toccaAMe(s1);
      if (!/Dichiarazioni parziali: posizioni ancora escluse/.test(t1b)) KO('1. riga del mese: ' + t1b.slice(0, 500));
      else righe.push('1. segreteria: dopo un mese «Dichiarazioni parziali: posizioni ancora escluse» in Cosa tocca a me (prima no)');
      await s1.page.evaluate(() => apriElencoDichiarazioniParziali());
      await attendiQuiete(s1.stato, 1200);
      await s1.page.evaluate(() => Array.from(document.querySelectorAll('#m-dich-parziali button')).find(b => /Ricordamelo/.test(b.textContent)).click());
      await attendiQuiete(s1.stato, 1500);
      const r1c = psql(`select esclusioni_promemoria_il = ((now() at time zone 'Europe/Rome')::date + interval '1 month')::date from public.documenti_finali where commessa_id = ${q(ID.c)}`);
      const t1c = await toccaAMe(s1);
      if (r1c !== 't' || /Dichiarazioni parziali/.test(t1c)) KO('1. ricordamelo tra un mese: ' + r1c);
      else righe.push('1. segreteria: «🔁 Ricordamelo tra un mese» sposta il promemoria e la riga sparisce');
    } else {
      const html = await s1.page.evaluate(() => ge('dmo-posizioni').innerHTML);
      if (f1.aiuto || f1b.motivo !== null || f1b.gialli.some(a => /PARZIALE/.test(a)) || /data-dmo-motivo/.test(html)) KO('1. senza sql/351: finestra diversa ' + JSON.stringify(f1b));
      else righe.push('1. senza sql/351: P-03 tolta come prima (nessun motivo, nessun avviso nuovo)');
      const p1 = await pdfFinestra(s1, 'senza351');
      if (!p1 || /PARZIALE|POSIZIONI ESCLUSE/.test(p1.testo) || !/DICHIARAZIONE DI CORRETTA MESSA IN OPERA/.test(p1.testo) || /PARZIALE/.test(p1.nome) || p1.esclusioni || quantita(p1) !== '3 pz / 3 pz') KO('1. senza sql/351: PDF ' + (p1 && p1.nome) + ' ' + (p1 && quantita(p1)));
      else righe.push('1. senza sql/351: PDF come prima (' + p1.nome + ', quantità 3 pz come prima)');
      await clic(s1, '#dmo-salva');
      await attendiQuiete(s1.stato, 3000);
      const n = psql(`select count(*) from public.commesse_documenti where commessa_id = ${q(ID.c)} and cartella = 'chiusura'`);
      const b1 = await s1.page.evaluate(() => document.querySelectorAll('[data-dich-parziale]').length);
      if (n !== '1' || b1) KO('1. senza sql/351: salvataggio ' + n + ' ' + b1);
      else righe.push('1. senza sql/351: «Genera e salva in Chiusura» come prima, nessun riquadro nuovo');
      await s1.page.evaluate(() => gotoPage('dashboard'));
      await attendiQuiete(s1.stato, 2500);
      if (/Dichiarazioni parziali/.test(await toccaAMe(s1))) KO('1. senza sql/351: riga in Cosa tocca a me');
    }
    erroriJs(s1, 'segreteria'); erroriRete(s1, 'segreteria');
    await chiudi(s1);

    if (con351) {
      // 2. Ingegnere: «Da firmare» dice che è parziale
      const doc = psql(`select id from public.commesse_documenti where commessa_id = ${q(ID.c)} and cartella = 'chiusura' order by caricato_il desc limit 1`);
      psqlAdmin(`set session_replication_role = replica; update public.documenti_finali set stato = 'da_firmare', stato_dal = now(), documento_id = ${q(doc)}, impronta_sha256 = ${q(sha(PDF_PROVA))},
        dimensione = ${Buffer.byteLength(PDF_PROVA)}, controllato_da_nome = 'Prova', controllato_il = now(), mancanze_al_controllo = 0 where commessa_id = ${q(ID.c)};`);
      const s2 = await entra(ing);
      await s2.page.evaluate(() => gotoPage('certificati-ingegnere'));
      await attendiQuiete(s2.stato, 3000);
      const b2 = await s2.page.evaluate(() => ge('ing-da-firmare') ? ge('ing-da-firmare').innerText : '');
      if (!/Dichiarazione PARZIALE: escluse P-03 · Scala B, piano 3: Manca il certificato o la DoP del prodotto/.test(b2)) KO('2. ingegnere, da firmare: ' + b2.slice(0, 500));
      else righe.push('2. ingegnere: in «✍️ Da firmare» «🚫 Dichiarazione PARZIALE: escluse P-03 … Manca il certificato»');
      if (/P-04 ·/.test(b2) || !/coperte da altra dichiarazione: P-04/.test(b2)) KO('2. ingegnere, da firmare: P-04 coperta ' + b2.slice(0, 500));
      else righe.push('2. ingegnere: P-04 a parte, «coperte da altra dichiarazione: P-04» (non tra le escluse aperte)');
      // un altro PDF in giro di firma: niente riga PARZIALE, «Parziale: rigenerata»
      psqlAdmin(`set session_replication_role = replica; update public.documenti_finali set documento_id = ${q(ID.dop)} where commessa_id = ${q(ID.c)};`);
      await s2.page.evaluate(async () => { await caricaDaFirmareIngegnere(); });
      await attendiQuiete(s2.stato, 2500);
      const b2b = await s2.page.evaluate(() => ge('ing-da-firmare') ? ge('ing-da-firmare').innerText : '');
      psqlAdmin(`set session_replication_role = replica; update public.documenti_finali set documento_id = ${q(doc)} where commessa_id = ${q(ID.c)};`);
      if (/Dichiarazione PARZIALE: escluse/.test(b2b) || !/Parziale: rigenerata/.test(b2b)) KO('2. ingegnere, altro PDF in firma: ' + b2b.slice(0, 500));
      else righe.push('2. ingegnere: con un altro PDF in giro di firma niente elenco delle escluse, solo «ℹ️ Parziale: rigenerata»');
      const r2 = await s2.page.evaluate(async (c, d) => {
        const a = await db.rpc('registra_dichiarazione_parziale', { p_commessa_id: c, p_tipo: 'corretta_posa', p_documento_id: d, p_esclusioni: [] });
        const b = await db.rpc('segna_parziale_vista', { p_id: '00000000-0000-0000-0000-000000000000' });
        return [a.error ? a.error.code : 'passata', b.error ? b.error.code : 'passata'];
      }, ID.c, doc);
      if (r2.some(x => x !== '42501')) KO('2. ingegnere da console: ' + JSON.stringify(r2));
      else righe.push('2. ingegnere da console: registrare o chiudere le escluse e «Visto» rifiutati dal database (42501)');
      erroriJs(s2, 'ingegnere'); erroriRete(s2, 'ingegnere', ['/rpc/registra_dichiarazione_parziale', '/rpc/segna_parziale_vista']);
      await chiudi(s2);

      // 3. Titolare: soglia
      const s3 = await entra(tit);
      const t3 = await toccaAMe(s3);
      if (/sopra la soglia/.test(t3)) KO('3. titolare sotto la soglia: riga presente');
      psqlAdmin(`update public.regole set valore = 1000 where chiave = 'soglia_parziale_titolare'`);
      const t3b = await toccaAMe(s3);
      await s3.page.evaluate(() => gotoPage('decisioni'));
      await attendiQuiete(s3.stato, 3000);
      const dec = await s3.page.evaluate(() => ge('pg-decisioni') ? ge('pg-decisioni').innerText : '');
      if (!/Dichiarazioni parziali sopra la soglia/.test(t3b) || !/Dichiarazioni parziali sopra la soglia/.test(dec)) KO('3. titolare sopra la soglia: ' + JSON.stringify({ tam: t3b.slice(0, 300), dec: dec.slice(0, 300) }));
      else righe.push('3. titolare: commessa da 3.000 € sotto la soglia (10.000) nessuna riga; con la soglia a 1.000 € «Dichiarazioni parziali sopra la soglia» in Cosa tocca a me e in ⚖️ Decisioni');
      await s3.page.evaluate(() => apriElencoDichiarazioniParziali());
      await attendiQuiete(s3.stato, 1200);
      await s3.page.evaluate(() => Array.from(document.querySelectorAll('#m-dich-parziali button')).find(b => /Visto/.test(b.textContent)).click());
      await attendiQuiete(s3.stato, 1500);
      const r3 = psql(`select (esclusioni_vista_titolare_il is not null) || '|' || coalesce(esclusioni_vista_titolare_da_nome, '-') from public.documenti_finali where commessa_id = ${q(ID.c)}`);
      await s3.page.evaluate(() => { closeM('m-dich-parziali'); gotoPage('dashboard'); });
      await attendiQuiete(s3.stato, 2000);
      const t3c = await toccaAMe(s3);
      if (!/^true\|/.test(r3) || /sopra la soglia/.test(t3c)) KO('3. visto: ' + r3);
      else righe.push('3. titolare: «👁 Visto» registrato con il nome di chi l\'ha visto e la riga sparisce');
      erroriJs(s3, 'titolare'); erroriRete(s3, 'titolare');
      await chiudi(s3);

      // 4. Segreteria: dichiarazione completa chiude l'esclusa
      const s4 = await entra(seg);
      await apriCommessa(s4);
      await clic(s4, '#cmd-dichiarazione-apri');
      await attendiQuiete(s4.stato, 1500);
      const p4 = await pdfFinestra(s4, 'con351_completa');
      if (!p4 || /PARZIALE|POSIZIONI ESCLUSE/.test(p4.testo) || quantita(p4) !== '3 pz / 3 pz') KO('4. PDF completo: ' + (p4 && p4.nome) + ' ' + (p4 && quantita(p4)));
      else righe.push('4. PDF completo «' + p4.nome + '»: nessuna esclusa, quantità 3 pz come prima');
      await clic(s4, '#dmo-salva');
      await attendiQuiete(s4.stato, 3000);
      const r4 = riga();
      const b4 = await box(s4);
      if (r4 !== 'false|-|-|-|1|da_firmare' || !/Escluse poi dichiarate \(1\)/.test(b4) || /Dichiarazione PARZIALE/.test(b4)) KO('4. dichiarazione completa: ' + r4 + ' ' + b4.slice(0, 400));
      else righe.push('4. segreteria: dichiarazione completa salvata → P-03 chiusa («Escluse poi dichiarate (1)»), niente più parziale');
      psqlAdmin(`set session_replication_role = replica; update public.documenti_finali set esclusioni_promemoria_il = null where commessa_id = ${q(ID.c)};`);
      erroriJs(s4, 'segreteria'); erroriRete(s4, 'segreteria');
      await chiudi(s4);

      // 5. Ruoli non ammessi da console
      for (const [u, chi, legge] of [[tec, 'tecnico', false], [rapp, 'rappresentante', false], [com, 'Acquisti', false], [ct, 'capo tecnico', true]]) {
        const s5 = await entra(u);
        const r5 = await s5.page.evaluate(async c => {
          const id = '00000000-0000-0000-0000-000000000000';
          const a = await db.rpc('registra_dichiarazione_parziale', { p_commessa_id: c, p_tipo: 'corretta_posa', p_documento_id: id, p_esclusioni: [{ posizione: 'P-03' }] });
          const b = await db.rpc('dichiarazioni_parziali', {});
          const d = await db.rpc('rinvia_promemoria_parziale', { p_id: id });
          const e = await db.rpc('segna_parziale_vista', { p_id: id });
          return [a, b, d, e].map(x => x.error ? x.error.code : 'passata');
        }, ID.c);
        const atteso = ['42501', legge ? 'passata' : '42501', '42501', '42501'];
        if (JSON.stringify(r5) !== JSON.stringify(atteso)) KO('5. ' + chi + ' da console: ' + JSON.stringify(r5));
        else righe.push('5. ' + chi + ' da console: ' + (legge ? 'legge l\'elenco, ' : '') + 'registrare, rinviare e «Visto» rifiutati dal database (42501)');
        erroriJs(s5, chi);
        await chiudi(s5);
      }
    } else {
      const s3 = await entra(tit);
      if (/Dichiarazioni parziali/.test(await toccaAMe(s3))) KO('3. senza sql/351: riga del titolare');
      else righe.push('3. senza sql/351: titolare senza righe nuove');
      erroriJs(s3, 'titolare'); erroriRete(s3, 'titolare');
      await chiudi(s3);
    }
  } catch (e) {
    KO('ECCEZIONE: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try { pulisci(); } catch (e) { KO('pulizia: ' + e.message); }
    try { if (storageCreato) psqlAdmin('drop table if exists storage.objects'); } catch (e) { KO('pulizia dello storage: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
