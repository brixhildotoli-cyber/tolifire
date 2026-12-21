#!/usr/bin/env node
// F21.9 Revisioni del documento finale (js/175, js/37; sql/356).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA con
// sql/350, 351, 353 e, per la prova con le revisioni, 356: SMOKE_REST_URL di un
// PostgREST sulla copia e SMOKE_DB_NAME=<copia>; il test mette e toglie i
// propri dati di prova). Da far girare CON sql/356 e SENZA: capisce da solo.
// Dati: commessa A in fine lavori, fatture tutte pagate, dichiarazione di
// corretta posa Rev. 0 già firmata e CONSEGNATA via PEC; commessa B con la
// corretta posa firmata ieri (per i «Firmati negli ultimi 30 giorni»).
// Con sql/356:
//  1. Segreteria (commessa A): «🔁 Nuova revisione» sotto il documento
//     consegnato; senza motivo niente; motivo «Matricola o lotto da
//     correggere» + nota → Rev. 1 «In raccolta», bollino «Rev. 1»,
//     «🗄 Revisioni sostituite (1)» con la Rev. 0 consegnata, avviso giallo
//     «ancora quello della Rev. 0»; «📨 Manda al controllo» chiede conferma
//     (Annulla = resta in raccolta, nessun blocco);
//  2. Segreteria: la prima dichiarazione era stata rigenerata (il cliente ha
//     la «Rev. 2»): la correzione si apre come «revisione 3», il PDF stampa
//     «Rev. 3» e «REVISIONE 3: sostituisce la Rev. 2 del …, consegnata il …»
//     con il motivo (numero e data come stampati, mai «Rev. 0»);
//     «Genera e salva» → avviso giallo sparito, manda al controllo;
//  3. Capo tecnico: manda alla firma (giro di sempre);
//  4. Ingegnere: in «✍️ Da firmare» «🔁 Rev. 1: sostituisce la Rev. 0 già
//     firmata. Motivo: …», carica il firmato → firmato;
//  5. Segreteria: consegna PEC della Rev. 1 SENZA domande sul saldo (cliente
//     ha già pagato) → consegnato; archivio con la Rev. 0 com'era;
//  6. Ingegnere: tra i firmati degli ultimi 30 giorni «🔁 Nuova revisione»
//     sulla commessa B → Rev. 1 e avviso «Nuova revisione…» alla segreteria;
//  7. Da console: capo tecnico, tecnico, rappresentante, Acquisti, contabile
//     42501 dal database.
// Senza sql/356: nessun bottone né riga nuova, dichiarazione «revisione N»
// come prima, nessun errore (solo il 404 di rpc/revisioni_documento_finale_attiva).
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node revisioni-documento-finale.spec.js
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
// un PDF diverso per ogni percorso (impronte diverse)
const pdfDi = nome => '%PDF-1.4\n% PROVA F21.9 ' + nome + '\n%%EOF\n';
const CONF = Object.assign({}, leggiEnv(process.env.SMOKE_ENV_FILE || '.smoke-locale.env'), process.env);
const CHROME = CONF.SMOKE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-revisioni-documento-finale');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F21.9';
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
      const nome = decodeURIComponent(p.replace(/^\/storage\/v1\/object\/sign\/[^/]+\//, '')).split('/').pop();
      return { status: 200, headers: Object.assign({ 'content-type': 'application/pdf' }, CORS), body: pdfDi(nome) };
    }

    // F21.4: scaricare un file (download di supabase-js) = un PDF di prova
    if (metodo === 'GET' && /^\/storage\/v1\/object\/(authenticated\/)?[^/]+\/.+/.test(p) && !/^\/storage\/v1\/object\/(sign|public|info|list)\//.test(p)) {
      stato.scaricati = (stato.scaricati || 0) + 1;
      return { status: 200, headers: Object.assign({ 'content-type': 'application/pdf' }, CORS), body: pdfDi(decodeURIComponent(p).split('/').pop()) };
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







// ── Prova revisioni del documento finale (F21.9) ──────────────────────
const q = x => x === null || x === undefined ? 'null' : "'" + String(x).replace(/'/g, "''") + "'";
const uuid = () => crypto.randomUUID();
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

async function rpcCome(u, funzione, corpo) {
  const r = await fetch(BACK.rest + '/rpc/' + funzione, { method: 'POST', headers: { Authorization: 'Bearer ' + tokenDi(u), Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(corpo || {}) });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (e) { j = null; }
  return { status: r.status, code: j && j.code, message: j && j.message, data: r.ok ? j : null };
}

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  if (psql("select count(*) from pg_proc where proname in ('documenti_finali_attiva', 'dichiarazione_parziale_attiva', 'fattura_finale_saldo_attiva')") !== '3') fermati('servono sql/350, 351 e 353 sulla copia');
  const con356 = psql("select to_regprocedure('public.revisioni_documento_finale_attiva()') is not null") === 't';
  const storageCreato = psql("select to_regclass('storage.objects') is null") === 't';
  psqlAdmin(`create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now())`);

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const ing = primo('ingegnere'), ct = primo('capo_tecnico'), seg = primo('segreteria');
  const tec = primo('tecnico'), rap = primo('rappresentante'), com = primo('commerciale'), cont = primo('contabile');
  if (!ing || !ct || !seg) fermati('servono ingegnere, capo tecnico e segreteria attivi');

  const ID = { aBozza: uuid(), cli: uuid(), prevA: uuid(), prevB: uuid(), a: uuid(), b: uuid(), aPdf: uuid(), aFirm: uuid(), bPdf: uuid(), bFirm: uuid(), dA: uuid(), dB: uuid(), fAnt: uuid(), fFin: uuid() };
  const pathA = ID.a + '/chiusura/1_Dichiarazione_messa_in_opera_2099-971_PROVA.pdf';
  const pathAF = ID.a + '/chiusura/2_FIRMATO_dmo971.pdf';
  const pathB = ID.b + '/chiusura/1_Dichiarazione_messa_in_opera_2099-972_PROVA.pdf';
  const pathBF = ID.b + '/chiusura/2_FIRMATO_dmo972.pdf';
  const pdfA = pdfDi(pathA.split('/').pop()), pdfB = pdfDi(pathB.split('/').pop());
  const comm = q(ID.a) + ',' + q(ID.b);
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.avvisi where rif_id in (${comm});
    delete from public.scadenze where oggetto_tipo = 'commessa' and oggetto_id in (${comm});
    delete from public.documenti_finali_storico where commessa_id in (${comm});
    delete from public.documenti_finali where commessa_id in (${comm});
    delete from storage.objects where split_part(name, '/', 1) in (${comm});
    delete from public.commesse_documenti where commessa_id in (${comm});
    delete from public.fatture_scadenze where fattura_id in (${q(ID.fAnt)}, ${q(ID.fFin)});
    delete from public.fatture where id in (${q(ID.fAnt)}, ${q(ID.fFin)});
    delete from public.commesse_storico where commessa_id in (${comm});
    delete from public.commesse where id in (${comm});
    delete from public.preventivi where id in (${q(ID.prevA)}, ${q(ID.prevB)});
    delete from public.clienti where id = ${q(ID.cli)};`);
  psqlAdmin(`set session_replication_role = replica;
    insert into public.clienti (id, ragione_sociale, piva, indirizzo, cap, citta, provincia, stato) values (${q(ID.cli)}, 'PROVA F21.9 Condominio Serchio', '01234567892', 'Via Serchio 1', '56100', 'Pisa', 'PI', 'attivo');
    insert into public.preventivi (id, cliente_id, stato, totale_imponibile, iva_perc, note, data_emissione, anticipo_richiesto) values
      (${q(ID.prevA)}, ${q(ID.cli)}, 'accettato', 3000, 22, 'PROVA F21.9 A', current_date - 90, false),
      (${q(ID.prevB)}, ${q(ID.cli)}, 'accettato', 3000, 22, 'PROVA F21.9 B', current_date - 90, false);
    insert into public.commesse (id, anno, numero, cliente_id, preventivo_id, titolo, importo_imponibile, stato, data_inizio) values
      (${q(ID.a)}, 2099, 971, ${q(ID.cli)}, ${q(ID.prevA)}, 'PROVA F21.9 A porte REI', 3000, 'fine_lavori', current_date - 40),
      (${q(ID.b)}, 2099, 972, ${q(ID.cli)}, ${q(ID.prevB)}, 'PROVA F21.9 B porte REI', 3000, 'fine_lavori', current_date - 40);
    insert into public.commesse_storico (commessa_id, da_stato, a_stato, tipo, cambiato_il) values
      (${q(ID.a)}, 'in_corso', 'fine_lavori', 'avanti', now() - interval '20 days'), (${q(ID.b)}, 'in_corso', 'fine_lavori', 'avanti', now() - interval '20 days');
    insert into public.fatture (id, numero, anno, progressivo, cliente_id, commessa_id, preventivo_id, imponibile, totale, stato, tipo_documento, origine, stato_pagamento, split_payment) values
      (${q(ID.fAnt)}, '2099/9711', 2099, 9711, ${q(ID.cli)}, ${q(ID.a)}, ${q(ID.prevA)}, 1000, 1220, 'emessa', 'fattura', 'anticipo', 'pagata', false),
      (${q(ID.fFin)}, '2099/9712', 2099, 9712, ${q(ID.cli)}, ${q(ID.a)}, null, 2000, 2440, 'emessa', 'fattura', 'finale', 'pagata', false);
    insert into public.commesse_documenti (id, commessa_id, cartella, nome_file, storage_path, caricato_da, caricato_da_nome, dimensione, tipo_mime, caricato_il) values
      (${q(ID.aBozza)}, ${q(ID.a)}, 'chiusura', 'Dichiarazione_messa_in_opera_2099-971_PROVA_prima.pdf', ${q(ID.a + '/chiusura/0_prima.pdf')}, ${q(seg.id)}, 'Prova', 50, 'application/pdf', now() - interval '8 days'),
      (${q(ID.aPdf)}, ${q(ID.a)}, 'chiusura', 'Dichiarazione_messa_in_opera_2099-971_PROVA.pdf', ${q(pathA)}, ${q(seg.id)}, 'Prova', ${Buffer.byteLength(pdfA)}, 'application/pdf', now() - interval '6 days'),
      (${q(ID.aFirm)}, ${q(ID.a)}, 'chiusura', 'FIRMATO_dmo971.pdf', ${q(pathAF)}, ${q(ing.id)}, 'Ingegnere Prova', 900, 'application/pdf', now() - interval '5 days'),
      (${q(ID.bPdf)}, ${q(ID.b)}, 'chiusura', 'Dichiarazione_messa_in_opera_2099-972_PROVA.pdf', ${q(pathB)}, ${q(seg.id)}, 'Prova', ${Buffer.byteLength(pdfB)}, 'application/pdf', now() - interval '3 days'),
      (${q(ID.bFirm)}, ${q(ID.b)}, 'chiusura', 'FIRMATO_dmo972.pdf', ${q(pathBF)}, ${q(ing.id)}, 'Ingegnere Prova', 900, 'application/pdf', now() - interval '1 day');
    insert into storage.objects (bucket_id, name, owner_id) values ('commesse-documenti', ${q(pathA)}, ${q(seg.id)}), ('commesse-documenti', ${q(pathAF)}, ${q(ing.id)}),
      ('commesse-documenti', ${q(pathB)}, ${q(seg.id)}), ('commesse-documenti', ${q(pathBF)}, ${q(ing.id)});
    insert into public.documenti_finali (id, commessa_id, tipo, stato, stato_dal, documento_id, impronta_sha256, dimensione, controllato_da, controllato_da_nome, controllato_il, mancanze_al_controllo,
        firmato_documento_id, firmato_formato, firmato_impronta_sha256, firmato_da, firmato_da_nome, firmato_il, saldo_da_incassare,
        inviato_canale, inviato_destinatario, inviato_il, inviato_da, inviato_da_nome, inviato_registrato_il) values
      (${q(ID.dA)}, ${q(ID.a)}, 'corretta_posa', 'inviato', now() - interval '3 days', ${q(ID.aPdf)}, ${q(sha(pdfA))}, ${Buffer.byteLength(pdfA)}, ${q(ct.id)}, 'Capo Prova', now() - interval '6 days', 0,
        ${q(ID.aFirm)}, 'pades', ${q('c'.repeat(64))}, ${q(ing.id)}, 'Ingegnere Prova', now() - interval '5 days', 0,
        'pec', 'serchio@pec.it', current_date - 3, ${q(seg.id)}, 'Segreteria Prova', now() - interval '3 days'),
      (${q(ID.dB)}, ${q(ID.b)}, 'corretta_posa', 'firmato', now() - interval '1 day', ${q(ID.bPdf)}, ${q(sha(pdfB))}, ${Buffer.byteLength(pdfB)}, ${q(ct.id)}, 'Capo Prova', now() - interval '2 days', 0,
        ${q(ID.bFirm)}, 'pades', ${q('d'.repeat(64))}, ${q(ing.id)}, 'Ingegnere Prova', now() - interval '1 day', null,
        null, null, null, null, null, null);
    insert into public.documenti_finali_storico (documento_finale_id, commessa_id, da_stato, a_stato, passo, nota, cambiato_da_nome, cambiato_da_ruolo, cambiato_il) values
      (${q(ID.dA)}, ${q(ID.a)}, 'firmato', 'inviato', 'invio', 'PEC a serchio@pec.it', 'Segreteria Prova', 'segreteria', now() - interval '3 days');`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) && !(ammessi || []).includes(x.dove) && !(x.status === 400 && /relationship/.test(x.msg)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  const entra = async (u, larghezza) => { const s = await apriSito(browser, url, larghezza); sessioni.push(s); await login(s, u); return s; };
  const apriCommessa = async (s, id) => { await s.page.evaluate(async x => { await openCommessaDetail(x); }, id); await attendiQuiete(s.stato, 2500); };
  const box = s => s.page.evaluate(() => ge('cmd-documenti-finali') ? ge('cmd-documenti-finali').innerText : '');
  const clic = async (s, sel) => { await s.page.waitForSelector(sel, { timeout: 15000 }); await s.page.evaluate(x => document.querySelector(x).click(), sel); await attendiQuiete(s.stato, 1500); };
  const riga = id => psql(`select stato || '|' || ${con356 ? "revisione" : "0"} from public.documenti_finali where id = ${q(id)}`);
  // PDF della finestra della dichiarazione: testo grezzo (stringhe dei Tj)
  const pdfFinestra = async s => {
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
    fs.mkdirSync(path.join(CARTELLA_OUT, 'pdf'), { recursive: true });
    fs.writeFileSync(path.join(CARTELLA_OUT, 'pdf', (con356 ? 'con356_' : 'senza356_') + r.nome), buf);
    const stringhe = [];
    buf.toString('latin1').replace(/\(((?:\\.|[^\\)])*)\)\s*Tj/g, (m, x) => { stringhe.push(x.replace(/\\\(/g, '(').replace(/\\\)/g, ')').replace(/\\\\/g, '\\')); return m; });
    return { nome: r.nome, testo: stringhe.join('\n') };
  };
  // Apre la dichiarazione e aggiunge una lavorazione (la commessa di prova non ha voci)
  const apriDichiarazione = async s => {
    await clic(s, '#cmd-dichiarazione-apri');
    await attendiQuiete(s.stato, 1500);
    return s.page.evaluate(() => {
      const d = dichiarazionePosaAperta;
      if (d && !d.righe.some(r => r.incluso)) { const r = rigaVoceDichiarazionePosa({ descrizione: 'Posa in opera di porte tagliafuoco EI 60', quantita: 2, unita_misura: 'pz' }, 'preventivo'); r.incluso = true; d.righe.push(r); }
      return { aperta: getComputedStyle(ge('m-dichiarazione-posa')).display !== 'none', sotto: ge('dmo-sottotitolo').textContent, revisione: d && d.revisione };
    });
  };

  try {
    // 1. Segreteria: nuova revisione del documento consegnato
    const s1 = await entra(seg);
    await apriCommessa(s1, ID.a);
    const b1 = await box(s1);
    const bottone = await s1.page.$('#docfin-revisione-corretta_posa');
    if (!con356) {
      if (bottone || /Nuova revisione|Revisioni sostituite/.test(b1) || !/Consegnato al cliente/.test(b1)) KO('senza sql/356, riquadro: ' + b1.slice(0, 500));
      else righe.push('senza sql/356: riquadro «📑 Documenti finali» come prima (Consegnato al cliente), nessun «🔁 Nuova revisione»');
      const f = await apriDichiarazione(s1);
      if (!f.aperta || !/revisione 3$/.test(f.sotto)) KO('senza sql/356, dichiarazione: ' + JSON.stringify(f));
      else righe.push('senza sql/356: dichiarazione «' + f.sotto.split(' · ').pop() + '» come prima (file salvati + 1)');
      const p0 = await pdfFinestra(s1);
      if (!p0 || /REVISIONE \d/.test(p0.testo) || !/Rev\. 3 del/.test(p0.testo)) KO('senza sql/356, PDF: ' + (p0 && p0.testo.slice(0, 300)));
      else righe.push('senza sql/356: PDF con «Rev. 3 del …» (due file salvati + 1, come prima) e nessuna riga di revisione sostituita');
      erroriJs(s1, 'segreteria'); erroriRete(s1, 'segreteria');
      await chiudi(s1);
      const s6 = await entra(ing);
      await s6.page.evaluate(() => gotoPage('certificati-ingegnere'));
      await attendiQuiete(s6.stato, 3000);
      const t6 = await s6.page.evaluate(() => ge('ing-da-firmare') ? ge('ing-da-firmare').innerHTML : '');
      if (/Nuova revisione/.test(t6) || !/Firmati negli ultimi 30 giorni/.test(t6)) KO('senza sql/356, ingegnere: ' + t6.slice(0, 300));
      else righe.push('senza sql/356: ingegnere, «✍️ Da firmare» come prima, nessun «🔁 Nuova revisione»');
      erroriJs(s6, 'ingegnere'); erroriRete(s6, 'ingegnere', ['/commesse']);
      const n404 = [s1, s6].reduce((t, s) => t + s.stato.rete.filter(x => x.status === 404 && x.dove === '/rpc/revisioni_documento_finale_attiva').length, 0);
      righe.push('senza sql/356: richieste rifiutate solo il 404 di rpc/revisioni_documento_finale_attiva (' + n404 + ')');
      await chiudi(s6);
    } else {
      if (!bottone || !/Consegnato al cliente/.test(b1)) KO('1. bottone «🔁 Nuova revisione»: ' + b1.slice(0, 500));
      await clic(s1, '#docfin-revisione-corretta_posa');
      const testoFinestra = await s1.page.evaluate(() => ge('m-docfin-revisione') ? ge('m-docfin-revisione').innerText : '');
      await clic(s1, '#dfv-salva');
      const senzaMotivo = riga(ID.dA);
      await s1.page.select('#dfv-motivo', 'matricola_errata');
      await s1.page.type('#dfv-nota', 'P-03: matricola 12345');
      await clic(s1, '#dfv-salva');
      await attendiQuiete(s1.stato, 2000);
      const dopo = riga(ID.dA);
      const archivio = psql(`select stato || '|' || revisione || '|' || inviato_canale || '|' || (documento_id = ${q(ID.aPdf)}) || '|' || (firmato_documento_id = ${q(ID.aFirm)}) from public.documenti_finali where sostituito_da = ${q(ID.dA)}`);
      const b2 = await box(s1);
      if (!/oggi è la Rev\. 0, diventa la Rev\. 1/.test(testoFinestra) || senzaMotivo !== 'inviato|0' || dopo !== 'in_raccolta|1' || archivio !== 'sostituito|0|pec|true|true'
          || !/Rev\. 1/.test(b2) || !/Revisioni sostituite \(1\)/.test(b2) || !/ancora quello della Rev\. 0/.test(b2) || !/Matricola o lotto da correggere · P-03: matricola 12345/.test(b2))
        KO('1. nuova revisione: ' + JSON.stringify({ testoFinestra: testoFinestra.slice(0, 200), senzaMotivo, dopo, archivio, box: b2.slice(0, 900) }));
      else righe.push('1. segreteria: «🔁 Nuova revisione» (senza motivo non parte) → Rev. 1 «In raccolta» con bollino, motivo e nota; Rev. 0 in «🗄 Revisioni sostituite (1)» com\'era (PEC, PDF, firmato); avviso giallo «ancora quello della Rev. 0»');
      s1.stato.dialoghi = []; s1.stato.rifiutaConfirm = true;
      await clic(s1, '#docfin-controllo-corretta_posa');
      s1.stato.rifiutaConfirm = false;
      if (!s1.stato.dialoghi.some(d => /ancora quello della Rev\. 0/.test(d)) || riga(ID.dA) !== 'in_raccolta|1') KO('1. manda al controllo col PDF vecchio: ' + JSON.stringify(s1.stato.dialoghi));
      else righe.push('1. «📨 Manda al controllo» con il PDF di prima: conferma «…ancora quello della Rev. 0…» (Annulla = resta in raccolta, nessun blocco)');
      // 2. dichiarazione Rev. 1
      const f = await apriDichiarazione(s1);
      const p1 = await pdfFinestra(s1);
      // la prima dichiarazione era stata rigenerata: il cliente ha la «Rev. 2» (secondo file salvato)
      const data0 = new Date(Date.now() - 3 * 86400000).toLocaleDateString('it-IT');
      const data2 = new Date(Date.now() - 6 * 86400000).toLocaleDateString('it-IT');
      const attese = ['REVISIONE 3: sostituisce la Rev. 2 del ' + data2 + ', consegnata il ' + data0, 'Matricola o lotto da correggere', 'P-03: matricola 12345', 'Rev. 3 del'];
      const mancano = p1 ? attese.filter(x => !p1.testo.replace(/\n/g, ' ').includes(x)) : attese;
      if (!f.aperta || !/revisione 3$/.test(f.sotto) || mancano.length || /REVISIONE 1|Rev\. 0/.test(p1 ? p1.testo : '')) KO('2. dichiarazione Rev. 1: ' + JSON.stringify({ f, mancano, testo: p1 && p1.testo.slice(0, 600) }));
      else righe.push('2. segreteria: la consegnata era stampata «Rev. 2» (prima rigenerata) → dichiarazione «revisione 3», PDF «Rev. 3 del …» con «REVISIONE 3: sostituisce la Rev. 2 del ' + data2 + ', consegnata il ' + data0 + '…» e il motivo (nessuna «Rev. 0»)');
      await clic(s1, '#dmo-salva');
      await attendiQuiete(s1.stato, 3000);
      const b3 = await box(s1);
      if (/ancora quello della Rev\. 0/.test(b3)) KO('2. dopo il salvataggio l\'avviso resta: ' + b3.slice(0, 400));
      s1.stato.dialoghi = [];
      await clic(s1, '#docfin-controllo-corretta_posa');
      if (riga(ID.dA) !== 'da_controllare|1' || s1.stato.dialoghi.some(d => /Rev\. 0/.test(d))) KO('2. al controllo: ' + riga(ID.dA) + ' ' + JSON.stringify(s1.stato.dialoghi));
      else righe.push('2. «Genera e salva»: avviso giallo sparito; «📨 Manda al controllo» senza la domanda della revisione → da controllare (Rev. 1)');
      erroriJs(s1, 'segreteria'); erroriRete(s1, 'segreteria');
      await chiudi(s1);
      // 3. capo tecnico
      const s3 = await entra(ct, 390);
      await apriCommessa(s3, ID.a);
      await clic(s3, '#docfin-firma-corretta_posa');
      if (riga(ID.dA) !== 'da_firmare|1') KO('3. capo tecnico alla firma: ' + riga(ID.dA));
      else righe.push('3. capo tecnico (390 px): «✓ Controllato: manda alla firma» → da firmare (Rev. 1)');
      erroriJs(s3, 'capo tecnico'); erroriRete(s3, 'capo tecnico');
      await chiudi(s3);
      // 4. ingegnere: firma la Rev. 1
      const s4 = await entra(ing);
      await s4.page.evaluate(() => gotoPage('certificati-ingegnere'));
      await attendiQuiete(s4.stato, 3000);
      const t4 = await s4.page.evaluate(id => { const r = ge('ing-da-firmare').querySelector('[data-da-firmare="' + id + '"]'); return r ? r.innerText : ''; }, ID.dA);
      const nuovoPath = psql(`select o.storage_path from public.documenti_finali d join public.commesse_documenti o on o.id = d.documento_id where d.id = ${q(ID.dA)}`);
      const dirF = path.join(CARTELLA_OUT, 'file'); fs.mkdirSync(dirF, { recursive: true });
      const fileF = path.join(dirF, 'Rev1_firmata.pdf');
      fs.writeFileSync(fileF, pdfDi(nuovoPath.split('/').pop()) + '% FIRMA DIGITALE PAdES DI PROVA\n');
      const input = await s4.page.$('input[type=file][data-id="' + ID.dA + '"]');
      await input.uploadFile(fileF);
      await attendiQuiete(s4.stato, 3000);
      if (!/🔁 Rev\. 1: sostituisce la Rev\. 0 già firmata\. Motivo: Matricola o lotto da correggere · P-03: matricola 12345/.test(t4) || riga(ID.dA) !== 'firmato|1')
        KO('4. ingegnere: ' + JSON.stringify({ t4, riga: riga(ID.dA), dialoghi: s4.stato.dialoghi }));
      else righe.push('4. ingegnere: in «✍️ Da firmare» «🔁 Rev. 1: sostituisce la Rev. 0 già firmata. Motivo: …», carica il firmato → firmato');
      await chiudi(s4);
      // 5. segreteria: consegna senza domande sul saldo
      const s5 = await entra(seg);
      await apriCommessa(s5, ID.a);
      await clic(s5, '#docfin-consegna-corretta_posa');
      await s5.page.type('#dfc-destinatario', 'serchio@pec.it');
      s5.stato.dialoghi = [];
      await clic(s5, '#dfc-salva');
      await attendiQuiete(s5.stato, 2000);
      const inv = psql(`select stato || '|' || revisione || '|' || inviato_senza_saldo from public.documenti_finali where id = ${q(ID.dA)}`);
      const b5 = await box(s5);
      if (inv !== 'inviato|1|false' || s5.stato.dialoghi.some(d => /saldo/i.test(d)) || !/Revisioni sostituite \(1\)/.test(b5))
        KO('5. consegna Rev. 1: ' + JSON.stringify({ inv, dialoghi: s5.stato.dialoghi }));
      else righe.push('5. segreteria: «📤 Consegna al cliente» della Rev. 1 via PEC, saldo già incassato → nessuna domanda, consegnata; la Rev. 0 resta in archivio');
      erroriJs(s5, 'segreteria'); erroriRete(s5, 'segreteria');
      await chiudi(s5);
      // 6. ingegnere: nuova revisione dai firmati degli ultimi 30 giorni (commessa B)
      const s6 = await entra(ing);
      await s6.page.evaluate(() => gotoPage('certificati-ingegnere'));
      await attendiQuiete(s6.stato, 3000);
      const sel = '[data-docfin-firmato="' + ID.dB + '"] [data-docfin-revisione-btn]';
      const c6 = await s6.page.$(sel);
      if (!c6) KO('6. bottone tra i firmati: ' + (await s6.page.evaluate(() => ge('ing-da-firmare').innerHTML)).slice(0, 600));
      else {
        await s6.page.evaluate(() => { const d = ge('ing-da-firmare').querySelector('details:last-of-type'); if (d) d.open = true; });
        await clic(s6, sel);
        await s6.page.select('#dfv-motivo', 'altro');
        await s6.page.type('#dfv-nota', 'Normativa citata da aggiornare');
        await clic(s6, '#dfv-salva');
        await attendiQuiete(s6.stato, 2000);
        const rB = riga(ID.dB);
        const avviso = psql(`select count(*) from public.avvisi where tipo = 'documento_finale_revisione' and rif_id = ${q(ID.b)} and destinatario_ruolo = 'segreteria'`);
        if (rB !== 'in_raccolta|1' || avviso !== '1') KO('6. revisione dell\'ingegnere: ' + JSON.stringify({ rB, avviso }));
        else righe.push('6. ingegnere: tra i firmati degli ultimi 30 giorni «🔁 Nuova revisione» («Altro» con la nota) → commessa B Rev. 1 in raccolta, avviso «Nuova revisione…» alla segreteria');
      }
      erroriJs(s6, 'ingegnere'); erroriRete(s6, 'ingegnere', ['/commesse']);
      await chiudi(s6);
      // 7. da console: ruoli non ammessi
      const esiti = [];
      for (const [nome, u] of [['capo tecnico', ct], ['tecnico', tec], ['rappresentante', rap], ['Acquisti', com], ['contabile', cont]]) {
        if (!u) { esiti.push(nome + ': utente assente'); continue; }
        const r = await rpcCome(u, 'nuova_revisione_documento_finale', { p_id: ID.dA, p_motivo: 'matricola_errata' });
        esiti.push(nome + ' ' + (r.code || r.status));
      }
      if (esiti.some(e => !/42501$/.test(e)) || riga(ID.dA) !== 'inviato|1') KO('7. console: ' + esiti.join(', '));
      else righe.push('7. da console capo tecnico, tecnico, rappresentante, Acquisti, contabile: 42501 dal database (' + esiti.length + ' rifiuti)');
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
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK (' + (con356 ? 'con' : 'senza') + ' sql/356)');
  process.exit(fallimenti.length ? 1 : 0);
})();
