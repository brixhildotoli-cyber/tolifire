#!/usr/bin/env node
// sql/118 - F16.40: contratto attivo con soglia di valore (js/39 scheda del
// cliente, tab Periodicità; js/42 DDT; js/54 contratti da richiamare).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>, con
// sql/94, 96 e 118).
//  1. segreteria: contratto da 400 € con la prima fattura da incassare =
//     "Non cliente"; scrive tipo e valore annuo con "Salva periodicità";
//     registra il pagamento = "Cliente". DDT: prodotto con la fascia a
//     183,10 per i contratti da 15 € e da 95 € (abbonamento della sede), a
//     162,00 per il contratto da 400 € incassato e per il contratto di oggi
//     senza valore annuo (come prima, con l'avviso).
//  2. rappresentante: vede la fascia del suo cliente (campi bloccati), da
//     console non scrive il valore annuo (0 righe) e non legge la fascia di
//     un cliente non suo (42501).
//  3. titolare: campi scrivibili, fascia letta, regola nuova nelle Regole.
//  4. capo tecnico (ruolo non ammesso): niente valore né fascia nella
//     scheda, "Salva periodicità" come oggi; da console fascia_cliente e
//     update del valore annuo rifiutati dal database (42501).
// Con CONTRATTO_SENZA_SQL=1 (copia senza sql/118, o dopo il ROLLBACK): niente
// campi nuovi, DDT come prima, nessuna richiesta a fascia_cliente, nessuna
// richiesta in errore.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node contratto-soglia.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-contratto-soglia');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.40';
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




// ── Prova F16.40 ───────────────────────────────────────────────────────
const SENZA_SQL = CONF.CONTRATTO_SENZA_SQL === '1';
const COD_A = '000-PROVA1640-A';
const SUFFISSO = String(Date.now()).slice(-6);
const num = x => Number(x);
const uguale = (a, b) => Math.abs(num(a) - num(b)) < 0.005;

async function scegliClienteDDT(s, cli) {
  await s.page.evaluate(cli => { const sel = ge('ddt-cli'); sel.value = cli; sel.onchange(); }, cli);
  await attendiQuiete(s.stato, 900);
}
const rigaDDT = (s, i) => s.page.evaluate(i => {
  const r = _ddtRighe[i];
  const el = ge('ddt-riga-fascia-' + i);
  const tr = document.querySelectorAll('#ddt-righe-list tbody tr')[i];
  const inp = tr ? tr.querySelector('input[step="0.01"]') : null;
  return { prezzo: r && r.prezzo_unitario, campo: inp && inp.value, fascia: el ? el.innerText : '', box: (ge('ddt-contratto-box') || {}).innerText || '' };
}, i);
async function apriPeriodicita(s, cli) {
  await s.page.evaluate(cli => apriContrattoCliente(cli), cli);
  await attendiQuiete(s.stato, 1200);
  await s.page.waitForFunction(() => ge('perio-contratto-extra') && !/Caricamento/.test(ge('cd-perio-content').innerText), { timeout: 20000 });
  await attendiQuiete(s.stato, 600);
  return s.page.evaluate(() => ({
    soglia: !!ge('perio-soglia-box'),
    fascia: ge('perio-fascia-box') ? ge('perio-fascia-box').innerText : '',
    tipo: ge('perio-tipo-contratto') ? { valore: ge('perio-tipo-contratto').value, disattivo: ge('perio-tipo-contratto').disabled } : null,
    valore: ge('perio-valore-annuo') ? { valore: ge('perio-valore-annuo').value, disattivo: ge('perio-valore-annuo').disabled } : null,
    file: !!ge('perio-documento-file'),
    testo: ge('perio-contratto-extra').innerText
  }));
}
// rpc chiamate dal sito a fascia_cliente
const chiamateFascia = s => s.stato.rpcFascia || 0;

