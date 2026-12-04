#!/usr/bin/env node
// sql/111 - F16.33: prezzo a mercato (js/138, agganci in js/18c e
// index.html). Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una
// COPIA con sql/111: SMOKE_REST_URL di un PostgREST sulla copia e
// SMOKE_DB_NAME=<copia>).
//  1. Acquisti (commerciale): 3 preventivi accettati con la porta REI a
//     costo 1.000 € e il cartello a 7 €, 3 offerte «porte» da 1.000 €;
//     nell'editor del preventivo nuovo la porta a costo 1.300 € è GIALLA
//     («chiedi un'altra offerta»), il cartello con fascia 4,10 € e mediana
//     7 € mostra «stai lasciando margine», la voce mai vista è grigia; il
//     semaforo cambia mentre si scrive (1.050 € verde, poi di nuovo 1.300 €);
//     avviso giallo dei 5.000 € (vernici con una sola offerta); scheda
//     fornitori: offerta da 1.300 € gialla e avviso; 📈 Storico senza modulo
//     del riferimento; da console il riferimento è rifiutato (42501); a
//     390 px; nessuna voce riscritta.
//  2. titolare: 📈 Storico della voce mai vista → 📌 riferimento costo 100
//     e prezzo 100: la riga diventa gialla «riferimento del titolare»; dopo
//     181 giorni «da riconfermare».
//  3. ruolo non ammesso (rappresentante e tecnico) da console: storico,
//     prezzo a mercato e riferimento rifiutati dal database (42501),
//     prezzi_riferimento 0 righe; nessuna riga 📊 Mercato.
// Con PREZZO_MERCATO_SENZA_SQL=1 (dopo il ROLLBACK di sql/111): niente riga
// 📊 Mercato, avvisi né richieste in più; nessuna richiesta in errore.
// Alla fine i dati di prova si tolgono.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node prezzo-mercato.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-prezzo-mercato');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.33';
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

// ── Prova F16.33 ───────────────────────────────────────────────────────
const SENZA_SQL = CONF.PREZZO_MERCATO_SENZA_SQL === '1';
const NOTA = 'PROVA F16.33';

async function apriEditor(s, id) {
  await s.page.evaluate(async id => {
    await openPreventivoDetail(id); await renderCostiPreventivo();
    const tab = document.querySelector('.tab[onclick*="pvd-costi"]');
    if (tab && typeof stab === 'function') stab(tab, 'pvd-costi');
  }, id);
  await attendiQuiete(s.stato, 1500);
}
async function apriFornitori(s) {
  await s.page.evaluate(async () => {
    const tab = document.querySelector('.tab[onclick*="pvd-fornitori"]');
    if (tab && typeof stab === 'function') stab(tab, 'pvd-fornitori');
    await renderFornitoriPreventivo();
  });
  await attendiQuiete(s.stato, 1200);
}
const testo = (s, id) => s.page.evaluate(i => { const b = ge(i); return b ? b.innerText.replace(/\s+/g, ' ') : ''; }, id);
async function toastDopo(s, fn) {
  await s.page.evaluate(() => { ge('toast').textContent = ''; });
  await fn();
  await s.page.waitForFunction(() => ge('toast').textContent.trim() !== '', { timeout: 15000 }).catch(() => {});
  await attendiQuiete(s.stato, 900);
  return s.page.evaluate(() => ge('toast').textContent + ' [' + ge('toast').className + ']');
}
// scrive nel campo del costo della voce come una persona (input → semaforo)
async function scriviCosto(s, indice, valore) {
  await s.page.evaluate((i, x) => {
    const el = document.querySelectorAll('#pvd-costi-content .pvv-costo')[i];
    el.value = x; el.dispatchEvent(new Event('input', { bubbles: true }));
  }, indice, valore);
  await attendi(200);
}

