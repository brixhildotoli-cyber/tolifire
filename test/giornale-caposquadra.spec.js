#!/usr/bin/env node
// F20.7 giornale di cantiere semplice (sql/175 + js/126), SOLO DATABASE LOCALE. Commessa in corso con le
// lavorazioni Porte (12 h previste) e Sigillature (4 h), giorno di cantiere OGGI con due tecnici.
// Capo tecnico: spunta «caposquadra» sul primo tecnico nella squadra del giorno.
// Secondo tecnico (non caposquadra): niente giornale nel telefono, da console rifiutato dal database.
// Caposquadra a 390 px IN MODALITÀ AEREO: compila presenti, ore (8 + 7 h su Porte) e lavori → salvato sul
// telefono; tornata la rete il giornale arriva da solo, «da confermare»; le ore non contano ancora.
// Capo tecnico: «⏳ 1 giornale da confermare», ✅ Conferma → «Porte: previste 12 h, effettive 15 h».
// Rappresentante da console: rifiutato dal database. Senza sql/175 (PGRST202): tutto come prima, nessun errore.
// Uso: cd test && node giornale-caposquadra.spec.js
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
const CARTELLA_OUT = CONF.PROM_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-richiesta-cliente');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA PROM';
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
  // «senza sql/175»: le funzioni non ci sono
  if (stato.senza175 && /^\/rest\/v1\/rpc\/(giornale_caposquadra_attivo|miei_giornali_caposquadra|giornali_da_confermare|imposta_caposquadra_giorno|salva_giornale_caposquadra|conferma_giornale_cantiere)$/.test(p)) {
    return json(404, { code: 'PGRST202', message: 'Could not find the function (prova senza sql/175)' });
  }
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
    // F20.5: il file firmato si scarica (per «📥 Tieni sul telefono»)
    if (metodo === 'GET' && m && m[1] === 'sign') { stato.scaricati.push(m[2]); return { status: 200, headers: Object.assign({ 'content-type': 'application/pdf' }, CORS), body: '%PDF-1.4 prova F20.5' }; }
    if (metodo === 'POST' && m && m[1] === 'sign') return json(200, m[2].includes('/') ? { signedURL: '/object/sign/' + m[2] + '?token=smoke' } : firmeInBloccoProva(m[2], req.postData()));
    if ((metodo === 'POST' || metodo === 'PUT') && m && !m[1]) {
      // F20.5: il file c'è anche nel deposito locale (registra_documento_commessa lo controlla)
      const sl = m[2].indexOf('/');
      const chi = verifica((h.authorization || '').replace(/^Bearer\s+/i, ''));
      try { psql("insert into storage.objects (bucket_id, name, owner_id) values ('" + m[2].slice(0, sl).replace(/'/g, "''") + "', '" + m[2].slice(sl + 1).replace(/'/g, "''") + "', '" + ((chi && chi.sub) || '') + "')", 'supabase_admin'); } catch (e) { /* già c'è */ }
      stato.caricamenti.push(m[2]); return json(200, { Key: m[2], Id: crypto.randomUUID() }); }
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
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], scaricati: [], agitoCome: 0, agitoComeValori: new Set() };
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
function psql(sql, utente) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', utente || 'postgres', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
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


