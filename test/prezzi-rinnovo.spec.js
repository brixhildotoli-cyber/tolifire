#!/usr/bin/env node
// sql/122 - F16.44: passaggio dal prezzo storico al nuovo listino al rinnovo
// del contratto (js/145; agganci in js/39: riga sotto i Contratti in
// scadenza e riquadro nella scheda del cliente).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>, con
// sql/94, 96, 118, 119 e 122).
// I numeri del piano: contratto con il controllo a 3,00 € (costo 2,50,
// venditore al 10%) → minimo 4,10 €, aumento del cliente +36,67% oltre il
// tetto del 25%; contratto in grandi quantità senza tempi reali.
//  1. rappresentante (390 px): sotto il contratto «in attesa della decisione
//     del titolare», nessun numero; da console proposte rifiutate (42501),
//     tabella vuota, cliente non suo 42501, risposta senza costi né minimi
//     (anche prezzi_bloccati_cliente e prezzo_proposto_riga).
//  2. titolare: ⚖️ Decisioni con «Prezzi dei contratti al rinnovo» e «in
//     attesa dei tempi reali»; elenco con 3,00 / minimo 4,10 / +36,67% oltre
//     il tetto; contratto GQ senza scelte; «🟡 Prezzo intermedio» 3,75 € fino
//     al 30/06 con il ritorno al minimo → righe nuove, DDT 3,00 / 3,75 / 4,10
//     alle date; riga in giallo sotto il contratto.
//  3. rappresentante: avviso, prezzi decisi in giallo, «📄 Lettera dei
//     prezzi del rinnovo» (PDF) segnata nel database.
//  4. segreteria: riquadro nella scheda; capo tecnico (ruolo non ammesso)
//     nessuna riga e 42501 da console; tecnico 42501 dal database.
// Con RINNOVO_SENZA_SQL=1 (copia senza sql/122, o dopo il ROLLBACK): niente
// righe né fonti, nessuna richiesta alle RPC nuove, nessun errore.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node prezzi-rinnovo.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-prezzi-rinnovo');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.44';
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

// ── Prova F16.44 ───────────────────────────────────────────────────────
const SENZA_SQL = CONF.RINNOVO_SENZA_SQL === '1';
const SUFFISSO = String(Date.now()).slice(-6);
const COD_C = 'PRV1644C-' + SUFFISSO, COD_E = 'PRV1644E-' + SUFFISSO;
const RE_RPC_NUOVE = /\/rpc\/(proposte_prezzi_rinnovo|prezzi_rinnovo_clienti|decidi_prezzi_rinnovo|lettera_rinnovo_prezzi|segna_lettera_rinnovo_prezzi)/;
const piuGiorni = n => psql(`select (current_date + ${Number(n)})::text`);