const miaRichiesta = x => /prezzo_mercato|storico_prezzi|prezzi_riferimento/.test(x.dove);

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  // i dati di prova si scrivono SOLO in una copia (mai nel database postgres del container)
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con111 = psql("select count(*) from public.regole where chiave = 'offerte_doppie_sopra_euro'") === '1';
  if (SENZA_SQL && con111) fermati('PREZZO_MERCATO_SENZA_SQL=1 ma sql/111 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con111) fermati('sql/111 non eseguito nel database di prova (o PREZZO_MERCATO_SENZA_SQL=1)');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), tec = primo('tecnico'), rap = primo('rappresentante');

  const pulisci = () => {
    psqlAdmin(`set session_replication_role = replica;
      delete from public.preventivi_fornitori where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
      delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
      delete from public.preventivi where note = '${NOTA}';
      delete from public.prodotti_catalogo where codice = '000-PROVA1633';`);
    if (con111) psqlAdmin(`set session_replication_role = replica; delete from public.prezzi_riferimento where chiave like '%prova f16.33%';`);
  };
  pulisci();
  const cli = psql('select id from public.clienti order by ragione_sociale limit 1');
  const forn = psql('select id from public.fornitori order by ragione_sociale, id limit 3').split('\n');
  const nuovoPrev = (stato, giorni) => psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi (cliente_id, commerciale_id, stato, totale_imponibile, iva_perc, note, data_emissione, esito_registrato_il)
    values ('${cli}', '${com.id}', '${stato}', 0, 22, '${NOTA}', current_date - ${giorni}, ${stato === 'accettato' ? `now() - interval '${giorni} days'` : 'null'}) returning id`).split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const offerta = (prev, f, tip, prezzo) => psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi_fornitori (preventivo_id, fornitore_id, tipologia, stato, prezzo_offerto)
    values ('${prev}', '${f}', '${tip}', 'risposta_ricevuta', ${prezzo}) returning id`).split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  psqlAdmin(`insert into public.prodotti_catalogo (codice, articolo, um, listino_base, prezzo_cliente, prezzo_non_cliente, prezzo_grandi_quantita, categoria)
    values ('000-PROVA1633', 'Cartello PROVA F16.33 uscita di emergenza', 'NR', 5, 4.10, 4.50, 3.90, '${NOTA}')`);
  for (let i = 1; i <= 3; i++) {
    const p = nuovoPrev('accettato', i * 10);
    psqlAdmin(`set session_replication_role = replica;
      insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento) values
      ('${p}', 'materiale', 'Porta REI 120 PROVA F16.33', 'pz', 2, 1000, 1500, 0),
      ('${p}', 'materiale', 'Cartello PROVA F16.33 uscita di emergenza', 'pz', 5, 1.5, 7, 1)`);
    offerta(p, forn[0], 'PORTE REI PROVA F16.33', 1000);
  }
  const prev = nuovoPrev('bozza', 0);
  psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento) values
    ('${prev}', 'materiale', 'Porta REI 120 PROVA F16.33', 'pz', 2, 1300, 1500, 0),
    ('${prev}', 'materiale', 'Cartello PROVA F16.33 uscita di emergenza', 'pz', 5, 1.5, 4.10, 1),
    ('${prev}', 'servizio', 'Sopralluogo tecnico PROVA F16.33', 'pz', 1, 120, 80, 2)`);
  const o1300 = offerta(prev, forn[1], 'PORTE REI PROVA F16.33', 1300);
  offerta(prev, forn[2], 'VERNICI PROVA F16.33', 6000);
  const impronta = () => psql(`select md5(string_agg(t::text, '|' order by t.id)) from (select v.* from public.preventivi_voci v join public.preventivi p on p.id = v.preventivo_id where p.note = '${NOTA}') t`) +
    psql(`select md5(string_agg(t::text, '|' order by t.id)) from public.prodotti_catalogo t where codice = '000-PROVA1633'`) +
    psql(`select md5(string_agg(t::text, '|' order by t.id)) from (select f.* from public.preventivi_fornitori f join public.preventivi p on p.id = f.preventivo_id where p.note = '${NOTA}') t`);
  const impronta0 = impronta();

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const richiesteMie = [];
  try {
    // ── 1. Acquisti ──────────────────────────────────────────────────────
    const a = await apriSito(browser, url); sessioni.push(a);
    a.page.on('request', r => { if (/prezzo_mercato|storico_prezzi|prezzi_riferimento/.test(r.url())) richiesteMie.push(r.url()); });
    await login(a, com);
    await apriEditor(a, prev);
    const pronto = await a.page.evaluate(() => typeof puoPrezzoMercato === 'function' && puoPrezzoMercato());
    if (pronto !== !SENZA_SQL) KO('1: puoPrezzoMercato() = ' + pronto);
    if (SENZA_SQL) {
      const extra = await a.page.evaluate(() => ({ righe: document.querySelectorAll('.pvv-mercato').length, avvisi: !!ge('pvv-mercato-avvisi') }));
      await apriFornitori(a);
      const forn1 = await a.page.evaluate(() => document.querySelectorAll('.pvf-mercato, .pvf-mercato-avvisi').length);
      if (extra.righe || extra.avvisi || forn1 || richiesteMie.length) KO('1: senza sql/111 compare qualcosa: ' + JSON.stringify({ extra, forn1, richiesteMie }));
      else righe.push('1. Acquisti senza sql/111: editor e fornitori come prima (nessuna riga 📊 Mercato, nessun avviso, nessuna richiesta in più)');
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '1-acquisti-senza-sql111.png'), fullPage: false });
    } else {
      const r0 = await testo(a, 'pvv-mercato-0');
      const giallo0 = await a.page.evaluate(() => !!document.querySelector('#pvv-mercato-0 .pvv-mercato-giallo'));
      if (!/chiedi un'altra offerta/.test(r0) || !/1\.?000,00\s€/.test(r0) || !giallo0) KO('1a: porta a 1.300 € non gialla: ' + r0);
      else righe.push('1a. Acquisti: porta a 1.300 € → "' + r0.slice(0, 150) + '"');
      const r1 = await testo(a, 'pvv-mercato-1');
      if (!/Fascia 4,10\s€/.test(r1) || !/mercato 7,00\s€/.test(r1) || !/stai lasciando margine/.test(r1)) KO('1b: cartello: ' + r1);
      else righe.push('1b. cartello fascia 4,10 €, mediana 7 € → "' + r1.slice(0, 160) + '"');
      const r2 = await testo(a, 'pvv-mercato-2');
      if (!/Nessun riferimento/.test(r2)) KO('1c: voce mai vista: ' + r2);
      else righe.push('1c. voce mai vista → grigio "Nessun riferimento"');
      const av = await testo(a, 'pvv-mercato-avvisi');
      if (!/VERNICI PROVA F16.33/.test(av) || !/2 offerte/.test(av) || !/solo un avviso/.test(av)) KO('1d: avviso dei 5.000 €: ' + av);
      else righe.push('1d. avviso in cima: "' + av.slice(0, 170) + '"');
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '1-acquisti-semaforo.png'), fullPage: true });
      // il semaforo cambia mentre si scrive
      await scriviCosto(a, 0, '1050');
      const r0b = await testo(a, 'pvv-mercato-0');
      await scriviCosto(a, 0, '1300');
      const r0c = await testo(a, 'pvv-mercato-0');
      if (!/Costo in linea/.test(r0b) || /chiedi/.test(r0b) || !/chiedi un'altra offerta/.test(r0c)) KO('1e: semaforo mentre si scrive: ' + r0b + ' / ' + r0c);
      else righe.push('1e. mentre si scrive: 1.050 € "Costo in linea", 1.300 € di nuovo giallo');
      // scheda fornitori
      await apriFornitori(a);
      const fo = await a.page.evaluate(id => {
        const c = ge('pvf-prezzo-' + id); const f = c && c.closest('.f');
        return { offerta: f ? (f.querySelector('.pvf-mercato') || {}).innerText || '' : '', avviso: (document.querySelector('.pvf-mercato-due-offerte') || {}).innerText || '' };
      }, o1300);
      if (!/chiedi un'altra offerta/.test(fo.offerta) || !/VERNICI/.test(fo.avviso)) KO('1f: scheda fornitori: ' + JSON.stringify(fo));
      else righe.push('1f. fornitori: offerta 1.300 € "' + fo.offerta.replace(/\s+/g, ' ').slice(0, 120) + '", avviso vernici');
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '1-acquisti-fornitori.png'), fullPage: true });
      // storico
      await apriEditor(a, prev);
      await a.page.evaluate(() => document.querySelector('#pvv-mercato-0 button').click());
      await attendiQuiete(a.stato, 900);
      const st = await testo(a, 'sp-contenuto');
      const modulo = await a.page.evaluate(() => !!ge('sp-rif-salva'));
      if ((st.match(/Preventivo accettato/g) || []).length !== 3 || modulo) KO('1g: storico di Acquisti: ' + st.slice(0, 300) + ' modulo=' + modulo);
      else righe.push('1g. 📈 Storico: 3 preventivi accettati, nessun modulo del riferimento per Acquisti');
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '1-acquisti-storico.png'), fullPage: false });
      await a.page.evaluate(() => closeM('m-storico-prezzi'));
      const cons = await a.page.evaluate(async () => {
        const r = await db.rpc('salva_prezzo_riferimento', { p_chiave: 'd:x prova f16.33|pz', p_descrizione: 'x', p_unita: 'pz', p_costo: 1, p_prezzo: 1, p_nota: null });
        const s = await db.from('storico_prezzi').select('chiave').limit(1);
        return { salva: r.error ? r.error.code : 'passato', storico: s.error ? s.error.code : s.data.length };
      });
      if (cons.salva !== '42501' || cons.storico !== 1) KO('1h: Acquisti da console: ' + JSON.stringify(cons));
      else righe.push('1h. Acquisti da console: legge lo storico, riferimento rifiutato 42501');
      // 390 px
      await a.page.setViewport({ width: 390, height: 844 });
      await apriEditor(a, prev);
      await a.page.evaluate(() => ge('pvv-mercato-0').scrollIntoView());
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '1-acquisti-390.png'), fullPage: false });
      const largo = await a.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      if (!largo) KO('1i: a 390 px la pagina esce di lato');
      else righe.push('1i. a 390 px la riga 📊 Mercato va a capo (nessuno scorrimento di lato)');
    }
    if (a.stato.erroriJs.length) KO('errori JavaScript di Acquisti: ' + a.stato.erroriJs.join(' | '));
    if (a.stato.rete.filter(x => miaRichiesta(x) && !(/salva_prezzo_riferimento/.test(x.dove) && x.status === 403)).length) KO('richieste in errore di Acquisti: ' + JSON.stringify(a.stato.rete.slice(0, 5)));
    await chiudi(a);
    if (impronta() !== impronta0) KO('1: voci, prodotto o offerte cambiati dal sito');
    else righe.push('   voci, prodotto e offerte di prova identici (nessun prezzo scritto)');

    // ── 2. titolare: prezzo di riferimento ──────────────────────────────
    if (!SENZA_SQL) {
      const t = await apriSito(browser, url); sessioni.push(t);
      await login(t, tit);
      await apriEditor(t, prev);
      await t.page.evaluate(() => document.querySelector('#pvv-mercato-2 button').click());
      await attendiQuiete(t.stato, 900);
      await t.page.evaluate(() => { ge('sp-rif-costo').value = '100'; ge('sp-rif-prezzo').value = '100'; ge('sp-rif-nota').value = 'PROVA F16.33'; });
      const msg = await toastDopo(t, () => t.page.click('#sp-rif-salva'));
      const rif = psql(`select costo_riferimento || '/' || prezzo_riferimento || '/' || (confermato_il = current_date) from public.prezzi_riferimento where chiave = 'd:sopralluogo tecnico prova f16.33|pz'`);
      await t.page.evaluate(() => closeM('m-storico-prezzi'));
      const r2 = await testo(t, 'pvv-mercato-2');
      if (!/Riferimento salvato/.test(msg) || rif !== '100.00/100.00/true' || !/chiedi un'altra offerta/.test(r2) || !/Riferimento del titolare/.test(r2)) KO('2a: riferimento: ' + msg + ' ' + rif + ' ' + r2);
      else righe.push('2a. titolare: 📌 riferimento costo 100, prezzo 100 salvato; la voce (costo 120, prezzo 80) → "' + r2.slice(0, 170) + '"');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '2-titolare-riferimento.png'), fullPage: true });
      psqlAdmin(`update public.prezzi_riferimento set confermato_il = current_date - 181 where chiave = 'd:sopralluogo tecnico prova f16.33|pz'`);
      await apriEditor(t, prev);
      const r2b = await testo(t, 'pvv-mercato-2');
      if (!/da riconfermare/.test(r2b)) KO('2b: dopo 181 giorni: ' + r2b);
      else righe.push('2b. dopo 181 giorni: "da riconfermare"');
      if (t.stato.erroriJs.length) KO('errori JavaScript del titolare: ' + t.stato.erroriJs.join(' | '));
      if (t.stato.rete.filter(miaRichiesta).length) KO('richieste in errore del titolare: ' + JSON.stringify(t.stato.rete.slice(0, 5)));
      await chiudi(t);
    }

    // ── 3. ruoli non ammessi da console ─────────────────────────────────
    for (const [u, nome] of [[rap, 'rappresentante'], [tec, 'tecnico']]) {
      const s = await apriSito(browser, url); sessioni.push(s);
      await login(s, u);
      const r = await s.page.evaluate(async p => {
        const a = await db.from('storico_prezzi').select('chiave').limit(1);
        const b = await db.rpc('prezzo_mercato_voci', { p_preventivo: p, p_voci: [] });
        const c = await db.rpc('storico_prezzi_righe', { p_giorni: 365 });
        const d = await db.from('prezzi_riferimento').select('id');
        const e = await db.rpc('salva_prezzo_riferimento', { p_chiave: 'd:x prova f16.33|pz', p_descrizione: 'x', p_unita: 'pz', p_costo: 1, p_prezzo: 1, p_nota: null });
        return { storico: a.error ? a.error.code : a.data.length, mercato: b.error ? b.error.code : 'passato', righe: c.error ? c.error.code : 'passato',
          rif: d.error ? d.error.code : d.data.length, salva: e.error ? e.error.code : 'passato',
          vede: !!(typeof puoPrezzoMercato === 'function' && puoPrezzoMercato()) };
      }, prev);
      const ok = SENZA_SQL
        ? r.mercato !== 'passato' && r.salva !== 'passato' && !r.vede
        : r.storico === '42501' && r.mercato === '42501' && r.righe === '42501' && r.rif === 0 && r.salva === '42501' && !r.vede;
      if (!ok) KO('3: ' + nome + ' da console: ' + JSON.stringify(r));
      else righe.push('3. ' + nome + ' da console: storico ' + r.storico + ', prezzo_mercato_voci ' + r.mercato + ', storico_prezzi_righe ' + r.righe + ', riferimenti ' + r.rif + ' righe, salva ' + r.salva);
      if (s.stato.erroriJs.length) KO('errori JavaScript di ' + nome + ': ' + s.stato.erroriJs.join(' | '));
      await chiudi(s);
    }
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try { pulisci(); righe.push('pulizia: preventivi, offerte, prodotto e riferimenti di prova tolti'); } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/111)' : ' (con sql/111)'));
})();
