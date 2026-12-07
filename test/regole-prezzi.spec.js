#!/usr/bin/env node
// sql/96 - F16.5: regole dei prezzi (chiavi del piano dei prezzi; js/136
// riquadro dei conti, js/10 Regole, js/01 gruppi e unità). Chrome headless
// con puppeteer-core, SOLO DATABASE LOCALE (una COPIA: SMOKE_REST_URL di un
// PostgREST sulla copia e SMOKE_DB_NAME=<copia>).
//  1. titolare: Impostazioni > Regole con i gruppi nuovi (21 + 13 regole),
//     riquadro "🧮 Conti delle regole dei prezzi" (22,06 / 26,47 / 48,53 /
//     minimo 37,28 €/ora, tariffa fatturata 35), riga sotto la tariffa di
//     Soglie e tariffe; scrive la resa 75: conti subito a 25,00 / 30,00;
//     💾 Salva regole: resa 75 nel database e nel registro, voce di servizio
//     con la fascia attiva (solo con sql/94) ricalcolata da sola 7,30 / 8,10
//     / 9,20, tariffa oraria ancora 35 (bozze di fattura uguali: la riga
//     della manodopera di js/43 a 35); aggancio di F16.38 con una prova
//     finta del 29% che rifiuta la resa 65: messaggio rosso, resa ancora 75;
//     ↺ rimette 85 e le fasce tornano;
//  2. Acquisti (390 px) e rappresentante da console: salva_regola e update
//     delle regole rifiutati dal database, nessun riquadro dei conti.
// Con REGOLE_PREZZI_SENZA_SQL=1 (dopo il ROLLBACK di sql/96): niente
// gruppi nuovi, riquadro e riga nascosti, nessuna richiesta in errore.
// Alla fine regole e catalogo tornano come prima.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node regole-prezzi.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-regole-prezzi');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.5';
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

// ── Prova F16.5 ────────────────────────────────────────────────────────
const SENZA_SQL = CONF.REGOLE_PREZZI_SENZA_SQL === '1';
const COD_S = '000-PROVA165-S';
const MOTIVO = 'PROVA F16.5';

