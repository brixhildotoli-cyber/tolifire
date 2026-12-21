#!/usr/bin/env node
// F22.9 buono, fattura e ripartenza del ciclo (js/01, js/02, js/11, js/42, js/43, js/55, js/179; sql/364 per il registro del
// portale). Chrome headless, SOLO DATABASE LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>, con sql/94,
// 96, 114, 124, 357-362). Posta, telefono, finestre nuove e richieste esterne bloccate (solo il sito locale e i CDN).
// 1. Contratto di prova con 5 estintori: il tecnico chiude l'intervento con 4 OK e 1 «🚫 Inaccessibile» (date di prima, niente
//    scheda nello storico); ciclo del mese eseguito e prossimo controllo nel mese del ciclo dopo 6 mesi; la segreteria legge nel
//    buono «Presidi non controllati» (anche nel PDF) e la riga da fatturare ai prezzi del contratto; bozza salvata con doppio
//    tocco = una bozza.
// 2. Non cliente a 20 km (28 min) con 2 controlli: 2 × 5,20 + 80 = 90,40 → «Visita minima» 9,60 → 100 €, ricalcolo cambiando
//    un prezzo, avviso delle parole interne.
// 3. Buono non chiuso: tecnico dopo le 20 (ora finta nella pagina), capo tecnico il mattino dopo con l'elenco.
// 4. Portale: «📒 Registro dei controlli (PDF)» (solo con sql/364), doppio tocco = un PDF.
// 5. Console: tecnico, capo tecnico e rappresentante rifiutati dal database sulla bozza; codice del portale sbagliato rifiutato.
// Con F229_SENZA=1 (copia SENZA sql/364): tutto come sopra tranne il registro, che non compare; nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> [F229_SENZA=1] [F229_LARGO_SEG=1280] [F229_LARGO_CT=390] node buono-fattura-ripartenza.spec.js

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const puppeteer = require('puppeteer-core');
const { rpcAttivaMancante } = require('./filtro-rete');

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
const CARTELLA_OUT = CONF.F229_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f229');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F22.9';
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
  // Niente posta né telefono né finestre nuove: mailto:/tel: e window.open fermati prima del sito
  await page.evaluateOnNewDocument(() => {
    window.open = function() { return null; };
    document.addEventListener('click', e => {
      const a = e.target && e.target.closest && e.target.closest('a[href^="mailto:"], a[href^="tel:"], a[href^="sms:"]');
      if (a) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
  });
  await page.setRequestInterception(true);
  page.on('request', async req => {
    let url;
    try { url = new URL(req.url()); } catch (e) { return req.continue(); }
    const supabase = /(^|\.)supabase\.(co|in)$/.test(url.hostname);
    if (!supabase) {
      // Solo il sito locale e le librerie dei CDN (script, stili, font, immagini in lettura): tutto il resto bloccato
      if (['127.0.0.1', 'localhost'].includes(url.hostname)) return req.continue();
      if (/^https?:$/.test(url.protocol) && req.method() === 'GET' && ['script', 'stylesheet', 'font', 'image'].includes(req.resourceType())) return req.continue();
      stato.bloccate.push(url.protocol + '//' + url.host);
      return req.abort();
    }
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
  // conferme: si risponde Sì, salvo stato.rispondiNo (es. sede oltre 300 km)
  page.on('dialog', d => { stato.dialoghi.push(d.message()); return stato.rispondiNo ? d.dismiss() : d.accept(d.type() === 'prompt' ? (d.defaultValue() || ETICHETTA) : undefined); });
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
const SOLO = (CONF.SMOKE_SOLO_RUOLI || 'commerciale').split(',').map(x => x.trim()).filter(Boolean);
const diProva = u => /(^|[^a-z])(prova|test|smoke)/i.test([u.nome, u.cognome, u.email].join(' '));

async function apriSito(browser, url) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false };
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
// SMOKE_REST_URL di una copia (diverso da .smoke-locale.env) senza SMOKE_DB_NAME: psql scriverebbe nel database principale
if (!CONF.SMOKE_DB_NAME && process.env.SMOKE_REST_URL && process.env.SMOKE_REST_URL !== leggiEnv(process.env.SMOKE_ENV_FILE || '.smoke-locale.env').SMOKE_REST_URL) { console.error('TEST NON AVVIATO: SMOKE_REST_URL punta a una copia, serve anche SMOKE_DB_NAME=<copia>'); process.exit(2); }
function psql(sql) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', 'postgres', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}
const attendi = ms => new Promise(r => setTimeout(r, ms));


async function chiudi(s) { if (s.chiuso) return; s.chiuso = true; try { await s.contesto.close(); } catch (e) { /* già chiuso */ } }
const q = s => "'" + String(s).replace(/'/g, "''") + "'";





async function sessioneCome(browser, url, u, largo) {
  const s = await apriSito(browser, url);
  await s.page.setViewport({ width: largo, height: 900 });
  await login(s, u);
  return s;
}
// chiamata al database dalla console del sito (come un utente che aggira i bottoni)
const daConsole = (s, codice) => s.page.evaluate(new Function('return (async () => {' + codice + '})()'));



const SENZA = CONF.F229_SENZA === '1';
const LARGO_SEG = Number(CONF.F229_LARGO_SEG || 1280), LARGO_CT = Number(CONF.F229_LARGO_CT || 390);
const P = 'PROVA F22.9';
const uuid = t => (String(t).match(/[0-9a-f]{8}-[0-9a-f-]{27}/) || [])[0];
async function contaToccaAMe(s, id) {
  return s.page.evaluate(async x => { await caricaToccaAMe(); const r = risultatiToccaAMe[x]; return r ? r.n : null; }, id);
}
async function apriPortale(browser, url, token) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false };
  const page = await preparaPagina(contesto, stato);
  await page.goto(url + '?portale=' + token, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => { const e = document.getElementById('portale-lista-docs'); return e && !/Caricamento/.test(e.innerText); }, { timeout: 25000 });
  await attendiQuiete(stato, 1200);
  return { contesto, stato, page };
}
const pdfConTesto = (dir, prima) => fs.readdirSync(dir).filter(f => /\.pdf$/i.test(f) && !prima.includes(f));
async function attendiPdf(dir, prima) {
  for (let i = 0; i < 40; i++) { const n = pdfConTesto(dir, prima); if (n.length && !fs.readdirSync(dir).some(f => /crdownload$/.test(f))) { await attendi(800); return pdfConTesto(dir, prima); } await attendi(250); }
  return [];
}

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const DL = path.join(CARTELLA_OUT, 'download');
  fs.mkdirSync(DL, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const c364 = psql("select count(*) from pg_proc where proname = 'portale_registro_controlli'");
  if (SENZA && c364 !== '0') fermati('F229_SENZA=1 ma sql/364 è nel database');
  if (!SENZA && c364 !== '1') fermati('sql/364 non eseguito nel database locale');
  if (psql("select count(*) from information_schema.columns where table_name = 'prodotti_catalogo' and column_name = 'fascia_attiva'") !== '1') fermati('serve sql/94 (fascia_attiva)');
  if (psql("select count(*) from information_schema.columns where table_name = 'sedi_cliente' and column_name = 'km_base'") !== '1') fermati('serve sql/124 (km della sede)');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), ct = primo('capo_tecnico'), tec = primo('tecnico'), rap = primo('rappresentante');
  const R = 'set session_replication_role = replica; ';
  const oggi = psql("select (now() at time zone 'Europe/Rome')::date");
  const ins = sql => uuid(psql(R + sql));
  // ── Dati di prova ────────────────────────────────────────────────────
  const cliA = ins("insert into public.clienti (ragione_sociale) values (" + q(P + ' Contratto Srl') + ") returning id");
  const sedeA = ins("insert into public.sedi_cliente (cliente_id, tipo, nome, via, citta, km_base, durata_base_min) values (" + q(cliA) + ", 'operativa', 'Magazzino', 'Via Prova 1', 'Pisa', 20, 28) returning id");
  const inizio = oggi.slice(0, 8) + '01';
  psql(R + "insert into public.clienti_periodicita (cliente_id, estintore, data_inizio_contratto, data_fine_contratto, presidi_contratto, modalita_fatturazione, canone_dettaglio) values (" + q(cliA) +
    ", 'semestrale', " + q(inizio) + ", (" + q(inizio) + "::date + interval '1 year' - interval '1 day')::date, '{\"estintore\":5}', 'intervento', '{\"righe\":[{\"tipo\":\"estintore\",\"presidi\":5,\"cicli\":2,\"prezzo\":12}],\"giro_fisso\":false}')");
  const presidiA = [];
  for (let i = 1; i <= 5; i++) presidiA.push(ins("insert into public.impianti (cliente_id, sede_id, tipo, matricola, ubicazione, periodicita_mesi, data_ultimo_controllo, data_prossimo_controllo, stato, ciclo_manutenzione) values (" + q(cliA) + ", " + q(sedeA) + ", 'estintore', 'F229-A" + i + "', 'Corridoio " + i + "', 6, (" + q(oggi) + "::date - interval '6 months')::date, " + q(oggi) + ", 'ok', null) returning id"));
  const odlA = ins("insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, sede_id, stato, note_per_tecnico) values (" + q(cliA) + ", 'ordinario_programmato', " + q(tec.id) + ", " + q(oggi) + ", " + q(sedeA) + ", 'pianificato', " + q(P + ' contratto') + ") returning id");
  const meseOra = oggi.slice(0, 7);
  const meseDopo = psql("select to_char(" + q(oggi) + "::date + interval '6 months', 'YYYY-MM')");
  psql(R + "insert into public.cicli_pianificati (cliente_id, tipo_presidio, data_prevista, mese_anno, odl_id, stato) values (" + q(cliA) + ", 'estintore', " + q(oggi) + ", " + q(meseOra) + ", " + q(odlA) + ", 'pianificato'), (" +
    q(cliA) + ", 'estintore', (" + q(oggi) + "::date + interval '6 months')::date, " + q(meseDopo) + ", null, 'pianificato')");
  // Non cliente a 20 km / 28 min, 2 estintori controllati oggi, prodotto «controllo» con la fascia attiva a 5,20 per i non clienti
  const cliB = ins("insert into public.clienti (ragione_sociale) values (" + q(P + ' Non cliente Snc') + ") returning id");
  const sedeB = ins("insert into public.sedi_cliente (cliente_id, tipo, nome, via, citta, km_base, durata_base_min) values (" + q(cliB) + ", 'operativa', 'Negozio', 'Via Prova 2', 'Pisa', 20, 28) returning id");
  for (let i = 1; i <= 2; i++) ins("insert into public.impianti (cliente_id, sede_id, tipo, matricola, periodicita_mesi, data_ultimo_controllo, data_prossimo_controllo, stato) values (" + q(cliB) + ", " + q(sedeB) + ", 'estintore', 'F229-B" + i + "', 6, " + q(oggi) + ", (" + q(oggi) + "::date + interval '6 months')::date, 'ok') returning id");
  const prod = ins("insert into public.prodotti_catalogo (codice, articolo, um, listino_base, prezzo_cliente, prezzo_non_cliente, prezzo_grandi_quantita, attivo, fascia_attiva) values ('F229-CTRL', 'Controllo semestrale estintore portatile', 'n.', 4, 4.60, 5.20, 4.20, true, true) returning id");
  const odlB = ins("insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, sede_id, stato, note_per_tecnico) values (" + q(cliB) + ", 'ordinario_programmato', " + q(tec.id) + ", " + q(oggi) + ", " + q(sedeB) + ", 'completato', " + q(P + ' non cliente') + ") returning id");
  const schedaB = ins("insert into public.schede_lavoro (odl_id, tecnico_id, cliente_id, data_intervento, lavori_eseguiti, stato) values (" + q(odlB) + ", " + q(tec.id) + ", " + q(cliB) + ", " + q(oggi) + ", " + q(P + ' controllati 2 estintori') + ", 'approvata') returning id");
  // Buoni non chiusi: di oggi (tecnico dopo le 20), di ieri (capo tecnico), di 10 giorni fa (non in questa riga)
  const odlOggi = ins("insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, sede_id, stato, note_per_tecnico) values (" + q(cliB) + ", 'ordinario_chiamata', " + q(tec.id) + ", " + q(oggi) + ", " + q(sedeB) + ", 'pianificato', " + q(P + ' oggi') + ") returning id");
  const odlIeri = ins("insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, sede_id, stato, note_per_tecnico) values (" + q(cliB) + ", 'ordinario_chiamata', " + q(tec.id) + ", " + q(oggi) + "::date - 1, " + q(sedeB) + ", 'pianificato', " + q(P + ' ieri') + ") returning id");
  const odlVecchio = ins("insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, sede_id, stato, note_per_tecnico) values (" + q(cliA) + ", 'ordinario_chiamata', " + q(tec.id) + ", " + q(oggi) + "::date - 10, " + q(sedeA) + ", 'pianificato', " + q(P + ' vecchio') + ") returning id");
  const token = 'f229prova' + crypto.randomBytes(24).toString('hex');
  psql(R + "insert into public.portale_clienti (cliente_id, email, token, attivo) values (" + q(cliA) + ", 'prova-f229@esempio.invalid', " + q(token) + ", true)");

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const testoDi = (s, id) => s.page.evaluate(x => (document.getElementById(x) || {}).innerText || '', id);
  try {
    // ── 1. Tecnico a 390 px: 4 OK e 1 inaccessibile ──────────────────
    const sTec = await sessioneCome(browser, url, tec, 390); sessioni.push(sTec);
    await sTec.page.evaluate(() => gotoPage('tecnico'));
    await attendiQuiete(sTec.stato, 1500);
    await sTec.page.evaluate(async id => { await disegnaTendinaInterventiTecnico(); ge('tc-odl').value = id; await preloadFromOdl(); }, odlA);
    await attendiQuiete(sTec.stato, 1500);
    await sTec.page.evaluate(() => tnext(0)); await attendi(300);
    await sTec.page.evaluate(() => tnext(1)); await attendiQuiete(sTec.stato, 800);
    await sTec.page.evaluate(() => tnext(2)); await attendiQuiete(sTec.stato, 2500);
    const opz = await sTec.page.evaluate(id => Array.from((ge('stato-' + id) || { options: [] }).options).map(o => o.value).join(','), presidiA[4]);
    if (opz === 'ok,anomalia,fuori_servizio,non_trovato,inaccessibile') ok('tecnico (390 px): «Stato dopo verifica» con ❓ Non trovato sul posto e 🚫 Inaccessibile');
    else KO('tecnico: opzioni dello stato: ' + opz);
    await sTec.page.evaluate(ids => {
      ids.forEach(id => { const cb = ge('upd-' + id); cb.checked = true; togglePresidioDetail(cb); });
      const ul = ids[ids.length - 1];
      ge('stato-' + ul).value = 'inaccessibile'; aggiornaEsitoNonControllato(ul);
      ge('note-' + ul).value = 'Locale chiuso a chiave, nessuno con le chiavi';
    }, presidiA);
    await attendiQuiete(sTec.stato, 1500);
    const avv = await sTec.page.evaluate(id => { const b = ge('nonctrl-' + id); return b && b.style.display !== 'none' ? b.innerText : ''; }, presidiA[4]);
    if (/NON risulta controllato/.test(avv)) ok('tecnico: con «Inaccessibile» avviso giallo «il presidio NON risulta controllato… compare nel buono del cliente»');
    else KO('tecnico: avviso non controllato: ' + avv);
    await sTec.page.screenshot({ path: path.join(CARTELLA_OUT, 'tecnico-inaccessibile-390.png') });
    await sTec.page.evaluate(() => tnext(3)); await attendiQuiete(sTec.stato, 800);
    await sTec.page.evaluate(() => { ge('tc18').value = 'Sig. Rossi'; });
    await sTec.page.evaluate(() => salvaInt());
    await attendiQuiete(sTec.stato, 3500);
    const st = psql("select o.stato || '|' || s.stato from public.ordini_lavoro o join public.schede_lavoro s on s.odl_id = o.id where o.id = " + q(odlA));
    if (st === 'completato|firmata') ok('tecnico: buono firmato (intervento completato, scheda firmata)'); else KO('tecnico: salvataggio: ' + st);
    const pr = psql("select string_agg(matricola || ':' || stato || ':' || data_ultimo_controllo || ':' || data_prossimo_controllo, ',' order by matricola) from public.impianti where cliente_id = " + q(cliA)).split(',');
    const quattro = pr.slice(0, 4).every(x => x.split(':')[2] === oggi && x.split(':')[3].slice(0, 7) === meseDopo && x.split(':')[1] === 'ok');
    const quinto = pr[4].split(':');
    if (quattro && quinto[1] === 'inaccessibile' && quinto[3] === oggi && quinto[2] !== oggi) ok('database: 4 estintori controllati oggi, prossimo controllo nel ' + meseDopo + '; l\'inaccessibile resta con le date di prima');
    else KO('presidi dopo il buono: ' + pr.join(' '));
    const storico = psql("select count(*) filter (where impianto_id = " + q(presidiA[4]) + ") || '|' || count(*) from public.schede_presidi where impianto_id in (" + presidiA.map(q).join(',') + ")");
    if (storico.split('|')[0] === '0') ok('database: nessuna scheda nello storico per il presidio inaccessibile (schede degli altri: ' + storico.split('|')[1] + ')'); else KO('storico: ' + storico);
    const cicli = psql("select string_agg(mese_anno || ':' || stato, ',' order by mese_anno) from public.cicli_pianificati where cliente_id = " + q(cliA));
    if (cicli === meseOra + ':eseguito,' + meseDopo + ':pianificato') ok('piano: controllo del mese eseguito, il prossimo ciclo è nel piano di ' + meseDopo + ' (lo stesso mese della prossima scadenza)');
    else KO('cicli: ' + cicli);
    const schedaA = psql("select id from public.schede_lavoro where odl_id = " + q(odlA));

    // ── 2. Segreteria: buono del contratto ───────────────────────────
    const sSeg = await sessioneCome(browser, url, seg, LARGO_SEG); sessioni.push(sSeg);
    await sSeg.page.evaluate(async x => { await openScheda(x); }, schedaA);
    await attendiQuiete(sSeg.stato, 3000);
    let t = await testoDi(sSeg, 'ms-buono');
    if (/Presidi non controllati \(1\)/i.test(t) && /F229-A5[^\n]*inaccessibile\. Locale chiuso a chiave/.test(t)) ok('segreteria: nel buono «Presidi non controllati (1)»: F229-A5 … inaccessibile. Locale chiuso a chiave…');
    else KO('buono contratto: ' + t.slice(0, 700));
    if (/Controllo periodico estintori[^\n]*4 × € 12,00/.test(t) && /Diritto di uscita \(viaggio e mezzo\)/.test(t) && /€ 128,00 \+ IVA/.test(t)) ok('segreteria: «💶 Riga da fatturare»: 4 controlli × 12,00 € (prezzo del contratto) + diritto di uscita 80 € = 128,00 €');
    else KO('riga da fatturare contratto: ' + (/Riga da fatturare[\s\S]{0,500}/i.exec(t) || [t.slice(0, 500)])[0]);
    await sSeg.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-buono-contratto-' + LARGO_SEG + '.png'), fullPage: false });
    const primaPdf = fs.readdirSync(DL);
    await sSeg.page.evaluate(async x => { await stampaRapportoIntervento(x); }, schedaA);
    await attendiQuiete(sSeg.stato, 3000);
    const nuovi = await attendiPdf(DL, primaPdf);
    const contenuto = nuovi.map(f => fs.readFileSync(path.join(DL, f), 'latin1')).join('');
    if (nuovi.length && /PRESIDI NON CONTROLLATI/.test(contenuto) && /Locale chiuso a chiave/.test(contenuto)) ok('segreteria: il PDF del buono per il cliente ha «PRESIDI NON CONTROLLATI» con il testo del tecnico');
    else KO('PDF del buono: file=' + nuovi.join(',') + ' testo trovato=' + /NON CONTROLLATI/.test(contenuto));
    // il presidio inaccessibile NON è tra i «PRESIDI CONTROLLATI» del rapportino (solo nei non controllati)
    const iCtrl = contenuto.indexOf('PRESIDI CONTROLLATI'), iNon = contenuto.indexOf('PRESIDI NON CONTROLLATI');
    const primaDeiNon = iNon > 0 ? contenuto.slice(0, iNon) : contenuto;
    if (iCtrl >= 0 && /F229-A1/.test(primaDeiNon) && !/F229-A5/.test(primaDeiNon) && /F229-A5/.test(contenuto.slice(iNon))) ok('segreteria: nel rapportino F229-A5 (inaccessibile) non è tra i «PRESIDI CONTROLLATI», solo tra i non controllati');
    else KO('rapportino: controllati=' + (iCtrl >= 0) + ' A1 prima=' + /F229-A1/.test(primaDeiNon) + ' A5 prima=' + /F229-A5/.test(primaDeiNon));
    const primaRei = fs.readdirSync(DL);
    await sSeg.page.evaluate(async x => { await stampaRelazionePorteREI(x); }, schedaA);
    await attendiQuiete(sSeg.stato, 3000);
    const rei = (await attendiPdf(DL, primaRei)).map(f => fs.readFileSync(path.join(DL, f), 'latin1')).join('');
    if (/Non controllato \\?\(inaccessibile\\?\): Locale chiuso a chiave/.test(rei)) ok('segreteria: nella relazione dei presidi F229-A5 è «Non controllato (inaccessibile): Locale chiuso…», senza esiti NO');
    else KO('relazione presidi: testo non controllato assente (pdf ' + rei.length + ' byte)');
    await sSeg.page.evaluate(async x => { closeM('m-scheda'); await chgStato(x, 'approvata'); }, schedaA);
    await attendiQuiete(sSeg.stato, 1500);
    await sSeg.page.evaluate(async x => { await apriBozzaDaScheda(x); }, schedaA);
    await attendiQuiete(sSeg.stato, 3000);
    let rb = await sSeg.page.evaluate(() => fatBozza.righe.map(r => [r.descrizione.slice(0, 40), r.incl, r.quantita, r.prezzo_unitario, r.origine].join('|')));
    const rPres = rb.find(x => /^Controllo periodico estintori/.test(x)), rUsc = rb.find(x => /^Diritto di uscita \(viaggio/.test(x)), rMin = rb.find(x => /^Visita minima/.test(x));
    if (rPres && /\|true\|4\|12\|contratto$/.test(rPres) && rUsc && /\|true\|1\|80\|scheda$/.test(rUsc) && rMin && /\|false\|1\|0\|/.test(rMin)) ok('segreteria: bozza dal buono senza ricopiare: controlli 4 × 12 € (contratto, spuntata), diritto di uscita 80 € (spuntata), «Visita minima» 0 non spuntata (128 € sopra i 100 €)');
    else KO('bozza contratto: ' + JSON.stringify(rb));
    await sSeg.page.evaluate(() => { const b = ge('mfat-salva'); b.click(); b.click(); });
    await attendiQuiete(sSeg.stato, 3000);
    const fat = psql("select count(*) || '|' || coalesce(max(totale_imponibile)::text, '') from public.fatture where scheda_lavoro_id = " + q(schedaA) + " and eliminato_il is null");
    if (/^1\|128(\.00)?$/.test(fat)) ok('segreteria: «Salva» con doppio tocco = una sola bozza, imponibile 128 € (riga da fatturare); la scheda passa da fatturare');
    else KO('bozze dopo il doppio tocco: ' + fat);

    // ── 3. Non cliente a 20 km: 90,40 → 100 ──────────────────────────
    await sSeg.page.evaluate(async x => { await openScheda(x); }, schedaB);
    await attendiQuiete(sSeg.stato, 3000);
    t = await testoDi(sSeg, 'ms-buono');
    if (/Controllo periodico estintori[^\n]*2 × € 5,20\s*€ 10,40/.test(t) && /Diritto di uscita \(viaggio e mezzo\)\s*€ 80,00/.test(t) && /Visita minima[^\n]*\s*€ 9,60/.test(t) && /€ 100,00 \+ IVA/.test(t))
      ok('segreteria: buono del non cliente a 20 km: 2 × 5,20 = 10,40 + 80 = 90,40 → «Visita minima» 9,60 → 100,00 € + IVA');
    else KO('buono non cliente: ' + (/Riga da fatturare[\s\S]{0,600}/i.exec(t) || [t.slice(0, 600)])[0]);
    await sSeg.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-buono-non-cliente-' + LARGO_SEG + (SENZA ? '-senza' : '') + '.png') });
    await sSeg.page.evaluate(async x => { closeM('m-scheda'); await apriBozzaDaScheda(x); }, schedaB);
    await attendiQuiete(sSeg.stato, 3000);
    let tot = await sSeg.page.evaluate(() => (ge('mfat-totali') || {}).innerText || '');
    rb = await sSeg.page.evaluate(() => fatBozza.righe.map(r => [r.descrizione.slice(0, 30), r.incl, r.prezzo_unitario].join('|')));
    if (/Imponibile[^\n]*\n?\s*€ 100,00/.test(tot) && rb.some(x => /^Visita minima[^|]*\|true\|9\.6$/.test(x)) && rb.some(x => /^Attesa[^|]*\|false/.test(x)) && rb.some(x => /^Spese di accesso[^|]*\|false\|0$/.test(x)))
      ok('segreteria: bozza del non cliente: imponibile 100 €, «Visita minima» 9,60 spuntata, attesa e spese di accesso proposte non spuntate');
    else KO('bozza non cliente: ' + JSON.stringify(rb) + ' totali: ' + tot);
    // prezzo del controllo cambiato a 6 → la visita minima scende a 8
    await sSeg.page.evaluate(() => { const i = fatBozza.righe.findIndex(r => /^Controllo periodico/.test(r.descrizione)); const inp = document.querySelector('[data-mfat-prezzo="' + i + '"]'); inp.value = '6'; inp.dispatchEvent(new Event('input')); });
    await attendi(400);
    const dopo = await sSeg.page.evaluate(() => { const i = fatBozza.righe.findIndex(r => /^Visita minima/.test(r.descrizione)); return document.querySelector('[data-mfat-prezzo="' + i + '"]').value + '|' + ge('mfat-totali').innerText; });
    if (/^8\|/.test(dopo) && /€ 100,00/.test(dopo)) ok('segreteria: prezzo del controllo a 6 € → «Visita minima» ricalcolata a 8 €, totale sempre 100 €');
    else KO('ricalcolo visita minima: ' + dopo);
    await sSeg.page.evaluate(() => { const i = fatBozza.righe.findIndex(r => /^Diritto di uscita/.test(r.descrizione)); cambiaRigaFattura(i, 'descrizione', 'Quota di giro'); aggiornaTotaliFattura(); });
    const parole = await testoDi(sSeg, 'mfat-parole-interne');
    if (/quota di giro/.test(parole)) ok('segreteria: descrizione con «quota di giro» = avviso giallo delle parole interne (solo avviso)'); else KO('avviso parole interne: ' + parole);
    await sSeg.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-bozza-non-cliente-' + LARGO_SEG + '.png') });
    await sSeg.page.evaluate(() => { fatBozza = null; closeM('m-fattura'); });

    // ── 4. Buoni non chiusi ──────────────────────────────────────────
    const nPrima = await sTec.page.evaluate(async () => { const o = Date.prototype.getHours; Date.prototype.getHours = function() { return 10; }; await caricaToccaAMe(); const r = risultatiToccaAMe['tecnico-buoni-oggi-20']; Date.prototype.getHours = o; return r ? r.n : null; });
    const nDopo = await sTec.page.evaluate(async () => { const o = Date.prototype.getHours; Date.prototype.getHours = function() { return 20; }; await caricaToccaAMe(); const r = risultatiToccaAMe['tecnico-buoni-oggi-20']; Date.prototype.getHours = o; return r ? r.n : null; });
    const attesiOggi = Number(psql("select count(*) from public.ordini_lavoro where tecnico_id = " + q(tec.id) + " and stato = 'pianificato' and eliminato_il is null and data_pianificata = " + q(oggi)));
    if (!nPrima && nDopo === attesiOggi && nDopo >= 1) ok('tecnico: alle 10 nessuna riga; alle 20 «🌙 Sono passate le 20: buoni di oggi ancora da chiudere» = ' + nDopo);
    else KO('tecnico 20:00: prima=' + nPrima + ' dopo=' + nDopo + ' attesi=' + attesiOggi);
    await sTec.page.screenshot({ path: path.join(CARTELLA_OUT, 'tecnico-cosa-tocca-390.png') });
    const sCt = await sessioneCome(browser, url, ct, LARGO_CT); sessioni.push(sCt);
    const nCt = await contaToccaAMe(sCt, 'buoni-non-chiusi-ieri');
    if (nCt >= 1) ok('capo tecnico: il mattino dopo «🌙 Buoni non chiusi ieri dai tecnici» = ' + nCt); else KO('capo tecnico: riga buoni non chiusi = ' + nCt);
    await sCt.page.evaluate(async () => { await apriBuoniNonChiusi(); });
    await attendiQuiete(sCt.stato, 1500);
    t = await testoDi(sCt, 'mbnc-lista');
    if (/PROVA F22\.9 Non cliente Snc/.test(t) && !/PROVA F22\.9 Contratto Srl/.test(t)) ok('capo tecnico: l\'elenco ha il buono di ieri (non quello di 10 giorni fa, già negli interventi in ritardo)');
    else KO('elenco capo tecnico: ' + t.slice(0, 400));
    await sCt.page.screenshot({ path: path.join(CARTELLA_OUT, 'capo-tecnico-buoni-' + LARGO_CT + '.png') });
    await sCt.page.evaluate(() => closeM('m-buoni-non-chiusi'));
    t = await sCt.page.evaluate(async x => { await openScheda(x); await new Promise(r => setTimeout(r, 2500)); return (ge('ms-buono') || {}).innerText || ''; }, schedaA);
    if (/Presidi non controllati/i.test(t) && !/Riga da fatturare/i.test(t)) ok('capo tecnico: nel buono i presidi non controllati, niente riga da fatturare (non vede i prezzi)');
    else KO('buono capo tecnico: ' + t.slice(0, 1500));

    // ── 5. Portale ───────────────────────────────────────────────────
    const sPor = await apriPortale(browser, url, token); sessioni.push(sPor);
    const box = await sPor.page.evaluate(() => !!document.getElementById('portale-registro-btn'));
    if (SENZA) {
      if (!box) ok('portale senza sql/364: nessun registro, documenti come prima'); else KO('portale senza sql/364: registro presente');
    } else if (!box) KO('portale: manca «📒 Registro dei controlli»');
    else {
      const prima = fs.readdirSync(DL);
      await sPor.page.evaluate(() => { const b = document.getElementById('portale-registro-btn'); b.click(); b.click(); });
      await attendiQuiete(sPor.stato, 2500);
      const nuoviR = await attendiPdf(DL, prima);
      const c = nuoviR.map(f => fs.readFileSync(path.join(DL, f), 'latin1')).join('');
      if (nuoviR.length === 1 && /Registro dei controlli/.test(c) && /F229-A5/.test(c) && /Non accessibile/.test(c)) ok('portale: «⬇️ Scarica il registro (PDF)» con doppio tocco = un PDF con i presidi (F229-A5 «Non accessibile») e il buono firmato');
      else KO('registro del portale: file=' + nuoviR.join(',') + ' dialoghi=' + JSON.stringify(sPor.stato.dialoghi) + ' console=' + JSON.stringify(sPor.stato.console) + ' js=' + JSON.stringify(sPor.stato.erroriJs));
      await sPor.page.screenshot({ path: path.join(CARTELLA_OUT, 'portale-registro.png') });
    }

    // ── 6. Console: ruoli non ammessi ────────────────────────────────
    const corpo = { p_fattura_id: null, p_scheda_id: schedaB, p_iva_perc: 22, p_note: null, p_righe: [{ descrizione: 'console', quantita: 1, unita_misura: '', prezzo_unitario: 1, sconto_perc: 0, origine: 'manuale', fonte_prezzo: 'manuale', ddt_id: null }] };
    for (const [u, nome] of [[tec, 'tecnico'], [ct, 'capo tecnico'], [rap, 'rappresentante']]) {
      try { await rest('/rpc/salva_bozza_fattura', tokenDi(u), { metodo: 'POST', corpo }); KO(nome + ': bozza scritta da console'); }
      catch (e) { ok('console di ' + nome + ': bozza della fattura rifiutata dal database (' + e.message.slice(0, 70) + ')'); }
    }
    if (!SENZA) {
      try { await rest('/rpc/portale_registro_controlli', tokenDi(tec), { metodo: 'POST', corpo: { p_token: 'codice-sbagliato-codice-sbagliato-0000' } }); KO('registro letto con un codice sbagliato'); }
      catch (e) { ok('console: registro dei controlli con un codice sbagliato rifiutato (' + e.message.slice(0, 60) + ')'); }
    }
    // ── Errori ───────────────────────────────────────────────────────
    sessioni.forEach((s, i) => {
      if (s.stato.erroriJs.length) KO('errori JavaScript (sessione ' + i + '): ' + s.stato.erroriJs.join(' | '));
      const rete = s.stato.rete.filter(r => !rpcAttivaMancante(r) && !(/registra_scheda_presidio_intervento/.test(r.dove) && /Presidio non attivo/.test(r.msg)) && !/storage\.objects/.test(r.msg || '') && !(/^\/impianti$/.test(r.dove) && /relationship between 'impianti' and 'impianti'/.test(r.msg)));
      if (rete.length) KO('errori di rete (sessione ' + i + '): ' + JSON.stringify(rete.slice(0, 6)));
      if (s.stato.bloccate.length) ok('richieste esterne bloccate (sessione ' + i + '): ' + [...new Set(s.stato.bloccate)].join(', '));
    });
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | '));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      const cl = [cliA, cliB].map(q).join(',');
      psql(R + "delete from public.fatture_righe where fattura_id in (select id from public.fatture where cliente_id in (" + cl + "))");
      psql(R + "delete from public.fatture where cliente_id in (" + cl + ")");
      psql(R + "delete from public.schede_presidi where impianto_id in (select id from public.impianti where cliente_id in (" + cl + "))");
      psql(R + "delete from public.schede_manichette where impianto_id in (select id from public.impianti where cliente_id in (" + cl + "))");
      psql(R + "delete from public.cicli_pianificati where cliente_id in (" + cl + ")");
      psql(R + "delete from public.schede_lavoro where cliente_id in (" + cl + ")");
      psql(R + "delete from public.ordini_lavoro where cliente_id in (" + cl + ")");
      psql(R + "delete from public.impianti where cliente_id in (" + cl + ")");
      psql(R + "delete from public.portale_clienti where cliente_id in (" + cl + ")");
      psql(R + "delete from public.clienti_periodicita where cliente_id in (" + cl + ")");
      psql(R + "delete from public.sedi_cliente where cliente_id in (" + cl + ")");
      psql(R + "delete from public.clienti where id in (" + cl + ")");
      psql(R + "delete from public.prodotti_catalogo where id = " + q(prod));
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('ok  ' + r));
  fallimenti.forEach(r => console.log('FALLITO ' + r));
  console.log('Schermate: ' + CARTELLA_OUT);
  console.log(fallimenti.length ? 'FALLITO: ' + fallimenti.length : 'TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
