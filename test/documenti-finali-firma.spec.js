#!/usr/bin/env node
// Documenti finali: controllo, firma e consegna dopo il saldo (js/172, F21.5; sql/350).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>; il test
// mette e toglie i propri dati di prova). Da far girare CON sql/350 e SENZA
// (dopo il 350-...-ROLLBACK): il test capisce da solo quale dei due.
// Dati: commessa in fine lavori con rilievo di porte REI, dichiarazione di
// corretta posa nella cartella Chiusura, fattura d'anticipo pagata e fattura
// finale con una rata da 1.000 € aperta.
// Con sql/350:
//  1. Segreteria: riquadro «📑 Documenti finali» con lo stato «In raccolta»,
//     avviso «In attesa del saldo», «📨 Manda al controllo»; da console non
//     mette l'accordo diverso né manda alla firma (42501).
//  2. Capo tecnico (390 px): Cosa tocca a me «Documenti finali da controllare»,
//     «✓ Controllato: manda alla firma» con la conferma delle mancanze.
//  3. Ingegnere: «Documenti finali da firmare», riquadro «✍️ Da firmare»;
//     «↩️ Respingi» con motivo (torna al capo tecnico, che lo rimanda alla
//     firma); firmato di un'altra versione rifiutato; firmato giusto con la
//     conferma del firmatario → «firmato» senza che il titolare tocchi nulla.
//  4. Segreteria: «📤 Consegna al cliente», PEC, saldo non pagato → avviso e
//     «Consegnare lo stesso?» (Annulla) → «In attesa del saldo»; da console
//     «inviato» rifiutato; pagamento registrato → la consegna passa senza domande.
//  5. Titolare: «🤝 Accordo diverso sulla consegna» con la nota.
//  6. Tecnico, rappresentante, Acquisti, contabile da console: 42501.
// Senza sql/350: riquadro di F18.16 come prima, niente stati né «Da firmare»,
// nessun errore (solo il 404 di rpc/documenti_finali_attiva).
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node documenti-finali-firma.spec.js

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
const PDF_PROVA = '%PDF-1.4\n% PROVA F21.5 documento finale\n%%EOF\n';
const CONF = Object.assign({}, leggiEnv(process.env.SMOKE_ENV_FILE || '.smoke-locale.env'), process.env);
const CHROME = CONF.SMOKE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-documenti-finali-firma');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F21.5';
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