// Cliente di prova: contratto (valore annuo o vuoto) e una fattura emessa
// collegata al preventivo del contratto, rata unica; pagata = pagamento.
function creaCliente(nome, rap, valore, importo, pagata) {
  const cli = psql(`insert into public.clienti (ragione_sociale, rappresentante_id) values ('${nome} ${SUFFISSO}', ${rap ? "'" + rap + "'" : 'null'}) returning id`).split('\n')[0];
  const prev = psql(`insert into public.preventivi (cliente_id, stato, data_emissione) values ('${cli}', 'bozza', current_date - 40) returning id`).split('\n')[0];
  psql(`insert into public.clienti_periodicita (cliente_id, data_inizio_contratto, data_fine_contratto, preventivo_id${SENZA_SQL ? '' : ', valore_annuo'})
        values ('${cli}', current_date - 40, current_date + 300, '${prev}'${SENZA_SQL ? '' : ', ' + (valore === null ? 'null' : valore)})`);
  if (importo) {
    const n = 800000 + Number(psql('select count(*) from public.fatture'));
    const f = psql(`insert into public.fatture (cliente_id, numero, anno, progressivo, data_emissione, imponibile, totale_imponibile, totale, stato, tipo_documento, origine, preventivo_id)
          values ('${cli}', 'P1640-${n}', 2099, ${n}, current_date - 35, ${importo}, ${importo}, ${importo}, 'emessa', 'fattura', 'anticipo', '${prev}') returning id`).split('\n')[0];
    const sc = psql(`insert into public.fatture_scadenze (fattura_id, numero_rata, data_scadenza, importo) values ('${f}', 1, current_date + 10, ${importo}) returning id`).split('\n')[0];
    if (pagata) psql(`insert into public.fatture_pagamenti (fattura_id, scadenza_id, data_pagamento, importo, modalita) values ('${f}', '${sc}', current_date - 5, ${importo}, 'bonifico')`);
    return { cli, scadenza: sc };
  }
  return { cli, scadenza: null };
}

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const con118 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'clienti_periodicita' and column_name = 'valore_annuo'") === '1';
  const con94 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'prodotti_catalogo' and column_name = 'fascia_attiva'") === '1';
  if (SENZA_SQL && con118) fermati('CONTRATTO_SENZA_SQL=1 ma sql/118 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con118) fermati('sql/118 non eseguito nel database di prova (o CONTRATTO_SENZA_SQL=1)');
  if (!con94) fermati('serve sql/94 (fasce dei prodotti) nel database di prova');
  psql(`delete from public.prodotti_catalogo where codice = '${COD_A}'`);
  psql(`insert into public.prodotti_catalogo (codice, articolo, um, listino_base, prezzo_cliente, prezzo_non_cliente, prezzo_grandi_quantita, categoria, foglio, fascia_attiva, costo_ultimo)
        values ('${COD_A}', 'Estintore a polvere 6 kg (prova F16.40)', 'NR', 100, 51, 55.5, 37.5, 'PROVA F16.40', 'Prova F16.40', true, 100)`);
  const idA = psql(`select id from public.prodotti_catalogo where codice = '${COD_A}'`);
  if (psql(`select prezzo_cliente::numeric(10,2) || '|' || prezzo_non_cliente::numeric(10,2) from public.prodotti_catalogo where id = '${idA}'`) !== '162.00|183.10') fermati('prezzi della fascia del prodotto di prova inattesi');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), seg = primo('segreteria'), rap = primo('rappresentante'), ct = primo('capo_tecnico'), tec = primo('tecnico');
  const c15 = creaCliente('PROVA F16.40 contratto 15', rap.id, 15, 15, true);
  const c400 = creaCliente('PROVA F16.40 contratto 400', rap.id, 400, 400, false);
  const c95 = creaCliente('PROVA F16.40 abbonamento sede 95', rap.id, 95, 95, true);
  const cOggi = creaCliente('PROVA F16.40 contratto di oggi', rap.id, null, 0, false);
  // cliente non suo: senza rappresentante (il primo rappresentante può essere il capo dei rappresentanti)
  const cAltro = creaCliente('PROVA F16.40 cliente non suo', null, 500, 500, true);
  const filePdf = path.join(CARTELLA_OUT, 'contratto-firmato-prova.pdf');
  fs.writeFileSync(filePdf, '%PDF-1.4\n% prova F16.40\n');

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const contaFascia = s => s.page.on('request', r => { if (/\/rpc\/fascia_cliente/.test(r.url())) s.stato.rpcFascia = (s.stato.rpcFascia || 0) + 1; });
  try {
    // ── 1. segreteria ────────────────────────────────────────────────────
    const s = await apriSito(browser, url); sessioni.push(s); contaFascia(s);
    await login(s, seg);
    const pronto = await s.page.evaluate(() => contrattoSogliaPronto());
    if (pronto !== !SENZA_SQL) KO('1: contrattoSogliaPronto() = ' + pronto);
    let p = await apriPeriodicita(s, c400.cli);
    if (SENZA_SQL) {
      if (p.soglia || p.tipo || p.valore || /Fascia del cliente/.test(p.testo)) KO('1: senza sql/118 campi nuovi nella scheda: ' + JSON.stringify(p));
      else righe.push('1. segreteria senza sql/118: scheda Periodicità come prima (nessun campo nuovo)');
    } else {
      if (!p.soglia || !p.tipo || p.tipo.disattivo || !p.valore || p.valore.valore !== '400' || !p.file) KO('1: campi della segreteria: ' + JSON.stringify(p));
      if (!/Fascia del cliente: Non cliente/.test(p.fascia) || !/non ancora incassata/.test(p.fascia) || !/Documento firmato da caricare/.test(p.fascia)) KO('1: 400 € non incassato: ' + p.fascia);
      else righe.push('1. segreteria, contratto da 400 € con la prima fattura da incassare: "' + p.fascia.replace(/\s+/g, ' ').slice(0, 260) + '"');
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, '1-segreteria-400-non-incassato.png'), fullPage: true });
      // scrive tipo, valore e contratto firmato
      await s.page.select('#perio-tipo-contratto', 'accordo_quadro');
      await s.page.evaluate(() => { ge('perio-valore-annuo').value = '450'; });
      const inp = await s.page.$('#perio-documento-file');
      await inp.uploadFile(filePdf);
      await s.page.evaluate(() => savePeriodicita());
      await attendiQuiete(s.stato, 1500);
      const db1 = psql(`select tipo_contratto || '|' || valore_annuo::numeric(10,2) || '|' || coalesce(documento_firmato_path, '-') from public.clienti_periodicita where cliente_id = '${c400.cli}'`);
      if (!new RegExp('^accordo_quadro\\|450\\.00\\|' + c400.cli + '/contratto/\\d+_contratto-firmato-prova\\.pdf$').test(db1)) KO('1: salvataggio di tipo, valore e documento: ' + db1);
      else righe.push('   "Salva periodicità": tipo accordo quadro, valore 450,00, contratto firmato ' + db1.split('|')[2]);
      // registra il pagamento della prima fattura
      const pag = await s.page.evaluate(async sc => {
        const r = await db.rpc('registra_pagamento_fattura', { p_scadenza_id: sc, p_data: dataLocaleISO(), p_importo: 400, p_modalita: 'bonifico', p_note: 'prova F16.40' });
        return r.error ? r.error.message : 'ok';
      }, c400.scadenza);
      if (pag !== 'ok') KO('1: pagamento non registrato: ' + pag);
      p = await apriPeriodicita(s, c400.cli);
      if (!/Fascia del cliente: Cliente/.test(p.fascia) || /Documento firmato da caricare/.test(p.fascia) || !/450,00/.test(p.fascia)) KO('1: 400 € incassato: ' + p.fascia);
      else righe.push('   pagamento registrato: "' + p.fascia.replace(/\s+/g, ' ').slice(0, 200) + '"');
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, '1-segreteria-incassato.png'), fullPage: true });
      p = await apriPeriodicita(s, cOggi.cli);
      if (!/Fascia del cliente: Cliente/.test(p.fascia) || !/Valore annuo da scrivere/.test(p.fascia)) KO('1: contratto di oggi senza valore: ' + p.fascia);
      else righe.push('   contratto di oggi senza valore annuo: Cliente come prima, con l\'avviso "Valore annuo da scrivere"');
    }
    // DDT
    const casi = SENZA_SQL
      ? [[c15, 162, 'cliente con contratto'], [c400, 162, 'cliente con contratto'], [c95, 162, 'cliente con contratto'], [cOggi, 162, 'cliente con contratto']]
      : [[c15, 183.1, 'non cliente'], [c400, 162, 'cliente con contratto'], [c95, 183.1, 'non cliente'], [cOggi, 162, 'cliente con contratto']];
    const nomi = new Map([[c15, 'contratto da 15 €'], [c400, 'contratto da 400 € (450 dopo la modifica)' + (SENZA_SQL ? '' : ', incassato')], [c95, 'abbonamento della sede da 95 €'], [cOggi, 'contratto di oggi senza valore annuo']]);
    await s.page.evaluate(() => { _catalogo = []; openM('m-ddt'); });
    await attendiQuiete(s.stato, 1200);
    await scegliClienteDDT(s, c15.cli);
    await s.page.evaluate(id => aggiungiDaCatalogo(id), idA);
    await attendiQuiete(s.stato, 600);
    for (const [c, atteso, etichetta] of casi) {
      await scegliClienteDDT(s, c.cli);
      const r = await rigaDDT(s, 0);
      if (!uguale(r.prezzo, atteso) || r.fascia.indexOf(etichetta) === -1) KO('1: DDT ' + nomi.get(c) + ': ' + JSON.stringify(r));
      else righe.push((c === c15 ? '   DDT della segreteria, ' : '   ') + nomi.get(c) + ': ' + Number(r.prezzo).toFixed(2) + ' "' + r.fascia.replace(/\s+/g, ' ') + '"' +
        (!SENZA_SQL && /Fascia dei prodotti con fascia/.test(r.box) ? ' | riquadro: "' + (r.box.match(/🏷️[^\n]*/) || [''])[0] + '"' : ''));
      if (c === c95) await s.page.screenshot({ path: path.join(CARTELLA_OUT, '1-segreteria-ddt-95.png') });
    }
    await s.page.evaluate(() => closeM('m-ddt'));
    if (SENZA_SQL && chiamateFascia(s)) KO('1: senza sql/118 il sito ha chiamato fascia_cliente ' + chiamateFascia(s) + ' volte');
    if (s.stato.erroriJs.length) KO('errori JavaScript della segreteria: ' + s.stato.erroriJs.join(' | '));
    if (s.stato.rete.length) KO('richieste in errore della segreteria: ' + JSON.stringify(s.stato.rete.slice(0, 5)));
    await chiudi(s);

    // ── 2. rappresentante (390 px) ───────────────────────────────────────
    const r = await apriSito(browser, url); sessioni.push(r); contaFascia(r);
    await r.page.setViewport({ width: 390, height: 844 });
    await login(r, rap);
    p = await apriPeriodicita(r, c95.cli);
    if (SENZA_SQL) {
      if (p.soglia) KO('2: senza sql/118 campi nuovi per il rappresentante');
      else righe.push('2. rappresentante senza sql/118: scheda come prima');
    } else {
      if (!p.tipo || !p.tipo.disattivo || !p.valore || !p.valore.disattivo || p.file) KO('2: campi del rappresentante non bloccati: ' + JSON.stringify(p));
      if (!/Fascia del cliente: Non cliente/.test(p.fascia) || !/95,00 € sotto la soglia di 300,00 €/.test(p.fascia)) KO('2: abbonamento da 95 €: ' + p.fascia);
      else righe.push('2. rappresentante (390 px), abbonamento della sede da 95 €: "' + p.fascia.replace(/\s+/g, ' ').slice(0, 200) + '" (campi bloccati)');
      await r.page.screenshot({ path: path.join(CARTELLA_OUT, '2-rappresentante-95.png'), fullPage: true });
      const cons = await r.page.evaluate(async (cli, altro) => {
        const u = await db.from('clienti_periodicita').update({ valore_annuo: 999 }).eq('cliente_id', cli).select('id');
        const f = altro ? await db.rpc('fascia_cliente', { p_cliente_id: altro }) : null;
        return { righe: (u.data || []).length, errU: u.error && u.error.code, altro: f && f.error ? f.error.code + ' ' + f.error.message : (f ? 'letto' : 'nessun altro') };
      }, c95.cli, cAltro && cAltro.cli);
      if (cons.righe !== 0 || (cAltro && !/42501/.test(cons.altro))) KO('2: console del rappresentante: ' + JSON.stringify(cons));
      else righe.push('   console: update del valore annuo = 0 righe; fascia di un cliente non suo: ' + cons.altro);
      if (psql(`select valore_annuo::numeric(10,2) from public.clienti_periodicita where cliente_id = '${c95.cli}'`) !== '95.00') KO('2: il rappresentante ha cambiato il valore annuo');
    }
    if (r.stato.erroriJs.length) KO('errori JavaScript del rappresentante: ' + r.stato.erroriJs.join(' | '));
    const reteR = r.stato.rete.filter(x => !(x.metodo === 'PATCH' && /clienti_periodicita/.test(x.dove)) && !/fascia_cliente/.test(x.dove));
    if (reteR.length) KO('richieste in errore del rappresentante: ' + JSON.stringify(reteR.slice(0, 5)));
    if (SENZA_SQL && chiamateFascia(r)) KO('2: senza sql/118 chiamate a fascia_cliente');
    await chiudi(r);

    // ── 3. titolare ──────────────────────────────────────────────────────
    const t = await apriSito(browser, url); sessioni.push(t); contaFascia(t);
    await login(t, tit);
    p = await apriPeriodicita(t, c15.cli);
    if (SENZA_SQL) {
      if (p.soglia) KO('3: senza sql/118 campi nuovi per il titolare');
      else righe.push('3. titolare senza sql/118: scheda come prima');
    } else {
      if (!p.tipo || p.tipo.disattivo || !p.valore || p.valore.disattivo || !/Fascia del cliente: Non cliente/.test(p.fascia) || !/15,00 € sotto la soglia/.test(p.fascia)) KO('3: titolare, contratto da 15 €: ' + JSON.stringify(p));
      else righe.push('3. titolare, contratto da 15 €: "' + p.fascia.replace(/\s+/g, ' ').slice(0, 160) + '" (campi scrivibili)');
      const regola = await t.page.evaluate(() => REGOLE_STATO.righe.insoluto_non_cliente_gg && REGOLE_STATO.righe.insoluto_non_cliente_gg.valore);
      if (Number(regola) !== 30) KO('3: regola insoluto_non_cliente_gg: ' + regola);
      else righe.push('   regola nuova "Insoluto" 30 giorni nelle Regole (gruppo contratti), con soglia 300 € e tolleranza 30 gg di sql/96');
    }
    if (t.stato.erroriJs.length) KO('errori JavaScript del titolare: ' + t.stato.erroriJs.join(' | '));
    if (t.stato.rete.length) KO('richieste in errore del titolare: ' + JSON.stringify(t.stato.rete.slice(0, 5)));
    await chiudi(t);

    // ── 4. capo tecnico e tecnico: ruoli non ammessi ────────────────────
    const c = await apriSito(browser, url); sessioni.push(c); contaFascia(c);
    await login(c, ct);
    p = await apriPeriodicita(c, c400.cli);
    if (!SENZA_SQL && (p.valore || p.file || /Fascia del cliente/.test(p.fascia) || !p.tipo || !p.tipo.disattivo)) KO('4: scheda del capo tecnico: ' + JSON.stringify(p));
    await c.page.evaluate(() => { ge('perio-note').value = 'prova F16.40 capo tecnico'; });
    await c.page.evaluate(() => savePeriodicita());
    await attendiQuiete(c.stato, 1500);
    if (psql(`select note_contratto from public.clienti_periodicita where cliente_id = '${c400.cli}'`) !== 'prova F16.40 capo tecnico') KO('4: il capo tecnico non salva più la periodicità');
    else righe.push('4. capo tecnico: ' + (SENZA_SQL ? '' : 'tipo in sola lettura, niente valore annuo né fascia; ') + '"Salva periodicità" come oggi (note salvate)');
    if (!SENZA_SQL) {
      const cons = await c.page.evaluate(async cli => {
        const f = await db.rpc('fascia_cliente', { p_cliente_id: cli });
        const u = await db.from('clienti_periodicita').update({ valore_annuo: 1 }).eq('cliente_id', cli).select('id');
        return { fascia: f.error ? f.error.code + ' ' + f.error.message : 'letta', update: u.error ? u.error.code + ' ' + u.error.message : 'righe ' + (u.data || []).length };
      }, c400.cli);
      if (!/42501/.test(cons.fascia) || !/42501/.test(cons.update)) KO('4: console del capo tecnico: ' + JSON.stringify(cons));
      else righe.push('   console del capo tecnico: fascia_cliente "' + cons.fascia + '"; update del valore annuo "' + cons.update + '"');
    }
    if (c.stato.erroriJs.length) KO('errori JavaScript del capo tecnico: ' + c.stato.erroriJs.join(' | '));
    const reteC = c.stato.rete.filter(x => !/fascia_cliente/.test(x.dove) && !(x.metodo === 'PATCH' && /clienti_periodicita/.test(x.dove) && x.status === 403));
    if (reteC.length) KO('richieste in errore del capo tecnico: ' + JSON.stringify(reteC.slice(0, 5)));
    if (SENZA_SQL && chiamateFascia(c)) KO('4: senza sql/118 chiamate a fascia_cliente');
    await chiudi(c);
    if (!SENZA_SQL) {
      const tk = await rest('/rpc/fascia_cliente', tokenDi(tec), { metodo: 'POST', corpo: { p_cliente_id: c400.cli } }).then(() => 'letta').catch(e => e.message);
      if (!/42501|403/.test(tk)) KO('4: tecnico: ' + tk);
      else righe.push('   tecnico da console: ' + tk.slice(0, 120));
    }
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try { psql(`delete from public.prodotti_catalogo where codice = '${COD_A}'`); } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/118)' : ' (con sql/118)'));
})();
