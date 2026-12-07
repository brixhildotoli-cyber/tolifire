#!/usr/bin/env node
// sql/120 - F16.42: agenti, attribuzione del cliente e sconti sotto il minimo
// (js/143; agganci in js/09 scheda del cliente, js/18 scheda del preventivo,
// js/69 sconto del rappresentante).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>, con
// sql/94, 95 e 120).
//  1. titolare: scheda del cliente con «🤝 Venditore del cliente» e «✏️ Date»
//     (inizio a 6 mesi fa); preventivo fatto dall'ufficio: «🤝 Venditore e
//     provvigione» con il controllo al 10% (pavimento 84,43) e gli estintori
//     al 5% (pavimento 62,42); «🗺️ Zone in esclusiva» in Decisioni con la
//     proposta LU, «✅ Concedi».
//  2. rappresentante (390 px): scheda in sola lettura; sconto del 20% →
//     fermato come sempre → «🙋 Chiedi lo sconto al titolare» con la
//     provvigione riga per riga (13,00 oggi, 10,40 con lo sconto) e SENZA
//     parte sotto il pavimento né provvigione scalata (da lì si ricava il
//     pavimento) → richiesta (scalata 5,95 nel database); da console
//     decidere e proposte 42501, anteprima senza quei campi. Sconto dell'1%
//     su un altro preventivo: come prima.
//  3. titolare: ⚖️ Decisioni «Sconto sotto il minimo» (4,45 sotto il
//     pavimento, provvigione 10,40 → 5,95) → ✅ Approva con il motivo →
//     sblocco del margine; lo sblocco di sempre da console.
//  4. rappresentante: «🏷️ Sconti approvati da applicare» con la sua
//     provvigione 5,95 → «Applica lo sconto approvato» → 136,00, PDF rifatto,
//     riquadro della provvigione a 10,40 come l'anteprima.
//  5. segreteria (ruolo non ammesso): nessun riquadro; da console 42501;
//     tecnico dal database 42501.
// Con AGENTI_SENZA_SQL=1 (copia senza sql/120, dopo il ROLLBACK): niente
// riquadri, lo sconto del 20% resta solo fermato (nessuna finestra nuova),
// l'1% passa come prima, nessuna richiesta alle RPC nuove, nessun errore.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node agenti-attribuzione.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-agenti-attribuzione');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.42';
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
// fattura di prova emessa nel passato: trigger delle fatture spenti solo per quell'istruzione (supabase_admin)
function psqlAdmin(sql) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}


async function chiudi(s) { if (s.chiuso) return; s.chiuso = true; try { await s.contesto.close(); } catch (e) { /* già chiuso */ } }






async function chiudi(s) { if (s.chiuso) return; s.chiuso = true; try { await s.contesto.close(); } catch (e) { /* già chiuso */ } }

