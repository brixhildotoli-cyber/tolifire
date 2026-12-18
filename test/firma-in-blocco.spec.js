#!/usr/bin/env node
// F21.8 Firma in blocco dei documenti finali (js/172, decisione E1; nessun SQL nuovo).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA con
// sql/176, 345, 350, 351: SMOKE_REST_URL di un PostgREST sulla copia e
// SMOKE_DB_NAME=<copia>; il test mette e toglie i propri dati di prova).
// Dati: 8 commesse in fine lavori, ognuna con la dichiarazione di corretta
// posa «da firmare» (PDF diverso, impronta registrata):
//   1-5 standard: barra al 100% (0 mancanze al controllo), nessuna differenza
//       aperta (la 1 ne ha una già DECISA, che non conta);
//   6   una differenza dal cantiere da decidere (aperta);
//   7   2 mancanze al controllo (barra non al 100%);
//   8   dichiarazione parziale.
// Prova (ingegnere):
//  1. riquadro «🖊 Firma in blocco» con «Seleziona tutti i pronti (5)»: spunta
//     solo sulle 1-5; sulle 6, 7, 8 il perché e nessuna spunta;
//  2. «Seleziona tutti», «📥 Scarica i selezionati» → 5 PDF scaricati;
//  3. «🖊 Carica i firmati» con 6 file insieme (5 firmati giusti + uno di
//     un'altra versione): una sola conferma con l'elenco, 5 documenti
//     «firmato» con la STESSA RPC (storico «firma», firmato_da = ingegnere),
//     il file estraneo non caricato; 6, 7, 8 restano «da firmare»;
//  4. da console la spunta non serve a niente: il database firma solo con la
//     RPC e l'impronta giusta (nessuna scorciatoia nuova).
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node firma-in-blocco.spec.js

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
// F21.8: un PDF diverso per ogni percorso (impronte diverse)
const pdfDi = nome => '%PDF-1.4\n% PROVA F21.8 ' + nome + '\n%%EOF\n';
const CONF = Object.assign({}, leggiEnv(process.env.SMOKE_ENV_FILE || '.smoke-locale.env'), process.env);
const CHROME = CONF.SMOKE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-firma-in-blocco');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F21.8';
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







