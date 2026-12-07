#!/usr/bin/env node
// sql/119 - F16.41: prezzi bloccati del contratto, adeguamento con lettera e
// appalto pubblico (js/142; agganci in js/39 scheda del cliente e js/42 DDT).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>, con
// sql/94, 96, 118 e 119).
//  1. titolare: in ⚖️ Decisioni la fonte «🔒 Prezzi bloccati» con la voce
//     bloccata il cui costo è salito del 10% (margine 28,89% sotto il 29%,
//     proposta 198,00); segna la clausola nella scheda («✏️ Clausola e
//     durata»); sceglie «Adeguamento» dalla decorrenza minima (oggi + 30) →
//     riga nuova e lettera PDF scaricata; sull'appalto pubblico solo
//     «Assorbi» o «Revisione del bando», sceglie «Assorbi fino al 31/12» →
//     la voce esce dal controllo; DDT: prezzo di oggi 180 e riga «🔒».
//  2. segreteria: «📄 Lettere di adeguamento» → «Genera la lettera» (PDF e
//     data nel database); scheda con la lettera generata; da console
//     controllo e decisione rifiutati (42501).
//  3. rappresentante (390 px): riquadro in sola lettura senza costi; da
//     console controllo rifiutato, tabella vuota, cliente non suo 42501.
//  4. capo tecnico (ruolo non ammesso): nessun riquadro; da console 42501;
//     tecnico dal database 42501.
// Con PREZZI_SENZA_SQL=1 (copia senza sql/119, o dopo il ROLLBACK): niente
// riquadro né fonte, nessuna richiesta alle RPC nuove, nessun errore.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node prezzi-bloccati.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-prezzi-bloccati');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.41';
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






// ── Prova F16.41 ───────────────────────────────────────────────────────
const SENZA_SQL = CONF.PREZZI_SENZA_SQL === '1';
const SUFFISSO = String(Date.now()).slice(-6);
const COD_A = 'PRV1641A-' + SUFFISSO, COD_C = 'PRV1641C-' + SUFFISSO;
const RE_RPC_NUOVE = /\/rpc\/(prezzi_bloccati_cliente|controllo_prezzi_contratto|decidi_prezzo_contratto|imposta_prezzi_bloccati|lettere_adeguamento|segna_lettera_adeguamento)/;
const oggiISO = () => psql("select current_date");
const piuGiorni = n => psql(`select (current_date + ${Number(n)})::text`);

async function apriPeriodicita(s, cli) {
  await s.page.evaluate(cli => apriContrattoCliente(cli), cli);
  await attendiQuiete(s.stato, 1200);
  await s.page.waitForFunction(() => ge('perio-contratto-extra') && !/Caricamento/.test(ge('cd-perio-content').innerText), { timeout: 20000 });
  await attendiQuiete(s.stato, 800);
  return s.page.evaluate(() => ({
    box: ge('perio-prezzi-bloccati-box') ? ge('perio-prezzi-bloccati-box').innerText : null,
    bottoneImp: !!document.querySelector('#perio-prezzi-bloccati-box button[onclick*="apriImpostazioniPrezziBloccati"]'),
    testo: ge('perio-contratto-extra').innerText
  }));
}
function contaRpc(s) {
  s.stato.rpcNuove = 0;
  s.page.on('request', r => { if (RE_RPC_NUOVE.test(r.url())) s.stato.rpcNuove++; });
}
function svuotaDownload() {
  const d = path.join(CARTELLA_OUT, 'download');
  if (fs.existsSync(d)) fs.readdirSync(d).filter(f => /Adeguamento_prezzi/.test(f)).forEach(f => fs.unlinkSync(path.join(d, f)));
}
function scaricati() {
  const d = path.join(CARTELLA_OUT, 'download');
  return fs.existsSync(d) ? fs.readdirSync(d).filter(f => /\.pdf$/i.test(f)) : [];
}
async function aspettaPdf(prima, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 15000)) {
    const nuovi = scaricati().filter(f => !prima.includes(f) && /Adeguamento_prezzi/.test(f));
    if (nuovi.length) return nuovi[0];
    await attendi(300);
  }
  return null;
}

