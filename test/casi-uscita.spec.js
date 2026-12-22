#!/usr/bin/env node
// F22.12 casi dell'uscita (js/182 con agganci in js/11, js/41, js/42, js/43; sql/367). Chrome headless, SOLO DATABASE LOCALE
// (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>, con sql/94, 96, 114, 124, 357-366 e 367). Posta, telefono,
// finestre nuove e richieste esterne bloccate (solo il sito locale e i CDN).
// 1. Tecnico a 390 px: attesa 9:00-9:40 = «2 quarti d'ora»; «sostituito ricambio» senza voce → il buono non si chiude
//    (rispondendo Annulla nessuna scheda); con la voce, secondo tecnico, spesa ZTL 10 € si chiude con le colonne nuove.
// 2. Segreteria: riquadro «🚐 Casi dell'uscita» nel buono; bozza: attesa 2 quarti spuntata, spesa 10 ÷ 0,71 spuntata
//    (clausola), secondo tecnico non spuntato (prima volta), urgenza in giornata D × 1,5, ricambio da prezzare.
//    Ritorno per causa nostra: nessuna riga spuntata; contatore +1 in Cosa tocca a me del capo tecnico.
// 3. Annullamento 20 ore prima dalla finestra dell'intervento (doppio tocco = uno): addebito da decidere; il titolare
//    lo trova con l'importo della visita proposto e lo addebita.
// 4. Console: tecnico rifiutato dal database (decisione, contatore, correzione del ritorno).
// Con F2212_SENZA=1 (copia SENZA sql/367): niente riquadro, il buono si chiude e la bozza si fa come prima, senza errori.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> [F2212_SENZA=1] node casi-uscita.spec.js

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
const CARTELLA_OUT = CONF.F2212_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f2212');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F22.12';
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



