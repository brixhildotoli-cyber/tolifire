#!/usr/bin/env node
// F22.6 corsi e visite assegnando un tecnico a un intervento (js/178) e appuntamento fissato (sql/43, sql/50, js/41).
// Chrome headless, SOLO DATABASE LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta,
// telefono, finestre nuove e richieste esterne bloccate (solo il sito locale e le librerie dei CDN).
// Capo tecnico (390 px): intervento in una sede con evacuatori di fumo, tecnico senza corso lavori in quota = avviso
// giallo e conferma (con «Annulla» non si assegna), tecnico con il corso = nessuna domanda; tecnico con la visita
// «non idoneo» = avviso; finestra del calendario con «vasca di accumulo» nelle note = spazi confinati; trascinamento
// nel calendario settimanale con la conferma. Segreteria (1280 px): stessa conferma nella finestra dell'intervento.
// Correzioni: nuovo intervento dopo una modifica (riquadro vuoto), doppio tocco = una conferma, estintori nel «Locale
// serbatoio gasolio» = nessuna domanda, «Cambia tecnico» del Piano con Annulla, intervento in garanzia, calendario in
// sola lettura senza «Puoi assegnarlo lo stesso».
// Appuntamento: il tecnico non vede l'intervento senza appuntamento; la chiamata urgente fissata dal capo tecnico
// («Con chi hai parlato») sì. Tecnico e rappresentante: fissa_appuntamento_intervento rifiutata dal database.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> node corsi-tecnico-intervento.spec.js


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
const CARTELLA_OUT = CONF.CORSI_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-corsi-tecnico-intervento');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F22.6';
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
async function apriContratto(s, cliId) {
  await s.page.evaluate(async id => { await apriContrattoCliente(id); }, cliId);
  await attendiQuiete(s.stato, 2500);
}
// chiamata al database dalla console del sito (come un utente che aggira i bottoni)
const daConsole = (s, codice) => s.page.evaluate(new Function('return (async () => {' + codice + '})()'));

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), ct = primo('capo_tecnico'), rap = primo('rappresentante');
  const tecnici = utenti.filter(u => u.ruolo === 'tecnico').sort((x, y) => String(x.nome).localeCompare(String(y.nome)));
  if (tecnici.length < 3) fermati('servono 3 tecnici nel database di prova');
  const [senza, conCorso, nonIdoneo] = tecnici;   // senza corso, con lavori in quota, con lavori in quota ma «non idoneo»
  const R = 'set session_replication_role = replica; ';
  const c1 = psql("select id from public.clienti where eliminato_il is null order by creato_il limit 1");
  const sede = psql(R + "insert into public.sedi_cliente (cliente_id, tipo, nome, via, citta) values (" + q(c1) + ", 'operativa', 'PROVA F22.6 capannone', 'Via Prova 6', 'Prova') returning id").match(/[0-9a-f-]{36}/)[0];
  psql(R + "insert into public.impianti (cliente_id, sede_id, tipo, ubicazione) values (" + q(c1) + ',' + q(sede) + ", 'evacuatore_fumi', 'Copertura capannone'), (" + q(c1) + ',' + q(sede) + ", 'estintore', 'Ingresso')");
  // documenti: con corso (lavori in quota + visita), non idoneo (lavori in quota + visita «non idoneo»), senza (solo visita)
  const doc = (u, tipo, gg) => psql(R + "insert into public.documenti_team_subappalti (utente_id, tipo, data_rilascio, data_scadenza) values (" + q(u.id) + ',' + q(tipo) + ', current_date - 30, current_date + ' + gg + ') returning id').match(/[0-9a-f-]{36}/)[0];
  doc(conCorso, 'lavori_quota', 400); doc(conCorso, 'idoneita_sanitaria', 300);
  doc(nonIdoneo, 'lavori_quota', 400);
  const visitaNI = doc(nonIdoneo, 'idoneita_sanitaria', 300);
  doc(senza, 'idoneita_sanitaria', 300);
  psql(R + "insert into public.documenti_idoneita (documento_id, esito) values (" + q(visitaNI) + ", 'non_idoneo')");
  const giorno = psql("select current_date + 7");
  // interventi (creati come dal database: l'obbligo dell'appuntamento lo mette il trigger)
  const nuovoOdl = (tipo, nota, tec) => psql("insert into public.ordini_lavoro (cliente_id, sede_id, tipo, data_pianificata, tecnico_id, stato, note_per_tecnico) values (" +
    q(c1) + ',' + q(sede) + ',' + q(tipo) + ", current_date + 7, " + (tec ? q(tec.id) : 'null') + ", " + (tec ? "'pianificato'" : "'da_pianificare'") + ',' + q(nota) + ') returning id').match(/[0-9a-f-]{36}/)[0];
  const odlA = nuovoOdl('ordinario_programmato', 'PROVA F22.6 controllo semestrale', null);
  const odlB = nuovoOdl('straordinario', 'PROVA F22.6 controllo della vasca di accumulo', conCorso);
  const odlU = nuovoOdl('ordinario_chiamata', 'PROVA F22.6 chiamata urgente: evacuatore bloccato', conCorso);
  const odlD = nuovoOdl('ordinario_programmato', 'PROVA F22.6 da trascinare', null);
  // sede con estintori in locali che contengono parole dei corsi: nessun corso richiesto
  const sede2 = psql(R + "insert into public.sedi_cliente (cliente_id, tipo, nome, via, citta) values (" + q(c1) + ", 'operativa', 'PROVA F22.6 officina', 'Via Prova 7', 'Prova') returning id").match(/[0-9a-f-]{36}/)[0];
  psql(R + "insert into public.impianti (cliente_id, sede_id, tipo, ubicazione) values (" + q(c1) + ',' + q(sede2) + ", 'estintore', 'Locale serbatoio gasolio'), (" + q(c1) + ',' + q(sede2) + ", 'estintore', 'Zona ricarica muletto')");
  const odlE = psql("insert into public.ordini_lavoro (cliente_id, sede_id, tipo, data_pianificata, stato, note_per_tecnico) values (" + q(c1) + ',' + q(sede2) + ", 'ordinario_programmato', current_date + 7, 'da_pianificare', 'PROVA F22.6 semestrale estintori') returning id").match(/[0-9a-f-]{36}/)[0];
  const ticket = psql(R + "insert into public.ticket_clienti (cliente_id, sede_id, tipo, titolo, descrizione) values (" + q(c1) + ',' + q(sede) + ", 'intervento', 'PROVA F22.6 reclamo', 'Perdita dalla cisterna della pompa') returning id").match(/[0-9a-f-]{36}/)[0];
  const quanti = nota => Number(psql('select count(*) from public.ordini_lavoro where note_per_tecnico = ' + q(nota)));
  const tecDi = id => psql('select coalesce(tecnico_id::text, \'\') from public.ordini_lavoro where id = ' + q(id));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const avviso = (s, id) => s.page.evaluate(x => { const e = document.getElementById(x); return e && e.style.display !== 'none' ? e.innerText : ''; }, id);
  const scegli = (s, id, val) => s.page.evaluate((i, x) => { const e = document.getElementById(i); e.value = x; e.dispatchEvent(new Event('change', { bubbles: true })); }, id, val);
  try {
    // ── Capo tecnico, 390 px ────────────────────────────────────────────
    const sCt = await sessioneCome(browser, url, ct, 390); sessioni.push(sCt);
    await sCt.page.evaluate(async id => { await openEditOdl(id); }, odlA);
    await attendiQuiete(sCt.stato, 1200);
    await scegli(sCt, 'mo5', senza.id); await attendiQuiete(sCt.stato, 1200);
    const a1 = await avviso(sCt, 'mo-corsi-avviso');
    if (/Lavori in quota/.test(a1) && /evacuatori fumo nella sede/.test(a1) && /per legge/.test(a1)) ok('capo tecnico: avviso giallo «' + a1.slice(0, 110) + '…»'); else KO('capo tecnico: avviso lavori in quota assente: ' + a1);
    sCt.stato.dialoghi = []; sCt.stato.rispondiNo = true;
    await sCt.page.evaluate(async () => { await saveOdl(); }); await attendiQuiete(sCt.stato, 1500);
    sCt.stato.rispondiNo = false;
    if (sCt.stato.dialoghi.some(d => /manca Lavori in quota/.test(d) && /Assegnarlo lo stesso/.test(d)) && tecDi(odlA) === '') ok('capo tecnico: conferma con «Annulla» = tecnico non assegnato');
    else KO('capo tecnico: conferma o annullo errati: ' + JSON.stringify(sCt.stato.dialoghi) + ' tecnico=' + tecDi(odlA));
    await scegli(sCt, 'mo5', nonIdoneo.id); await attendiQuiete(sCt.stato, 1200);
    const a2 = await avviso(sCt, 'mo-corsi-avviso');
    if (/NON idoneo/.test(a2) && !/Lavori in quota/.test(a2)) ok('capo tecnico: tecnico con il corso ma visita «non idoneo» segnalato'); else KO('capo tecnico: non idoneo non segnalato: ' + a2);
    await scegli(sCt, 'mo5', conCorso.id); await attendiQuiete(sCt.stato, 1200);
    const a3 = await avviso(sCt, 'mo-corsi-avviso');
    sCt.stato.dialoghi = [];
    await sCt.page.evaluate(async () => { await saveOdl(); }); await attendiQuiete(sCt.stato, 2000);
    if (!a3 && !sCt.stato.dialoghi.some(d => /Corsi e visite/.test(d)) && tecDi(odlA) === conCorso.id) ok('capo tecnico: tecnico con il corso assegnato senza domande');
    else KO('capo tecnico: tecnico con il corso: avviso=' + a3 + ' dialoghi=' + JSON.stringify(sCt.stato.dialoghi) + ' tecnico=' + tecDi(odlA));
    // nuovo intervento dopo una modifica con l'avviso: riquadro vuoto
    await sCt.page.evaluate(async id => { await openEditOdl(id); }, odlD); await attendiQuiete(sCt.stato, 1200);
    await scegli(sCt, 'mo5', senza.id); await attendiQuiete(sCt.stato, 1200);
    const prima1 = await avviso(sCt, 'mo-corsi-avviso');
    await sCt.page.evaluate(async () => { closeM('m-odl'); await apriNuovoIntervento(); }); await attendiQuiete(sCt.stato, 800);
    const dopo1 = await sCt.page.evaluate(() => { const e = document.getElementById('mo-corsi-avviso'); return e ? e.style.display + '|' + e.innerText : 'assente'; });
    if (/Lavori in quota/.test(prima1) && /^none\|$/.test(dopo1)) ok('nuovo intervento dopo una modifica: riquadro dei corsi svuotato'); else KO('nuovo intervento: prima=' + prima1 + ' dopo=' + dopo1);
    // doppio tocco su «Crea intervento»: una sola conferma e un solo intervento
    await sCt.page.evaluate(async (c, sd, g) => {
      const imp = (i, x) => { const e = document.getElementById(i); e.value = x; e.dispatchEvent(new Event('change', { bubbles: true })); };
      imp('mo1', c); await new Promise(r => setTimeout(r, 1500));
      imp('mo-sede', sd); document.getElementById('mo2').value = 'straordinario'; document.getElementById('mo3').value = g;
      document.getElementById('mo6').value = 'PROVA F22.6 doppio tocco';
    }, c1, sede, giorno);
    await attendiQuiete(sCt.stato, 800);
    await scegli(sCt, 'mo5', senza.id); await attendiQuiete(sCt.stato, 1000);
    sCt.stato.dialoghi = []; sCt.stato.rispondiNo = true;
    await sCt.page.evaluate(async () => { await Promise.all([saveOdl(), saveOdl()]); }); await attendiQuiete(sCt.stato, 1200);
    const d1 = sCt.stato.dialoghi.filter(d => /Corsi e visite/.test(d)).length;
    sCt.stato.dialoghi = []; sCt.stato.rispondiNo = false;
    await sCt.page.evaluate(async () => { await Promise.all([saveOdl(), saveOdl()]); }); await attendiQuiete(sCt.stato, 2000);
    const d2 = sCt.stato.dialoghi.filter(d => /Corsi e visite/.test(d)).length;
    if (d1 === 1 && d2 === 1 && quanti('PROVA F22.6 doppio tocco') === 1) ok('doppio tocco su «Crea intervento»: una conferma (Annulla = nessun intervento), poi un solo intervento');
    else KO('doppio tocco: conferme ' + d1 + '/' + d2 + ' interventi ' + quanti('PROVA F22.6 doppio tocco'));
    // estintori in «Locale serbatoio gasolio» e «Zona ricarica muletto»: nessuna domanda
    await sCt.page.evaluate(async id => { await openEditOdl(id); }, odlE); await attendiQuiete(sCt.stato, 1200);
    await scegli(sCt, 'mo5', senza.id); await attendiQuiete(sCt.stato, 1200);
    const a6 = await avviso(sCt, 'mo-corsi-avviso');
    sCt.stato.dialoghi = [];
    await sCt.page.evaluate(async () => { await saveOdl(); }); await attendiQuiete(sCt.stato, 2000);
    if (!a6 && !sCt.stato.dialoghi.some(d => /Corsi e visite/.test(d)) && tecDi(odlE) === senza.id) ok('estintori nel «Locale serbatoio gasolio» e nella «Zona ricarica muletto»: nessun corso richiesto');
    else KO('falso positivo: avviso=' + a6 + ' dialoghi=' + JSON.stringify(sCt.stato.dialoghi));
    // Piano mensile, «Cambia tecnico» con Annulla: torna il tecnico di prima
    sCt.stato.dialoghi = []; sCt.stato.rispondiNo = true;
    const sel = await sCt.page.evaluate(async (id, tec) => {
      const s = document.createElement('select'); s.setAttribute('data-id', id);
      s.setAttribute('onchange', "aggiornaOdlPiano(this.dataset.id,'tecnico_id',this.value)");
      s.innerHTML = '<option value="">— Nessuno —</option><option value="' + tec + '">x</option>'; s.value = tec;
      document.body.appendChild(s);
      await aggiornaOdlPiano(id, 'tecnico_id', tec);
      const val = s.value; s.remove(); return val;
    }, odlD, senza.id);
    await attendiQuiete(sCt.stato, 800); sCt.stato.rispondiNo = false;
    if (sel === '' && tecDi(odlD) === '' && sCt.stato.dialoghi.some(d => /manca Lavori in quota/.test(d))) ok('Piano mensile «Cambia tecnico»: conferma, con Annulla la tendina torna com\'era');
    else KO('Cambia tecnico: tendina=' + sel + ' tecnico=' + tecDi(odlD) + ' ' + JSON.stringify(sCt.stato.dialoghi));
    // intervento in garanzia dal reclamo: «cisterna» nel reclamo = spazi confinati
    sCt.stato.dialoghi = []; sCt.stato.rispondiNo = true;
    await sCt.page.evaluate(async (t, tec, g) => {
      const box = document.createElement('div'); box.id = 'prova-garanzia';
      box.innerHTML = '<input id="gar-data" value="' + g + '"><input id="gar-causale" value="difetto_posa"><input id="gar-nota" value=""><select id="gar-tec"><option value="' + tec + '">x</option></select><button id="gar-btn" data-id="' + t + '"></button>';
      document.body.appendChild(box);
      await creaInterventoGaranzia(document.getElementById('gar-btn'));
      box.remove();
    }, ticket, conCorso.id, giorno);
    await attendiQuiete(sCt.stato, 800); sCt.stato.rispondiNo = false;
    const garRete = sCt.stato.rete.filter(r => /crea_intervento_garanzia/.test(r.dove)).length;
    if (sCt.stato.dialoghi.some(d => /Spazi confinati/.test(d) && /cisterna/.test(d)) && garRete === 0) ok('intervento in garanzia: conferma dei corsi, con Annulla non si crea');
    else KO('garanzia: ' + JSON.stringify(sCt.stato.dialoghi) + ' rete=' + garRete);
    // finestra del calendario: «vasca di accumulo» = spazi confinati
    await sCt.page.evaluate(async id => { await apriEditOdlCal(id); }, odlB); await attendiQuiete(sCt.stato, 1200);
    const a4 = await avviso(sCt, 'ce-corsi-avviso');
    if (/Spazi confinati/.test(a4) && /vasca di accumulo/.test(a4)) ok('calendario: «vasca di accumulo» chiede spazi confinati'); else KO('calendario: avviso spazi confinati assente: ' + a4);
    await scegli(sCt, 'ce-tec', senza.id); await attendiQuiete(sCt.stato, 1200);
    sCt.stato.dialoghi = [];
    await sCt.page.evaluate(async id => { await salvaEditOdlCal(id); }, odlB); await attendiQuiete(sCt.stato, 1500);
    if (sCt.stato.dialoghi.some(d => /Spazi confinati/.test(d) && /Lavori in quota/.test(d)) && tecDi(odlB) === senza.id) ok('calendario: conferma con OK = assegnato lo stesso (solo avviso)');
    else KO('calendario: ' + JSON.stringify(sCt.stato.dialoghi) + ' tecnico=' + tecDi(odlB));
    // trascinamento nel calendario settimanale (cella finta con data-tec e data-day)
    sCt.stato.dialoghi = []; sCt.stato.rispondiNo = true;
    await sCt.page.evaluate(async (id, tec, g) => {
      const td = document.createElement('td'); td.className = 'ct-cal-cell'; td.setAttribute('data-tec', tec); td.setAttribute('data-day', g);
      document.body.appendChild(td);
      await ctDrop({ preventDefault() {}, target: td, dataTransfer: { getData: () => id } });
      td.remove();
    }, odlD, senza.id, giorno);
    await attendiQuiete(sCt.stato, 1200); sCt.stato.rispondiNo = false;
    if (sCt.stato.dialoghi.length === 1 && /manca Lavori in quota/.test(sCt.stato.dialoghi[0]) && tecDi(odlD) === '') ok('trascinamento: conferma dei corsi, con «Annulla» niente assegnazione né seconda domanda');
    else KO('trascinamento: ' + JSON.stringify(sCt.stato.dialoghi) + ' tecnico=' + tecDi(odlD));
    // ── Appuntamento: il tecnico non vede senza; l'urgenza fissata dal capo tecnico sì ────
    const vedeTec = id => rest('/ordini_lavoro?select=id&id=eq.' + id, tokenDi(conCorso)).then(r => r.length);
    if ((await vedeTec(odlA)) === 0 && (await vedeTec(odlU)) === 0) ok('tecnico: intervento ordinario e chiamata urgente senza appuntamento non visibili');
    else KO('tecnico: vede interventi senza appuntamento');
    const rU = await daConsole(sCt, "const r = await db.rpc('fissa_appuntamento_intervento', { p_odl_id: '" + odlU + "', p_giorno: '" + giorno + "', p_ora: '08:30', p_contatto: 'sig. Rossi (PROVA F22.6)', p_contattato_il: new Date().toISOString(), p_nota: null }); return r.error ? r.error.message : 'ok';");
    if (rU === 'ok' && (await vedeTec(odlU)) === 1 && (await vedeTec(odlA)) === 0) ok('capo tecnico: chiamata urgente fissata («confermato da» sig. Rossi): il tecnico la vede, l\'ordinario senza appuntamento no');
    else KO('urgenza: ' + rU + ' vede=' + (await vedeTec(odlU)));
    const conf = psql('select appuntamento_contatto || \' | \' || appuntamento_fissato_da_nome from public.ordini_lavoro where id = ' + q(odlU));
    if (/sig\. Rossi/.test(conf)) ok('urgenza: registrati con chi ha parlato e chi ha fissato: ' + conf); else KO('urgenza: dati appuntamento ' + conf);
    // ── Segreteria, 1280 px ────────────────────────────────────────────
    const sSeg = await sessioneCome(browser, url, seg, 1280); sessioni.push(sSeg);
    await sSeg.page.evaluate(async id => { await openEditOdl(id); }, odlA); await attendiQuiete(sSeg.stato, 1200);
    await scegli(sSeg, 'mo5', senza.id); await attendiQuiete(sSeg.stato, 1200);
    const a5 = await avviso(sSeg, 'mo-corsi-avviso');
    sSeg.stato.dialoghi = []; sSeg.stato.rispondiNo = true;
    await sSeg.page.evaluate(async () => { await saveOdl(); }); await attendiQuiete(sSeg.stato, 1500); sSeg.stato.rispondiNo = false;
    if (/Lavori in quota/.test(a5) && sSeg.stato.dialoghi.some(d => /manca Lavori in quota/.test(d)) && tecDi(odlA) === conCorso.id) ok('segreteria: stesso avviso e stessa conferma');
    else KO('segreteria: avviso=' + a5 + ' dialoghi=' + JSON.stringify(sSeg.stato.dialoghi) + ' tecnico=' + tecDi(odlA));
    await sSeg.page.evaluate(async id => { await apriEditOdlCal(id); }, odlB); await attendiQuiete(sSeg.stato, 1500);
    const a7 = await avviso(sSeg, 'ce-corsi-avviso');
    const soloLettura = await sSeg.page.evaluate(() => !!(document.getElementById('ce-tec') || {}).disabled);
    if (soloLettura && /Corsi e visite/.test(a7) && !/Puoi assegnarlo/.test(a7)) ok('segreteria: calendario in sola lettura, avviso senza «Puoi assegnarlo lo stesso»');
    else KO('sola lettura: disabled=' + soloLettura + ' avviso=' + a7);
    await sSeg.page.evaluate(() => closeM('m-cal-edit'));
    const rS = await daConsole(sSeg, "const r = await db.rpc('fissa_appuntamento_intervento', { p_odl_id: '" + odlA + "', p_giorno: '" + giorno + "', p_ora: '09:30', p_contatto: 'sig.ra Verdi (PROVA F22.6)', p_contattato_il: new Date().toISOString(), p_nota: null }); return r.error ? r.error.message : 'ok';");
    if (rS === 'ok' && (await vedeTec(odlA)) === 1) ok('segreteria: appuntamento fissato, ora il tecnico vede l\'ordinario'); else KO('segreteria: fissa ' + rS);
    // ── Ruoli non ammessi: rifiuto dal database ───────────────────────────
    for (const u of [conCorso, rap]) {
      const s = await sessioneCome(browser, url, u, 390); sessioni.push(s);
      const r = await daConsole(s, "const r = await db.rpc('fissa_appuntamento_intervento', { p_odl_id: '" + odlB + "', p_giorno: '" + giorno + "', p_ora: '10:00', p_contatto: 'x', p_contattato_il: new Date().toISOString(), p_nota: null }); return r.error ? (r.error.code || '') + ' ' + r.error.message : 'ok';");
      if (r !== 'ok') ok(u.ruolo + ': fissa_appuntamento_intervento rifiutata dal database (' + r.slice(0, 80) + ')'); else KO(u.ruolo + ': fissa_appuntamento_intervento passata');
      if (u.ruolo === 'tecnico') {
        const avv = await s.page.evaluate(async () => (typeof controllaCorsiTecnicoIntervento === 'function') ? JSON.stringify(await controllaCorsiTecnicoIntervento({ tecnicoId: 'x', clienteId: 'y' })) : 'manca');
        if (avv === 'null') ok('tecnico: il controllo dei corsi non parte per il suo ruolo'); else KO('tecnico: controllo corsi ' + avv);
      }
    }
    // ── Errori ────────────────────────────────────────────────────────
    sessioni.forEach((s, i) => {
      if (s.stato.erroriJs.length) KO('errori JavaScript (sessione ' + i + '): ' + s.stato.erroriJs.join(' | '));
      const rete = s.stato.rete.filter(r => !rpcAttivaMancante(r) && !(r.status === 400 && /fissa_appuntamento_intervento/.test(r.dove)) && !(r.status === 403 && /fissa_appuntamento_intervento/.test(r.dove)));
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
      psql(R + "delete from public.ordini_lavoro_appuntamenti where odl_id in (select id from public.ordini_lavoro where note_per_tecnico like 'PROVA F22.6%')");
    } catch (e) { /* tabella assente */ }
    psql(R + "delete from public.ordini_lavoro where note_per_tecnico like 'PROVA F22.6%'");
    psql(R + 'delete from public.documenti_idoneita where documento_id in (select id from public.documenti_team_subappalti where utente_id in (' + [senza, conCorso, nonIdoneo].map(u => q(u.id)).join(',') + ') and caricato_il > now() - interval \'1 hour\')');
    psql(R + 'delete from public.documenti_team_subappalti where utente_id in (' + [senza, conCorso, nonIdoneo].map(u => q(u.id)).join(',') + ') and caricato_il > now() - interval \'1 hour\'');
    psql(R + "delete from public.ticket_clienti where titolo = 'PROVA F22.6 reclamo'");
    psql(R + "delete from public.impianti where sede_id in (select id from public.sedi_cliente where nome like 'PROVA F22.6 %')");
    psql(R + "delete from public.sedi_cliente where nome like 'PROVA F22.6 %'");
  }
  righe.forEach(r => console.log('ok  ' + r));
  fallimenti.forEach(r => console.log('FALLITO ' + r));
  console.log(fallimenti.length ? 'FALLITO: ' + fallimenti.length : 'TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
