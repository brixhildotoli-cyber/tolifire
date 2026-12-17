#!/usr/bin/env node
// Dichiarazione del subappaltatore (js/170, F21.3; sql/347).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>; il test
// mette e toglie i propri dati di prova). Da far girare CON sql/347 e SENZA
// (dopo il 347-...-ROLLBACK): il test capisce da solo quale dei due.
// Dati: commessa in fine lavori con due subappaltatori, ordine O1 (SAL al 50%)
// e ordine O2 (nessun SAL).
// Con sql/347:
//  1. Acquisti (commerciale): SAL del 100% di O1 senza dichiarazione → avviso
//     giallo nell'anteprima e conferma «Pagare lo stesso?»; risposta «no» =
//     SAL non registrato; SAL del 100% di O2 con «sì» = registrato (nessun blocco).
//  2. Segreteria: Cosa tocca a me con «Dichiarazione del subappaltatore
//     mancante», riga gialla nella commessa, modello PDF (intestazione del
//     subappaltatore, commessa, lavori), caricamento del firmato in Chiusura
//     → «da controllare dall'ingegnere»; da console non approva (42501).
//  3. Ingegnere: Cosa tocca a me, riquadro in «📜 Certificati», «✓ Controllata»
//     → approvata con nome e data.
//  4. Acquisti: SAL del 100% di O1 con la dichiarazione controllata → nessun
//     avviso, nessuna conferma.
//  5. Tecnico e capo tecnico da console: rifiutati dal database (42501).
// Senza sql/347: nessun riquadro, nessun avviso né conferma al saldo, nessun
// errore (solo il 404 di rpc/dichiarazioni_subappaltatore_attiva).
// PDF in SMOKE_RISULTATI/pdf (predefinita: $TMPDIR/toli-dichiarazione-subappaltatore),
// mai nei Download.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node dichiarazione-subappaltatore.spec.js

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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-dichiarazione-subappaltatore');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F21.3';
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






