#!/usr/bin/env node
// IMPORT DEI PRESIDI DA CSV PER IL TECNICO E CARICAMENTI CSV (richieste di Erika del 17/12, sql/349; la
// parte del tecnico è TEMPORANEA: poi solo capo tecnico e sostituto).
// Con sql/349: il tecnico vede «⇧ Importa presidi CSV», importa estintori in un cliente qualsiasi (senza
// suoi interventi) e l'import diventa un caricamento della sede (import_id sulle schede, elenco «Caricamenti
// CSV della sede»); «📅 Cambia anno/periodo» sposta le schede; «🔁 Sostituisci con un nuovo file» toglie solo
// le schede di quel caricamento e mette quelle del file nuovo (conferma con i numeri, avviso per le schede
// già usate, presidi mai cancellati, schede tolte nel registro delle azioni); da console il tecnico non
// cancella né cambia presidi, schede o caricamenti; capo tecnico come prima più i caricamenti;
// rappresentante e commerciale non scrivono presidi né leggono i caricamenti.
// Senza sql/349 (IMPORT_TECNICO_SENZA_SQL=1 dopo il ROLLBACK): il tecnico resta in sola lettura (bottone
// nascosto, import rifiutato, database chiuso); il capo tecnico importa come prima, senza elenco.
// SOLO DATABASE LOCALE O UNA SUA COPIA (SMOKE_REST_URL + SMOKE_DB_NAME). Uso: cd test && node import-presidi-tecnico.spec.js
//   FOTOGRAFIA=nuova node presidi-fotografia.spec.js   → rifà la fotografia (solo con il codice di riferimento)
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
// Data del browser fissa al 18/11/2026 (il tempo scorre da lì): fotografia uguale ogni giorno
const DATA_FISSA_JS = `(() => { const D = Date, fisso = D.parse('2026-11-18T10:00:00'), avvio = D.now();
  class DF extends D { constructor(...a) { if (a.length) super(...a); else super(fisso + (D.now() - avvio)); } static now() { return fisso + (D.now() - avvio); } }
  window.Date = DF; })();`;
const CHROME = CONF.SMOKE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CARTELLA_OUT = CONF.PROM_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-import-presidi-tecnico');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = '1';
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
  await page.evaluateOnNewDocument(DATA_FISSA_JS);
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
  page.on('dialog', d => d.accept(d.type() === 'prompt' ? (d.defaultValue() || ETICHETTA) : undefined));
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
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set() };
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

const CLIENTE = 'IMPORT TECNICO PROVA SRL';
const SENZA_SQL = CONF.IMPORT_TECNICO_SENZA_SQL === '1';
function pulisci() {
  const cli = psql("select string_agg(id::text, ',') from public.clienti where ragione_sociale = " + q(CLIENTE));
  if (!cli) return;
  const lista = cli.split(',').map(q).join(',');
  psql("delete from public.schede_manichette where impianto_id in (select id from public.impianti where cliente_id in (" + lista + "))");
  psql("delete from public.schede_presidi where impianto_id in (select id from public.impianti where cliente_id in (" + lista + "))");
  psql("delete from public.impianti where cliente_id in (" + lista + ")");
  psql("delete from public.sedi_cliente where cliente_id in (" + lista + ")"); // import_presidi: on delete cascade
  psql("delete from public.clienti where id in (" + lista + ")");
}
const riga = (n, data) => CLIENTE + ';estintore;IMP-00' + n + ';' + n + ';Locale ' + n + ';Bettati;P6;' + data + ';ok;\n';
const INTESTAZIONE = 'cliente;tipo;matricola;numero_progressivo;ubicazione;marca;modello;data_verifica;stato;note\n';
const csvEstintori = (numeri, data) => INTESTAZIONE + numeri.map(n => riga(n, data)).join('');

