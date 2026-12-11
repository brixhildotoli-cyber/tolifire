#!/usr/bin/env node
// F16.22 (js/161, sql/321 con 319): regola di transizione, lavorazione
// senza modello. Chrome headless con puppeteer-core, SOLO DATABASE LOCALE
// (una COPIA: SMOKE_REST_URL di un PostgREST sulla copia e
// SMOKE_DB_NAME=<copia>, con sql/316-321) e il sito di prima in
// SENZA_MODELLO_SITO_PRIMA (git archive HEAD).
//  1. Acquisti: preventivo di compartimentazione (pareti in cartongesso)
//     senza modello attivo, data passata: bollino «🏷️ Senza modello» con
//     «in ritardo»; prima del PDF l'avviso delle voci obbligatorie comincia
//     con «🏷️ Preventivo senza modello»; con trasporto, documentazione
//     (corretta posa) e posa nessun messaggio; preventivo porte REI con il
//     modello attivo: nessun bollino. Console: data non scrivibile.
//  2. Titolare: «Cosa tocca a me» e Decisioni con «Modelli di preventivo in
//     ritardo»; nei Modelli di preventivo sceglie responsabile e data
//     (futura): la riga rossa sparisce.
//  3. Ingegnere: «Modelli di preventivo da preparare», riquadro in sola
//     lettura, da console 42501. Tecnico: RPC 42501.
//  4. Modello attivato: niente bollino, niente riga.
// Con SENZA_MODELLO_SENZA_SQL=1 (dopo il ROLLBACK di sql/321): editor,
// Modelli di preventivo e «Cosa tocca a me» identici al sito di prima.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... SENZA_MODELLO_SITO_PRIMA=... node lavorazione-senza-modello.spec.js
'use strict';

'use strict';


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
const CARTELLA_OUT = CONF.SENZA_MODELLO_RISULTATI || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-lavorazione-senza-modello');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/321';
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
    if ((metodo === 'POST' || metodo === 'PUT') && m && !m[1]) { stato.caricamenti.push(m[2]); return json(200, { Key: m[2], Id: crypto.randomUUID() }); }
    if (metodo === 'DELETE') return json(200, []);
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
  const stato = { dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], funzioni: [], percorso: null, agitoCome: 0, agitoComeValori: new Set() };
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




