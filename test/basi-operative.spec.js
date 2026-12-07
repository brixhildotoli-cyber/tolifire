#!/usr/bin/env node
// sql/115 - F16.37: basi operative e subappaltatori locali (js/140, agganci
// in js/139, js/10, js/30 e index.html). Chrome headless con puppeteer-core,
// SOLO DATABASE LOCALE (una COPIA con sql/96, sql/114 e sql/115:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>).
//  0. Acquisti (commerciale) prima che ci siano basi: calcolatrice come
//     F16.36 (km a mano, nessun riquadro delle basi).
//  1. titolare: Impostazioni → «🏠 Basi operative»: base interna «Sede
//     centrale» (solo manutenzione ordinaria) e base subappaltatrice «Base
//     Bologna» (40 € a corpo, 30 €/ora) con la finestra; la scheda del
//     subappaltatore mostra la sua base.
//  2. Acquisti: editor del preventivo → 🚐 Calcola uscita: sede a 380 km
//     dalla sede centrale e 15 km da Bologna → base più vicina Bologna, D
//     100 € ((40 + 25 + 6) / 0,71), visita minima 125 €, nessun avviso;
//     «🧮 Conferma con il database» confermato; «➕ Aggiungi come voce» →
//     voce da 100 € con il nome della base, non salvata.
//  3. titolare: «⏸️ Non attiva» sulla base di Bologna.
//  4. Acquisti: la stessa sede → solo la sede centrale (380 km): avviso
//     giallo «niente contratto ordinario» (solo avviso, il calcolo e i
//     bottoni restano); manutenzione straordinaria: nessuna base abilitata →
//     avviso e km a mano come prima.
//  5. da console: tecnico rifiutato dal database (calcola_uscita_basi 42501,
//     0 basi lette); segreteria non inserisce basi (RLS); rappresentante
//     legge e calcola.
// Con BASI_SENZA_SQL=1 (dopo il ROLLBACK di sql/115, sql/114 resta): niente
// riquadro in Impostazioni, calcolatrice come F16.36, nessuna richiesta in
// più (né basi_operative né calcola_uscita_basi), nessun errore.
// Alla fine i dati di prova si tolgono.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node basi-operative.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-basi-operative');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.37';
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
  if (p.startsWith('/functions/v1')) return json(200, {});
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
  const stato = { dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set() };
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

// ── Prova F16.37 ───────────────────────────────────────────────────────
const SENZA_SQL = CONF.BASI_SENZA_SQL === '1';
const NOTA = 'PROVA F16.37';

