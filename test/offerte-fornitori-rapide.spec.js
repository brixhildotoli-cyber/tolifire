#!/usr/bin/env node
// F16.12 - inserimento rapido dell'offerta del fornitore (js/152) sulle
// tabelle di sql/241. Chrome headless con puppeteer-core, SOLO DATABASE
// LOCALE (una COPIA: SMOKE_REST_URL di un PostgREST sulla copia e
// SMOKE_DB_NAME=<copia>). Con sql/241:
//  1. Acquisti (commerciale): «📥 Inserisci offerta» sulla riga 📋 del
//     fornitore; griglia con le 10 posizioni P-01..P-10 della richiesta
//     (classe «Come richiesto (REI 120)», componente Maniglione antipanico);
//     10 righe incollate da Excel con sconto 70% e numeri con la virgola;
//     componenti spuntati (P-10 no: «No» con «Manca: ...» anche dopo
//     «Conforme a tutte»); documento + «⤵ stesso documento»; «📚» in libreria;
//     totale diverso dal PDF → non salva; corretto → revisione 1 'incollata',
//     prezzo offerto = totale, «Risposta ricevuta»; il tutto in meno di 5 min;
//     poi totale diverso + motivo → salva, motivo nelle note.
//  2. Acquisti, altro preventivo dello stesso fornitore: codice COD-01 →
//     il certificato della libreria si ripropone e si salva sulla riga.
//  3. Acquisti a 390 px: la griglia diventa schede, niente scorrimento laterale.
//  4. titolare: «Stesso sconto a tutte» 50 e salvataggio.
//  5. rappresentante: nessun bottone; voci del preventivo al cliente invariate.
// Con OFFERTE_RAPIDE_SENZA_SQL=1 (dopo il ROLLBACK di sql/241): nessun
// bottone 📥, nessuna richiesta alle tabelle nuove, nessun errore.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node offerte-fornitori-rapide.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-offerte-fornitori-rapide');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.12';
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
  // Edge Function: nessuna serve a questa prova (404)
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




