#!/usr/bin/env node
// sql/114 - F16.36: diritto di uscita e visita minima (js/139, agganci in
// js/18c, js/42 e index.html). Chrome headless con puppeteer-core, SOLO
// DATABASE LOCALE (una COPIA con sql/96 e sql/114: SMOKE_REST_URL di un
// PostgREST sulla copia e SMOKE_DB_NAME=<copia>).
//  1. Acquisti (commerciale): editor delle voci di un preventivo in bozza,
//     riquadro «🚐 Diritto di uscita» → finestra: 10 km/15 min 55/75 €,
//     30/42 105/125, 60/73 205/225, 150/134 355/375, 220/200 trasferta di
//     2 giorni 800 € (il piano dice 815), 320 km avviso giallo (si può
//     continuare); «➕ Aggiungi come voce» → voce Trasporto «Diritto di
//     uscita» da 55 € nell'editor, NON salvata (voci nel database identiche);
//     a 390 px.
//  2. capo tecnico: scheda del cliente → «🚐 Uscita», «🧮 Conferma con il
//     database» → «Calcolo confermato»; nessun «Aggiungi come voce».
//  3. segreteria: buono di lavoro (scheda di prova) → «🚐 Calcola uscita»
//     con le ore della scheda, sopra la finestra della scheda; il buono non
//     cambia.
//  4. rappresentante: bottone nella scheda del cliente e calcolo dal
//     database; tecnico da console: rifiutato dal database (42501), nessun
//     bottone.
// Con DIRITTO_USCITA_SENZA_SQL=1 (dopo il ROLLBACK di sql/114): niente
// riquadro, bottoni né richieste in più; nessuna richiesta in errore.
// Alla fine i dati di prova si tolgono.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node diritto-uscita.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-diritto-uscita');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.36';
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

// ── Prova F16.36 ───────────────────────────────────────────────────────
const SENZA_SQL = CONF.DIRITTO_USCITA_SENZA_SQL === '1';
const NOTA = 'PROVA F16.36';