// Apre la finestra e sceglie cliente, sede, tipologia, anno e periodo.
async function apriFinestra(s, cli, sede, anno) {
  s.stato.dialoghi = [];
  await s.page.evaluate(() => apriImportPresidi());
  await attendiQuiete(s.stato, 800);
  const aperta = await s.page.evaluate(() => !!(ge('m-import-presidi') && ge('m-import-presidi').classList.contains('on')));
  if (!aperta) return { aperta: false };
  const nelMenu = await s.page.evaluate(id => [...ge('import-presidi-cliente').options].some(o => o.value === id), cli);
  await s.page.evaluate(async (cli, sede, anno) => {
    const c = ge('import-presidi-cliente'); c.value = cli; c.dispatchEvent(new Event('change'));
    await new Promise(r => setTimeout(r, 800));
    const sd = ge('import-presidi-sede'); sd.value = sede; sd.dispatchEvent(new Event('change'));
    const t = ge('import-presidi-tipo'); t.value = 'estintore'; t.dispatchEvent(new Event('change'));
    ge('import-presidi-anno').value = String(anno); ge('import-presidi-anno').dispatchEvent(new Event('change'));
    ge('import-presidi-ciclo').value = 'gennaio_luglio'; ge('import-presidi-ciclo').dispatchEvent(new Event('change'));
  }, cli, sede, anno);
  await attendiQuiete(s.stato, 800);
  return { aperta: true, nelMenu, caricamenti: await elencoCaricamenti(s) };
}
const elencoCaricamenti = s => s.page.evaluate(() => [...document.querySelectorAll('#import-presidi-caricamenti [data-caricamento]')].map(x => ({ id: x.dataset.caricamento, testo: x.textContent.replace(/\s+/g, ' ').trim() })));
async function caricaFile(s, testo, nome) {
  await s.page.evaluate(async (testo, nome) => {
    await leggiFileImportPresidi({ files: [new File([testo], nome, { type: 'text/csv' })], value: '' });
  }, testo, nome);
  await attendiQuiete(s.stato, 800);
}
async function conferma(s) {
  await s.page.evaluate(async () => { await confermaImportPresidi(); });
  await attendiQuiete(s.stato, 1500);
  return s.page.evaluate(() => ge('import-presidi-riepilogo').textContent.replace(/\s+/g, ' ').trim());
}
async function importa(s, cli, sede, testo, anno) {
  const f = await apriFinestra(s, cli, sede, anno);
  if (!f.aperta) return f;
  await caricaFile(s, testo, 'prova-' + anno + '.csv');
  f.dopo = await conferma(s);
  f.dialoghi = s.stato.dialoghi.slice();
  await s.page.evaluate(() => closeM('m-import-presidi'));
  return f;
}
const conta = sql => Number(psql(sql));
const schedeCliente = cli => "select count(*) from public.schede_presidi s join public.impianti i on i.id = s.impianto_id where i.cliente_id = " + q(cli);

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const con349 = psql("select to_regprocedure('public.import_presidi_tecnico_attivo()') is not null") === 't';
  const conTabella = psql("select to_regclass('public.import_presidi') is not null") === 't';
  if (SENZA_SQL && (con349 || conTabella)) fermati('IMPORT_TECNICO_SENZA_SQL=1 ma sql/349 è nel database');
  if (!SENZA_SQL && !con349) fermati('sql/349 non eseguito nel database (oppure IMPORT_TECNICO_SENZA_SQL=1)');
  pulisci();
  const cli = psql("insert into public.clienti (ragione_sociale, stato) values (" + q(CLIENTE) + ", 'attivo') returning id").split('\n')[0];
  const sede = psql("insert into public.sedi_cliente (cliente_id, nome, tipo, via, citta) values (" + q(cli) + ", 'Sede import', 'operativa', 'Via Import 1', 'Pisa') returning id").split('\n')[0];
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const tec = utenti.find(u => u.ruolo === 'tecnico'), capo = utenti.find(u => u.ruolo === 'capo_tecnico');
  const rap = utenti.find(u => u.ruolo === 'rappresentante'), com = utenti.find(u => u.ruolo === 'commerciale');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 120000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    // 1. Tecnico: bottone e import in un cliente senza suoi interventi = un caricamento
    const t = await sessioneCome(browser, url, tec, 390); sessioni.push(t);
    t.stato.dialoghi = [];
    t.page.on('dialog', d => (t.stato.dialoghi || []).push(d.message()));
    await t.page.evaluate(() => gotoPage('presidi'));
    await attendiQuiete(t.stato, 1500);
    const bot = await t.page.evaluate(() => ({ importa: getComputedStyle(ge('btn-import-presidi')).display, nuovo: getComputedStyle(ge('btn-nuovo-presidio')).display }));
    if (bot.nuovo !== 'none') KO('1: "+ Nuovo presidio" visibile al tecnico');
    if (!SENZA_SQL && bot.importa === 'none') KO('1: con sql/349 il tecnico non vede il bottone di import');
    if (SENZA_SQL && bot.importa !== 'none') KO('1: senza sql/349 il tecnico vede il bottone di import');
    const a = await importa(t, cli, sede, csvEstintori([1, 2], '2026-03-10'), 2026);
    let car = null;
    if (!SENZA_SQL) {
      if (!a.aperta || !a.nelMenu) KO('1: finestra o cliente nel menu mancanti: ' + JSON.stringify(a));
      if (conta("select count(*) from public.impianti where cliente_id = " + q(cli)) !== 2) KO('1: il tecnico non ha creato i 2 estintori: ' + JSON.stringify(a));
      if (conta(schedeCliente(cli)) !== 2) KO('1: schede del semestre diverse da 2');
      car = psql("select id from public.import_presidi where sede_id = " + q(sede) + " and creato_da = " + q(tec.id));
      if (!car) KO('1: nessun caricamento registrato');
      else if (conta("select count(*) from public.schede_presidi where import_id = " + q(car)) !== 2) KO('1: schede senza import_id');
      else if (conta("select count(*) from public.impianti where import_id = " + q(car)) !== 2) KO('1: presidi creati senza import_id');
      const f = await apriFinestra(t, cli, sede, 2026);
      if (f.caricamenti.length !== 1 || !/prova-2026\.csv/.test(f.caricamenti[0].testo) || !/2 schede/.test(f.caricamenti[0].testo)) KO('1: elenco dei caricamenti: ' + JSON.stringify(f.caricamenti));
      await t.page.evaluate(() => closeM('m-import-presidi'));
      righe.push('1. tecnico: bottone visibile, cliente senza suoi interventi nel menu, 2 estintori e 2 schede importati in un caricamento (import_id, elenco «Caricamenti CSV della sede»)');
    } else {
      if (a.aperta) KO('1: senza sql/349 la finestra di import si apre al tecnico');
      if (conta("select count(*) from public.impianti where cliente_id = " + q(cli))) KO('1: senza sql/349 il tecnico ha creato un presidio');
      righe.push('1. senza sql/349: tecnico con bottone nascosto e import rifiutato');
    }

    // 2. Database chiuso alle cancellazioni (e senza sql/349 anche all'inserimento)
    const imp1 = psql("select id from public.impianti where cliente_id = " + q(cli) + " and matricola = 'IMP-001'");
    const con = await t.page.evaluate(async (cli, sede, id, car) => {
      const ins = await db.from('impianti').insert({ cliente_id: cli, sede_id: sede, tipo: 'estintore', matricola: 'IMP-CONSOLE' }).select('id');
      const out = { inserito: (ins.data || []).length };
      if (id) {
        const del = await db.from('impianti').delete().eq('id', id).select('id');
        const delS = await db.from('schede_presidi').delete().eq('impianto_id', id).select('id');
        const mat = await db.from('impianti').update({ matricola: 'ALTRA' }).eq('id', id).select('id');
        const sch = await db.from('schede_presidi').update({ anno: 2030 }).eq('impianto_id', id).select('id');
        Object.assign(out, { cancellati: (del.data || []).length, schedeCancellate: (delS.data || []).length, matricola: (mat.data || []).length, schedaCambiata: (sch.data || []).length });
      }
      if (car) {
        const altro = await db.from('schede_presidi').insert({ impianto_id: id, anno: 2031, mese: 1, ciclo: 'gennaio_luglio', dati: {} }).select('id');
        out.schedaSenzaCaricamento = (altro.data || []).length;
        const delC = await db.from('import_presidi').delete().eq('id', car).select('id');
        const updC = await db.from('import_presidi').update({ anno: 2030 }).eq('id', car).select('id');
        Object.assign(out, { caricamentoCancellato: (delC.data || []).length, caricamentoCambiato: (updC.data || []).length });
      }
      return out;
    }, cli, sede, imp1 || null, car);
    if (SENZA_SQL && con.inserito) KO('2: senza sql/349 il tecnico inserisce presidi da console');
    if (con.schedaSenzaCaricamento) KO('2: il tecnico inserisce una scheda senza caricamento');
    if (car) {
      // presidio di un altro cliente e caricamento del tecnico di un'altra sede
      const altroCli = psql("select i.id from public.impianti i where i.cliente_id <> " + q(cli) + " and i.eliminato_il is null limit 1");
      if (altroCli) {
        const finte = await t.page.evaluate(async (imp, car) => {
          const a = await db.from('schede_presidi').insert({ impianto_id: imp, anno: 2031, mese: 1, ciclo: 'gennaio_luglio', dati: {} }).select('id');
          const b = await db.from('schede_presidi').insert({ impianto_id: imp, anno: 2031, mese: 1, ciclo: 'gennaio_luglio', dati: {}, import_id: car }).select('id');
          return (a.data || []).length + (b.data || []).length;
        }, altroCli, car);
        if (finte) KO('2: il tecnico inserisce schede finte su un altro cliente');
      }
    }
    if (con.cancellati || con.schedeCancellate || con.matricola || con.schedaCambiata || con.caricamentoCancellato || con.caricamentoCambiato) KO('2: il tecnico cancella o cambia da console: ' + JSON.stringify(con));
    psql("delete from public.impianti where matricola = 'IMP-CONSOLE' and cliente_id = " + q(cli));
    righe.push('2. tecnico da console: niente cancellazioni né modifiche di presidi, schede e caricamenti' + (SENZA_SQL ? ', inserimento rifiutato' : ', schede senza caricamento o su un altro cliente rifiutate'));

    if (!SENZA_SQL && car) {
      // 3. Cambia anno/periodo: 1° → 2° semestre 2026 (mese 1 → 7)
      await apriFinestra(t, cli, sede, 2026);
      t.stato.dialoghi = [];
      await t.page.evaluate(async id => {
        apriCambioPeriodoCaricamento(id);
        ge('car-anno-' + id).value = '2027';
        ge('car-semestre-' + id).value = '2';
        await salvaPeriodoCaricamento(id);
      }, car);
      await attendiQuiete(t.stato, 1000);
      const periodo = psql("select string_agg(distinct anno || '/' || mese || '/' || ciclo, ',') from public.schede_presidi where import_id = " + q(car));
      if (periodo !== '2027/7/gennaio_luglio') KO('3: schede non spostate: ' + periodo);
      if (conta("select count(*) from public.impianti where import_id = " + q(car) + " and anno_manutenzione = 2027") !== 2) KO('3: anno dei presidi creati dal caricamento non spostato');
      if (conta("select count(*) from public.schede_presidi where import_id = " + q(car) + " and import_usata") !== 0) KO('3: dopo il cambio di periodo schede segnate usate');
      if (psql("select semestre from public.import_presidi where id = " + q(car)) !== '2') KO('3: semestre del caricamento non aggiornato');
      if (!t.stato.dialoghi.some(x => /Spostare le 2 schede/.test(x) && /2° semestre 2027/.test(x) && /presidi creati da questo caricamento/.test(x))) KO('3: conferma del cambio: ' + JSON.stringify(t.stato.dialoghi));
      const lista3 = await elencoCaricamenti(t);
      if (!lista3.length || !/2° semestre 2027/.test(lista3[0].testo) || /già usate/.test(lista3[0].testo)) KO('3: elenco non aggiornato o schede «usate»: ' + JSON.stringify(lista3));
      await t.page.evaluate(() => closeM('m-import-presidi'));
      righe.push('3. tecnico: «📅 Cambia anno/periodo» sposta le 2 schede nel 2° semestre 2027 e anno dei 2 presidi creati (conferma con i numeri, elenco aggiornato, 0 usate)');

      // 3b. Con sql/354 (sei periodi, 18/12): menu dell'import e del cambio con i sei periodi; il cambio a
      // maggio/novembre mette le schede nel mese 11 e i presidi creati nel periodo nuovo, poi si torna indietro.
      if (psql("select to_regprocedure('public.periodi_presidi_attivi()') is not null") === 't') {
        await apriFinestra(t, cli, sede, 2026);
        const menu = await t.page.evaluate(id => { apriCambioPeriodoCaricamento(id); return [[...ge('import-presidi-ciclo').options].map(o => o.value), [...ge('car-ciclo-' + id).options].map(o => o.value)]; }, car);
        const sei = ['gennaio_luglio', 'febbraio_agosto', 'marzo_settembre', 'aprile_ottobre', 'maggio_novembre', 'giugno_dicembre'];
        if (JSON.stringify(menu[0]) !== JSON.stringify([''].concat(sei, ['non_assegnato'])) || JSON.stringify(menu[1]) !== JSON.stringify(sei)) KO('3b: menu dei periodi: ' + JSON.stringify(menu));
        await t.page.evaluate(async id => { ge('car-ciclo-' + id).value = 'maggio_novembre'; await salvaPeriodoCaricamento(id); }, car);
        await attendiQuiete(t.stato, 1000);
        const p3b = psql("select string_agg(distinct anno || '/' || mese || '/' || ciclo, ',') from public.schede_presidi where import_id = " + q(car));
        const c3b = psql("select string_agg(distinct ciclo_manutenzione, ',') from public.impianti where import_id = " + q(car));
        if (p3b !== '2027/11/maggio_novembre' || c3b !== 'maggio_novembre') KO('3b: cambio a maggio/novembre: schede ' + p3b + ', presidi ' + c3b);
        else righe.push('3b. con sql/354: menu con i sei periodi (più «Non assegnato» nell\'import), cambio a maggio/novembre = schede di novembre 2027 e presidi creati nel periodo nuovo');
        await t.page.evaluate(async id => { const b = ge('car-periodo-' + id); if (b) b.innerHTML = ''; apriCambioPeriodoCaricamento(id); ge('car-ciclo-' + id).value = 'gennaio_luglio'; await salvaPeriodoCaricamento(id); }, car);
        await attendiQuiete(t.stato, 1000);
        await t.page.evaluate(() => closeM('m-import-presidi'));
      }

      // 4. Sostituisci con un nuovo file (una scheda già usata: avviso in più)
      psql("update public.schede_presidi set tecnico_id = " + q(tec.id) + " where import_id = " + q(car) + " and impianto_id = " + q(imp1));
      const presidiPrima = conta("select count(*) from public.impianti where cliente_id = " + q(cli));
      await apriFinestra(t, cli, sede, 2026);
      await t.page.evaluate(id => avviaSostituzioneCaricamento(id), car);
      const bloccati = await t.page.evaluate(() => ['import-presidi-cliente', 'import-presidi-sede', 'import-presidi-tipo', 'import-presidi-anno', 'import-presidi-ciclo'].every(id => ge(id).disabled));
      if (!bloccati) KO('4: in sostituzione cliente, sede, tipologia e periodo restano modificabili');
      await caricaFile(t, csvEstintori([1, 2, 3], '2026-09-15'), 'nuovo.csv');
      t.stato.dialoghi = [];
      const dopo4 = await conferma(t);
      const dlg = t.stato.dialoghi;
      if (!dlg.some(x => /Si tolgono 2 schede/.test(x) && /si mettono 3 schede/.test(x))) KO('4: conferma senza i numeri: ' + JSON.stringify(dlg));
      if (!dlg.some(x => /ATTENZIONE: 1 schede/.test(x))) KO('4: nessun avviso per la scheda già usata: ' + JSON.stringify(dlg));
      if (!/Schede tolte: 2\. Schede messe: 3\. Presidi nuovi: 1/.test(dopo4)) KO('4: riepilogo: ' + dopo4);
      if (conta("select count(*) from public.schede_presidi where import_id = " + q(car)) !== 3) KO('4: schede del caricamento diverse da 3');
      if (conta("select count(*) from public.schede_presidi where import_id = " + q(car) + " and dati->>'data_ultimo_controllo' = '2026-09-15' and mese = 7") !== 3) KO('4: schede nuove senza la data del file o fuori periodo');
      if (conta(schedeCliente(cli)) !== 3) KO('4: altre schede toccate');
      const presidiDopo = conta("select count(*) from public.impianti where cliente_id = " + q(cli) + " and eliminato_il is null");
      if (presidiDopo !== presidiPrima + 1) KO('4: presidi ' + presidiPrima + ' → ' + presidiDopo + ' (atteso +1, nessuno cancellato)');
      const reg = conta("select count(*) from public.registro_azioni where tabella = 'schede_presidi' and azione = 'cancellazione' and dopo->>'motivo' like '%' || " + q(car) + " and utente_reale = " + q(tec.id));
      if (reg !== 2) KO('4: registro delle azioni con ' + reg + ' schede tolte invece di 2');
      if (psql("select sostituzioni || '|' || nome_file from public.import_presidi where id = " + q(car)) !== '1|nuovo.csv') KO('4: caricamento non aggiornato');
      await t.page.evaluate(() => closeM('m-import-presidi'));
      righe.push('4. tecnico: «🔁 Sostituisci con un nuovo file»: conferma «si tolgono 2 … si mettono 3», avviso per la scheda già usata, 3 schede nuove, 1 presidio nuovo e nessuno cancellato, 2 schede tolte nel registro delle azioni');
    }
    await chiudi(t);

    // 5. Capo tecnico come prima (importa) più i caricamenti con sql/349
    const c = await sessioneCome(browser, url, capo, 1280); sessioni.push(c);
    c.stato.dialoghi = [];
    c.page.on('dialog', d => (c.stato.dialoghi || []).push(d.message()));
    await c.page.evaluate(() => gotoPage('presidi'));
    await attendiQuiete(c.stato, 1500);
    const botC = await c.page.evaluate(() => getComputedStyle(ge('btn-import-presidi')).display);
    if (botC === 'none') KO('5: il capo tecnico non vede il bottone di import');
    const schedePrima = conta(schedeCliente(cli));
    const d = await importa(c, cli, sede, csvEstintori([1, 2], '2025-03-10'), 2025);
    await importa(c, cli, sede, csvEstintori([1, 2], '2025-03-10'), 2025);   // stesso file: tutto già presente
    if (conta(schedeCliente(cli)) !== schedePrima + 2) KO('5: il capo tecnico non ha importato 2 schede: ' + JSON.stringify(d));
    if (!SENZA_SQL) {
      if (conta("select count(*) from public.import_presidi where sede_id = " + q(sede) + " and creato_da = " + q(capo.id) + " and anno = 2025") !== 1) KO('5: caricamento del capo tecnico non registrato, o caricamento vuoto per il file già presente');
      const f = await apriFinestra(c, cli, sede, 2025);
      if (f.caricamenti.length !== 2) KO('5: il capo tecnico vede ' + f.caricamenti.length + ' caricamenti invece di 2');
      await c.page.evaluate(() => closeM('m-import-presidi'));
    }
    righe.push('5. capo tecnico: bottone e import come prima' + (SENZA_SQL ? ' (senza elenco dei caricamenti)' : ', caricamento registrato (nessun caricamento vuoto reimportando lo stesso file), elenco con i 2 caricamenti della sede'));
    await chiudi(c);

    // 6. Altri ruoli: nessuna scrittura di presidi, nessun caricamento
    for (const u of [rap, com].filter(Boolean)) {
      const r = await fetch(BACK.rest + '/impianti', { method: 'POST', headers: { Authorization: 'Bearer ' + tokenDi(u), 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify({ cliente_id: cli, sede_id: sede, tipo: 'estintore', matricola: 'IMP-' + u.ruolo }) });
      if (r.ok) KO('6: ' + u.ruolo + ' inserisce presidi');
      if (!SENZA_SQL) {
        const l = await fetch(BACK.rest + '/import_presidi?select=id', { headers: { Authorization: 'Bearer ' + tokenDi(u) } });
        const lt = l.ok ? JSON.parse(await l.text() || '[]') : [];
        if (lt.length) KO('6: ' + u.ruolo + ' legge i caricamenti');
        const rp = await fetch(BACK.rest + '/rpc/caricamenti_import_presidi', { method: 'POST', headers: { Authorization: 'Bearer ' + tokenDi(u), 'Content-Type': 'application/json' }, body: JSON.stringify({ p_sede: sede }) });
        if (rp.ok) KO('6: ' + u.ruolo + ' usa la RPC dei caricamenti');
        const so = await fetch(BACK.rest + '/rpc/sostituisci_import_presidi', { method: 'POST', headers: { Authorization: 'Bearer ' + tokenDi(u), 'Content-Type': 'application/json' }, body: JSON.stringify({ p_import: car, p_righe: [], p_nome_file: 'x', p_conferma_usate: true }) });
        if (so.ok) KO('6: ' + u.ruolo + ' sostituisce un caricamento');
      }
    }
    if (!SENZA_SQL && car && conta("select count(*) from public.schede_presidi where import_id = " + q(car)) !== 3) KO('6: schede del caricamento toccate da altri ruoli');
    righe.push('6. rappresentante e commerciale: niente inserimento di presidi' + (SENZA_SQL ? '' : ', niente lettura, elenco o sostituzione dei caricamenti'));

    for (const s of sessioni) {
      if (s.stato.erroriJs.length) KO('errori JavaScript: ' + s.stato.erroriJs.join(' | '));
      const rete = s.stato.rete.filter(r => (r.status >= 500 || /does not exist|Could not find/i.test(r.msg)) &&
        !/schede_migrate_motore/.test(r.msg) &&
        !/documenti_finali_attiva/.test(r.dove + r.msg) &&   // F21.5 (sql/350) senza il suo file: 404 ammesso
        !/periodi_presidi_attivi/.test(r.dove + r.msg) &&    // sei periodi (sql/354) senza il suo file: 404 ammesso
        !(SENZA_SQL && /import_presidi_tecnico_attivo|import_presidi_caricamenti_attivo/.test(r.dove + r.msg)));
      if (rete.length) KO('errori del database: ' + rete.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const s of sessioni) { try { if (!s.chiuso) await s.contesto.close(); } catch (e) { /* già chiuso */ } }
    await browser.close();
    srv.close();
    try { pulisci(); } catch (e) { KO('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log(r));
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
