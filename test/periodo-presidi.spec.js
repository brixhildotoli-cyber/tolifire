#!/usr/bin/env node
// Periodo dei controlli e interventi in ritardo (js/86, nessun SQL), Chrome headless, SOLO DATABASE LOCALE.
// Una porta REI ogni 6 mesi febbraio/agosto, registro fermo al 04/03/2025 e storico a febbraio 2026:
// la scheda mostra periodicità, ultimo controllo febbraio 2026 dallo storico e prossima verifica
// agosto 2026 SCADUTO (calcolata). Un intervento pianificato il 27/05/2026 e non chiuso: periodo nella
// finestra, nella pagina Interventi e nel riquadro "In ritardo" cliccabile del capo tecnico (390 px).
// Sei periodi (sql/354, decisioni di Erika del 18/12): senza sql/354 il sito resta a due periodi;
// con sql/354 la regola del sito (periodoControlloPresidio, js/01) dà gli stessi risultati della
// funzione del database su sei periodi x date x tenere/spostare, e «Esegui nuovo controllo» di una
// porta giugno/dicembre controllata a luglio chiede «tenere / spostare»: tenere = scheda di giugno e
// periodo invariato, spostare (controllo di novembre) = scheda di novembre e periodo maggio/novembre.
// Uso: cd test && node periodo-presidi.spec.js   (uscita 0 = TUTTO OK)
'use strict';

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
const CARTELLA_OUT = CONF.PERIODO_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-periodo-presidi');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA PERIODO';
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
    DIALOGHI.push(d.message());
    if (SCELTE.annulla && /sostituir/.test(d.message())) return d.dismiss();
    d.accept(d.type() === 'prompt' ? (d.defaultValue() || ETICHETTA) : undefined);
  });
  return page;
}

const DIALOGHI = [];
const SCELTE = { annulla: false };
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

