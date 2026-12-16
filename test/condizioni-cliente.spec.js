#!/usr/bin/env node
// F16.39 (js/166, sql/342): condizioni contrattuali del cliente.
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia> con
// sql/308; il test mette e toglie i propri dati di prova).
// Con sql/342 nella copia:
//  1. Rappresentante, cliente con anticipo di default 30%: «Accettato dal
//     cliente» propone «Sì», 30%.
//  2. Rappresentante, ente pubblico senza CIG: anticipo proposto «No»,
//     avviso giallo «ente pubblico senza CIG»; alla conferma la domanda
//     «Accettare lo stesso?» (risposta Annulla: non accettato; poi con il CIG
//     scritto: accettato, CIG salvato).
//     Cliente privato senza SDI e PEC: riga gialla, accettato senza domande.
//  3. Rappresentante da console: esenzione dall'anticipo e reverse charge
//     rifiutati dal database (42501); nella finestra del cliente l'esenzione
//     è spenta e il reverse charge non c'è.
//  4. Segreteria: reverse charge N6.7 dalla scheda Fatturazione (la spunta
//     split payment si spegne), salvato.
//  5. Titolare: esenzione dall'anticipo accesa nella finestra e salvata.
//  6. Segreteria: fattura d'anticipo (30%) del cliente in reverse charge:
//     totale senza IVA (300), somma delle rate «senza IVA», emessa con righe N6.7, IVA 0, rata 300; PDF
//     con la dicitura dell'inversione contabile e l'art. 17 c. 6.
//  7. Segreteria: bozza dalla scheda di lavoro del cliente in reverse
//     charge: parte con N6.7 nel menù «IVA delle righe», spunta split
//     payment spenta.
// Senza sql/342 (dopo il ROLLBACK): finestra del cliente e «Accettato dal
// cliente» come prima, nessun riquadro, solo il 404 di
// rpc/condizioni_contrattuali_attive.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node condizioni-cliente.spec.js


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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-condizioni-cliente');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/342';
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