// ── Prova F16.12 ───────────────────────────────────────────────────────
const SENZA_SQL = CONF.OFFERTE_RAPIDE_SENZA_SQL === '1';
const NOTA = 'PROVA F16.12';
const testo = (s, sel) => s.page.evaluate(q => { const b = document.querySelector(q); return b ? b.innerText.replace(/\s+/g, ' ') : ''; }, sel);
const tabellaNuova = x => /preventivi_fornitori_offert|fornitori_certificati|salva_offerta_fornitore/.test(x);
async function apriFornitori(s, preventivoId) {
  await s.page.evaluate(async id => { await openPreventivoDetail(id); }, preventivoId);
  await attendiQuiete(s.stato, 1200);
  await s.page.evaluate(() => { const t = [...document.querySelectorAll('#pg-preventivo-detail .tab')].find(x => /Fornitori/.test(x.textContent)); if (t) t.click(); });
  await attendiQuiete(s.stato, 1500);
}
async function scrivi(s, campi) {
  await s.page.evaluate(c => {
    Object.keys(c).forEach(id => {
      const el = ge(id); if (!el) throw new Error('manca il campo ' + id);
      el.value = c[id]; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
  }, campi);
  await attendi(150);
}
const toastTesto = s => s.page.evaluate(() => (ge('toast') || {}).textContent || '');
const virgola = n => n.toFixed(2).replace('.', ',');
// righe dell'offerta del fornitore (come in Excel): P-01 2 pezzi a 1.000,00, le altre 1 pezzo a 100·i + 0,50
const EXCEL = Array.from({ length: 10 }, (_, k) => {
  const i = k + 1;
  return { cod: 'COD-' + String(i).padStart(2, '0'), desc: 'Porta EI 120 Alfa ' + i, q: i === 1 ? 2 : 1, listino: i === 1 ? 1000 : 100 * i + 0.5 };
});
const totaleCon = sconto => Math.round(EXCEL.reduce((t, r) => t + Math.round(Math.round(r.listino * (1 - sconto / 100) * 10000) / 10000 * r.q * 100) / 100, 0) * 100) / 100;

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con241 = psql("select to_regclass('public.preventivi_fornitori_offerte') is not null") === 't';
  if (SENZA_SQL && con241) fermati('OFFERTE_RAPIDE_SENZA_SQL=1 ma sql/241 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con241) fermati('sql/241 non eseguito nel database di prova (o OFFERTE_RAPIDE_SENZA_SQL=1)');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante');

  const dove = `select id from public.preventivi where note = '${NOTA}'`;
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    ${con241 ? `delete from public.fornitori_certificati where fornitore_id in (select id from public.fornitori where ragione_sociale like '${NOTA}%');
    delete from public.preventivi_fornitori_offerta_righe where offerta_id in (select o.id from public.preventivi_fornitori_offerte o join public.preventivi_fornitori pf on pf.id = o.preventivo_fornitore_id where pf.preventivo_id in (${dove}));
    delete from public.preventivi_fornitori_offerte where preventivo_fornitore_id in (select id from public.preventivi_fornitori where preventivo_id in (${dove}));` : ''}
    delete from public.preventivi_fornitori_allegati where preventivo_fornitore_id in (select id from public.preventivi_fornitori where preventivo_id in (${dove}));
    delete from public.preventivi_fornitori where preventivo_id in (${dove});
    delete from public.preventivi_voci where preventivo_id in (${dove});
    delete from public.preventivi where note = '${NOTA}';
    delete from public.progetti_tecnici_posizioni where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo like '${NOTA}%');
    delete from public.progetti_tecnici_schede where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo like '${NOTA}%');
    delete from public.progetti_tecnici where titolo like '${NOTA}%';
    delete from public.fornitori where ragione_sociale like '${NOTA}%';
    delete from public.clienti where ragione_sociale like '${NOTA}%';`);
  pulisci();
  const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const cli = uuid(psqlAdmin(`insert into public.clienti (ragione_sociale, citta, stato) values ('${NOTA} Cliente', 'Milano', 'attivo') returning id`));
  const prog = uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato)
    values ('${cli}', '${rap.id}', '${NOTA} Porte', 'porte_rei', 'Porte REI 120', 'approvato') returning id`));
  const scheda = uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati, stato)
    values ('${prog}', 'porte_rei', 1, '{"rei":"rei_120","maniglione":"si","tipologia":"battente_singolo"}', 'completata') returning id`));
  psqlAdmin(`set session_replication_role = replica;
    insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati)
    select '${prog}', '${scheda}', n, 'Piano 1 vano ' || n, case when n = 1 then 2 else 1 end, '{"larghezza":90,"altezza":210}'
    from generate_series(1, 10) n`);
  const nuovoPrev = (progetto) => uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi (cliente_id, commerciale_id, stato, totale_imponibile, iva_perc, note, data_emissione${progetto ? ', progetto_tecnico_id' : ''})
    values ('${cli}', '${com.id}', 'bozza', 5000, 22, '${NOTA}', current_date${progetto ? `, '${progetto}'` : ''}) returning id`));
  const prev = nuovoPrev(prog), prev2 = nuovoPrev(null);
  psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
    values ('${prev}', 'materiale', 'Porta REI 120 PROVA F16.12', 'pz', 11, 300, 450, 0)`);
  const fA = uuid(psqlAdmin(`insert into public.fornitori (ragione_sociale) values ('${NOTA} Porte Alfa') returning id`));
  const pfA = uuid(psqlAdmin(`insert into public.preventivi_fornitori (preventivo_id, fornitore_id, tipologia, stato) values ('${prev}', '${fA}', 'Porte REI', 'richiesta_inviata') returning id`));
  const pfA2 = uuid(psqlAdmin(`insert into public.preventivi_fornitori (preventivo_id, fornitore_id, tipologia, stato) values ('${prev2}', '${fA}', 'Porte REI', 'richiesta_inviata') returning id`));
  const allA = uuid(psqlAdmin(`insert into public.preventivi_fornitori_allegati (preventivo_fornitore_id, nome_file, storage_path) values ('${pfA}', 'offerta-alfa.pdf', 'prova/offerta-alfa.pdf') returning id`));
  psqlAdmin(`insert into public.preventivi_fornitori_allegati (preventivo_fornitore_id, nome_file, storage_path) values ('${pfA2}', 'offerta-alfa-2.pdf', 'prova/offerta-alfa-2.pdf')`);
  const prezzo = pf => psql(`select coalesce(prezzo_offerto::text, '-') || ':' || stato from public.preventivi_fornitori where id = '${pf}'`);
  const improntaVoci = () => psql(`select md5(string_agg(t::text, '|' order by t.id)) from (select v.* from public.preventivi_voci v where v.preventivo_id = '${prev}') t`) +
    psql(`select md5(string_agg(t::text, '|' order by t.id)) from (select id, stato, totale_imponibile from public.preventivi where id = '${prev}') t`);
  const impronta0 = improntaVoci();

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const richiesteNuove = [];
  const segui = s => s.page.on('request', r => { if (tabellaNuova(r.url())) richiesteNuove.push(r.method() + ' ' + r.url()); });
  const apriInserisci = async (s, pf) => {
    const c = await s.page.evaluate(id => { const b = document.querySelector('[data-ofv="' + id + '"]'); if (b) b.click(); return !!b; }, pf);
    if (!c) throw new Error('manca il bottone 📥 Inserisci offerta per ' + pf);
    await attendiQuiete(s.stato, 1200);
  };
  try {
    if (SENZA_SQL) {
      const a = await apriSito(browser, url); sessioni.push(a); segui(a);
      await login(a, com);
      await apriFornitori(a, prev);
      const n = await a.page.evaluate(() => document.querySelectorAll('[data-ofv],[data-off-str]').length);
      const box = await testo(a, '#pvd-fornitori-content');
      if (n || !/Porte Alfa/.test(box) || !/Prezzo offerto/.test(box)) KO('senza: riquadro dei fornitori: ' + JSON.stringify({ n, box: box.slice(0, 200) }));
      else righe.push('Acquisti senza sql/241: riquadro dei fornitori come prima, nessun bottone «📥 Inserisci offerta»');
      if (a.stato.erroriJs.length) KO('errori JavaScript: ' + a.stato.erroriJs.join(' | '));
      await chiudi(a);
      const tabelle = richiesteNuove.filter(x => !/rpc\/offerte_fornitori_strutturate_attive/.test(x));
      if (tabelle.length) KO('senza sql/241 il sito chiede le tabelle nuove: ' + tabelle.slice(0, 3).join(' '));
      else righe.push('nessuna richiesta alle tabelle nuove (solo il controllo offerte_fornitori_strutturate_attive, 404)');
    } else {
      // ── 1. Acquisti: 10 posizioni incollate da Excel con sconto 70% ───
      const a = await apriSito(browser, url); sessioni.push(a); segui(a);
      await login(a, com);
      await apriFornitori(a, prev);
      const t0 = Date.now();
      await apriInserisci(a, pfA);
      const griglia = await a.page.evaluate(() => ({
        codici: [...document.querySelectorAll('#ofv-griglia [id^="ofv-codice-"]')].map(x => x.value).join(','),
        classe: ge('ofv-classe-0') ? ge('ofv-classe-0').selectedOptions[0].textContent : '',
        comp: (document.querySelector('[data-ofv-riga="0"] .ofv-comp') || {}).textContent || '',
        q0: ge('ofv-q-0') ? ge('ofv-q-0').value : '',
        richiesto: (document.querySelector('[data-ofv-riga="0"] .ofv-richiesto') || {}).textContent || ''
      }));
      const attese = Array.from({ length: 10 }, (_, k) => 'P-' + String(k + 1).padStart(2, '0')).join(',');
      if (griglia.codici !== attese || !/Come richiesto \(REI 120\)/.test(griglia.classe) || !/Maniglione antipanico/.test(griglia.comp) || griglia.q0 !== '2' || !/Piano 1 vano 1/.test(griglia.richiesto))
        KO('1a: griglia dalla richiesta: ' + JSON.stringify(griglia));
      else righe.push('1a. «📥 Inserisci offerta»: griglia con P-01..P-10 della richiesta, «' + griglia.classe + '», componente «Maniglione antipanico», richiesto «' + griglia.richiesto.trim().slice(0, 60) + '»');
      // incolla da Excel (tabulazioni, intestazione, numeri con la virgola, sconto 70%)
      const testoExcel = 'Codice\tDescrizione\tQuantità\tListino\tSconto\n' + EXCEL.map(r => [r.cod, r.desc, String(r.q).replace('.', ','), r.listino === 1000 ? '1.000,00' : virgola(r.listino), '70%'].join('\t')).join('\n');
      await a.page.evaluate(() => apriIncollaOffertaRapida());
      await scrivi(a, { 'ofv-incolla-testo': testoExcel });
      await a.page.evaluate(() => incollaExcelOffertaRapida());
      await attendi(200);
      const tot70 = totaleCon(70);
      const dopo = await a.page.evaluate(() => ({ n: document.querySelectorAll('[data-ofv-riga]').length, netto0: ge('ofv-netto-0').value, netto1: ge('ofv-netto-1').value, cod9: ge('ofv-codart-9').value, tot: ge('ofv-totale').innerText }));
      if (dopo.n !== 10 || dopo.netto0 !== '300' || dopo.netto1 !== '60,15' || dopo.cod9 !== 'COD-10' || dopo.tot.indexOf('Totale ' + virgola(tot70)) < 0)
        KO('1b: incolla da Excel: ' + JSON.stringify({ dopo, tot70 }));
      else righe.push('1b. 📋 Incolla da Excel: 10 righe (intestazione saltata) sulle 10 posizioni, sconto 70%: netto P-01 300 (1.000,00), P-02 60,15 (200,50), totale ' + virgola(tot70));
      // componenti: spuntati tranne P-10; documento, stesso documento, libreria
      await a.page.evaluate(() => { for (let i = 0; i < 9; i++) { const c = ge('ofv-comp-' + i + '-0'); c.checked = true; c.dispatchEvent(new Event('change')); } });
      await a.page.evaluate(() => conformeATutteOffertaRapida());
      await attendi(150);
      const conf = await a.page.evaluate(() => ({ c0: ge('ofv-conforme-0').value, c9: ge('ofv-conforme-9').value, d9: ge('ofv-differenza-9').value }));
      if (conf.c0 !== 'si' || conf.c9 !== 'no' || !/^Manca: Maniglione antipanico/.test(conf.d9)) KO('1c: conforme e componenti: ' + JSON.stringify(conf));
      else righe.push('1c. «Conforme a tutte»: P-01..P-09 Sì, P-10 senza maniglione spuntato resta «No» con «' + conf.d9 + '»');
      await scrivi(a, { 'ofv-doc-0': 'a:' + allA });
      await a.page.evaluate(() => documentoCambiatoOffertaRapida(0));
      await a.page.evaluate(() => stessoDocumentoOffertaRapida(0));
      await attendi(150);
      await a.page.evaluate(async () => { await mettiInLibreriaOffertaRapida(0); });
      await attendiQuiete(a.stato, 800);
      const cert = psql(`select id from public.fornitori_certificati where fornitore_id = '${fA}' and codice_articolo = 'COD-01'`);
      const docs = await a.page.evaluate(() => [0, 1, 9].map(i => ge('ofv-doc-' + i).value));
      if (!cert || docs[0] !== 'c:' + cert || docs[1] !== 'a:' + allA || docs[2] !== 'a:' + allA) KO('1d: documenti: ' + JSON.stringify({ cert, docs }));
      else righe.push('1d. documento P-01 = PDF dell\'offerta, «⤵» alle altre 9, «📚» → certificato COD-01 nella libreria del fornitore (P-01 ora dalla libreria)');
      await scrivi(a, { 'ofv-numero': 'OF-77', 'ofv-validita': '2027-01-31', 'ofv-consegna': '4', 'ofv-trasporto': 'incluso', 'ofv-pdf-totale': virgola(tot70 + 50) });
      const pdfScelto = await a.page.evaluate(() => ge('ofv-pdf').value);
      await a.page.evaluate(() => document.querySelector('#ofv-griglia').scrollIntoView());
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '1-acquisti-griglia.png'), fullPage: false });
      await a.page.click('#ofv-salva');
      await attendiQuiete(a.stato, 1000);
      const tBlocco = await toastTesto(a);
      const nOff0 = psql(`select count(*) from public.preventivi_fornitori_offerte where preventivo_fornitore_id = '${pfA}'`);
      const avvisi = await testo(a, '#ofv-avvisi');
      if (nOff0 !== '0' || !/diverso dal PDF/.test(tBlocco) || pdfScelto !== allA) KO('1e: blocco del totale: ' + JSON.stringify({ nOff0, tBlocco, pdfScelto }));
      else righe.push('1e. totale del PDF ' + virgola(tot70 + 50) + ' (50 € in più): non salva → "' + tBlocco + '"' + (avvisi ? '; avvisi: ' + avvisi.slice(0, 80) : '; nessun avviso giallo (tutto scritto)'));
      await scrivi(a, { 'ofv-pdf-totale': virgola(tot70 + 0.6) });
      await a.page.click('#ofv-salva');
      await attendiQuiete(a.stato, 1500);
      const secondi = Math.round((Date.now() - t0) / 1000);
      const off1 = psql(`select concat_ws(':', revisione, stato, totale, metodo, numero_offerta, (allegato_id = '${allA}'), consegna_settimane, trasporto_tipo) from public.preventivi_fornitori_offerte where preventivo_fornitore_id = '${pfA}'`);
      const r1 = psql(`select concat_ws('|', count(*), count(*) filter (where prezzo_netto is not null and sconto_testo = '70'), string_agg(case when codice_posizione = 'P-01' then concat_ws(':', prezzo_netto, quantita, unita, classe_dichiarata, componenti_compresi, conforme, documento_tipo, (documento_certificato_id = '${cert}')) end, ''),
        string_agg(case when codice_posizione = 'P-10' then concat_ws(':', conforme, differenza, (documento_allegato_id = '${allA}')) end, ''))
        from public.preventivi_fornitori_offerta_righe r join public.preventivi_fornitori_offerte o on o.id = r.offerta_id where o.preventivo_fornitore_id = '${pfA}'`);
      const atteso1 = '1:in_vigore:' + tot70.toFixed(2) + ':incollata:OF-77:t:4.0:incluso';
      if (off1 !== atteso1 || !/^10\|10\|300\.0000:2\.000:pz:REI 120:Maniglione antipanico:t:scheda_tecnica:t\|f:Manca: Maniglione antipanico:t$/.test(r1) || prezzo(pfA) !== tot70.toFixed(2) + ':risposta_ricevuta' || secondi >= 300)
        KO('1f: salvataggio: ' + JSON.stringify({ off1, atteso1, r1, p: prezzo(pfA), secondi }));
      else righe.push('1f. PDF corretto (60 cent di differenza): revisione 1 (' + off1 + '), righe ' + r1 + ', prezzo offerto e stato ' + prezzo(pfA) + ', in ' + secondi + ' s (sotto i 5 minuti)');
      // totale diverso + motivo
      await apriInserisci(a, pfA);
      await scrivi(a, { 'ofv-pdf-totale': virgola(tot70 + 5) });
      const notaVisibile = await a.page.evaluate(() => ge('ofv-nota-pdf-box').style.display !== 'none');
      await scrivi(a, { 'ofv-nota-pdf': 'nel PDF c\'è il contributo RAEE' });
      await a.page.click('#ofv-salva');
      await attendiQuiete(a.stato, 1500);
      const note1 = psql(`select concat_ws('|', count(*), max(note), max(totale_dichiarato_pdf)) from public.preventivi_fornitori_offerte where preventivo_fornitore_id = '${pfA}'`);
      if (!notaVisibile || note1 !== '1|Differenza col PDF: nel PDF c\'è il contributo RAEE|' + (tot70 + 5).toFixed(2)) KO('1g: motivo della differenza: ' + JSON.stringify({ notaVisibile, note1 }));
      else righe.push('1g. totale del PDF +5 € con il motivo → salvata (stessa revisione), note: «' + note1.split('|')[1] + '»');
      if (a.stato.erroriJs.length) KO('errori JavaScript (Acquisti): ' + a.stato.erroriJs.join(' | '));

      // ── 2. libreria: altro preventivo, stesso fornitore e codice ───────
      await apriFornitori(a, prev2);
      await apriInserisci(a, pfA2);
      const n2 = await a.page.evaluate(() => document.querySelectorAll('[data-ofv-riga]').length);
      await a.page.evaluate(() => { const c = ge('ofv-codart-0'); c.value = 'cod-01'; c.dispatchEvent(new Event('change')); });
      await attendi(150);
      const lib = await a.page.evaluate(() => ({ doc: ge('ofv-doc-0').value, tipo: ge('ofv-doc-tipo-0').value, nota: ge('ofv-doc-nota-0').textContent }));
      await scrivi(a, { 'ofv-prodotto-0': 'Porta EI 120 Alfa', 'ofv-listino-0': '1000', 'ofv-sconto-0': '70', 'ofv-consegna': '3', 'ofv-trasporto': 'incluso' });
      await a.page.click('#ofv-salva');
      await attendiQuiete(a.stato, 1500);
      const r2 = psql(`select concat_ws(':', r.codice_posizione, r.documento_tipo, (r.documento_certificato_id = '${cert}'), r.prezzo_netto) from public.preventivi_fornitori_offerta_righe r join public.preventivi_fornitori_offerte o on o.id = r.offerta_id where o.preventivo_fornitore_id = '${pfA2}'`);
      if (n2 !== 1 || lib.doc !== 'c:' + cert || lib.tipo !== 'certificato' || !/libreria/.test(lib.nota) || r2 !== 'P-01:certificato:t:300.0000')
        KO('2: libreria: ' + JSON.stringify({ n2, lib, r2 }));
      else righe.push('2. altro preventivo dello stesso fornitore (senza progetto: 1 riga P-01): codice «cod-01» → «' + lib.nota + '», salvata ' + r2);
      if (a.stato.erroriJs.length) KO('errori JavaScript (Acquisti, libreria): ' + a.stato.erroriJs.join(' | '));
      await chiudi(a);

      // ── 3. Acquisti a 390 px: schede ───────────────────────────────────
      const m = await apriSito(browser, url); sessioni.push(m);
      await m.page.setViewport({ width: 390, height: 844 });
      await login(m, com);
      await apriFornitori(m, prev);
      await apriInserisci(m, pfA);
      const mob = await m.page.evaluate(() => ({
        thead: getComputedStyle(document.querySelector('.ofv-griglia thead')).display,
        tr: getComputedStyle(document.querySelector('[data-ofv-riga="0"]')).display,
        etichetta: getComputedStyle(document.querySelector('[data-ofv-riga="0"] td[data-l="Netto"]'), '::before').content,
        largo: document.documentElement.scrollWidth <= window.innerWidth + 1,
        modale: document.querySelector('#m-offerta-fornitore .modal').scrollWidth <= document.querySelector('#m-offerta-fornitore .modal').clientWidth + 1
      }));
      await m.page.evaluate(() => document.querySelector('[data-ofv-riga="0"]').scrollIntoView());
      await m.page.screenshot({ path: path.join(CARTELLA_OUT, '3-acquisti-schede-390.png'), fullPage: false });
      if (mob.thead !== 'none' || mob.tr !== 'block' || !/Netto/.test(mob.etichetta) || !mob.largo || !mob.modale) KO('3: 390 px: ' + JSON.stringify(mob));
      else righe.push('3. a 390 px: intestazione nascosta, ogni posizione è una scheda con le etichette («Netto»...), niente scorrimento laterale');
      if (m.stato.erroriJs.length) KO('errori JavaScript (390 px): ' + m.stato.erroriJs.join(' | '));
      await chiudi(m);

      // ── 4. titolare: stesso sconto a tutte ─────────────────────────────
      const t = await apriSito(browser, url); sessioni.push(t);
      await login(t, tit);
      await apriFornitori(t, prev);
      await apriInserisci(t, pfA);
      t.stato.rispostaPrompt = '50';
      await t.page.evaluate(() => stessoScontoOffertaRapida());
      await attendi(200);
      const netto50 = await t.page.evaluate(() => ge('ofv-netto-0').value);
      const tot50 = totaleCon(50);
      await scrivi(t, { 'ofv-pdf-totale': virgola(tot50), 'ofv-nota-pdf': '' });
      await t.page.click('#ofv-salva');
      await attendiQuiete(t.stato, 1500);
      if (netto50 !== '500' || prezzo(pfA) !== tot50.toFixed(2) + ':risposta_ricevuta') KO('4: titolare: ' + JSON.stringify({ netto50, p: prezzo(pfA), tot50 }));
      else righe.push('4. titolare: «Stesso sconto a tutte» 50 → netto P-01 500, salvata: prezzo offerto ' + prezzo(pfA));
      if (t.stato.erroriJs.length) KO('errori JavaScript (titolare): ' + t.stato.erroriJs.join(' | '));
      await chiudi(t);

      // ── 5. rappresentante e voci ───────────────────────────────────────
      const r = await apriSito(browser, url); sessioni.push(r);
      await login(r, rap);
      const rp = await r.page.evaluate(() => ({ puo: puoOfferteStrutturate(), bottoni: document.querySelectorAll('[data-ofv]').length }));
      if (rp.puo || rp.bottoni) KO('5: rappresentante: ' + JSON.stringify(rp)); else righe.push('5. rappresentante: nessun bottone 📥 (solo Acquisti e titolare)');
      await chiudi(r);
      if (improntaVoci() !== impronta0) KO('5: voci o stato del preventivo al cliente cambiati'); else righe.push('5. voci e stato del preventivo al cliente invariati');
    }
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try { pulisci(); righe.push('pulizia: cliente, progetto, preventivi, fornitore, offerte e certificati di prova tolti'); } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/241)' : ' (con sql/241)'));
})();
