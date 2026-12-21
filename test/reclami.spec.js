#!/usr/bin/env node
// F22.2 reclami: apertura e prima risposta (sql/358 + js/05, js/09, js/26, js/39, js/46), Chrome headless,
// SOLO DATABASE LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>).
// La segreteria apre un reclamo dalla commessa (bottone «⚠️ Reclamo»); arriva al capo tecnico (lista delle
// richieste e Cosa tocca a me); dopo 2 giorni lavorativi senza prima risposta arriva al titolare, che registra
// la prima risposta; da console Acquisti e tecnico rifiutati dal database; il portale del cliente non lo mostra.
// Con RECLAMI_SENZA=1 (database SENZA sql/358): nessun bottone, nessuna riga, nessun errore.
// Uso: cd test && node reclami.spec.js   (uscita 0 = TUTTO OK)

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
const CARTELLA_OUT = CONF.RECLAMI_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-reclami');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F22.2';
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





async function apriCommessa(s, id) {
  await s.page.evaluate(async x => { await openCommessaDetail(x); }, id);
  await attendiQuiete(s.stato, 3000);
}

const SENZA = CONF.RECLAMI_SENZA === '1';
let portaleSpento = null; // cliente con il portale già presente ma spento: riattivato solo per la prova
(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const c358 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'ticket_clienti' and column_name = 'prima_risposta_entro'");
  if (SENZA && c358 !== '0') fermati('RECLAMI_SENZA=1 ma sql/358 è nel database');
  if (!SENZA && c358 !== '1') fermati('sql/358 non eseguito nel database locale');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), ct = primo('capo_tecnico'), seg = primo('segreteria'), com = primo('commerciale'), tec = primo('tecnico');
  const commessa = psql("select id || '|' || cliente_id from public.commesse where cliente_id is not null order by creato_il limit 1").split('|');
  const [cmId, cliId] = commessa;
  const TITOLO = 'PROVA F22.2 porta REI che non chiude';
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    // 1. Segreteria: scheda della commessa, «⚠️ Reclamo»
    let s = await sessioneCome(browser, url, seg, 1280); sessioni.push(s);
    await apriCommessa(s, cmId);
    const bottone = await s.page.evaluate(() => !!document.querySelector('#cmd-reclami button[onclick^="apriNuovoReclamo"]'));
    if (SENZA) {
      if (bottone) KO('senza sql/358 il bottone Reclamo non deve comparire nella commessa'); else righe.push('segreteria senza sql/358: commessa come prima, nessun bottone Reclamo');
      await s.page.evaluate(async id => { await openClienteDetail(id); }, cliId);
      await attendiQuiete(s.stato, 2500);
      const nelCliente = await s.page.evaluate(() => !!document.querySelector('#cd-reclami, .rcl-sede'));
      if (nelCliente) KO('senza sql/358 il bottone Reclamo non deve comparire nel cliente'); else righe.push('segreteria senza sql/358: scheda cliente come prima');
      await chiudi(s);
      s = await sessioneCome(browser, url, tit, 1280); sessioni.push(s);
      await attendiQuiete(s.stato, 3000);
      const t = await s.page.evaluate(() => document.body.innerText);
      if (/Reclami senza prima risposta/.test(t)) KO('senza sql/358 la riga del titolare non deve comparire'); else righe.push('titolare senza sql/358: nessuna riga dei reclami');
      await chiudi(s);
    } else {
      if (!bottone) throw new Error('segreteria: manca il bottone «⚠️ Reclamo» nella commessa');
      await s.page.click('#cmd-reclami button[onclick^="apriNuovoReclamo"]');
      await attendiQuiete(s.stato, 1500);
      const info = await s.page.evaluate(() => ({ on: ge('m-reclamo').classList.contains('on'), cm: v('rcl-commessa'), info: ge('rcl-info').innerText }));
      if (!info.on || info.cm !== cmId || !/capo tecnico/.test(info.info) || !/entro il \d\d\/\d\d\/\d{4}/.test(info.info)) KO('finestra del reclamo: ' + JSON.stringify(info));
      // senza titolo non apre (nessuna riga scritta)
      await s.page.evaluate(() => salvaNuovoReclamo(ge('rcl-salva')));
      await attendiQuiete(s.stato, 800);
      await s.page.type('#rcl-titolo', TITOLO);
      await s.page.type('#rcl-descrizione', 'Il cliente chiama: la porta del piano terra resta aperta');
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-nuovo-reclamo.png') });
      // doppio tocco: una sola riga
      await s.page.evaluate(() => { const b = ge('rcl-salva'); b.click(); b.click(); });
      await attendiQuiete(s.stato, 2000);
      const r = psql("select count(*) || '|' || max(commessa_id::text) || '|' || max(cliente_id::text) || '|' || max(assegnato_a) || '|' || max(stato) || '|' || (max(prima_risposta_entro) = public.aggiungi_gg_lav(current_date, 2)) from public.ticket_clienti where titolo = " + q(TITOLO) + " and tipo = 'reclamo'");
      if (r !== '1|' + cmId + '|' + cliId + '|capo_tecnico|aperto|true') KO('reclamo salvato: ' + r); else righe.push('segreteria: «⚠️ Reclamo» dalla commessa, un solo reclamo anche con doppio tocco, assegnato al capo tecnico, prima risposta entro 2 giorni lavorativi');
      const lista = await s.page.evaluate(() => (ge('cmd-reclami') || {}).innerText || '');
      if (!/PROVA F22\.2/.test(lista) || !/1 aperti/.test(lista)) KO('commessa: il reclamo non compare nel riquadro: ' + lista.slice(0, 200)); else righe.push('segreteria: il reclamo compare nel riquadro «⚠️ Reclami del cliente su questa commessa»');
      await s.page.evaluate(async id => { await openClienteDetail(id); }, cliId);
      await attendiQuiete(s.stato, 2500);
      const cl = await s.page.evaluate(() => ({ b: !!document.querySelector('#cd-reclami button'), sedi: document.querySelectorAll('.rcl-sede button').length, testo: (ge('cd-reclami') || {}).innerText || '' }));
      if (!cl.b || !/reclamo aperto/.test(cl.testo)) KO('scheda cliente: ' + JSON.stringify(cl)); else righe.push('segreteria: scheda cliente con «⚠️ Reclamo», «1 reclamo aperto» e ' + cl.sedi + ' bottoni «Reclamo su questa sede»');
      await chiudi(s);
      const recId = psql("select id from public.ticket_clienti where titolo = " + q(TITOLO));
      // 2. Capo tecnico: lista delle richieste e Cosa tocca a me
      s = await sessioneCome(browser, url, ct, 1280); sessioni.push(s);
      await attendiQuiete(s.stato, 3000);
      let t = await s.page.evaluate(() => (ge('ct-ticket-lista') || {}).innerText || '');
      if (!/PROVA F22\.2/.test(t) || !/Prima risposta al cliente entro/.test(t)) KO('capo tecnico: reclamo non nella lista: ' + t.slice(0, 200)); else righe.push('capo tecnico: il reclamo è nelle sue richieste con «📞 Prima risposta al cliente entro …»');
      t = await s.page.evaluate(() => document.body.innerText);
      if (!/Reclami dei clienti senza prima risposta/.test(t)) KO('capo tecnico: manca la riga in Cosa tocca a me'); else righe.push('capo tecnico: «⚠️ Reclami dei clienti senza prima risposta» in Cosa tocca a me');
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'capo-tecnico.png') });
      await chiudi(s);
      // 3. Due giorni lavorativi passati senza risposta (date spostate come amministratore)
      psql("set session_replication_role = replica; update public.ticket_clienti set creato_il = now() - interval '7 days', prima_risposta_entro = public.aggiungi_gg_lav(current_date - 7, 2) where id = " + q(recId));
      s = await sessioneCome(browser, url, tit, 1280); sessioni.push(s);
      await attendiQuiete(s.stato, 3000);
      t = await s.page.evaluate(() => document.body.innerText);
      if (!/Reclami senza prima risposta da oltre 2 giorni lavorativi/.test(t)) KO('titolare: manca la riga in Cosa tocca a me'); else righe.push('titolare: dopo 2 giorni lavorativi «⏰ Reclami senza prima risposta da oltre 2 giorni lavorativi» in Cosa tocca a me');
      await s.page.evaluate(() => vaiToccaAMe('reclami-in-ritardo'));
      await attendiQuiete(s.stato, 2000);
      t = await s.page.evaluate(() => (ge('m-reclami-elenco') || {}).innerText || '');
      if (!/PROVA F22\.2/.test(t) || !/in ritardo/.test(t)) KO('elenco del titolare: ' + t.slice(0, 300)); else righe.push('titolare: elenco dei reclami in ritardo con «⏰ Prima risposta in ritardo»');
      await s.page.evaluate(async id => { closeM('m-reclami-elenco'); await apriTicket(id); }, recId);
      await attendiQuiete(s.stato, 1500);
      await s.page.evaluate(() => { ge('rcl-canale').value = 'telefono'; ge('rcl-risposta').value = 'Sopralluogo del capo tecnico giovedì'; });
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-prima-risposta.png') });
      await s.page.evaluate(() => { const b = document.querySelector('button[onclick^="registraPrimaRispostaReclamo"]'); b.click(); b.click(); });
      await attendiQuiete(s.stato, 2500);
      const d = psql("select prima_risposta_canale || '|' || prima_risposta_testo || '|' || stato || '|' || (prima_risposta_da_nome is not null) from public.ticket_clienti where id = " + q(recId));
      t = await s.page.evaluate(() => (ge('m-ticket-body') || {}).innerText || '');
      if (d !== 'telefono|Sopralluogo del capo tecnico giovedì|in_lavorazione|true' || !/Prima risposta data il/.test(t)) KO('prima risposta: ' + d + ' ' + t.slice(0, 200)); else righe.push('titolare: «📞 Registra prima risposta» (telefono), la richiesta passa in lavorazione e la finestra mostra «✅ Prima risposta data il …»');
      const errDoppio = s.stato.rete.filter(r => /registra_prima_risposta_reclamo/.test(r.dove));
      if (errDoppio.length) KO('doppio tocco sulla prima risposta: ' + errDoppio.map(r => r.status + ' ' + r.msg).join(' | '));
      await chiudi(s);
      // 4. Console: ruoli non ammessi rifiutati dal database
      for (const [u, nome] of [[com, 'Acquisti (commerciale)'], [tec, 'tecnico']]) {
        try { await rest('/ticket_clienti', tokenDi(u), { metodo: 'POST', corpo: { cliente_id: cliId, tipo: 'reclamo', titolo: 'PROVA F22.2 console' } }); KO(nome + ': ha aperto un reclamo da console'); }
        catch (e) { righe.push('console di ' + nome + ': reclamo rifiutato (' + e.message.slice(0, 70) + ')'); }
        try { await rest('/rpc/registra_prima_risposta_reclamo', tokenDi(u), { metodo: 'POST', corpo: { p_ticket_id: recId, p_canale: 'email' } }); KO(nome + ': prima risposta da console'); }
        catch (e) { righe.push('console di ' + nome + ': registra_prima_risposta_reclamo rifiutata (' + e.message.slice(0, 60) + ')'); }
      }
      // 5. Portale del cliente (link segreto, anon): il reclamo non si vede
      // Il cliente può avere già il portale (vincolo unico su cliente_id): si usa il suo link,
      // riattivato per la prova se spento e rimesso com'era alla fine; altrimenti una riga di prova.
      const giaPortale = psql("select token || '|' || coalesce(attivo, false) from public.portale_clienti where cliente_id = " + q(cliId));
      let TOKEN_PORTALE = 'provaf222provaf222provaf222provaf222';
      if (giaPortale) {
        TOKEN_PORTALE = giaPortale.split('|')[0];
        if (giaPortale.split('|')[1] !== 'true') { portaleSpento = cliId; psql("update public.portale_clienti set attivo = true where cliente_id = " + q(cliId)); }
      } else {
        psql("insert into public.portale_clienti (cliente_id, email, token) values (" + q(cliId) + ", 'provaf222@example.invalid', " + q(TOKEN_PORTALE) + ")");
      }
      const portale = await rest('/rpc/portale_ticket', tokenAnon(), { metodo: 'POST', corpo: { p_token: TOKEN_PORTALE } });
      if ((portale || []).some(x => x.tipo === 'reclamo' || /PROVA F22\.2/.test(x.titolo || ''))) KO('portale: il cliente vede il reclamo');
      else righe.push('portale del cliente (anon, link segreto): ' + (portale || []).length + ' richieste, nessun reclamo');
      try { await rest('/ticket_clienti?id=eq.' + recId, tokenDi(seg), { metodo: 'PATCH', corpo: { prima_risposta_il: null }, headers: { Prefer: 'return=representation' } }); KO('segreteria: prima risposta cancellata a mano'); }
      catch (e) { righe.push('console della segreteria: update diretto della prima risposta rifiutato'); }
    }
    for (const x of sessioni) {
      if (x.stato.erroriJs.length) KO('errori JavaScript: ' + x.stato.erroriJs.join(' | '));
      if (x.stato.console.length) righe.push('(console: ' + x.stato.console.slice(0, 3).join(' | ') + ')');
      const rete = x.stato.rete.filter(r => !/_attiv[oie]$|stati_fornitore_controlli|elimina_richiesta_acquisto|emetti_nota_credito_parziale/.test(r.dove) && !/storage\.objects/.test(r.msg || '') && (r.status >= 500 || /does not exist|Could not find/i.test(r.msg)));
      if (rete.length) KO('errori del database: ' + rete.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
      const r400 = x.stato.rete.filter(r => /ticket_clienti|ticket_allegati|reclam/.test(r.dove) && !/reclami_attivo/.test(r.dove));
      if (r400.length) KO('richieste rifiutate del sito: ' + r400.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    try { psql("delete from public.portale_clienti where email = 'provaf222@example.invalid'; delete from public.ticket_clienti where titolo like 'PROVA F22.2%'"); } catch (e) { console.error('pulizia: ' + e.message); }
    if (portaleSpento) { try { psql("update public.portale_clienti set attivo = false where cliente_id = " + q(portaleSpento)); } catch (e) { console.error('pulizia del portale: ' + e.message); } }
  }
  righe.forEach(r => console.log(r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