// ── Prova dichiarazione del subappaltatore (F21.3) ─────────────────────
const q = x => x === null || x === undefined ? 'null' : "'" + String(x).replace(/'/g, "''") + "'";
const uuid = () => crypto.randomUUID();

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con347 = psql("select count(*) from pg_proc where proname = 'dichiarazioni_subappaltatore_attiva'") === '1';
  righe.push('database: ' + CONF.SMOKE_DB_NAME + (con347 ? ' CON sql/347' : ' SENZA sql/347'));
  fs.mkdirSync(path.join(CARTELLA_OUT, 'pdf'), { recursive: true });
  // La copia locale non ha lo Storage: una storage.objects minima (solo nella
  // copia, tolta alla fine se l'ha creata questo test: link-caricamento non la vuole)
  const storageCreato = psql("select to_regclass('storage.objects') is null") === 't';
  psqlAdmin(`create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now())`);

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), ing = primo('ingegnere'), com = primo('commerciale'), ct = primo('capo_tecnico'), tec = primo('tecnico'), rapp = primo('rappresentante');
  if (!seg || !ing || !com || !ct || !tec || !rapp) fermati('servono segreteria, ingegnere, commerciale, capo tecnico, tecnico e rappresentante attivi');

  const ID = { cli: uuid(), sede: uuid(), prev: uuid(), c: uuid(), s1: uuid(), s2: uuid(), o1: uuid(), o2: uuid() };
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    ${con347 ? `delete from public.dichiarazioni_subappaltatore where commessa_id = ${q(ID.c)};` : ''}
    delete from public.ordini_subappalto_sal where ordine_id in (${q(ID.o1)}, ${q(ID.o2)});
    delete from public.ordini_subappalto where id in (${q(ID.o1)}, ${q(ID.o2)});
    delete from public.commesse_documenti where commessa_id = ${q(ID.c)};
    delete from storage.objects where name like ${q(ID.c + '/%')};
    delete from public.commesse_storico where commessa_id = ${q(ID.c)};
    delete from public.avvisi where rif_id = ${q(ID.c)};
    delete from public.commesse where id = ${q(ID.c)};
    delete from public.preventivi_voci where preventivo_id = ${q(ID.prev)};
    delete from public.preventivi where id = ${q(ID.prev)};
    delete from public.sedi_cliente where id = ${q(ID.sede)};
    delete from public.clienti where id = ${q(ID.cli)};
    delete from public.subappaltatori where id in (${q(ID.s1)}, ${q(ID.s2)});`);
  psqlAdmin(`set session_replication_role = replica;
    insert into public.clienti (id, ragione_sociale, piva, indirizzo, cap, citta, provincia, stato) values (${q(ID.cli)}, 'PROVA F21.3 Condominio Subappalti', '01234567891', 'Via dei Mille 3', '56100', 'Pisa', 'PI', 'attivo');
    insert into public.sedi_cliente (id, cliente_id, tipo, nome, via, civico, cap, citta, provincia) values (${q(ID.sede)}, ${q(ID.cli)}, 'operativa', 'Capannone sud', 'Via del Lavoro', '7', '56121', 'Pisa', 'PI');
    insert into public.preventivi (id, cliente_id, stato, totale_imponibile, iva_perc, note, data_emissione, anticipo_richiesto) values (${q(ID.prev)}, ${q(ID.cli)}, 'accettato', 20000, 22, 'PROVA F21.3', current_date, false);
    insert into public.commesse (id, anno, numero, cliente_id, sede_id, preventivo_id, titolo, importo_imponibile, stato, data_inizio) values
      (${q(ID.c)}, 2099, 931, ${q(ID.cli)}, ${q(ID.sede)}, ${q(ID.prev)}, 'PROVA F21.3 porte in subappalto', 20000, 'fine_lavori', current_date - 30);
    insert into public.commesse_storico (commessa_id, a_stato, tipo) values (${q(ID.c)}, 'approvata', 'nascita');
    insert into public.commesse_storico (commessa_id, da_stato, a_stato, tipo) values (${q(ID.c)}, 'in_corso', 'fine_lavori', 'avanti');
    insert into public.subappaltatori (id, ragione_sociale, partita_iva, indirizzo, email) values
      (${q(ID.s1)}, 'PROVA F21.3 Posatori Riuniti Srl', '09876543210', 'Via dei Posatori 5, Livorno', 'posatori@example.invalid'),
      (${q(ID.s2)}, 'PROVA F21.3 Sigillature Srl', '09876543211', 'Via Sigilli 1, Lucca', 'sigilli@example.invalid');
    insert into public.ordini_subappalto (id, commessa_id, numero, codice, subappaltatore_id, subappaltatore_ragione_sociale, subappaltatore_partita_iva, subappaltatore_indirizzo, subappaltatore_email, righe, importo_totale, ritenuta_perc, materiali_toli, stato, creato_da_nome) values
      (${q(ID.o1)}, ${q(ID.c)}, 1, '2099-931/S1', ${q(ID.s1)}, 'PROVA F21.3 Posatori Riuniti Srl', '09876543210', 'Via dei Posatori 5, Livorno', 'posatori@example.invalid',
        '[{"descrizione":"Posa di 12 porte tagliafuoco EI 60","importo":6000}]', 6000, 5, 'Porte e maniglioni forniti da TOLI', 'emesso', 'Prova'),
      (${q(ID.o2)}, ${q(ID.c)}, 2, '2099-931/S2', ${q(ID.s2)}, 'PROVA F21.3 Sigillature Srl', '09876543211', 'Via Sigilli 1, Lucca', 'sigilli@example.invalid',
        '[{"descrizione":"Sigillatura di 40 attraversamenti","importo":2000}]', 2000, 5, null, 'emesso', 'Prova');
    insert into public.ordini_subappalto_sal (ordine_id, numero, percentuale, importo_lordo, ritenuta, netto, data_sal, creato_da_nome) values
      (${q(ID.o1)}, 1, 50, 3000, 150, 2850, current_date - 10, 'Prova');`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) && !(ammessi || []).includes(x.dove) && !(x.status === 400 && /relationship/.test(x.msg)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  const entra = async u => { const s = await apriSito(browser, url); sessioni.push(s); await login(s, u); return s; };
  const apriCommessa = async s => { await s.page.evaluate(async id => { await openCommessaDetail(id); }, ID.c); await attendiQuiete(s.stato, 1800); };
  const nSal = id => psql(`select count(*) from public.ordini_subappalto_sal where ordine_id = ${q(id)}`);
  // SAL al 100% dalla finestra di js/111 (come il bottone «+ SAL»)
  const salCento = async (s, ordine, rispostaConferma) => {
    s.stato.dialoghi = [];
    s.stato.rifiutaConfirm = !rispostaConferma;
    await s.page.evaluate(id => apriSalSubappalto(id), ordine);
    await attendiQuiete(s.stato, 1200);
    await s.page.type('#msal-perc', '100');
    await attendiQuiete(s.stato, 600);
    const avviso = await s.page.evaluate(() => ge('msal-dich-sub') ? ge('msal-dich-sub').innerText : '');
    await s.page.click('#msal-salva');
    await attendiQuiete(s.stato, 1800);
    s.stato.rifiutaConfirm = false;
    await s.page.evaluate(() => { if (ge('m-ordine-subappalto')) closeM('m-ordine-subappalto'); });
    return { avviso, dialoghi: s.stato.dialoghi.slice() };
  };
  const toccaAMe = s => s.page.evaluate(() => { return Array.from(document.querySelectorAll('[id^="tam-"]')).map(x => x.innerText).join('\n'); });

  try {
    // 1. Acquisti: saldo senza dichiarazione
    const s1 = await entra(com);
    await apriCommessa(s1);
    const a1 = await salCento(s1, ID.o1, false);
    if (con347) {
      if (!/Dichiarazione del subappaltatore mancante/.test(a1.avviso) || !a1.dialoghi.some(d => /Pagare lo stesso\?/.test(d)) || nSal(ID.o1) !== '1')
        KO('1. Acquisti, saldo di O1 senza dichiarazione: ' + JSON.stringify({ a1, sal: nSal(ID.o1) }));
      else righe.push('1. Acquisti: SAL del 100% senza dichiarazione → avviso giallo «' + a1.avviso.slice(0, 70) + '…» e conferma «Pagare lo stesso?»; risposto no → SAL non registrato');
      const a2 = await salCento(s1, ID.o2, true);
      if (!a2.dialoghi.some(d => /Pagare lo stesso\?/.test(d)) || nSal(ID.o2) !== '1') KO('1. Acquisti, saldo di O2 confermato: ' + JSON.stringify({ a2, sal: nSal(ID.o2) }));
      else righe.push('1. Acquisti: SAL del 100% di un altro subappaltatore, risposto sì → registrato (nessun blocco)');
      const bx = await s1.page.evaluate(() => !!ge('cmd-dich-sub'));
      if (bx) KO('1. Acquisti: vede il riquadro delle dichiarazioni (deve lavorare come oggi)');
    } else {
      if (a1.avviso || a1.dialoghi.length || nSal(ID.o1) !== '2') KO('1. senza sql/347, Acquisti: ' + JSON.stringify({ a1, sal: nSal(ID.o1) }));
      else righe.push('1. senza sql/347: SAL del 100% registrato come oggi, nessun avviso né conferma');
    }
    erroriJs(s1, 'Acquisti'); erroriRete(s1, 'Acquisti');
    await chiudi(s1);

    // 2. Segreteria
    const s2 = await entra(seg);
    await attendiQuiete(s2.stato, 2500);
    const tam2 = await toccaAMe(s2);
    await apriCommessa(s2);
    const box2 = await s2.page.evaluate(() => ge('cmd-dich-sub') ? ge('cmd-dich-sub').innerText : '');
    if (!con347) {
      if (box2 || /Dichiarazione del subappaltatore/.test(tam2)) KO('2. senza sql/347, segreteria: ' + box2.slice(0, 100));
      else righe.push('2. senza sql/347: segreteria senza riquadro né riga in Cosa tocca a me');
    } else {
      if (!/Dichiarazione del subappaltatore mancante/.test(tam2)) KO('2. segreteria: Cosa tocca a me senza la riga: ' + tam2.slice(0, 300));
      else righe.push('2. segreteria: Cosa tocca a me con «Dichiarazione del subappaltatore mancante»');
      if (!/Posatori Riuniti/.test(box2) || !/Dichiarazione del subappaltatore mancante/.test(box2)) KO('2. segreteria, riquadro della commessa: ' + box2.slice(0, 300));
      else righe.push('2. segreteria: nella commessa «📝 Dichiarazioni dei subappaltatori» con la riga gialla «Dichiarazione del subappaltatore mancante»');
      // modello PDF
      const m = await s2.page.evaluate(async sub => {
        const e = await scaricaModelloDichSub(sub);
        if (!e) return null;
        const buf = new Uint8Array(await e.blob.arrayBuffer());
        let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        return { nome: e.nomeFile, base64: btoa(bin) };
      }, ID.s1);
      if (!m) KO('2. segreteria: modello non generato');
      else {
        const buf = Buffer.from(m.base64, 'base64');
        fs.writeFileSync(path.join(CARTELLA_OUT, 'pdf', m.nome), buf);
        const testo = []; buf.toString('latin1').replace(/\(((?:\\.|[^\\)])*)\)\s*Tj/g, (x, t) => { testo.push(t.replace(/\\\(/g, '(').replace(/\\\)/g, ')')); return x; });
        const t = testo.join('\n');
        const attese = ['PROVA F21.3 Posatori Riuniti Srl', '09876543210', '2099-931', 'PROVA F21.3 Condominio Subappalti', 'Posa di 12 porte tagliafuoco EI 60', 'DICHIARAZIONE DI CORRETTA', 'Porte e maniglioni forniti da TOLI', 'legale rappresentante'];
        const mancano = attese.filter(a => !t.includes(a));
        if (mancano.length || !/^Dichiarazione_subappaltatore_/.test(m.nome)) KO('2. modello PDF: mancano ' + JSON.stringify(mancano) + ' nome ' + m.nome);
        else righe.push('2. segreteria: modello «' + m.nome + '» con intestazione del subappaltatore, commessa, cliente, lavori e materiali di TOLI');
      }
      // caricamento della firmata
      const filePdf = path.join(CARTELLA_OUT, 'firmata-prova.pdf');
      fs.writeFileSync(filePdf, '%PDF-1.4\n% PROVA F21.3 firmata\n%%EOF\n');
      const inp = await s2.page.$('#cmd-dich-sub input[type=file][data-sub="' + ID.s1 + '"]');
      if (!inp) KO('2. segreteria: manca «📤 Carica la firmata»');
      else {
        await inp.uploadFile(filePdf);
        await attendiQuiete(s2.stato, 3000);
        const st = psql(`select d.stato || ':' || cd.cartella from public.dichiarazioni_subappaltatore d join public.commesse_documenti cd on cd.id = d.documento_id where d.commessa_id = ${q(ID.c)} and d.subappaltatore_id = ${q(ID.s1)}`);
        const box2b = await s2.page.evaluate(() => ge('cmd-dich-sub') ? ge('cmd-dich-sub').innerText : '');
        if (st !== 'caricata:chiusura' || !/da controllare dall'ingegnere/.test(box2b)) KO('2. segreteria, caricamento: ' + st + ' ' + box2b.slice(0, 200));
        else righe.push('2. segreteria: «📤 Carica la firmata» → file nella cartella Chiusura, riga «⏳ Caricata … da controllare dall\'ingegnere»');
      }
      const c2 = await s2.page.evaluate(async c => {
        const id = (await db.from('dichiarazioni_subappaltatore').select('id').eq('commessa_id', c)).data[0].id;
        const r = await db.rpc('approva_dichiarazione_subappaltatore', { p_id: id, p_nota: null });
        return r.error ? r.error.code : 'passata';
      }, ID.c);
      if (c2 !== '42501') KO('2. segreteria da console approva: ' + c2);
      else righe.push('2. segreteria da console: approvare rifiutato dal database (42501)');
    }
    erroriJs(s2, 'segreteria'); erroriRete(s2, 'segreteria', ['/rpc/approva_dichiarazione_subappaltatore']);
    await chiudi(s2);

    // 3. Ingegnere
    const s3 = await entra(ing);
    await attendiQuiete(s3.stato, 2500);
    const tam3 = await toccaAMe(s3);
    await s3.page.evaluate(() => gotoPage('certificati-ingegnere'));
    await attendiQuiete(s3.stato, 2500);
    const box3 = await s3.page.evaluate(() => ge('ing-dich-sub') ? ge('ing-dich-sub').innerText : '');
    if (!con347) {
      if (box3 || /subappaltatori da controllare/.test(tam3)) KO('3. senza sql/347, ingegnere: ' + box3.slice(0, 100));
      else righe.push('3. senza sql/347: ingegnere senza riquadro');
    } else {
      if (!/Dichiarazioni dei subappaltatori da controllare/.test(tam3)) KO('3. ingegnere: Cosa tocca a me senza la riga: ' + tam3.slice(0, 300));
      else righe.push('3. ingegnere: Cosa tocca a me con «Dichiarazioni dei subappaltatori da controllare»');
      if (!/Posatori Riuniti/.test(box3) || !/2099-931/.test(box3)) KO('3. ingegnere, riquadro: ' + box3.slice(0, 300));
      else {
        s3.stato.dialoghi = [];
        await s3.page.click('#ing-dich-sub button.btn.p');
        await attendiQuiete(s3.stato, 2000);
        const st = psql(`select d.stato || ':' || (d.approvata_da = ${q(ing.id)}) || ':' || (d.approvata_il is not null) from public.dichiarazioni_subappaltatore d where d.commessa_id = ${q(ID.c)} and d.subappaltatore_id = ${q(ID.s1)}`);
        const box3b = await s3.page.evaluate(() => ge('ing-dich-sub') ? ge('ing-dich-sub').innerText : '');
        if (st !== 'approvata:true:true' || !/Nessuna dichiarazione da controllare/.test(box3b)) KO('3. ingegnere, approvazione: ' + st + ' ' + box3b.slice(0, 200));
        else righe.push('3. ingegnere: «📜 Certificati» → «📝 Dichiarazioni dei subappaltatori da controllare», «✓ Controllata» → approvata con il suo nome e la data');
      }
    }
    erroriJs(s3, 'ingegnere'); erroriRete(s3, 'ingegnere');
    await chiudi(s3);

    // 4. Acquisti: saldo con la dichiarazione controllata
    if (con347) {
      const s4 = await entra(com);
      await apriCommessa(s4);
      const a4 = await salCento(s4, ID.o1, true);
      if (a4.avviso || a4.dialoghi.length || nSal(ID.o1) !== '2') KO('4. Acquisti, saldo con dichiarazione: ' + JSON.stringify({ a4, sal: nSal(ID.o1) }));
      else righe.push('4. Acquisti: SAL del 100% con la dichiarazione controllata → nessun avviso, nessuna conferma, registrato');
      erroriJs(s4, 'Acquisti'); erroriRete(s4, 'Acquisti');
      await chiudi(s4);
    }

    // 5. Ruoli non ammessi da console
    for (const [u, chi] of [[tec, 'tecnico'], [ct, 'capo tecnico'], [rapp, 'rappresentante']]) {
      const s5 = await entra(u);
      const r5 = await s5.page.evaluate(async (c, sub) => {
        const a = await db.rpc('registra_dichiarazione_subappaltatore', { p_commessa_id: c, p_subappaltatore_id: sub, p_documento_id: c });
        const b = await db.rpc('dichiarazioni_subappaltatore_commessa', { p_commessa_id: c });
        const d = await db.rpc('approva_dichiarazione_subappaltatore', { p_id: c, p_nota: null });
        return [a, b, d].map(x => x.error ? x.error.code : 'passata');
      }, ID.c, ID.s1);
      if (con347 && r5.some(x => x !== '42501')) KO('5. ' + chi + ' da console: ' + JSON.stringify(r5));
      else if (con347) righe.push('5. ' + chi + ' da console: collegare, leggere e approvare rifiutati dal database (42501)');
      erroriJs(s5, chi);
      await chiudi(s5);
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
  console.log('PDF di prova in ' + path.join(CARTELLA_OUT, 'pdf'));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
