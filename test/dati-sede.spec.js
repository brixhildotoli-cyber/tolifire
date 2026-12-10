#!/usr/bin/env node
// sql/124 - F16.46: dati della sede, km dalle mappe e diritto di uscita nelle
// voci (js/147, agganci in js/09, js/18e, js/139). Chrome headless con
// puppeteer-core, SOLO DATABASE LOCALE (una COPIA con sql/96, sql/114 e
// sql/124: SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>).
// La Edge Function percorso è finta (instradamento qui sotto): non pubblicata
// = 404 (ripiego manuale), oppure una risposta di prova.
//  1. segreteria: scheda del cliente → «📍 Dati della sede» sulla sede di
//     Grosseto; «🗺️ Calcola dalle mappe» senza funzione → avviso del
//     ripiego, niente cambia; km 150 e 112 minuti a mano, parcheggio 4 €,
//     salva → verificato dalla segreteria (fonte manuale).
//  2. Acquisti a 390 px: sede operativa uguale alla legale (Milano): calcolo
//     dalle mappe (risposta finta 252,3 km) → avviso «uguale alla sede
//     legale», salva (non verificata); pagina Clienti → «📍 Sedi da
//     verificare» con Milano; editor del preventivo → 🚐 Calcola uscita: menu
//     delle sedi, Grosseto propone 150 km, 112 minuti, spese di accesso 4;
//     invio di un preventivo di manutenzione senza diritto di uscita,
//     registro e cartellini → avviso (Annulla = non inviato; solo avviso).
//  3. titolare: spunta «Ho controllato il percorso» su Milano → esce dalla
//     lista.
//  4. rappresentante: zona Z2 sulla sede del suo cliente; da console sede di
//     un altro cliente rifiutata.
//  5. da console: capo tecnico e tecnico rifiutati dal database
//     (salva_dati_sede, sedi_da_verificare 42501); titolare: update diretto
//     dei km rifiutato (42501).
// Con DATI_SEDE_SENZA_SQL=1 (dopo il ROLLBACK di sql/124): scheda del
// cliente, pagina Clienti, diritto di uscita e invio come prima, nessuna
// richiesta a salva_dati_sede, sedi_da_verificare o alla funzione, nessun
// errore. Alla fine i dati di prova si tolgono.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node dati-sede.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-dati-sede');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.46';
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
function avviaSito() {
  return new Promise(ok => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/') p = '/index.html';
      const file = path.normalize(path.join(SITO, p));
      // Niente fuori dal sito e niente cartelle private (sql/, test/, .git)
      if (!file.startsWith(SITO + path.sep) || /^\/(sql|test|\.git|gestione-task|supabase)(\/|$)/.test(p) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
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
  // F16.46: Edge Function percorso finta (stato.percorso = risposta; vuoto = funzione non pubblicata)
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


// ── Prova F16.46 ───────────────────────────────────────────────────────
const SENZA_SQL = CONF.DATI_SEDE_SENZA_SQL === '1';
const NOTA = 'PROVA F16.46';
const testo = (s, id) => s.page.evaluate(i => { const b = ge(i); return b ? b.innerText.replace(/\s+/g, ' ') : ''; }, id);
const visibile = (s, id) => s.page.evaluate(i => { const b = ge(i); return !!(b && b.offsetParent !== null && getComputedStyle(b).display !== 'none'); }, id);
const miaRichiesta = x => /salva_dati_sede|sedi_da_verificare/.test(x.dove);
async function scrivi(s, campi) {
  await s.page.evaluate(c => {
    Object.keys(c).forEach(id => { const el = ge(id); el.value = c[id]; el.dispatchEvent(new Event('input', { bubbles: true })); });
  }, campi);
  await attendi(150);
}
async function apriScheda(s, cli) {
  await s.page.evaluate(async id => { await openClienteDetail(id); }, cli);
  await attendiQuiete(s.stato, 1200);
}
const rigaSede = (s, sede) => s.page.evaluate(id => { const el = document.querySelector('[data-dati-sede="' + id + '"]'); return el ? el.innerText.replace(/\s+/g, ' ') : null; }, sede);
async function apriDatiSedeDaScheda(s, sede) {
  await s.page.evaluate(id => { document.querySelector('[data-dati-sede="' + id + '"] button').click(); }, sede);
  await attendiQuiete(s.stato, 900);
}
async function apriEditor(s, id) {
  await s.page.evaluate(async id => {
    await openPreventivoDetail(id); await renderCostiPreventivo();
    const tab = document.querySelector('.tab[onclick*="pvd-costi"]');
    if (tab && typeof stab === 'function') stab(tab, 'pvd-costi');
  }, id);
  await attendiQuiete(s.stato, 1500);
}
const rigaDb = sede => psql(`select concat_ws(':', km_base, durata_base_min, km_fonte, coalesce(km_verificato_da::text, '-'), coalesce(spese_accesso_euro::text, '-'), coalesce(zona_giro, '-'), sede_provvisoria) from public.sedi_cliente where id = '${sede}'`);

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con124 = psql("select count(*) from public.regole where chiave = 'sede_da_verificare_oltre_km'") === '1';
  const con114 = psql("select count(*) from public.regole where chiave = 'costo_km_euro'") === '1';
  if (!con114) fermati('sql/114 non eseguito nel database di prova (serve per il diritto di uscita)');
  if (SENZA_SQL && con124) fermati('DATI_SEDE_SENZA_SQL=1 ma sql/124 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con124) fermati('sql/124 non eseguito nel database di prova (o DATI_SEDE_SENZA_SQL=1)');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), seg = primo('segreteria'), rap = primo('rappresentante'), tec = primo('tecnico'), ct = primo('capo_tecnico');

  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi where note = '${NOTA}';
    delete from public.sedi_cliente where cliente_id in (select id from public.clienti where ragione_sociale like '${NOTA}%');
    delete from public.clienti where ragione_sociale like '${NOTA}%';`);
  pulisci();
  const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const cli = uuid(psqlAdmin(`insert into public.clienti (ragione_sociale, citta, stato, rappresentante_id) values ('${NOTA} Cliente', 'Milano', 'attivo', '${rap.id}') returning id`));
  const cliAltro = uuid(psqlAdmin(`insert into public.clienti (ragione_sociale, citta, stato) values ('${NOTA} Altro cliente', 'Firenze', 'attivo') returning id`));
  const sLeg = uuid(psqlAdmin(`insert into public.sedi_cliente (cliente_id, tipo, via, civico, cap, citta, provincia) values ('${cli}', 'legale', 'Via Roma', '10', '20121', 'Milano', 'MI') returning id`));
  const sMil = uuid(psqlAdmin(`insert into public.sedi_cliente (cliente_id, tipo, nome, via, civico, cap, citta, provincia) values ('${cli}', 'operativa', 'Uffici', 'Via Roma', '10', '20121', 'Milano', 'MI') returning id`));
  const sGr = uuid(psqlAdmin(`insert into public.sedi_cliente (cliente_id, tipo, nome, via, civico, cap, citta, provincia) values ('${cli}', 'operativa', 'Magazzino', 'Via Aurelia Nord', '5', '58100', 'Grosseto', 'GR') returning id`));
  const sAltro = uuid(psqlAdmin(`insert into public.sedi_cliente (cliente_id, tipo, citta) values ('${cliAltro}', 'operativa', 'Firenze') returning id`));
  const prev = uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi (cliente_id, commerciale_id, stato, totale_imponibile, iva_perc, note, data_emissione)
    values ('${cli}', '${com.id}', 'bozza', 120, 22, '${NOTA}', current_date) returning id`));
  psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
    values ('${prev}', 'servizio', 'Manutenzione semestrale estintori a polvere PROVA F16.46', 'pz', 10, 3, 12, 0)`);
  const improntaVoci = () => psql(`select md5(string_agg(t::text, '|' order by t.id)) from (select v.* from public.preventivi_voci v join public.preventivi p on p.id = v.preventivo_id where p.note = '${NOTA}') t`) +
    psql(`select md5(string_agg(t::text, '|' order by t.id)) from (select id, stato from public.preventivi where note = '${NOTA}') t`);
  const impronta0 = improntaVoci();

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const richiesteMie = [];
  const segui = s => s.page.on('request', r => { if (/salva_dati_sede|sedi_da_verificare|functions\/v1/.test(r.url())) richiesteMie.push(r.url()); });
  try {
    if (SENZA_SQL) {
      // ── senza sql/124: tutto come prima ───────────────────────────────
      const s = await apriSito(browser, url); sessioni.push(s); segui(s);
      await login(s, seg);
      await apriScheda(s, cli);
      const r = await rigaSede(s, sGr);
      const sch = await testo(s, 'cd-info-content');
      if (r !== '' || !/Via Aurelia Nord/.test(sch) || /Dati della sede/.test(sch)) KO('senza: scheda del cliente: ' + JSON.stringify({ r, sch: sch.slice(0, 200) }));
      else righe.push('segreteria senza sql/124: scheda del cliente come prima (sedi senza riga dei km né bottone 📍)');
      await s.page.evaluate(() => gotoPage('clienti'));
      await attendiQuiete(s.stato, 1200);
      if (await s.page.evaluate(() => !!ge('btn-sedi-da-verificare'))) KO('senza: bottone Sedi da verificare'); else righe.push('pagina Clienti come prima (nessun bottone «Sedi da verificare»)');
      if (s.stato.erroriJs.length) KO('errori JavaScript (segreteria): ' + s.stato.erroriJs.join(' | '));
      await chiudi(s);
      const a = await apriSito(browser, url); sessioni.push(a); segui(a);
      await login(a, com);
      await apriEditor(a, prev);
      await a.page.click('#pvv-diritto-uscita-apri');
      await attendiQuiete(a.stato, 800);
      const menu = await visibile(a, 'du-sede-riga');
      a.stato.rifiutaConfirm = true;
      const dialoghiPrima = a.stato.dialoghi.length;
      const esito = await a.page.evaluate(async id => avvisoVociManutenzionePrimaInvio(id), prev);
      if (menu || esito !== true || a.stato.dialoghi.length !== dialoghiPrima) KO('senza: diritto di uscita/avviso: ' + JSON.stringify({ menu, esito }));
      else righe.push('Acquisti senza sql/124: 🚐 Calcola uscita dal preventivo come prima (nessun menu delle sedi), nessun avviso all\'invio');
      if (a.stato.erroriJs.length) KO('errori JavaScript (Acquisti): ' + a.stato.erroriJs.join(' | '));
      await chiudi(a);
    } else {
      // ── 1. segreteria: ripiego manuale ──────────────────────────────────
      const s = await apriSito(browser, url); sessioni.push(s); segui(s);
      await login(s, seg);
      await apriScheda(s, cli);
      const r1 = await rigaSede(s, sGr);
      if (!/Km dalla base non ancora salvati/.test(r1 || '') || !/Dati della sede/.test(r1 || '')) KO('1a: riga della sede: ' + r1);
      await apriDatiSedeDaScheda(s, sGr);
      await s.page.click('#ds-calcola');
      await attendiQuiete(s.stato, 900);
      const rip = await testo(s, 'ds-esito-mappe');
      const kmDopo = await s.page.evaluate(() => ge('ds-km').value);
      const href = await s.page.evaluate(() => { const a = ge('ds-apri-percorso'); apriPercorsoSede(a); return a.href; });
      if (!/non disponibile/i.test(rip) || !/Apri il percorso/.test(rip) || kmDopo !== '' || !/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1/.test(href) || !/Grosseto/.test(decodeURIComponent(href)))
        KO('1b: ripiego: ' + JSON.stringify({ rip, kmDopo, href }));
      else righe.push('1b. segreteria: «🗺️ Calcola dalle mappe» senza funzione → "' + rip.slice(0, 80) + '…", niente cambia; 🔗 Apri il percorso → Google Maps fino a Grosseto');
      await scrivi(s, { 'ds-km': '150', 'ds-min': '112', 'ds-parcheggio': '4', 'ds-note': 'Chiedere in portineria' });
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, '1-segreteria-dati-sede.png'), fullPage: false });
      await s.page.click('#ds-salva');
      await attendiQuiete(s.stato, 1200);
      const db1 = rigaDb(sGr);
      const r1b = await rigaSede(s, sGr);
      if (db1 !== `150.0:112:manuale:${seg.id}:4.00:-:f` || !/150 km/.test(r1b) || !/verificato da/.test(r1b) || !/parcheggio 4,00/.test(r1b) || !/portineria/.test(r1b))
        KO('1c: salvataggio: ' + JSON.stringify({ db1, r1b }));
      else righe.push('1c. km a mano salvati: ' + db1.replace(seg.id, 'segreteria') + ' · riga "' + r1b.slice(0, 120) + '"');
      if (s.stato.erroriJs.length) KO('errori JavaScript (segreteria): ' + s.stato.erroriJs.join(' | '));
      if (s.stato.rete.filter(miaRichiesta).length) KO('richieste in errore (segreteria): ' + JSON.stringify(s.stato.rete.filter(miaRichiesta)));
      await chiudi(s);

      // ── 2. Acquisti a 390 px ────────────────────────────────────────────
      const a = await apriSito(browser, url); sessioni.push(a); segui(a);
      await a.page.setViewport({ width: 390, height: 844 });
      await login(a, com);
      await apriScheda(a, cli);
      await apriDatiSedeDaScheda(a, sMil);
      a.stato.percorso = { km: 252.3, durata_min: 160, provvisoria: false, servizio: 'openrouteservice', partenza: 'Pisa', arrivo: 'Milano', link: 'https://www.google.com/maps/dir/?api=1&origin=Pisa&destination=Milano' };
      await a.page.click('#ds-calcola');
      await attendiQuiete(a.stato, 900);
      const esitoM = await testo(a, 'ds-esito-mappe');
      const avvisi = await testo(a, 'ds-avvisi');
      const campi = await a.page.evaluate(() => ({ km: ge('ds-km').value, min: ge('ds-min').value, link: ge('ds-link').value, fonte: ge('ds-fonte').innerText }));
      const largo = await a.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '2-acquisti-390.png'), fullPage: false });
      if (campi.km !== '252,3' || campi.min !== '160' || !/OpenRouteService/.test(campi.fonte) || !/uguale alla sede legale/.test(avvisi) || !/Acquisti/.test(avvisi) || !/Percorso più veloce/.test(esitoM) || !largo)
        KO('2a: calcolo dalle mappe: ' + JSON.stringify({ campi, avvisi, esitoM, largo }));
      else righe.push('2a. Acquisti a 390 px: calcolo dalle mappe → 252,3 km e 160 minuti, fonte OpenRouteService, avvisi "uguale alla sede legale" e "oltre 150 km… Acquisti"; la finestra sta nello schermo');
      await a.page.click('#ds-salva');
      await attendiQuiete(a.stato, 1200);
      const db2 = rigaDb(sMil);
      if (db2 !== '252.3:160:openrouteservice:-:-:-:f') KO('2b: salvataggio dalle mappe: ' + db2); else righe.push('2b. salvato senza verifica: ' + db2);
      await a.page.evaluate(() => gotoPage('clienti'));
      await attendiQuiete(a.stato, 1500);
      await a.page.click('#btn-sedi-da-verificare');
      await attendiQuiete(a.stato, 1000);
      const lista = await testo(a, 'sdv-lista');
      if (!/PROVA F16.46 Cliente/.test(lista) || !/uguale alla sede legale/.test(lista) || /Magazzino/.test(lista)) KO('2c: sedi da verificare: ' + lista.slice(0, 300));
      else righe.push('2c. «📍 Sedi da verificare»: Milano (uguale alla sede legale e lontana), non Grosseto (verificata)');
      await a.page.evaluate(() => closeM('m-sedi-da-verificare'));
      // diritto di uscita dal preventivo
      await apriEditor(a, prev);
      await a.page.click('#pvv-diritto-uscita-apri');
      await attendiQuiete(a.stato, 1000);
      const menu = await visibile(a, 'du-sede-riga');
      await a.page.select('#du-sede', sGr);
      await attendi(300);
      const du = await a.page.evaluate(() => ({ km: ge('du-km').value, min: ge('du-durata').value, spese: ge('du-spese').value, info: ge('du-sede-info').innerText, d: (document.querySelector('#du-risultato .du-d') || {}).innerText || '' }));
      if (!menu || du.km !== '150' || du.min !== '112' || du.spese !== '4' || !/verificati da/.test(du.info) || !du.d) KO('2d: diritto di uscita dalla sede: ' + JSON.stringify({ menu, du }));
      else righe.push('2d. 🚐 Calcola uscita dal preventivo: menu delle sedi, Magazzino → 150 km, 112 min, spese di accesso 4 (' + du.info.slice(0, 70) + '…), diritto di uscita ' + du.d);
      await a.page.evaluate(() => closeM('m-diritto-uscita'));
      a.stato.rifiutaConfirm = true;
      const n0 = a.stato.dialoghi.length;
      const inviato = await a.page.evaluate(async id => avvisoVociManutenzionePrimaInvio(id), prev);
      const msg = a.stato.dialoghi.slice(n0).join(' ');
      a.stato.rifiutaConfirm = false;
      const n1 = a.stato.dialoghi.length;
      const inviato2 = await a.page.evaluate(async id => avvisoVociManutenzionePrimaInvio(id), prev);
      if (inviato !== false || inviato2 !== true || !/Diritto di uscita/.test(msg) || !/registro/.test(msg) || !/cartellini/.test(msg) || !/Non è un blocco/.test(msg) || a.stato.dialoghi.length !== n1 + 1)
        KO('2e: avviso all\'invio: ' + JSON.stringify({ inviato, inviato2, msg }));
      else righe.push('2e. invio di un preventivo di manutenzione: avviso "' + msg.slice(0, 150).replace(/\n/g, ' ') + '…" (Annulla = fermo, OK = si invia)');
      if (improntaVoci() !== impronta0) KO('2f: voci o stato del preventivo cambiati'); else righe.push('2f. voci e stato del preventivo invariati (nessun prezzo riscritto)');
      if (a.stato.erroriJs.length) KO('errori JavaScript (Acquisti): ' + a.stato.erroriJs.join(' | '));
      if (a.stato.rete.filter(miaRichiesta).length) KO('richieste in errore (Acquisti): ' + JSON.stringify(a.stato.rete.filter(miaRichiesta)));
      await chiudi(a);

      // ── 3. titolare: verifica ───────────────────────────────────────────
      const t = await apriSito(browser, url); sessioni.push(t); segui(t);
      await login(t, tit);
      await apriScheda(t, cli);
      await apriDatiSedeDaScheda(t, sMil);
      await t.page.evaluate(() => { ge('ds-verifica').checked = true; });
      await t.page.click('#ds-salva');
      await attendiQuiete(t.stato, 1200);
      const db3 = rigaDb(sMil);
      const lista3 = await t.page.evaluate(async () => { const r = await db.rpc('sedi_da_verificare'); return r.error ? r.error.code : r.data.filter(x => /PROVA F16.46/.test(x.ragione_sociale)).length; });
      if (db3 !== `252.3:160:openrouteservice:${tit.id}:-:-:f` || lista3 !== 0) KO('3: verifica del titolare: ' + JSON.stringify({ db3, lista3 }));
      else righe.push('3. titolare: «Ho controllato il percorso» → verificato dal titolare, Milano esce dalla lista');
      // da console: update diretto rifiutato
      const dir = await t.page.evaluate(async id => { const r = await db.from('sedi_cliente').update({ km_base: 1 }).eq('id', id).select('id'); return r.error ? r.error.code : 'scritto'; }, sGr);
      if (dir !== '42501') KO('5c: update diretto del titolare: ' + dir); else righe.push('5c. titolare da console: update diretto dei km → ' + dir);
      if (t.stato.erroriJs.length) KO('errori JavaScript (titolare): ' + t.stato.erroriJs.join(' | '));
      await chiudi(t);

      // ── 4. rappresentante ───────────────────────────────────────────────
      const r = await apriSito(browser, url); sessioni.push(r); segui(r);
      await login(r, rap);
      await apriScheda(r, cli);
      const bott = await r.page.evaluate(id => !!document.querySelector('[data-dati-sede="' + id + '"] button'), sGr);
      if (bott) {
        await apriDatiSedeDaScheda(r, sGr);
        const avvR = await testo(r, 'ds-avvisi');
        await r.page.select('#ds-zona', 'Z2');
        await r.page.click('#ds-salva');
        await attendiQuiete(r.stato, 1200);
        const db4 = rigaDb(sGr);
        if (db4 !== `150.0:112:manuale:${seg.id}:4.00:Z2:f` || /€\/km/.test(avvR)) KO('4a: rappresentante: ' + JSON.stringify({ db4, avvR }));
        else righe.push('4a. rappresentante: zona Z2 sul Magazzino del suo cliente (verifica della segreteria resta; nessun €/km negli avvisi)');
      } else KO('4a: il rappresentante non vede il bottone 📍');
      const altro = await r.page.evaluate(async id => { const x = await db.rpc('salva_dati_sede', { p_sede_id: id, p_dati: { km_base: 10, durata_base_min: 15 } }); return x.error ? x.error.code : 'salvato'; }, sAltro);
      if (altro !== '42501') KO('4b: rappresentante su sede altrui: ' + altro); else righe.push('4b. rappresentante da console: sede di un altro cliente → ' + altro);
      if (r.stato.erroriJs.length) KO('errori JavaScript (rappresentante): ' + r.stato.erroriJs.join(' | '));
      await chiudi(r);

      // ── 5. ruoli rifiutati da console ───────────────────────────────────
      for (const [u, nome] of [[ct, 'capo tecnico'], [tec, 'tecnico']]) {
        if (!u) continue;
        const x = await apriSito(browser, url); sessioni.push(x);
        await login(x, u);
        const esito = await x.page.evaluate(async id => {
          const a = await db.rpc('salva_dati_sede', { p_sede_id: id, p_dati: { km_base: 10, durata_base_min: 15 } });
          const b = await db.rpc('sedi_da_verificare');
          return { salva: a.error ? a.error.code : 'salvato', lista: b.error ? b.error.code : 'letta', bottone: typeof puoDatiSede === 'function' && puoDatiSede() };
        }, sGr);
        if (esito.salva !== '42501' || esito.lista !== '42501' || esito.bottone) KO('5: ' + nome + ': ' + JSON.stringify(esito));
        else righe.push('5. ' + nome + ' da console: salva_dati_sede → ' + esito.salva + ', sedi_da_verificare → ' + esito.lista + ', nessun bottone');
        await chiudi(x);
      }
    }
    if (SENZA_SQL && richiesteMie.length) KO('senza sql/124 il sito chiede salva_dati_sede, sedi_da_verificare o la funzione: ' + richiesteMie.slice(0, 3).join(' '));
    else if (SENZA_SQL) righe.push('nessuna richiesta a salva_dati_sede, sedi_da_verificare o alla Edge Function');
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try { pulisci(); righe.push('pulizia: clienti, sedi e preventivo di prova tolti'); } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/124)' : ' (con sql/124)'));
})();
