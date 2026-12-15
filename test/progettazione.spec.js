#!/usr/bin/env node
// F16.31 (sql/340): progettazione, elaborati R0/R1, consegne e approvazione.
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>).
// Con sql/340 nella copia:
//  1. Segreteria: scheda di una commessa → «📐 Segna come progettazione»
//     (incarico 20 giorni fa, ingegnere, esclusioni predefinite) → riquadro
//     della progettazione; nell'elenco delle commesse «📐 Progettazione».
//  2. Ingegnere: cruscotto → «📐 Progettazioni» → Apri → «➕ Nuovo
//     elaborato (R0)» TAV-01 con il file (cartella elaborati); da console
//     scrittura diretta della tabella e «segna come progettazione»
//     rifiutate dal database.
//  3. Segreteria: «📤 Registra consegna» della R0 (15 giorni fa, PEC).
//  4. Ingegnere: «💬 Osservazioni del cliente» (10 giorni fa) e «📝 Nuova
//     revisione R1» con il file.
//  5. Titolare: consegna della R1 (5 giorni fa, a mano) e «✅ Approvato dal
//     cliente» (2 giorni fa) → «Progettazione approvata»; date nel database;
//     cartella documenti con «Elaborati di progettazione (2)» senza 🗑️.
//  6. Capo tecnico (ruolo non ammesso): nessun riquadro nella commessa,
//     elenco_progettazioni da console rifiutato (42501).
// Senza sql/340 nella copia (dopo il ROLLBACK): titolare, segreteria e
// ingegnere aprono cruscotto, commesse e scheda della commessa senza errori
// e senza riquadri nuovi (solo il 404 di rpc/progettazione_attiva).
// Alla fine la commessa torna com'era (tipo lavori, nessun elaborato).
// I file caricati non vanno da nessuna parte: il finto storage li scrive in
// storage.objects della copia (tabella finta, come le PROVA di sql/174).
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node progettazione.spec.js
//     testo del PDF delle schede (js/71) la scrivono «Sì, da sostituire».
// Alla fine dati di prova cancellati e modelli rimessi com'erano (stato,
// attivazione, aggiornato_il, aggiornato_da e aggiornato_da_nome di prima:
// una bozza intatta resta con aggiornato_il = creato_il, così il ROLLBACK di
// sql/329 la riconosce ancora; controllo con md5).
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node modelli-presidi.spec.js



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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-progettazione');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/340';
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