// ── Prova F16.42 ───────────────────────────────────────────────────────
const SENZA_SQL = CONF.AGENTI_SENZA_SQL === '1';
const SUFFISSO = String(Date.now()).slice(-6);
const RE_RPC_NUOVE = /\/rpc\/(attribuzione_cliente_scheda|imposta_attribuzione_cliente|provvigione_venditore_preventivo|anteprima_sconto_venditore|chiedi_sconto_venditore|decidi_sconto_venditore|richieste_sconto_venditore_elenco|proposte_esclusiva_zona|decidi_esclusiva_zona|revoca_esclusiva_zona)/;
const q = x => "'" + String(x).replace(/'/g, "''") + "'";
function contaRpc(s) {
  s.stato.rpcNuove = 0;
  s.page.on('request', r => { if (RE_RPC_NUOVE.test(r.url())) s.stato.rpcNuove++; });
}
async function apriCliente(s, cli) {
  await s.page.evaluate(cli => openClienteDetail(cli), cli);
  await attendiQuiete(s.stato, 1500);
  return s.page.evaluate(() => ({
    box: ge('cd-attribuzione-box') ? ge('cd-attribuzione-box').innerText : null,
    date: !!document.querySelector('#cd-attribuzione-box button[onclick*="apriDateAttribuzione"]')
  }));
}
async function apriPreventivo(s, id) {
  await s.page.evaluate(id => openPreventivoDetail(id), id);
  await attendiQuiete(s.stato, 1500);
  return s.page.evaluate(() => ge('pvd-provvigione-venditore') ? ge('pvd-provvigione-venditore').innerText.replace(/\u00a0/g, ' ') : null);
}
function creaPreventivo(cli, com, voci) {
  const p = psql(`insert into public.preventivi (cliente_id, commerciale_id, stato, totale_imponibile, iva_perc, note, data_emissione, inviato_a_rappresentante_il, preventivo_cliente_pdf_path, preventivo_cliente_pdf_nome, preventivo_cliente_pdf_generato_il)
    values (${q(cli)}, ${q(com)}, 'inviato_a_rappresentante', 170, 22, ${q(ETICHETTA)}, current_date, now() - interval '1 hour', 'x/cliente/vecchio.pdf', 'vecchio.pdf', now() - interval '1 hour') returning id`).split('\n')[0];
  psql(`insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
    values (${q(p)}, 'servizio', 'Controllo semestrale estintore prova F16.42 ${SUFFISSO}', 'pz', 10, 5, 9, 1),
           (${q(p)}, 'materiale', 'Estintore a polvere 6 kg prova F16.42 ${SUFFISSO}', 'pz', 2, 20, 40, 2)`);
  if (voci) {
    psql(`update public.preventivi_voci set prodotto_id = ${q(voci[0])} where preventivo_id = ${q(p)} and ordinamento = 1`);
    psql(`update public.preventivi_voci set prodotto_id = ${q(voci[1])} where preventivo_id = ${q(p)} and ordinamento = 2`);
  }
  return p;
}

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const con120 = psql("select count(*) from pg_class where oid = to_regclass('public.attribuzioni_cliente')") === '1';
  if (SENZA_SQL && con120) fermati('AGENTI_SENZA_SQL=1 ma sql/120 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con120) fermati('sql/120 non eseguito nel database di prova (o AGENTI_SENZA_SQL=1)');
  const con95 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'preventivi_voci' and column_name = 'prodotto_id'") === '1';
  const con94 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'prodotti_catalogo' and column_name = 'tipo_provvigione'") === '1';
  if (!con94 || !con95) fermati('servono sql/94 e sql/95 nel database di prova');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo,capo_rappresentanti&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r && !u.capo_rappresentanti).sort((x, y) => String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), rap = primo('rappresentante'), com = primo('commerciale'), seg = primo('segreteria'), tec = primo('tecnico');
  const pA = psql(`insert into public.prodotti_catalogo (codice, articolo, um, listino_base, categoria, foglio, attivo, tipo_provvigione) values ('PRV1642A-${SUFFISSO}', 'Controllo semestrale estintore prova F16.42 ${SUFFISSO}', 'NR', 10, 'PROVA F16.42', 'Prova F16.42', true, 'manutenzione') returning id`).split('\n')[0];
  const pB = psql(`insert into public.prodotti_catalogo (codice, articolo, um, listino_base, categoria, foglio, attivo, tipo_provvigione) values ('PRV1642B-${SUFFISSO}', 'Estintore a polvere 6 kg prova F16.42 ${SUFFISSO}', 'NR', 40, 'PROVA F16.42', 'Prova F16.42', true, 'fornitura_lavori') returning id`).split('\n')[0];
  const cli = psql(`insert into public.clienti (ragione_sociale, rappresentante_id, citta, provincia) values ('PROVA F16.42 cliente agente ${SUFFISSO}', ${q(rap.id)}, 'Pisa', 'PI') returning id`).split('\n')[0];
  const cliLu = psql(`insert into public.clienti (ragione_sociale, rappresentante_id, citta, provincia) values ('PROVA F16.42 cliente Lucca ${SUFFISSO}', ${q(rap.id)}, 'Lucca', 'LU') returning id`).split('\n')[0];
  const prev = creaPreventivo(cli, com.id, [pA, pB]);
  const prev2 = creaPreventivo(cli, com.id, [pA, pB]);
  const prev3 = creaPreventivo(cli, com.id, [pA, pB]);
  if (!SENZA_SQL) {
    // il rappresentante ha un mandato di oltre un anno e una fattura in LU (proposta di esclusiva)
    psql(`update public.attribuzioni_cliente set dal = current_date - 430 where cliente_id = ${q(cliLu)}`);
    psqlAdmin(`set session_replication_role = replica; insert into public.fatture (cliente_id, numero, anno, progressivo, data_emissione, imponibile, totale_imponibile, stato, stato_pagamento, data_pagamento, tipo_documento, origine, split_payment)
          values (${q(cliLu)}, 'PRV1642/${SUFFISSO}', extract(year from current_date)::int, 99${SUFFISSO}, current_date - 60, 900000, 900000, 'emessa', 'pagata', current_date - 40, 'fattura', 'vendita', false)`);
  }
  const voce = n => psql(`select id from public.preventivi_voci where preventivo_id = ${q(prev)} and ordinamento = ${n}`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  // già oggi: la scheda di un preventivo senza progetto tecnico chiede gli allegati con id "null" (non di questa prova)
  const giaOggi = x => x.dove === '/progetti_tecnici_allegati' && /uuid: "null"/.test(String(x.msg));
  const rifiutiAttesi = x => giaOggi(x) || /42501|403/.test(String(x.status)) || /42501/.test(String(x.msg)) || /rpc\/(applica_sconto_preventivo_voci|decidi_sconto_venditore|proposte_esclusiva_zona|attribuzione_cliente_scheda)/.test(x.dove);
  try {
    // ── 1. titolare ──────────────────────────────────────────────────────
    const t = await apriSito(browser, url); sessioni.push(t); contaRpc(t);
    await login(t, tit);
    const pronto = await t.page.evaluate(() => agentiPronti());
    if (pronto !== !SENZA_SQL) KO('1: agentiPronti() = ' + pronto);
    let sc = await apriCliente(t, cli);
    if (SENZA_SQL) {
      if (sc.box !== null) KO('1: senza sql/120 riquadro nella scheda del cliente');
      else righe.push('1. titolare senza sql/120: scheda del cliente come prima (nessun riquadro)');
    } else {
      if (!sc.box || !/Venditore del cliente/.test(sc.box) || !sc.date || !/in corso/.test(sc.box)) KO('1: riquadro del titolare: ' + sc.box);
      else righe.push('1. titolare, scheda del cliente: "' + sc.box.replace(/\s+/g, ' ').slice(0, 200) + '"');
      const id = psql(`select id from public.attribuzioni_cliente where cliente_id = ${q(cli)} and al is null`);
      await t.page.evaluate(id => apriDateAttribuzione(id), id);
      const seiMesi = psql("select (current_date - interval '6 months')::date::text");
      await t.page.evaluate(d => { ge('agd-dal').value = d; ge('agd-note').value = 'Mandato firmato (prova F16.42)'; }, seiMesi);
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-date.png') });
      await t.page.evaluate(() => salvaDateAttribuzione());
      await attendiQuiete(t.stato, 1200);
      const dal = psql(`select dal from public.attribuzioni_cliente where id = ${q(id)}`);
      const rapDopo = psql(`select rappresentante_id from public.clienti where id = ${q(cli)}`);
      if (dal !== seiMesi || rapDopo !== rap.id) KO('1: date del venditore: ' + dal + ' / venditore ' + rapDopo);
      else righe.push('   «✏️ Date»: cliente del venditore dal ' + seiMesi + ' (6 mesi fa); venditore sul cliente invariato');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-scheda.png'), fullPage: true });
    }
    const pv = await apriPreventivo(t, prev);
    if (SENZA_SQL) {
      if (pv) KO('1: senza sql/120 riquadro della provvigione: ' + pv);
      else righe.push('   scheda del preventivo come prima (nessun riquadro)');
    } else {
      const ok = pv && /Preventivo fatto dall'ufficio/.test(pv) && /manutenzione · 10% di 90,00 € = 9,00 €/.test(pv) && /pavimento della riga 84,43 €/.test(pv)
        && /straordinario \/ fornitura · 5% di 80,00 € = 4,00 €/.test(pv) && /pavimento della riga 62,42 €/.test(pv);
      if (!ok) KO('1: provvigione per riga: ' + pv);
      else righe.push('   preventivo fatto dall\'ufficio, cliente dell\'agente da 6 mesi: controllo 10% (pavimento 84,43), estintori 5% (pavimento 62,42), provvigione 13,00');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-preventivo.png'), fullPage: true });
      // zone in esclusiva (fonte in Decisioni)
      await t.page.evaluate(() => gotoPage('decisioni'));
      await attendiQuiete(t.stato, 2500);
      await t.page.waitForFunction(() => !/Controllo cosa aspetta/.test((ge('dec-elenco') || {}).innerText || ''), { timeout: 30000 });
      const iz = await t.page.evaluate(() => DECISIONI.righe.findIndex(r => r.genere === 'fonte' && r.f.id === 'esclusiva-zona'));
      if (iz === -1) KO('1: fonte delle zone non in Decisioni');
      else {
        await t.page.evaluate(i => vaiRigaDecisioni(i), iz);
        await attendiQuiete(t.stato, 1500);
        const z = await t.page.evaluate(id => ({ testo: ge('agz-elenco').innerText, i: (AGENTI.zone.proposte || []).findIndex(p => p.venditore_id === id && p.zona === 'LU') }), rap.id);
        if (z.i === -1) KO('1: proposta LU assente: ' + z.testo.slice(0, 300));
        else {
          righe.push('   ⚖️ Decisioni «🗺️ Zone in esclusiva»: "' + z.testo.split('\n').slice(0, 2).join(' ').slice(0, 200) + '"');
          await t.page.evaluate(i => apriDecisioneZona(i, true), z.i);
          await t.page.type('#agz-motivo', 'Primo anno ottimo (prova F16.42)');
          await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-zone.png') });
          await t.page.evaluate(() => confermaDecisioneZona());
          await attendiQuiete(t.stato, 1500);
          const zDb = psql(`select count(*) from public.zone_esclusive where zona = 'LU' and stato = 'concessa' and venditore_id = ${q(rap.id)}`);
          if (zDb !== '1') KO('1: esclusiva non concessa: ' + zDb);
          else righe.push('   «✅ Concedi l\'esclusiva» con il motivo: zona LU al rappresentante (nessun cliente spostato)');
        }
        await t.page.evaluate(() => closeM('m-ag-zone'));
      }
    }
    if (t.stato.erroriJs.length) KO('errori JavaScript del titolare: ' + t.stato.erroriJs.join(' | '));
    const reteT = t.stato.rete.filter(x => !giaOggi(x));
    if (reteT.length) KO('richieste in errore del titolare: ' + JSON.stringify(reteT.slice(0, 5)));
    if (SENZA_SQL && t.stato.rpcNuove) KO('1: senza sql/120 ' + t.stato.rpcNuove + ' richieste alle RPC nuove');
    await chiudi(t);

    // ── 2. rappresentante a 390 px ───────────────────────────────────────
    const r = await apriSito(browser, url); sessioni.push(r); contaRpc(r);
    await r.page.setViewport({ width: 390, height: 844 });
    await login(r, rap);
    sc = await apriCliente(r, cli);
    if (SENZA_SQL ? sc.box !== null : (!sc.box || sc.date || !/in corso/.test(sc.box))) KO('2: riquadro del rappresentante: ' + JSON.stringify(sc));
    else righe.push(SENZA_SQL ? '2. rappresentante senza sql/120: scheda come prima' : '2. rappresentante (390 px): scheda in sola lettura (nessun «✏️ Date»)');
    await r.page.evaluate(async () => { gotoPage('preventivi-rapp'); await loadPreventiviRappresentante(); });
    await attendiQuiete(r.stato, 1500);
    // sconto dell'1% su un altro preventivo: come prima
    await r.page.evaluate(id => apriScontoRappresentante(id), prev3);
    await attendiQuiete(r.stato, 1000);
    await r.page.type('#scr-perc', '1');
    await r.page.evaluate(() => salvaScontoRappresentante());
    await attendiQuiete(r.stato, 3000);
    const s3 = psql(`select coalesce(sconto_perc, 0) || '|' || totale_imponibile || '|' || (preventivo_cliente_pdf_generato_il >= sconto_il) from public.preventivi where id = ${q(prev3)}`);
    if (!/^1(\.0+)?\|168\.30\|true$/.test(s3)) KO('2: sconto dell\'1% come prima: ' + s3);
    else righe.push('   sconto dell\'1% (sopra il minimo): 170,00 → 168,30, PDF rifatto, come prima');
    // sconto del 20%: fermato come sempre
    await r.page.evaluate(id => apriScontoRappresentante(id), prev);
    await attendiQuiete(r.stato, 1000);
    await r.page.type('#scr-perc', '20');
    await r.page.type('#scr-motivo', 'Cliente conteso con un concorrente');
    await r.page.evaluate(() => salvaScontoRappresentante());
    await attendiQuiete(r.stato, 2000);
    const fermo = psql(`select totale_imponibile || '|' || (margine_sblocco_fino_a is null) from public.preventivi where id = ${q(prev)}`);
    const fin = await r.page.evaluate(() => ({ ags: !!(ge('m-ag-sconto') && ge('m-ag-sconto').classList.contains('on')), testo: ge('ags-testo') ? ge('ags-testo').innerText : '' }));
    if (!/^170(\.00)?\|true$/.test(fermo)) KO('2: lo sconto del 20% non è stato fermato: ' + fermo);
    if (SENZA_SQL) {
      if (fin.ags) KO('2: senza sql/120 si apre la richiesta al titolare');
      else righe.push('   sconto del 20%: fermato come prima (messaggio del database), nessuna finestra nuova');
    } else {
      if (!fin.ags || !/136,00/.test(fin.testo) || !/13,00/.test(fin.testo) || !/10,40/.test(fin.testo) || !/decide il titolare/.test(fin.testo)
          || /4,45|5,95|140,45/.test(fin.testo)) KO('2: finestra della richiesta: ' + JSON.stringify(fin));
      else righe.push('   sconto del 20%: fermato come sempre → «🙋 Chiedi lo sconto al titolare»: "' + fin.testo.replace(/\s+/g, ' ').slice(0, 260) + '"');
      await r.page.screenshot({ path: path.join(CARTELLA_OUT, '2-rappresentante-richiesta-390.png'), fullPage: true });
      await r.page.evaluate(() => mandaRichiestaScontoVenditore());
      await attendiQuiete(r.stato, 1500);
      const req = psql(`select stato || '|' || provvigione_scalata from public.richieste_sconto_venditore where preventivo_id = ${q(prev)}`);
      if (req !== 'in_attesa|5.95') KO('2: richiesta nel database: ' + req);
      else righe.push('   «🙋 Manda la richiesta al titolare»: richiesta in attesa, provvigione scalata 5,95 (solo nel database e al titolare)');
      await r.page.evaluate(async () => { gotoPage('preventivi-rapp'); await loadPreventiviRappresentante(); });
      await attendiQuiete(r.stato, 1500);
      const card = await r.page.evaluate(id => { const e = document.querySelector('.sconto-rapp[data-preventivo="' + id + '"] .ag-richiesta'); return e ? e.innerText : ''; }, prev);
      if (!/in attesa/.test(card)) KO('2: scheda di «I miei preventivi» senza lo stato: ' + card);
      else righe.push('   «I miei preventivi»: "' + card.replace(/\s+/g, ' ') + '"');
      const larga = await r.page.evaluate(() => document.documentElement.scrollWidth);
      if (larga > 392) KO('2: a 390 px la pagina scorre in orizzontale (' + larga + ')');
      const cons = await r.page.evaluate(async (id, prev) => {
        const d = await db.rpc('decidi_sconto_venditore', { p_id: id, p_approva: true, p_motivo: 'da console' });
        const z = await db.rpc('proposte_esclusiva_zona');
        const t = await db.from('richieste_sconto_venditore').select('id');
        const an = await db.rpc('anteprima_sconto_venditore', { p_preventivo: prev, p_sconto: 20, p_sconti_voci: null });
        const el = await db.rpc('richieste_sconto_venditore_elenco', { p_preventivo: prev });
        const av = await db.from('avvisi').select('id').eq('tipo', 'decisione_sconto_venditore');
        const nascosti = ['pavimento', 'sotto_pavimento', 'provvigione_scalata', 'margine_dopo_perc', 'sblocco_proposto', 'base'];
        const visti = []
          .concat(an.data ? nascosti.filter(k => k in an.data) : ['anteprima: ' + (an.error && an.error.message)])
          .concat((el.data || []).flatMap(x => nascosti.filter(k => k in x)));
        return { decidi: d.error ? d.error.code : 'deciso', zone: z.error ? z.error.code : 'letto', tabella: t.error ? t.error.code : (t.data || []).length + ' righe',
                 campi: visti.join(',') || 'nessuno', avvisi: av.error ? av.error.code : (av.data || []).length + ' righe',
                 dopo: an.data ? an.data.provvigione_dopo : null };
      }, psql(`select id from public.richieste_sconto_venditore where preventivo_id = ${q(prev)}`), prev);
      if (cons.decidi !== '42501' || cons.zone !== '42501' || cons.tabella !== '0 righe' || cons.campi !== 'nessuno' || cons.avvisi !== '0 righe' || Number(cons.dopo) !== 10.4) KO('2: console del rappresentante: ' + JSON.stringify(cons));
      else righe.push('   console: decidere ' + cons.decidi + ', zone ' + cons.zone + ', tabella delle richieste ' + cons.tabella + ', decisione del titolare ' + cons.avvisi
        + '; anteprima ed elenco senza pavimento, parte sotto, scalata, margine (campi trovati: ' + cons.campi + '), provvigione con lo sconto ' + cons.dopo);
    }
    if (r.stato.erroriJs.length) KO('errori JavaScript del rappresentante: ' + r.stato.erroriJs.join(' | '));
    const reteR = r.stato.rete.filter(x => !rifiutiAttesi(x));
    if (reteR.length) KO('richieste in errore del rappresentante: ' + JSON.stringify(reteR.slice(0, 5)));
    if (SENZA_SQL && r.stato.rpcNuove) KO('2: senza sql/120 richieste alle RPC nuove');
    await chiudi(r);

    // ── 3. titolare: decisione e sblocco di sempre ─────────────────────────
    const t2 = await apriSito(browser, url); sessioni.push(t2); contaRpc(t2);
    await login(t2, tit);
    if (!SENZA_SQL) {
      await t2.page.evaluate(() => gotoPage('decisioni'));
      await attendiQuiete(t2.stato, 2500);
      await t2.page.waitForFunction(() => !/Controllo cosa aspetta/.test((ge('dec-elenco') || {}).innerText || ''), { timeout: 30000 });
      const d = await t2.page.evaluate(() => { const x = DECISIONI.righe.find(r => r.genere === 'decisione' && r.a.tipo === 'decisione_sconto_venditore' && /F16\.42/.test(r.a.testo)); return x ? { id: x.a.id, testo: x.a.testo } : null; });
      if (!d) KO('3: decisione dello sconto non in Decisioni');
      else {
        righe.push('3. titolare, ⚖️ Decisioni: "' + d.testo.slice(0, 320) + '"');
        if (!/4,45 € sotto il pavimento/.test(d.testo) || !/Provvigione da 10,40 a 5,95/.test(d.testo)) KO('3: numeri della decisione: ' + d.testo);
        await t2.page.screenshot({ path: path.join(CARTELLA_OUT, '3-titolare-decisioni.png'), fullPage: true });
        await t2.page.evaluate(id => apriDecisione(id, 'approva'), d.id);
        await t2.page.type('#dec-m-motivo', 'Cliente strategico (prova F16.42)');
        await t2.page.evaluate(() => confermaDecisione('approva'));
        await attendiQuiete(t2.stato, 2000);
        const ap = psql(`select r.stato || '|' || (p.margine_sblocco_fino_a < 29) || '|' || p.margine_sblocco_motivo from public.richieste_sconto_venditore r join public.preventivi p on p.id = r.preventivo_id where r.preventivo_id = ${q(prev)}`);
        if (!/^approvata\|true\|Sconto del venditore approvato: Cliente strategico/.test(ap)) KO('3: approvazione: ' + ap);
        else righe.push('   «✅ Approva» con il motivo: richiesta approvata, sblocco del margine scritto come sempre ("' + ap.split('|')[2] + '")');
      }
    }
    // sblocco di sempre (sql/92) su un altro preventivo, da console
    const sb = await t2.page.evaluate(async id => {
      const x = await db.rpc('sblocca_margine_preventivo', { p_preventivo: id, p_fino_a: 20, p_motivo: 'Prova dello sblocco di sempre' });
      return x.error ? x.error.code + ' ' + x.error.message : 'sbloccato';
    }, prev2);
    const sbDb = psql(`select margine_sblocco_fino_a from public.preventivi where id = ${q(prev2)}`);
    if (sb !== 'sbloccato' || Number(sbDb) !== 20) KO('3: sblocco di sempre: ' + sb + ' / ' + sbDb);
    else righe.push((SENZA_SQL ? '3. titolare' : '   titolare') + ': sblocca_margine_preventivo di sempre fino al 20% → scritto');
    if (t2.stato.erroriJs.length) KO('errori JavaScript del titolare (3): ' + t2.stato.erroriJs.join(' | '));
    if (t2.stato.rete.length) KO('richieste in errore del titolare (3): ' + JSON.stringify(t2.stato.rete.slice(0, 5)));
    if (SENZA_SQL && t2.stato.rpcNuove) KO('3: senza sql/120 richieste alle RPC nuove');
    await chiudi(t2);

    // ── 4. rappresentante: applica lo sconto approvato ───────────────────────
    if (!SENZA_SQL) {
      const r2 = await apriSito(browser, url); sessioni.push(r2);
      await r2.page.setViewport({ width: 390, height: 844 });
      await login(r2, rap);
      const n = await r2.page.evaluate(async () => { const f = FONTI_TOCCA_A_ME.find(x => x.id === 'sconti-approvati'); return f ? f.conta() : 'manca'; });
      if (Number(n) < 1) KO('4: fonte degli sconti approvati: ' + n);
      await r2.page.evaluate(() => apriRichiesteScontoVenditore());
      await attendiQuiete(r2.stato, 1500);
      const el = await r2.page.evaluate(() => ge('agr-elenco').innerText);
      righe.push('4. rappresentante, Cosa tocca a me «🏷️ Sconti approvati da applicare» (' + n + '): "' + el.replace(/\s+/g, ' ').slice(0, 200) + '"');
      if (!/la tua provvigione 5,95/.test(el.replace(/\u00a0/g, ' ')) || /4,45/.test(el)) KO('4: dopo l\'approvazione il rappresentante deve vedere la sua provvigione 5,95 (e non la parte sotto il pavimento): ' + el);
      await r2.page.screenshot({ path: path.join(CARTELLA_OUT, '4-rappresentante-approvati-390.png') });
      const idReq = psql(`select id from public.richieste_sconto_venditore where preventivo_id = ${q(prev)}`);
      await r2.page.evaluate(id => applicaScontoApprovato(id), idReq);
      await attendiQuiete(r2.stato, 3000);
      const fine = psql(`select totale_imponibile || '|' || (preventivo_cliente_pdf_generato_il >= sconto_il) from public.preventivi where id = ${q(prev)}`);
      if (fine !== '136.00|true') KO('4: sconto approvato applicato: ' + fine);
      else righe.push('   «🏷️ Applica lo sconto approvato»: preventivo a 136,00 € + IVA, PDF per il cliente rifatto');
      const box = await r2.page.evaluate(async id => { const x = await db.rpc('provvigione_venditore_preventivo', { p_preventivo: id }); return x.error ? x.error.message : x.data.provvigione; }, prev);
      if (Number(box) !== 10.4) KO('4: il riquadro «🤝 Venditore e provvigione» non coincide con l\'anteprima (10,40): ' + box);
      else righe.push('   riquadro «🤝 Venditore e provvigione» dopo lo sconto: provvigione 10,40, come l\'anteprima');
      const n2 = await r2.page.evaluate(async () => FONTI_TOCCA_A_ME.find(x => x.id === 'sconti-approvati').conta());
      if (Number(n2) !== 0) KO('4: dopo l\'applicazione la fonte conta ' + n2);
      if (r2.stato.erroriJs.length) KO('errori JavaScript del rappresentante (4): ' + r2.stato.erroriJs.join(' | '));
      if (r2.stato.rete.length) KO('richieste in errore del rappresentante (4): ' + JSON.stringify(r2.stato.rete.slice(0, 5)));
      await chiudi(r2);
    }

    // ── 5. segreteria e tecnico: ruoli non ammessi ─────────────────────────
    const g = await apriSito(browser, url); sessioni.push(g); contaRpc(g);
    await login(g, seg);
    sc = await apriCliente(g, cli);
    if (sc.box !== null) KO('5: riquadro per la segreteria');
    if (!SENZA_SQL) {
      const cons = await g.page.evaluate(async (cli, prev) => {
        const a = await db.rpc('attribuzione_cliente_scheda', { p_cliente: cli });
        const p = await db.rpc('provvigione_venditore_preventivo', { p_preventivo: prev });
        const t = await db.from('attribuzioni_cliente').select('id');
        return { scheda: a.error ? a.error.code : 'letto', provvigione: p.error ? p.error.code : 'letto', tabella: t.error ? t.error.code : (t.data || []).length + ' righe' };
      }, cli, prev);
      if (cons.scheda !== '42501' || cons.provvigione !== '42501' || cons.tabella !== '0 righe') KO('5: console della segreteria: ' + JSON.stringify(cons));
      else righe.push('5. segreteria: nessun riquadro; console scheda ' + cons.scheda + ', provvigione ' + cons.provvigione + ', tabella ' + cons.tabella);
      const tk = await rest('/rpc/proposte_esclusiva_zona', tokenDi(tec), { metodo: 'POST', corpo: {} }).then(() => 'letto').catch(e => e.message);
      if (!/42501|403/.test(tk)) KO('5: tecnico: ' + tk);
      else righe.push('   tecnico dal database: ' + tk.slice(0, 110));
    } else righe.push('5. segreteria senza sql/120: nessun riquadro');
    if (g.stato.erroriJs.length) KO('errori JavaScript della segreteria: ' + g.stato.erroriJs.join(' | '));
    const reteG = g.stato.rete.filter(x => !rifiutiAttesi(x));
    if (reteG.length) KO('richieste in errore della segreteria: ' + JSON.stringify(reteG.slice(0, 5)));
    if (SENZA_SQL && g.stato.rpcNuove) KO('5: senza sql/120 richieste alle RPC nuove');
    await chiudi(g);
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      const clienti = psql(`select string_agg(quote_literal(id::text), ',') from public.clienti where ragione_sociale like 'PROVA F16.42 % ${SUFFISSO}'`);
      if (clienti) {
        psqlAdmin(`set session_replication_role = replica; delete from public.fatture where cliente_id::text in (${clienti})`);
        psql(`delete from public.avvisi where rif_tabella in ('preventivi', 'richieste_sconto_venditore') and (rif_id in (select id::text from public.preventivi where cliente_id::text in (${clienti}))${con120 ? ` or rif_id in (select id::text from public.richieste_sconto_venditore where cliente_id::text in (${clienti}))` : ''})`);
        psql(`delete from public.preventivi where cliente_id::text in (${clienti})`);
        if (con120) psql(`delete from public.zone_esclusive where zona = 'LU' and motivo like '%prova F16.42%'`);
        psql(`delete from public.clienti where id::text in (${clienti})`);
      }
      psql(`delete from public.prodotti_catalogo where codice in ('PRV1642A-${SUFFISSO}', 'PRV1642B-${SUFFISSO}')`);
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/120)' : ' (con sql/120)'));
  process.exit(0);
})();
