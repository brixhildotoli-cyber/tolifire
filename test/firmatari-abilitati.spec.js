#!/usr/bin/env node
// Firmatari abilitati (js/169, sql/345, F21.1).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>; il test
// mette e toglie i propri dati di prova).
// Con sql/345 nella copia:
//  1. Titolare: in Impostazioni > Team il riquadro «✍️ Firmatari abilitati»;
//     registra sé stesso come responsabile tecnico DM 37/08 (principale,
//     scadenza tra un anno); la dichiarazione di corretta messa in opera di
//     una commessa in fine lavori propone il suo nome e il PDF esce con il
//     nome. Poi segna l'abilitazione scaduta (✏️ Modifica): avviso giallo nel
//     riquadro, nella dichiarazione il nome non si propone e c'è l'avviso.
//  2. Informatico: vede il riquadro e registra un firmatario alternativo
//     (segreteria) dalla finestra.
//  3. Segreteria: nessun riquadro; la dichiarazione propone l'alternativo con
//     l'avviso sul principale scaduto; da console registrare e togliere sono
//     rifiutati dal database (42501). Anche il tecnico da console: 42501.
// Senza sql/345 (dopo il ROLLBACK): titolare e segreteria come prima, nessun
// riquadro, nome vuoto, nessun avviso, nessun errore (solo il 404 di
// rpc/firmatari_abilitati_attiva).
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node firmatari-abilitati.spec.js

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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-firmatari-abilitati');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/345';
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
function avviaSito(cartella) {
  const SITO_DIR = cartella || SITO;
  return new Promise(ok => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/') p = '/index.html';
      const file = path.normalize(path.join(SITO_DIR, p));
      // Niente fuori dal sito e niente cartelle private (sql/, test/, .git)
      if (!file.startsWith(SITO_DIR + path.sep) || /^\/(sql|test|\.git|gestione-task|supabase)(\/|$)/.test(p) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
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
    if ((metodo === 'POST' || metodo === 'PUT') && m && !m[1]) {
      // finto storage: il file «c'è» per le funzioni del database (owner = chi carica)
      stato.caricamenti.push(m[2]);
      const c = verifica((h.authorization || '').replace(/^Bearer\s+/i, ''));
      const bucket = m[2].split('/')[0], nome = m[2].split('/').slice(1).join('/');
      psqlAdmin(`insert into storage.objects (bucket_id, name, owner_id, metadata) values ('${bucket}', '${nome.replace(/'/g, "''")}', '${c && c.sub}', '{"size":"1234","mimetype":"application/pdf"}')`);
      return json(200, { Key: m[2], Id: crypto.randomUUID() });
    }
    if (metodo === 'DELETE') {
      const bucket = (/^\/storage\/v1\/object\/([^/]+)$/.exec(p) || [])[1];
      let nomi = [];
      try { nomi = JSON.parse(req.postData() || '{}').prefixes || []; } catch (e) { nomi = []; }
      if (bucket && nomi.length) {
        stato.rimossi.push(...nomi);
        psqlAdmin(`delete from storage.objects where bucket_id = '${bucket}' and name in (${nomi.map(n => "'" + String(n).replace(/'/g, "''") + "'").join(',')})`);
      }
      return json(200, []);
    }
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
  const stato = { dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], rimossi: [], funzioni: [], percorso: null, agitoCome: 0, agitoComeValori: new Set() };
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




// ── Prova firmatari abilitati (sql/345) ────────────────────────────────
const q = x => "'" + String(x).replace(/'/g, "''") + "'";
const isoTra = giorni => { const d = new Date(); d.setDate(d.getDate() + giorni); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con345 = psql("select count(*) from pg_proc where proname = 'firmatari_abilitati_attiva'") === '1';

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), inf = primo('informatico'), seg = primo('segreteria'), tec = primo('tecnico');
  if (!tit || !inf || !seg || !tec) fermati('servono titolare, informatico, segreteria e tecnico attivi');
  const nome = u => ((u.nome || '') + ' ' + (u.cognome || '')).trim();

  const ID = { cli: crypto.randomUUID(), prev: crypto.randomUUID(), comm: crypto.randomUUID() };
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    ${con345 ? 'delete from public.firmatari_abilitati;' : ''}
    delete from public.commesse_storico where commessa_id = ${q(ID.comm)};
    delete from public.avvisi where rif_id = ${q(ID.comm)};
    delete from public.commesse where id = ${q(ID.comm)};
    delete from public.preventivi where id = ${q(ID.prev)};
    delete from public.clienti where id = ${q(ID.cli)};`);
  if (con345) psqlAdmin('delete from public.firmatari_abilitati');
  psqlAdmin(`set session_replication_role = replica;
    insert into public.clienti (id, ragione_sociale, stato) values (${q(ID.cli)}, 'PROVA sql/345 Cliente', 'attivo');
    insert into public.preventivi (id, cliente_id, stato, totale_imponibile, iva_perc, note, data_emissione, anticipo_richiesto)
    values (${q(ID.prev)}, ${q(ID.cli)}, 'accettato', 1000, 22, 'PROVA sql/345', current_date, false);
    insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, prezzo_unitario)
    values (${q(ID.prev)}, 'manodopera', 'Posa di porta tagliafuoco REI 60', 'pz', 2, 450);
    insert into public.commesse (id, anno, numero, cliente_id, preventivo_id, titolo, importo_imponibile, stato)
    values (${q(ID.comm)}, 2099, 945, ${q(ID.cli)}, ${q(ID.prev)}, 'PROVA sql/345 dichiarazione', 1000, 'fine_lavori');
    insert into public.commesse_storico (commessa_id, a_stato, tipo) values (${q(ID.comm)}, 'approvata', 'nascita');
    insert into public.commesse_storico (commessa_id, da_stato, a_stato, tipo) values (${q(ID.comm)}, 'approvata', 'fine_lavori', 'avanti');`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) && !(ammessi || []).includes(x.dove) && !(x.status === 400 && /relationship/.test(x.msg)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  const entra = async u => { const s = await apriSito(browser, url); sessioni.push(s); await login(s, u); return s; };
  const apriImpostazioni = async s => { await s.page.evaluate(() => gotoPage('impostazioni')); await attendiQuiete(s.stato, 1500); };
  const riquadro = s => s.page.evaluate(() => { const c = ge('si-firmatari-card'); const e = ge('si-firmatari-elenco'); return { visibile: !!c && getComputedStyle(c).display !== 'none', testo: e ? e.innerText : '' }; });
  // Dichiarazione: apre la commessa e la finestra, legge nome proposto e avvisi
  const dichiarazione = async s => {
    await s.page.evaluate(async id => { await openCommessaDetail(id); }, ID.comm);
    await attendiQuiete(s.stato, 1500);
    const c = await s.page.$('#cmd-dichiarazione-apri');
    if (!c) return { bottone: false };
    await c.click();
    await attendiQuiete(s.stato, 1500);
    return s.page.evaluate(() => ({ bottone: true, aperta: getComputedStyle(ge('m-dichiarazione-posa')).display !== 'none',
      nome: ge('dmo-responsabile').value, nota: ge('dmo-responsabile-nota') ? ge('dmo-responsabile-nota').innerText : '',
      avvisi: ge('dmo-avvisi').innerText, gialli: Array.from(document.querySelectorAll('#dmo-avvisi .al2.w')).map(x => x.innerText) }));
  };
  const testoPdf = s => s.page.evaluate(async () => { const p = await creaPdfDichiarazionePosa(); return p ? p.doc.output() : ''; });
  // Finestra del firmatario: compila e salva
  const compila = async (s, dati) => {
    await s.page.evaluate(d => {
      ge('mfa-utente').value = d.utente; ge('mfa-tipo').value = d.tipo; ge('mfa-abilitazione').value = d.abilitazione;
      ge('mfa-scadenza').value = d.scadenza || ''; ge('mfa-principale').value = d.principale ? 'si' : 'no'; ge('mfa-nota').value = d.nota || '';
    }, dati);
    await s.page.click('#mfa-salva');
    await attendiQuiete(s.stato, 1500);
  };

  try {
    if (!con345) {
      const s = await entra(tit);
      await apriImpostazioni(s);
      const r = await riquadro(s);
      if (r.visibile) KO('senza sql/345: riquadro «Firmatari abilitati» visibile');
      else righe.push('senza sql/345: titolare, Impostazioni > Team senza riquadro');
      const d = await dichiarazione(s);
      if (!d.aperta || d.nome !== '' || /✍️/.test(d.avvisi) || d.nota) KO('senza sql/345: dichiarazione ' + JSON.stringify(d));
      else righe.push('senza sql/345: titolare, dichiarazione con il responsabile vuoto e nessun avviso dei firmatari');
      if (!s.stato.rete.some(x => x.status === 404 && x.dove === '/rpc/firmatari_abilitati_attiva')) KO('senza sql/345: il sito non ha chiesto firmatari_abilitati_attiva');
      erroriJs(s, 'titolare senza 345'); erroriRete(s, 'titolare senza 345');
      await chiudi(s);
      const s2 = await entra(seg);
      const d2 = await dichiarazione(s2);
      if (!d2.aperta || d2.nome !== '' || /✍️/.test(d2.avvisi)) KO('senza sql/345: segreteria ' + JSON.stringify(d2));
      else righe.push('senza sql/345: segreteria, dichiarazione come prima (nome vuoto, nessun avviso)');
      erroriJs(s2, 'segreteria senza 345'); erroriRete(s2, 'segreteria senza 345');
      await chiudi(s2);
    } else {
      // 1. titolare
      const s1 = await entra(tit);
      await apriImpostazioni(s1);
      const r1 = await riquadro(s1);
      if (!r1.visibile || !/Nessuno registrato/.test(r1.testo)) KO('1. riquadro del titolare: ' + JSON.stringify(r1));
      else righe.push('1. titolare: riquadro «✍️ Firmatari abilitati» in Impostazioni > Team, vuoto');
      await s1.page.click('#si-firmatari-aggiungi');
      await attendiQuiete(s1.stato, 500);
      await compila(s1, { utente: tit.id, tipo: 'dichiarazione_posa', abilitazione: 'Responsabile tecnico DM 37/08, lettere a, b, g', scadenza: isoTra(365), principale: true, nota: 'PROVA sql/345 da visura' });
      const db1 = psql(`select tipo_documento || '|' || principale || '|' || scadenza || '|' || abilitazione from public.firmatari_abilitati where utente_id = ${q(tit.id)}`);
      if (db1 !== 'dichiarazione_posa|true|' + isoTra(365) + '|Responsabile tecnico DM 37/08, lettere a, b, g') KO('1. firmatario nel database: ' + db1);
      else righe.push('1. titolare: registrato ' + nome(tit) + ' responsabile tecnico DM 37/08 principale, scadenza ' + isoTra(365));
      const r1b = await riquadro(s1);
      if (!r1b.testo.includes(nome(tit)) || !/Principale/.test(r1b.testo) || /scaduta/.test(r1b.testo)) KO('1. riquadro dopo il salvataggio: ' + r1b.testo.slice(0, 300));
      else righe.push('1. riquadro: ' + nome(tit) + ' «Principale» con la scadenza');
      const d1 = await dichiarazione(s1);
      if (!d1.aperta || d1.nome !== nome(tit) || d1.gialli.some(a => /✍️/.test(a)) || !/Proposto dai firmatari abilitati/.test(d1.nota)) KO('1. dichiarazione: ' + JSON.stringify(d1));
      else righe.push('1. dichiarazione: responsabile tecnico «' + d1.nome + '» proposto, nessun avviso');
      const pdf1 = await testoPdf(s1);
      if (!pdf1.includes('(' + nome(tit) + ')')) KO('1. il PDF non contiene il nome del responsabile tecnico');
      else righe.push('1. PDF della dichiarazione con il nome del responsabile tecnico');
      try { await (await s1.page.$('#m-dichiarazione-posa .modal')).screenshot({ path: path.join(CARTELLA_OUT, 'dichiarazione-valido.png') }); } catch (e) { /* solo per guardarla */ }
      await s1.page.evaluate(() => closeM('m-dichiarazione-posa'));
      // abilitazione scaduta (✏️ Modifica)
      await apriImpostazioni(s1);
      const id1 = psql(`select id from public.firmatari_abilitati where utente_id = ${q(tit.id)}`);
      await s1.page.click('[data-firmatario="' + id1 + '"] button');
      await attendiQuiete(s1.stato, 500);
      const f1 = await s1.page.evaluate(() => ({ utente: ge('mfa-utente').value, abilitazione: ge('mfa-abilitazione').value, titolo: ge('mfa-titolo').innerText }));
      if (f1.utente !== tit.id || !/Modifica/.test(f1.titolo)) KO('1. ✏️ Modifica non apre la riga: ' + JSON.stringify(f1));
      await compila(s1, { utente: tit.id, tipo: 'dichiarazione_posa', abilitazione: f1.abilitazione, scadenza: isoTra(-1), principale: true });
      const r1c = await riquadro(s1);
      if (!/scaduta il/.test(r1c.testo) || !/nessun firmatario valido/.test(r1c.testo)) KO('1. avviso al titolare nel riquadro: ' + r1c.testo.slice(0, 400));
      else righe.push('1. abilitazione scaduta: avviso giallo al titolare nel riquadro');
      try { await (await s1.page.$('#si-firmatari-card')).screenshot({ path: path.join(CARTELLA_OUT, 'riquadro-scaduto.png') }); } catch (e) { /* solo per guardarla */ }
      const d1b = await dichiarazione(s1);
      if (!d1b.aperta || d1b.nome !== '' || !d1b.gialli.some(a => /✍️/.test(a) && /scaduta il/.test(a)) || d1b.nota) KO('1. dichiarazione con abilitazione scaduta: ' + JSON.stringify(d1b));
      else righe.push('1. dichiarazione con abilitazione scaduta: nome non proposto, avviso giallo «' + d1b.gialli.find(a => /✍️/.test(a)).slice(0, 90) + '…»');
      await s1.page.evaluate(() => closeM('m-dichiarazione-posa'));
      erroriJs(s1, 'titolare'); erroriRete(s1, 'titolare');
      await chiudi(s1);

      // 2. informatico: firmatario alternativo dalla finestra
      const s2 = await entra(inf);
      await apriImpostazioni(s2);
      const r2 = await riquadro(s2);
      if (!r2.visibile) KO('2. informatico: riquadro assente');
      await s2.page.click('#si-firmatari-aggiungi');
      await attendiQuiete(s2.stato, 500);
      await compila(s2, { utente: seg.id, tipo: 'dichiarazione_posa', abilitazione: 'Secondo abilitato DM 37/08 (PROVA)', scadenza: '', principale: false });
      const db2 = psql(`select principale || '|' || coalesce(scadenza::text, 'senza') from public.firmatari_abilitati where utente_id = ${q(seg.id)}`);
      if (db2 !== 'false|senza') KO('2. informatico: alternativo nel database ' + db2);
      else righe.push('2. informatico (ROLE titolare): riquadro presente, registrato il firmatario alternativo ' + nome(seg));
      erroriJs(s2, 'informatico'); erroriRete(s2, 'informatico');
      await chiudi(s2);

      // 3. segreteria
      const s3 = await entra(seg);
      const r3 = await s3.page.evaluate(() => { const c = ge('si-firmatari-card'); return !!c && getComputedStyle(c).display !== 'none' && canAccessPage('impostazioni'); });
      if (r3) KO('3. segreteria: riquadro visibile');
      const d3 = await dichiarazione(s3);
      if (!d3.aperta || d3.nome !== nome(seg) || !d3.gialli.some(a => /alternativo/.test(a) && /scaduta il/.test(a) && /Avvisa il titolare/.test(a))) KO('3. segreteria, dichiarazione: ' + JSON.stringify(d3));
      else righe.push('3. segreteria: la dichiarazione propone l\'alternativo «' + d3.nome + '» con l\'avviso sul principale scaduto');
      try { await (await s3.page.$('#m-dichiarazione-posa .modal')).screenshot({ path: path.join(CARTELLA_OUT, 'dichiarazione-alternativo.png') }); } catch (e) { /* solo per guardarla */ }
      await s3.page.evaluate(() => closeM('m-dichiarazione-posa'));
      const c3 = await s3.page.evaluate(async (u, id) => {
        const a = await db.rpc('salva_firmatario_abilitato', { p_id: null, p_utente_id: u, p_tipo_documento: 'pos', p_abilitazione: 'Da console', p_scadenza: null, p_principale: true, p_nota: null });
        const b = await db.rpc('togli_firmatario_abilitato', { p_id: id });
        return { salva: a.error && a.error.code, togli: b.error && b.error.code };
      }, seg.id, id1);
      const n3 = psql('select count(*) from public.firmatari_abilitati');
      if (c3.salva !== '42501' || c3.togli !== '42501' || n3 !== '2') KO('3. segreteria da console: ' + JSON.stringify(c3) + ' righe=' + n3);
      else righe.push('3. segreteria da console: registrare e togliere rifiutati dal database (42501), righe intatte');
      erroriJs(s3, 'segreteria'); erroriRete(s3, 'segreteria', ['/rpc/salva_firmatario_abilitato', '/rpc/togli_firmatario_abilitato']);
      await chiudi(s3);

      // 4. tecnico da console
      const s4 = await entra(tec);
      const c4 = await s4.page.evaluate(async u => {
        const a = await db.rpc('salva_firmatario_abilitato', { p_id: null, p_utente_id: u, p_tipo_documento: 'pos', p_abilitazione: 'Da console', p_scadenza: null, p_principale: true, p_nota: null });
        const l = await db.from('firmatari_abilitati').select('id');
        return { salva: a.error && a.error.code, righe: (l.data || []).length };
      }, tec.id);
      if (c4.salva !== '42501' || c4.righe !== 0) KO('4. tecnico da console: ' + JSON.stringify(c4));
      else righe.push('4. tecnico da console: registrare rifiutato (42501), nessuna riga letta');
      erroriJs(s4, 'tecnico'); erroriRete(s4, 'tecnico', ['/rpc/salva_firmatario_abilitato']);
      await chiudi(s4);
    }
  } catch (e) {
    KO('ECCEZIONE: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try { pulisci(); } catch (e) { KO('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