function contaRpc(s) {
  s.stato.rpcNuove = 0;
  s.page.on('request', r => { if (RE_RPC_NUOVE.test(r.url())) s.stato.rpcNuove++; });
}
function scaricati() {
  const d = path.join(CARTELLA_OUT, 'download');
  return fs.existsSync(d) ? fs.readdirSync(d).filter(f => /\.pdf$/i.test(f)) : [];
}
async function aspettaPdf(prima, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 15000)) {
    const nuovi = scaricati().filter(f => !prima.includes(f) && /Prezzi_rinnovo/.test(f));
    if (nuovi.length) return nuovi[0];
    await attendi(300);
  }
  return null;
}
// Cliente con contratto: una voce collegata al prodotto
function creaContratto(nome, rap, fine, prodotto, articolo, quantita, prezzo) {
  const cli = psql(`insert into public.clienti (ragione_sociale, rappresentante_id, indirizzo, cap, citta, provincia, pec) values ('${nome} ${SUFFISSO}', ${rap ? "'" + rap + "'" : 'null'}, 'Via di Prova 1', '56100', 'Pisa', 'PI', 'prova@pec.invalid') returning id`).split('\n')[0];
  const prev = psql(`insert into public.preventivi (cliente_id, stato, data_emissione) values ('${cli}', 'bozza', current_date - 320) returning id`).split('\n')[0];
  psql(`insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
        values ('${prev}', 'materiale', '${articolo}', 'pz', ${quantita}, 0, ${prezzo}, 1)`);
  psql(`insert into public.clienti_periodicita (cliente_id, data_inizio_contratto, data_fine_contratto, preventivo_id, contratto_stato)
        values ('${cli}', current_date - 300, ${fine}, '${prev}', 'attivo')`);
  return cli;
}
async function testoBox(s, id) {
  await s.page.evaluate(() => caricaContrattiInScadenzaDashboard());
  await attendiQuiete(s.stato, 1500);
  return s.page.evaluate(id => {
    const b = ge(id), n = x => String(x).replace(/\u00a0/g, ' ');
    return { testo: b ? n(b.innerText) : null, righe: Array.from(document.querySelectorAll('.prr-riga')).map(e => ({ cli: e.dataset.cli, testo: n(e.innerText), giallo: !!e.querySelector('.al2.w') })) };
  }, id);
}

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const con122 = psql("select count(*) from pg_class where oid = to_regclass('public.proposte_rinnovo_prezzi')") === '1';
  const con119 = psql("select count(*) from pg_class where oid = to_regclass('public.prezzi_contratto')") === '1';
  if (SENZA_SQL && con122) fermati('RINNOVO_SENZA_SQL=1 ma sql/122 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con122) fermati('sql/122 non eseguito nel database di prova (o RINNOVO_SENZA_SQL=1)');
  if (!con119) fermati('serve sql/119 (prezzi bloccati) nel database di prova');
  const artC = 'Controllo semestrale estintore prova F16.44 ' + SUFFISSO, artE = 'Estintore a polvere 6 kg prova F16.44 ' + SUFFISSO;
  const pC = psql(`insert into public.prodotti_catalogo (codice, articolo, um, listino_base, categoria, foglio, attivo, costo_ultimo) values ('${COD_C}', '${artC}', 'NR', 2.5, 'PROVA F16.44', 'Prova F16.44', true, 2.5) returning id`).split('\n')[0];
  const pE = psql(`insert into public.prodotti_catalogo (codice, articolo, um, listino_base, categoria, foglio, attivo, costo_ultimo, fascia_attiva, soglia_gq) values ('${COD_E}', '${artE}', 'NR', 20, 'PROVA F16.44', 'Prova F16.44', true, 20, true, 20) returning id`).split('\n')[0];

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), seg = primo('segreteria'), rap = primo('rappresentante'), ct = primo('capo_tecnico'), tec = primo('tecnico');
  const cA = creaContratto('PROVA F16.44 A piano', rap.id, 'current_date + 59', pC, artC, 10, 3.00);
  const cB = creaContratto('PROVA F16.44 B grandi quantita', rap.id, 'current_date + 50', pE, artE, 25, 25);
  const cG = creaContratto('PROVA F16.44 G non suo', null, 'current_date + 30', pC, artC, 10, 3.00);
  // storico dei 12 mesi di A: fattura registrata a 3,00
  const fat = psql(`insert into public.fatture (cliente_id, data_emissione, stato, tipo_documento, split_payment, imponibile) values ('${cA}', current_date - 60, 'bozza', 'fattura', false, 30) returning id`).split('\n')[0];
  psql(`insert into public.fatture_righe (fattura_id, descrizione, quantita, prezzo_unitario) values ('${fat}', '${artC}', 10, 3.00)`);
  psql(`update public.fatture set stato = 'emessa', numero = 'PRV1644/${SUFFISSO}', anno = 1990, progressivo = ${Number(SUFFISSO)} where id = '${fat}'`);
  const prezzo = (cli, d) => Number(psql(`select (public.prezzi_contratto_cliente_calcolo('${cli}', ${d}) -> 'voci' -> 0 ->> 'prezzo_unitario')`));
  const prima = [0, 60, 200, 400].map(n => psql(`select string_agg(public.prezzi_contratto_cliente_calcolo(cliente_id, current_date + ${n})::text, '|' order by cliente_id) from public.clienti_periodicita`));

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const consoleRifiuti = x => /42501|403/.test(String(x.status)) || /rpc\/(proposte_prezzi_rinnovo|prezzi_rinnovo_clienti|decidi_prezzi_rinnovo|lettera_rinnovo_prezzi)/.test(x.dove) || /proposte_rinnovo_prezzi/.test(x.dove);
  try {
    // ── 1. rappresentante a 390 px ───────────────────────────────────────
    const r = await apriSito(browser, url); sessioni.push(r); contaRpc(r);
    await r.page.setViewport({ width: 390, height: 844 });
    await login(r, rap);
    const pronto = await r.page.evaluate(() => typeof prezziRinnovoPronti === 'function' && prezziRinnovoPronti());
    if (pronto !== !SENZA_SQL) KO('1: prezziRinnovoPronti() = ' + pronto);
    let b = await testoBox(r, 'rap-contratti-scadenza');
    if (SENZA_SQL) {
      if (b.righe.length || /Prezzi al rinnovo/.test(b.testo || '')) KO('1: senza sql/122 righe dei prezzi al rinnovo: ' + JSON.stringify(b.righe));
      else righe.push('1. rappresentante senza sql/122: Contratti in scadenza come prima (' + ((b.testo || '').match(/Contratti in scadenza \(\d+\)/) || ['—'])[0] + '), nessuna riga 🏷️');
    } else {
      const rA = b.righe.find(x => x.cli === cA);
      if (!rA || !/in attesa della decisione del titolare/.test(rA.testo) || /4,10|minimo|36,67|costo/i.test(rA.testo)) KO('1: riga di A per il rappresentante: ' + JSON.stringify(rA));
      else righe.push('1. rappresentante (390 px), Contratti in scadenza: "' + rA.testo.replace(/\s+/g, ' ') + '"');
      const rB = b.righe.find(x => x.cli === cB);
      if (!rB || !/in attesa della decisione del titolare/.test(rB.testo) || /tempi reali|grandi/.test(rB.testo)) KO('1: riga di B (GQ) per il rappresentante: ' + JSON.stringify(rB));
      else righe.push('   contratto in grandi quantità: stessa dicitura (nessun motivo interno)');
      if (/4,10|36,67|2,50/.test(b.testo || '')) KO('1: numeri interni nella dashboard del rappresentante');
      await r.page.screenshot({ path: path.join(CARTELLA_OUT, '1-rappresentante-390.png'), fullPage: true });
      const cons = await r.page.evaluate(async (a, g, pc) => {
        const p = await db.rpc('proposte_prezzi_rinnovo');
        const t = await db.from('proposte_rinnovo_prezzi').select('id, voci');
        const v = await db.from('prezzo_storico_cliente').select('prezzo').limit(1);
        const n = await db.rpc('prezzi_rinnovo_clienti', { p_clienti: [a, g] });
        const s = await db.rpc('prezzi_rinnovo_clienti', { p_clienti: [a] });
        const l = await db.rpc('lettera_rinnovo_prezzi', { p_cliente_id: a });
        const d = await db.rpc('decidi_prezzi_rinnovo', { p_id: '00000000-0000-0000-0000-000000000000', p_scelta: 'lascia', p_motivo: 'prova' });
        const pb = await db.rpc('prezzi_bloccati_cliente', { p_cliente_id: a });
        const pp = await db.rpc('prezzo_proposto_riga', { p_cliente_id: a, p_prodotto_id: pc, p_quantita: 10 });
        const tutto = JSON.stringify([s.data, l.data, pb.data, pp.data]);
        return { proposte: p.error ? p.error.code : 'lette', tabella: t.error ? t.error.code : (t.data || []).length + ' righe', vista: v.error ? (v.error.code || 'rifiutata') : 'letta',
          nonSuo: n.error ? n.error.code : 'letto', suo: s.error ? s.error.code : s.data[0].stato, lettera: l.error ? l.error.code : String(l.data),
          decidi: d.error ? d.error.code : 'deciso', interni: [['prezzi_rinnovo_clienti', s.data], ['lettera', l.data], ['prezzi_bloccati_cliente', pb.data], ['prezzo_proposto_riga', pp.data]].map(([nome, x]) => { const m = JSON.stringify(x).match(nome === 'prezzi_rinnovo_clienti' || nome === 'lettera' ? /pavimento|costo|"4\.1|2\.5|36\.67|aumento_perc":\s*[0-9]|provvigione|"motivo":"[^"]*/g : /"(pavimento|costo|minimo|provvigione)[a-z_]*":\s*"?[0-9]|"4\.1\b|"?2\.5\b|36\.67/g); return m ? nome + ': ' + m.join(',') + ' in ' + JSON.stringify(x).slice(0, 400) : ''; }).filter(Boolean).join(' / ') || 'nessuno' };
      }, cA, cG, pC);
      if (cons.proposte !== '42501' || cons.tabella !== '0 righe' || cons.vista === 'letta' || cons.nonSuo !== '42501' || cons.suo !== 'in_attesa_titolare' || cons.lettera !== 'null' || cons.decidi !== '42501' || cons.interni !== 'nessuno') KO('1: console del rappresentante: ' + JSON.stringify(cons));
      else righe.push('   console: proposte ' + cons.proposte + ', tabella ' + cons.tabella + ', vista ' + cons.vista + ', cliente non suo ' + cons.nonSuo + ', decisione ' + cons.decidi + ', lettera ' + cons.lettera + '; costi/minimi in prezzi_rinnovo_clienti, lettera, prezzi_bloccati_cliente, prezzo_proposto_riga: ' + cons.interni);
    }
    if (r.stato.erroriJs.length) KO('errori JavaScript del rappresentante: ' + r.stato.erroriJs.join(' | '));
    const reteR = r.stato.rete.filter(x => !consoleRifiuti(x) && !/prezzo_storico_cliente|prezzo_proposto_riga|prezzi_bloccati_cliente/.test(x.dove));
    if (reteR.length) KO('richieste in errore del rappresentante: ' + JSON.stringify(reteR.slice(0, 5)));
    if (SENZA_SQL && r.stato.rpcNuove) KO('1: senza sql/122 ' + r.stato.rpcNuove + ' richieste alle RPC nuove');
    await chiudi(r);

    // ── 2. titolare ──────────────────────────────────────────────────────
    const t = await apriSito(browser, url); sessioni.push(t); contaRpc(t);
    await login(t, tit);
    await t.page.evaluate(() => gotoPage('decisioni'));
    await attendiQuiete(t.stato, 2500);
    await t.page.waitForFunction(() => !/Controllo cosa aspetta/.test((ge('dec-elenco') || {}).innerText || ''), { timeout: 30000 });
    const dec = await t.page.evaluate(() => ({ testo: ge('dec-elenco').innerText,
      i: DECISIONI.righe.findIndex(r => r.genere === 'fonte' && r.f.id === 'prezzi-rinnovo'),
      gq: DECISIONI.righe.findIndex(r => r.genere === 'fonte' && r.f.id === 'prezzi-rinnovo-tempi') }));
    let dal = null, fino = null;
    if (SENZA_SQL) {
      if (dec.i !== -1 || dec.gq !== -1 || /al rinnovo/.test(dec.testo)) KO('2: senza sql/122 la fonte compare in Decisioni');
      else righe.push('2. titolare senza sql/122: Decisioni senza le righe dei prezzi al rinnovo');
      b = await testoBox(t, 'tit-contratti-scadenza');
      if (b.righe.length) KO('2: senza sql/122 righe sotto i contratti del titolare');
      else righe.push('   Contratti in scadenza come prima');
    } else {
      if (dec.i === -1 || dec.gq === -1) KO('2: fonti dei prezzi al rinnovo non in Decisioni: ' + dec.testo.slice(0, 300));
      else righe.push('2. titolare, ⚖️ Decisioni: "' + (dec.testo.match(/Prezzi dei contratti al rinnovo[^\n]*/) || [''])[0] + '" e "' + (dec.testo.match(/In attesa dei tempi reali: nessun aumento[^\n]*/) || [''])[0].slice(0, 120) + '"');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '2-titolare-decisioni.png'), fullPage: true });
      await t.page.evaluate(i => vaiRigaDecisioni(i), dec.i);
      await attendiQuiete(t.stato, 1500);
      const lista = await t.page.evaluate(a => {
        const ps = PREZZI_RINNOVO.proposte.proposte || [];
        const i = ps.findIndex(p => p.cliente_id === a);
        return { i, testo: ge('prre-elenco').innerText, card: i >= 0 ? ge('prre-' + ps[i].id).innerText.replace(/\u00a0/g, ' ') : '', p: ps[i] };
      }, cA);
      const cardB = await t.page.evaluate(bb => { const p = (PREZZI_RINNOVO.proposte.proposte || []).find(x => x.cliente_id === bb); return p ? { testo: ge('prre-' + p.id).innerText, bottoni: ge('prre-' + p.id).querySelectorAll('button').length } : null; }, cB);
      if (lista.i < 0 || !/oggi 3,00 € · minimo 4,10 €/.test(lista.card) || !/\+36,67% oltre il tetto del 25%/.test(lista.card) || !/ultimi 12 mesi 3,00 €/.test(lista.card) || !/Applica tutto/.test(lista.card)) KO('2: proposta di A: ' + lista.card);
      else righe.push('   «Apri ›» A: "' + lista.card.replace(/\s+/g, ' ').slice(0, 330) + '"');
      if (!cardB || !/In attesa dei tempi reali: nessun aumento/.test(cardB.testo) || /Applica|intermedio|Lascia/.test(cardB.testo)) KO('2: contratto GQ: ' + JSON.stringify(cardB));
      else righe.push('   B in grandi quantità: "' + cardB.testo.replace(/\s+/g, ' ').slice(0, 200) + '" (nessuna scelta)');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '2-titolare-proposte.png'), fullPage: true });
      dal = String(lista.p.decorrenza).slice(0, 10);
      fino = psql(`select case when make_date(extract(year from '${dal}'::date)::int, 6, 30) >= '${dal}'::date then make_date(extract(year from '${dal}'::date)::int, 6, 30) else make_date(extract(year from '${dal}'::date)::int + 1, 6, 30) end`);
      await t.page.evaluate(i => apriDecisionePrezziRinnovo(i, 'intermedio'), lista.i);
      const form = await t.page.evaluate(() => ({ prezzo: document.querySelector('#prrd-voci input').value, min: ge('prrd-fino').min, max: ge('prrd-fino').max, poi: ge('prrd-poi').checked }));
      if (form.prezzo !== '3.75' || form.min !== dal || form.poi !== false) KO('2: finestra del prezzo intermedio: ' + JSON.stringify(form));
      else righe.push('   «🟡 Prezzo intermedio»: proposto 3,75 € (+25%), dal ' + dal + ' al massimo al ' + form.max + ', ritorno al minimo NON spuntato di partenza');
      await t.page.evaluate(f => { ge('prrd-fino').value = f; ge('prrd-poi').checked = true; }, fino);
      await t.page.evaluate(() => confermaDecisionePrezziRinnovo()); // senza motivo
      await attendiQuiete(t.stato, 800);
      if (psql(`select stato from public.proposte_rinnovo_prezzi where cliente_id = '${cA}'`) !== 'da_decidere') KO('2: decisione senza motivo salvata');
      await t.page.type('#prrd-motivo', 'Cliente storico: aumento in due passi (prova F16.44)');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '2-titolare-intermedio.png') });
      await t.page.evaluate(() => confermaDecisionePrezziRinnovo());
      await attendiQuiete(t.stato, 1800);
      const righeDb = psql(`select string_agg(prezzo || '|' || valido_dal || '|' || origine, ',' order by valido_dal) from public.prezzi_contratto where cliente_id = '${cA}'`);
      const atteso = '3|' + psql("select (current_date - 300)::text") + '|preventivo,3.75|' + dal + '|adeguamento,4.10|' + psql(`select ('${fino}'::date + 1)::text`) + '|adeguamento';
      if (righeDb !== atteso) KO('2: righe del contratto: ' + righeDb + ' (attese ' + atteso + ')');
      else righe.push('   confermato con il motivo: prezzi_contratto ' + righeDb);
      const pz = [prezzo(cA, 'current_date'), prezzo(cA, `'${dal}'::date - 1`), prezzo(cA, `'${dal}'::date`), prezzo(cA, `'${fino}'::date`), prezzo(cA, `'${fino}'::date + 1`)];
      if (pz.join() !== '3,3,3.75,3.75,4.1') KO('2: prezzo del contratto alle date: ' + pz.join());
      else righe.push('   prezzo del contratto (DDT): oggi 3,00, ' + psql(`select ('${dal}'::date - 1)::text`) + ' 3,00, ' + dal + ' 3,75, ' + fino + ' 3,75, giorno dopo 4,10');
      const dopo = [0, 60, 200, 400].map(n => psql(`select string_agg(public.prezzi_contratto_cliente_calcolo(cliente_id, current_date + ${n})::text, '|' order by cliente_id) from public.clienti_periodicita where cliente_id <> '${cA}'`));
      const primaSenzaA = [0, 60, 200, 400].map((n, k) => prima[k].split('|').filter(x => !x.includes(psql(`select preventivo_id from public.clienti_periodicita where cliente_id = '${cA}'`))).join('|'));
      if (prima[0] !== psql(`select string_agg(public.prezzi_contratto_cliente_calcolo(cliente_id, current_date)::text, '|' order by cliente_id) from public.clienti_periodicita`)) KO('2: oggi i prezzi dei contratti sono cambiati');
      else if (dopo.join('#') !== primaSenzaA.join('#')) KO('2: prezzi degli altri contratti cambiati');
      else righe.push('   prezzi_contratto_cliente: oggi identica per ogni contratto della copia, gli altri contratti identici anche a +60/+200/+400 giorni');
      b = await testoBox(t, 'tit-contratti-scadenza');
      const tA = b.righe.find(x => x.cli === cA);
      if (!tA || !tA.giallo || !/3,00 € → 3,75 €.*prezzo intermedio fino al .*poi 4,10 €/s.test(tA.testo)) KO('2: riga di A dopo la decisione: ' + JSON.stringify(tA));
      else righe.push('   Contratti in scadenza (in giallo): "' + tA.testo.replace(/\s+/g, ' ').slice(0, 220) + '"');
      const tB = b.righe.find(x => x.cli === cB);
      if (!tB || !/in attesa dei tempi reali/.test(tB.testo)) KO('2: riga di B per il titolare: ' + JSON.stringify(tB));
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '2-titolare-dashboard.png'), fullPage: true });
    }
    if (t.stato.erroriJs.length) KO('errori JavaScript del titolare: ' + t.stato.erroriJs.join(' | '));
    if (t.stato.rete.length) KO('richieste in errore del titolare: ' + JSON.stringify(t.stato.rete.slice(0, 5)));
    if (SENZA_SQL && t.stato.rpcNuove) KO('2: senza sql/122 ' + t.stato.rpcNuove + ' richieste alle RPC nuove');
    await chiudi(t);

    // ── 3. rappresentante: prezzi decisi e lettera ──────────────────────
    if (!SENZA_SQL) {
      const r2 = await apriSito(browser, url); sessioni.push(r2);
      await r2.page.setViewport({ width: 390, height: 844 });
      await login(r2, rap);
      const avv = psql(`select count(*) from public.avvisi where tipo = 'prezzi_rinnovo_decisi' and rif_id = '${cA}' and destinatario_id = '${rap.id}'`);
      b = await testoBox(r2, 'rap-contratti-scadenza');
      const rA = b.righe.find(x => x.cli === cA);
      if (avv !== '1' || !rA || !rA.giallo || !/3,75 €/.test(rA.testo) || !/Lettera dei prezzi del rinnovo/.test(rA.testo) || /minimo|costo|Motivo/i.test(rA.testo)) KO('3: rappresentante dopo la decisione: avviso ' + avv + ' / ' + JSON.stringify(rA));
      else righe.push('3. rappresentante: avviso «Prezzi del rinnovo decisi», riga in giallo "' + rA.testo.replace(/\s+/g, ' ').slice(0, 200) + '"');
      await r2.page.screenshot({ path: path.join(CARTELLA_OUT, '3-rappresentante-deciso.png'), fullPage: true });
      const primaPdf = scaricati();
      await r2.page.evaluate(a => scaricaLetteraRinnovoPrezzi(a), cA);
      const pdf = await aspettaPdf(primaPdf);
      await attendiQuiete(r2.stato, 1000);
      const segn = psql(`select (p.lettera_il is not null) || '|' || (select count(*) from public.prezzi_contratto pc where pc.cliente_id = p.cliente_id and pc.origine = 'adeguamento' and pc.lettera_il is not null) from public.proposte_rinnovo_prezzi p where p.cliente_id = '${cA}'`);
      if (!pdf || segn !== 'true|2') KO('3: lettera del rappresentante: ' + pdf + ' / ' + segn);
      else righe.push('   «📄 Lettera dei prezzi del rinnovo»: ' + pdf + ' (' + fs.statSync(path.join(CARTELLA_OUT, 'download', pdf)).size + ' byte), segnata sulla proposta e sulle 2 righe nuove');
      if (r2.stato.erroriJs.length) KO('errori JavaScript del rappresentante (3): ' + r2.stato.erroriJs.join(' | '));
      if (r2.stato.rete.length) KO('richieste in errore del rappresentante (3): ' + JSON.stringify(r2.stato.rete.slice(0, 5)));
      await chiudi(r2);
    }

    // ── 4. segreteria, capo tecnico, tecnico ────────────────────────────
    const s = await apriSito(browser, url); sessioni.push(s); contaRpc(s);
    await login(s, seg);
    await s.page.evaluate(cli => apriContrattoCliente(cli), cA);
    await attendiQuiete(s.stato, 1500);
    await s.page.waitForFunction(() => ge('cd-perio-content') && !/Caricamento/.test(ge('cd-perio-content').innerText), { timeout: 20000 });
    await attendiQuiete(s.stato, 1000);
    const box = await s.page.evaluate(() => ge('perio-prezzi-rinnovo-box') ? ge('perio-prezzi-rinnovo-box').innerText.replace(/\u00a0/g, ' ') : null);
    if (SENZA_SQL) {
      if (box !== null) KO('4: senza sql/122 riquadro nella scheda della segreteria');
      else righe.push('4. segreteria senza sql/122: scheda come prima');
    } else if (!box || !/Prezzi del rinnovo/.test(box) || !/3,75 €/.test(box) || !/generata il/.test(box) || /minimo|costo/i.test(box)) KO('4: riquadro della segreteria: ' + box);
    else righe.push('4. segreteria, scheda Periodicità: "' + box.replace(/\s+/g, ' ').slice(0, 220) + '"');
    if (s.stato.erroriJs.length) KO('errori JavaScript della segreteria: ' + s.stato.erroriJs.join(' | '));
    if (s.stato.rete.length) KO('richieste in errore della segreteria: ' + JSON.stringify(s.stato.rete.slice(0, 5)));
    if (SENZA_SQL && s.stato.rpcNuove) KO('4: senza sql/122 richieste alle RPC nuove');
    await chiudi(s);

    const c = await apriSito(browser, url); sessioni.push(c); contaRpc(c);
    await login(c, ct);
    await c.page.evaluate(cli => apriContrattoCliente(cli), cA);
    await attendiQuiete(c.stato, 1500);
    const boxCt = await c.page.evaluate(() => ({ box: !!ge('perio-prezzi-rinnovo-box'), righe: document.querySelectorAll('.prr-riga').length }));
    if (boxCt.box || boxCt.righe) KO('4: capo tecnico vede i prezzi del rinnovo');
    if (!SENZA_SQL) {
      const cons = await c.page.evaluate(async a => {
        const x = await db.rpc('prezzi_rinnovo_clienti', { p_clienti: [a] });
        const y = await db.rpc('lettera_rinnovo_prezzi', { p_cliente_id: a });
        return (x.error ? x.error.code : 'letto') + '/' + (y.error ? y.error.code : 'letta');
      }, cA);
      if (cons !== '42501/42501') KO('4: console del capo tecnico: ' + cons);
      else righe.push('   capo tecnico (ruolo non ammesso): nessun riquadro; console prezzi_rinnovo_clienti e lettera ' + cons);
      const tk = await rest('/rpc/proposte_prezzi_rinnovo', tokenDi(tec), { metodo: 'POST', corpo: {} }).then(() => 'letto').catch(e => e.message);
      if (!/42501|403/.test(tk)) KO('4: tecnico: ' + tk);
      else righe.push('   tecnico dal database: ' + tk.slice(0, 110));
    } else righe.push('   capo tecnico senza sql/122: nessun riquadro');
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
      const clienti = psql(`select string_agg(quote_literal(id::text), ',') from public.clienti where ragione_sociale like 'PROVA F16.44 % ${SUFFISSO}'`);
      if (clienti) {
        psql(`delete from public.avvisi where rif_tabella = 'clienti' and rif_id in (${clienti})`);
        psql(`alter table public.fatture_righe disable trigger user; delete from public.fatture_righe where fattura_id in (select id from public.fatture where cliente_id::text in (${clienti})); alter table public.fatture_righe enable trigger user`);
        psql(`alter table public.fatture disable trigger user; delete from public.fatture where cliente_id::text in (${clienti}); alter table public.fatture enable trigger user`);
        psql(`delete from public.clienti_periodicita where cliente_id::text in (${clienti})`);
        psql(`delete from public.preventivi where cliente_id::text in (${clienti})`);
        psql(`delete from public.clienti where id::text in (${clienti})`);
      }
      psql(`delete from public.prodotti_catalogo where codice in ('${COD_C}', '${COD_E}')`);
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/122)' : ' (con sql/122)'));
  process.exit(0); // il server del sito può tenere aperte connessioni keep-alive
})();