const testo = (s, sel) => s.page.evaluate(sel => { const e = document.querySelector(sel); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
const messaggi = s => s.page.evaluate(() => (window.__toast || []).slice());

const toastSpia = s => s.page.evaluate(() => { window.__toast = []; const t = window.toast; window.toast = function(m, k) { window.__toast.push((k || '') + ': ' + m); return t.apply(this, arguments); }; });
const errori = async s => (await messaggi(s)).filter(m => /^err/.test(m));
const clicca = async (s, sel) => { await s.page.click(sel); await attendiQuiete(s.stato, 1200); };

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const OK = (cond, msg) => { if (cond) righe.push('ok: ' + msg); else KO(msg); };
  if (psql("select to_regprocedure('public.giornale_caposquadra_attivo()') is not null") !== 't') { console.log('TEST NON AVVIATO: manca sql/175 nel database locale'); process.exit(2); }
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const ct = utenti.find(u => u.ruolo === 'capo_tecnico'), rap = utenti.find(u => u.ruolo === 'rappresentante');
  const tecnici = utenti.filter(u => u.ruolo === 'tecnico');
  const tec = tecnici[0], tec2 = tecnici[1];
  // commessa aperta senza lavorazioni, giornale né squadra (non si tocca niente di esistente)
  const [comm, statoPrima] = psql("select c.id || '|' || c.stato from public.commesse c where c.stato not in ('chiusa','annullata') and not exists (select 1 from public.commesse_lavorazioni l where l.commessa_id = c.id) and not exists (select 1 from public.commesse_giornale g where g.commessa_id = c.id) and not exists (select 1 from public.commesse_squadra_giorni g where g.commessa_id = c.id) order by c.creato_il limit 1").split('|');
  const id36 = t => (String(t).match(/[0-9a-f-]{36}/) || [''])[0];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 120000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const VUOTO = '00000000-0000-0000-0000-000000000000';
  let giorno = '';
  const statoDb = () => psql("select coalesce((select stato || '|' || coalesce(compilato_da::text, '') from public.commesse_giornale where commessa_id = " + q(comm) + "), 'nessuno')");
  try {
    if (!comm || !tec || !tec2 || !ct || !rap) throw new Error('mancano commessa o utenti di prova');
    psql("set session_replication_role = replica; update public.commesse set stato = 'in_corso' where id = " + q(comm));
    psql("set session_replication_role = replica; insert into public.commesse_lavorazioni (commessa_id, ordine, nome, ore_stimate) values (" + q(comm) + ", 1, 'Porte', 12), (" + q(comm) + ", 2, 'Sigillature', 4)");
    giorno = id36(psql("set session_replication_role = replica; insert into public.commesse_squadra_giorni (commessa_id, data) values (" + q(comm) + ", (now() at time zone 'Europe/Rome')::date) returning id"));
    psql("set session_replication_role = replica; insert into public.commesse_squadra_persone (giorno_id, utente_id) values (" + q(giorno) + ", " + q(tec.id) + "), (" + q(giorno) + ", " + q(tec2.id) + ")");
    const porte = psql("select id from public.commesse_lavorazioni where commessa_id = " + q(comm) + " and nome = 'Porte'");

    // ── Capo tecnico: sceglie il caposquadra ──
    const c = await sessioneCome(browser, url, ct, 1280); sessioni.push(c);
    await attendiQuiete(c.stato, 2500, 30000);
    await toastSpia(c);
    await c.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(c.stato, 4500);
    const spunta = '[data-sq-caposquadra="' + giorno + '"] input[data-utente="' + tec.id + '"]';
    OK(!!(await c.page.$(spunta)), 'capo tecnico: spunta «caposquadra» sul tecnico nella squadra del giorno');
    if (await c.page.$(spunta)) await clicca(c, spunta);
    OK(psql("select count(*) || '|' || coalesce(max(utente_id::text), '') from public.commesse_squadra_persone where giorno_id = " + q(giorno) + " and caposquadra") === '1|' + tec.id, 'caposquadra salvato nel database (uno solo)');
    await chiudi(c);

    // ── Tecnico NON caposquadra ──
    const n = await sessioneCome(browser, url, tec2, 390); sessioni.push(n);
    await attendiQuiete(n.stato, 2500, 30000);
    const boxN = await testo(n, '#tec-giornale-caposquadra');
    OK(!/Giornale di cantiere/.test(boxN), 'tecnico non caposquadra: nessun giornale da compilare nel telefono');
    const rifN = await n.page.evaluate(async (g, u) => { const r = await db.rpc('salva_giornale_caposquadra', { p_giorno_id: g, p_lavori_fatti: 'prova', p_note: null, p_ore: [{ utente_id: u, ore: 8 }] }); return r.error ? r.error.code : 'passato'; }, giorno, tec2.id);
    OK(rifN === '42501', 'tecnico non caposquadra da console: rifiutato dal database ⇒ ' + rifN);
    await chiudi(n);

    // ── Caposquadra a 390 px, in modalità aereo ──
    const t = await sessioneCome(browser, url, tec, 390); sessioni.push(t);
    await attendiQuiete(t.stato, 3000, 30000);
    await toastSpia(t);
    const boxT = await testo(t, '#tec-giornale-caposquadra');
    OK(/Giornale di cantiere/.test(boxT) && /Da compilare/.test(boxT), 'caposquadra: «📓 Giornale di cantiere · Da compilare» nella dashboard ⇒ "' + boxT.slice(0, 160) + '"');
    await t.page.setOfflineMode(true);
    await attendi(500);
    await clicca(t, '#tec-giornale-caposquadra button[data-giorno="' + giorno + '"]');
    const aperta = await t.page.evaluate(() => ge('m-giornale-caposquadra') && ge('m-giornale-caposquadra').classList.contains('on'));
    OK(aperta, 'caposquadra: finestra del giornale aperta senza rete');
    const compilato = await t.page.evaluate((porte, nome2) => {
      Array.from(document.querySelectorAll('#gcs-righe .gnc-riga-lav')).forEach(sel => { sel.value = porte; sel.dispatchEvent(new Event('change')); });
      const riga2 = Array.from(document.querySelectorAll('#gcs-righe [data-gcs-riga]')).find(r => r.innerText.includes(nome2));
      const ore = riga2 && riga2.querySelector('input[type=number]');
      if (ore) { ore.value = '7'; ore.dispatchEvent(new Event('input')); }
      ge('gcs-lavori').value = 'Posate 3 porte REI al piano terra (prova F20.7)';
      return { righe: document.querySelectorAll('#gcs-righe [data-gcs-riga]').length, totale: ge('gcs-totale').innerText, larga: document.querySelector('#m-giornale-caposquadra .modal').scrollWidth };
    }, porte, [tec2.nome, tec2.cognome].filter(Boolean).join(' '));
    OK(compilato.righe === 2 && /15 h/.test(compilato.totale) && compilato.larga <= 390, 'caposquadra: 2 presenti, «Totale del giorno: 15 h», finestra entro 390 px ⇒ ' + JSON.stringify(compilato));
    await clicca(t, '#gcs-salva');
    OK((await messaggi(t)).some(m => /salvato sul telefono/.test(m)), 'modalità aereo: «📤 Giornale salvato sul telefono»');
    OK(statoDb() === 'nessuno', 'senza rete: nel database ancora niente');
    OK(/Salvato sul telefono/.test(await testo(t, '#tec-giornale-caposquadra')), 'dashboard: «📤 Salvato sul telefono: parte quando torna la rete»');
    await t.page.setOfflineMode(false);
    let arrivato = '';
    for (let i = 0; i < 40; i++) { await attendi(500); arrivato = statoDb(); if (arrivato !== 'nessuno') break; }
    OK(arrivato === 'da_confermare|' + tec.id, 'tornata la rete: il giornale arriva da solo, «da confermare», scritto dal caposquadra ⇒ ' + arrivato);
    await attendiQuiete(t.stato, 2500);
    OK(psql("select count(*) || '|' || sum(ore)::int from public.commesse_giornale_ore where commessa_id = " + q(comm) + " and da_confermare") === '2|15', 'ore nel database: 8 + 7 h da confermare');
    OK(/Da confermare dal capo tecnico/.test(await testo(t, '#tec-giornale-caposquadra')), 'dashboard del caposquadra: «⏳ Da confermare dal capo tecnico»');
    const errT = await errori(t);
    OK(!errT.length, 'caposquadra: nessun messaggio di errore ⇒ ' + errT.join(' / '));
    if (t.stato.erroriJs.length) KO('caposquadra: errori JavaScript: ' + t.stato.erroriJs.join(' | '));
    await chiudi(t);

    // ── Capo tecnico: conferma ──
    const c2 = await sessioneCome(browser, url, ct, 1280); sessioni.push(c2);
    await attendiQuiete(c2.stato, 2500, 30000);
    await toastSpia(c2);
    await c2.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(c2.stato, 4500);
    const riga1 = await testo(c2, '#cmd-giornale [data-giornali-da-confermare]');
    OK(/1 giornale da confermare/.test(riga1) && /15 h non ancora contate/.test(riga1), 'capo tecnico: «⏳ 1 giornale da confermare · 15 h non ancora contate» ⇒ "' + riga1 + '"');
    const prima = await testo(c2, '#cmd-ore [data-gnc-riepilogo]');
    OK(/Porte: previste 12 h, effettive 0 h/.test(prima), 'prima della conferma le ore non contano: «Porte: previste 12 h, effettive 0 h» ⇒ "' + prima + '"');
    const oggiDb = psql("select (now() at time zone 'Europe/Rome')::date");
    const corr = await c2.page.evaluate(async g => {
      apriGiornaleCantiere(g);
      await new Promise(ok => setTimeout(ok, 300));
      const m = giornaleModulo;
      const esito = { righe: m ? m.righe.length : 0, ore: m ? m.righe.reduce((t, r) => t + Number(r.ore), 0) : 0, conferma: !!ge('gnc-conferma-capo'), lavori: v('gnc-lavori') };
      closeM('m-giornale-cantiere');
      return esito;
    }, oggiDb);
    OK(corr.righe === 2 && corr.ore === 15 && corr.conferma && /prova F20.7/.test(corr.lavori), '«✏️ Correggi»: la finestra di sempre si apre con presenti, ore e lavori del caposquadra e «✅ Conferma così com\'è» ⇒ ' + JSON.stringify(corr));
    await clicca(c2, '#cmd-giornale [data-gnc-da-confermare] button.p');
    await attendiQuiete(c2.stato, 3500);
    OK(statoDb() === 'confermato|' + tec.id, 'database: giornale confermato ⇒ ' + statoDb());
    const dopo = await testo(c2, '#cmd-ore [data-gnc-riepilogo]');
    OK(/Porte: previste 12 h, effettive 15 h/.test(dopo), 'riepilogo dopo la conferma: «Porte: previste 12 h, effettive 15 h» ⇒ "' + dopo + '"');
    OK(!(await c2.page.$('#cmd-giornale [data-giornali-da-confermare]')), 'nessun giornale più da confermare');
    const errC = await errori(c2);
    OK(!errC.length, 'capo tecnico: nessun messaggio di errore ⇒ ' + errC.join(' / '));
    if (c2.stato.erroriJs.length) KO('capo tecnico: errori JavaScript: ' + c2.stato.erroriJs.join(' | '));
    await chiudi(c2);

    // ── Rappresentante: rifiutato dal database (console) ──
    const r = await sessioneCome(browser, url, rap, 1280); sessioni.push(r);
    await attendiQuiete(r.stato, 2000, 30000);
    const gid = psql("select id from public.commesse_giornale where commessa_id = " + q(comm));
    const rif = await r.page.evaluate(async (g, gi, u) => {
      const a = await db.rpc('conferma_giornale_cantiere', { p_giornale_id: gi });
      const b = await db.rpc('imposta_caposquadra_giorno', { p_giorno_id: g, p_utente_id: u });
      const d = await db.rpc('salva_giornale_caposquadra', { p_giorno_id: g, p_lavori_fatti: 'x', p_note: null, p_ore: [] });
      const e = await db.rpc('giornali_da_confermare', {});
      return [a, b, d, e].map(x => x.error ? x.error.code : 'passato').join('|');
    }, giorno, gid, tec.id);
    OK(rif === '42501|42501|42501|42501', 'rappresentante da console: conferma, caposquadra, giornale e lettura rifiutati (42501) ⇒ ' + rif);
    await chiudi(r);

    // ── Senza sql/175: il sito come prima ──
    const s = await apriSito(browser, url); sessioni.push(s);
    s.stato.senza175 = true;
    await s.page.setViewport({ width: 390, height: 900 });
    await login(s, tec);
    await attendiQuiete(s.stato, 2500, 30000);
    await toastSpia(s);
    const senza = await s.page.evaluate(() => ({ box: ge('tec-giornale-caposquadra') ? ge('tec-giornale-caposquadra').innerText : '', attivo: GCAPO.attivo }));
    OK(!senza.box && senza.attivo === false, 'senza sql/175, tecnico: nessun giornale nel telefono ⇒ ' + JSON.stringify(senza));
    const errS = await errori(s);
    OK(!errS.length && !s.stato.erroriJs.length, 'senza sql/175, tecnico: nessun errore ⇒ ' + errS.concat(s.stato.erroriJs).join(' / '));
    await chiudi(s);
    const s2 = await apriSito(browser, url); sessioni.push(s2);
    s2.stato.senza175 = true;
    await login(s2, ct);
    await attendiQuiete(s2.stato, 2500, 30000);
    await toastSpia(s2);
    await s2.page.evaluate(async id => { await openCommessaDetail(id); }, comm);
    await attendiQuiete(s2.stato, 4000);
    const senzaC = await s2.page.evaluate(() => ({ giornale: !!document.querySelector('#cmd-giornale .gnc-card'), capo: document.querySelectorAll('[data-sq-caposquadra]').length, riep: document.querySelectorAll('[data-gnc-riepilogo]').length }));
    OK(senzaC.giornale && senzaC.capo === 0 && senzaC.riep === 0, 'senza sql/175, capo tecnico: giornale come prima, niente caposquadra ⇒ ' + JSON.stringify(senzaC));
    const errS2 = await errori(s2);
    OK(!errS2.length && !s2.stato.erroriJs.length, 'senza sql/175, capo tecnico: nessun errore ⇒ ' + errS2.concat(s2.stato.erroriJs).join(' / '));
    await chiudi(s2);
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    const pulizia = [
      // con replica il cascade non parte: prima le righe figlie
      "delete from public.commesse_giornale_ore where commessa_id = " + q(comm || VUOTO),
      "delete from public.commesse_giornale where commessa_id = " + q(comm || VUOTO),
      "delete from public.commesse_squadra_persone where giorno_id = " + q(giorno || VUOTO),
      "delete from public.commesse_squadra_giorni where id = " + q(giorno || VUOTO),
      "delete from public.commesse_lavorazioni where commessa_id = " + q(comm || VUOTO),
      "update public.commesse set stato = " + q(statoPrima || 'approvata') + " where id = " + q(comm || VUOTO)
    ];
    for (const x of pulizia) { try { psql("set session_replication_role = replica; " + x); } catch (e) { console.error('pulizia: ' + e.message); } }
  }
  righe.forEach(x => console.log(x));
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