// ── Prova documenti finali (F21.5) ─────────────────────────────────────
const q = x => x === null || x === undefined ? 'null' : "'" + String(x).replace(/'/g, "''") + "'";
const uuid = () => crypto.randomUUID();
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con350 = psql("select count(*) from pg_proc where proname = 'documenti_finali_attiva'") === '1';
  righe.push('database: ' + CONF.SMOKE_DB_NAME + (con350 ? ' CON sql/350' : ' SENZA sql/350'));
  const storageCreato = psql("select to_regclass('storage.objects') is null") === 't';
  psqlAdmin(`create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now())`);

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), com = primo('commerciale'), ct = primo('capo_tecnico'), tec = primo('tecnico'), rapp = primo('rappresentante'),
        ing = primo('ingegnere'), tit = primo('titolare'), cont = primo('contabile');
  if (!seg || !com || !ct || !tec || !rapp || !ing || !tit) fermati('servono segreteria, commerciale, capo tecnico, tecnico, rappresentante, ingegnere e titolare attivi');

  const ID = { cli: uuid(), prev: uuid(), prog: uuid(), sch: uuid(), p1: uuid(), c: uuid(), d1: uuid(), fa: uuid(), ff: uuid() };
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.avvisi where rif_id in (${q(ID.c)}, ${q(ID.cli)});
    ${con350 ? `delete from public.scadenze where oggetto_tipo = 'documento_finale' and oggetto_id in (select id::text from public.documenti_finali where commessa_id = ${q(ID.c)});
    delete from public.documenti_finali_storico where commessa_id = ${q(ID.c)}; delete from public.documenti_finali where commessa_id = ${q(ID.c)};` : ''}
    delete from storage.objects where name like ${q(ID.c + '/%')};
    delete from public.commesse_documenti where commessa_id = ${q(ID.c)};
    delete from public.fatture_scadenze where fattura_id in (${q(ID.fa)}, ${q(ID.ff)});
    delete from public.fatture where id in (${q(ID.fa)}, ${q(ID.ff)});
    delete from public.commesse_storico where commessa_id = ${q(ID.c)};
    delete from public.commesse where id = ${q(ID.c)};
    delete from public.progetti_tecnici_posizioni where progetto_tecnico_id = ${q(ID.prog)};
    delete from public.progetti_tecnici_schede where progetto_tecnico_id = ${q(ID.prog)};
    delete from public.progetti_tecnici where id = ${q(ID.prog)};
    delete from public.preventivi where id = ${q(ID.prev)};
    delete from public.clienti where id = ${q(ID.cli)};`);
  psqlAdmin(`set session_replication_role = replica;
    insert into public.clienti (id, ragione_sociale, piva, indirizzo, cap, citta, provincia, stato, rappresentante_id) values (${q(ID.cli)}, 'PROVA F21.5 Condominio Fiume', '01234567892', 'Via Fiume 1', '56100', 'Pisa', 'PI', 'attivo', ${q(rapp.id)});
    insert into public.preventivi (id, cliente_id, stato, totale_imponibile, iva_perc, note, data_emissione, anticipo_richiesto, rappresentante_id) values (${q(ID.prev)}, ${q(ID.cli)}, 'accettato', 3000, 22, 'PROVA F21.5', current_date - 90, false, ${q(rapp.id)});
    insert into public.progetti_tecnici (id, cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica) values (${q(ID.prog)}, ${q(ID.cli)}, ${q(rapp.id)}, 'PROVA F21.5 porte', 'porte_rei', 'PROVA F21.5');
    insert into public.progetti_tecnici_schede (id, progetto_tecnico_id, famiglia, numero) values (${q(ID.sch)}, ${q(ID.prog)}, 'porte_rei', 1);
    insert into public.progetti_tecnici_posizioni (id, progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati) values
      (${q(ID.p1)}, ${q(ID.prog)}, ${q(ID.sch)}, 1, 'Uscita garage', 1, '{"rei":"rei_60"}');
    insert into public.commesse (id, anno, numero, cliente_id, preventivo_id, progetto_tecnico_id, titolo, importo_imponibile, stato, data_inizio) values
      (${q(ID.c)}, 2099, 951, ${q(ID.cli)}, ${q(ID.prev)}, ${q(ID.prog)}, 'PROVA F21.5 porte garage', 3000, 'fine_lavori', current_date - 40);
    insert into public.commesse_storico (commessa_id, da_stato, a_stato, tipo, cambiato_il) values (${q(ID.c)}, 'in_corso', 'fine_lavori', 'avanti', now() - interval '3 days');
    insert into public.commesse_documenti (id, commessa_id, cartella, nome_file, storage_path, caricato_da, caricato_da_nome, dimensione, tipo_mime, caricato_il) values
      (${q(ID.d1)}, ${q(ID.c)}, 'chiusura', 'Dichiarazione_messa_in_opera_2099-951_PROVA.pdf', ${q(ID.c + '/chiusura/1_dmo951.pdf')}, ${q(seg.id)}, 'Prova', ${Buffer.byteLength(PDF_PROVA)}, 'application/pdf', now() - interval '1 day');
    insert into storage.objects (bucket_id, name, owner_id) values ('commesse-documenti', ${q(ID.c + '/chiusura/1_dmo951.pdf')}, ${q(seg.id)});
    insert into public.fatture (id, numero, anno, progressivo, cliente_id, commessa_id, preventivo_id, imponibile, totale, stato, tipo_documento, origine, stato_pagamento, split_payment) values
      (${q(ID.fa)}, '2099/9511', 2099, 9511, ${q(ID.cli)}, ${q(ID.c)}, ${q(ID.prev)}, 1000, 1220, 'emessa', 'fattura', 'anticipo', 'pagata', false),
      (${q(ID.ff)}, '2099/9512', 2099, 9512, ${q(ID.cli)}, ${q(ID.c)}, null, 2000, 2440, 'emessa', 'fattura', 'finale', 'parzialmente_pagata', false);
    insert into public.fatture_scadenze (fattura_id, numero_rata, data_scadenza, importo, stato, importo_pagato) values
      (${q(ID.ff)}, 1, current_date + 30, 1440, 'pagata', 1440), (${q(ID.ff)}, 2, current_date + 60, 1000, 'aperta', 0);`);
  const firmatariPrima = con350 ? psql(`select count(*) from public.firmatari_abilitati where utente_id = ${q(ing.id)}`) : '0';

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) && !(ammessi || []).includes(x.dove) && !(x.status === 400 && /relationship/.test(x.msg)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  const entra = async (u, larghezza) => { const s = await apriSito(browser, url, larghezza); sessioni.push(s); await login(s, u); return s; };
  const apriCommessa = async s => { await s.page.evaluate(async id => { await openCommessaDetail(id); }, ID.c); await attendiQuiete(s.stato, 2500); };
  const toccaAMe = s => s.page.evaluate(() => Array.from(document.querySelectorAll('[id^="tam-"]')).map(x => x.innerText).join('\n'));
  const box = s => s.page.evaluate(() => ge('cmd-documenti-finali') ? ge('cmd-documenti-finali').innerText : '');
  const stato = () => con350 ? psql(`select coalesce(max(stato), '-') from public.documenti_finali where commessa_id = ${q(ID.c)} and tipo = 'corretta_posa'`) : '-';
  const clic = async (s, sel) => { await s.page.waitForSelector(sel, { timeout: 15000 }); await s.page.evaluate(x => document.querySelector(x).click(), sel); await attendiQuiete(s.stato, 1500); };

  try {
    // 1. Segreteria
    const s1 = await entra(seg);
    await apriCommessa(s1);
    const b1 = await box(s1);
    if (!con350) {
      const sez = await s1.page.evaluate(() => document.querySelectorAll('[data-docfin-sezione]').length);
      if (!/Documenti finali/.test(b1) || sez || /Manda al controllo|Prossimo passo/.test(b1)) KO('1. senza sql/350: riquadro diverso: ' + b1.slice(0, 300));
      else righe.push('1. senza sql/350: riquadro «📑 Documenti finali» come prima (barra, nessuno stato)');
    } else {
      const sez1 = await s1.page.evaluate(() => !!document.querySelector('[data-docfin-sezione="corretta_posa"] #docfin-controllo-corretta_posa'));
      if (!sez1 || !/In attesa del saldo: 1\.?000,00/.test(b1) || /Accordo diverso sulla consegna/.test(b1))
        KO('1. segreteria, riquadro: ' + b1.slice(0, 600));
      else righe.push('1. segreteria: «📨 Manda al controllo» sotto la corretta posa, avviso «In attesa del saldo: 1000,00 €», nessun bottone dell\'accordo');
      s1.stato.dialoghi = [];
      await clic(s1, '#docfin-controllo-corretta_posa');
      if (stato() !== 'da_controllare' || !/Da controllare \(capo tecnico\)/.test(await box(s1))) KO('1. manda al controllo: ' + stato());
      else righe.push('1. segreteria: «📨 Manda al controllo» → da controllare (capo tecnico)');
      const r1 = await s1.page.evaluate(async c => {
        const a = await db.rpc('imposta_accordo_consegna', { p_commessa_id: c, p_attivo: true, p_nota: 'Consegna prima del saldo' });
        const b = await db.rpc('cambia_stato_documento_finale', { p_commessa_id: c, p_tipo: 'corretta_posa', p_stato: 'da_firmare', p_impronta: 'a'.repeat(64), p_dimensione: 10 });
        return [a, b].map(x => x.error ? x.error.code : 'passata');
      }, ID.c);
      if (r1.join() !== '42501,42501') KO('1. segreteria da console: ' + JSON.stringify(r1));
      else righe.push('1. segreteria da console: accordo diverso e «alla firma» rifiutati dal database (42501)');
    }
    erroriJs(s1, 'segreteria'); erroriRete(s1, 'segreteria', con350 ? ['/rpc/imposta_accordo_consegna', '/rpc/cambia_stato_documento_finale'] : []);
    await chiudi(s1);

    if (con350) {
      // 2. Capo tecnico a 390 px
      const s2 = await entra(ct, 390);
      await attendiQuiete(s2.stato, 2500);
      const tam2 = await toccaAMe(s2);
      if (!/Documenti finali da controllare/.test(tam2)) KO('2. capo tecnico, Cosa tocca a me: ' + tam2.slice(0, 300));
      else righe.push('2. capo tecnico: Cosa tocca a me «Documenti finali da controllare»');
      await apriCommessa(s2);
      s2.stato.dialoghi = [];
      await clic(s2, '#docfin-firma-corretta_posa');
      await attendiQuiete(s2.stato, 1500);
      const r2 = psql(`select stato || '|' || impronta_sha256 || '|' || mancanze_al_controllo from public.documenti_finali where commessa_id = ${q(ID.c)}`);
      const nManc = (s2.stato.dialoghi.map(d => (/(\d+) mancanze aperte/.exec(d) || [])[1]).filter(Boolean)[0]) || 'nessuna';
      if (r2 !== 'da_firmare|' + sha(PDF_PROVA) + '|' + nManc || !s2.stato.dialoghi.some(d => /Mandare lo stesso alla firma/.test(d)))
        KO('2. manda alla firma: ' + JSON.stringify({ r2, dialoghi: s2.stato.dialoghi }));
      else righe.push('2. capo tecnico: «✓ Controllato: manda alla firma» con la conferma delle ' + nManc + ' mancanze (certificati, foto...) → da firmare, impronta del PDF registrata');
      erroriJs(s2, 'capo tecnico'); erroriRete(s2, 'capo tecnico');

      // 3. Ingegnere
      const s3 = await entra(ing);
      await attendiQuiete(s3.stato, 2500);
      const tam3 = await toccaAMe(s3);
      if (!/Documenti finali da firmare/.test(tam3)) KO('3. ingegnere, Cosa tocca a me: ' + tam3.slice(0, 300));
      else righe.push('3. ingegnere: Cosa tocca a me «Documenti finali da firmare»');
      await s3.page.evaluate(() => gotoPage('certificati-ingegnere'));
      await attendiQuiete(s3.stato, 2500);
      let b3 = await s3.page.evaluate(() => ge('ing-da-firmare') ? ge('ing-da-firmare').innerText : '');
      if (!/Documenti finali da firmare/.test(b3) || !/2099-951/.test(b3) || !/Non sei registrato come firmatario abilitato/.test(b3)) KO('3. riquadro Da firmare: ' + b3.slice(0, 400));
      else righe.push('3. ingegnere: riquadro «✍️ Documenti finali da firmare» con la commessa e l\'avviso del firmatario');
      // respinge
      await s3.page.evaluate(() => { const b = document.querySelector('#ing-da-firmare button[onclick^="apriRespingiDocFin"]'); b.click(); });
      await attendiQuiete(s3.stato, 500);
      await s3.page.select('#dfr-motivo', 'dati_errati');
      await s3.page.type('#dfr-nota', 'Sede sbagliata nel PDF');
      await clic(s3, '#dfr-salva');
      const r3 = psql(`select stato || '|' || respinto_motivo from public.documenti_finali where commessa_id = ${q(ID.c)}`);
      const avv = psql(`select count(*) from public.avvisi where tipo = 'documento_finale_respinto' and rif_id = ${q(ID.c)} and destinatario_ruolo = 'capo_tecnico'`);
      if (r3 !== 'respinto|dati_errati' || avv !== '1') KO('3. respingi: ' + r3 + ' avvisi ' + avv);
      else righe.push('3. ingegnere: «↩️ Respingi» con motivo dalla lista → respinto, avviso al capo tecnico');
      // capo tecnico lo rimanda alla firma
      await apriCommessa(s2);
      const b2 = await box(s2);
      s2.stato.dialoghi = [];
      await clic(s2, '#docfin-firma-corretta_posa');
      if (!/Respinto da/.test(b2) || stato() !== 'da_firmare') KO('2b. capo tecnico rimanda alla firma: ' + stato() + ' ' + b2.slice(0, 300));
      else righe.push('2b. capo tecnico: vede «Respinto da … Dati sbagliati» e lo rimanda alla firma');
      erroriJs(s2, 'capo tecnico'); erroriRete(s2, 'capo tecnico');
      await chiudi(s2);
      // firma: prima un file di un'altra versione
      await s3.page.evaluate(async () => { await caricaDaFirmareIngegnere(); });
      await attendiQuiete(s3.stato, 800);
      const dir = path.join(CARTELLA_OUT, 'file'); fs.mkdirSync(dir, { recursive: true });
      const sbagliato = path.join(dir, 'altra_versione.pdf'); fs.writeFileSync(sbagliato, '%PDF-1.4\n% ALTRA VERSIONE\n%%EOF\n% firma');
      const giusto = path.join(dir, 'Dichiarazione_firmata.pdf'); fs.writeFileSync(giusto, PDF_PROVA + '% FIRMA DIGITALE PAdES DI PROVA\n');
      let input = await s3.page.$('#ing-da-firmare input[type=file]');
      await input.uploadFile(sbagliato);
      await attendiQuiete(s3.stato, 1500);
      if (stato() !== 'da_firmare' || s3.stato.caricamenti.some(x => /FIRMATO_altra/.test(x))) KO('3. firmato sbagliato accettato: ' + stato());
      else righe.push('3. ingegnere: un firmato di un\'altra versione è rifiutato prima di caricarlo');
      s3.stato.dialoghi = [];
      input = await s3.page.$('#ing-da-firmare input[type=file]');
      await input.uploadFile(giusto);
      await attendiQuiete(s3.stato, 2500);
      const r3b = psql(`select d.stato || '|' || d.firmato_formato || '|' || d.firmato_senza_abilitazione || '|' || (d.firmato_da = ${q(ing.id)}) || '|' || cd.nome_file
                          from public.documenti_finali d join public.commesse_documenti cd on cd.id = d.firmato_documento_id where d.commessa_id = ${q(ID.c)}`);
      const titolare = psql(`select count(*) from public.documenti_finali_storico where commessa_id = ${q(ID.c)} and cambiato_da_ruolo = 'titolare'`);
      if (r3b !== 'firmato|pades|true|true|FIRMATO_Dichiarazione_firmata.pdf' || titolare !== '0' || !s3.stato.dialoghi.some(d => /Firmare lo stesso/.test(d)))
        KO('3. firma: ' + JSON.stringify({ r3b, titolare, dialoghi: s3.stato.dialoghi }));
      else righe.push('3. ingegnere: «🖊 Carica il firmato» con la conferma del firmatario → FIRMATO, senza che il titolare tocchi nulla');
      erroriJs(s3, 'ingegnere'); erroriRete(s3, 'ingegnere', ['/commesse']);
      await chiudi(s3);

      // 4. Segreteria: consegna
      const s4 = await entra(seg);
      await attendiQuiete(s4.stato, 2500);
      const tam4 = await toccaAMe(s4);
      if (!/Documenti finali da consegnare al cliente/.test(tam4)) KO('4. segreteria, Cosa tocca a me: ' + tam4.slice(0, 300));
      else righe.push('4. segreteria: Cosa tocca a me «Documenti finali da consegnare al cliente»');
      await apriCommessa(s4);
      await clic(s4, '#docfin-consegna-corretta_posa');
      const modale = await s4.page.evaluate(() => ge('m-docfin-consegna') ? ge('m-docfin-consegna').innerText : '');
      await s4.page.type('#dfc-destinatario', 'amministrazione@pec.condominiofiume.it');
      s4.stato.dialoghi = []; s4.stato.rifiutaConfirm = true;
      await clic(s4, '#dfc-salva');
      s4.stato.rifiutaConfirm = false;
      const r4 = psql(`select stato || '|' || saldo_da_incassare || '|' || (inviato_il is null) from public.documenti_finali where commessa_id = ${q(ID.c)}`);
      if (!/In attesa del saldo: 1\.?000,00/.test(modale) || r4 !== 'da_consegnare|1000.00|true' || !s4.stato.dialoghi.some(d => /Consegnare lo stesso\?/.test(d)))
        KO('4. consegna senza saldo: ' + JSON.stringify({ r4, dialoghi: s4.stato.dialoghi, modale: modale.slice(0, 200) }));
      else righe.push('4. segreteria: PEC con il saldo non pagato → avviso «In attesa del saldo: 1000,00 €» e «Consegnare lo stesso?»; Annulla → resta «In attesa del saldo»');
      const r4c = await s4.page.evaluate(async c => {
        const a = await db.rpc('cambia_stato_documento_finale', { p_commessa_id: c, p_tipo: 'corretta_posa', p_stato: 'inviato' });
        const b = await db.from('documenti_finali').update({ stato: 'inviato' }).eq('commessa_id', c).select();
        return [a.error ? a.error.code : 'passata', b.error ? b.error.code : 'passata'];
      }, ID.c);
      if (r4c[0] === 'passata' || r4c[1] === 'passata' || stato() !== 'da_consegnare') KO('4. «inviato» da console: ' + JSON.stringify(r4c) + ' ' + stato());
      else righe.push('4. segreteria da console: «inviato» senza la consegna rifiutato (' + r4c.join(', ') + ')');
      // pagamento registrato
      psqlAdmin(`set session_replication_role = replica; update public.fatture_scadenze set importo_pagato = importo, stato = 'pagata' where fattura_id = ${q(ID.ff)}; update public.fatture set stato_pagamento = 'pagata' where id = ${q(ID.ff)};`);
      await apriCommessa(s4);
      const b4 = await box(s4);
      await clic(s4, '#docfin-consegna-corretta_posa');
      await s4.page.type('#dfc-destinatario', 'amministrazione@pec.condominiofiume.it');
      s4.stato.dialoghi = [];
      await clic(s4, '#dfc-salva');
      const r4b = psql(`select stato || '|' || inviato_canale || '|' || inviato_senza_saldo || '|' || (inviato_da = ${q(seg.id)}) || '|' || inviato_destinatario from public.documenti_finali where commessa_id = ${q(ID.c)}`);
      if (!/Saldo incassato/.test(b4) || r4b !== 'inviato|pec|false|true|amministrazione@pec.condominiofiume.it' || s4.stato.dialoghi.some(d => /Consegnare lo stesso/.test(d)))
        KO('4. consegna dopo il saldo: ' + JSON.stringify({ r4b, dialoghi: s4.stato.dialoghi }));
      else righe.push('4. segreteria: registrato il pagamento, «Saldo incassato» e la consegna passa senza domande (inviato, PEC, destinatario e chi)');
      const b4b = await box(s4);
      if (!/Consegnato il/.test(b4b)) KO('4. riquadro dopo la consegna: ' + b4b.slice(0, 300));
      erroriJs(s4, 'segreteria'); erroriRete(s4, 'segreteria', ['/rpc/cambia_stato_documento_finale', '/documenti_finali']);
      await chiudi(s4);

      // 5. Titolare: accordo diverso
      const s5 = await entra(tit);
      await apriCommessa(s5);
      s5.stato.rispostaPrompt = 'Il cliente paga a 60 giorni: consegna subito (prova)';
      await clic(s5, '#docfin-accordo');
      const r5 = psql(`select accordo_diverso_consegna || '|' || (accordo_diverso_consegna_da = ${q(tit.id)}) || '|' || accordo_diverso_consegna_nota from public.commesse where id = ${q(ID.c)}`);
      const b5 = await box(s5);
      if (r5 !== 'true|true|Il cliente paga a 60 giorni: consegna subito (prova)' || !/Accordo diverso del titolare/.test(b5)) KO('5. accordo: ' + r5 + ' ' + b5.slice(0, 200));
      else righe.push('5. titolare: «🤝 Accordo diverso sulla consegna» con la nota, registrato con chi e quando');
      erroriJs(s5, 'titolare'); erroriRete(s5, 'titolare');
      await chiudi(s5);

      // 6. Ruoli non ammessi da console
      for (const [u, chi] of [[tec, 'tecnico'], [rapp, 'rappresentante'], [com, 'Acquisti'], [cont, 'contabile']]) {
        if (!u) continue;
        const s6 = await entra(u);
        const r6 = await s6.page.evaluate(async c => {
          const a = await db.rpc('documenti_finali_commessa', { p_commessa_id: c });
          const b = await db.rpc('cambia_stato_documento_finale', { p_commessa_id: c, p_tipo: 'dico_37_08', p_stato: 'da_controllare' });
          const d = await db.rpc('imposta_accordo_consegna', { p_commessa_id: c, p_attivo: false });
          const e = await db.rpc('documenti_da_firmare');
          return [a, b, d, e].map(x => x.error ? x.error.code : 'passata');
        }, ID.c);
        if (r6.some(x => x !== '42501')) KO('6. ' + chi + ' da console: ' + JSON.stringify(r6));
        else righe.push('6. ' + chi + ' da console: riquadro, cambio di stato, accordo e «Da firmare» rifiutati dal database (42501)');
        erroriJs(s6, chi);
        await chiudi(s6);
      }
    } else {
      // senza sql/350: ingegnere senza riquadro, capo tecnico senza riga
      const s3 = await entra(ing);
      await s3.page.evaluate(() => gotoPage('certificati-ingegnere'));
      await attendiQuiete(s3.stato, 2500);
      const b3 = await s3.page.evaluate(() => ge('ing-da-firmare') ? ge('ing-da-firmare').innerHTML : 'manca');
      const tam3 = await toccaAMe(s3);
      if (b3 !== '' || /Documenti finali da firmare/.test(tam3)) KO('3. senza sql/350: ingegnere ' + b3.slice(0, 200));
      else righe.push('3. senza sql/350: ingegnere senza riquadro «Da firmare» né riga in Cosa tocca a me');
      erroriJs(s3, 'ingegnere'); erroriRete(s3, 'ingegnere');
      await chiudi(s3);
      const s2 = await entra(ct, 390);
      await apriCommessa(s2);
      const b2 = await box(s2);
      if (/Prossimo passo|Manda al controllo/.test(b2) || /Documenti finali da controllare/.test(await toccaAMe(s2))) KO('2. senza sql/350: capo tecnico ' + b2.slice(0, 200));
      else righe.push('2. senza sql/350: capo tecnico con il riquadro di prima, senza riga nuova');
      erroriJs(s2, 'capo tecnico'); erroriRete(s2, 'capo tecnico');
      await chiudi(s2);
    }
  } catch (e) {
    KO('ECCEZIONE: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try { pulisci(); } catch (e) { KO('pulizia: ' + e.message); }
    try { if (con350 && psql(`select count(*) from public.firmatari_abilitati where utente_id = ${q(ing.id)}`) !== firmatariPrima) KO('firmatari cambiati'); } catch (e) { /* senza sql/345 */ }
    try { if (storageCreato) psqlAdmin('drop table if exists storage.objects'); } catch (e) { KO('pulizia dello storage: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