async function apriEditor(s, id) {
  await s.page.evaluate(async id => {
    await openPreventivoDetail(id); await renderCostiPreventivo();
    const tab = document.querySelector('.tab[onclick*="pvd-costi"]');
    if (tab && typeof stab === 'function') stab(tab, 'pvd-costi');
  }, id);
  await attendiQuiete(s.stato, 1500);
}
const testo = (s, id) => s.page.evaluate(i => { const b = ge(i); return b ? b.innerText.replace(/\s+/g, ' ') : ''; }, id);
const visibile = (s, id) => s.page.evaluate(i => { const b = ge(i); return !!(b && b.offsetParent !== null && getComputedStyle(b).display !== 'none'); }, id);
// km e minuti da una base (input → conto), come una persona
async function scriviBase(s, nomeBase, km, min) {
  await s.page.evaluate((nome, k, m) => {
    const riga = [...document.querySelectorAll('#du-basi tr')].find(tr => tr.innerText.indexOf(nome) >= 0);
    if (!riga) throw new Error('base non nell\'elenco: ' + nome);
    [['.du-bkm', k], ['.du-bmin', m]].forEach(([sel, val]) => { const el = riga.querySelector(sel); el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); });
  }, nomeBase, String(km), String(min));
  await attendi(150);
}
const risultato = s => s.page.evaluate(() => ({
  base: (document.querySelector('#du-risultato .du-base-scelta') || {}).innerText || '',
  d: (document.querySelector('#du-risultato .du-d') || {}).innerText || '',
  v: (document.querySelector('#du-risultato .du-v') || {}).innerText || '',
  avviso: (document.querySelector('#du-risultato .du-avviso-limite') || {}).innerText || '',
  basi: [...document.querySelectorAll('#du-basi tbody tr')].map(tr => tr.querySelector('b').innerText),
  avvisoBasi: (document.querySelector('#du-basi .du-avviso-basi') || {}).innerText || ''
}));
async function scriviKmManuali(s, km, min) {
  await s.page.evaluate((k, m) => {
    ['du-km', 'du-durata'].forEach((id, i) => { const el = ge(id); el.value = [k, m][i]; el.dispatchEvent(new Event('input', { bubbles: true })); });
  }, String(km), String(min));
  await attendi(150);
}
const miaRichiesta = x => /basi_operative|calcola_uscita/.test(x.dove);

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con114 = psql("select count(*) from public.regole where chiave = 'costo_km_euro'") === '1';
  const con115 = psql("select count(*) from public.regole where chiave = 'documentazione_subappaltatore'") === '1';
  if (!con114) fermati('sql/114 non eseguito nel database di prova');
  if (SENZA_SQL && con115) fermati('BASI_SENZA_SQL=1 ma sql/115 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con115) fermati('sql/115 non eseguito nel database di prova (o BASI_SENZA_SQL=1)');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), seg = primo('segreteria'), rap = primo('rappresentante'), tec = primo('tecnico');

  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi where note = '${NOTA}';
    ${SENZA_SQL ? '' : `delete from public.basi_operative where nome like '${NOTA}%';`}
    delete from public.subappaltatori where ragione_sociale like '${NOTA}%';`);
  pulisci();
  const cli = psql('select c.id from public.clienti c where exists (select 1 from public.sedi_cliente s where s.cliente_id = c.id) order by c.ragione_sociale limit 1');
  const prev = psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi (cliente_id, commerciale_id, stato, totale_imponibile, iva_perc, note, data_emissione)
    values ('${cli}', '${com.id}', 'bozza', 0, 22, '${NOTA}', current_date) returning id`).split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
    values ('${prev}', 'materiale', 'Estintore a polvere 6 kg PROVA F16.37', 'pz', 2, 20, 40, 0)`);
  const sub = psqlAdmin(`insert into public.subappaltatori (ragione_sociale, indirizzo, referente_nome)
    values ('${NOTA} Manutenzioni Bologna', 'Via di prova 1, Bologna', 'Referente di prova') returning id`).split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const impronta = () => psql(`select md5(string_agg(t::text, '|' order by t.id)) from (select v.* from public.preventivi_voci v join public.preventivi p on p.id = v.preventivo_id where p.note = '${NOTA}') t`) +
    psql(`select md5(string_agg(t::text, '|' order by t.id)) from public.subappaltatori t`) +
    psql(`select md5(string_agg(t::text, '|' order by t.chiave)) from public.regole t`);
  const impronta0 = impronta();

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const richiesteMie = [];
  const segui = s => s.page.on('request', r => { if (/basi_operative|calcola_uscita_basi/.test(r.url())) richiesteMie.push(r.url()); });
  try {
    // ── 0. Acquisti prima delle basi ───────────────────────────────────
    const a0 = await apriSito(browser, url); sessioni.push(a0); segui(a0);
    await login(a0, com);
    await apriEditor(a0, prev);
    await a0.page.click('#pvv-diritto-uscita-apri');
    await attendiQuiete(a0.stato, 600);
    const basiVisibili0 = await visibile(a0, 'du-basi-riga');
    await scriviKmManuali(a0, 10, 15);
    const r0 = await risultato(a0);
    if (basiVisibili0 || r0.d.indexOf('55,00') < 0) KO('0: ' + JSON.stringify({ basiVisibili0, r0 }));
    else righe.push('0. Acquisti ' + (SENZA_SQL ? 'senza sql/115' : 'senza basi inserite') + ': calcolatrice come F16.36 (km a mano, 10 km → ' + r0.d + ')');
    if (a0.stato.erroriJs.length) KO('errori JavaScript (0): ' + a0.stato.erroriJs.join(' | '));
    await chiudi(a0);

    // ── 1. titolare: Impostazioni ──────────────────────────────────────
    const t = await apriSito(browser, url); sessioni.push(t); segui(t);
    await login(t, tit);
    await attendiQuiete(t.stato, 800);
    const card = await t.page.evaluate(() => ge('si-basi-card').style.display !== 'none');
    if (SENZA_SQL) {
      if (card) KO('1: senza sql/115 il riquadro delle basi si vede'); else righe.push('1. titolare senza sql/115: Impostazioni come prima (nessun riquadro delle basi)');
      await t.page.evaluate(async id => { await openSchedaDocumenti('subappaltatore', id); }, sub);
      await attendiQuiete(t.stato, 1200);
      const sch = await t.page.evaluate(() => ({ basi: !!ge('sdoc-basi'), anagrafica: (ge('sdoc-anagrafica') || {}).innerText || '' }));
      if (sch.basi || !/Referente di prova/.test(sch.anagrafica)) KO('1: scheda del subappaltatore senza sql/115: ' + JSON.stringify(sch));
      else righe.push('1. titolare senza sql/115: scheda del subappaltatore come prima (nessun riquadro delle basi)');
    } else {
      if (!card) KO('1a: riquadro «Basi operative» in Impostazioni non visibile');
      await t.page.evaluate(() => apriBasiOperative());
      await attendiQuiete(t.stato, 600);
      // base interna
      await t.page.evaluate(() => apriBaseOperativa());
      await attendiQuiete(t.stato, 600);
      await t.page.evaluate(n => {
        ge('mbo1-nome').value = n + ' Sede centrale'; ge('mbo1-citta').value = 'Prova';
        ge('mbo1-tipo').value = 'interna'; tipoBaseOperativaCambiato();
      }, NOTA);
      await t.page.click('#mbo1-salva');
      await attendiQuiete(t.stato, 900);
      // base subappaltatrice dalla scheda del subappaltatore
      await t.page.evaluate(async id => { await openSchedaDocumenti('subappaltatore', id); }, sub);
      await attendiQuiete(t.stato, 1200);
      await t.page.evaluate(() => { const b = [...document.querySelectorAll('#sdoc-basi button')].find(x => /Base operativa/.test(x.textContent)); b.click(); });
      await attendiQuiete(t.stato, 900);
      const pre = await t.page.evaluate(() => ({ nome: ge('mbo1-nome').value, tipo: ge('mbo1-tipo').value, sub: ge('mbo1-sub').value, interna: ge('mbo1-interna').style.display }));
      await t.page.evaluate(n => {
        ge('mbo1-nome').value = n + ' Base Bologna'; ge('mbo1-citta').value = 'Bologna';
        ge('mbo1-prezzo-uscita').value = '40'; ge('mbo1-prezzo-ora').value = '30';
        ge('mbo1-voci').value = 'Revisione estintore = 9,50';
      }, NOTA);
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-base.png'), fullPage: false });
      await t.page.click('#mbo1-salva');
      await attendiQuiete(t.stato, 1200);
      const db1 = psql(`select string_agg(nome || ':' || tipo || ':' || coalesce(prezzo_uscita_euro::text, '-') || ':' || (creato_da = '${tit.id}')::text || ':' || prezzi_voci::text, ' | ' order by nome) from public.basi_operative where nome like '${NOTA}%'`);
      const scheda = await testo(t, 'sdoc-basi');
      if (!/Sede centrale:interna:-:true/.test(db1) || !/Base Bologna:subappaltatore:40.00:true/.test(db1) || !/9.5/.test(db1) || pre.tipo !== 'subappaltatore' || pre.sub !== sub || pre.interna !== 'none' || !/Base Bologna/.test(scheda))
        KO('1b: basi del titolare: ' + JSON.stringify({ db1, pre, scheda }));
      else righe.push('1b. titolare: base interna e base subappaltatrice (dalla scheda del subappaltatore, tipo e subappaltatore già scelti) salvate dal sito → ' + db1.replace(/\[.*?\]/g, '[listino]'));
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-scheda-sub.png'), fullPage: false });
    }
    if (t.stato.erroriJs.length) KO('errori JavaScript del titolare: ' + t.stato.erroriJs.join(' | '));
    if (t.stato.rete.filter(miaRichiesta).length) KO('richieste in errore del titolare: ' + JSON.stringify(t.stato.rete.filter(miaRichiesta).slice(0, 5)));

    // ── 2. Acquisti: la base più vicina ────────────────────────────────
    if (!SENZA_SQL) {
      const a = await apriSito(browser, url); sessioni.push(a); segui(a);
      await login(a, com);
      await apriEditor(a, prev);
      await a.page.click('#pvv-diritto-uscita-apri');
      await attendiQuiete(a.stato, 800);
      const manuali = await visibile(a, 'du-km');
      await scriviBase(a, NOTA + ' Sede centrale', 380, 230);
      await scriviBase(a, NOTA + ' Base Bologna', 15, 20);
      const r = await risultato(a);
      if (manuali || r.basi.length !== 2 || !/Base Bologna/.test(r.base) || !/15 km/.test(r.base) || r.d.indexOf('100,00') < 0 || r.v.indexOf('125,00') < 0 || r.avviso)
        KO('2a: base più vicina: ' + JSON.stringify({ manuali, r }));
      else righe.push('2a. Acquisti: km da 2 basi (380 e 15) → "' + r.base.split('\n')[0] + '", diritto di uscita ' + r.d + ', visita minima ' + r.v + ', nessun avviso');
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '2-acquisti-bologna.png'), fullPage: false });
      await a.page.click('#du-verifica');
      await attendiQuiete(a.stato, 900);
      const esito = await testo(a, 'du-esito-db');
      if (!/confermato dal database \(base PROVA F16.37 Base Bologna\)/.test(esito)) KO('2b: conferma: ' + esito);
      else righe.push('2b. «🧮 Conferma con il database»: "' + esito.slice(0, 110) + '"');
      await a.page.click('#du-aggiungi');
      await attendiQuiete(a.stato, 900);
      const voce = await a.page.evaluate(() => {
        const v = vociPreventivoDati.find(x => /^Diritto di uscita/.test(x.descrizione || ''));
        return v ? { d: v.descrizione, prezzo: v.prezzo_unitario, costo: v.costo_unitario, id: v.id } : null;
      });
      if (!voce || voce.prezzo !== 100 || voce.costo !== 71 || voce.id !== null || !/Base Bologna/.test(voce.d)) KO('2c: voce: ' + JSON.stringify(voce));
      else righe.push('2c. ➕ Aggiungi come voce: «' + voce.d + '» 100 € (costo 71 €), non salvata');
      if (impronta() !== impronta0) KO('2d: voci nel database cambiate senza 💾 Salva');
      if (a.stato.erroriJs.length) KO('errori JavaScript di Acquisti: ' + a.stato.erroriJs.join(' | '));
      if (a.stato.rete.filter(miaRichiesta).length) KO('richieste in errore di Acquisti: ' + JSON.stringify(a.stato.rete.filter(miaRichiesta).slice(0, 5)));
      await chiudi(a);

      // ── 3. titolare: Bologna non attiva ──────────────────────────────
      await t.page.evaluate(() => apriBasiOperative());
      await attendiQuiete(t.stato, 800);
      await t.page.evaluate(n => {
        const card = [...document.querySelectorAll('#mbo-elenco .card')].find(c => c.innerText.indexOf(n + ' Base Bologna') >= 0);
        [...card.querySelectorAll('button')].find(b => /Non attiva/.test(b.textContent)).click();
      }, NOTA);
      await attendiQuiete(t.stato, 1000);
      const att = psql(`select attiva from public.basi_operative where nome = '${NOTA} Base Bologna'`);
      const reg = psql(`select count(*) from public.registro_azioni where tabella = 'basi_operative' and azione = 'modifica' and utente_reale = '${tit.id}'`);
      if (att !== 'f' || Number(reg) < 1) KO('3: non attiva: ' + JSON.stringify({ att, reg }));
      else righe.push('3. titolare: «⏸️ Non attiva» sulla base di Bologna (registro delle azioni: ' + reg + ' modifica)');
      if (t.stato.erroriJs.length) KO('errori JavaScript del titolare (3): ' + t.stato.erroriJs.join(' | '));

      // ── 4. Acquisti: la stessa sede oltre 300 km ─────────────────────
      const b = await apriSito(browser, url); sessioni.push(b); segui(b);
      await login(b, com);
      await apriEditor(b, prev);
      await b.page.click('#pvv-diritto-uscita-apri');
      await attendiQuiete(b.stato, 800);
      await scriviBase(b, NOTA + ' Sede centrale', 380, 230);
      const r4 = await risultato(b);
      const agg = await visibile(b, 'du-aggiungi');
      if (r4.basi.length !== 1 || !/Sede centrale/.test(r4.base) || !/niente contratto ordinario/.test(r4.avviso) || !/solo un avviso/.test(r4.avviso) || !r4.d || !agg)
        KO('4a: oltre 300 km: ' + JSON.stringify({ r4, agg }));
      else righe.push('4a. Acquisti, Bologna non attiva: solo la sede centrale (380 km) → avviso giallo "' + r4.avviso.slice(0, 100) + '…", uscita ' + r4.d + ', bottoni restano');
      await b.page.screenshot({ path: path.join(CARTELLA_OUT, '4-acquisti-oltre-300.png'), fullPage: false });
      await b.page.click('#du-verifica');
      await attendiQuiete(b.stato, 900);
      const esito4 = await testo(b, 'du-esito-db');
      if (!/confermato dal database/.test(esito4)) KO('4b: conferma oltre 300 km: ' + esito4);
      await b.page.select('#du-lavoro', 'manutenzione_straordinaria');
      await attendi(200);
      const r5 = await risultato(b);
      const man5 = await visibile(b, 'du-km');
      await scriviKmManuali(b, 10, 15);
      const r6 = await risultato(b);
      if (!/Nessuna base attiva abilitata/.test(r5.avvisoBasi) || !/solo un avviso/.test(r5.avvisoBasi) || !man5 || r6.d.indexOf('55,00') < 0)
        KO('4c: lavoro senza basi: ' + JSON.stringify({ r5, man5, r6 }));
      else righe.push('4c. manutenzione straordinaria (nessuna base abilitata): avviso "' + r5.avvisoBasi.slice(0, 90) + '…", km a mano come prima (10 km → ' + r6.d + ')');
      await b.page.setViewport({ width: 390, height: 844 });
      await b.page.select('#du-lavoro', 'manutenzione_ordinaria');
      await attendi(200);
      await b.page.screenshot({ path: path.join(CARTELLA_OUT, '4-acquisti-390.png'), fullPage: false });
      const largo = await b.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      if (!largo) KO('4d: a 390 px la pagina esce di lato'); else righe.push('4d. a 390 px la finestra sta nello schermo');
      if (b.stato.erroriJs.length) KO('errori JavaScript di Acquisti (4): ' + b.stato.erroriJs.join(' | '));
      if (b.stato.rete.filter(miaRichiesta).length) KO('richieste in errore di Acquisti (4): ' + JSON.stringify(b.stato.rete.filter(miaRichiesta).slice(0, 5)));
      await chiudi(b);
    }
    await chiudi(t);

    // ── 5. da console: tecnico, segreteria, rappresentante ─────────────
    if (!SENZA_SQL) {
      const idBase = psql(`select id from public.basi_operative where nome = '${NOTA} Sede centrale'`);
      for (const [u, nome] of [[tec, 'tecnico'], [seg, 'segreteria'], [rap, 'rappresentante']]) {
        const s = await apriSito(browser, url); sessioni.push(s);
        await login(s, u);
        const r = await s.page.evaluate(async id => {
          const c = await db.rpc('calcola_uscita_basi', { p_distanze: [{ base_id: id, km: 30, durata_min: 42 }] });
          const l = await db.from('basi_operative').select('id');
          const i = await db.from('basi_operative').insert({ nome: 'PROVA F16.37 da console' }).select('id');
          return { calcolo: c.error ? c.error.code : c.data.diritto_uscita, lette: l.error ? l.error.code : l.data.length, inserita: i.error ? i.error.code : 'inserita' };
        }, idBase);
        const ok = nome === 'tecnico' ? r.calcolo === '42501' && r.lette === 0 && r.inserita === '42501'
          : r.calcolo === 105 && r.lette >= 1 && r.inserita === '42501';
        if (!ok) KO('5: ' + nome + ': ' + JSON.stringify(r));
        else righe.push('5. ' + nome + ' da console: calcola_uscita_basi → ' + r.calcolo + ', basi lette ' + r.lette + ', inserimento → ' + r.inserita);
        if (s.stato.erroriJs.length) KO('errori JavaScript di ' + nome + ': ' + s.stato.erroriJs.join(' | '));
        await chiudi(s);
      }
    }
    if (SENZA_SQL && richiesteMie.length) KO('senza sql/115 il sito chiede basi_operative o calcola_uscita_basi: ' + richiesteMie.slice(0, 3).join(' '));
    else if (SENZA_SQL) righe.push('   nessuna richiesta a basi_operative o calcola_uscita_basi');
    if (impronta() !== impronta0) KO('voci, subappaltatori o regole cambiate dal sito');
    else righe.push('   voci del preventivo, subappaltatori (sql/32) e regole identiche');
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try { pulisci(); righe.push('pulizia: preventivo, basi e subappaltatore di prova tolti'); } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/115)' : ' (con sql/115)'));
})();