// Cliente con contratto e preventivo (una voce collegata al prodotto)
function creaContratto(nome, rap, tipo, fine, prodotto, articolo, costo, prezzo) {
  const cli = psql(`insert into public.clienti (ragione_sociale, rappresentante_id, indirizzo, cap, citta, provincia) values ('${nome} ${SUFFISSO}', ${rap ? "'" + rap + "'" : 'null'}, 'Via di Prova 1', '56100', 'Pisa', 'PI') returning id`).split('\n')[0];
  const prev = psql(`insert into public.preventivi (cliente_id, stato, data_emissione) values ('${cli}', 'bozza', current_date - 45) returning id`).split('\n')[0];
  psql(`insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
        values ('${prev}', 'materiale', '${articolo}', 'pz', 1, ${costo}, ${prezzo}, 1), ('${prev}', 'servizio', 'Controllo semestrale (prova F16.41)', 'pz', 4, 0, 9.5, 2)`);
  psql(`insert into public.clienti_periodicita (cliente_id, data_inizio_contratto, data_fine_contratto, preventivo_id, tipo_contratto)
        values ('${cli}', current_date - 40, ${fine}, '${prev}', '${tipo}')`);
  return cli;
}

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const con119 = psql("select count(*) from pg_class where oid = to_regclass('public.prezzi_contratto')") === '1';
  const con118 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'clienti_periodicita' and column_name = 'tipo_contratto'") === '1';
  if (SENZA_SQL && con119) fermati('PREZZI_SENZA_SQL=1 ma sql/119 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con119) fermati('sql/119 non eseguito nel database di prova (o PREZZI_SENZA_SQL=1)');
  if (!con118) fermati('serve sql/118 (tipo di contratto) nel database di prova');
  const artA = 'Estintore a polvere 6 kg prova F16.41 ' + SUFFISSO, artC = 'Porta REI 120 prova F16.41 ' + SUFFISSO;
  const pA = psql(`insert into public.prodotti_catalogo (codice, articolo, um, listino_base, categoria, foglio, attivo, costo_ultimo) values ('${COD_A}', '${artA}', 'NR', 100, 'PROVA F16.41', 'Prova F16.41', true, 100) returning id`).split('\n')[0];
  const pC = psql(`insert into public.prodotti_catalogo (codice, articolo, um, listino_base, categoria, foglio, attivo, costo_ultimo) values ('${COD_C}', '${artC}', 'NR', 100, 'PROVA F16.41', 'Prova F16.41', true, 100) returning id`).split('\n')[0];

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), seg = primo('segreteria'), rap = primo('rappresentante'), ct = primo('capo_tecnico'), tec = primo('tecnico');
  const cli = creaContratto('PROVA F16.41 contratto', rap.id, 'manutenzione', 'current_date + 300', pA, artA, 100, 180);
  const cPa = creaContratto('PROVA F16.41 appalto pubblico', rap.id, 'appalto_pubblico', 'current_date + 700', pC, artC, 100, 180);
  const cAltro = creaContratto('PROVA F16.41 cliente non suo', null, 'manutenzione', 'current_date + 300', pA, 'Voce qualsiasi', 10, 20);
  // il costo sale del 10% (dopo il collegamento: il riferimento resta 100)
  psql(`update public.prodotti_catalogo set costo_ultimo = 110 where id in ('${pA}', '${pC}')`);
  const prima119 = SENZA_SQL ? null : psql(`select count(*) from public.prezzi_contratto where cliente_id in ('${cli}', '${cPa}', '${cAltro}')`);
  if (!SENZA_SQL && prima119 !== '6') KO('0: righe create al collegamento: ' + prima119 + ' (attese 6)');
  else if (!SENZA_SQL) righe.push('0. collegamento del preventivo: 6 righe in prezzi_contratto (2 voci per 3 contratti), prezzo 180 bloccato');
  const voceA = psql(`select id from public.preventivi_voci where descrizione = '${artA}'`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const consoleRifiuti = x => /42501|403/.test(String(x.status)) || /rpc\/(controllo_prezzi_contratto|decidi_prezzo_contratto|prezzi_bloccati_cliente)/.test(x.dove) || /prezzi_contratto/.test(x.dove);
  try {
    // ── 1. titolare ──────────────────────────────────────────────────────
    const t = await apriSito(browser, url); sessioni.push(t); contaRpc(t);
    await login(t, tit);
    const pronto = await t.page.evaluate(() => prezziBloccatiPronti());
    if (pronto !== !SENZA_SQL) KO('1: prezziBloccatiPronti() = ' + pronto);
    await t.page.evaluate(() => gotoPage('decisioni'));
    await attendiQuiete(t.stato, 2500);
    await t.page.waitForFunction(() => !/Controllo cosa aspetta/.test((ge('dec-elenco') || {}).innerText || ''), { timeout: 30000 });
    const dec = await t.page.evaluate(() => ({ testo: ge('dec-elenco').innerText, i: DECISIONI.righe.findIndex(r => r.genere === 'fonte' && r.f.id === 'prezzi-bloccati-controllo') }));
    if (SENZA_SQL) {
      if (dec.i !== -1 || /Prezzi bloccati/.test(dec.testo)) KO('1: senza sql/119 la fonte compare in Decisioni');
      else righe.push('1. titolare senza sql/119: Decisioni senza la riga dei prezzi bloccati');
      let p = await apriPeriodicita(t, cli);
      if (p.box !== null || /Prezzi bloccati/.test(p.testo)) KO('1: senza sql/119 riquadro nella scheda');
      else righe.push('   scheda Periodicità come prima (nessun riquadro)');
    } else {
      if (dec.i === -1) KO('1: fonte dei prezzi bloccati non in Decisioni: ' + dec.testo.slice(0, 300));
      else righe.push('1. titolare, ⚖️ Decisioni: "' + (dec.testo.match(/Prezzi bloccati[^\n]*/) || [''])[0] + '"');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-decisioni.png'), fullPage: true });
      await t.page.evaluate(i => vaiRigaDecisioni(i), dec.i);
      await attendiQuiete(t.stato, 1500);
      let lista = await t.page.evaluate(() => ({ testo: ge('pbc-elenco').innerText, righe: (PREZZI_BLOCCATI.controllo.righe || []).map(r => ({ cliente: r.cliente, margine: r.margine_perc, proposto: r.prezzo_proposto, scelte: r.scelte, dal: r.decorrenza_adeguamento })) }));
      const rA = lista.righe.find(r => /PROVA F16.41 contratto/.test(r.cliente));
      const rP = lista.righe.find(r => /appalto pubblico/.test(r.cliente));
      if (!rA || Number(rA.margine) !== 28.89 || Number(rA.proposto) !== 198 || rA.scelte.join() !== 'adeguamento,assorbi,non_rinnovare') KO('1: voce del contratto nel controllo: ' + JSON.stringify(rA));
      else righe.push('   «Apri ›»: voce con costo +10%, margine 28,89% sotto il 29%, prezzo proposto 198,00, scelte Adeguamento / Assorbi / Non rinnovare');
      if (!rP || rP.scelte.join() !== 'assorbi,revisione_bando') KO('1: appalto pubblico nel controllo: ' + JSON.stringify(rP));
      else righe.push('   appalto pubblico: solo Assorbi / Revisione prezzi del bando');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-controllo.png'), fullPage: true });
      // senza clausola la decorrenza minima è dopo la fine del blocco
      if (rA && rA.dal !== piuGiorni(301)) KO('1: decorrenza senza clausola: ' + rA.dal);
      await t.page.evaluate(() => closeM('m-pb-controllo'));
      // clausola dalla scheda
      let p = await apriPeriodicita(t, cli);
      if (!p.box || !/Clausola di adeguamento: no/.test(p.box) || !p.bottoneImp || !/margine dopo la provvigione 28,89%/.test(p.box)) KO('1: riquadro del titolare: ' + JSON.stringify(p.box));
      else righe.push('   scheda: "' + p.box.replace(/\s+/g, ' ').slice(0, 230) + '"');
      await t.page.evaluate(() => apriImpostazioniPrezziBloccati());
      await t.page.evaluate(() => { ge('pbi-clausola').checked = true; });
      await t.page.evaluate(() => salvaImpostazioniPrezziBloccati());
      await attendiQuiete(t.stato, 1500);
      p = await apriPeriodicita(t, cli);
      if (!/Clausola di adeguamento: sì/.test(p.box || '')) KO('1: clausola non salvata: ' + p.box);
      else righe.push('   «✏️ Clausola e durata»: clausola sì (soglia 5%, preavviso 30 giorni)');
      // adeguamento
      await t.page.evaluate(() => apriControlloPrezziBloccati());
      await attendiQuiete(t.stato, 1500);
      const iA = await t.page.evaluate(() => PREZZI_BLOCCATI.controllo.righe.findIndex(r => /PROVA F16.41 contratto/.test(r.cliente)));
      await t.page.evaluate(i => apriDecisionePrezzo(i, 'adeguamento'), iA);
      const form = await t.page.evaluate(() => ({ prezzo: ge('pbd-prezzo').value, dal: ge('pbd-dal').value }));
      if (form.prezzo !== '198' || form.dal !== piuGiorni(30)) KO('1: finestra dell\'adeguamento: ' + JSON.stringify(form));
      // motivo mancante
      await t.page.evaluate(() => confermaDecisionePrezzo());
      if (psql(`select count(*) from public.prezzi_contratto where voce_id = '${voceA}'`) !== '1') KO('1: decisione senza motivo salvata');
      await t.page.type('#pbd-motivo', 'Aumento del costo del fornitore (prova F16.41)');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-adeguamento.png') });
      await t.page.evaluate(() => confermaDecisionePrezzo());
      await attendiQuiete(t.stato, 1500);
      const nuova = psql(`select prezzo || '|' || valido_dal || '|' || origine || '|' || coalesce(lettera_il::text, '-') from public.prezzi_contratto where voce_id = '${voceA}' and origine <> 'preventivo'`);
      if (nuova !== '198|' + piuGiorni(30) + '|adeguamento|-') KO('1: riga dell\'adeguamento: ' + nuova);
      else righe.push('   «Adeguamento» a 198,00 dal ' + piuGiorni(30) + ': riga nuova (lettera da fare), la voce esce dal controllo');
      const oggiP = psql(`select (e ->> 'prezzo_unitario') from jsonb_array_elements(public.prezzi_contratto_cliente_calcolo('${cli}', current_date) -> 'voci') e where e ->> 'id' = '${voceA}'`);
      const dopoP = psql(`select (e ->> 'prezzo_unitario') from jsonb_array_elements(public.prezzi_contratto_cliente_calcolo('${cli}', current_date + 30) -> 'voci') e where e ->> 'id' = '${voceA}'`);
      if (Number(oggiP) !== 180 || Number(dopoP) !== 198) KO('1: prezzo del contratto oggi/dalla decorrenza: ' + oggiP + ' / ' + dopoP);
      else righe.push('   prezzo del contratto (prezzi_contratto_cliente): oggi 180, dal ' + piuGiorni(30) + ' 198');
      svuotaDownload();
      const primaPdf = scaricati();
      await t.page.evaluate(() => scaricaLetteraAdeguamentoCliente(PREZZI_BLOCCATI.ultimaLettera.cliId, PREZZI_BLOCCATI.ultimaLettera.dal));
      const pdf = await aspettaPdf(primaPdf);
      if (!pdf) KO('1: lettera del titolare non scaricata');
      else righe.push('   «📄 Scarica la lettera»: ' + pdf);
      psql(`update public.prezzi_contratto set lettera_il = null, lettera_da_nome = null where voce_id = '${voceA}' and origine = 'adeguamento'`); // la genera poi la segreteria
      // appalto: assorbi fino al 31/12
      lista = await t.page.evaluate(() => PREZZI_BLOCCATI.controllo.righe.map(r => r.cliente));
      const iP = lista.findIndex(c => /appalto pubblico/.test(c));
      await t.page.evaluate(i => apriDecisionePrezzo(i, 'assorbi'), iP);
      const fino = await t.page.evaluate(() => ge('pbd-fino').value);
      await t.page.type('#pbd-motivo', 'Appalto: assorbiamo fino a fine anno (prova F16.41)');
      await t.page.evaluate(() => confermaDecisionePrezzo());
      await attendiQuiete(t.stato, 1500);
      const ass = psql(`select decisione || '|' || assorbi_fino from public.prezzi_contratto where cliente_id = '${cPa}' and prodotto_id = '${pC}'`);
      const ancora = await t.page.evaluate(() => (PREZZI_BLOCCATI.controllo.righe || []).filter(r => /PROVA F16.41/.test(r.cliente)).length);
      if (ass !== 'assorbi|' + psql("select make_date(extract(year from current_date)::int, 12, 31)") || fino !== psql("select make_date(extract(year from current_date)::int, 12, 31)") || ancora !== 0) KO('1: assorbi fino al 31/12: ' + ass + ' / ' + fino + ' / ancora ' + ancora);
      else righe.push('   appalto pubblico «Assorbi fino al ' + fino + '»: segnalazione ferma (nessuna voce di prova nel controllo)');
      const torna = psql(`select count(*) from jsonb_array_elements(public.prezzi_contratto_conti(make_date(extract(year from current_date)::int, 12, 31) + 1, null, null)) e where (e ->> 'segnalata')::boolean and e ->> 'cliente_id' = '${cPa}'`);
      if (torna !== '1') KO('1: dal giorno dopo il 31/12 la voce non torna: ' + torna);
      else righe.push('   dal giorno dopo il 31/12 la voce torna nel controllo');
      await t.page.evaluate(() => closeM('m-pb-controllo'));
    }
    // DDT del titolare
    await t.page.evaluate(() => { _catalogo = []; openM('m-ddt'); });
    await attendiQuiete(t.stato, 1200);
    await t.page.evaluate(cli => { const sel = ge('ddt-cli'); sel.value = cli; sel.onchange(); }, cli);
    await attendiQuiete(t.stato, 1500);
    const ddt = await t.page.evaluate(() => ({ box: (ge('ddt-contratto-box') || {}).innerText || '', voci: (ddtPrezziContratto && ddtPrezziContratto.voci || []).map(v => Number(v.prezzo_unitario)) }));
    if (!ddt.voci.includes(180)) KO('1: DDT, prezzo della voce: ' + JSON.stringify(ddt));
    else if (!SENZA_SQL && !/🔒 Prezzi del contratto bloccati fino al .*prezzi nuovi dal/.test(ddt.box)) KO('1: DDT senza la riga dei prezzi bloccati: ' + ddt.box);
    else if (SENZA_SQL && /🔒/.test(ddt.box)) KO('1: DDT senza sql/119 con la riga 🔒');
    else righe.push('   DDT: voce del contratto a 180,00 (prezzo di oggi)' + (SENZA_SQL ? ', riquadro come prima' : ' | "' + (ddt.box.match(/🔒[^\n]*/) || [''])[0] + '"'));
    await t.page.evaluate(() => closeM('m-ddt'));
    if (t.stato.erroriJs.length) KO('errori JavaScript del titolare: ' + t.stato.erroriJs.join(' | '));
    if (t.stato.rete.length) KO('richieste in errore del titolare: ' + JSON.stringify(t.stato.rete.slice(0, 5)));
    if (SENZA_SQL && t.stato.rpcNuove) KO('1: senza sql/119 ' + t.stato.rpcNuove + ' richieste alle RPC nuove');
    await chiudi(t);

    // ── 2. segreteria ────────────────────────────────────────────────────
    const s = await apriSito(browser, url); sessioni.push(s); contaRpc(s);
    await login(s, seg);
    if (SENZA_SQL) {
      const p = await apriPeriodicita(s, cli);
      if (p.box !== null) KO('2: senza sql/119 riquadro per la segreteria');
      else righe.push('2. segreteria senza sql/119: scheda come prima');
    } else {
      const fonte = await s.page.evaluate(async () => { const f = FONTI_TOCCA_A_ME.find(x => x.id === 'lettere-adeguamento'); return f ? f.conta() : 'manca'; });
      if (Number(fonte) < 1) KO('2: fonte delle lettere: ' + fonte);
      await s.page.evaluate(() => apriLettereAdeguamento());
      await attendiQuiete(s.stato, 1500);
      const l = await s.page.evaluate(() => ({ testo: ge('pbl-elenco').innerText, i: (PREZZI_BLOCCATI.lettere || []).findIndex(g => /PROVA F16.41 contratto/.test(g.cliente)) }));
      if (l.i === -1 || !/Da mandare al cliente/.test(l.testo)) KO('2: lettera nell\'elenco: ' + l.testo.slice(0, 200));
      else righe.push('2. segreteria, Cosa tocca a me «📄 Lettere di adeguamento» (' + fonte + '): "' + l.testo.split('\n').slice(0, 2).join(' ').slice(0, 160) + '"');
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, '2-segreteria-lettere.png') });
      svuotaDownload();
      const primaPdf = scaricati();
      await s.page.evaluate(i => generaLetteraAdeguamento(i), l.i);
      const pdf = await aspettaPdf(primaPdf);
      await attendiQuiete(s.stato, 1000);
      const segnata = psql(`select coalesce(lettera_da_nome, '-') || '|' || (lettera_il is not null) from public.prezzi_contratto where voce_id = '${voceA}' and origine = 'adeguamento'`);
      if (!pdf || !/\|true$/.test(segnata)) KO('2: lettera della segreteria: ' + pdf + ' / ' + segnata);
      else righe.push('   «📄 Genera la lettera»: ' + pdf + ' (' + fs.statSync(path.join(CARTELLA_OUT, 'download', pdf)).size + ' byte), generata da ' + segnata.split('|')[0]);
      await s.page.evaluate(() => closeM('m-pb-lettere'));
      const p = await apriPeriodicita(s, cli);
      if (!p.box || !/generata il/.test(p.box) || /Costo|margine/.test(p.box) || !/➡️ Dal/.test(p.box)) KO('2: riquadro della segreteria: ' + p.box);
      else righe.push('   scheda: lettera "generata il …", prezzo nuovo "➡️ Dal …", nessun costo né margine');
      const cons = await s.page.evaluate(async id => {
        const c = await db.rpc('controllo_prezzi_contratto');
        const d = await db.rpc('decidi_prezzo_contratto', { p_id: id, p_scelta: 'assorbi', p_motivo: 'prova', p_assorbi_fino: dataLocaleISO() });
        return { controllo: c.error ? c.error.code : 'letto', decidi: d.error ? d.error.code : 'deciso' };
      }, psql(`select id from public.prezzi_contratto where voce_id = '${voceA}' and origine = 'preventivo'`));
      if (cons.controllo !== '42501' || cons.decidi !== '42501') KO('2: console della segreteria: ' + JSON.stringify(cons));
      else righe.push('   console della segreteria: controllo ' + cons.controllo + ', decisione ' + cons.decidi);
    }
    if (s.stato.erroriJs.length) KO('errori JavaScript della segreteria: ' + s.stato.erroriJs.join(' | '));
    const reteS = s.stato.rete.filter(x => !consoleRifiuti(x));
    if (reteS.length) KO('richieste in errore della segreteria: ' + JSON.stringify(reteS.slice(0, 5)));
    if (SENZA_SQL && s.stato.rpcNuove) KO('2: senza sql/119 richieste alle RPC nuove');
    await chiudi(s);

    // ── 3. rappresentante a 390 px ───────────────────────────────────────
    const r = await apriSito(browser, url); sessioni.push(r); contaRpc(r);
    await r.page.setViewport({ width: 390, height: 844 });
    await login(r, rap);
    const pr = await apriPeriodicita(r, cli);
    if (SENZA_SQL) {
      if (pr.box !== null) KO('3: senza sql/119 riquadro per il rappresentante');
      else righe.push('3. rappresentante senza sql/119: scheda come prima');
    } else {
      if (!pr.box || pr.bottoneImp || /Costo|margine|Lettera di adeguamento/.test(pr.box) || !/➡️ Dal/.test(pr.box)) KO('3: riquadro del rappresentante: ' + pr.box);
      else righe.push('3. rappresentante (390 px): riquadro in sola lettura, prezzo nuovo dal …, nessun costo, margine né bottone');
      await r.page.screenshot({ path: path.join(CARTELLA_OUT, '3-rappresentante-390.png'), fullPage: true });
      const cons = await r.page.evaluate(async altro => {
        const c = await db.rpc('controllo_prezzi_contratto');
        const t = await db.from('prezzi_contratto').select('id');
        const a = await db.rpc('prezzi_bloccati_cliente', { p_cliente_id: altro });
        return { controllo: c.error ? c.error.code : 'letto', tabella: t.error ? t.error.code : (t.data || []).length + ' righe', altro: a.error ? a.error.code : 'letto' };
      }, cAltro);
      if (cons.controllo !== '42501' || cons.tabella !== '0 righe' || cons.altro !== '42501') KO('3: console del rappresentante: ' + JSON.stringify(cons));
      else righe.push('   console: controllo ' + cons.controllo + ', tabella ' + cons.tabella + ', cliente non suo ' + cons.altro);
    }
    if (r.stato.erroriJs.length) KO('errori JavaScript del rappresentante: ' + r.stato.erroriJs.join(' | '));
    const reteR = r.stato.rete.filter(x => !consoleRifiuti(x));
    if (reteR.length) KO('richieste in errore del rappresentante: ' + JSON.stringify(reteR.slice(0, 5)));
    if (SENZA_SQL && r.stato.rpcNuove) KO('3: senza sql/119 richieste alle RPC nuove');
    await chiudi(r);

    // ── 4. capo tecnico e tecnico: ruoli non ammessi ────────────────────
    const c = await apriSito(browser, url); sessioni.push(c); contaRpc(c);
    await login(c, ct);
    const pc = await apriPeriodicita(c, cli);
    if (pc.box !== null) KO('4: riquadro per il capo tecnico');
    if (!SENZA_SQL) {
      const cons = await c.page.evaluate(async cli => {
        const a = await db.rpc('prezzi_bloccati_cliente', { p_cliente_id: cli });
        return a.error ? a.error.code : 'letto';
      }, cli);
      if (cons !== '42501') KO('4: console del capo tecnico: ' + cons);
      else righe.push('4. capo tecnico: nessun riquadro; console prezzi_bloccati_cliente ' + cons);
      const tk = await rest('/rpc/controllo_prezzi_contratto', tokenDi(tec), { metodo: 'POST', corpo: {} }).then(() => 'letto').catch(e => e.message);
      if (!/42501|403/.test(tk)) KO('4: tecnico: ' + tk);
      else righe.push('   tecnico dal database: ' + tk.slice(0, 110));
    } else righe.push('4. capo tecnico senza sql/119: nessun riquadro');
    if (c.stato.erroriJs.length) KO('errori JavaScript del capo tecnico: ' + c.stato.erroriJs.join(' | '));
    const reteC = c.stato.rete.filter(x => !consoleRifiuti(x));
    if (reteC.length) KO('richieste in errore del capo tecnico: ' + JSON.stringify(reteC.slice(0, 5)));
    await chiudi(c);
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      const clienti = psql(`select string_agg(quote_literal(id::text), ',') from public.clienti where ragione_sociale like 'PROVA F16.41 % ${SUFFISSO}'`);
      if (clienti) {
        psql(`delete from public.clienti_periodicita where cliente_id::text in (${clienti})`);
        psql(`delete from public.preventivi where cliente_id::text in (${clienti})`);
        psql(`delete from public.clienti where id::text in (${clienti})`);
      }
      psql(`delete from public.prodotti_catalogo where codice in ('${COD_A}', '${COD_C}')`);
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/119)' : ' (con sql/119)'));
  process.exit(0); // il server del sito può tenere aperte connessioni keep-alive
})();