// ── Prova firma in blocco (F21.8) ──────────────────────────────────────
const q = x => x === null || x === undefined ? 'null' : "'" + String(x).replace(/'/g, "''") + "'";
const uuid = () => crypto.randomUUID();
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  if (psql("select count(*) from pg_proc where proname in ('documenti_finali_attiva', 'dichiarazione_parziale_attiva', 'differenze_cantiere_attive')") !== '3') fermati('servono sql/176, 350 e 351 sulla copia');
  const storageCreato = psql("select to_regclass('storage.objects') is null") === 't';
  psqlAdmin(`create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now())`);

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const ing = primo('ingegnere'), ct = primo('capo_tecnico'), seg = primo('segreteria');
  if (!ing || !ct || !seg) fermati('servono ingegnere, capo tecnico e segreteria attivi');

  const cli = uuid();
  const N = 8;
  const C = [];
  for (let i = 1; i <= N; i++) {
    const nomeFile = 'Dichiarazione_messa_in_opera_2099-96' + i + '_PROVA.pdf';
    const pathPdf = 'C' + i + '/chiusura/1_dmo96' + i + '.pdf';
    C.push({ i, c: uuid(), d: uuid(), df: uuid(), prev: uuid(), nomeFile, path: pathPdf });
  }
  C.forEach(x => { x.path = x.c + '/chiusura/1_dmo96' + x.i + '.pdf'; x.pdf = pdfDi('1_dmo96' + x.i + '.pdf'); });
  const ids = C.map(x => q(x.c)).join(',');
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.avvisi where rif_id in (${ids});
    delete from public.scadenze where oggetto_tipo = 'commessa' and oggetto_id in (${ids});
    delete from public.documenti_finali_storico where commessa_id in (${ids});
    delete from public.documenti_finali where commessa_id in (${ids});
    delete from public.differenze_cantiere where commessa_id in (${ids});
    delete from storage.objects where split_part(name, '/', 1) in (${C.map(x => q(x.c)).join(',')});
    delete from public.commesse_documenti where commessa_id in (${ids});
    delete from public.commesse_storico where commessa_id in (${ids});
    delete from public.commesse where id in (${ids});
    delete from public.preventivi where id in (${C.map(x => q(x.prev)).join(',')});
    delete from public.clienti where id = ${q(cli)};`);
  psqlAdmin(`set session_replication_role = replica;
    insert into public.clienti (id, ragione_sociale, piva, indirizzo, cap, citta, provincia, stato) values (${q(cli)}, 'PROVA F21.8 Condominio Arno', '01234567892', 'Via Arno 1', '56100', 'Pisa', 'PI', 'attivo');
    ${C.map(x => `
    insert into public.preventivi (id, cliente_id, stato, totale_imponibile, iva_perc, note, data_emissione, anticipo_richiesto) values (${q(x.prev)}, ${q(cli)}, 'accettato', 3000, 22, 'PROVA F21.8', current_date - 90, false);
    insert into public.commesse (id, anno, numero, cliente_id, preventivo_id, titolo, importo_imponibile, stato, data_inizio) values
      (${q(x.c)}, 2099, ${960 + x.i}, ${q(cli)}, ${q(x.prev)}, 'PROVA F21.8 porte REI ${x.i}', 3000, 'fine_lavori', current_date - 40);
    insert into public.commesse_documenti (id, commessa_id, cartella, nome_file, storage_path, caricato_da, caricato_da_nome, dimensione, tipo_mime, caricato_il) values
      (${q(x.d)}, ${q(x.c)}, 'chiusura', ${q(x.nomeFile)}, ${q(x.path)}, ${q(seg.id)}, 'Prova', ${Buffer.byteLength(x.pdf)}, 'application/pdf', now() - interval '1 day');
    insert into storage.objects (bucket_id, name, owner_id) values ('commesse-documenti', ${q(x.path)}, ${q(seg.id)});
    insert into public.documenti_finali (id, commessa_id, tipo, stato, stato_dal, documento_id, impronta_sha256, dimensione, controllato_da, controllato_da_nome, controllato_il, mancanze_al_controllo, parziale, esclusioni, esclusioni_dal, esclusioni_promemoria_il, esclusioni_documento_id) values
      (${q(x.df)}, ${q(x.c)}, 'corretta_posa', 'da_firmare', now() - interval '${x.i} hours', ${q(x.d)}, ${q(sha(x.pdf))}, ${Buffer.byteLength(x.pdf)}, ${q(ct.id)}, 'Capo Prova', now() - interval '1 day', ${x.i === 7 ? 2 : 0}, ${x.i === 8},
       ${x.i === 8 ? `'[{"posizione":"P-03","motivo":"manca_certificato"}]'::jsonb, now(), current_date + 30, ${q(x.d)}` : `'[]'::jsonb, null, null, null`});`).join('')}
    insert into public.differenze_cantiere (commessa_id, numero, tipo, causale, motivo, foto_path, stato, decisione, decisa_il) values
      (${q(C[0].c)}, 1, 'quantita', 'rilievo_toli', 'PROVA F21.8 una porta in più, decisa', ${q(C[0].c + '/cantiere/f.jpg')}, 'decisa', 'si_procede', now()),
      (${q(C[5].c)}, 1, 'quantita', 'rilievo_toli', 'PROVA F21.8 una porta in meno, da decidere', ${q(C[5].c + '/cantiere/f.jpg')}, 'da_decidere', null, null);`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) && !(ammessi || []).includes(x.dove) && !(x.status === 400 && /relationship/.test(x.msg)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  const entra = async (u, larghezza) => { const s = await apriSito(browser, url, larghezza); sessioni.push(s); await login(s, u); return s; };
  const statoDi = x => psql(`select stato from public.documenti_finali where id = ${q(x.df)}`);

  try {
    const s = await entra(ing);
    await s.page.evaluate(() => gotoPage('certificati-ingegnere'));
    await attendiQuiete(s.stato, 3000);
    // 1. spunte
    const vista = await s.page.evaluate(ids => {
      const box = ge('ing-da-firmare');
      const out = { testo: box ? box.innerText : '', spunte: [], noBlocco: {} };
      ids.forEach(id => {
        const riga = box && box.querySelector('[data-da-firmare="' + id + '"]');
        if (!riga) return;
        if (riga.querySelector('.docfin-blocco-scelta')) out.spunte.push(id);
        const nb = riga.querySelector('[data-docfin-no-blocco]');
        if (nb) out.noBlocco[id] = nb.textContent;
      });
      return out;
    }, C.map(x => x.df));
    const pronti = C.slice(0, 5).map(x => x.df);
    const spunteOk = vista.spunte.length === 5 && pronti.every(id => vista.spunte.includes(id));
    if (!/Firma in blocco/.test(vista.testo) || !/Seleziona tutti i pronti \(5\)/.test(vista.testo) || !spunteOk) KO('1. spunte: ' + JSON.stringify({ spunte: vista.spunte.length, testo: vista.testo.slice(0, 500) }));
    else righe.push('1. ingegnere: «🖊 Firma in blocco» con «Seleziona tutti i pronti (5)», spunta solo sulle 5 commesse standard (la 1 ha una differenza già decisa)');
    const n6 = vista.noBlocco[C[5].df] || '', n7 = vista.noBlocco[C[6].df] || '', n8 = vista.noBlocco[C[7].df] || '';
    if (!/1 differenza dal cantiere aperta/.test(n6) || !/barra non al 100% \(2 mancanze aperte/.test(n7) || !/dichiarazione parziale/.test(n8))
      KO('1. motivi: ' + JSON.stringify({ n6, n7, n8 }));
    else righe.push('1. senza spunta, con il perché: «' + n6 + '» · «' + n7 + '» · «' + n8 + '»');
    // da console una spunta forzata sulla 6 non la fa entrare
    await s.page.evaluate(id => {
      const riga = ge('ing-da-firmare').querySelector('[data-da-firmare="' + id + '"]');
      const x = document.createElement('input'); x.type = 'checkbox'; x.className = 'docfin-blocco-scelta'; x.dataset.id = id; x.checked = true; riga.appendChild(x);
    }, C[5].df);
    // 2. seleziona tutti e scarica
    await s.page.evaluate(() => { const t = ge('docfin-blocco-tutti'); t.checked = true; t.dispatchEvent(new Event('change')); });
    const conta = await s.page.evaluate(() => ge('docfin-blocco-conta').textContent + '|' + ge('docfin-blocco-scarica').disabled + '|' + sceltiBloccoDocFin().length);
    if (conta !== '5 selezionati|false|5') KO('2. selezione: ' + conta);
    else righe.push('2. «Seleziona tutti i pronti»: 5 selezionati (la spunta forzata da console sulla 6 non conta)');
    const dirDl = path.join(CARTELLA_OUT, 'download');
    fs.rmSync(dirDl, { recursive: true, force: true }); fs.mkdirSync(dirDl, { recursive: true });
    await s.page.evaluate(() => ge('docfin-blocco-scarica').click());
    await attendiQuiete(s.stato, 4000);
    const scaricati = fs.readdirSync(dirDl).filter(f => /PROVA\.pdf$/.test(f));
    if (scaricati.length !== 5) KO('2. scaricati: ' + JSON.stringify(scaricati));
    else righe.push('2. «📥 Scarica i selezionati»: 5 PDF scaricati (' + scaricati.slice(0, 2).join(', ') + ', …)');
    // 3. carica 6 file insieme: 5 firmati giusti (4 PAdES, 1 .p7m) e uno di un'altra versione
    const dir = path.join(CARTELLA_OUT, 'file'); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const files = C.slice(0, 5).map(x => {
      const p7m = x.i === 3;
      const f = path.join(dir, 'Firmato_96' + x.i + (p7m ? '.pdf.p7m' : '.pdf'));
      fs.writeFileSync(f, p7m ? '0\x82CADES-PROVA' + x.pdf + 'FIRMA' : x.pdf + '% FIRMA DIGITALE PAdES DI PROVA ' + x.i + '\n');
      return f;
    });
    const estraneo = path.join(dir, 'Altra_versione_966.pdf');
    fs.writeFileSync(estraneo, pdfDi('altra versione') + '% firma');
    files.push(estraneo);
    s.stato.dialoghi = [];
    const input = await s.page.$('#docfin-blocco-file');
    await input.uploadFile(...files);
    await attendiQuiete(s.stato, 5000);
    const stati = C.map(statoDi);
    const storico = psql(`select count(*) from public.documenti_finali_storico where commessa_id in (${ids}) and a_stato = 'firmato'`);
    const chi = psql(`select count(*) from public.documenti_finali where commessa_id in (${ids}) and stato = 'firmato' and firmato_da = ${q(ing.id)} and firmato_documento_id is not null`);
    const formati = psql(`select string_agg(firmato_formato, ',' order by stato_dal desc) from public.documenti_finali where commessa_id in (${ids}) and stato = 'firmato'`);
    const conferme = s.stato.dialoghi.filter(d => /Firmare in blocco 5 documenti\?/.test(d));
    const atteso = ['firmato', 'firmato', 'firmato', 'firmato', 'firmato', 'da_firmare', 'da_firmare', 'da_firmare'];
    if (stati.join() !== atteso.join() || storico !== '5' || chi !== '5' || conferme.length !== 1 || !/File non riconosciuti.*Altra_versione_966\.pdf/s.test(conferme[0] || '')
        || s.stato.caricamenti.some(x => /Altra_versione/.test(x)) || s.stato.caricamenti.filter(x => /FIRMATO_/.test(x)).length !== 5 || !/cades/.test(formati))
      KO('3. firma in blocco: ' + JSON.stringify({ stati, storico, chi, formati, dialoghi: s.stato.dialoghi, caricamenti: s.stato.caricamenti }));
    else righe.push('3. «🖊 Carica i firmati» con 6 file: UNA conferma con l\'elenco e il file estraneo segnalato, 5 documenti FIRMATO (uno .p7m) con firma_documento_finale (storico «firmato» x5, firmato da ingegnere), file estraneo non caricato; 6, 7, 8 restano da firmare');
    const dopo = await s.page.evaluate(() => ge('ing-da-firmare').innerText);
    if (!/Firmati negli ultimi 30 giorni \(5\)/.test(dopo) || /Seleziona tutti i pronti/.test(dopo)) KO('3. riquadro dopo: ' + dopo.slice(0, 400));
    else righe.push('3. riquadro aggiornato: «Firmati negli ultimi 30 giorni (5)», niente più «Firma in blocco» (restano solo i non pronti)');
    erroriJs(s, 'ingegnere'); erroriRete(s, 'ingegnere', ['/commesse']);
    // 4. da console: firma senza file vero / impronta sbagliata rifiutata come prima
    const r4 = await s.page.evaluate(async id => {
      const a = await db.rpc('firma_documento_finale', { p_id: id, p_storage_path: 'x', p_nome_file: 'x', p_formato: 'pades', p_impronta_firmato: 'a'.repeat(64), p_impronta_originale: 'b'.repeat(64), p_conferma: true });
      return a.error ? a.error.code : 'passata';
    }, C[5].df);
    if (r4 === 'passata' || statoDi(C[5]) !== 'da_firmare') KO('4. console: ' + r4);
    else righe.push('4. da console la 6 (differenza aperta) non si firma senza il suo PDF firmato: rifiutata dal database (' + r4 + ')');
    await chiudi(s);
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
