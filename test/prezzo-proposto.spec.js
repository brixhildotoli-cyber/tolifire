#!/usr/bin/env node
// sql/121 - F16.43: fasce e grandi quantità nel preventivo (js/144; agganci in
// js/18c editor delle voci, js/18e PDF del cliente, js/42 DDT, js/52 nota di
// credito parziale, js/69 sconto del rappresentante, js/14 propostePrezzoPronte).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>, con
// sql/94, 95, 96, 118, 119, 120 e 121).
//  1. Acquisti (commerciale): editor del preventivo con 24 estintori 6 kg in
//     sola fornitura → «🏷️ Prezzo proposto» senza scalini (24 pz ≤ 25 in
//     grandi quantità) e avviso «si può alzare, non abbassare»; la voce di
//     manutenzione resta al prezzo del contratto; «Usa il prezzo proposto»
//     solo in memoria; 30 pz = grandi quantità, da 30 a 20 = avviso e
//     ricalcolo; agente al 10%: nessuna proposta sotto costo / 0,61; parola
//     interna in una voce = avviso; PDF di prova senza pavimento, fascia,
//     quota di giro, integrazione.
//  2. rappresentante (390 px): sconto del 20% → avviso (lo sconto resta
//     salvabile); da console nessun costo/pavimento/provvigione, cliente non
//     suo 42501, ricontrollo 42501.
//  3. segreteria: DDT con 24 estintori (prezzo del DDT come oggi, proposta con
//     «Usa»); fattura di 30 in grandi quantità, nota di credito parziale di 10
//     → ricontrollo, avviso al rappresentante, fattura invariata.
//  4. titolare: stessa riga del prezzo proposto; il rappresentante legge
//     l'avviso del reso.
//  5. capo tecnico (console) e tecnico (database): 42501.
// Con PROPOSTE_SENZA_SQL=1 (copia senza sql/121, dopo il ROLLBACK): niente
// righe, avvisi né richieste nuove; DDT, sconto, nota di credito e PDF come prima.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node prezzo-proposto.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-prezzo-proposto');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.43';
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


