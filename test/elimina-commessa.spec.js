#!/usr/bin/env node
// Elimina commessa (js/167, sql/343): titolare e informatico.
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>; il test
// mette e toglie i propri dati di prova).
// Con sql/343 nella copia:
//  1. Titolare: in fondo alla commessa con ordine, DDT, documento (file nella
//     cartella), firma e bozza di fattura c'è «🗑️ Elimina commessa»; la
//     finestra elenca cosa verrà cancellato; il bottone di conferma resta
//     spento con un codice sbagliato e si accende con quello giusto; dopo la
//     conferma la commessa e il collegato non ci sono più, il preventivo resta
//     accettato senza commessa, i file della cartella sono stati tolti e il
//     sito torna all'elenco.
//  2. Titolare: commessa con una fattura emessa: nessuna conferma, l'elenco
//     della fattura e «✕ Annulla commessa», che apre «Stato e storico».
//  3. Informatico: vede il bottone (ROLE titolare).
//  4. Segreteria (ruolo non ammesso): nessun bottone; da console anteprima ed
//     eliminazione rifiutate dal database (42501), la commessa resta.
// Senza sql/343 (dopo il ROLLBACK): nessun bottone per il titolare, nessun
// errore (solo il 404 di rpc/elimina_commessa_attiva).
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node elimina-commessa.spec.js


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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-elimina-commessa');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/343';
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




