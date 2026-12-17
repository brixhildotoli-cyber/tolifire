#!/usr/bin/env node
// Fascicolo della sede e registro presidi (js/171, F21.4; sql/348).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>; il test
// mette e toglie i propri dati di prova). Da far girare CON sql/348 e SENZA
// (dopo il 348-...-ROLLBACK): il test capisce da solo quale dei due.
// Dati: commessa CHIUSA con sede, preventivo del rappresentante, rilievo con
// due posizioni di porte (P-01 con matricola nell'ordine, P-02 senza),
// cartella Chiusura con la dichiarazione di corretta posa e una
// dichiarazione del subappaltatore (documento interno).
// Con sql/348:
//  1. Segreteria: riquadro «📤 Fascicolo della sede del cliente» (subappaltatore
//     non spuntato, avviso giallo del saldo), «📤 Pubblica nel fascicolo del
//     cliente» con le conferme → file copiato in documenti-clienti, riga in
//     documenti_cliente (visibile, sede, commessa, pubblicata), 2 porte nel
//     registro presidi della sede con matricola; secondo clic senza doppioni;
//     scheda cliente > Documenti con 🔒 e senza 🗑️; da console non cancella
//     (42501); pagina Presidi con le due porte.
//  2. Portale del cliente (link): il documento c'è.
//  3. Rappresentante: Cosa tocca a me con «Proponi il contratto di manutenzione».
//  4. Tecnico, capo tecnico, rappresentante, Acquisti da console: rifiutati (42501).
// Senza sql/348: nessun riquadro, documenti e presidi come prima, nessun
// errore (solo il 404 di rpc/fascicolo_sede_attivo).
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node fascicolo-sede.spec.js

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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-fascicolo-sede');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F21.4';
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

    // F21.4: scaricare un file (download di supabase-js) = un PDF di prova
    if (metodo === 'GET' && /^\/storage\/v1\/object\/(authenticated\/)?[^/]+\/.+/.test(p) && !/^\/storage\/v1\/object\/(sign|public|info|list)\//.test(p)) {
      stato.scaricati = (stato.scaricati || 0) + 1;
      return { status: 200, headers: Object.assign({ 'content-type': 'application/pdf' }, CORS), body: '%PDF-1.4\n% PROVA F21.4\n%%EOF\n' };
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






// ── Prova fascicolo della sede (F21.4) ─────────────────────────────────
const q = x => x === null || x === undefined ? 'null' : "'" + String(x).replace(/'/g, "''") + "'";
const uuid = () => crypto.randomUUID();

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con348 = psql("select count(*) from pg_proc where proname = 'fascicolo_sede_attivo'") === '1';
  righe.push('database: ' + CONF.SMOKE_DB_NAME + (con348 ? ' CON sql/348' : ' SENZA sql/348'));
  const storageCreato = psql("select to_regclass('storage.objects') is null") === 't';
  psqlAdmin(`create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now())`);

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), com = primo('commerciale'), ct = primo('capo_tecnico'), tec = primo('tecnico'), rapp = primo('rappresentante');
  if (!seg || !com || !ct || !tec || !rapp) fermati('servono segreteria, commerciale, capo tecnico, tecnico e rappresentante attivi');

  const ID = { cli: uuid(), sede: uuid(), prev: uuid(), prog: uuid(), sch: uuid(), p1: uuid(), p2: uuid(), c: uuid(), ord: uuid(), d1: uuid(), d2: uuid() };
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.avvisi where rif_id in (${q(ID.c)}, ${q(ID.cli)});
    delete from public.impianti where cliente_id = ${q(ID.cli)};
    delete from public.documenti_cliente where cliente_id = ${q(ID.cli)};
    delete from public.portale_clienti where cliente_id = ${q(ID.cli)};
    delete from storage.objects where name like ${q(ID.c + '/%')} or name like ${q(ID.cli + '/%')};
    delete from public.commesse_documenti where commessa_id = ${q(ID.c)};
    delete from public.ordini_fornitori_voci where ordine_id = ${q(ID.ord)};
    delete from public.ordini_fornitori where id = ${q(ID.ord)};
    delete from public.commesse_storico where commessa_id = ${q(ID.c)};
    delete from public.commesse where id = ${q(ID.c)};
    delete from public.progetti_tecnici_posizioni where progetto_tecnico_id = ${q(ID.prog)};
    delete from public.progetti_tecnici_schede where progetto_tecnico_id = ${q(ID.prog)};
    delete from public.progetti_tecnici where id = ${q(ID.prog)};
    delete from public.preventivi where id = ${q(ID.prev)};
    delete from public.sedi_cliente where id = ${q(ID.sede)};
    delete from public.clienti where id = ${q(ID.cli)};`);
  psqlAdmin(`set session_replication_role = replica;
    insert into public.clienti (id, ragione_sociale, piva, indirizzo, cap, citta, provincia, stato, rappresentante_id) values (${q(ID.cli)}, 'PROVA F21.4 Condominio Aurora', '01234567892', 'Via Aurora 1', '56100', 'Pisa', 'PI', 'attivo', ${q(rapp.id)});
    insert into public.sedi_cliente (id, cliente_id, tipo, nome, via, civico, cap, citta, provincia) values (${q(ID.sede)}, ${q(ID.cli)}, 'operativa', 'Garage F214', 'Via del Garage', '4', '56121', 'Pisa', 'PI');
    insert into public.preventivi (id, cliente_id, stato, totale_imponibile, iva_perc, note, data_emissione, anticipo_richiesto, rappresentante_id) values (${q(ID.prev)}, ${q(ID.cli)}, 'accettato', 9000, 22, 'PROVA F21.4', current_date - 90, false, ${q(rapp.id)});
    insert into public.progetti_tecnici (id, cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica) values (${q(ID.prog)}, ${q(ID.cli)}, ${q(rapp.id)}, 'PROVA F21.4 porte', 'porte_rei', 'PROVA F21.4');
    insert into public.progetti_tecnici_schede (id, progetto_tecnico_id, famiglia, numero) values (${q(ID.sch)}, ${q(ID.prog)}, 'porte_rei', 1);
    insert into public.progetti_tecnici_posizioni (id, progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values
      (${q(ID.p1)}, ${q(ID.prog)}, ${q(ID.sch)}, 1, 'Uscita garage', 1, '{"rei":"rei_60","piano":"Interrato"}'),
      (${q(ID.p2)}, ${q(ID.prog)}, ${q(ID.sch)}, 2, 'Locale caldaia', 1, '{"rei":"rei_120"}');
    insert into public.commesse (id, anno, numero, cliente_id, sede_id, preventivo_id, progetto_tecnico_id, titolo, importo_imponibile, stato, data_inizio) values
      (${q(ID.c)}, 2099, 941, ${q(ID.cli)}, ${q(ID.sede)}, ${q(ID.prev)}, ${q(ID.prog)}, 'PROVA F21.4 porte garage', 9000, 'chiusa', current_date - 60);
    insert into public.commesse_storico (commessa_id, da_stato, a_stato, tipo, cambiato_il) values (${q(ID.c)}, 'in_corso', 'fine_lavori', 'avanti', now() - interval '10 days'),
      (${q(ID.c)}, 'fine_lavori', 'chiusa', 'avanti', now() - interval '2 days');
    insert into public.ordini_fornitori (id, commessa_id, numero, codice, fornitore_id, fornitore_ragione_sociale, data_ordine, arrivo_previsto, stato)
      values (${q(ID.ord)}, ${q(ID.c)}, 1, '2099-941/F1', (select id from public.fornitori order by id limit 1), 'Fornitore prova', current_date - 50, current_date - 30, 'ordinato');
    insert into public.ordini_fornitori_voci (ordine_id, posizione, descrizione, quantita, prezzo_unitario, lotto, posizione_codice) values
      (${q(ID.ord)}, 1, 'Porta REI 60 900x2100', 1, 500, 'F214-MAT-001', 'P-01'),
      (${q(ID.ord)}, 2, 'Porta REI 120 800x2000', 1, 600, null, 'P-02');
    insert into public.commesse_documenti (id, commessa_id, cartella, nome_file, storage_path, caricato_da_nome, dimensione, tipo_mime) values
      (${q(ID.d1)}, ${q(ID.c)}, 'chiusura', 'Dichiarazione_messa_in_opera_2099-941_PROVA.pdf', ${q(ID.c + '/chiusura/dmo941.pdf')}, 'Prova', 30, 'application/pdf'),
      (${q(ID.d2)}, ${q(ID.c)}, 'chiusura', 'Dichiarazione_subappaltatore_2099-941_Posatori.pdf', ${q(ID.c + '/chiusura/sub941.pdf')}, 'Prova', 30, 'application/pdf');`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) && !(ammessi || []).includes(x.dove) && !(x.status === 400 && /relationship/.test(x.msg)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  const entra = async u => { const s = await apriSito(browser, url); sessioni.push(s); await login(s, u); return s; };
  const apriCommessa = async s => { await s.page.evaluate(async id => { await openCommessaDetail(id); }, ID.c); await attendiQuiete(s.stato, 1800); };
  const toccaAMe = s => s.page.evaluate(() => Array.from(document.querySelectorAll('[id^="tam-"]')).map(x => x.innerText).join('\n'));
  const nPubblicati = () => psql(`select count(*) from public.documenti_cliente where cliente_id = ${q(ID.cli)}` + (con348 ? ' and pubblicato_il is not null' : ''));

  try {
    // 1. Segreteria
    const s1 = await entra(seg);
    await apriCommessa(s1);
    const box1 = await s1.page.evaluate(() => ge('cmd-fascicolo') ? ge('cmd-fascicolo').innerText : null);
    if (!con348) {
      if (box1) KO('1. senza sql/348: il riquadro c\'è: ' + box1.slice(0, 100));
      else righe.push('1. senza sql/348: commessa chiusa senza riquadro del fascicolo');
      await s1.page.evaluate(async id => { currentCliId = id; await loadDocumentiCliente(id); }, ID.cli);
      await attendiQuiete(s1.stato, 800);
      const lista = await s1.page.evaluate(() => ge('lista-doc-cli') ? ge('lista-doc-cli').innerText : '');
      if (/Inviato al cliente/.test(lista)) KO('1. senza sql/348: lista documenti con «inviato»');
      else righe.push('1. senza sql/348: documenti del cliente come prima');
    } else {
      const spunte = await s1.page.evaluate(() => Array.from(document.querySelectorAll('#cmd-fascicolo input[data-fascicolo-doc]')).map(x => x.dataset.fascicoloDoc + ':' + x.checked));
      if (!/Fascicolo della sede del cliente/.test(box1 || '') || !/Garage F214/.test(box1) || !/saldo|fattura finale/i.test(box1)
          || !spunte.includes(ID.d1 + ':true') || !spunte.includes(ID.d2 + ':false') || !/Porte posate: 2/.test(box1))
        KO('1. segreteria, riquadro: ' + JSON.stringify({ box1: (box1 || '').slice(0, 400), spunte }));
      else righe.push('1. segreteria: riquadro «📤 Fascicolo della sede del cliente» con la sede, avviso giallo del saldo, dichiarazione spuntata, subappaltatore no, 2 porte posate');
      s1.stato.dialoghi = [];
      await s1.page.click('#cmd-fascicolo-pubblica');
      await attendiQuiete(s1.stato, 2500);
      const riga = psql(`select concat_ws('|', visibile_cliente, sede_id = ${q(ID.sede)}, commessa_id = ${q(ID.c)}, pubblicato_da = ${q(seg.id)}, storage_path like ${q(ID.cli + '/fascicolo/' + ID.c + '/' + ID.d1 + '_%')}) from public.documenti_cliente where commessa_documento_id = ${q(ID.d1)}`);
      const caricato = s1.stato.caricamenti.some(x => x.startsWith('documenti-clienti/' + ID.cli + '/fascicolo/'));
      const porte = psql(`select string_agg(tipo || '=' || matricola || '=' || coalesce(posizione_codice, ''), ',' order by posizione_codice) from public.impianti where cliente_id = ${q(ID.cli)} and sede_id = ${q(ID.sede)} and eliminato_il is null`);
      if (riga !== 't|t|t|t|t' || !caricato || !s1.stato.dialoghi.some(d => /Pubblicare lo stesso\?/.test(d)) || nPubblicati() !== '1')
        KO('1. segreteria, pubblicazione: ' + JSON.stringify({ riga, caricato, dialoghi: s1.stato.dialoghi, n: nPubblicati(), car: s1.stato.caricamenti }));
      else righe.push('1. segreteria: «📤 Pubblica nel fascicolo del cliente» → conferma del saldo, file copiato in documenti-clienti, documento visibile al cliente con sede, commessa e chi');
      if (porte !== 'porta_rei=F214-MAT-001=P-01,porta_rei=2099-941 P-02=P-02') KO('1. registro presidi: ' + porte);
      else righe.push('1. segreteria: 2 porte nel registro presidi della sede (matricola dall\'ordine; senza matricola «2099-941 P-02»)');
      const box1b = await s1.page.evaluate(() => ge('cmd-fascicolo') ? ge('cmd-fascicolo').innerText : '');
      if (!/inviato al cliente il/.test(box1b)) KO('1. riquadro dopo: ' + box1b.slice(0, 300));
      else righe.push('1. riquadro dopo: «🔒 … inviato al cliente il …»');
      // secondo giro (console): nessun doppione
      const r2 = await s1.page.evaluate(async (c, d) => {
        const a = await db.rpc('pubblica_documento_finale', { p_commessa_id: c, p_documento_id: d });
        const b = await db.rpc('registra_porte_posate_presidi', { p_commessa_id: c });
        return { a: a.error ? a.error.code : a.data, b: b.error ? b.error.code : b.data };
      }, ID.c, ID.d1);
      if (!r2.a || r2.a.gia_pubblicato !== true || !r2.b || r2.b.aggiunte !== 0 || nPubblicati() !== '1' || psql(`select count(*) from public.impianti where cliente_id = ${q(ID.cli)}`) !== '2')
        KO('1. secondo clic: ' + JSON.stringify(r2));
      else righe.push('1. secondo clic: «già pubblicato», nessuna porta in più');
      // scheda cliente > Documenti
      await s1.page.evaluate(async id => { currentCliId = id; await loadDocumentiCliente(id); }, ID.cli);
      await attendiQuiete(s1.stato, 800);
      const lista = await s1.page.evaluate(() => ge('lista-doc-cli') ? ge('lista-doc-cli').innerHTML : '');
      if (!/Inviato al cliente il/.test(lista) || /eliminaDocumentoCliente/.test(lista)) KO('1. scheda cliente > Documenti: ' + lista.slice(0, 300));
      else righe.push('1. scheda cliente > Documenti: «🔒 Inviato al cliente il …», nessun 🗑️');
      const del = await s1.page.evaluate(async d => {
        const r = await db.from('documenti_cliente').delete().eq('commessa_documento_id', d);
        return r.error ? r.error.code : 'passata';
      }, ID.d1);
      if (del !== '42501' || nPubblicati() !== '1') KO('1. segreteria da console cancella: ' + del);
      else righe.push('1. segreteria da console: cancellare il documento inviato rifiutato dal database (42501)');
      // pagina Presidi
      await s1.page.evaluate(() => gotoPage('presidi'));
      await attendiQuiete(s1.stato, 2000);
      const pa = await s1.page.evaluate(() => (typeof PA !== 'undefined' ? PA : []).filter(p => /F214-MAT-001|2099-941 P-02/.test(p.matricola || '')).map(p => p.matricola + '|' + p.sede_label));
      if (pa.length !== 2 || !pa.every(x => /Garage F214/.test(x))) KO('1. pagina Presidi: ' + JSON.stringify(pa));
      else righe.push('1. pagina Presidi: le due porte nella sede «Garage F214»');
    }
    erroriJs(s1, 'segreteria'); erroriRete(s1, 'segreteria', con348 ? ['/documenti_cliente'] : []);
    await chiudi(s1);

    // 2. Portale del cliente
    {
      const tok = (() => {
        const esiste = psql(`select token from public.portale_clienti where cliente_id = ${q(ID.cli)} limit 1`);
        if (esiste) return esiste;
        psqlAdmin(`insert into public.portale_clienti (cliente_id, email) values (${q(ID.cli)}, 'f214-' || ${q(ID.cli)} || '@example.invalid')`);
        return psql(`select token from public.portale_clienti where cliente_id = ${q(ID.cli)} limit 1`);
      })();
      const s2 = await (async () => {
        const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
        const stato = { dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], rimossi: [], funzioni: [], percorso: null, agitoCome: 0, agitoComeValori: new Set() };
        const page = await preparaPagina(contesto, stato);
        await page.goto(url + '?portale=' + encodeURIComponent(tok), { waitUntil: 'load', timeout: 120000 });
        await attendiQuiete(stato, 2500);
        const s = { contesto, stato, page }; sessioni.push(s); return s;
      })();
      await s2.page.evaluate(async () => { if (typeof portaleCaricaDocs === 'function') await portaleCaricaDocs(); });
      await attendiQuiete(s2.stato, 1200);
      const docs = await s2.page.evaluate(() => ge('portale-lista-docs') ? ge('portale-lista-docs').innerText : '');
      if (con348 && !/Dichiarazione_messa_in_opera_2099-941_PROVA\.pdf/.test(docs)) KO('2. portale: documento assente: ' + docs.slice(0, 300));
      else if (con348) righe.push('2. portale del cliente (link): la dichiarazione c\'è, la dichiarazione del subappaltatore no');
      else righe.push('2. senza sql/348: portale aperto senza errori');
      if (con348 && /Dichiarazione_subappaltatore/.test(docs)) KO('2. portale: c\'è la dichiarazione del subappaltatore');
      erroriJs(s2, 'portale'); erroriRete(s2, 'portale');
      await chiudi(s2);
    }

    // 3. Rappresentante
    const s3 = await entra(rapp);
    await attendiQuiete(s3.stato, 3000);
    const tam3 = await toccaAMe(s3);
    if (con348 && !/Proponi il contratto di manutenzione/.test(tam3)) KO('3. rappresentante, Cosa tocca a me: ' + tam3.slice(0, 400));
    else if (con348) righe.push('3. rappresentante: Cosa tocca a me con «Proponi il contratto di manutenzione»');
    if (!con348 && /Proponi il contratto di manutenzione/.test(tam3)) KO('3. senza sql/348: riga del contratto');
    else if (!con348) righe.push('3. senza sql/348: rappresentante senza la riga');
    erroriJs(s3, 'rappresentante'); erroriRete(s3, 'rappresentante');
    await chiudi(s3);

    // 4. Ruoli non ammessi da console
    if (con348) {
      for (const [u, chi] of [[tec, 'tecnico'], [ct, 'capo tecnico'], [rapp, 'rappresentante'], [com, 'Acquisti']]) {
        const s4 = await entra(u);
        const r4 = await s4.page.evaluate(async (c, d) => {
          const a = await db.rpc('pubblica_documento_finale', { p_commessa_id: c, p_documento_id: d });
          const b = await db.rpc('registra_porte_posate_presidi', { p_commessa_id: c });
          const e = await db.rpc('fascicolo_sede_commessa', { p_commessa_id: c });
          return [a, b, e].map(x => x.error ? x.error.code : 'passata');
        }, ID.c, ID.d2);
        if (r4.some(x => x !== '42501')) KO('4. ' + chi + ' da console: ' + JSON.stringify(r4));
        else righe.push('4. ' + chi + ' da console: pubblicare, registrare le porte e leggere il riquadro rifiutati dal database (42501)');
        erroriJs(s4, chi);
        await chiudi(s4);
      }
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