// ── Prova F16.43 ───────────────────────────────────────────────────────
const SENZA_SQL = CONF.PROPOSTE_SENZA_SQL === '1';
const SUFFISSO = String(Date.now()).slice(-6);
const RE_RPC_NUOVE = /\/rpc\/(prezzo_proposto_riga|prezzi_proposti_righe|prezzi_proposti_preventivo|ricontrollo_grandi_quantita_fattura)/;
const q = x => "'" + String(x).replace(/'/g, "''") + "'";
const PAROLE_VIETATE = /pavimento|fascia|quota di giro|integrazione/i;
function contaRpc(s) {
  s.stato.rpcNuove = 0;
  s.page.on('request', r => { if (RE_RPC_NUOVE.test(r.url())) s.stato.rpcNuove++; });
}
const num = x => Number(String(x).replace(/\./g, '').replace(',', '.'));
const eu = n => Number(n).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
async function apriPreventivo(s, id) {
  await s.page.evaluate(id => openPreventivoDetail(id), id);
  await attendiQuiete(s.stato, 1800);
}
const testo = (s, id) => s.page.evaluate(id => ge(id) ? ge(id).innerText.replace(/ /g, ' ') : null, id);
const calcolo = (cli, prod, qta) => JSON.parse(psqlAdmin(`select public.prezzo_proposto_calcolo(${q(cli)}, ${q(prod)}, ${qta}, null, 'materiale', false, current_date)::text`));
// testo grezzo del PDF (jsPDF non comprime: le stringhe si leggono)
async function pdfDatiEsterni(s, note) {
  return s.page.evaluate(async note => {
    const pdf = await generaPreventivoClientePDF({
      preventivo: { id: null, numero: 'PROVA-1643', iva_perc: 22, sconto_perc: 0, note: note, condizioni_pagamento: 'Bonifico a 30 giorni', clienti: { ragione_sociale: 'Cliente di prova', citta: 'Pisa' } },
      voci: [{ descrizione: 'Estintore a polvere 6 kg 34A 233BC', unita_misura: 'pz', quantita: 24, prezzo_unitario: 30 }]
    });
    if (!pdf || !pdf.blob) return null;
    return await pdf.blob.text();
  }, note);
}

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const con121 = psql("select count(*) from public.regole where chiave = 'proposta_prezzo_fornitura'") === '1';
  if (SENZA_SQL && con121) fermati('PROPOSTE_SENZA_SQL=1 ma sql/121 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con121) fermati('sql/121 non eseguito nel database di prova (o PROPOSTE_SENZA_SQL=1)');
  const con94 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'prodotti_catalogo' and column_name = 'fascia_attiva'") === '1';
  const con95 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'preventivi_voci' and column_name = 'prodotto_id'") === '1';
  if (!con94 || !con95) fermati('servono sql/94 e sql/95 nel database di prova');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo,capo_rappresentanti&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r && !u.capo_rappresentanti).sort((x, y) => String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), rap = primo('rappresentante'), com = primo('commerciale'), seg = primo('segreteria'), tec = primo('tecnico'), ct = primo('capo_tecnico');
  const e6 = psql(`insert into public.prodotti_catalogo (codice, articolo, um, listino_base, categoria, foglio, attivo, fascia_attiva, costo_ultimo, soglia_gq, famiglia_gq, tipo_provvigione)
    values ('PRV1643E6-${SUFFISSO}', 'Estintore a polvere 6 kg prova F16.43 ${SUFFISSO}', 'NR', 80, 'PROVA F16.43', 'Prova F16.43', true, true, 20, 25, 'EST6-${SUFFISSO}', 'fornitura_lavori') returning id`).split('\n')[0];
  const man = psql(`insert into public.prodotti_catalogo (codice, articolo, um, listino_base, categoria, foglio, attivo, fascia_attiva, costo_ultimo, tipo_provvigione)
    values ('PRV1643MA-${SUFFISSO}', 'Controllo semestrale estintore prova F16.43 ${SUFFISSO}', 'NR', 10, 'PROVA F16.43', 'Prova F16.43', true, true, 4, 'manutenzione') returning id`).split('\n')[0];
  const cli = psql(`insert into public.clienti (ragione_sociale, rappresentante_id, citta, provincia, piva, codice_fiscale) values ('PROVA F16.43 cliente ${SUFFISSO}', ${q(rap.id)}, 'Pisa', 'PI', '01234567890', '01234567890') returning id`).split('\n')[0];
  const altro = psql(`insert into public.clienti (ragione_sociale, citta, provincia) values ('PROVA F16.43 altro ${SUFFISSO}', 'Lucca', 'LU') returning id`).split('\n')[0];
  psql(`insert into public.clienti_periodicita (cliente_id, contratto_stato, data_inizio_contratto, data_fine_contratto) values (${q(cli)}, 'attivo', current_date - 100, current_date + 265)`);
  const prezzoCat = Number(psql(`select prezzo_cliente from public.prodotti_catalogo where id = ${q(e6)}`));
  const nuovoPrev = (stato, voci) => {
    const p = psql(`insert into public.preventivi (cliente_id, commerciale_id, stato, totale_imponibile, iva_perc, note, data_emissione)
      values (${q(cli)}, ${q(com.id)}, ${q(stato)}, 0, 22, ${q(ETICHETTA)}, current_date) returning id`).split('\n')[0];
    voci.forEach((v, i) => psql(`insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento, prodotto_id)
      values (${q(p)}, ${q(v.cat)}, ${q(v.desc)}, 'pz', ${v.q}, ${v.costo}, ${v.prezzo}, ${i + 1}, ${q(v.prod)})`));
    return p;
  };
  const p1 = nuovoPrev('bozza', [
    { cat: 'materiale', desc: 'Estintore a polvere 6 kg', q: 24, costo: 20, prezzo: prezzoCat, prod: e6 },
    { cat: 'servizio', desc: 'Controllo semestrale estintore', q: 10, costo: 4, prezzo: 9, prod: man }]);
  let c10 = null;
  if (!SENZA_SQL) c10 = calcolo(cli, e6, 10);
  const p3 = nuovoPrev('inviato_a_rappresentante', [
    { cat: 'materiale', desc: 'Estintore a polvere 6 kg', q: 10, costo: 20, prezzo: c10 ? c10.prezzo_proposto : prezzoCat, prod: e6 }]);
  psql(`update public.preventivi set inviato_a_rappresentante_il = now(), totale_imponibile = (select sum(quantita * prezzo_unitario) from public.preventivi_voci where preventivo_id = ${q(p3)}) where id = ${q(p3)}`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const giaOggi = x => x.dove === '/progetti_tecnici_allegati' && /uuid: "null"/.test(String(x.msg));
  const rifiutiAttesi = x => giaOggi(x) || /42501|403/.test(String(x.status)) || /42501/.test(String(x.msg));
  let fattura = null;
  try {
    // ── 1. Acquisti (commerciale): editor del preventivo ────────────────────
    const c = await apriSito(browser, url); sessioni.push(c); contaRpc(c);
    await login(c, com);
    await apriPreventivo(c, p1);
    await attendiQuiete(c.stato, 1500);
    const t0 = await testo(c, 'pvv-proposta-0'), t1 = await testo(c, 'pvv-proposta-1');
    if (SENZA_SQL) {
      if (t0 !== null || t1 !== null) KO('1: senza sql/121 righe del prezzo proposto: ' + t0 + ' / ' + t1);
      else righe.push('1. Acquisti senza sql/121: editor come prima (nessuna riga del prezzo proposto)');
    } else {
      const c24 = calcolo(cli, e6, 24);
      const p24 = Number(c24.prezzo_proposto), gq = Number(c24.prezzo_grandi_quantita), pf = Number(c24.prezzo_fascia);
      if (!t0 || !/Prezzo proposto/.test(t0) || t0.indexOf(eu(p24)) < 0 || !/senza scalini/.test(t0) || !/si può alzare, non abbassare/.test(t0)) KO('1: riga del prezzo proposto: ' + t0);
      else righe.push('1. Acquisti, voce 24 estintori 6 kg (sola fornitura): "' + t0.replace(/\s+/g, ' ').slice(0, 260) + '"');
      if (!(24 * p24 <= 25 * gq + 0.001 && p24 <= pf)) KO('1: 24 pz costano più di 25 in grandi quantità: ' + 24 * p24 + ' > ' + 25 * gq);
      else righe.push('   24 pz × ' + eu(p24) + ' = ' + eu(24 * p24) + ' ≤ 25 pz in grandi quantità × ' + eu(gq) + ' = ' + eu(25 * gq) + ' (fascia Cliente ' + eu(pf) + ')');
      if (!t1 || !/Voce di manutenzione: resta al prezzo del contratto/.test(t1)) KO('1: voce di manutenzione: ' + t1);
      else righe.push('   voce di manutenzione: "' + t1.trim() + '", prezzo 9,00 invariato');
      await c.page.screenshot({ path: path.join(CARTELLA_OUT, '1-acquisti-editor.png'), fullPage: true });
      // «Usa il prezzo proposto»: solo in memoria, nel database niente finché non si salva
      await c.page.evaluate(() => usaPropostaVocePreventivo(0));
      const usato = await c.page.evaluate(() => vociPreventivoDati[0].prezzo_unitario);
      const db0 = Number(psql(`select prezzo_unitario from public.preventivi_voci where preventivo_id = ${q(p1)} and ordinamento = 1`));
      if (Math.abs(usato - p24) > 0.001 || Math.abs(db0 - prezzoCat) > 0.001) KO('1: Usa il prezzo proposto: ' + usato + ' / database ' + db0);
      else righe.push('   «Usa il prezzo proposto» → ' + eu(usato) + ' nella voce; nel database resta ' + eu(db0) + ' finché non si preme 💾 Salva (nessuna riscrittura da sola)');
      // 30 pz → grandi quantità; reso a 20 → avviso e ricalcolo
      await c.page.evaluate(() => aggiornaCampoVocePreventivo(0, 'quantita', 30));
      await attendiQuiete(c.stato, 1200);
      await c.page.evaluate(() => usaPropostaVocePreventivo(0));
      const t30 = await testo(c, 'pvv-proposta-0');
      const pGq = await c.page.evaluate(() => vociPreventivoDati[0].prezzo_unitario);
      if (!/grandi quantità \(30/.test(t30 || '') || Math.abs(pGq - Number(calcolo(cli, e6, 30).prezzo_proposto)) > 0.001) KO('1: 30 pz in grandi quantità: ' + t30 + ' / ' + pGq);
      else righe.push('   30 pz: grandi quantità ' + eu(pGq) + ' (usata la proposta)');
      await c.page.evaluate(() => aggiornaCampoVocePreventivo(0, 'quantita', 20));
      await attendiQuiete(c.stato, 1200);
      const t20 = await testo(c, 'pvv-proposta-0');
      const c20 = calcolo(cli, e6, 20);
      if (!/scesa a 20/.test(t20 || '') || !/Ricalcolo proposto/.test(t20 || '') || (t20 || '').indexOf(eu(c20.prezzo_proposto)) < 0) KO('1: da 30 a 20 pz: ' + t20);
      else righe.push('   da 30 a 20 pz con il prezzo delle grandi quantità: "' + t20.split('\n').slice(-1)[0].replace(/\s+/g, ' ').slice(0, 240) + '"');
      const ancora = await c.page.evaluate(() => vociPreventivoDati[0].prezzo_unitario);
      if (Math.abs(ancora - pGq) > 0.001) KO('1: il prezzo è cambiato da solo: ' + ancora);
      await c.page.screenshot({ path: path.join(CARTELLA_OUT, '1-acquisti-reso-20.png'), fullPage: true });
      // agente al 10%: nessuna riga sotto costo / 0,61
      psql("update public.regole set valore = 10 where chiave = 'provvigione_forniture_perc'");
      await apriPreventivo(c, p1);
      await attendiQuiete(c.stato, 1500);
      const dieci = await c.page.evaluate(() => Object.values(PROPOSTE_EDITOR.righe).filter(x => x.applicabile).map(x => ({ p: x.prezzo_proposto, c: x.costo, perc: x.provvigione_perc, pav: x.pavimento })));
      const td = await testo(c, 'pvv-proposta-0');
      if (!dieci.length || dieci.some(x => x.p < x.c / 0.61 - 0.0001 || Number(x.perc) !== 10) || !/provvigione del venditore \(10%\)/.test(td || '')) KO('1: agente al 10%: ' + JSON.stringify(dieci) + ' ' + td);
      else righe.push('   agente al 10%: proposta ' + dieci.map(x => eu(x.p) + ' ≥ costo ' + eu(x.c) + ' / 0,61 = ' + eu(x.c / 0.61)).join(', ') + ' ("minimo ' + eu(dieci[0].pav) + ' con la provvigione del venditore (10%)")');
      psql("update public.regole set valore = 5 where chiave = 'provvigione_forniture_perc'");
      // parole interne: avviso nell'editor e prima del PDF
      await c.page.evaluate(() => aggiornaCampoVocePreventivo(1, 'descrizione', 'Piantana a pavimento per estintore'));
      const banner = await testo(c, 'pvv-parole-interne');
      if (!banner || !/«pavimento» \(voce 2\)/.test(banner)) KO('1: avviso delle parole interne nell\'editor: ' + banner);
      else righe.push('   parola interna in una voce: "' + banner.slice(0, 200) + '"');
    }
    // PDF del cliente (stessa funzione dell'editor, con i dati del preventivo)
    const pdfSporco = await pdfDatiEsterni(c, 'Consegna con fascia oraria concordata');
    const toastSporco = await c.page.evaluate(() => ge('toast').textContent);
    const pdfPulito = await pdfDatiEsterni(c, 'Consegna in 10 giorni');
    if (!pdfSporco || !pdfPulito) KO('PDF non generato');
    else if (SENZA_SQL) {
      if (!/fascia premium/.test(pdfPulito) || /parole interne/.test(toastSporco)) KO('PDF senza sql/121 diverso da prima');
      else righe.push('   PDF senza sql/121: come prima (condizioni generali invariate, nessun avviso)');
    } else {
      if (!/parole interne: «fascia» \(note\)/.test(toastSporco)) KO('PDF: avviso delle parole interne: ' + toastSporco);
      else righe.push('   PDF con "fascia oraria" nelle note: avviso "' + toastSporco.slice(0, 140) + '…", PDF generato lo stesso');
      const m = pdfPulito.match(PAROLE_VIETATE);
      if (m) KO('PDF di prova con la parola vietata «' + m[0] + '»');
      else if (!/gamma superiore/.test(pdfPulito)) KO('PDF di prova: manca "gamma superiore"');
      else righe.push('   PDF di prova: nessuna delle parole pavimento, fascia, quota di giro, integrazione ("fascia premium" → "gamma superiore")');
    }
    if (c.stato.erroriJs.length) KO('errori JavaScript di Acquisti: ' + c.stato.erroriJs.join(' | '));
    const reteC = c.stato.rete.filter(x => !giaOggi(x));
    if (reteC.length) KO('richieste in errore di Acquisti: ' + JSON.stringify(reteC.slice(0, 5)));
    if (SENZA_SQL && c.stato.rpcNuove) KO('1: senza sql/121 ' + c.stato.rpcNuove + ' richieste alle RPC nuove');
    await chiudi(c);

    // ── 2. rappresentante (390 px): sconto e console ──────────────────────
    const r = await apriSito(browser, url); sessioni.push(r); contaRpc(r);
    await r.page.setViewport({ width: 390, height: 844 });
    await login(r, rap);
    await r.page.evaluate(id => apriScontoRappresentante(id), p3);
    await attendiQuiete(r.stato, 1000);
    await r.page.type('#scr-perc', '20');
    await r.page.type('#scr-motivo', 'Cliente conteso (prova F16.43)');
    await attendiQuiete(r.stato, 1500);
    const ts = await testo(r, 'scr-proposte');
    if (SENZA_SQL) {
      if (ts) KO('2: senza sql/121 avviso nello sconto: ' + ts);
      else righe.push('2. rappresentante senza sql/121: finestra dello sconto come prima');
    } else {
      if (!ts || !/sotto il prezzo proposto/.test(ts) || !/può alzare il prezzo, non abbassarlo/.test(ts)) KO('2: avviso nello sconto: ' + ts);
      else righe.push('2. rappresentante (390 px), sconto del 20%: "' + ts.replace(/\s+/g, ' ').slice(0, 240) + '"');
      const salvabile = await r.page.evaluate(() => !ge('scr-salva').disabled);
      if (!salvabile) KO('2: lo sconto non si può più salvare (doveva essere solo un avviso)');
      await r.page.screenshot({ path: path.join(CARTELLA_OUT, '2-rappresentante-sconto-390.png'), fullPage: true });
      const cons = await r.page.evaluate(async (cli, altro, e6, p3) => {
        const nascosti = ['costo', 'costo_fonte', 'pavimento', 'provvigione_perc', 'provvigione_tipo', 'margine_minimo', 'con_venditore'];
        const a = await db.rpc('prezzo_proposto_riga', { p_cliente_id: cli, p_prodotto_id: e6, p_quantita: 24 });
        const b = await db.rpc('prezzo_proposto_riga', { p_cliente_id: altro, p_prodotto_id: e6, p_quantita: 24 });
        const p = await db.rpc('prezzi_proposti_preventivo', { p_preventivo: p3, p_sconto: 20 });
        const d = await db.rpc('prezzi_proposti_righe', { p_preventivo_id: p3, p_cliente_id: null, p_righe: [{ chiave: 0, prodotto_id: e6, quantita: 24 }] });
        const ri = await db.rpc('ricontrollo_grandi_quantita_fattura', { p_fattura_id: '00000000-0000-0000-0000-000000000000' });
        const campi = [].concat(a.data ? nascosti.filter(k => k in a.data) : ['riga: ' + (a.error && a.error.message)],
          ((p.data && p.data.righe) || []).flatMap(x => nascosti.filter(k => k in x)),
          ((d.data && d.data.righe) || []).flatMap(x => nascosti.filter(k => k in x)));
        return { campi: campi.join(',') || 'nessuno', altro: b.error ? b.error.code : 'letto', sotto: p.data ? p.data.sotto_proposto : p.error.message,
                 ricontrollo: ri.error ? ri.error.code : 'letto', costi: [a.data && a.data.costi, p.data && p.data.costi, d.data && d.data.costi].join(',') };
      }, cli, altro, e6, p3);
      if (cons.campi !== 'nessuno' || cons.altro !== '42501' || cons.sotto !== true || cons.ricontrollo !== '42501' || cons.costi !== 'false,false,false') KO('2: console del rappresentante: ' + JSON.stringify(cons));
      else righe.push('   console: nessun costo, pavimento o provvigione nelle risposte (campi trovati: ' + cons.campi + '), cliente non suo ' + cons.altro + ', ricontrollo ' + cons.ricontrollo);
      const gia = await r.page.evaluate(async e6 => { const x = await db.from('prodotti_catalogo').select('costo_fasce,costo_ultimo').eq('id', e6); return x.error ? x.error.code : JSON.stringify(x.data); }, e6);
      righe.push('   GIÀ OGGI (non di sql/121): il catalogo si legge da tutti (policy cat_select), anche costo_fasce e costo_ultimo: ' + gia);
    }
    if (r.stato.erroriJs.length) KO('errori JavaScript del rappresentante: ' + r.stato.erroriJs.join(' | '));
    const reteR = r.stato.rete.filter(x => !rifiutiAttesi(x));
    if (reteR.length) KO('richieste in errore del rappresentante: ' + JSON.stringify(reteR.slice(0, 5)));
    if (SENZA_SQL && r.stato.rpcNuove) KO('2: senza sql/121 richieste alle RPC nuove');
    await chiudi(r);

    // ── 3. segreteria: DDT e reso sotto la soglia ────────────────────────
    const g = await apriSito(browser, url); sessioni.push(g); contaRpc(g);
    await login(g, seg);
    await g.page.evaluate(() => openM('m-ddt'));
    await attendiQuiete(g.stato, 1500);
    await g.page.evaluate(cli => {
      const sel = ge('ddt-cli');
      if (!Array.prototype.some.call(sel.options, o => o.value === cli)) { const o = document.createElement('option'); o.value = cli; o.textContent = 'Prova'; sel.appendChild(o); }
      sel.value = cli; sel.onchange();
    }, cli);
    await attendiQuiete(g.stato, 1500);
    await g.page.evaluate(async e6 => { if (!_catalogo.find(p => p.id === e6)) { const x = await db.from('prodotti_catalogo').select('*').eq('id', e6).single(); _catalogo.push(x.data); } await aggiungiDaCatalogo(e6); }, e6);
    await attendiQuiete(g.stato, 800);
    await g.page.evaluate(() => { _ddtRighe[0].quantita = 24; aggiornaRiga(0, 'quantita', 24); });
    await attendiQuiete(g.stato, 1500);
    const tddt = await testo(g, 'ddt-riga-proposta-0');
    const prezzoDdt = await g.page.evaluate(() => _ddtRighe[0].prezzo_unitario);
    const catCli = Number(psql(`select prezzo_cliente from public.prodotti_catalogo where id = ${q(e6)}`));
    if (Math.abs(prezzoDdt - catCli) > 0.001) KO('3: il prezzo del DDT non è quello di oggi (fascia cliente del catalogo ' + catCli + '): ' + prezzoDdt);
    if (SENZA_SQL) {
      if (tddt) KO('3: senza sql/121 proposta nel DDT: ' + tddt);
      else righe.push('3. segreteria senza sql/121: DDT come prima (prezzo ' + eu(prezzoDdt) + ')');
    } else {
      const c24 = calcolo(cli, e6, 24);
      if (!tddt || tddt.indexOf(eu(c24.prezzo_proposto)) < 0 || !/non più del totale di 25/.test(tddt)) KO('3: proposta nel DDT: ' + tddt);
      else righe.push('3. segreteria, DDT con 24 estintori: prezzo del DDT ' + eu(prezzoDdt) + ' (come oggi) e accanto "' + tddt.replace(/\s+/g, ' ') + '"');
      await g.page.screenshot({ path: path.join(CARTELLA_OUT, '3-segreteria-ddt.png'), fullPage: true });
      await g.page.evaluate(() => usaPropostaDDT(0));
      const dopo = await g.page.evaluate(() => _ddtRighe[0].prezzo_unitario);
      if (Math.abs(dopo - c24.prezzo_proposto) > 0.001) KO('3: «Usa» nel DDT: ' + dopo);
      else righe.push('   «Usa» → ' + eu(dopo) + ' (scelto da chi fa il DDT)');
    }
    await g.page.evaluate(() => closeM('m-ddt'));
    // fattura di 30 estintori in grandi quantità, poi reso di 10 con la nota di credito parziale
    const gq30 = SENZA_SQL ? 30 : Number(calcolo(cli, e6, 30).prezzo_grandi_quantita);
    const ddt = psql(`insert into public.ddt (cliente_id, tecnico_id, data_emissione) values (${q(cli)}, ${q(tec.id)}, current_date - 10) returning id`).split('\n')[0];
    psql(`insert into public.ddt_righe (ddt_id, posizione, descrizione, quantita, prezzo_unitario, prodotto_id) values (${q(ddt)}, 1, 'Estintori 6 kg prova F16.43', 30, ${gq30}, ${q(e6)})`);
    const tot = Math.round(30 * gq30 * 100) / 100, iva = Math.round(tot * 22) / 100;
    fattura = psqlAdmin(`set session_replication_role = replica; insert into public.fatture (cliente_id, numero, anno, progressivo, data_emissione, imponibile, totale_imponibile, totale_iva, totale, iva_perc, stato, stato_pagamento, tipo_documento, origine, split_payment)
      values (${q(cli)}, 'PRV1643/${SUFFISSO}', extract(year from current_date)::int, 98${SUFFISSO}, current_date - 10, ${tot}, ${tot}, ${iva}, ${tot + iva}, 22, 'emessa', 'da_pagare', 'fattura', 'vendita', false) returning id`).split('\n').filter(x => /^[0-9a-f-]{36}$/.test(x))[0];
    const rigaF = psqlAdmin(`set session_replication_role = replica; insert into public.fatture_righe (fattura_id, ordine_riga, descrizione, quantita, unita_misura, prezzo_unitario, totale_riga, ddt_id)
      values (${q(fattura)}, 1, 'Estintori 6 kg prova F16.43', 30, 'pz', ${gq30}, ${tot}, ${q(ddt)}) returning id`).split('\n').filter(x => /^[0-9a-f-]{36}$/.test(x))[0];
    psqlAdmin(`set session_replication_role = replica; insert into public.fatture_scadenze (fattura_id, numero_rata, data_scadenza, importo, stato) values (${q(fattura)}, 1, current_date + 20, ${tot + iva}, 'aperta')`);
    const nc = await g.page.evaluate(async (f, riga, prezzo) => {
      const x = await db.rpc('emetti_nota_credito_parziale', { p_fattura_id: f, p_data: dataLocaleISO(), p_motivo: 'Reso di 10 estintori (prova F16.43)', p_righe: [{ riga_id: riga, quantita: 10, prezzo_unitario: prezzo }] });
      return x.error ? 'errore ' + x.error.message : 'emessa';
    }, fattura, rigaF, gq30);
    if (nc !== 'emessa') KO('3: nota di credito parziale: ' + nc);
    const ric = await g.page.evaluate(async f => {
      if (typeof ricontrolloGrandiQuantitaDopoReso !== 'function' || !propostePronteSito()) return null;
      const d = await ricontrolloGrandiQuantitaDopoReso(f);
      return { d, toast: ge('toast').textContent };
    }, fattura);
    if (SENZA_SQL) {
      if (ric) KO('3: senza sql/121 ricontrollo del reso');
      else righe.push('   reso di 10 su 30 senza sql/121: nota di credito come prima, nessun ricontrollo');
    } else {
      const av = psql(`select count(*) || '|' || coalesce(max(destinatario_id::text), '') || '|' || coalesce(max(testo), '') from public.avvisi where tipo = 'grandi_quantita_reso' and rif_id = ${q(fattura)}`);
      if (!ric || !ric.d || !(ric.d.righe || []).length || !/scende sotto le grandi quantità \(30 → 20, soglia 25\)/.test(ric.toast) || !av.startsWith('1|' + rap.id + '|')) KO('3: ricontrollo del reso: ' + JSON.stringify(ric) + ' / ' + av);
      else righe.push('   nota di credito di 10 su 30 → "' + ric.toast.slice(0, 200) + '"; avviso al rappresentante: "' + av.split('|')[2].slice(0, 220) + '"');
      const fDopo = psql(`select totale_imponibile from public.fatture where id = ${q(fattura)}`);
      if (Number(fDopo) !== tot) KO('3: la fattura è cambiata: ' + fDopo);
    }
    if (g.stato.erroriJs.length) KO('errori JavaScript della segreteria: ' + g.stato.erroriJs.join(' | '));
    const reteG = g.stato.rete.filter(x => !rifiutiAttesi(x));
    if (reteG.length) KO('richieste in errore della segreteria: ' + JSON.stringify(reteG.slice(0, 5)));
    if (SENZA_SQL && g.stato.rpcNuove) KO('3: senza sql/121 richieste alle RPC nuove');
    await chiudi(g);

    // ── 4. titolare: avviso del reso e Regole ────────────────────────────
    const t = await apriSito(browser, url); sessioni.push(t); contaRpc(t);
    await login(t, tit);
    const pronto = await t.page.evaluate(() => propostePrezzoPronte());
    if (pronto !== !SENZA_SQL) KO('4: propostePrezzoPronte() = ' + pronto);
    await apriPreventivo(t, p1);
    const tt = await testo(t, 'pvv-proposta-0');
    if (SENZA_SQL ? tt !== null : !/Prezzo proposto/.test(tt || '')) KO('4: titolare editor: ' + tt);
    else righe.push(SENZA_SQL ? '4. titolare senza sql/121: editor come prima' : '4. titolare: stessa riga del prezzo proposto ("' + (tt || '').split('\n')[0].replace(/\s+/g, ' ').slice(0, 120) + '")');
    if (t.stato.erroriJs.length) KO('errori JavaScript del titolare: ' + t.stato.erroriJs.join(' | '));
    const reteT = t.stato.rete.filter(x => !giaOggi(x));
    if (reteT.length) KO('richieste in errore del titolare: ' + JSON.stringify(reteT.slice(0, 5)));
    if (SENZA_SQL && t.stato.rpcNuove) KO('4: senza sql/121 richieste alle RPC nuove');
    await chiudi(t);
    if (!SENZA_SQL) {
      const avR = await rest('/avvisi?select=id,testo&tipo=eq.grandi_quantita_reso&rif_id=eq.' + fattura, tokenDi(rap));
      if (avR.length !== 1 || /costo|pavimento/i.test(avR[0].testo)) KO('4: avviso letto dal rappresentante: ' + JSON.stringify(avR));
      else righe.push('   il rappresentante legge il suo avviso (senza costi né pavimento)');
    }

    // ── 5. ruoli non ammessi: capo tecnico (console) e tecnico (database) ──
    const k = await apriSito(browser, url); sessioni.push(k); contaRpc(k);
    await login(k, ct);
    if (!SENZA_SQL) {
      const cons = await k.page.evaluate(async (cli, e6) => {
        const a = await db.rpc('prezzo_proposto_riga', { p_cliente_id: cli, p_prodotto_id: e6, p_quantita: 24 });
        const b = await db.rpc('prezzi_proposti_righe', { p_preventivo_id: null, p_cliente_id: cli, p_righe: [] });
        return [a.error ? a.error.code : 'letto', b.error ? b.error.code : 'letto'].join(',');
      }, cli, e6);
      if (cons !== '42501,42501') KO('5: capo tecnico da console: ' + cons);
      else righe.push('5. capo tecnico da console: prezzo_proposto_riga e prezzi_proposti_righe → ' + cons);
      const tk = await rest('/rpc/prezzo_proposto_riga', tokenDi(tec), { metodo: 'POST', corpo: { p_cliente_id: cli, p_prodotto_id: e6, p_quantita: 1 } }).then(() => 'letto').catch(e => e.message);
      if (!/42501|403/.test(tk)) KO('5: tecnico: ' + tk);
      else righe.push('   tecnico dal database: ' + tk.slice(0, 110));
    } else righe.push('5. capo tecnico senza sql/121: nessuna richiesta nuova');
    if (k.stato.erroriJs.length) KO('errori JavaScript del capo tecnico: ' + k.stato.erroriJs.join(' | '));
    if (SENZA_SQL && k.stato.rpcNuove) KO('5: senza sql/121 richieste alle RPC nuove');
    await chiudi(k);
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      psql("update public.regole set valore = 5 where chiave = 'provvigione_forniture_perc'");
      const clienti = psql(`select string_agg(quote_literal(id::text), ',') from public.clienti where ragione_sociale like 'PROVA F16.43 % ${SUFFISSO}'`);
      if (clienti) {
        psql(`delete from public.avvisi where tipo = 'grandi_quantita_reso' and rif_id in (select id::text from public.fatture where cliente_id::text in (${clienti}))`);
        psqlAdmin(`set session_replication_role = replica; delete from public.fatture_scadenze where fattura_id in (select id from public.fatture where cliente_id::text in (${clienti})); delete from public.fatture_righe where fattura_id in (select id from public.fatture where cliente_id::text in (${clienti})); delete from public.fatture where cliente_id::text in (${clienti}); delete from public.ddt_righe where ddt_id in (select id from public.ddt where cliente_id::text in (${clienti})); delete from public.ddt where cliente_id::text in (${clienti})`);
        psql(`delete from public.preventivi where cliente_id::text in (${clienti})`);
        psql(`delete from public.clienti_periodicita where cliente_id::text in (${clienti})`);
        psql(`delete from public.clienti where id::text in (${clienti})`);
      }
      psql(`delete from public.prodotti_catalogo where codice in ('PRV1643E6-${SUFFISSO}', 'PRV1643MA-${SUFFISSO}')`);
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/121)' : ' (con sql/121)'));
  process.exit(0);
})();
