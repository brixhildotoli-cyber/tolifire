#!/usr/bin/env node
// sql/94 - F16.3: pavimento per riga con la provvigione e le tre fasce dei
// prodotti con fascia attiva (js/14 prezziDaCosto/prezziCatalogo, js/42 DDT,
// js/134 finestra del titolare). Chrome headless con puppeteer-core, SOLO
// DATABASE LOCALE (una COPIA: SMOKE_REST_URL di un PostgREST sulla copia e
// SMOKE_DB_NAME=<copia>).
//  1. titolare: "🏷️ Fasce" su un prodotto, fascia accesa, ultimo costo 100:
//     anteprima e prezzi salvati dal database GQ 145,10 / Cliente 162,00 /
//     Non cliente 183,10, con la provvigione del 10% GQ 168,90; gemella JS =
//     database su 2.000 costi x p 0; 2,5; 5; 10; 12,5% e nessuna fascia sotto
//     il 29% dopo la provvigione; "Modifica" di un prodotto senza fascia usa
//     lo sconto della regola (70 = come prima, 60 = prezzi nuovi), non più
//     il numero fisso; anteprima dell'import con le fasce;
//  2. DDT del titolare: riga del prodotto con la fascia a 162,00 (cliente con
//     contratto), 145,10 dalla soglia delle grandi quantità, 183,10 per un
//     non cliente, prezzo a mano 100 = avviso giallo (nessun blocco); prodotto
//     senza fascia al prezzo di oggi;
//  3. Acquisti (390 px): riga della fascia con il costo (stima in giallo),
//     nessun bottone; da console update 0 righe e insert rifiutato (42501).
// Con FASCE_SENZA_SQL=1 (dopo il ROLLBACK di sql/94): niente bottone né
// riga, Modifica come prima (sconto 70), DDT come prima, nessuna richiesta in
// errore. Alla fine si tolgono i prodotti di prova e la regola torna com'era.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node fasce-prodotti.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-fasce-prodotti');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.3';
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




// ── Prova F16.3 ────────────────────────────────────────────────────────
const SENZA_SQL = CONF.FASCE_SENZA_SQL === '1';
const COD_A = '000-PROVA163-A', COD_B = '000-PROVA163-B', COD_C = '000-PROVA163-C';
const num = x => Number(x);
const uguale = (a, b) => Math.abs(num(a) - num(b)) < 0.005;