async function apriRegole(s) {
  await s.page.evaluate(() => gotoPage('impostazioni'));
  await attendiQuiete(s.stato, 900);
  await s.page.waitForFunction(() => !document.querySelector('#si-regole .load') && document.querySelector('#si-regole .regola-riga'), { timeout: 30000 });
  await attendiQuiete(s.stato, 500);
}
const testoConti = s => s.page.evaluate(() => { const b = ge('si-regole-conti'); return b && b.style.display !== 'none' ? b.innerText.replace(/\s+/g, ' ') : ''; });
async function scriviRegola(s, chiave, valore) {
  await s.page.evaluate((k, x) => { const el = ge('reg-' + k); el.value = x; el.dispatchEvent(new Event('input', { bubbles: true })); }, chiave, valore);
  await attendi(250);
}
async function salvaRegole(s) {
  await s.page.evaluate(m => { ge('si-regole-motivo').value = m; ge('toast').textContent = ''; }, MOTIVO);
  await s.page.click('#si-regole-salva');
  await s.page.waitForFunction(() => ge('toast').textContent.trim() !== '', { timeout: 15000 });
  const testo = await s.page.evaluate(() => ge('toast').textContent + ' [' + ge('toast').className + ']');
  await attendiQuiete(s.stato, 900);
  return testo;
}
const regola = k => psql(`select coalesce(valore::text, 'vuota') from public.regole where chiave = '${k}'`);

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const con96 = psql("select count(*) from public.regole where chiave = 'giornata_prezzo_ore'") === '1';
  const con94 = psql("select count(*) from public.regole where chiave = 'fascia_cliente_perc'") === '1';
  if (SENZA_SQL && con96) fermati('REGOLE_PREZZI_SENZA_SQL=1 ma sql/96 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con96) fermati('sql/96 non eseguito nel database di prova (o REGOLE_PREZZI_SENZA_SQL=1)');
  const resaPrima = con96 || con94 ? regola('resa_lavoro_perc') : null;
  const tariffaPrima = psql('select tariffa_oraria_standard::text from public.impostazioni where id = 1');
  if (con94) {
    psql(`delete from public.prodotti_catalogo where codice = '${COD_S}'`);
    psql(`insert into public.prodotti_catalogo (codice, articolo, um, listino_base, prezzo_cliente, prezzo_non_cliente, prezzo_grandi_quantita, categoria, foglio, minuti_lavoro, materiale_costo, fascia_attiva)
          values ('${COD_S}', 'Controllo periodico estintore (prova F16.5, 10 minuti)', 'NR', 0, 0, 0, 0, 'PROVA F16.5', 'Prova F16.5', 10, 0, true)`);
  }
  const prezziS = () => psql(`select prezzo_grandi_quantita::numeric(10,2) || '/' || prezzo_cliente::numeric(10,2) || '/' || prezzo_non_cliente::numeric(10,2) from public.prodotti_catalogo where codice = '${COD_S}'`);

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  let finta = false;
  try {
    // ── 1. titolare ──────────────────────────────────────────────────────
    const t = await apriSito(browser, url); sessioni.push(t);
    await login(t, tit);
    const pronte = await t.page.evaluate(() => regolePrezziPronte());
    if (pronte !== !SENZA_SQL) KO('1: regolePrezziPronte() = ' + pronte);
    await apriRegole(t);
    const gruppi = await t.page.evaluate(() => ({
      prezzi: document.querySelectorAll('#si-regole .regola-riga[data-gruppo="prezzi"]').length,
      contratti: document.querySelectorAll('#si-regole .regola-riga[data-gruppo="contratti_prezzi"]').length,
      titoli: Array.from(document.querySelectorAll('#si-regole .regola-gruppo')).map(x => x.textContent).join(' | '),
      riga: (ge('si-tariffa-calcolata') && ge('si-tariffa-calcolata').style.display !== 'none') ? ge('si-tariffa-calcolata').innerText : '',
      pedaggio: ge('reg-pedaggio_euro_km') ? ge('reg-pedaggio_euro_km').closest('.regola-riga').innerText.replace(/\s+/g, ' ') : '',
      mesi: ge('reg-attribuzione_cliente_mesi') ? ge('reg-attribuzione_cliente_mesi').closest('.regola-riga').innerText.replace(/\s+/g, ' ') : '',
      tariffaManodopera: rigaManodopera(2, 35).prezzo_unitario
    }));
    const conti0 = await testoConti(t);
    if (SENZA_SQL) {
      if (gruppi.prezzi || gruppi.contratti || conti0 || gruppi.riga || /Prezzi:/.test(gruppi.titoli)) KO('1: senza sql/96 qualcosa di nuovo compare: ' + JSON.stringify(gruppi) + ' ' + conti0);
      else righe.push('1. titolare senza sql/96: Regole come prima (' + gruppi.titoli + '), nessun riquadro dei conti, nessuna riga sotto la tariffa');
      const tl = await t.page.evaluate(async () => await leggiTariffaOraria());
      if (Number(tl) !== Number(tariffaPrima)) KO('1: tariffa delle bozze ' + tl);
      else righe.push('   bozze di fattura: tariffa oraria letta ' + tl + ' (come prima)');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-senza-sql96.png'), fullPage: false });
    } else {
      // 21 regole di sql/96, 24 con le 3 di sql/114 (F16.36: costo_km_euro, trasferta_oltre_ore, visita_minima_minuti), 25 con sql/115
      const prezzi114 = psql("select count(*) from public.regole where chiave = 'costo_km_euro'") === '1' ? 3 : 0;
      // + 1 con sql/115 (F16.37: documentazione_subappaltatore)
      const prezzi115 = psql("select count(*) from public.regole where chiave = 'documentazione_subappaltatore'") === '1' ? 1 : 0;
      if (gruppi.prezzi !== 21 + prezzi114 + prezzi115 || gruppi.contratti !== 13 || !/🧮 Prezzi: giornata, uscite e viaggi/.test(gruppi.titoli) || !/📑 Prezzi: contratti, giri e venditori/.test(gruppi.titoli)) KO('1: gruppi nuovi: ' + JSON.stringify(gruppi));
      else righe.push('1. titolare: Regole con i gruppi nuovi (prezzi ' + gruppi.prezzi + ', contratti ' + gruppi.contratti + ')');
      if (!/€\/km/.test(gruppi.pedaggio) || !/0,06/.test(gruppi.pedaggio) || !/mesi/.test(gruppi.mesi)) KO('1: unità nuove: ' + gruppi.pedaggio + ' / ' + gruppi.mesi);
      else righe.push('   unità nuove: "' + gruppi.pedaggio.slice(0, 90) + '" · "' + gruppi.mesi.slice(0, 80) + '"');
      if (!/22,06 €\/ora/.test(conti0) || !/26,47 €\/ora/.test(conti0) || !/48,53 €\/ora/.test(conti0) || !/37,28 €\/ora/.test(conti0) || !/35,00 €\/ora/.test(conti0)) KO('1: conti di partenza: ' + conti0);
      else righe.push('   conti: "' + conti0.slice(0, 420) + '"');
      if (con94 && !/6,50/.test(conti0) || con94 && !/7,20/.test(conti0) || con94 && !/8,10/.test(conti0) || con94 && !/1 prodotto ha la fascia attiva/.test(conti0)) KO('1: esempio delle fasce: ' + conti0);
      if (!/22,06 €\/ora/.test(gruppi.riga) || !/Solo informazione/.test(gruppi.riga)) KO('1: riga sotto la tariffa: ' + gruppi.riga);
      else righe.push('   Soglie e tariffe: "' + gruppi.riga.replace(/\s+/g, ' ') + '"');
      if (con94 && prezziS() !== '6.50/7.20/8.10') KO('1: voce di servizio di partenza ' + prezziS());
      await t.page.evaluate(() => ge('si-regole-card').scrollIntoView());
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-regole-85.png'), fullPage: false });
      // resa da 85 a 75: conti subito, prima di salvare
      await scriviRegola(t, 'resa_lavoro_perc', '75');
      const conti1 = await testoConti(t);
      if (!/25,00 €\/ora/.test(conti1) || !/30,00 €\/ora/.test(conti1) || con94 && !/7,30/.test(conti1)) KO('1: conti con la resa 75: ' + conti1);
      else righe.push('   resa scritta 75 (non ancora salvata): "' + conti1.slice(0, 300) + '"');
      if (regola('resa_lavoro_perc') !== '85') KO('1: la resa è cambiata prima del salvataggio');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-regole-75.png'), fullPage: false });
      const msg = await salvaRegole(t);
      const dopo = { resa: regola('resa_lavoro_perc'), tariffa: psql('select tariffa_oraria_standard::text from public.impostazioni where id = 1'),
        storico: psql(`select count(*) from public.regole_storico where chiave = 'resa_lavoro_perc' and valore_prima = 85 and valore_dopo = 75 and nota = '${MOTIVO}'`),
        orario: psql('select public.costo_orario_regole(1, false)::text') };
      if (!/1 regola salvata ✓/.test(msg) || dopo.resa !== '75' || dopo.storico !== '1' || dopo.tariffa !== tariffaPrima || Number(dopo.orario) !== 25) KO('1: salvataggio della resa 75: ' + msg + ' ' + JSON.stringify(dopo));
      else righe.push('   💾 Salva regole: "' + msg + '"; database resa 75, registro con il motivo, costo orario 25, tariffa ancora ' + dopo.tariffa);
      if (con94) {
        if (!/fasce dei prodotti accesi ricalcolate/.test(msg) || prezziS() !== '7.30/8.10/9.20') KO('1: fasce dopo la resa 75: ' + prezziS() + ' ' + msg);
        else righe.push('   voce di servizio con la fascia attiva ricalcolata da sola: ' + prezziS());
      }
      const tl = await t.page.evaluate(async () => ({ t: await leggiTariffaOraria(), r: rigaManodopera(2, await leggiTariffaOraria()).prezzo_unitario }));
      if (Number(tl.t) !== Number(tariffaPrima) || Number(tl.r) !== Number(tariffaPrima)) KO('1: bozze di fattura: ' + JSON.stringify(tl));
      else righe.push('   bozze di fattura: manodopera ancora a ' + tl.r + ' €/ora');
      // aggancio F16.38: prova finta che rifiuta una resa sotto il 70% (con sql/116 la
      // prova vera c'è già: la prova la fa test/prova-29-uscita.spec.js)
      const con116 = psql("select count(*) from public.regole where chiave = 'margine_prova_uscita'") === '1';
      if (con116) righe.push('   aggancio F16.38: c\'è la prova vera (sql/116), la prova finta si salta');
      else {
      psql(`create function public.prova_margine_uscita() returns void language plpgsql security definer set search_path to '' as $f$
            begin if (select valore from public.regole where chiave = 'resa_lavoro_perc') < 70 then
              raise exception 'Prova del 29%%: con questa resa un''uscita resta sotto il minimo' using errcode = '22023'; end if; end $f$;
            grant execute on function public.prova_margine_uscita() to authenticated`);
      finta = true;
      await apriRegole(t);
      await scriviRegola(t, 'resa_lavoro_perc', '65');
      const msgNo = await salvaRegole(t);
      if (!/Prova del 29%/.test(msgNo) || !/err/.test(msgNo) || regola('resa_lavoro_perc') !== '75') KO('1: aggancio F16.38: ' + msgNo + ' resa ' + regola('resa_lavoro_perc'));
      else righe.push('   aggancio F16.38 (prova finta del 29%): resa 65 rifiutata "' + msgNo + '", nel database ancora 75');
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-prova29-rifiuta.png'), fullPage: false });
      psql('drop function public.prova_margine_uscita()'); finta = false;
      }
      // ↺ rimette 85
      await apriRegole(t);
      await t.page.evaluate(() => ripristinaRegolaCampo('resa_lavoro_perc'));
      await t.page.evaluate(() => ge('reg-resa_lavoro_perc').dispatchEvent(new Event('input', { bubbles: true })));
      const msg85 = await salvaRegole(t);
      if (regola('resa_lavoro_perc') !== '85' || con94 && prezziS() !== '6.50/7.20/8.10') KO('1: ritorno a 85: ' + msg85 + ' ' + regola('resa_lavoro_perc') + ' ' + (con94 ? prezziS() : ''));
      else righe.push('   ↺ 85 e salva: resa 85' + (con94 ? ', fasce tornate ' + prezziS() : ''));
      const conti2 = await testoConti(t);
      if (!/22,06 €\/ora/.test(conti2)) KO('1: conti dopo il ritorno: ' + conti2);
    }
    if (t.stato.erroriJs.length) KO('errori JavaScript del titolare: ' + t.stato.erroriJs.join(' | '));
    const reteT = t.stato.rete.filter(x => !(x.status === 400 && /salva_regola/.test(x.dove) && /Prova del 29/.test(x.msg)));
    if (reteT.length) KO('richieste in errore del titolare: ' + JSON.stringify(reteT.slice(0, 5)));
    await chiudi(t);

    // ── 2. ruoli non ammessi: Acquisti (390 px) e rappresentante ─────────
    for (const [u, nome, largo] of [[com, 'Acquisti', 390], [rap, 'rappresentante', 1280]]) {
      const s = await apriSito(browser, url); sessioni.push(s);
      await s.page.setViewport({ width: largo, height: 844 });
      await login(s, u);
      const r = await s.page.evaluate(async () => {
        const a = await db.rpc('salva_regola', { p_chiave: 'resa_lavoro_perc', p_valore: 50, p_nota: 'tentativo' });
        const b = await db.from('regole').update({ valore: 1 }).eq('chiave', 'costo_operaio_giorno').select('chiave');
        const c = await db.rpc('costo_orario_regole', { p_tecnici: 1, p_con_mezzo: true });
        return { salva: a.error && (a.error.code + ' ' + a.error.message), update: b.error ? b.error.code : (b.data || []).length,
          orario: c.error ? c.error.code : c.data, conti: !!(ge('si-regole-conti') && ge('si-regole-conti').innerHTML) };
      });
      const att = SENZA_SQL ? true : Number(r.orario) === 26.4706;
      if (!/42501/.test(r.salva || '') || !(r.update === '42501' || r.update === 0) || r.conti || !att) KO('2: ' + nome + ' da console: ' + JSON.stringify(r));
      else righe.push('2. ' + nome + ' (' + largo + ' px) da console: salva_regola rifiutata (' + r.salva + '), update delle regole ' + (r.update === 0 ? '0 righe' : 'rifiutato ' + r.update) + (SENZA_SQL ? '' : ', costo orario letto ' + r.orario) + ', nessun riquadro dei conti');
      if (regola('costo_operaio_giorno') !== '150' || (con94 || con96) && regola('resa_lavoro_perc') !== '85') KO('2: ' + nome + ' ha cambiato le regole');
      if (s.stato.erroriJs.length) KO('errori JavaScript di ' + nome + ': ' + s.stato.erroriJs.join(' | '));
      const rete = s.stato.rete.filter(x => !/salva_regola|\/regole|costo_orario_regole/.test(x.dove));
      if (rete.length) KO('richieste in errore di ' + nome + ': ' + JSON.stringify(rete.slice(0, 5)));
      if (largo === 390) await s.page.screenshot({ path: path.join(CARTELLA_OUT, '2-acquisti-390.png'), fullPage: false });
      await chiudi(s);
    }
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      if (finta) psql('drop function if exists public.prova_margine_uscita()');
      if (con94) psql(`delete from public.prodotti_catalogo where codice = '${COD_S}'`);
      if (resaPrima !== null && regola('resa_lavoro_perc') !== resaPrima) psql(`update public.regole set valore = ${resaPrima} where chiave = 'resa_lavoro_perc'`);
      if (con96) psql(`delete from public.regole_storico where nota = '${MOTIVO}'`);
      righe.push('pulizia: prodotto di prova tolto, resa ' + (resaPrima === null ? '(nessuna regola)' : regola('resa_lavoro_perc')) + ', tariffa ' + psql('select tariffa_oraria_standard::text from public.impostazioni where id = 1'));
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/96)' : ' (con sql/96' + (con94 ? ' e sql/94)' : ', senza sql/94)')));
})();