const testo = (s, sel) => s.page.evaluate(q => { const b = document.querySelector(q); return b ? b.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
const toastTesto = s => s.page.evaluate(() => (ge('toast') || {}).textContent || '');
async function apriEditor(s, preventivoId) {
  await s.page.evaluate(async id => { await openPreventivoDetail(id); }, preventivoId);
  await attendiQuiete(s.stato, 1200);
  await s.page.evaluate(() => { const t = [...document.querySelectorAll('#pg-preventivo-detail .tab')].find(x => /pvd-costi/.test(x.getAttribute('onclick') || '')); if (t) t.click(); });
  await s.page.waitForSelector('#pvv-totale-vendita', { timeout: 20000 });
  await attendiQuiete(s.stato, 1500);
}
const salva = async s => { const ok = await s.page.evaluate(async () => await salvaVociPreventivo()); await attendiQuiete(s.stato, 1500); return ok; };

// ── Prova F16.22 (sql/321) ─────────────────────────────────────────────
const SENZA_SQL = CONF.SENZA_MODELLO_SENZA_SQL === '1';
const NOTA = 'PROVA sql/321';
const SITO_PRIMA = CONF.SENZA_MODELLO_SITO_PRIMA ? path.resolve(CONF.SENZA_MODELLO_SITO_PRIMA) : null;
const RIGA = '🏷️ Preventivo senza modello';

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  if (!SITO_PRIMA || !fs.existsSync(path.join(SITO_PRIMA, 'index.html'))) fermati('serve SENZA_MODELLO_SITO_PRIMA=<cartella col sito di prima (git archive HEAD)>');
  const con321 = psql("select count(*) from pg_proc where proname = 'lavorazioni_senza_modello_attiva'") === '1';
  const con319 = psql("select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'modelli_preventivo'") === '1';
  if (SENZA_SQL && con321) fermati('SENZA_MODELLO_SENZA_SQL=1 ma sql/321 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con321) fermati('sql/321 non eseguito nel database di prova (o SENZA_MODELLO_SENZA_SQL=1)');

  const srv = await avviaSito();
  const srvPrima = await avviaSito(SITO_PRIMA);
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const urlPrima = 'http://127.0.0.1:' + srvPrima.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante'), ing = primo('ingegnere'), tec = primo('tecnico');

  const lavComp = psql("select id from public.lavorazioni where codice = 'compartimentazione'");
  const lavPorte = psql("select id from public.lavorazioni where codice = 'porte_rei'");
  const modelliPrima = con319 ? psql("select coalesce(string_agg(id || ':' || stato, ',' order by id), '') from public.modelli_preventivo") : '';
  const scadenzePrima = con321 ? psql(`select coalesce(string_agg(id || ':' || coalesce(responsabile_modello, '') || ':' || coalesce(modello_entro::text, ''), ',' order by id), '') from public.lavorazioni`) : '';
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi where note = '${NOTA}';
    delete from public.progetti_tecnici_schede where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo like '${NOTA}%');
    delete from public.progetti_tecnici where titolo like '${NOTA}%';
    delete from public.clienti where ragione_sociale like '${NOTA}%';
    ${con319 ? `delete from public.modelli_preventivo where nota = '${NOTA}';` : ''}`);
  pulisci();
  const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const cli = uuid(psqlAdmin(`insert into public.clienti (ragione_sociale, citta, stato, rappresentante_id) values ('${NOTA} Cliente', 'Milano', 'attivo', '${rap.id}') returning id`));
  const nuovoProg = (titolo, famiglia) => {
    const p = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato)
      values ('${cli}', '${rap.id}', '${NOTA} ${titolo}', '${famiglia}', 'Prova lavorazione senza modello', 'in_preventivazione') returning id`));
    psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati)
      values ('${p}', '${famiglia}', 1, '{"tipo_intervento": "fornitura_e_posa"}')`);
    return p;
  };
  const nuovoPrev = (prog, voci) => {
    const id = uuid(psqlAdmin(`set session_replication_role = replica;
      insert into public.preventivi (cliente_id, commerciale_id, rappresentante_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note, data_emissione)
      values ('${cli}', '${com.id}', '${rap.id}', '${prog}', 'bozza', 1000, 22, '${NOTA}', current_date) returning id`));
    aggiungiVoci(id, voci);
    return id;
  };
  let ord = 0;
  const aggiungiVoci = (id, voci) => voci.forEach(v => psqlAdmin(`set session_replication_role = replica; insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
    values ('${id}', '${v[0]}', '${v[1]}', '${v[2]}', ${v[3]}, ${v[4]}, ${v[5]}, ${ord++})`));
  const progComp = nuovoProg('cartongesso', 'compartimentazione');
  const progPorte = nuovoProg('porte', 'porte_rei');
  const prevA = nuovoPrev(progComp, [['materiale', 'Parete in cartongesso EI 120 PROVA321', 'mq', 10, 30, 60], ['manodopera', 'Posa in opera pareti PROVA321', 'a corpo', 1, 200, 400]]);
  const prevB = nuovoPrev(progPorte, [['materiale', 'Porta tagliafuoco PROVA321', 'pz', 1, 300, 500]]);
  // modello attivo (dall'editor SQL) per una lavorazione: versione dopo l'ultima
  const attivaModello = lav => {
    const campo = psql(`select codice from public.lavorazioni_campi where lavorazione_id = ${lav} and attivo and tipo = 'numero' order by ordine, id limit 1`);
    psqlAdmin(`set session_replication_role = replica;
      update public.modelli_preventivo set stato = 'ritirato' where lavorazione_id = ${lav} and stato = 'attivo';
      insert into public.modelli_preventivo (lavorazione_id, versione, stato, nome, nota, righe)
      values (${lav}, (select coalesce(max(versione), 0) + 1 from public.modelli_preventivo where lavorazione_id = ${lav}), 'attivo', 'Modello ${NOTA}', '${NOTA}',
              '[{"componente": "Voce ${NOTA}", "formula": "${campo}"}]')`);
  };

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) &&
      !(x.dove === '/preventivi_condizioni_diverse' && /relationship/.test(x.msg)) && !(ammessi && ammessi(x)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  const entra = async (u, sito) => { const s = await apriSito(browser, sito || url); sessioni.push(s); await login(s, u); return s; };
  const fontiPagina = s => s.page.evaluate(async () => (await leggiFontiToccaAMePerPagina()).map(x => ({ id: x.f.id, n: x.r.n, nota: x.r.nota || '', livello: x.r.livello || '' })));
  const apriModelli = async s => {
    await s.page.evaluate(() => apriModelliPreventivo());
    await s.page.waitForFunction(() => ge('m-modelli-preventivo').classList.contains('on') && !ge('mmp-elenco').querySelector('.load'), { timeout: 20000 });
    await attendiQuiete(s.stato, 800);
  };
  const avviso = (s, id) => s.page.evaluate(async id => await avvisoVociObbligatoriePrimaInvio(id, 'pdf'), id);
  try {
    if (SENZA_SQL) {
      // ── Senza sql/321: tutto identico al sito di prima ────────────────
      for (const u of [com, tit]) {
        const viste = [];
        for (const sito of [urlPrima, url]) {
          const s = await entra(u, sito);
          const vista = { tam: await testo(s, '#' + (u.ruolo === 'titolare' ? 'tam-titolare' : 'tam-commerciale')) };
          await apriEditor(s, prevA);
          vista.editor = await testo(s, '#pvd-costi-content');
          s.stato.rifiutaConfirm = true;
          vista.avviso = String(await avviso(s, prevA)) + '|' + s.stato.dialoghi.join('#');
          if (u.ruolo === 'titolare' && con319) { await apriModelli(s); vista.modelli = await testo(s, '#mmp-elenco'); }
          if (sito === url) {
            vista.bollino = await s.page.evaluate(() => !!ge('pvv-senza-modello'));
            vista.richieste = s.stato.rete.filter(x => /senza_modello/.test(x.dove)).map(x => x.status + ' ' + x.dove);
            erroriJs(s, u.ruolo + ' senza sql'); erroriRete(s, u.ruolo + ' senza sql');
          }
          viste.push(vista);
          await chiudi(s);
        }
        const [a, b] = viste;
        const uguali = ['tam', 'editor', 'avviso', 'modelli'].filter(k => a[k] !== b[k]);
        if (uguali.length || b.bollino) KO('senza sql/321 (' + u.ruolo + '): diversi ' + JSON.stringify(uguali.map(k => ({ k, prima: String(a[k]).slice(0, 200), ora: String(b[k]).slice(0, 200) }))) + ' bollino ' + b.bollino);
        else righe.push('senza sql/321: ' + u.ruolo + ' «Cosa tocca a me», editor, avviso del PDF' + (u.ruolo === 'titolare' ? ', Modelli di preventivo' : '') + ' identici al sito di prima, nessun bollino (richieste: ' + (b.richieste.join(', ') || 'nessuna') + ')');
      }
    } else {
      psqlAdmin(`update public.modelli_preventivo set stato = 'ritirato' where lavorazione_id = ${lavComp} and stato = 'attivo';
        update public.lavorazioni set responsabile_modello = 'ingegnere', modello_entro = current_date - 1 where id = ${lavComp}`);
      attivaModello(lavPorte);

      // ── 1. Acquisti ──────────────────────────────────────────────────
      const a = await entra(com);
      await a.page.setViewport({ width: 390, height: 860 });
      await apriEditor(a, prevA);
      const bollino = await testo(a, '#pvv-senza-modello');
      fs.mkdirSync(CARTELLA_OUT, { recursive: true });
      await a.page.evaluate(() => ge('pvv-senza-modello') && ge('pvv-senza-modello').scrollIntoView());
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, 'senza-modello-acquisti-390.png') });
      const largo = await a.page.evaluate(() => { const b = ge('pvv-senza-modello'); return b ? b.getBoundingClientRect().right <= window.innerWidth + 1 : false; });
      if (!/Senza modello/.test(bollino) || !/Compartimentazione/.test(bollino) || !/in ritardo/.test(bollino) || !/l'ingegnere/.test(bollino) || !largo)
        KO('1a. bollino: ' + JSON.stringify({ bollino, largo }));
      else righe.push('1a. Acquisti (390 px): bollino «' + bollino.slice(0, 120) + '…» dentro lo schermo');
      a.stato.rifiutaConfirm = true;
      const d0 = a.stato.dialoghi.length;
      const esito1 = await avviso(a, prevA);
      const msg1 = a.stato.dialoghi.slice(d0).join('#');
      if (esito1 !== false || !msg1.startsWith(RIGA + ' (Compartimentazione)') || !/mancano voci obbligatorie/.test(msg1) || !/Trasporto/.test(msg1) || !/Non è un blocco/.test(msg1))
        KO('1b. avviso prima del PDF: ' + JSON.stringify({ esito1, msg1 }));
      else righe.push('1b. prima del PDF un solo messaggio: «' + msg1.split('\n')[0] + '» poi le voci obbligatorie mancanti (Annulla = torno)');
      // le voci che mancano (trasporto, documentazione, trasferta, oneri): nessun messaggio
      aggiungiVoci(prevA, [['servizio', 'Trasporto del materiale in cantiere PROVA321', 'a corpo', 1, 50, 80], ['servizio', 'Dichiarazione di corretta posa in opera PROVA321', 'a corpo', 1, 0, 50],
        ['servizio', 'Trasferta della squadra PROVA321', 'a corpo', 1, 40, 60], ['servizio', 'Oneri della sicurezza PROVA321', 'a corpo', 1, 20, 30]]);
      await a.page.evaluate(() => { SENZA_MODELLO.prev = null; });
      const d1 = a.stato.dialoghi.length;
      const esito2 = await avviso(a, prevA);
      const giorni = await a.page.evaluate(async id => await avvisoGiorniSquadraPrimaInvio(id), prevA);
      if (esito2 !== true || giorni !== true || a.stato.dialoghi.length !== d1) KO('1c. completo: ' + JSON.stringify({ esito2, giorni, dialoghi: a.stato.dialoghi.slice(d1) }));
      else righe.push('1c. con trasporto, documentazione, trasferta e oneri: nessun messaggio, PDF e invio liberi');
      // PDF vero, con OK agli avvisi
      a.stato.rifiutaConfirm = false;
      await apriEditor(a, prevA);
      const d2 = a.stato.dialoghi.length;
      await a.page.evaluate(async () => { await generaPreventivoClientePDF(); });
      await attendiQuiete(a.stato, 2500);
      const dopoPdf = a.stato.dialoghi.slice(d2);
      if (dopoPdf.some(m => m.includes(RIGA))) KO('1d. PDF: messaggio inatteso ' + JSON.stringify(dopoPdf));
      else righe.push('1d. «📄 Genera PDF cliente» senza messaggi «senza modello» (dialoghi: ' + (dopoPdf.length ? dopoPdf.map(m => m.slice(0, 60)).join(' | ') : 'nessuno') + ')');
      await apriEditor(a, prevB);
      const bollinoB = await a.page.evaluate(() => !!ge('pvv-senza-modello'));
      const dB = a.stato.dialoghi.length;
      a.stato.rifiutaConfirm = true;
      await avviso(a, prevB);
      const msgB = a.stato.dialoghi.slice(dB).join('#');
      if (bollinoB || msgB.includes(RIGA)) KO('1e. porte REI con il modello attivo: ' + JSON.stringify({ bollinoB, msgB }));
      else righe.push('1e. porte REI con il modello attivo: nessun bollino, avviso senza la riga «senza modello»' + (msgB ? ' (' + msgB.split('\n')[0] + ')' : ''));
      const consA = await a.page.evaluate(async lav => {
        const u = await db.from('lavorazioni').update({ modello_entro: '2099-01-01' }).eq('id', lav).select('id');
        const r = await db.rpc('lavorazioni_senza_modello');
        return { upd: u.error ? u.error.code : (u.data || []).length, rpc: r.error ? r.error.code : (r.data || []).map(x => x.codice) };
      }, Number(lavComp));
      const dataComp = psql(`select modello_entro = current_date - 1 from public.lavorazioni where id = ${lavComp}`);
      if (!(consA.upd === 0 || consA.upd === '42501') || !Array.isArray(consA.rpc) || !consA.rpc.includes('compartimentazione') || consA.rpc.includes('porte_rei') || dataComp !== 't')
        KO('1f. Acquisti da console: ' + JSON.stringify({ consA, dataComp }));
      else righe.push('1f. Acquisti da console: data della lavorazione non scrivibile (' + consA.upd + '), l\'RPC elenca compartimentazione e non porte REI');
      erroriJs(a, 'commerciale'); erroriRete(a, 'commerciale', x => x.dove === '/lavorazioni' && [400, 403].includes(x.status));
      await chiudi(a);

      // ── 2. Titolare ──────────────────────────────────────────────────
      const t = await entra(tit);
      await attendiQuiete(t.stato, 2500);
      const tam = await testo(t, '#tam-titolare');
      const fonti = await fontiPagina(t);
      const ritardo = fonti.find(f => f.id === 'modelli-in-ritardo');
      if (!/Modelli di preventivo in ritardo/.test(tam) || !ritardo || ritardo.n !== 1 || !/Compartimentazione/.test(ritardo.nota) || ritardo.livello !== 'urgente')
        KO('2a. titolare, Cosa tocca a me: ' + JSON.stringify({ tam: tam.slice(0, 300), ritardo }));
      else righe.push('2a. titolare: «Cosa tocca a me» con «🧮 Modelli di preventivo in ritardo» (1, rossa: ' + ritardo.nota + ')');
      await t.page.evaluate(() => gotoPage('decisioni'));
      await attendiQuiete(t.stato, 2500);
      const dec = await testo(t, '#pg-decisioni');
      if (!/Modelli di preventivo in ritardo/.test(dec)) KO('2b. pagina Decisioni: ' + dec.slice(0, 400));
      else righe.push('2b. pagina ⚖️ Decisioni: riga «Modelli di preventivo in ritardo»');
      await apriModelli(t);
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, 'senza-modello-titolare-modelli.png') });
      const riquadro = await testo(t, '#mmp-senza-modello');
      const futura = psql("select (current_date + 20)::text");
      await t.page.evaluate((lav, d) => {
        const r = document.querySelector('#mmp-senza-modello .msm-riga[data-id="' + lav + '"]');
        r.querySelector('.msm-responsabile').value = 'ingegnere';
        r.querySelector('.msm-entro').value = d;
        r.querySelector('button').click();
      }, lavComp, futura);
      await attendiQuiete(t.stato, 1500);
      const salvato = psql(`select responsabile_modello || ':' || modello_entro from public.lavorazioni where id = ${lavComp}`);
      const fonti2 = await fontiPagina(t);
      const nomePorte = psql(`select nome from public.lavorazioni where id = ${lavPorte}`);
      if (!/Lavorazioni senza modello attivo/.test(riquadro) || riquadro.includes(nomePorte) || !/Compartimentazione/i.test(riquadro) ||
          salvato !== 'ingegnere:' + futura || fonti2.some(f => f.id === 'modelli-in-ritardo'))
        KO('2c. titolare sceglie responsabile e data: ' + JSON.stringify({ riquadro: riquadro.slice(0, 300), salvato, fonti2 }));
      else righe.push('2c. Modelli di preventivo: riquadro «⏳ Lavorazioni senza modello attivo» (porte REI fuori, modello attivo); titolare salva Ingegnere entro ' + futura + ': la riga rossa sparisce');
      erroriJs(t, 'titolare'); erroriRete(t, 'titolare');
      await chiudi(t);

      // ── 3. Ingegnere e tecnico ───────────────────────────────────────
      psqlAdmin(`update public.lavorazioni set modello_entro = current_date - 1 where id = ${lavComp}`);
      const g = await entra(ing);
      await attendiQuiete(g.stato, 2500);
      const tamIng = await testo(g, '#tam-ingegnere');
      const fontiIng = await fontiPagina(g);
      const daPrep = fontiIng.find(f => f.id === 'modelli-da-preparare');
      await apriModelli(g);
      const sel = await g.page.evaluate(() => document.querySelectorAll('#mmp-senza-modello select, #mmp-senza-modello input').length);
      const rIng = await testo(g, '#mmp-senza-modello');
      const consI = await g.page.evaluate(async lav => {
        const u = await db.from('lavorazioni').update({ modello_entro: '2099-01-01' }).eq('id', lav).select('id');
        return u.error ? u.error.code : (u.data || []).length;
      }, Number(lavComp));
      if (!/Modelli di preventivo da preparare/.test(tamIng) || !daPrep || daPrep.livello !== 'urgente' || sel !== 0 || !/l'ingegnere/.test(rIng) || !/in ritardo/.test(rIng) || consI !== '42501')
        KO('3a. ingegnere: ' + JSON.stringify({ tamIng: tamIng.slice(0, 300), daPrep, sel, rIng: rIng.slice(0, 200), consI }));
      else righe.push('3a. ingegnere: «🧮 Modelli di preventivo da preparare» (rossa: ' + daPrep.nota + '), riquadro in sola lettura, da console 42501');
      erroriJs(g, 'ingegnere'); erroriRete(g, 'ingegnere', x => x.dove === '/lavorazioni' && [400, 403].includes(x.status));
      await chiudi(g);
      const c = await entra(tec);
      const consT = await c.page.evaluate(async () => { const r = await db.rpc('lavorazioni_senza_modello'); return r.error ? r.error.code : 'righe ' + (r.data || []).length; });
      if (consT !== '42501') KO('3b. tecnico da console: ' + consT);
      else righe.push('3b. tecnico da console: lavorazioni_senza_modello rifiutata (42501)');
      erroriJs(c, 'tecnico'); erroriRete(c, 'tecnico', x => /senza_modello/.test(x.dove) && [400, 403].includes(x.status));
      await chiudi(c);

      // ── 4. Modello attivato: niente bollino, niente righe ─────────────
      attivaModello(lavComp);
      const a2 = await entra(com);
      await apriEditor(a2, prevA);
      const b4 = await a2.page.evaluate(() => !!ge('pvv-senza-modello'));
      await chiudi(a2);
      const t2 = await entra(tit);
      await attendiQuiete(t2.stato, 2000);
      const f4 = await fontiPagina(t2);
      await chiudi(t2);
      if (b4 || f4.some(f => /^modelli-/.test(f.id))) KO('4. modello attivato: ' + JSON.stringify({ b4, f4 }));
      else righe.push('4. modello della compartimentazione attivato: nessun bollino per Acquisti, nessuna riga per il titolare');
    }
  } catch (e) {
    KO('ECCEZIONE: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close(); srvPrima.close();
    try {
      pulisci();
      if (con319) {
        psqlAdmin(`set session_replication_role = replica; delete from public.modelli_preventivo where nota = '${NOTA}';
          ${modelliPrima.split(',').filter(Boolean).map(x => { const [id, st] = x.split(':'); return `update public.modelli_preventivo set stato = '${st}' where id = '${id}';`; }).join('\n')}`);
      }
      if (con321) {
        psqlAdmin(scadenzePrima.split(',').filter(Boolean).map(x => { const [id, r, d] = x.split(':'); return `update public.lavorazioni set responsabile_modello = ${r ? "'" + r + "'" : 'null'}, modello_entro = ${d ? "'" + d + "'" : 'null'} where id = ${id};`; }).join('\n') || 'select 1');
      }
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