async function apriCatalogo(s) {
  await s.page.evaluate(() => { _catalogo = []; gotoPage('catalogo'); });
  await attendiQuiete(s.stato, 900);
  await s.page.waitForFunction(() => !document.querySelector('#catalogo-content .load'), { timeout: 30000 });
}
async function rigaCatalogo(s, cod) {
  return s.page.evaluate(cod => {
    const tr = Array.from(document.querySelectorAll('#catalogo-content tbody tr')).find(t => t.children[0] && t.children[0].textContent.trim() === cod);
    return tr ? { testo: tr.innerText, html: tr.innerHTML } : null;
  }, cod);
}
async function scegliClienteDDT(s, cli) {
  await s.page.evaluate(cli => { const sel = ge('ddt-cli'); sel.value = cli; sel.onchange(); }, cli);
  await attendiQuiete(s.stato, 900);
}
const rigaDDT = (s, i) => s.page.evaluate(i => {
  const r = _ddtRighe[i];
  const el = ge('ddt-riga-fascia-' + i);
  const tr = document.querySelectorAll('#ddt-righe-list tbody tr')[i];
  const inp = tr ? tr.querySelector('input[step="0.01"]') : null;
  return { prezzo: r && r.prezzo_unitario, campo: inp && inp.value, fascia: el ? el.innerText : '' };
}, i);

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const con94 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'prodotti_catalogo' and column_name = 'fascia_attiva'") === '1';
  if (SENZA_SQL && con94) fermati('FASCE_SENZA_SQL=1 ma sql/94 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con94) fermati('sql/94 non eseguito nel database di prova (o FASCE_SENZA_SQL=1)');
  psql("delete from public.prodotti_catalogo where codice like '000-PROVA163-%'");
  psql(`insert into public.prodotti_catalogo (codice, articolo, um, listino_base, prezzo_cliente, prezzo_non_cliente, prezzo_grandi_quantita, categoria, foglio)
        values ('${COD_A}', 'Estintore a polvere 6 kg 34A 233B C (prova F16.3)', 'NR', 100, 51, 55.5, 37.5, 'PROVA F16.3', 'Prova F16.3'),
               ('${COD_B}', 'Staffa a muro (prova F16.3, senza fascia)', 'NR', 10, 5.1, 5.55, 3.75, 'PROVA F16.3', 'Prova F16.3'),
               ('${COD_C}', 'Cartello estintore (prova F16.3, fascia senza ultimo costo)', 'NR', 20, 10.2, 11.1, 7.5, 'PROVA F16.3', 'Prova F16.3')`);
  if (!SENZA_SQL) psql(`update public.prodotti_catalogo set fascia_attiva = true where codice = '${COD_C}'`);
  const id = c => psql(`select id from public.prodotti_catalogo where codice = '${c}'`);
  const idA = id(COD_A), idB = id(COD_B), idC = id(COD_C);
  const cliContratto = psql(`select cp.cliente_id from public.clienti_periodicita cp join public.clienti c on c.id = cp.cliente_id
      where coalesce(cp.contratto_stato, 'attivo') <> 'non_rinnovato' and (cp.data_fine_contratto is null or cp.data_fine_contratto >= current_date)
        and c.eliminato_il is null
        and cp.id = (select x.id from public.clienti_periodicita x where x.cliente_id = cp.cliente_id order by x.creato_il nulls last limit 1)
      order by c.ragione_sociale limit 1`);
  const cliSenza = psql(`select c.id from public.clienti c where c.eliminato_il is null
      and not exists (select 1 from public.clienti_periodicita cp where cp.cliente_id = c.id) order by c.ragione_sociale limit 1`);
  if (!cliContratto || !cliSenza) fermati('servono un cliente con contratto valido e uno senza contratto');
  const regolaSconto = SENZA_SQL ? null : psql("select valore from public.regole where chiave = 'sconto_listino_fornitore_perc'");

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    // ── 1. titolare ──────────────────────────────────────────────────────
    const t = await apriSito(browser, url); sessioni.push(t);
    await login(t, tit);
    const pronte = await t.page.evaluate(() => fascePronte());
    if (pronte !== !SENZA_SQL) KO('1: fascePronte() = ' + pronte);
    await apriCatalogo(t);
    const rA = await rigaCatalogo(t, COD_A);
    if (!rA) KO('1: ' + COD_A + ' non nella pagina Catalogo');
    else if (SENZA_SQL) {
      if (/Fasce/.test(rA.testo)) KO('1: senza sql/94 il bottone Fasce non deve esserci');
      else righe.push('1. senza sql/94: pagina Catalogo come prima (nessun bottone 🏷️ Fasce, nessuna riga della fascia)');
    } else if (!/🏷️ Fasce/.test(rA.testo) || /Fascia attiva/.test(rA.testo)) KO('1: riga di ' + COD_A + ' inattesa: ' + rA.testo);
    if (!SENZA_SQL) {
      await t.page.evaluate(id => apriFasceProdotto(id), idA);
      await t.page.waitForFunction(() => ge('m-fasce-prodotto').classList.contains('on'), { timeout: 8000 });
      await t.page.click('#fp-fascia');
      await t.page.type('#fp-costo-ultimo', '100');
      await t.page.type('#fp-soglia', '10');
      await t.page.select('#fp-tipo-provvigione', 'manutenzione');
      await attendi(300);
      const ant = await t.page.evaluate(() => ge('fp-anteprima').innerText);
      if (!/145,10/.test(ant) || !/162,00/.test(ant) || !/183,10/.test(ant) || !/168,90/.test(ant) || !/10%/.test(ant)) KO('1: anteprima inattesa: ' + ant);
      else righe.push('1. titolare, 🏷️ Fasce con ultimo costo 100: anteprima "' + ant.replace(/\s+/g, ' ').slice(0, 230) + '"');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-fasce.png') });
      await t.page.click('#fp-salva');
      await attendiQuiete(t.stato, 1200);
      const dbA = psql(`select fascia_attiva || '|' || prezzo_grandi_quantita::numeric(10,2) || '|' || prezzo_cliente::numeric(10,2) || '|' || prezzo_non_cliente::numeric(10,2) || '|' || costo_fasce_fonte || '|' || soglia_gq::numeric(10,0) || '|' || tipo_provvigione from public.prodotti_catalogo where id = '${idA}'`);
      if (dbA !== 'true|145.10|162.00|183.10|ultimo|10|manutenzione') KO('1: prezzi salvati inattesi: ' + dbA);
      else righe.push('   salvato: il database scrive GQ 145,10 / Cliente 162,00 / Non cliente 183,10 (fonte: ultimo acquisto)');
      const rA2 = await rigaCatalogo(t, COD_A);
      if (!rA2 || !/Fascia attiva/.test(rA2.testo) || !/162,00|162\.00/.test(rA2.testo) || !/Costo 100,00 €/.test(rA2.testo)) KO('1: riga del catalogo dopo il salvataggio: ' + (rA2 && rA2.testo));
      else righe.push('   pagina Catalogo: "' + rA2.testo.replace(/\s+/g, ' ').slice(0, 180) + '"');
      // gemella JS = database (costi fatti dal database, conti fatti da tutti e due)
      const daDb = JSON.parse(psql(`select json_agg(json_build_array(c, p, (f->>'grandi_quantita')::numeric, (f->>'cliente')::numeric, (f->>'non_cliente')::numeric) order by x, o)
          from (select x, o, round(x * 0.01 * (1 + x / 50.0), 2) c, p, public.fasce_prodotto(round(x * 0.01 * (1 + x / 50.0), 2), p) f
                  from generate_series(1, 2000) x, (values (1, 0::numeric), (2, 0.025), (3, 0.05), (4, 0.10), (5, 0.125)) v(o, p)) q`));
      const conti = await t.page.evaluate(costi => ({
        out: costi.map(d => { const f = prezziDaCosto(Number(d[0]), Number(d[1])); return [Number(d[0]), Number(d[1]), f.grandi_quantita, f.cliente, f.non_cliente]; }),
        f0: prezziDaCosto(100, 0), f10: prezziDaCosto(100, 0.10)
      }), daDb.map(d => [d[0], d[1]]));
      if (!(conti.f0.grandi_quantita === 145.1 && conti.f0.cliente === 162 && conti.f0.non_cliente === 183.1 && conti.f10.grandi_quantita === 168.9)) KO('1: prezziDaCosto(100) inattesi: ' + JSON.stringify([conti.f0, conti.f10]));
      let diverse = 0, sotto = 0;
      conti.out.forEach((r, i) => {
        const d = daDb[i];
        if (!uguale(r[0], d[0]) || !uguale(r[2], d[2]) || !uguale(r[3], d[3]) || !uguale(r[4], d[4])) diverse++;
        [r[2], r[3], r[4]].forEach(pr => { if ((pr - r[0] - r[1] * pr) / pr < 0.29) sotto++; });
      });
      if (diverse || sotto) KO('1: gemella JS: ' + diverse + ' conti diversi dal database, ' + sotto + ' fasce sotto il 29%');
      else righe.push('   prezziDaCosto (sito) = fasce_prodotto (database) su ' + conti.out.length + ' conti (2.000 costi x p 0; 2,5; 5; 10; 12,5%), nessuna fascia sotto il 29% dopo la provvigione; costo 100 con p 10%: GQ 168,90');
    }
    // Modifica di un prodotto senza fascia: sconto della regola, non più fisso
    t.stato.rispostaPrompt = '20';
    await t.page.evaluate(id => openEditProdotto(id), idB);
    await attendiQuiete(t.stato, 900);
    const b70 = psql(`select prezzo_cliente::numeric(10,2) || '|' || prezzo_non_cliente::numeric(10,2) || '|' || prezzo_grandi_quantita::numeric(10,2) from public.prodotti_catalogo where id = '${idB}'`);
    if (b70 !== '10.20|11.10|7.50') KO('1: Modifica di ' + COD_B + ' (listino 20) con lo sconto 70: ' + b70);
    else righe.push('   Modifica di ' + COD_B + ' (senza fascia) listino 20: 10,20 / 11,10 / 7,50 come prima');
    // correzione del controllo: stessa formula di prima al centesimo
    t.stato.rispostaPrompt = '7';
    await t.page.evaluate(id => openEditProdotto(id), idB);
    await attendiQuiete(t.stato, 900);
    const b7 = psql(`select prezzo_cliente::numeric(10,2) || '|' || prezzo_non_cliente::numeric(10,2) || '|' || prezzo_grandi_quantita::numeric(10,2) from public.prodotti_catalogo where id = '${idB}'`);
    if (b7 !== '3.57|3.89|3.00') KO('1: Modifica di ' + COD_B + ' (listino 7) doveva dare 3,57 / 3,89 / 3,00: ' + b7);
    else righe.push('   Modifica di ' + COD_B + ' listino 7: 3,57 / 3,89 / 3,00 (come la formula di prima)');
    const confronto = await t.page.evaluate(() => {
      let diversi = 0, primo = null, n = 0;
      for (let c = 1; c <= 300000; c++) {
        const val = c / 100; n++;
        const base = val - (val * 0.70), MIN = 3.00;
        const vecchio = [Math.max(base + base*0.70, MIN), Math.max(base + base*0.85, MIN), Math.max(base + base*0.25, MIN)];
        const p = prezziCatalogo({ listino_base: val, fascia_attiva: false });
        const nuovo = [p.prezzo_cliente, p.prezzo_non_cliente, p.prezzo_grandi_quantita];
        if (vecchio.some((x, i) => x !== nuovo[i])) { diversi++; if (!primo) primo = [val, vecchio, nuovo]; }
      }
      return { diversi, primo, n };
    });
    if (confronto.diversi) KO('1: formula di Modifica diversa da prima su ' + confronto.diversi + ' listini, es. ' + JSON.stringify(confronto.primo));
    else righe.push('   formula vecchia di Modifica / + Aggiungi = prezziCatalogo senza fascia su ' + confronto.n + ' listini (0,01-3.000 €): 0 differenze');
    if (!SENZA_SQL) {
      psql("update public.regole set valore = 60 where chiave = 'sconto_listino_fornitore_perc'");
      await t.page.evaluate(async () => { await caricaRegole(true); _catalogo = []; await loadCatalogo(); });
      t.stato.rispostaPrompt = '20';
      await t.page.evaluate(id => openEditProdotto(id), idB);
      await attendiQuiete(t.stato, 900);
      const b60 = psql(`select prezzo_cliente::numeric(10,2) from public.prodotti_catalogo where id = '${idB}'`);
      psql(`update public.regole set valore = ${regolaSconto} where chiave = 'sconto_listino_fornitore_perc'`);
      await t.page.evaluate(async () => { await caricaRegole(true); _catalogo = []; await loadCatalogo(); });
      t.stato.rispostaPrompt = '20';
      await t.page.evaluate(id => openEditProdotto(id), idB);
      await attendiQuiete(t.stato, 900);
      if (b60 !== '13.60') KO('1: con la regola dello sconto a 60 la Modifica doveva dare 13,60: ' + b60);
      else righe.push('   con la regola "sconto del fornitore" a 60: 13,60 (lo sconto non è più fisso; regola rimessa a ' + regolaSconto + ')');
      t.stato.rispostaPrompt = '120';
      await t.page.evaluate(id => openEditProdotto(id), idA);
      await attendiQuiete(t.stato, 900);
      const a120 = psql(`select listino_base::numeric(10,0) || '|' || prezzo_cliente::numeric(10,2) from public.prodotti_catalogo where id = '${idA}'`);
      if (a120 !== '120|162.00') KO('1: Modifica del listino di ' + COD_A + ' (fascia, ultimo costo 100): ' + a120);
      else righe.push('   Modifica del listino di ' + COD_A + ' a 120: con la fascia e l\'ultimo costo resta 162,00');
    }
    // anteprima dell'import
    await apriCatalogo(t);
    await t.page.click('#btn-import-excel');
    await t.page.waitForFunction(() => ge('m-import-catalogo').classList.contains('on'), { timeout: 8000 });
    const apImport = await t.page.evaluate(() => ({ fasce: ge('ap-fasce').style.display === 'none' ? '' : ge('ap-fasce').innerText, cliente: ge('ap-cliente').textContent }));
    if (!/51\.00/.test(apImport.cliente)) KO('1: anteprima dell\'import cambiata: ' + apImport.cliente);
    if (SENZA_SQL ? apImport.fasce : !/43.60.*48.60.*55.00/.test(apImport.fasce)) KO('1: anteprima delle fasce nell\'import: "' + apImport.fasce + '"');
    else righe.push('   anteprima dell\'import: cliente ' + apImport.cliente + (apImport.fasce ? '; "' + apImport.fasce.replace(/\s+/g, ' ').slice(0, 160) + '"' : ' (nessuna riga delle fasce)'));
    await t.page.evaluate(() => closeM('m-import-catalogo'));

    // ── 2. DDT del titolare ──────────────────────────────────────────────
    await t.page.evaluate(() => { _catalogo = []; openM('m-ddt'); });
    await attendiQuiete(t.stato, 1200);
    await scegliClienteDDT(t, cliContratto);
    await t.page.evaluate(id => aggiungiDaCatalogo(id), idA);
    await attendiQuiete(t.stato, 500);
    let r0 = await rigaDDT(t, 0);
    if (SENZA_SQL) {
      if (!uguale(r0.prezzo, 51) || r0.fascia) KO('2: senza sql/94 la riga doveva avere il prezzo cliente di oggi 51: ' + JSON.stringify(r0));
      else righe.push('2. DDT senza sql/94: riga del catalogo al prezzo cliente di oggi (51,00), nessuna fascia');
    } else {
      if (!uguale(r0.prezzo, 162) || r0.campo !== '162.00' || !/cliente con contratto/.test(r0.fascia)) KO('2: cliente con contratto: ' + JSON.stringify(r0));
      else righe.push('2. DDT, cliente con contratto: riga ' + COD_A + ' a 162,00 "' + r0.fascia + '"');
      await t.page.evaluate(() => { const inp = document.querySelector('#ddt-righe-list tbody tr input[type="number"]'); inp.value = '10'; inp.dispatchEvent(new Event('input')); });
      await attendi(300);
      r0 = await rigaDDT(t, 0);
      if (!uguale(r0.prezzo, 145.1) || r0.campo !== '145.10' || !/grandi quantità/.test(r0.fascia)) KO('2: 10 pezzi (soglia 10): ' + JSON.stringify(r0));
      else righe.push('   quantità 10 (soglia 10): 145,10 "' + r0.fascia + '"');
      await scegliClienteDDT(t, cliSenza);
      await t.page.evaluate(() => { const inp = document.querySelector('#ddt-righe-list tbody tr input[type="number"]'); inp.value = '1'; inp.dispatchEvent(new Event('input')); });
      await attendi(300);
      r0 = await rigaDDT(t, 0);
      if (!uguale(r0.prezzo, 183.1) || !/non cliente/.test(r0.fascia)) KO('2: non cliente: ' + JSON.stringify(r0));
      else righe.push('   cliente senza contratto, 1 pezzo: 183,10 "' + r0.fascia + '"');
      await t.page.evaluate(() => { const inp = document.querySelector('#ddt-righe-list tbody tr input[step="0.01"]'); inp.value = '100'; inp.dispatchEvent(new Event('input')); });
      await attendi(300);
      r0 = await rigaDDT(t, 0);
      if (!uguale(r0.prezzo, 100) || !/sotto il prezzo minimo/.test(r0.fascia)) KO('2: prezzo a mano 100: ' + JSON.stringify(r0));
      else righe.push('   prezzo a mano 100: resta 100, solo avviso "' + r0.fascia.replace(/\s+/g, ' ') + '"');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '2-titolare-ddt.png') });
    }
    await t.page.evaluate(id => aggiungiDaCatalogo(id), idB);
    await attendiQuiete(t.stato, 500);
    const r1 = await rigaDDT(t, 1);
    const pcB = psql(`select prezzo_cliente from public.prodotti_catalogo where id = '${idB}'`);
    if (!uguale(r1.prezzo, pcB) || r1.fascia) KO('2: prodotto senza fascia nel DDT: ' + JSON.stringify(r1) + ' invece di ' + pcB);
    else righe.push('   ' + COD_B + ' senza fascia: prezzo cliente del catalogo (' + Number(pcB).toFixed(2) + '), nessuna etichetta');
    await t.page.evaluate(() => closeM('m-ddt'));
    if (!SENZA_SQL) {
      // contratto del cliente non letto (RPC in errore): prezzo cliente come oggi, con l'avviso
      await t.page.evaluate(() => {
        window._rpcPrimaProva = db.rpc;
        db.rpc = function(nome) {
          // anche fascia_cliente (sql/118, F16.40): lettura non riuscita = regola di prima
          if (nome === 'prezzi_contratto_cliente' || nome === 'fascia_cliente') return Promise.resolve({ data: null, error: { code: 'XX000', message: 'prova F16.3: errore della lettura' } });
          return window._rpcPrimaProva.apply(this, arguments);
        };
        _catalogo = []; openM('m-ddt');
      });
      await attendiQuiete(t.stato, 1200);
      await scegliClienteDDT(t, cliSenza);
      await t.page.evaluate(id => aggiungiDaCatalogo(id), idA);
      await attendiQuiete(t.stato, 500);
      const rE = await rigaDDT(t, 0);
      await t.page.evaluate(() => { db.rpc = window._rpcPrimaProva; closeM('m-ddt'); });
      if (!uguale(rE.prezzo, 162) || !/contratto del cliente non letto/.test(rE.fascia)) KO('2: contratto non letto: ' + JSON.stringify(rE));
      else righe.push('   contratto del cliente non letto (errore della lettura): resta 162,00 (prezzo cliente come oggi) "' + rE.fascia + '"');
    }
    if (t.stato.erroriJs.length) KO('errori JavaScript del titolare: ' + t.stato.erroriJs.join(' | '));
    if (t.stato.rete.length) KO('richieste in errore del titolare: ' + JSON.stringify(t.stato.rete.slice(0, 5)));
    await chiudi(t);

    // ── 3. Acquisti a 390 px ─────────────────────────────────────────────
    const c = await apriSito(browser, url); sessioni.push(c);
    await c.page.setViewport({ width: 390, height: 844 });
    await login(c, com);
    await apriCatalogo(c);
    const cA = await rigaCatalogo(c, COD_A), cC = await rigaCatalogo(c, COD_C);
    if (SENZA_SQL) {
      if (!cA || /Fascia|Fasce/.test(cA.testo)) KO('3: senza sql/94 riga di Acquisti inattesa: ' + (cA && cA.testo));
      else righe.push('3. Acquisti senza sql/94: catalogo come prima');
    } else {
      if (!cA || !/Fascia attiva/.test(cA.testo) || /🏷️ Fasce/.test(cA.testo) || !/Costo 100,00 €/.test(cA.testo)) KO('3: riga di ' + COD_A + ' per Acquisti: ' + (cA && cA.testo));
      else righe.push('3. Acquisti (390 px): "' + cA.testo.replace(/\s+/g, ' ').slice(0, 150) + '" (nessun bottone 🏷️ Fasce)');
      if (!cC || !/Costo stimato 6,00 €/.test(cC.testo) || !/var\(--a\)/.test(cC.html)) KO('3: stima in giallo di ' + COD_C + ': ' + (cC && cC.testo));
      else righe.push('   ' + COD_C + ' senza ultimo costo: "' + (cC.testo.match(/⚠️[^\n]*/) || [''])[0] + '" in giallo (solo avviso)');
      await c.page.screenshot({ path: path.join(CARTELLA_OUT, '3-acquisti-catalogo.png'), fullPage: false });
      const r3 = await c.page.evaluate(async (idB) => {
        const u = await db.from('prodotti_catalogo').update({ fascia_attiva: true }).eq('id', idB).select('id');
        const i = await db.from('prodotti_catalogo').insert({ codice: '000-PROVA163-X', articolo: 'Tentativo di Acquisti', fascia_attiva: true });
        const f = await db.rpc('fasce_prodotto', { p_costo: 100 });
        return { update: (u.data || []).length, updErr: u.error && u.error.message, insert: i.error && (i.error.code + ' ' + i.error.message), cliente: f.data && f.data.cliente };
      }, idB);
      if (r3.update !== 0 || !/42501/.test(r3.insert || '') || Number(r3.cliente) !== 162) KO('3: console di Acquisti: ' + JSON.stringify(r3));
      else righe.push('   console di Acquisti: accendere la fascia = 0 righe, nuovo prodotto rifiutato (' + r3.insert + '), calcolo puro fasce_prodotto(100) = cliente ' + r3.cliente);
      if (psql(`select fascia_attiva::text from public.prodotti_catalogo where id = '${idB}'`) !== 'false' || psql("select count(*) from public.prodotti_catalogo where codice = '000-PROVA163-X'") !== '0') KO('3: Acquisti ha cambiato il catalogo');
    }
    if (c.stato.erroriJs.length) KO('errori JavaScript di Acquisti: ' + c.stato.erroriJs.join(' | '));
    const reteC = c.stato.rete.filter(x => !(x.metodo === 'POST' && /prodotti_catalogo/.test(x.dove)));
    if (reteC.length) KO('richieste in errore di Acquisti: ' + JSON.stringify(reteC.slice(0, 5)));
    await chiudi(c);
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      psql("delete from public.prodotti_catalogo where codice like '000-PROVA163-%'");
      if (regolaSconto !== null) psql(`update public.regole set valore = ${regolaSconto} where chiave = 'sconto_listino_fornitore_perc'`);
      righe.push('prodotti di prova tolti (' + psql('select count(*) from public.prodotti_catalogo') + ' prodotti nel catalogo)');
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/94)' : ' (con sql/94)'));
})();