// ── Prova elimina commessa (sql/343) ───────────────────────────────────
const q = x => "'" + String(x).replace(/'/g, "''") + "'";

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con343 = psql("select count(*) from pg_proc where proname = 'elimina_commessa_attiva'") === '1';
  psqlAdmin(`do $$ begin if to_regclass('storage.objects') is null then create schema if not exists storage;
    create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now()); end if; end $$`);

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), inf = primo('informatico'), seg = primo('segreteria'), rap = primo('rappresentante'), com = primo('commerciale'), tec = primo('tecnico');
  if (!tit || !inf || !seg || !rap || !com || !tec) fermati('servono titolare, informatico, segreteria, rappresentante, commerciale e tecnico attivi');
  const forn = psql('select id from public.fornitori order by id limit 1');
  if (!forn) fermati('serve un fornitore');

  const ID = { cli: crypto.randomUUID(), pA: crypto.randomUUID(), pB: crypto.randomUUID(), pC: crypto.randomUUID(),
    cA: crypto.randomUUID(), cB: crypto.randomUUID(), cC: crypto.randomUUID(), doc: crypto.randomUUID(), ord: crypto.randomUUID(),
    ddt: crypto.randomUUID(), fb: crypto.randomUUID(), fe: crypto.randomUUID(), ddtY: crypto.randomUUID(), fbY: crypto.randomUUID() };
  const commesse = [ID.cA, ID.cB, ID.cC].map(q).join(',');
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.fatture_righe where fattura_id in (select id from public.fatture where cliente_id = ${q(ID.cli)});
    delete from public.fatture where cliente_id = ${q(ID.cli)};
    delete from public.documenti_firme where commessa_id in (${commesse});
    delete from public.ddt_righe where ddt_id in (${q(ID.ddt)}, ${q(ID.ddtY)});
    delete from public.ddt where id in (${q(ID.ddt)}, ${q(ID.ddtY)});
    delete from public.ordini_fornitori_voci where ordine_id = ${q(ID.ord)};
    delete from public.ordini_fornitori where id = ${q(ID.ord)};
    delete from public.commesse_documenti where commessa_id in (${commesse});
    delete from public.commesse_storico where commessa_id in (${commesse});
    delete from public.commesse_faldone_voci where commessa_id in (${commesse});
    delete from public.commesse_faldone_persone where commessa_id in (${commesse});
    delete from public.commesse_faldone where commessa_id in (${commesse});
    delete from public.avvisi where rif_id in (${commesse});
    delete from public.commesse where id in (${commesse});
    delete from public.preventivi where id in (${[ID.pA, ID.pB, ID.pC].map(q).join(',')});
    delete from public.clienti where id = ${q(ID.cli)};
    delete from storage.objects where ${[ID.cA, ID.cB, ID.cC].map(c => 'name like ' + q(c + '/%')).join(' or ')};`);
  psqlAdmin(`set session_replication_role = replica;
    insert into public.clienti (id, ragione_sociale, rappresentante_id, stato) values (${q(ID.cli)}, 'PROVA sql/343 Cliente', ${q(rap.id)}, 'attivo');
    insert into public.preventivi (id, cliente_id, commerciale_id, rappresentante_id, stato, totale_imponibile, iva_perc, note, data_emissione, anticipo_richiesto)
    values (${q(ID.pA)}, ${q(ID.cli)}, ${q(com.id)}, ${q(rap.id)}, 'accettato', 1000, 22, 'PROVA sql/343', current_date, false),
           (${q(ID.pB)}, ${q(ID.cli)}, ${q(com.id)}, ${q(rap.id)}, 'accettato', 1000, 22, 'PROVA sql/343', current_date, false),
           (${q(ID.pC)}, ${q(ID.cli)}, ${q(com.id)}, ${q(rap.id)}, 'accettato', 1000, 22, 'PROVA sql/343', current_date, false);
    insert into public.commesse (id, anno, numero, cliente_id, preventivo_id, titolo, importo_imponibile)
    values (${q(ID.cA)}, 2099, 911, ${q(ID.cli)}, ${q(ID.pA)}, 'PROVA sql/343 da eliminare', 1000),
           (${q(ID.cB)}, 2099, 912, ${q(ID.cli)}, ${q(ID.pB)}, 'PROVA sql/343 con fattura emessa', 1000),
           (${q(ID.cC)}, 2099, 913, ${q(ID.cli)}, ${q(ID.pC)}, 'PROVA sql/343 segreteria', 1000);
    insert into public.commesse_storico (commessa_id, a_stato, tipo) values (${q(ID.cA)}, 'approvata', 'nascita'), (${q(ID.cB)}, 'approvata', 'nascita'), (${q(ID.cC)}, 'approvata', 'nascita');
    insert into public.commesse_documenti (id, commessa_id, cartella, nome_file, storage_path) values (${q(ID.doc)}, ${q(ID.cA)}, 'altro', 'verbale.pdf', ${q(ID.cA + '/altro/verbale.pdf')});
    insert into storage.objects (bucket_id, name, owner_id) values ('commesse-documenti', ${q(ID.cA + '/altro/verbale.pdf')}, ${q(tit.id)});
    insert into public.documenti_firme (documento_id, commessa_id, tipo, stato, impronta_sha256, dimensione) values (${q(ID.doc)}, ${q(ID.cA)}, 'pos', 'approvato', repeat('a', 64), 1234);
    insert into public.ordini_fornitori (id, commessa_id, numero, codice, fornitore_id, fornitore_ragione_sociale, data_ordine, arrivo_previsto, stato, origine, allegato_path, allegato_nome)
    values (${q(ID.ord)}, ${q(ID.cA)}, 1, '2099-911/PROVA1', ${q(forn)}, 'Fornitore', current_date, current_date + 7, 'ordinato', 'libero', 'ordini-vecchi/prova343.pdf', 'prova343.pdf');
    insert into public.ordini_fornitori_voci (ordine_id, posizione, descrizione, quantita, prezzo_unitario) values (${q(ID.ord)}, 1, 'Porta REI 60', 2, 450);
    insert into public.ddt (id, cliente_id, tecnico_id, commessa_id) values (${q(ID.ddt)}, ${q(ID.cli)}, ${q(tec.id)}, ${q(ID.cA)});
    insert into public.ddt_righe (ddt_id, descrizione, quantita) values (${q(ID.ddt)}, 'Porta REI 60', 2);
    insert into public.fatture (id, cliente_id, split_payment, stato, commessa_id, origine) values (${q(ID.fb)}, ${q(ID.cli)}, false, 'bozza', ${q(ID.cA)}, 'scheda');
    insert into public.fatture_righe (fattura_id, descrizione, quantita, prezzo_unitario) values (${q(ID.fb)}, 'Anticipo', 1, 100);
    insert into public.ddt (id, cliente_id, tecnico_id, commessa_id) values (${q(ID.ddtY)}, ${q(ID.cli)}, ${q(tec.id)}, ${q(ID.cC)});
    insert into public.fatture (id, cliente_id, split_payment, stato, commessa_id, origine, totale_imponibile) values (${q(ID.fbY)}, ${q(ID.cli)}, false, 'bozza', ${q(ID.cC)}, 'scheda', 490);
    insert into public.fatture_righe (fattura_id, descrizione, quantita, prezzo_unitario, totale_riga, ddt_id)
    values (${q(ID.fbY)}, 'Estintore 6 kg (DDT della 2099-913)', 1, 40, 40, ${q(ID.ddtY)}), (${q(ID.fbY)}, 'Porta REI 60 (DDT della 2099-911)', 1, 450, 450, ${q(ID.ddt)});
    insert into public.fatture (id, cliente_id, split_payment, stato, commessa_id, origine, numero, anno, progressivo, data_emissione, emessa_il)
    values (${q(ID.fe)}, ${q(ID.cli)}, false, 'emessa', ${q(ID.cB)}, 'finale', 'PROVA343/2099', 2099, 99343, current_date, now());`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) && !(ammessi || []).includes(x.dove) && !(x.status === 400 && /relationship/.test(x.msg)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  const entra = async u => { const s = await apriSito(browser, url); sessioni.push(s); await login(s, u); return s; };
  const apriCommessa = async (s, id) => { await s.page.evaluate(async id => { await openCommessaDetail(id); }, id); await attendiQuiete(s.stato, 1500); };
  const haBottone = s => s.page.evaluate(() => !!document.querySelector('#cmd-elimina #cmd-btn-elimina'));

  try {
    if (!con343) {
      const s = await entra(tit);
      await apriCommessa(s, ID.cA);
      if (await haBottone(s)) KO('senza sql/343: bottone «Elimina commessa» presente');
      else righe.push('senza sql/343: titolare, scheda della commessa senza bottone, nessun errore');
      const fuori = s.stato.rete.filter(x => x.status === 404 && x.dove === '/rpc/elimina_commessa_attiva');
      if (!fuori.length) KO('senza sql/343: il sito non ha chiesto elimina_commessa_attiva');
      erroriJs(s, 'titolare senza 343'); erroriRete(s, 'titolare senza 343');
      await chiudi(s);
    } else {
      // 1. titolare: commessa completa
      const s1 = await entra(tit);
      await apriCommessa(s1, ID.cA);
      if (!(await haBottone(s1))) KO('1. titolare: bottone «Elimina commessa» assente');
      const stile = await s1.page.evaluate(() => { const b = ge('cmd-btn-elimina'); return b ? { testo: b.textContent, sfondo: getComputedStyle(b).backgroundColor } : null; });
      if (!stile || !/Elimina commessa/.test(stile.testo) || !/198, 40, 40/.test(stile.sfondo)) KO('1. bottone: ' + JSON.stringify(stile));
      else righe.push('1. titolare: «🗑️ Elimina commessa» rosso, in fondo alla scheda');
      await s1.page.click('#cmd-btn-elimina');
      await attendiQuiete(s1.stato, 800);
      const f1 = await s1.page.evaluate(() => ({ aperta: ge('m-elimina-commessa').classList.contains('on') || getComputedStyle(ge('m-elimina-commessa')).display !== 'none',
        elenco: (ge('elc-conteggi') || {}).innerText || '', fuori: (ge('elc-file-fuori') || {}).innerText || '', corpo: (ge('elc-corpo') || {}).innerText || '', spento: !!ge('elc-btn-elimina') && ge('elc-btn-elimina').disabled }));
      if (!f1.aperta || !/Ordini ai fornitori: 1/.test(f1.elenco) || !/DDT: 1/.test(f1.elenco) || !/Fatture in bozza: 1/.test(f1.elenco) || !/Firme dei documenti: 1/.test(f1.elenco)
          || !/File della cartella della commessa: 1/.test(f1.elenco)
          || !/Righe tolte da bozze di altre commesse: 1 \(bozza del cliente PROVA sql\/343 Cliente, commessa 2099-913/.test(f1.elenco)
          || !/1 file fuori dalla cartella della commessa resta nello storage/.test(f1.fuori) || !/Non si torna indietro/.test(f1.corpo) || !/resta «Accettato»/.test(f1.corpo) || !f1.spento) KO('1. finestra: ' + JSON.stringify(f1));
      else righe.push('1. finestra: ordini, DDT, bozza, firme, file, righe tolte dalla bozza della 2099-913 (riga a parte), file fuori cartella; avviso «Non si torna indietro»; preventivo resta Accettato; conferma spenta');
      try { await (await s1.page.$('#m-elimina-commessa .modal')).screenshot({ path: path.join(CARTELLA_OUT, 'finestra-elimina.png') }); } catch (e) { /* solo per guardarla */ }
      await s1.page.type('#elc-conferma', '2099-912');
      const sbagliato = await s1.page.evaluate(() => ge('elc-btn-elimina').disabled);
      await s1.page.evaluate(() => { ge('elc-conferma').value = ''; });
      await s1.page.type('#elc-conferma', '2099-911');
      const giusto = await s1.page.evaluate(() => ge('elc-btn-elimina').disabled);
      if (!sbagliato || giusto) KO('1. conferma: con codice sbagliato spento=' + sbagliato + ', con il giusto spento=' + giusto);
      else righe.push('1. conferma: spenta con 2099-912, accesa con 2099-911');
      await s1.page.click('#elc-btn-elimina');
      await attendiQuiete(s1.stato, 2000);
      const db1 = psql(`select (select count(*) from public.commesse where id = ${q(ID.cA)}) || '|' || (select count(*) from public.ordini_fornitori where id = ${q(ID.ord)}) || '|' || (select count(*) from public.ddt where id = ${q(ID.ddt)})
        || '|' || (select count(*) from public.fatture where id = ${q(ID.fb)}) || '|' || (select count(*) from public.documenti_firme where documento_id = ${q(ID.doc)}) || '|' || (select stato from public.preventivi where id = ${q(ID.pA)})
        || '|' || (select count(*) from storage.objects where name like ${q(ID.cA + '/%')})`);
      const dopo1 = await s1.page.evaluate(() => ({ pagina: (document.querySelector('.page.on') || {}).id, aperta: getComputedStyle(ge('m-elimina-commessa')).display !== 'none' }));
      const bozzaY = psql(`select (select count(*) from public.fatture_righe where fattura_id = ${q(ID.fbY)}) || '|' || (select count(*) from public.fatture_righe where fattura_id = ${q(ID.fbY)} and ddt_id = ${q(ID.ddtY)}) || '|' || (select totale_imponibile from public.fatture where id = ${q(ID.fbY)})`);
      if (bozzaY !== '1|1|40.00') KO('1. bozza della 2099-913 dopo: ' + bozzaY);
      else righe.push('1. bozza della 2099-913: resta con la sua riga (totale 40), tolta solo quella del DDT della 2099-911');
      if (db1 !== '0|0|0|0|0|accettato|0') KO('1. database dopo: ' + db1);
      else righe.push('1. eliminata: commessa, ordine, DDT, bozza e firma tolti, preventivo accettato senza commessa, file della cartella tolto (' + s1.stato.rimossi.length + ')');
      if (dopo1.pagina === 'pg-commessa-detail' || dopo1.aperta) KO('1. dopo: pagina ' + JSON.stringify(dopo1));
      else righe.push('1. il sito chiude la finestra ed esce dalla scheda (' + dopo1.pagina + ')');
      // 2. fattura emessa
      await apriCommessa(s1, ID.cB);
      await s1.page.click('#cmd-btn-elimina');
      await attendiQuiete(s1.stato, 800);
      const f2 = await s1.page.evaluate(() => ({ blocchi: (ge('elc-blocchi') || {}).innerText || '', conferma: !!ge('elc-btn-elimina'), annulla: !!ge('elc-btn-annulla') }));
      if (!/PROVA343\/2099/.test(f2.blocchi) || f2.conferma || !f2.annulla) KO('2. fattura emessa: ' + JSON.stringify(f2));
      else righe.push('2. fattura emessa: elenco con PROVA343/2099, nessuna conferma, «✕ Annulla commessa»');
      try { await (await s1.page.$('#m-elimina-commessa .modal')).screenshot({ path: path.join(CARTELLA_OUT, 'finestra-fattura-emessa.png') }); } catch (e) { /* solo per guardarla */ }
      await s1.page.click('#elc-btn-annulla');
      await attendiQuiete(s1.stato, 1200);
      const f2b = await s1.page.evaluate(() => ({ stato: getComputedStyle(ge('m-stato-commessa')).display !== 'none', elimina: getComputedStyle(ge('m-elimina-commessa')).display !== 'none', testo: (ge('m-stato-commessa') || {}).innerText || '' }));
      if (!f2b.stato || f2b.elimina || !/Annulla la commessa/.test(f2b.testo)) KO('2. «Annulla commessa» non apre Stato e storico: ' + JSON.stringify({ stato: f2b.stato, elimina: f2b.elimina }));
      else righe.push('2. «✕ Annulla commessa» apre «Stato e storico» con «✕ Annulla la commessa»');
      await s1.page.evaluate(() => closeM('m-stato-commessa'));
      erroriJs(s1, 'titolare'); erroriRete(s1, 'titolare');
      await chiudi(s1);

      // 3. informatico
      const s3 = await entra(inf);
      await apriCommessa(s3, ID.cC);
      if (!(await haBottone(s3))) KO('3. informatico: bottone assente');
      else righe.push('3. informatico (ROLE titolare): bottone presente');
      erroriJs(s3, 'informatico'); erroriRete(s3, 'informatico');
      await chiudi(s3);

      // 4. segreteria
      const s4 = await entra(seg);
      await apriCommessa(s4, ID.cC);
      const b4 = await haBottone(s4);
      const c4 = await s4.page.evaluate(async id => {
        const a = await db.rpc('anteprima_elimina_commessa', { p_commessa_id: id });
        const e = await db.rpc('elimina_commessa', { p_commessa_id: id, p_conferma: '2099-913' });
        return { a: a.error && a.error.code, e: e.error && e.error.code };
      }, ID.cC);
      const db4 = psql(`select count(*) from public.commesse where id = ${q(ID.cC)}`);
      if (b4 || c4.a !== '42501' || c4.e !== '42501' || db4 !== '1') KO('4. segreteria: bottone=' + b4 + ' console=' + JSON.stringify(c4) + ' commessa=' + db4);
      else righe.push('4. segreteria: nessun bottone; da console anteprima ed eliminazione rifiutate (42501), commessa intatta');
      erroriJs(s4, 'segreteria'); erroriRete(s4, 'segreteria', ['/rpc/anteprima_elimina_commessa', '/rpc/elimina_commessa']);
      await chiudi(s4);
    }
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
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