async function apriCommessa(s, id) {
  await s.page.evaluate(async x => { await openCommessaDetail(x); }, id);
  await attendiQuiete(s.stato, 2500);
}

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const ct = primo('capo_tecnico');
  const imp = psql("select id from public.impianti where tipo = 'porta_rei' and eliminato_il is null order by id limit 1");
  const prima = psql("select coalesce(ciclo_manutenzione,'') || '|' || coalesce(periodicita_mesi::text,'') || '|' || coalesce(data_ultimo_controllo::text,'') || '|' || coalesce(data_prossimo_controllo::text,'') from public.impianti where id = " + q(imp)).split('|');
  const n = v => v ? q(v) : 'null';
  psql("set session_replication_role = replica; update public.impianti set ciclo_manutenzione = 'febbraio_agosto', periodicita_mesi = 6, data_ultimo_controllo = '2025-03-04', data_prossimo_controllo = null where id = " + q(imp));
  psql("set session_replication_role = replica; insert into public.schede_presidi (impianto_id, anno, mese, ciclo, dati) values (" + q(imp) + ", 2026, 2, 'febbraio_agosto', '{\"prova\":\"periodo\",\"data_ultimo_controllo\":\"2026-09-08\"}'::jsonb)");
  const odl = psql("select id from public.ordini_lavoro where eliminato_il is null and stato = 'pianificato' order by id limit 1");
  const odlPrima = psql("select data_pianificata || '|' || coalesce(in_ritardo_il::text, '') from public.ordini_lavoro where id = " + q(odl)).split('|');
  psql("set session_replication_role = replica; update public.ordini_lavoro set data_pianificata = '2026-05-27', in_ritardo_il = now() where id = " + q(odl));
  const giorni = psql("select current_date - date '2026-05-27'");
  const sei = psql("select to_regprocedure('public.periodi_presidi_attivi()') is not null") === 't';
  DIALOGHI.length = 0;
  // Seconda porta per «Esegui nuovo controllo» con sql/354 (periodo giugno/dicembre).
  // Un presidio (non manichetta) senza schede dal 2025, così il semestre è libero; porte REI prima.
  const imp2 = sei ? psql("select id from public.impianti i where tipo <> 'manichetta' and eliminato_il is null and id <> " + q(imp) + " and not exists (select 1 from public.schede_presidi s where s.impianto_id = i.id and s.anno >= 2025) order by (tipo = 'porta_rei') desc, id limit 1") || null : null;
  if (sei && !imp2) fermati('nessun presidio senza schede dal 2025 per la prova del nuovo controllo');
  const prima2 = imp2 ? psql("select coalesce(ciclo_manutenzione,'') || '|' || coalesce(periodicita_mesi::text,'') || '|' || coalesce(ciclo_prima_354,'~') || '|' || coalesce(data_ultimo_controllo::text,'') || '|' || coalesce(data_prossimo_controllo::text,'') from public.impianti where id = " + q(imp2)).split('|') : null;
  const inizioProva = psql("select now()");
  // Schede già presenti con le date della prova: la pulizia toglie solo quelle nuove.
  const schedeDatePrima = psql("select coalesce(string_agg(quote_literal(id::text), ','), '''-''') from public.schede_presidi where dati->>'data_ultimo_controllo' in ('2026-07-10', '2026-11-05', '2026-11-20', '2026-11-27')");
  if (imp2) {
    psql("set session_replication_role = replica; update public.impianti set ciclo_manutenzione = 'giugno_dicembre', periodicita_mesi = 6 where id = " + q(imp2));
    psql("set session_replication_role = replica; insert into public.schede_presidi (impianto_id, anno, mese, ciclo, dati) values (" + q(imp2) + ", 2025, 12, 'giugno_dicembre', '{\"prova\":\"periodo\",\"data_ultimo_controllo\":\"2025-12-10\"}'::jsonb || jsonb_build_object('tipo', (select tipo from public.impianti where id = " + q(imp2) + ")))");
  }
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    const s = await sessioneCome(browser, url, ct, 390); sessioni.push(s);
    await attendiQuiete(s.stato, 3000);
    // scheda del presidio
    await s.page.evaluate(async id => { await apriSchedaPresidio(id); }, imp);
    await attendiQuiete(s.stato, 1500);
    const sch = await s.page.evaluate(() => ge('msp-contenuto').innerText);
    const atteso = [/Controlli\s*ogni 6 mesi \(semestrale\) · febbraio e agosto/, /Ultima verifica\s*settembre 2026 \(2° semestre\) · dallo storico/, /Prossima verifica\s*febbraio 2027 \(1° semestre\) \(calcolata\)/];
    const manca = atteso.filter(r => !r.test(sch));
    if (manca.length) KO('scheda del presidio: manca ' + manca.join(' ; ') + ' — testo: ' + sch.slice(0, 500));
    else righe.push('scheda del presidio (390 px), caso di produzione (scheda nella casella di febbraio con la data 08/09/2026): «ogni 6 mesi · febbraio e agosto», ultima «settembre 2026 · dallo storico», prossima «febbraio 2027 (calcolata)», non scaduta');
    const riserva = await s.page.evaluate(() => { const r = periodoPresidio({ ciclo_manutenzione: 'febbraio_agosto', periodicita_mesi: 6, data_ultimo_controllo: '2025-03-04' }, { anno: 2026, mese: 2 }); return testoMesePeriodo(r.prossimo) + (r.scaduto ? ' SCADUTO' : ''); });
    if (riserva !== 'agosto 2026 (2° semestre) SCADUTO') KO('calcolo senza data nella scheda: ' + riserva); else righe.push('senza data nella scheda (solo casella febbraio 2026): prossima «agosto 2026 SCADUTO»');
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'scheda-presidio-390.png') });
    await s.page.evaluate(() => closeM('m-scheda-presidio'));
    const sitoSei = await s.page.evaluate(() => seiPeriodiPresidi());
    if (sitoSei !== sei) KO('il sito non vede ' + (sei ? 'sql/354' : 'i due periodi di prima') + ': seiPeriodiPresidi() = ' + sitoSei);
    if (!sei) {
      // Senza sql/354: tutto come prima (semestre della data, mese 1/7 o 2/8, nessuna domanda).
      const vecchio = await s.page.evaluate(() => [periodoControlloPresidio('febbraio_agosto', '2026-09-08', false), periodoControlloPresidio(null, '2026-03-01', true),
        controlloFuoriPeriodo('febbraio_agosto', '2026-09-08'), periodiPresidiDisponibili().length]);
      const ok = JSON.stringify(vecchio) === JSON.stringify([{ ciclo: 'febbraio_agosto', anno: 2026, semestre: 2, mese: 8 }, { ciclo: 'gennaio_luglio', anno: 2026, semestre: 1, mese: 1 }, false, 2]);
      if (!ok) KO('senza sql/354 la regola è cambiata: ' + JSON.stringify(vecchio)); else righe.push('senza sql/354: due periodi, semestre della data, nessuna domanda (come prima)');
    } else {
      // Stessa regola nel sito e nel database.
      const db = JSON.parse(psql("select json_agg(json_build_array(c, d::date::text, s, r.ciclo, r.anno, r.mese, r.semestre)) from unnest(array['gennaio_luglio','febbraio_agosto','marzo_settembre','aprile_ottobre','maggio_novembre','giugno_dicembre','non_assegnato',null]) c cross join generate_series(date '2025-12-01', date '2027-01-31', interval '9 days') d cross join (values (true), (false)) v(s) cross join lateral public.periodo_controllo_presidio(c, d::date, s) r"));
      const diversi = await s.page.evaluate(righeDb => righeDb.filter(x => { const r = periodoControlloPresidio(x[0], x[1], x[2]); return !r || r.ciclo !== x[3] || r.anno !== x[4] || r.mese !== x[5] || r.semestre !== x[6]; }).slice(0, 5), db);
      if (diversi.length) KO('regola del sito diversa dal database: ' + JSON.stringify(diversi)); else righe.push('regola del periodo: sito = database in ' + db.length + ' casi (8 periodi x date x tenere/spostare)');
      // «Esegui nuovo controllo»: luglio su una porta giugno/dicembre, si tiene il periodo.
      await s.page.evaluate(() => gotoPage('presidi'));
      await attendiQuiete(s.stato, 3000);
      const nuovoControllo = async (data, scelta) => {
        await s.page.evaluate(async id => {
          // PA è la lista della pagina Presidi (fino al limite di righe del database di prova): la porta si aggiunge se manca.
          const r = await db.from('impianti').select('*, clienti(ragione_sociale)').eq('id', id).single();
          if (!r.data) throw new Error('porta non letta: ' + (r.error && r.error.message));
          PA = PA.filter(x => x.id !== id).concat([r.data]);
          await eseguiNuovoControllo(id);
        }, imp2);
        await attendiQuiete(s.stato, 1500);
        if (!(await s.page.evaluate(() => !!ge('nc-data')))) throw new Error('nuovo controllo non aperto: ' + await s.page.evaluate(() => ge('nc-contenuto').textContent.slice(0, 200)));
        const periodoMostrato = await s.page.evaluate(() => (ge('nc-ciclo-testo') || {}).textContent || '');
        await s.page.evaluate(d => { const x = ge('nc-data'); x.value = d; x.dispatchEvent(new Event('input', { bubbles: true })); ge('nc-conferma').checked = true; }, data);
        const avviso = await s.page.evaluate(() => ge('nc-periodo').textContent);
        await s.page.evaluate(() => { salvaNuovoControlloPresidio(); });
        await attendi(600);
        const domanda = await s.page.evaluate(() => { const m = ge('m-periodo-controllo'); return m && m.classList.contains('on') ? [ge('mpc-testo').textContent, ge('mpc-tieni').textContent, ge('mpc-sposta').textContent] : null; });
        await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'domanda-periodo-' + scelta + '-390.png') });
        if (domanda) await s.page.evaluate(x => ge(x === 'sposta' ? 'mpc-sposta' : 'mpc-tieni').click(), scelta);
        await attendiQuiete(s.stato, 2500);
        const messaggio = await s.page.evaluate(() => (ge('nc-messaggio') || {}).textContent || '');
        if (messaggio) KO('nuovo controllo del ' + data + ': ' + messaggio);
        return { periodoMostrato, avviso, domanda };
      };
      const r1 = await nuovoControllo('2026-07-10', 'tieni');
      const sch1 = psql("select anno || '|' || mese || '|' || ciclo from public.schede_presidi where impianto_id = " + q(imp2) + " and dati->>'data_ultimo_controllo' = '2026-07-10'");
      const cic1 = psql("select ciclo_manutenzione from public.impianti where id = " + q(imp2));
      if (r1.periodoMostrato !== 'Periodo giugno/dicembre') KO('periodo mostrato (sola lettura): «' + r1.periodoMostrato + '»');
      if (!/salvando ti chiedo/.test(r1.avviso)) KO('avviso fuori periodo mancante: ' + r1.avviso);
      if (!r1.domanda || r1.domanda[1] !== 'Tenere il Periodo giugno/dicembre (prossima scadenza dicembre 2026)' || r1.domanda[2] !== 'Spostare al Periodo gennaio/luglio (prossima scadenza gennaio 2027)') KO('domanda tenere/spostare: ' + JSON.stringify(r1.domanda));
      else if (sch1 !== '2026|6|giugno_dicembre' || cic1 !== 'giugno_dicembre') KO('tenere: scheda ' + sch1 + ', periodo del presidio ' + cic1);
      else righe.push('controllo del 10/07 su un presidio giugno/dicembre: domanda «' + r1.domanda[1] + '» / «' + r1.domanda[2] + '»; tenere = scheda di giugno 2026, periodo invariato');
      const r2 = await nuovoControllo('2026-11-05', 'sposta');
      const sch2 = psql("select anno || '|' || mese || '|' || ciclo from public.schede_presidi where impianto_id = " + q(imp2) + " and dati->>'data_ultimo_controllo' = '2026-11-05'");
      const cic2 = psql("select ciclo_manutenzione || '|' || coalesce(ciclo_prima_354, '~') from public.impianti where id = " + q(imp2));
      const reg = psql("select count(*) from public.registro_azioni where tabella = 'impianti' and record_id = " + q(imp2) + " and campo = 'ciclo_manutenzione' and quando >= " + q(inizioProva));
      if (!r2.domanda || sch2 !== '2026|11|maggio_novembre' || cic2.split('|')[0] !== 'maggio_novembre' || reg !== '1') KO('spostare: domanda ' + JSON.stringify(r2.domanda) + ', scheda ' + sch2 + ', presidio ' + cic2 + ', registro ' + reg);
      else righe.push('controllo del 05/11, spostare: scheda di novembre 2026 nel Periodo maggio/novembre, il presidio passa a maggio/novembre (nel registro delle azioni)');
      const nessuna = await s.page.evaluate(() => controlloFuoriPeriodo('maggio_novembre', '2027-05-03') || controlloFuoriPeriodo('maggio_novembre', '2026-11-30'));
      if (nessuna) KO('nel mese del periodo non deve chiedere niente'); else righe.push('nel mese del periodo nessuna domanda');
      // Correzione (Erika 18/12): un altro controllo nello stesso semestre chiede «sostituirla?»; OK = la
      // scheda nuova prende il posto della vecchia (stesso id) e la vecchia va nel registro delle azioni.
      const id2 = psql("select id from public.schede_presidi where impianto_id = " + q(imp2) + " and anno = 2026 and mese = 11");
      DIALOGHI.length = 0;
      const r3 = await nuovoControllo('2026-11-20', 'tieni');
      const sch3 = psql("select count(*) || '|' || max(id::text) || '|' || max(dati->>'data_ultimo_controllo') from public.schede_presidi where impianto_id = " + q(imp2) + " and anno = 2026 and mese >= 7");
      const reg3 = psql("select count(*) from public.registro_azioni where tabella = 'schede_presidi' and record_id = " + q(id2) + " and campo = 'sostituzione_scheda' and prima->'dati'->>'data_ultimo_controllo' = '2026-11-05'");
      const dom = DIALOGHI.find(m => /sostituirla/.test(m)) || '';
      if (r3.domanda || !/^C’è già la scheda del 2° semestre 2026 \(controllo del 05\/11\/2026\): sostituirla con questa\?/.test(dom) || sch3 !== '1|' + id2 + '|2026-11-20' || reg3 !== '1')
        KO('sostituzione: domanda «' + dom.split('\n')[0] + '», schede del semestre ' + sch3 + ' (atteso 1|' + id2 + '|2026-11-20), registro ' + reg3);
      else righe.push('controllo del 20/11 nel semestre già registrato: «' + dom.split('\n')[0] + '» → OK = scheda sostituita (stesso id), quella del 05/11 nel registro delle azioni');
      // Annulla = si tiene la scheda di prima e non si salva niente (decisione di Erika).
      DIALOGHI.length = 0; SCELTE.annulla = true;
      await nuovoControllo('2026-11-27', 'tieni');
      SCELTE.annulla = false;
      const toastAnnulla = await s.page.evaluate(() => (ge('toast') || {}).textContent || '');
      const sch4 = psql("select count(*) || '|' || max(id::text) || '|' || max(dati->>'data_ultimo_controllo') from public.schede_presidi where impianto_id = " + q(imp2) + " and anno = 2026 and mese >= 7");
      if (!DIALOGHI.some(m => /sostituirla/.test(m)) || sch4 !== '1|' + id2 + '|2026-11-20' || !/Tenuta la scheda di prima, niente salvato/.test(toastAnnulla))
        KO('Annulla sulla sostituzione: schede ' + sch4 + ' (atteso 1|' + id2 + '|2026-11-20), avviso «' + toastAnnulla + '»');
      else righe.push('controllo del 27/11, Annulla sulla domanda: «' + toastAnnulla.trim() + '», resta la scheda del 20/11 e nessuna scheda nuova');
    }
    // riquadro In ritardo
    await s.page.evaluate(() => gotoPage('dashboard'));
    await attendiQuiete(s.stato, 2000);
    const cliccabile = await s.page.evaluate(() => { const k = ge('ct-k-ritardo').closest('.kpi-card'); return k.getAttribute('onclick'); });
    if (cliccabile !== 'apriInterventiInRitardo()') KO('riquadro In ritardo non cliccabile: ' + cliccabile);
    await s.page.evaluate(() => ge('ct-k-ritardo').closest('.kpi-card').click());
    await attendiQuiete(s.stato, 1500);
    const lista = await s.page.evaluate(() => ge('mir-elenco').innerText);
    const testoAtteso = 'In ritardo da ' + giorni + ' giorni: era previsto il 27/05/2026 (';
    if (!lista.includes(testoAtteso) || !/1° semestre 2026/.test(lista)) KO('finestra In ritardo: ' + lista.slice(0, 300)); else righe.push('riquadro «⏰ In ritardo» cliccabile: elenco con «' + testoAtteso + '… 1° semestre 2026)»');
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'interventi-ritardo-390.png') });
    await s.page.evaluate(id => { closeM('m-interventi-ritardo'); openEditOdl(id); }, odl);
    await new Promise(r => setTimeout(r, 2500));
    const fin = await s.page.evaluate(() => (ge('mo-ritardo') || {}).innerText || '');
    if (!fin.includes(testoAtteso)) KO('finestra dell\'intervento: ' + fin); else righe.push('finestra dell\'intervento: «' + fin.slice(0, 90) + '…»');
    await s.page.evaluate(() => closeM('m-odl'));
    // pagina Interventi
    await s.page.evaluate(() => gotoPage('interventi'));
    await attendiQuiete(s.stato, 2500);
    const tab = await s.page.evaluate(() => ge('otbody').innerText);
    if (!tab.includes(testoAtteso)) KO('pagina Interventi senza il periodo'); else righe.push('pagina Interventi: sotto la data «In ritardo da ' + giorni + ' giorni … (1° semestre 2026)»');
    const presidiRiga = await s.page.evaluate(() => [...document.querySelectorAll('#otbody [data-presidi-odl]')].length);
    if (!presidiRiga) KO('pagina Interventi senza i presidi da controllare'); else righe.push('pagina Interventi: sotto il tipo i presidi da controllare della sede (' + presidiRiga + ' righe)');
    await s.page.evaluate(id => openEditOdl(id), odl);
    await new Promise(r => setTimeout(r, 2500));
    const daControllare = await s.page.evaluate(() => (ge('mo-ritardo') || {}).innerText || '');
    if (!/Da controllare in questa sede:/.test(daControllare)) KO('finestra senza «Da controllare in questa sede»'); else righe.push('finestra dell\'intervento: «' + daControllare.split('\n').find(l => /Da controllare/.test(l)) + '»');
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'intervento-presidi-390.png') });
    for (const x of sessioni) {
      if (x.stato.erroriJs.length) KO('errori JavaScript: ' + x.stato.erroriJs.join(' | '));
      const rete = x.stato.rete.filter(r => !rpcAttivaMancante(r) && !/_attiv[oie]$|stati_fornitore_controlli|elimina_richiesta_acquisto/.test(r.dove) && (r.status >= 500 || /does not exist|Could not find/i.test(r.msg)));
      if (rete.length) KO('errori del database: ' + rete.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    try {
      psql("set session_replication_role = replica; delete from public.schede_presidi where impianto_id = " + q(imp) + " and dati->>'prova' = 'periodo'");
      if (imp2) {
        psql("set session_replication_role = replica; delete from public.schede_presidi where impianto_id = " + q(imp2) + " and dati->>'prova' = 'periodo'");
        psql("set session_replication_role = replica; delete from public.schede_presidi where dati->>'data_ultimo_controllo' in ('2026-07-10', '2026-11-05', '2026-11-20', '2026-11-27') and id::text not in (" + schedeDatePrima + ")");
        psql("set session_replication_role = replica; update public.impianti set ciclo_manutenzione = " + n(prima2[0]) + ", periodicita_mesi = " + (prima2[1] || 'null') + ", ciclo_prima_354 = " + (prima2[2] === '~' ? 'null' : q(prima2[2])) + ", data_ultimo_controllo = " + n(prima2[3]) + ", data_prossimo_controllo = " + n(prima2[4]) + " where id = " + q(imp2));
        psql("set session_replication_role = replica; delete from public.registro_azioni where record_id = " + q(imp2) + " and quando >= " + q(inizioProva));
        psql("set session_replication_role = replica; delete from public.registro_azioni where campo = 'sostituzione_scheda' and quando >= " + q(inizioProva));
      }
      psql("set session_replication_role = replica; update public.impianti set ciclo_manutenzione = " + n(prima[0]) + ", periodicita_mesi = " + (prima[1] || 'null') + ", data_ultimo_controllo = " + n(prima[2]) + ", data_prossimo_controllo = " + n(prima[3]) + " where id = " + q(imp));
      psql("set session_replication_role = replica; update public.ordini_lavoro set data_pianificata = " + n(odlPrima[0]) + ", in_ritardo_il = " + n(odlPrima[1]) + " where id = " + q(odl));
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log(r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