// ── Prova F16.39 (sql/342) ─────────────────────────────────────────────
async function vaiA(s, pagina) { await s.page.evaluate(p => gotoPage(p), pagina); await attendiQuiete(s.stato, 1500); }
const testo = (s, sel) => s.page.evaluate(x => (document.querySelector(x) || {}).innerText || '', sel);
const q = x => "'" + String(x).replace(/'/g, "''") + "'";

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con342 = psql("select count(*) from pg_proc where proname = 'condizioni_contrattuali_attive'") === '1';
  psqlAdmin(`do $$ begin if to_regclass('storage.objects') is null then create schema if not exists storage;
    create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now()); end if; end $$`);

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), seg = primo('segreteria'), rap = primo('rappresentante'), tec = primo('tecnico'), com = primo('commerciale');
  if (!tit || !seg || !rap || !tec || !com) fermati('servono titolare, segreteria, rappresentante, tecnico e commerciale attivi');

  // Dati di prova (come dall'editor SQL)
  const ID = { edile: crypto.randomUUID(), ente: crypto.randomUUID(), privato: crypto.randomUUID(), pEdile: crypto.randomUUID(), pEnte: crypto.randomUUID(), pPrivato: crypto.randomUUID(), scheda: crypto.randomUUID() };
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.fatture_scadenze where fattura_id in (select id from public.fatture where cliente_id in (${q(ID.edile)}, ${q(ID.ente)}, ${q(ID.privato)}));
    delete from public.fatture_righe where fattura_id in (select id from public.fatture where cliente_id in (${q(ID.edile)}, ${q(ID.ente)}, ${q(ID.privato)}));
    delete from public.fatture where cliente_id in (${q(ID.edile)}, ${q(ID.ente)}, ${q(ID.privato)});
    delete from public.commesse where preventivo_id in (${q(ID.pEdile)}, ${q(ID.pEnte)}, ${q(ID.pPrivato)});
    delete from public.preventivi where id in (${q(ID.pEdile)}, ${q(ID.pEnte)}, ${q(ID.pPrivato)});
    delete from public.schede_lavoro where id = ${q(ID.scheda)};
    delete from public.sedi_cliente where cliente_id in (${q(ID.edile)}, ${q(ID.ente)}, ${q(ID.privato)});
    delete from public.clienti where id in (${q(ID.edile)}, ${q(ID.ente)}, ${q(ID.privato)});
    delete from storage.objects where name like ${q(ID.pEdile + '/%')} or name like ${q(ID.pEnte + '/%')} or name like ${q(ID.pPrivato + '/%')};`);
  psqlAdmin(`set session_replication_role = replica;
    insert into public.clienti (id, ragione_sociale, piva, rappresentante_id, stato, giorni_pagamento, codice_sdi${con342 ? ', tipo_cliente, anticipo_default_tipo, anticipo_default_valore' : ''})
    values (${q(ID.edile)}, 'PROVA sql/342 Impresa edile', '01234567890', ${q(rap.id)}, 'attivo', 30, 'ABCDEFG'${con342 ? ", 'impresa_appaltatrice', 'percentuale', 30" : ''});
    insert into public.clienti (id, ragione_sociale, piva, rappresentante_id, stato, giorni_pagamento${con342 ? ', tipo_cliente' : ''})
    values (${q(ID.ente)}, 'PROVA sql/342 Comune', '80012345678', ${q(rap.id)}, 'attivo', 30${con342 ? ", 'ente_pubblico'" : ''});
    insert into public.clienti (id, ragione_sociale, codice_fiscale, rappresentante_id, stato, giorni_pagamento${con342 ? ', tipo_cliente' : ''})
    values (${q(ID.privato)}, 'PROVA sql/342 Privato', 'RSSMRA80A01G702Z', ${q(rap.id)}, 'attivo', 30${con342 ? ", 'privato'" : ''});
    insert into public.sedi_cliente (cliente_id, tipo, nome, via, citta) values (${q(ID.edile)}, 'operativa', 'Cantiere', 'Via Prova 1', 'Pisa'), (${q(ID.ente)}, 'operativa', 'Scuola', 'Via Roma 1', 'Pisa'), (${q(ID.privato)}, 'operativa', 'Casa', 'Via Verdi 3', 'Pisa');
    insert into public.preventivi (id, cliente_id, commerciale_id, rappresentante_id, stato, totale_imponibile, iva_perc, note, data_emissione)
    values (${q(ID.pEdile)}, ${q(ID.edile)}, ${q(com.id)}, ${q(rap.id)}, 'inviato_a_rappresentante', 1000, 22, 'PROVA sql/342', current_date),
           (${q(ID.pEnte)}, ${q(ID.ente)}, ${q(com.id)}, ${q(rap.id)}, 'inviato_a_rappresentante', 800, 22, 'PROVA sql/342', current_date),
           (${q(ID.pPrivato)}, ${q(ID.privato)}, ${q(com.id)}, ${q(rap.id)}, 'inviato_a_rappresentante', 500, 22, 'PROVA sql/342', current_date);
    insert into public.schede_lavoro (id, tecnico_id, cliente_id, data_intervento, stato, lavori_eseguiti)
    values (${q(ID.scheda)}, ${q(tec.id)}, ${q(ID.edile)}, current_date - 1, 'approvata', 'Posa di 2 porte REI 60 in subappalto');`);

  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const pdf = path.join(CARTELLA_OUT, 'preventivo-firmato.pdf');
  fs.writeFileSync(pdf, '%PDF-1.4\n% prova sql/342\n');

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) && !(x.dove === '/preventivi_condizioni_diverse' && /relationship/.test(x.msg)) && !(ammessi || []).includes(x.dove));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  const entra = async u => { const s = await apriSito(browser, url); sessioni.push(s); await login(s, u); return s; };
  const apriEsito = async (s, id) => { await s.page.evaluate(async id => { await apriEsitoPreventivo(id, 'accettato', 'PROVA'); }, id); await attendiQuiete(s.stato, 800); };
  const statoAnticipo = s => s.page.evaluate(() => {
    const r = document.querySelector('input[name="mep-anticipo"]:checked');
    return { scelta: r ? r.value : null, tipo: ge('mep-anticipo-tipo').value, valore: ge('mep-anticipo-valore').value, box: (ge('mep-box-condizioni-cliente') || {}).innerText || '', visibile: !!ge('mep-box-condizioni-cliente') && ge('mep-box-condizioni-cliente').style.display !== 'none' };
  });
  const apriCliente = async (s, id) => {
    await s.page.evaluate(async id => { const { data } = await db.from('clienti').select('*').eq('id', id).single(); await editCli(data); }, id);
    await attendiQuiete(s.stato, 800);
  };

  try {
    if (!con342) {
      const s = await entra(rap);
      await apriEsito(s, ID.pEdile);
      const a = await statoAnticipo(s);
      if (a.scelta !== null || a.visibile) KO('senza sql/342: anticipo proposto o riquadro nuovo ' + JSON.stringify(a));
      else righe.push('senza sql/342: «Accettato dal cliente» come prima (anticipo non scelto, nessun riquadro)');
      await s.page.evaluate(() => closeM('m-esito-preventivo'));
      await apriCliente(s, ID.edile);
      const box = await s.page.evaluate(() => !!ge('mf-condizioni-box') && ge('mf-condizioni-box').style.display !== 'none');
      if (box) KO('senza sql/342: riquadro delle condizioni nella finestra del cliente');
      else righe.push('senza sql/342: finestra del cliente come prima');
      await s.page.evaluate(() => closeM('m-cli'));
      erroriJs(s, 'rappresentante senza 342'); erroriRete(s, 'rappresentante senza 342');
      await chiudi(s);
      const s2 = await entra(seg);
      await apriCliente(s2, ID.edile);
      await s2.page.evaluate(async id => { await apriBozzaDaScheda(id); }, ID.scheda);
      await attendiQuiete(s2.stato, 1500);
      const inv = await s2.page.evaluate(() => ({ inv: fatBozza && fatBozza.inversione, split: ge('mfat-split') && ge('mfat-split').disabled }));
      if (inv.inv || inv.split) KO('senza sql/342: bozza con inversione proposta ' + JSON.stringify(inv));
      else righe.push('senza sql/342: segreteria apre cliente e bozza dalla scheda come prima');
      erroriJs(s2, 'segreteria senza 342'); erroriRete(s2, 'segreteria senza 342');
      await chiudi(s2);
    } else {
      // 1. rappresentante: anticipo 30% dal cliente
      const s1 = await entra(rap);
      await apriEsito(s1, ID.pEdile);
      const a1 = await statoAnticipo(s1);
      if (a1.scelta !== 'si' || a1.tipo !== 'percentuale' || Number(a1.valore) !== 30) KO('1. anticipo proposto: ' + JSON.stringify(a1));
      else righe.push('1. rappresentante: cliente con anticipo di default 30% → «Accettato dal cliente» propone Sì, 30%');
      // accetta (servirà alla fattura d'anticipo)
      await (await s1.page.$('#mep-allegato')).uploadFile(pdf);
      await s1.page.evaluate(() => aggiornaBottoneEsitoPreventivo());
      await s1.page.evaluate(() => salvaEsitoPreventivo());
      await attendiQuiete(s1.stato, 2000);
      const st1 = psql(`select stato || '|' || anticipo_tipo || '|' || anticipo_valore from public.preventivi where id = ${q(ID.pEdile)}`);
      if (st1 !== 'in_attesa_anticipo|percentuale|30.00' && st1 !== 'in_attesa_anticipo|percentuale|30') KO('1. accettazione con anticipo: ' + st1);
      else righe.push('1. accettato con anticipo 30%: in attesa dell\'anticipo');

      // 2. ente pubblico senza CIG
      await apriEsito(s1, ID.pEnte);
      const a2 = await statoAnticipo(s1);
      if (a2.scelta !== 'no' || !/ente pubblico senza CIG/.test(a2.box) || !/CIG/.test(a2.box)) KO('2. ente pubblico: ' + JSON.stringify(a2));
      else righe.push('2. ente pubblico: anticipo proposto «No» e avviso giallo «ente pubblico senza CIG»');
      await (await s1.page.$('#mep-allegato')).uploadFile(pdf);
      await s1.page.evaluate(() => aggiornaBottoneEsitoPreventivo());
      s1.stato.rifiutaConfirm = true; s1.stato.dialoghi = [];
      await s1.page.evaluate(() => salvaEsitoPreventivo());
      await attendiQuiete(s1.stato, 1000);
      const st2 = psql(`select stato from public.preventivi where id = ${q(ID.pEnte)}`);
      if (st2 !== 'inviato_a_rappresentante' || !s1.stato.dialoghi.some(d => /senza CIG/.test(d) && /Accettare lo stesso/.test(d))) KO('2. conferma senza CIG: ' + st2 + ' ' + JSON.stringify(s1.stato.dialoghi));
      else righe.push('2. «Conferma accettazione» senza CIG: domanda «Accettare lo stesso?», con Annulla non accettato');
      s1.stato.rifiutaConfirm = false; s1.stato.dialoghi = [];
      await s1.page.evaluate(() => { ge('mep-cc-cig').value = 'zb12345678'; ge('mep-cc-durc').checked = true; aggiornaAvvisiCondizioniEsito(); });
      await s1.page.evaluate(() => salvaEsitoPreventivo());
      await attendiQuiete(s1.stato, 2500);
      const st2b = psql(`select stato || '|' || coalesce(cig, '-') || '|' || durc_ok from public.preventivi where id = ${q(ID.pEnte)}`);
      if (!/^accettato\|ZB12345678\|(t|true)$/.test(st2b)) KO('2. accettazione con CIG: ' + st2b + ' dialoghi ' + JSON.stringify(s1.stato.dialoghi));
      else righe.push('2. con il CIG scritto (e il resto ancora da fare, confermato): accettato, CIG ZB12345678 e DURC salvati');

      // 2c. cliente privato senza SDI e PEC: riga gialla, nessuna domanda
      await apriEsito(s1, ID.pPrivato);
      const a2c = await statoAnticipo(s1);
      await s1.page.evaluate(() => { const r = document.querySelector('input[name="mep-anticipo"][value="no"]'); r.checked = true; aggiornaAnticipoEsitoPreventivo(); });
      await (await s1.page.$('#mep-allegato')).uploadFile(pdf);
      await s1.page.evaluate(() => aggiornaBottoneEsitoPreventivo());
      s1.stato.rifiutaConfirm = true; s1.stato.dialoghi = [];
      await s1.page.evaluate(() => salvaEsitoPreventivo());
      await attendiQuiete(s1.stato, 2500);
      const st2c = psql(`select stato from public.preventivi where id = ${q(ID.pPrivato)}`);
      if (!/mancano codice SDI e PEC/.test(a2c.box) || s1.stato.dialoghi.length || st2c !== 'accettato')
        KO('2c. privato senza SDI/PEC: ' + st2c + ' dialoghi ' + JSON.stringify(s1.stato.dialoghi) + ' box ' + a2c.box.slice(0, 200));
      else righe.push('2c. cliente privato senza SDI e PEC: riga gialla «mancano codice SDI e PEC», accettato senza nessuna domanda');
      s1.stato.rifiutaConfirm = false;

      // 3. rappresentante: esenzione e reverse charge rifiutati
      const r3 = await s1.page.evaluate(async id => {
        const a = await db.from('clienti').update({ esente_anticipo: true }).eq('id', id).select('id');
        const b = await db.from('clienti').update({ reverse_charge: true, natura_reverse_charge: 'N6.7' }).eq('id', id).select('id');
        return { a: a.error ? a.error.code : 'passato', b: b.error ? b.error.code : 'passato' };
      }, ID.edile);
      if (r3.a !== '42501' || r3.b !== '42501') KO('3. console rappresentante: ' + JSON.stringify(r3));
      else righe.push('3. console rappresentante: esenzione dall\'anticipo e reverse charge rifiutati dal database (42501)');
      s1.stato.rete = s1.stato.rete.filter(x => x.dove !== '/clienti');
      await apriCliente(s1, ID.edile);
      const f3 = await s1.page.evaluate(() => ({ esente: ge('mf-cc-esente') ? ge('mf-cc-esente').disabled : null, rc: !!ge('mf-cc-reverse'), tipo: ge('mf-cc-tipo') && ge('mf-cc-tipo').value, ant: ge('mf-cc-anticipo') && ge('mf-cc-anticipo').value }));
      if (f3.esente !== true || f3.rc || f3.tipo !== 'impresa_appaltatrice' || f3.ant !== 'altra') KO('3. finestra del cliente (rappresentante): ' + JSON.stringify(f3));
      else righe.push('3. finestra del cliente (rappresentante): tipo e anticipo modificabili, esenzione spenta, reverse charge assente');
      // salva senza cambiare (nessun rifiuto)
      await s1.page.evaluate(() => saveCli());
      await attendiQuiete(s1.stato, 1500);
      erroriJs(s1, 'rappresentante'); erroriRete(s1, 'rappresentante');
      await chiudi(s1);

      // 4. segreteria: reverse charge N6.7
      const s4 = await entra(seg);
      await apriCliente(s4, ID.edile);
      await s4.page.evaluate(() => { ge('mf-split').checked = true; ge('mf-cc-reverse').checked = true; aggiornaCondizioniCliente(); ge('mf-cc-natura').value = 'N6.7'; });
      const f4 = await s4.page.evaluate(() => ({ split: ge('mf-split').checked, dis: ge('mf-split').disabled }));
      await s4.page.evaluate(() => saveCli());
      await attendiQuiete(s4.stato, 1500);
      const db4 = psql(`select reverse_charge || '|' || natura_reverse_charge || '|' || split_payment from public.clienti where id = ${q(ID.edile)}`);
      if (f4.split || !f4.dis || db4 !== 'true|N6.7|false') KO('4. reverse charge: ' + JSON.stringify(f4) + ' ' + db4);
      else righe.push('4. segreteria: reverse charge N6.7 salvato; la spunta split payment si toglie e si spegne');

      // 6. fattura d'anticipo
      await s4.page.evaluate(async id => { await apriEmissioneAnticipo(id); }, ID.pEdile);
      await s4.page.waitForFunction(() => ge('m-emetti-fattura').classList.contains('on'), { timeout: 15000 });
      await attendiQuiete(s4.stato, 800);
      const e6 = await s4.page.evaluate(() => ({ tot: ge('mef-totale-calc').innerText, dati: ge('mef-dati').innerText, somma: (ge('mef-somma') || {}).innerText || '' }));
      if (!/300,00/.test(e6.tot) || !/reverse charge N6\.7/.test(e6.dati) || !/senza IVA: inversione contabile/.test(e6.somma) || /IVA compresa/.test(e6.somma)) KO('6. finestra di emissione: ' + JSON.stringify(e6));
      else righe.push('6. emissione dell\'anticipo: «reverse charge N6.7», totale ' + e6.tot.trim() + ' (senza IVA)');
      await s4.page.evaluate(() => { ge('mef-conferma').checked = true; ge('mef-conferma').dispatchEvent(new Event('change', { bubbles: true })); });
      await attendiQuiete(s4.stato, 300);
      await s4.page.evaluate(() => { const b = ge('mef-salva'); b.disabled = false; b.click(); });
      await attendiQuiete(s4.stato, 2500);
      const db6 = psql(`select string_agg(distinct r.natura_iva, ',') || '|' || min(f.totale_iva) || '|' || min(f.totale) || '|' || (select sum(s.importo) from public.fatture_scadenze s where s.fattura_id = min(f.id::text)::uuid)
        from public.fatture f join public.fatture_righe r on r.fattura_id = f.id where f.preventivo_id = ${q(ID.pEdile)} and f.origine = 'anticipo' and f.stato = 'emessa'`);
      if (!/^N6\.7\|0(\.00)?\|300(\.00)?\|300(\.00)?$/.test(db6)) KO('6. fattura d\'anticipo nel database: ' + db6 + ' toast ' + await testo(s4, '#toast'));
      else righe.push('6. fattura d\'anticipo emessa: righe N6.7, IVA 0, totale 300, rata 300 (senza IVA)');
      const pdf6 = await s4.page.evaluate(async id => {
        const { data: f } = await db.from('fatture').select('*').eq('preventivo_id', id).eq('origine', 'anticipo').maybeSingle();
        const { data: rr } = await db.from('fatture_righe').select('*').eq('fattura_id', f.id);
        const x = await datiFiscaliPdf(f, rr);
        return x ? (x.diciture || []).join(' ') + ' ' + (x.errore || '') : 'nessuno';
      }, ID.pEdile);
      if (!/inversione contabile/.test(pdf6) || !/art\. 17, c\. 6/.test(pdf6)) KO('6. dicitura nel PDF: ' + pdf6);
      else righe.push('6. PDF: «' + pdf6.trim().slice(0, 160) + '»');

      // 7. bozza dalla scheda
      await s4.page.evaluate(async id => { await apriBozzaDaScheda(id); }, ID.scheda);
      await attendiQuiete(s4.stato, 2000);
      const b7 = await s4.page.evaluate(() => ({ inv: fatBozza && fatBozza.inversione, menu: ge('mfat-cf-inversione') && ge('mfat-cf-inversione').value, split: ge('mfat-split').disabled, nota: (ge('mfat-fiscali') || {}).innerText || '', tot: (ge('mfat-totali') || {}).innerText || '' }));
      if (b7.inv !== 'N6.7' || b7.menu !== 'N6.7' || !b7.split || !/reverse charge N6\.7/.test(b7.nota)) KO('7. bozza dalla scheda: ' + JSON.stringify(b7));
      else righe.push('7. bozza dalla scheda: «IVA delle righe» N6.7 già scelto, spunta split payment spenta, avviso del reverse charge');
      try { await (await s4.page.$('#m-fattura .modal')).screenshot({ path: path.join(CARTELLA_OUT, 'bozza-reverse-charge.png') }); } catch (e) { /* solo per guardarla */ }
      await s4.page.evaluate(() => closeM('m-fattura'));
      erroriJs(s4, 'segreteria'); erroriRete(s4, 'segreteria');
      await chiudi(s4);

      // 5. titolare: esenzione
      const s5 = await entra(tit);
      await apriCliente(s5, ID.ente);
      const dis5 = await s5.page.evaluate(() => ge('mf-cc-esente').disabled);
      await s5.page.evaluate(() => { ge('mf-cc-esente').checked = true; });
      await s5.page.evaluate(() => saveCli());
      await attendiQuiete(s5.stato, 1500);
      const db5 = psql(`select esente_anticipo || '|' || (esente_anticipo_da = ${q(tit.id)}) from public.clienti where id = ${q(ID.ente)}`);
      if (dis5 || db5 !== 'true|true') KO('5. esenzione del titolare: ' + dis5 + ' ' + db5);
      else righe.push('5. titolare: «Esente dall\'anticipo» acceso e salvato (chi lo ha messo scritto dal database)');
      await s5.page.evaluate(async id => { await openClienteDetail(id); }, ID.ente);
      await attendiQuiete(s5.stato, 1200);
      const sc5 = await testo(s5, '#cd-info-content');
      if (!/Condizioni contrattuali/.test(sc5) || !/esente dall'anticipo/.test(sc5)) KO('5. scheda del cliente: ' + sc5.slice(-300));
      else righe.push('5. scheda del cliente: riquadro «📑 Condizioni contrattuali» con ente pubblico ed esenzione');
      erroriJs(s5, 'titolare'); erroriRete(s5, 'titolare');
      await chiudi(s5);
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