const SENZA = CONF.F2212_SENZA === '1';
const P = 'PROVA F22.12';
const uuid = t => (String(t).match(/[0-9a-f]{8}-[0-9a-f-]{27}/) || [])[0];
async function contaToccaAMe(s, id) {
  return s.page.evaluate(async x => { await caricaToccaAMe(); const r = risultatiToccaAMe[x]; return r ? r.n : null; }, id);
}

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const c367 = psql("select count(*) from pg_proc where proname = 'casi_uscita_attivo'");
  if (SENZA && c367 !== '0') fermati('F2212_SENZA=1 ma sql/367 è nel database');
  if (!SENZA && c367 !== '1') fermati('sql/367 non eseguito nel database locale');
  if (psql("select count(*) from information_schema.columns where table_name = 'sedi_cliente' and column_name = 'km_base'") !== '1') fermati('serve sql/124 (km della sede)');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), ct = primo('capo_tecnico'), tec = primo('tecnico'), tit = primo('titolare');
  const R = 'set session_replication_role = replica; ';
  const oggi = psql("select (now() at time zone 'Europe/Rome')::date");
  const ins = sql => uuid(psql(R + sql));
  // ── Dati di prova ────────────────────────────────────────────────────
  const cli = ins("insert into public.clienti (ragione_sociale) values (" + q(P + ' Srl') + ") returning id");
  const sede = ins("insert into public.sedi_cliente (cliente_id, tipo, nome, via, citta, km_base, durata_base_min) values (" + q(cli) + ", 'operativa', 'Magazzino', 'Via Prova 1', 'Pisa', 20, 28) returning id");
  const inizio = oggi.slice(0, 8) + '01';
  psql(R + "insert into public.clienti_periodicita (cliente_id, estintore, data_inizio_contratto, data_fine_contratto, modalita_fatturazione, clausole_contratto, canone_dettaglio) values (" + q(cli) +
    ", 'semestrale', " + q(inizio) + ", (" + q(inizio) + "::date + interval '1 year' - interval '1 day')::date, 'intervento', '{\"spese_accesso\":true,\"attesa\":true}', '{\"righe\":[],\"giro_fisso\":false}')");
  const nuovoOdl = (tipo, nota) => ins("insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, sede_id, stato, note_per_tecnico) values (" + q(cli) + ", " + q(tipo) + ", " + q(tec.id) + ", " + q(oggi) + ", " + q(sede) + ", 'pianificato', " + q(P + ' ' + nota) + ") returning id");
  const odl1 = nuovoOdl('ordinario_chiamata', 'urgenza');
  const odl2 = nuovoOdl('ordinario_programmato', 'ritorno');
  const odl3 = nuovoOdl('ordinario_programmato', 'annullamento');
  const odl4 = nuovoOdl('ordinario_programmato', 'spostamento');
  const odl5 = nuovoOdl('ordinario_programmato', 'non serve');
  const odl6 = nuovoOdl('ordinario_programmato', 'cancellato');
  const odl7 = nuovoOdl('ordinario_programmato', 'completato senza buono');
  const odl8 = nuovoOdl('ordinario_programmato', 'in corso senza buono');
  const odl9 = nuovoOdl('ordinario_programmato', 'chiuso dal capo tecnico');
  const odl10 = nuovoOdl('ordinario_programmato', 'buono finto');
  psql(R + "update public.ordini_lavoro set tecnico_id = " + q(ct.id) + " where id = " + q(odl9));   // intervento del capo tecnico
  psql(R + "insert into public.ticket_clienti (cliente_id, sede_id, tipo, titolo, priorita, stato, odl_id) values (" + q(cli) + ", " + q(sede) + ", 'intervento', " + q(P + ' guasto') + ", 'urgente', 'in_lavorazione', " + q(odl1) + ")");
  const mezzo = ins("insert into public.mezzi_attrezzature (nome, tipo, assegnata_a) values (" + q(P + ' furgone') + ", 'mezzo', " + q(tec.id) + ") returning id");
  // appuntamento fissato fra 20 ore (ora di Roma)
  psql(R + "update public.ordini_lavoro set appuntamento_richiesto = true, appuntamento_giorno = ((now() at time zone 'Europe/Rome') + interval '20 hours 5 minutes')::date, " +
    "appuntamento_ora = date_trunc('minute', ((now() at time zone 'Europe/Rome') + interval '20 hours 5 minutes'))::time, appuntamento_contatto = 'Sig. Prova', appuntamento_fissato_il = now(), " +
    "data_pianificata = ((now() at time zone 'Europe/Rome') + interval '20 hours 5 minutes')::date where id in (" + q(odl3) + ", " + q(odl4) + ", " + q(odl5) + ", " + q(odl6) + ", " + q(odl7) + ", " + q(odl8) + ", " + q(odl9) + ", " + q(odl10) + ")");

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const testoDi = (s, id) => s.page.evaluate(x => (document.getElementById(x) || {}).innerText || '', id);
  try {
    // ── 1. Tecnico a 390 px ───────────────────────────────────────────
    const sTec = await sessioneCome(browser, url, tec, 390); sessioni.push(sTec);
    await sTec.page.evaluate(() => gotoPage('tecnico'));
    await attendiQuiete(sTec.stato, 1500);
    await sTec.page.evaluate(async id => { await disegnaTendinaInterventiTecnico(); ge('tc-odl').value = id; await preloadFromOdl(); }, odl1);
    await attendiQuiete(sTec.stato, 1500);
    for (const n of [0, 1, 2, 3]) { await sTec.page.evaluate(x => tnext(x), n); await attendiQuiete(sTec.stato, 900); }
    const vis = await sTec.page.evaluate(() => { const b = ge('tc-casi-uscita'); return b ? b.style.display : 'manca'; });
    if (SENZA) {
      if (vis === 'none') ok('senza sql/367: nessun riquadro «Casi dell\'uscita» nel passo Chiusura'); else KO('senza sql/367 il riquadro si vede: ' + vis);
      await sTec.page.evaluate(() => { ge('tc18').value = 'Sig. Rossi'; });
      await sTec.page.evaluate(() => salvaInt());
      await attendiQuiete(sTec.stato, 3500);
      const st = psql("select o.stato || '|' || s.stato from public.ordini_lavoro o join public.schede_lavoro s on s.odl_id = o.id where o.id = " + q(odl1));
      if (st === 'completato|firmata') ok('senza sql/367: il tecnico chiude il buono come prima'); else KO('senza sql/367 salvataggio: ' + st);
      const sch = psql("select id from public.schede_lavoro where odl_id = " + q(odl1));
      const sSeg = await sessioneCome(browser, url, seg, 1280); sessioni.push(sSeg);
      await sSeg.page.evaluate(async x => { await openScheda(x); }, sch);
      await attendiQuiete(sSeg.stato, 3000);
      const t = await testoDi(sSeg, 'ms-buono');
      if (/Buono di lavoro/.test(t) && !/Casi dell'uscita/.test(t)) ok('senza sql/367: il buono si apre come prima, senza riquadro nuovo'); else KO('buono senza 367: ' + t.slice(0, 300));
      await sSeg.page.evaluate(async x => { closeM('m-scheda'); await chgStato(x, 'approvata'); await apriBozzaDaScheda(x); }, sch);
      await attendiQuiete(sSeg.stato, 3000);
      const rb = await sSeg.page.evaluate(() => fatBozza && fatBozza.righe.map(r => r.descrizione.slice(0, 40)));
      if (rb && rb.some(x => /^Diritto di uscita \(viaggio/.test(x)) && !rb.some(x => /urgente/.test(x))) ok('senza sql/367: bozza della fattura come prima (diritto di uscita normale)'); else KO('bozza senza 367: ' + JSON.stringify(rb));
    } else {
      if (vis === 'block') ok('tecnico (390 px): riquadro «🚐 Casi dell\'uscita» nel passo Chiusura'); else KO('riquadro casi: ' + vis);
      await sTec.page.evaluate(() => { ge('tc-cu-att-ini').value = '09:00'; ge('tc-cu-att-fine').value = '09:40'; aggiornaCasiUscitaTecnico(); });
      const att = await testoDi(sTec, 'tc-cu-att-testo');
      if (/40 minuti: 2 quarti d'ora oltre i 10 compresi/.test(att)) ok('tecnico: attesa 9:00-9:40 = «40 minuti: 2 quarti d\'ora oltre i 10 compresi»'); else KO('testo attesa: ' + att);
      await sTec.page.evaluate(() => { ge('tc-cu-ricambio').checked = true; aggiornaCasiUscitaTecnico(); ge('tc18').value = 'Sig. Rossi'; ge('tc4').value = '10:00'; ge('tc17').value = '11:00'; });
      await sTec.page.screenshot({ path: path.join(CARTELLA_OUT, 'tecnico-casi-390.png'), fullPage: true });
      sTec.stato.rispondiNo = true; sTec.stato.dialoghi = [];
      await sTec.page.evaluate(() => salvaInt());
      await attendiQuiete(sTec.stato, 2000);
      sTec.stato.rispondiNo = false;
      const n0 = psql("select count(*) from public.schede_lavoro where odl_id = " + q(odl1));
      if (n0 === '0' && sTec.stato.dialoghi.some(d => /non si chiude/.test(d))) ok('tecnico: «sostituito ricambio» senza voce → conferma «il buono non si chiude», con Annulla nessun buono salvato');
      else KO('ricambio senza voce: schede=' + n0 + ' dialoghi=' + JSON.stringify(sTec.stato.dialoghi));
      await sTec.page.evaluate(() => {
        ge('tc-cu-ric-d-0').value = 'Manometro estintore';
        ge('tc-cu-secondo').checked = true; ge('tc-cu-secondo-motivo').value = 'Scala alta da tenere';
        ge('tc-cu-spesa').checked = true; ge('tc-cu-spesa-tipo').value = 'ztl'; ge('tc-cu-spesa-euro').value = '10,00';
        aggiornaCasiUscitaTecnico();
        // ricevuta con il suo bottone, poi il tecnico cambia la nota della foto
        const f = new File([new Uint8Array([255, 216, 255, 217])], 'scontrino.jpg', { type: 'image/jpeg' });
        aggiungiRicevutaAccesso({ files: [f], value: '' });
        _fotoTecnico[_fotoTecnico.length - 1].didascalia = 'scontrino ZTL';
      });
      sTec.stato.dialoghi = [];
      await sTec.page.evaluate(() => { salvaInt(); salvaInt(); });
      await attendiQuiete(sTec.stato, 3500);
      const sc = psql("select count(*) || '|' || max(attesa_inizio::text) || '|' || max(attesa_fine::text) || '|' || bool_and(secondo_tecnico_prima_volta) || '|' || max(spesa_accesso_euro::text) || '|' || max(ricambi::text) from public.schede_lavoro where odl_id = " + q(odl1));
      if (/^1\|09:00:00\|09:40:00\|true\|10\.00\|\[\{"quantita": 1, "descrizione": "Manometro estintore"\}\]$/.test(sc) && !sTec.stato.dialoghi.some(d => /foto della ricevuta/.test(d)))
        ok('tecnico: buono chiuso (doppio tocco = uno) con attesa 9:00-9:40, secondo tecnico (prima volta per il database), ZTL 10 € con la ricevuta (nessuna conferma «manca la foto»), ricambio «Manometro estintore»');
      else KO('buono del tecnico: ' + sc + ' dialoghi=' + JSON.stringify(sTec.stato.dialoghi));
      const sedeDopo = psql("select accesso_tecnici_minimi || '|' || accesso_ztl || '|' || coalesce(accesso_ztl_euro::text, 'vuoto') || '|' || (accesso_note like '%ZTL o permesso 10,00%') from public.sedi_cliente where id = " + q(sede));
      if (sedeDopo === '2|true|vuoto|true') ok('database: scheda accesso della sede aggiornata (2 tecnici minimi, ZTL sì, nota con 10,00 €; gli euro della sede restano vuoti)'); else KO('scheda accesso: ' + sedeDopo);
      const s1 = psql("select id from public.schede_lavoro where odl_id = " + q(odl1));
      const ric = psql("select string_agg(didascalia, ' / ') from public.schede_foto where scheda_id = " + q(s1));
      if (ric === '🧾 Ricevuta spesa di accesso — scontrino ZTL') ok('ricevuta: anche con la nota cambiata dal tecnico la didascalia salvata comincia con «🧾 Ricevuta spesa di accesso» (' + ric + ')'); else KO('didascalia della ricevuta: ' + ric);
      const cRic = await daConsole(sTec, "const r = await db.from('schede_lavoro').insert({ odl_id: '" + odl2 + "', tecnico_id: '" + tec.id + "', cliente_id: '" + cli + "', data_intervento: '" + oggi + "', stato: 'bozza', ricambio_sostituito: true, ricambi: [{}] }).select('id'); return r.error ? r.error.code : 'passato';");
      const cRic2 = await daConsole(sTec, "const r = await db.from('schede_lavoro').insert({ odl_id: '" + odl2 + "', tecnico_id: '" + tec.id + "', cliente_id: '" + cli + "', data_intervento: '" + oggi + "', stato: 'bozza', ricambio_sostituito: true, ricambi: [''] }).select('id'); return r.error ? r.error.code : 'passato';");
      if (cRic === '23514' && cRic2 === '23514') ok('console: «sostituito ricambio» con voci vuote [{}] o [""] rifiutato dal database (23514)'); else KO('ricambi vuoti da console: ' + cRic + ' / ' + cRic2);
      // ritorno per causa nostra (buono scritto come farebbe il tecnico, dal database)
      const s2 = ins("insert into public.schede_lavoro (odl_id, tecnico_id, cliente_id, data_intervento, lavori_eseguiti, stato, ritorno_causa, ore_lavorate) values (" + q(odl2) + ", " + q(tec.id) + ", " + q(cli) + ", " + q(oggi) + ", " + q(P + ' ritorno') + ", 'approvata', 'nostra_materiale_dimenticato', 1) returning id");
      psql("update public.schede_lavoro set ritorno_mezzo_id = " + q(mezzo) + " where id = " + q(s2));

      // ── 2. Segreteria: buono e bozza ───────────────────────────────
      const sSeg = await sessioneCome(browser, url, seg, 1280); sessioni.push(sSeg);
      await sSeg.page.evaluate(async x => { await openScheda(x); }, s1);
      await attendiQuiete(sSeg.stato, 3000);
      let t = await testoDi(sSeg, 'ms-buono');
      if (/ricevuta tra le foto/.test(t)) ok('buono: la ricevuta con la nota cambiata è riconosciuta («ricevuta tra le foto»)'); else KO('ricevuta nel buono: ' + (/Spesa di accesso[^\n]*/.exec(t) || [''])[0]);
      if (/Casi dell'uscita/i.test(t) && /Attesa dalle 09:00 alle 09:40 = 40 minuti: 2 quarti/.test(t) && /Prima volta per questa sede: costo a carico di TOLI/.test(t) && /Lettera di adeguamento/.test(t) && /Manometro estintore/.test(t))
        ok('segreteria: nel buono «🚐 Casi dell\'uscita» con attesa (2 quarti), secondo tecnico a carico di TOLI con «📄 Lettera di adeguamento», spesa e ricambio');
      else KO('buono casi: ' + (/Casi dell'uscita[\s\S]{0,700}/i.exec(t) || [t.slice(0, 600)])[0]);
      await sSeg.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-buono-casi.png') });
      await sSeg.page.evaluate(async x => { closeM('m-scheda'); await chgStato(x, 'approvata'); await apriBozzaDaScheda(x); }, s1);
      await attendiQuiete(sSeg.stato, 3500);
      const quarto = await sSeg.page.evaluate(() => Math.round(costoOrarioRegole(1, true) / 4 / (1 - regolaUscita('margine_minimo_totale') / 100) * 100) / 100);
      let rb = await sSeg.page.evaluate(() => fatBozza.righe.map(r => ({ d: r.descrizione, i: r.incl, q: r.quantita, p: r.prezzo_unitario })));
      const trova = re => rb.find(x => re.test(x.d)) || {};
      const rA = trova(/^Attesa sul posto/), rS = trova(/^Spese di accesso/), rT = trova(/^Secondo tecnico/), rU = trova(/^Diritto di uscita urgente/), rR = trova(/^Ricambio sostituito: Manometro/);
      if (rA.i === true && rA.q === 2 && rA.p === quarto) ok('bozza: attesa 40 minuti → 2 quarti d\'ora spuntati a ' + quarto + ' € (costo orario ÷ 0,71 a quarto)'); else KO('riga attesa: ' + JSON.stringify(rA) + ' atteso ' + quarto);
      if (rS.i === true && rS.p === 14.08) ok('bozza: spesa ZTL 10 € ÷ 0,71 = 14,08 € spuntata (il contratto ha la clausola delle spese di accesso)'); else KO('riga spesa: ' + JSON.stringify(rS));
      if (rT.i === false) ok('bozza: secondo tecnico proposto NON spuntato (prima volta: costo TOLI)'); else KO('riga secondo tecnico: ' + JSON.stringify(rT));
      if (rU.i === true && rU.p === 120) ok('bozza: chiamata urgente arrivata oggi → «Diritto di uscita urgente in giornata» 80 × 1,5 = 120 €'); else KO('riga urgenza: ' + JSON.stringify(rU) + ' ' + JSON.stringify(rb.map(x => x.d)));
      if (rR.i === false) ok('bozza: ricambio del tecnico come riga da prezzare (non spuntata)'); else KO('riga ricambio: ' + JSON.stringify(rR));
      await sSeg.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-bozza-casi.png') });
      // sede con spese fisse già nel diritto di uscita (F22.9): la riga della spesa resta non spuntata con l'avviso
      const rFisse = await sSeg.page.evaluate(async x => {
        const { data: sch } = await db.from('schede_lavoro').select('*').eq('id', x).single();
        const righe = [{ f229: 'accessi', descrizione: 'Spese di accesso', incl: false, nota: '', quantita: 1, prezzo_unitario: 0 }];
        await casiUscitaBozza(sch, { periodo: { stato: 'attivo' }, contratto: { clausole_contratto: { spese_accesso: true } }, controllati: [1], nonControllati: [] }, righe, { uscita: { D: 80, spese: 5 } });
        const r = righe.find(y => y.f229 === 'accessi');
        return { i: r.incl, n: r.nota };
      }, s1);
      if (rFisse.i === false && /spese fisse della sede \(€ 5,00\) sono già nel diritto di uscita/.test(rFisse.n)) ok('bozza: con spese fisse della sede nel diritto di uscita la spesa del tecnico NON è spuntata e resta l\'avviso di F22.9');
      else KO('spesa con spese fisse: ' + JSON.stringify(rFisse));
      await sSeg.page.evaluate(() => closeM('m-fattura'));
      await sSeg.page.evaluate(async x => { await apriBozzaDaScheda(x); }, s2);
      await attendiQuiete(sSeg.stato, 3500);
      rb = await sSeg.page.evaluate(() => fatBozza.righe.map(r => ({ d: r.descrizione, i: r.incl })));
      const prom = await sSeg.page.evaluate(() => (fatBozza.fuori || []).map(x => x.testo).join(' | '));
      if (rb.length && rb.filter(x => !/^Intervento del/.test(x.d)).every(x => x.i === false) && /causa nostra/i.test(prom)) ok('bozza del ritorno per causa nostra: nessuna riga da fatturare spuntata, avviso «costo TOLI»');
      else KO('bozza ritorno nostro: ' + JSON.stringify(rb) + ' ' + prom.slice(0, 200));
      await sSeg.page.evaluate(() => closeM('m-fattura'));

      const sCt = await sessioneCome(browser, url, ct, 390); sessioni.push(sCt);
      const nRit = await contaToccaAMe(sCt, 'ritorni-nostri');
      if (nRit === 1) ok('capo tecnico: «Ritorni per causa nostra» = 1 in Cosa tocca a me'); else KO('contatore ritorni: ' + nRit);
      await sCt.page.evaluate(async () => { await apriRitorniNostri(); });
      await attendiQuiete(sCt.stato, 1500);
      const tr = await testoDi(sCt, 'mrit-lista');
      if (/furgone/.test(tr) && /Causa nostra: 1/.test(tr)) ok('capo tecnico: contatore per tecnico e per mezzo («' + P + ' furgone», causa nostra 1)'); else KO('finestra ritorni: ' + tr);

      // ── 3. Annullamento 20 ore prima ────────────────────────────────
      await sSeg.page.evaluate(async x => { await openEditOdl(x); }, odl3);
      await attendiQuiete(sSeg.stato, 2500);
      const btn = await sSeg.page.evaluate(() => !!document.getElementById('moap-annulla-cliente'));
      if (btn) ok('segreteria: nella finestra dell\'intervento «🚫 Il cliente annulla l\'appuntamento»'); else KO('bottone annullamento assente: ' + (await testoDi(sSeg, 'mo-appuntamento')).slice(0, 300));
      sSeg.stato.dialoghi = [];
      await sSeg.page.evaluate(() => { ge('moap-motivo').value = 'Ha chiamato il sig. Prova: chiuso per inventario'; const b = ge('moap-annulla-cliente'); b.click(); b.click(); });
      await attendiQuiete(sSeg.stato, 3000);
      const ann = psql("select count(*) || '|' || max(addebito) || '|' || max(ore_preavviso)::text from public.annullamenti_visita where odl_id = " + q(odl3));
      const oreAnn = Number(ann.split('|')[2]);
      if (/^1\|da_decidere\|/.test(ann) && oreAnn >= 19.5 && oreAnn <= 20.5 && sSeg.stato.dialoghi.some(d => /meno di 24/.test(d))) ok('annullamento 20 ore prima: addebito della visita proposto («da decidere» per il titolare), doppio tocco = uno, ' + oreAnn + ' ore');
      else KO('annullamento: ' + ann + ' ' + JSON.stringify(sSeg.stato.dialoghi));
      // ── 3b. Spostamento con poco preavviso: «Cambia appuntamento» da fra 20 ore a fra 3 giorni, poi annullato ─
      const tre = psql("select ((now() at time zone 'Europe/Rome') + interval '3 days')::date");
      const sp = await daConsole(sSeg, "const r = await db.rpc('fissa_appuntamento_intervento', { p_odl_id: '" + odl4 + "', p_giorno: '" + tre + "', p_ora: '10:00', p_contatto: 'Sig. Prova', p_contattato_il: new Date().toISOString(), p_nota: 'il cliente sposta' }); return r.error ? r.error.message : 'ok';");
      const rSp = psql("select count(*) || '|' || max(addebito) || '|' || max(tipo) || '|' || max(ore_preavviso)::text from public.annullamenti_visita where odl_id = " + q(odl4));
      if (sp === 'ok' && /^1\|da_decidere\|spostamento\|(19\.[5-9]|20\.[0-5])/.test(rSp)) ok('segreteria sposta l\'appuntamento di fra 20 ore a fra 3 giorni: lo spostamento si fa (nessun blocco) e l\'addebito va al titolare (' + rSp + ')');
      else KO('spostamento: ' + sp + ' ' + rSp);
      await sSeg.page.evaluate(async x => { closeM('m-odl'); await openEditOdl(x); }, odl4);
      await attendiQuiete(sSeg.stato, 2500);
      await sSeg.page.evaluate(() => { ge('moap-motivo').value = 'Il cliente annulla del tutto'; ge('moap-annulla-cliente').click(); });
      await attendiQuiete(sSeg.stato, 3000);
      const rSp2 = psql("select string_agg(tipo || ':' || addebito, ',' order by tipo) from public.annullamenti_visita where odl_id = " + q(odl4));
      const toastSp = await sSeg.page.evaluate(() => Array.from(document.querySelectorAll('.toast, #toast')).map(x => x.innerText).join(' | '));
      if (rSp2 === 'annullamento:gratis,spostamento:da_decidere') ok('poi il cliente annulla (3 giorni prima): annullamento gratis, lo spostamento di prima resta da decidere' + (/precedente/.test(toastSp) ? ' (il sito lo dice alla segreteria)' : ''));
      else KO('annullamento dopo lo spostamento: ' + rSp2 + ' ' + toastSp);

      const sTit = await sessioneCome(browser, url, tit, 1280); sessioni.push(sTit);
      const nAnn = await contaToccaAMe(sTit, 'annullamenti-da-decidere');
      if (nAnn === 2) ok('titolare: «Appuntamenti annullati o spostati con meno di 24 ore» = 2 in Cosa tocca a me (annullamento e spostamento)'); else KO('tocca a me annullamenti: ' + nAnn);
      await sTit.page.evaluate(async () => { await apriUsciteAVuoto(); });
      await attendiQuiete(sTit.stato, 3000);
      const annId = psql("select id from public.annullamenti_visita where odl_id = " + q(odl3));
      const prop = await sTit.page.evaluate(x => (ge('ann-imp-' + x) || {}).value, annId);
      if (prop === '80') ok('titolare: importo della visita già proposto 80 € (diritto di uscita della sede)'); else KO('importo proposto: ' + prop);
      const tAnn = await testoDi(sTit, 'usv-annullamenti');
      if (/spostato o tolto con/.test(tAnn) && /annullato dal cliente con/.test(tAnn) && /Assunta|segreteria|registrato da/.test(tAnn)) ok('titolare: la lista dice «annullato dal cliente» e «spostato o tolto», con chi l\'ha fatto'); else KO('lista del titolare: ' + tAnn.slice(0, 500));
      await sTit.page.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-annullamenti.png') });
      await sTit.page.evaluate(x => decidiAddebitoAnnullamento(x, 'addebitare', document.querySelector('[data-id="' + x + '"]')), annId);
      await attendiQuiete(sTit.stato, 2000);
      const dec = psql("select addebito || '|' || importo from public.annullamenti_visita where id = " + q(annId));
      if (dec === 'addebitare|80.00') ok('titolare: addebito confermato (80 €)'); else KO('decisione: ' + dec);

      // ── 4. Console ───────────────────────────────────────────────────
      const c1 = await daConsole(sTec, "const r = await db.rpc('decidi_addebito_annullamento', { p_id: '" + annId + "', p_decisione: 'non_addebitare' }); return r.error ? r.error.code : 'passato';");
      const c2 = await daConsole(sTec, "const r = await db.rpc('ritorni_conteggio', { p_dal: '" + oggi + "', p_al: '" + oggi + "' }); return r.error ? r.error.code : 'passato';");
      const c3 = await daConsole(sTec, "const r = await db.from('schede_lavoro').update({ ritorno_causa: 'cliente_non_pronto' }).eq('id', '" + s2 + "').select('id'); return r.error ? r.error.code : 'passato ' + JSON.stringify(r.data);");
      const c4 = await daConsole(sSeg, "const r = await db.from('annullamenti_visita').update({ addebito: 'gratis' }).eq('id', '" + annId + "').select('id'); return r.error ? r.error.code : 'passato ' + JSON.stringify(r.data);");
      if (c1 === '42501' && c2 === '42501' && c3 === '42501' && /^(42501|passato \[\])$/.test(c4)) ok('console: tecnico rifiutato dal database (decisione dell\'addebito, contatore dei ritorni, correzione del ritorno); segreteria non cambia l\'addebito');
      else KO('console: ' + [c1, c2, c3, c4].join(' / '));
      const ancora = psql("select addebito from public.annullamenti_visita where id = " + q(annId)) + '|' + psql("select ritorno_causa from public.schede_lavoro where id = " + q(s2));
      if (ancora === 'addebitare|nostra_materiale_dimenticato') ok('database: dopo i tentativi da console addebito e causa del ritorno restano quelli giusti'); else KO('dopo console: ' + ancora);

      // ── 5. Cambio della decisione con la visita già in una fattura emessa ─
      const descr = await sTit.page.evaluate(async x => { const { data } = await db.from('annullamenti_visita').select('*').eq('id', x).single(); return descrizioneVisitaAddebitata(data); }, annId);
      const fat = uuid(psql("insert into public.fatture (numero, anno, progressivo, cliente_id, imponibile, stato, data_emissione) values ('PROVA2212/1', 2099, 2212, " + q(cli) + ", 80, 'bozza', current_date) returning id"));
      psql("insert into public.fatture_righe (fattura_id, descrizione, quantita, prezzo_unitario) values (" + q(fat) + ", " + q(descr) + ", 1, 80)");
      psql(R + "update public.fatture set stato = 'emessa' where id = " + q(fat));
      await sTit.page.evaluate(async () => { await apriUsciteAVuoto(); });
      await attendiQuiete(sTit.stato, 3000);
      const tDec = await sTit.page.evaluate(() => (ge('usv-annullamenti') || {}).textContent || '');
      sTit.stato.dialoghi = []; sTit.stato.rispondiNo = true;
      await sTit.page.evaluate(x => decidiAddebitoAnnullamento(x, 'non_addebitare', null), annId);
      await attendiQuiete(sTit.stato, 2000);
      const dopoNo = psql("select addebito from public.annullamenti_visita where id = " + q(annId));
      sTit.stato.rispondiNo = false;
      const dialFat = sTit.stato.dialoghi.slice();
      await sTit.page.evaluate(x => decidiAddebitoAnnullamento(x, 'non_addebitare', null), annId);
      await attendiQuiete(sTit.stato, 2000);
      const dopoSi = psql("select addebito from public.annullamenti_visita where id = " + q(annId));
      if (/Decisi negli ultimi 60 giorni/.test(tDec) && /Cambia decisione/.test(tDec) && dialFat.some(d => /già nella fattura n\. PROVA2212\/1/.test(d)) && dopoNo === 'addebitare' && dopoSi === 'non_addebitare')
        ok('titolare: «✏️ Cambia decisione» su una visita già in fattura emessa → conferma «già nella fattura n. PROVA2212/1» (Annulla = resta, OK = cambiata)');
      else KO('cambio decisione: ' + JSON.stringify({ dialFat, dopoNo, dopoSi, dec: /Decisi negli ultimi/.test(tDec) }));
      psql(R + "delete from public.fatture_righe where fattura_id = " + q(fat) + "; delete from public.fatture where id = " + q(fat));

      // ── 6. «Non serve l'appuntamento» 20 ore prima, poi data spostata; cancellazione vera da console ─
      const ns = await daConsole(sSeg, "const r = await db.rpc('imposta_appuntamento_richiesto', { p_odl_id: '" + odl5 + "', p_richiesto: false, p_motivo: 'non serve' }); return r.error ? r.error.message : 'ok';");
      const cinque = psql("select ((now() at time zone 'Europe/Rome') + interval '5 days')::date");
      const sp5 = await daConsole(sCt, "const r = await db.from('ordini_lavoro').update({ data_pianificata: '" + cinque + "' }).eq('id', '" + odl5 + "').select('id'); return r.error ? r.error.message : String((r.data || []).length);");
      const r5 = psql("select count(*) || '|' || max(addebito) || '|' || bool_and(motivo like '%non più richiesto%') from public.annullamenti_visita where odl_id = " + q(odl5));
      if (ns === 'ok' && sp5 === '1' && r5 === '1|da_decidere|true') ok('«Non serve l\'appuntamento» 20 ore prima e poi data spostata: nessun blocco, una riga da decidere per il titolare');
      else KO('non serve + data: ' + ns + ' / ' + sp5 + ' / ' + r5);
      const del6 = await daConsole(sTit, "const r = await db.from('ordini_lavoro').delete().eq('id', '" + odl6 + "').select('id'); return r.error ? r.error.message : String((r.data || []).length);");
      const r6 = psql("select count(*) from public.annullamenti_visita where cliente_id = " + q(cli) + " and odl_id is null and addebito = 'da_decidere' and motivo like '%intervento cancellato%'");
      const r3 = psql("select count(*) from public.annullamenti_visita where id = " + q(annId));
      const agg = (sess, id, campi) => daConsole(sess, "const r = await db.from('ordini_lavoro').update(" + JSON.stringify(campi) + ").eq('id', '" + id + "').select('id'); return r.error ? r.error.message : String((r.data || []).length);");
      const a7 = [await agg(sCt, odl7, { stato: 'completato' }), await agg(sCt, odl7, { stato: 'pianificato', data_pianificata: cinque })];
      const a8 = [await agg(sSeg, odl8, { stato: 'in_corso' }), await agg(sSeg, odl8, { stato: 'da_pianificare', data_pianificata: null })];
      const r78 = psql("select string_agg(n::text, ',' order by o) from (select o, (select count(*) from public.annullamenti_visita a where a.odl_id = o and a.addebito = 'da_decidere') n from unnest(array[" + q(odl7) + "::uuid, " + q(odl8) + "::uuid]) o) x");
      if (a7.join() === '1,1' && a8.join() === '1,1' && r78 === '1,1') ok('stato cambiato dall\'ufficio senza buono 20 ore prima (completato poi pianificato +5 giorni; in corso poi da pianificare senza data): nessun blocco, una riga da decidere per ciascuno');
      else KO('stato senza buono: ' + a7 + ' / ' + a8 + ' / ' + r78);
      // ── 7. Capo tecnico: «📝 Esegui intervento» prima dell'ora dell'appuntamento (stato prima, buono dopo) ─
      await sCt.page.evaluate(() => gotoPage('tecnico'));
      await attendiQuiete(sCt.stato, 1500);
      await sCt.page.evaluate(async id => { await disegnaTendinaInterventiTecnico(); ge('tc-odl').value = id; await preloadFromOdl(); }, odl9);
      await attendiQuiete(sCt.stato, 1500);
      for (const n of [0, 1, 2, 3]) { await sCt.page.evaluate(x => tnext(x), n); await attendiQuiete(sCt.stato, 900); }
      await sCt.page.evaluate(() => { ge('tc18').value = 'Sig. Rossi'; ge('tc4').value = '10:00'; ge('tc17').value = '11:00'; });
      sCt.stato.dialoghi = [];
      await sCt.page.evaluate(() => salvaInt());
      await attendiQuiete(sCt.stato, 3500);
      const r9 = psql("select o.stato || '|' || (select count(*) from public.schede_lavoro s where s.odl_id = o.id) || '|' || (select count(*) from public.annullamenti_visita a where a.odl_id = o.id) from public.ordini_lavoro o where o.id = " + q(odl9));
      if (r9 === 'completato|1|0') ok('capo tecnico chiude con «📝 Esegui intervento» prima dell\'ora dell\'appuntamento (stato prima, buono dopo): nessuna riga');
      else KO('capo tecnico esegue intervento: ' + r9 + ' dialoghi=' + JSON.stringify(sCt.stato.dialoghi) + ' odl=' + (await sCt.page.evaluate(() => ge('tc-odl') && ge('tc-odl').value)) + ' toast=' + (await sCt.page.evaluate(() => Array.from(document.querySelectorAll('.toast, #toast')).map(x => x.innerText).join(' | '))));
      // console, caso A: buono finto, completato, data spostata da chiuso, buono eliminato, riaperto
      const b10 = await daConsole(sSeg, "const r = await db.from('schede_lavoro').insert({ odl_id: '" + odl10 + "', tecnico_id: '" + tec.id + "', cliente_id: '" + cli + "', data_intervento: '" + oggi + "', stato: 'firmata', esito: 'conforme' }).select('id').single(); return r.error ? 'ERR ' + r.error.message : r.data.id;");
      const p10 = [await agg(sSeg, odl10, { stato: 'completato' }), await agg(sSeg, odl10, { data_pianificata: cinque })];
      const e10 = await daConsole(sSeg, "const r = await db.from('schede_lavoro').update({ eliminato_il: new Date().toISOString() }).eq('id', '" + b10 + "').select('id'); return r.error ? r.error.message : String((r.data || []).length);");
      p10.push(await agg(sSeg, odl10, { stato: 'pianificato' }));
      const r10 = psql("select count(*) || '|' || coalesce(max(addebito), '') from public.annullamenti_visita where odl_id = " + q(odl10));
      if (uuid(b10) && p10.join() === '1,1,1' && e10 === '1' && r10 === '1|da_decidere') ok('console: buono finto, completato, data spostata da chiuso, buono eliminato, riaperto = una riga da decidere');
      else KO('buono finto: ' + b10 + ' / ' + p10 + ' / ' + e10 + ' / ' + r10);
      if (del6 === '1' && r6 === '1' && r3 === '1') ok('cancellazione vera di un intervento da console (titolare): la riga da decidere si scrive e resta, le righe già decise restano');
      else KO('cancellazione: ' + del6 + ' / ' + r6 + ' / ' + r3);
    }
    // ── Errori ─────────────────────────────────────────────────────────
    for (const s of sessioni) {
      const js = s.stato.erroriJs;
      const reti = s.stato.rete.filter(r => !rpcAttivaMancante(r)).filter(r => !(r.status === 400 || r.status === 401 || r.status === 403 || r.status === 404) || /casi|annull|ritorn/.test(r.dove) && !/rpc\/(decidi_addebito_annullamento|ritorni_conteggio)|schede_lavoro|annullamenti_visita/.test(r.dove));
      if (js.length) KO('errori JavaScript: ' + js.join(' | '));
      if (reti.length) KO('richieste fallite: ' + JSON.stringify(reti.slice(0, 5)));
      if (s.stato.bloccate.length) ok('richieste esterne bloccate: ' + [...new Set(s.stato.bloccate)].join(', '));
    }
    if (!sessioni.some(s => s.stato.erroriJs.length)) ok('nessun errore JavaScript nelle pagine');
  } catch (e) {
    KO('ERRORE DELLA PROVA: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    // pulizia dei dati di prova
    try {
      psql(R + (SENZA ? '' : "delete from public.annullamenti_visita where cliente_id = " + q(cli) + "; ") + "delete from public.ticket_clienti where cliente_id = " + q(cli) +
        "; delete from public.schede_foto where scheda_id in (select id from public.schede_lavoro where cliente_id = " + q(cli) + ")" +
        "; delete from public.schede_lavoro where cliente_id = " + q(cli) + "; delete from public.ordini_lavoro where cliente_id = " + q(cli) +
        "; delete from public.clienti_periodicita where cliente_id = " + q(cli) + "; delete from public.mezzi_attrezzature where id = " + q(mezzo) +
        "; delete from public.sedi_cliente where cliente_id = " + q(cli) + "; delete from public.clienti where id = " + q(cli));
    } catch (e) { console.warn('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK (' + righe.length + ' controlli)');
  process.exit(fallimenti.length ? 1 : 0);
})();