// ── Prova F16.31 (sql/340) ─────────────────────────────────────────────
const isoLocale = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const giorno = n => { const d = new Date(); d.setDate(d.getDate() + n); return isoLocale(d); };
async function vaiA(s, pagina) { await s.page.evaluate(p => gotoPage(p), pagina); await attendiQuiete(s.stato, 1500); }
// clic sul primo bottone visibile del riquadro che contiene il testo
async function clicca(s, dove, testo) {
  const ok = await s.page.evaluate((dove, testo) => {
    const b = [...document.querySelectorAll(dove + ' button, ' + dove + ' summary')].find(x => x.offsetParent !== null && x.innerText.includes(testo));
    if (!b) return false;
    b.click();
    return true;
  }, dove, testo);
  if (!ok) throw new Error('bottone «' + testo + '» non trovato in ' + dove);
  await attendiQuiete(s.stato, 600);
}
async function attendiFinestra(s, id) {
  await s.page.waitForFunction(i => ge(i) && ge(i).classList.contains('on'), { timeout: 15000 }, id);
  await attendiQuiete(s.stato, 300);
}
async function riempi(s, valori) {
  await s.page.evaluate(v => Object.keys(v).forEach(id => { const el = ge(id); if (!el) throw new Error('campo ' + id + ' mancante'); el.value = v[id]; el.dispatchEvent(new Event('change', { bubbles: true })); }), valori);
}
async function salvaFinestra(s) {
  await s.page.click('#mel-salva');
  await s.page.waitForFunction(() => !ge('m-elaborato').classList.contains('on') || (ge('toast') && /Non salvato/.test(ge('toast').textContent)), { timeout: 20000 });
  await attendiQuiete(s.stato, 1500);
  const t = await s.page.evaluate(() => (ge('toast') || {}).textContent || '');
  if (/Non salvato/.test(t)) throw new Error('salvataggio rifiutato: ' + t);
}
const testo = (s, sel) => s.page.evaluate(x => (document.querySelector(x) || {}).innerText || '', sel);

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con340 = psql("select count(*) from pg_proc where proname = 'progettazione_attiva'") === '1';
  // tabella finta dei file (la copia locale non ha lo storage)
  psqlAdmin(`do $$ begin if to_regclass('storage.objects') is null then create schema if not exists storage;
    create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now()); end if; end $$`);
  const comm = psql("select id from public.commesse where stato not in ('chiusa', 'annullata') order by creato_il, id limit 1");
  if (!comm) fermati('nessuna commessa aperta nella copia');
  const codiceComm = psql(`select codice from public.commesse where id = '${comm}'`);
  const aggiornatoPrima = psql(`select aggiornato_il from public.commesse where id = '${comm}'`);
  const documentiPrima = psql(`select count(*) from public.commesse_documenti where commessa_id = '${comm}'`);
  const pulisci = () => {
    if (!con340) return;
    psqlAdmin(`set session_replication_role = replica;
      delete from public.commesse_elaborati where commessa_id = '${comm}';
      delete from public.commesse_documenti where commessa_id = '${comm}' and cartella = 'elaborati';
      delete from storage.objects where name like '${comm}/elaborati/%';
      update public.commesse set tipo = 'lavori', incarico_il = null, ingegnere_id = null, progettazione_esclusioni = null,
        progettazione_impostata_da_nome = null, progettazione_impostata_il = null, aggiornato_il = '${aggiornatoPrima}' where id = '${comm}';`);
  };
  pulisci();

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), seg = primo('segreteria'), ing = primo('ingegnere'), ct = primo('capo_tecnico');
  if (!tit || !seg || !ing || !ct) fermati('servono titolare, segreteria, ingegnere e capo tecnico attivi');

  // file di prova (finto PDF) per i caricamenti
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const pdfR0 = path.join(CARTELLA_OUT, 'TAV-01_R0.pdf'), pdfR1 = path.join(CARTELLA_OUT, 'TAV-01_R1.pdf');
  fs.writeFileSync(pdfR0, '%PDF-1.4\n% prova sql/340 R0\n');
  fs.writeFileSync(pdfR1, '%PDF-1.4\n% prova sql/340 R1\n');

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) && !(x.dove === '/preventivi_condizioni_diverse' && /relationship/.test(x.msg)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  const entra = async u => { const s = await apriSito(browser, url); sessioni.push(s); await login(s, u); return s; };
  const apriCommessa = async s => {
    await s.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(s.stato, 1500);
  };

  try {
    if (!con340) {
      // ── Senza sql/340: tutto come prima ──
      for (const u of [tit, seg, ing]) {
        const s = await entra(u);
        if (u.ruolo === 'ingegnere') {
          const box = await testo(s, '#ing-progettazioni');
          if (box.trim()) KO('senza sql/340: sezione Progettazioni nel cruscotto dell\'ingegnere');
          const prove = await s.page.evaluate(async () => { await apriProgettazione('00000000-0000-0000-0000-000000000000'); return ge('m-progettazione').classList.contains('on'); });
          if (prove) KO('senza sql/340: la finestra della progettazione si apre');
        } else {
          await vaiA(s, 'commesse');
          const elenco = await testo(s, '#commesse-tbody');
          if (elenco.includes('📐 Progettazione')) KO('senza sql/340: segno progettazione nell\'elenco');
          await apriCommessa(s);
          const box = await testo(s, '#cmd-progettazione');
          if (box.trim()) KO('senza sql/340: riquadro progettazione nella commessa (' + u.ruolo + ')');
          const cartelle = await testo(s, '#cmd-documenti');
          if (cartelle.includes('Elaborati di progettazione')) KO('senza sql/340: cartella elaborati nella commessa');
          const opzioni = await s.page.evaluate(() => ge('cmd-doc-cartella') ? [...ge('cmd-doc-cartella').options].map(o => o.value) : []);
          if (opzioni.includes('elaborati')) KO('senza sql/340: cartella elaborati tra quelle da scegliere');
        }
        erroriJs(s, u.ruolo + ' senza 340'); erroriRete(s, u.ruolo + ' senza 340');
        righe.push('senza sql/340: ' + u.ruolo + ' apre ' + (u.ruolo === 'ingegnere' ? 'il cruscotto' : 'commesse e scheda ' + codiceComm) + ' senza errori e senza riquadri nuovi');
        await chiudi(s);
      }
    } else {
      // 1. segreteria segna la progettazione
      const s1 = await entra(seg);
      await apriCommessa(s1);
      if (!(await testo(s1, '#cmd-progettazione')).includes('Segna come progettazione')) throw new Error('1. bottone «Segna come progettazione» mancante');
      const opz = await s1.page.evaluate(() => [...ge('cmd-doc-cartella').options].map(o => o.value));
      if (opz.includes('elaborati')) KO('1. «elaborati» tra le cartelle del caricamento generico');
      await clicca(s1, '#cmd-progettazione', 'Segna come progettazione');
      await attendiFinestra(s1, 'm-elaborato');
      const esclusioni = await s1.page.evaluate(() => ge('mel-esclusioni').value);
      await riempi(s1, { 'mel-incarico': giorno(-20), 'mel-ingegnere': ing.id });
      await salvaFinestra(s1);
      const p1 = await testo(s1, '#cmd-progettazione');
      const db1 = psql(`select tipo || '|' || incarico_il || '|' || ingegnere_id || '|' || (progettazione_esclusioni like '%SCIA%CPI%asseverazioni%') from public.commesse where id = '${comm}'`);
      if (!p1.includes('Progettazione · elaborati') || !p1.includes('Incarico del') || db1 !== `progettazione|${giorno(-20)}|${ing.id}|true` || !/SCIA/.test(esclusioni))
        KO('1. progettazione non segnata: ' + db1 + ' / ' + p1.slice(0, 200));
      else righe.push('1. segreteria: ' + codiceComm + ' segnata come progettazione (incarico del ' + giorno(-20) + ', ingegnere, esclusioni SCIA/CPI/asseverazioni)');
      await vaiA(s1, 'commesse');
      if (!(await testo(s1, '#commesse-tbody')).includes('📐 Progettazione')) KO('1. elenco commesse senza «📐 Progettazione»');
      else righe.push('1. elenco delle commesse: «📐 Progettazione» sotto il lavoro');
      erroriJs(s1, 'segreteria'); erroriRete(s1, 'segreteria');
      await chiudi(s1);

      // 2. ingegnere: R0 con il file
      const s2 = await entra(ing);
      await s2.page.waitForFunction(c => (ge('ing-progettazioni') || {}).innerText && ge('ing-progettazioni').innerText.includes(c), { timeout: 15000 }, codiceComm);
      await clicca(s2, '#ing-progettazioni', 'Apri');
      await attendiFinestra(s2, 'm-progettazione');
      await clicca(s2, '#mpr-corpo', 'Nuovo elaborato');
      await attendiFinestra(s2, 'm-elaborato');
      await riempi(s2, { 'mel-codice': 'tav-01', 'mel-titolo-elaborato': 'Pianta piano terra con compartimentazioni e vie d\'esodo' });
      await (await s2.page.$('#mel-file')).uploadFile(pdfR0);
      await salvaFinestra(s2);
      const p2 = await testo(s2, '#mpr-corpo');
      const db2 = psql(`select e.codice || '|' || e.revisione || '|' || e.stato || '|' || d.cartella || '|' || d.nome_file || '|' || d.caricato_da_ruolo
        from public.commesse_elaborati e join public.commesse_documenti d on d.id = e.documento_id where e.commessa_id = '${comm}'`);
      if (db2 !== 'TAV-01|0|da_consegnare|elaborati|TAV-01_R0.pdf|ingegnere' || !p2.includes('TAV-01_R0.pdf') || !p2.includes('Registra consegna'))
        KO('2. R0 non creata: ' + db2 + ' / ' + p2.slice(0, 200));
      else righe.push('2. ingegnere dal cruscotto: TAV-01 R0 con il file nella cartella elaborati');
      // da console: il database rifiuta
      const console2 = await s2.page.evaluate(async c => {
        const a = await db.from('commesse_elaborati').update({ stato: 'approvato' }).eq('commessa_id', c).select('id');
        const b = await db.rpc('imposta_progettazione_commessa', { p_commessa_id: c, p_progettazione: false });
        const d = await db.from('commesse').select('id').eq('id', c);
        return { a: a.error ? a.error.code : 'righe ' + (a.data || []).length, b: b.error ? b.error.code : 'passato', d: (d.data || []).length };
      }, comm);
      if (console2.a !== '42501' || console2.b !== '42501' || console2.d !== 0) KO('2. console ingegnere: ' + JSON.stringify(console2));
      else righe.push('2. console ingegnere: scrittura diretta degli elaborati 42501, «segna come progettazione» 42501, tabella commesse non letta');
      s2.stato.rete = s2.stato.rete.filter(x => !['/commesse_elaborati', '/rpc/imposta_progettazione_commessa'].includes(x.dove));
      await s2.page.evaluate(() => closeM('m-progettazione'));

      // 3. segreteria: consegna della R0
      const s3 = await entra(seg);
      await apriCommessa(s3);
      await clicca(s3, '#cmd-progettazione', 'Registra consegna');
      await attendiFinestra(s3, 'm-elaborato');
      await riempi(s3, { 'mel-data': giorno(-15), 'mel-modo': 'pec', 'mel-chi': 'Ufficio tecnico del cliente' });
      await salvaFinestra(s3);
      const db3 = psql(`select stato || '|' || consegnato_il || '|' || consegna_modo || '|' || consegnato_a from public.commesse_elaborati where commessa_id = '${comm}' and revisione = 0`);
      if (db3 !== `consegnato|${giorno(-15)}|pec|Ufficio tecnico del cliente`) KO('3. consegna R0: ' + db3);
      else righe.push('3. segreteria: consegna della R0 registrata (' + giorno(-15) + ', PEC)');
      erroriJs(s3, 'segreteria'); erroriRete(s3, 'segreteria');
      await chiudi(s3);

      // 4. ingegnere: osservazioni e R1
      await s2.page.evaluate(async () => { await loadDashIngegnere(); });
      await attendiQuiete(s2.stato, 1200);
      await clicca(s2, '#ing-progettazioni', 'Apri');
      await attendiFinestra(s2, 'm-progettazione');
      await clicca(s2, '#mpr-corpo', 'Osservazioni del cliente');
      await attendiFinestra(s2, 'm-elaborato');
      await riempi(s2, { 'mel-data': giorno(-10), 'mel-testo': 'Spostare la porta REI 120 del compartimento C2 e aggiungere un estintore al piano interrato' });
      await salvaFinestra(s2);
      await clicca(s2, '#mpr-corpo', 'Nuova revisione R1');
      await attendiFinestra(s2, 'm-elaborato');
      await (await s2.page.$('#mel-file')).uploadFile(pdfR1);
      await riempi(s2, { 'mel-nota': 'Porta REI 120 spostata, estintore aggiunto' });
      await salvaFinestra(s2);
      try { await (await s2.page.$('#m-progettazione .modal')).screenshot({ path: path.join(CARTELLA_OUT, 'progettazione-ingegnere.png') }); } catch (e) { /* solo per guardarla */ }
      const db4 = psql(`select string_agg(revisione || ':' || stato || ':' || coalesce(osservazioni_il::text, '-'), ',' order by revisione) from public.commesse_elaborati where commessa_id = '${comm}'`);
      const p4 = await testo(s2, '#mpr-corpo');
      if (db4 !== `0:osservazioni:${giorno(-10)},1:da_consegnare:-` || !p4.includes('TAV-01_R1.pdf') || !p4.includes('Osservazioni del cliente del'))
        KO('4. osservazioni e R1: ' + db4 + ' / ' + p4.slice(0, 300));
      else righe.push('4. ingegnere: osservazioni del cliente sulla R0 (' + giorno(-10) + ') e R1 con il file');
      erroriJs(s2, 'ingegnere'); erroriRete(s2, 'ingegnere');
      await chiudi(s2);

      // 5. titolare: consegna e approvazione della R1
      const s5 = await entra(tit);
      await apriCommessa(s5);
      await clicca(s5, '#cmd-progettazione', 'Registra consegna');
      await attendiFinestra(s5, 'm-elaborato');
      await riempi(s5, { 'mel-data': giorno(-5), 'mel-modo': 'a_mano', 'mel-chi': 'Sig. Rossi' });
      await salvaFinestra(s5);
      await clicca(s5, '#cmd-progettazione', 'Approvato dal cliente');
      await attendiFinestra(s5, 'm-elaborato');
      await riempi(s5, { 'mel-data': giorno(-2), 'mel-chi': 'Ing. Bianchi per il cliente' });
      await salvaFinestra(s5);
      try { await (await s5.page.$('#cmd-progettazione')).screenshot({ path: path.join(CARTELLA_OUT, 'progettazione-commessa.png') }); } catch (e) { /* solo per guardarla */ }
      const p5 = await testo(s5, '#cmd-progettazione');
      const db5 = psql(`select string_agg(concat_ws('|', revisione, stato, consegnato_il, coalesce(osservazioni_il::text, '-'), coalesce(approvato_il::text, '-'), coalesce(approvato_da, '-')), ';' order by revisione)
        from public.commesse_elaborati where commessa_id = '${comm}'`);
      const atteso5 = `0|osservazioni|${giorno(-15)}|${giorno(-10)}|-|-;1|approvato|${giorno(-5)}|-|${giorno(-2)}|Ing. Bianchi per il cliente`;
      if (db5 !== atteso5 || !p5.includes('Progettazione approvata dal cliente')) KO('5. approvazione: ' + db5 + ' / ' + p5.slice(0, 300));
      else righe.push('5. titolare: R1 consegnata (' + giorno(-5) + ') e approvata (' + giorno(-2) + '): «Progettazione approvata dal cliente»; date R0 ' + giorno(-15) + ' → osservazioni ' + giorno(-10) + ' → R1 ' + giorno(-5) + ' → approvata ' + giorno(-2));
      const cartella = await s5.page.evaluate(() => {
        const g = [...document.querySelectorAll('#cmd-documenti div')].find(d => /^📐 Elaborati di progettazione/.test((d.firstElementChild || {}).innerText || ''));
        return g ? { titolo: g.firstElementChild.innerText, cestini: [...g.querySelectorAll('button')].filter(b => b.innerText.includes('🗑')).length } : null;
      });
      if (!cartella || !/\(2\)/.test(cartella.titolo) || cartella.cestini) KO('5. cartella documenti: ' + JSON.stringify(cartella));
      else righe.push('5. cartella documenti: «' + cartella.titolo.trim() + '» senza 🗑️ (si tolgono dal riquadro)');
      erroriJs(s5, 'titolare'); erroriRete(s5, 'titolare');
      await chiudi(s5);

      // 6. capo tecnico: niente riquadro, il database rifiuta
      const s6 = await entra(ct);
      await apriCommessa(s6);
      const box6 = await testo(s6, '#cmd-progettazione');
      const r6 = await s6.page.evaluate(async c => {
        const a = await db.rpc('elenco_progettazioni');
        const b = await db.rpc('dati_progettazione', { p_commessa_id: c });
        const d = await db.from('commesse_elaborati').select('id').eq('commessa_id', c);
        return { a: a.error ? a.error.code : 'passato', b: b.error ? b.error.code : 'passato', d: (d.data || []).length };
      }, comm);
      if (box6.trim() || r6.a !== '42501' || r6.b !== '42501' || r6.d !== 0) KO('6. capo tecnico: ' + box6.slice(0, 100) + ' ' + JSON.stringify(r6));
      else righe.push('6. capo tecnico (non ammesso): nessun riquadro; da console elenco e dati 42501, elaborati non letti');
      s6.stato.rete = s6.stato.rete.filter(x => !['/rpc/elenco_progettazioni', '/rpc/dati_progettazione'].includes(x.dove));
      erroriJs(s6, 'capo tecnico'); erroriRete(s6, 'capo tecnico');
      await chiudi(s6);
    }
  } catch (e) {
    KO('ECCEZIONE: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      pulisci();
      if (con340 && psql(`select count(*) from public.commesse where tipo <> 'lavori'`) !== '0') KO('pulizia: commessa non rimessa di lavori');
      if (psql(`select count(*) from public.commesse_documenti where commessa_id = '${comm}'`) !== documentiPrima) KO('pulizia: documenti della commessa diversi da prima');
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