async function apriEditor(s, id) {
  await s.page.evaluate(async id => {
    await openPreventivoDetail(id); await renderCostiPreventivo();
    const tab = document.querySelector('.tab[onclick*="pvd-costi"]');
    if (tab && typeof stab === 'function') stab(tab, 'pvd-costi');
  }, id);
  await attendiQuiete(s.stato, 1500);
}
const testo = (s, id) => s.page.evaluate(i => { const b = ge(i); return b ? b.innerText.replace(/\s+/g, ' ') : ''; }, id);
// scrive km e minuti come una persona (input → conto)
async function scriviUscita(s, km, min) {
  await s.page.evaluate((k, m) => {
    ['du-km', 'du-durata'].forEach((id, i) => { const el = ge(id); el.value = [k, m][i]; el.dispatchEvent(new Event('input', { bubbles: true })); });
  }, String(km), String(min));
  await attendi(150);
  return s.page.evaluate(() => ({
    d: (document.querySelector('#du-risultato .du-d') || {}).innerText || '',
    v: (document.querySelector('#du-risultato .du-v') || {}).innerText || '',
    giorni: (document.querySelector('#du-risultato .du-giorni') || {}).innerText || '',
    avviso: (document.querySelector('#du-risultato .du-avviso-limite') || {}).innerText || ''
  }));
}
const visibile = (s, id) => s.page.evaluate(i => { const b = ge(i); return !!(b && b.offsetParent !== null && getComputedStyle(b).display !== 'none'); }, id);
const miaRichiesta = x => /calcola_uscita/.test(x.dove);

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con114 = psql("select count(*) from public.regole where chiave = 'costo_km_euro'") === '1';
  if (SENZA_SQL && con114) fermati('DIRITTO_USCITA_SENZA_SQL=1 ma sql/114 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con114) fermati('sql/114 non eseguito nel database di prova (o DIRITTO_USCITA_SENZA_SQL=1)');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const com = primo('commerciale'), ct = primo('capo_tecnico'), seg = primo('segreteria'), rap = primo('rappresentante'), tec = primo('tecnico');

  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi where note = '${NOTA}';
    delete from public.schede_lavoro where note_interne = '${NOTA}';`);
  pulisci();
  const cli = psql('select c.id from public.clienti c where exists (select 1 from public.sedi_cliente s where s.cliente_id = c.id) order by c.ragione_sociale limit 1');
  const prev = psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi (cliente_id, commerciale_id, stato, totale_imponibile, iva_perc, note, data_emissione)
    values ('${cli}', '${com.id}', 'bozza', 0, 22, '${NOTA}', current_date) returning id`).split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
    values ('${prev}', 'materiale', 'Estintore a polvere 6 kg PROVA F16.36', 'pz', 2, 20, 40, 0)`);
  const scheda = psqlAdmin(`set session_replication_role = replica;
    insert into public.schede_lavoro (tecnico_id, cliente_id, data_intervento, stato, ore_lavorate, note_interne, lavori_eseguiti)
    values ('${tec.id}', '${cli}', current_date, 'firmata', 2, '${NOTA}', 'Controllo estintori PROVA F16.36') returning id`).split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const impronta = () => psql(`select md5(string_agg(t::text, '|' order by t.id)) from (select v.* from public.preventivi_voci v join public.preventivi p on p.id = v.preventivo_id where p.note = '${NOTA}') t`) +
    psql(`select md5(string_agg(t::text, '|' order by t.id)) from public.schede_lavoro t where note_interne = '${NOTA}'`) +
    psql(`select md5(string_agg(t::text, '|' order by t.chiave)) from public.regole t`);
  const impronta0 = impronta();

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const richiesteMie = [];
  try {
    // ── 1. Acquisti: editor del preventivo ──────────────────────────────
    const a = await apriSito(browser, url); sessioni.push(a);
    a.page.on('request', r => { if (/calcola_uscita/.test(r.url())) richiesteMie.push(r.url()); });
    await login(a, com);
    await apriEditor(a, prev);
    const riquadro = await testo(a, 'pvv-diritto-uscita');
    if (SENZA_SQL) {
      if (riquadro || richiesteMie.length || await a.page.evaluate(() => typeof puoDirittoUscita === 'function' && puoDirittoUscita())) KO('1: senza sql/114 compare qualcosa: ' + riquadro);
      else righe.push('1. Acquisti senza sql/114: editor come prima (nessun riquadro, nessuna richiesta in più)');
    } else {
      if (!/Diritto di uscita/.test(riquadro)) KO('1a: riquadro nell\'editor: ' + riquadro);
      else righe.push('1a. Acquisti: riquadro "' + riquadro.slice(0, 120) + '"');
      await a.page.click('#pvv-diritto-uscita-apri');
      await attendiQuiete(a.stato, 500);
      const attesi = [[10, 15, '55,00', '75,00'], [30, 42, '105,00', '125,00'], [60, 73, '205,00', '225,00'], [150, 134, '355,00', '375,00']];
      for (const [km, min, d, v] of attesi) {
        const r = await scriviUscita(a, km, min);
        if (r.d.indexOf(d) < 0 || r.v.indexOf(v) < 0 || r.avviso) KO('1b: ' + km + ' km: ' + JSON.stringify(r));
        else righe.push('1b. ' + km + ' km, ' + min + ' min: uscita ' + r.d + ', visita minima ' + r.v);
      }
      const r220 = await scriviUscita(a, 220, 200);
      if (!/2 giorni/.test(r220.giorni) || r220.d.indexOf('800,00') < 0) KO('1c: 220 km: ' + JSON.stringify(r220));
      else righe.push('1c. 220 km, 200 min: ' + r220.giorni + ', uscita ' + r220.d + ' (piano 815 €), visita ' + r220.v);
      const r320 = await scriviUscita(a, 320, 240);
      const aggiungiVisibile = await visibile(a, 'du-aggiungi');
      if (!/niente contratto ordinario/.test(r320.avviso) || !/solo un avviso/.test(r320.avviso) || !aggiungiVisibile || !r320.d) KO('1d: 320 km: ' + JSON.stringify(r320));
      else righe.push('1d. 320 km: avviso giallo "' + r320.avviso.slice(0, 110) + '", calcolo e bottoni restano');
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '1-acquisti-320km.png'), fullPage: false });
      await scriviUscita(a, 10, 15);
      await a.page.click('#du-aggiungi');
      await attendiQuiete(a.stato, 900);
      const voce = await a.page.evaluate(() => {
        const v = vociPreventivoDati.find(x => /^Diritto di uscita/.test(x.descrizione || ''));
        return v ? { categoria: v.categoria, prezzo: v.prezzo_unitario, costo: v.costo_unitario, id: v.id, q: v.quantita, um: v.unita_misura, n: vociPreventivoDati.length, aperta: ge('m-diritto-uscita').classList.contains('on') } : null;
      });
      if (!voce || voce.categoria !== 'trasporto' || voce.prezzo !== 55 || voce.id !== null || voce.n !== 2 || voce.aperta) KO('1e: voce aggiunta: ' + JSON.stringify(voce));
      else righe.push('1e. ➕ Aggiungi come voce: voce Trasporto «Diritto di uscita» 1 ' + voce.um + ' × 55 € (costo ' + voce.costo + ' €), non ancora salvata');
      const rq2 = await testo(a, 'pvv-diritto-uscita');
      if (!/già una voce/.test(rq2)) KO('1f: riquadro dopo la voce: ' + rq2);
      if (impronta() !== impronta0) KO('1g: voci nel database cambiate senza 💾 Salva');
      else righe.push('1g. voci nel database identiche (la voce si salva solo con 💾 Salva)');
      await a.page.setViewport({ width: 390, height: 844 });
      await a.page.evaluate(() => apriDirittoUscita({ origine: 'preventivo' }));
      await attendiQuiete(a.stato, 400);
      await scriviUscita(a, 220, 200);
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '1-acquisti-390.png'), fullPage: false });
      const largo = await a.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      if (!largo) KO('1h: a 390 px la pagina esce di lato'); else righe.push('1h. a 390 px la finestra sta nello schermo');
    }
    if (a.stato.erroriJs.length) KO('errori JavaScript di Acquisti: ' + a.stato.erroriJs.join(' | '));
    // solo le richieste di F16.36 (l'apertura di un preventivo senza progetto dà già un 400 su progetti_tecnici_allegati)
    if (a.stato.rete.filter(miaRichiesta).length) KO('richieste in errore di Acquisti: ' + JSON.stringify(a.stato.rete.slice(0, 5)));
    await chiudi(a);

    // ── 2. capo tecnico: scheda del cliente ────────────────────────────
    const c = await apriSito(browser, url); sessioni.push(c);
    await login(c, ct);
    await c.page.evaluate(async id => { await openClienteDetail(id); }, cli);
    await attendiQuiete(c.stato, 1200);
    const bott = await visibile(c, 'cli-det-uscita');
    if (SENZA_SQL) {
      if (bott) KO('2: senza sql/114 il bottone 🚐 Uscita si vede'); else righe.push('2. capo tecnico senza sql/114: scheda del cliente come prima');
    } else {
      if (!bott) KO('2a: bottone 🚐 Uscita nella scheda del cliente non visibile');
      await c.page.click('#cli-det-uscita');
      await attendiQuiete(c.stato, 900);
      const sedi = await c.page.evaluate(() => ge('du-sede').options.length);
      const r = await scriviUscita(c, 30, 42);
      await c.page.click('#du-verifica');
      await attendiQuiete(c.stato, 900);
      const esito = await testo(c, 'du-esito-db');
      const agg = await visibile(c, 'du-aggiungi');
      if (!/confermato dal database/.test(esito) || agg || r.d.indexOf('105,00') < 0 || sedi < 2) KO('2b: capo tecnico: ' + JSON.stringify({ esito, agg, r, sedi }));
      else righe.push('2b. capo tecnico: scheda del cliente → 🚐 Uscita (sedi nel menu: ' + (sedi - 1) + '), 30 km 105 € → "' + esito.slice(0, 90) + '", nessun "Aggiungi come voce"');
      await c.page.screenshot({ path: path.join(CARTELLA_OUT, '2-capo-tecnico-cliente.png'), fullPage: false });
    }
    if (c.stato.erroriJs.length) KO('errori JavaScript del capo tecnico: ' + c.stato.erroriJs.join(' | '));
    if (c.stato.rete.filter(miaRichiesta).length) KO('richieste in errore del capo tecnico: ' + JSON.stringify(c.stato.rete.slice(0, 5)));
    await chiudi(c);

    // ── 3. segreteria: buono di lavoro ─────────────────────────────────
    const g = await apriSito(browser, url); sessioni.push(g);
    await login(g, seg);
    await g.page.evaluate(async id => { await openScheda(id); }, scheda);
    await attendiQuiete(g.stato, 1500);
    const buono = await testo(g, 'ms-buono');
    if (SENZA_SQL) {
      if (/Diritto di uscita/.test(buono)) KO('3: senza sql/114 il buono mostra il diritto di uscita'); else righe.push('3. segreteria senza sql/114: buono come prima');
    } else {
      if (!/Diritto di uscita/.test(buono)) KO('3a: riga nel buono: ' + buono.slice(-300));
      await g.page.evaluate(() => { const b = [...document.querySelectorAll('#ms-buono button')].find(x => /Calcola uscita/.test(x.textContent)); b.click(); });
      await attendiQuiete(g.stato, 900);
      const st = await g.page.evaluate(() => {
        const m = ge('m-diritto-uscita'), sc = ge('m-scheda');
        const r = m.querySelector('.modal').getBoundingClientRect();
        const sopra = document.elementFromPoint(r.left + r.width / 2, r.top + 20);
        return { ore: ge('du-ore').value, aperta: m.classList.contains('on'), sopra: !!(sopra && m.contains(sopra)), schedaAperta: sc.classList.contains('on'), nota: ge('du-nota-origine').innerText };
      });
      const r = await scriviUscita(g, 10, 15);
      if (st.ore !== '2' || !st.aperta || !st.sopra || !/buono e la bozza della fattura restano/.test(st.nota) || r.d.indexOf('55,00') < 0) KO('3b: dal buono: ' + JSON.stringify({ st, r }));
      else righe.push('3b. segreteria: buono → 🚐 Calcola uscita con 2 ore della scheda, finestra sopra la scheda, "' + st.nota.slice(0, 70) + '…"');
      await g.page.screenshot({ path: path.join(CARTELLA_OUT, '3-segreteria-buono.png'), fullPage: false });
    }
    if (g.stato.erroriJs.length) KO('errori JavaScript della segreteria: ' + g.stato.erroriJs.join(' | '));
    if (g.stato.rete.filter(miaRichiesta).length) KO('richieste in errore della segreteria: ' + JSON.stringify(g.stato.rete.slice(0, 5)));
    await chiudi(g);

    // ── 4. rappresentante ammesso, tecnico rifiutato dal database ──────
    for (const [u, nome, ammesso] of [[rap, 'rappresentante', true], [tec, 'tecnico', false]]) {
      const s = await apriSito(browser, url); sessioni.push(s);
      await login(s, u);
      const r = await s.page.evaluate(async () => {
        const x = await db.rpc('calcola_uscita', { p_km: 10, p_durata_min: 15 });
        return { esito: x.error ? x.error.code : x.data.diritto_uscita, puo: typeof puoDirittoUscita === 'function' && puoDirittoUscita() };
      });
      let bottone = null;
      if (ammesso) {
        await s.page.evaluate(async id => { await openClienteDetail(id); }, cli);
        await attendiQuiete(s.stato, 1000);
        bottone = await visibile(s, 'cli-det-uscita');
      }
      const ok = SENZA_SQL ? (r.esito !== 55 && !r.puo && !bottone)
        : (ammesso ? r.esito === 55 && r.puo && bottone : r.esito === '42501' && !r.puo);
      if (!ok) KO('4: ' + nome + ': ' + JSON.stringify({ r, bottone }));
      else righe.push('4. ' + nome + ' da console: calcola_uscita → ' + r.esito + (ammesso && !SENZA_SQL ? ', bottone nella scheda del cliente' : ', nessun bottone'));
      if (s.stato.erroriJs.length) KO('errori JavaScript di ' + nome + ': ' + s.stato.erroriJs.join(' | '));
      await chiudi(s);
    }
    if (impronta() !== impronta0) KO('voci, scheda o regole cambiate dal sito');
    else righe.push('   voci, scheda di lavoro e regole identiche (nessun prezzo scritto)');
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try { pulisci(); righe.push('pulizia: preventivo e scheda di prova tolti'); } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/114)' : ' (con sql/114)'));
})();
