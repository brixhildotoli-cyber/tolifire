#!/usr/bin/env node
// [Interfaccia] richiesta di Erika del 10/12: scheda di rilievo della
// COMPARTIMENTAZIONE (js/151 sopra il motore delle schede di js/56; database
// sql/312). Chrome headless con puppeteer-core, SOLO DATABASE LOCALE e su una
// COPIA (SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>;
// con il database postgres il test non parte). js/151 non è ancora in
// index.html: il server della prova lo aggiunge prima di js/19-init.js
// (con ?senza151=1 la pagina com'è).
// Con sql/312 nella copia:
//  1. scheda della forma di prima (rei + 120, stesso documento come fonte,
//     cavi × 6, foro «300 × 200», posizione scritta) migrata come l'UPDATE di
//     sql/312; l'ingegnere la apre: zona, classe «REI 120», 1 riga, numero 6 in
//     sola lettura, fonte con riferimento e data.
//  2. zona composta mentre si scrive; solaio → lato «—».
//  3. righe: mm/cm, «+ Aggiungi», «🗑️ Togli», numero contato da solo.
//  4. numero non valido in una riga: niente salvataggio.
//  5. fonte della classe: riferimento, data, avviso giallo sopra i 5 anni.
//  6. salvataggio e trigger del numero (anche da console), copia_prima_312.
//  7. a valle: frasi delle righe (con e senza chiave), etichette, fonte.
//  8. fonte del rilievo in cima alla scheda: data e dettaglio, data futura.
//  9. titolare: finestra del progetto (js/17) con data e dettaglio.
// 10. 390 px: scheda nuova, tutto dentro lo schermo, «Da definire».
// Con COMP_SENZA_SQL=1 (dopo il ROLLBACK di sql/312): la scheda con e senza
// js/151 è identica (HTML e dati salvati), finestra del progetto come prima.
// Alla fine i dati di prova si tolgono.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=<copia> node scheda-compartimentazione.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-scheda-compartimentazione');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA COMP 312';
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
      // js/151 non è ancora in index.html (lo aggiunge Erika): con ?senza151=1
      // la pagina com'è, altrimenti lo script si aggiunge prima di js/19-init.js
      if (p === '/index.html') {
        let html = fs.readFileSync(file, 'utf8');
        const senza = new URL(req.url, 'http://x').searchParams.get('senza151') === '1';
        if (!senza && !/js\/151-scheda-compartimentazione\.js/.test(html)) {
          html = html.replace(/(<script[^>]*src="js\/19-init\.js[^"]*"><\/script>)/, '<script defer src="js/151-scheda-compartimentazione.js"></script>\n$1');
          if (!/js\/151-scheda-compartimentazione\.js/.test(html)) { res.end('js/19-init.js non trovato in index.html'); return; }
        }
        return res.end(html);
      }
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
    // Link firmato aperto (Apri / Scarica): il file c'è solo se è stato caricato in questa prova
    if (metodo === 'GET' && m && m[1] === 'sign') {
      if (!stato.caricamenti.includes(m[2])) return json(400, { statusCode: '404', error: 'not_found', message: 'Object not found: ' + m[2] });
      stato.aperti.push(m[2]);
      return { status: 200, headers: Object.assign({ 'content-type': 'application/octet-stream' }, CORS), body: 'contenuto di prova' };
    }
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
    // Prova «File non leggibili da qui»: la lettura degli allegati risponde 403 (voluto, non conta come errore)
    if (stato.bloccaAllegati && req.method() === 'GET' && url.pathname === '/rest/v1/progetti_tecnici_allegati') {
      stato.allegatiBloccati++;
      return req.respond(json(403, { code: '42501', message: 'permission denied for table progetti_tecnici_allegati (prova)' }));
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

async function apriSito(browser, url) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], aperti: [], agitoCome: 0, agitoComeValori: new Set(), bloccaAllegati: false, allegatiBloccati: 0 };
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
// fattura di prova emessa nel passato: trigger delle fatture spenti solo per quell'istruzione (supabase_admin)
function psqlAdmin(sql) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}


async function chiudi(s) { if (s.chiuso) return; s.chiuso = true; try { await s.contesto.close(); } catch (e) { /* già chiuso */ } }

// ── Prova: scheda compartimentazione (sql/312, js/151) ─────────────────
const DB_NOME = CONF.SMOKE_DB_NAME || 'postgres';
if (DB_NOME === 'postgres') fermati('serve una COPIA del database di prova (SMOKE_DB_NAME=<copia>), mai il database postgres');
const SENZA_SQL = CONF.COMP_SENZA_SQL === '1';
const SUFFISSO = String(Date.now()).slice(-6);
const q = x => "'" + String(x).replace(/'/g, "''") + "'";
const NOME = x => ETICHETTA + ' ' + x + ' ' + SUFFISSO;
const RPC_312 = '/rpc/scheda_compartimentazione_attiva';

async function registraToast(s) {
  await s.page.evaluate(() => {
    window.__toast = [];
    const prima = toast;
    toast = function(m, t) { window.__toast.push(String(t || '') + ':' + String(m)); return prima.apply(this, arguments); };
  });
}
async function prendiToast(s) { return s.page.evaluate(() => { const x = (window.__toast || []).slice(); if (window.__toast) window.__toast.length = 0; return x; }); }
// Scrive come una persona: svuota, scrive, poi esce dal campo (change)
async function scrivi(s, id, testo) {
  await s.page.evaluate(id => { const el = document.getElementById(id); el.value = ''; el.focus(); }, id);
  if (testo !== '') await s.page.type('#' + id, String(testo));
  await s.page.evaluate(id => { const el = document.getElementById(id); el.dispatchEvent(new Event('change', { bubbles: true })); el.blur(); }, id);
  await attendi(80);
}
async function scegli(s, id, valore) {
  await s.page.select('#' + id, valore);
  await attendi(80);
}
async function data(s, id, iso) {
  await s.page.evaluate((id, iso) => { const el = document.getElementById(id); el.value = iso; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, id, iso);
  await attendiQuiete(s.stato, 300);
}
async function premi(s, sel, attesa) {
  const ok = await s.page.evaluate(sel => { const b = document.querySelector(sel); if (!b) return false; b.click(); return true; }, sel);
  if (!ok) throw new Error('bottone non trovato: ' + sel);
  await attendiQuiete(s.stato, attesa || 600);
}
function controllaErrori(s, chi, KO, ammessi) {
  const rete = s.stato.rete.filter(x => !(ammessi || []).some(a => x.dove === a.dove && x.status === a.status));
  if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | '));
  if (s.stato.console.length) KO('errori in console (' + chi + '): ' + s.stato.console.slice(0, 5).join(' | '));
  if (rete.length) KO('richieste in errore (' + chi + '): ' + JSON.stringify(rete.slice(0, 5)));
}
const uguali = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const schedaDb = (p, n) => JSON.parse(psql(`select coalesce((select row_to_json(x)::text from (select dati${SENZA_SQL ? '' : ', copia_prima_312'} from public.progetti_tecnici_schede where progetto_tecnico_id = ${q(p)} and famiglia = 'compartimentazione' and numero = ${n}) x), 'null')`));
async function apriScheda(s, p, n) {
  await s.page.evaluate(async (p, n) => { await apriSchedaMotore(p, 'compartimentazione', n); }, p, n);
  await s.page.waitForFunction(() => document.getElementById('msm-motore') && document.getElementById('msm-campi'), { timeout: 15000 });
  await attendiQuiete(s.stato, 500);
}
async function chiudiScheda(s) {
  await s.page.evaluate(() => { if (typeof schedaRilievoAperta !== 'undefined' && schedaRilievoAperta) schedaRilievoAperta.modificata = false; if (document.getElementById('msm-motore')) chiudiSchedaMotore(); });
  await attendiQuiete(s.stato, 500);
}
async function salva(s) {
  await premi(s, '#msm-salva', 1500);
  return prendiToast(s);
}
const statoScheda = s => s.page.evaluate(() => {
  const campo = k => document.querySelector('#msm-campi [data-campo-motore="' + k + '"]');
  const righe = Array.from(document.querySelectorAll('#msm-att-righe .msm-att-riga'));
  const num = document.getElementById('msm-c-numero_attraversamenti');
  const classe = document.getElementById('msm-c-classe');
  return {
    zona: !!document.getElementById('msm-zona'),
    zonaCampi: document.querySelectorAll('#msm-zona [data-campo-motore]').length,
    frase: (document.getElementById('msm-zona-frase') || {}).textContent || '',
    minuti: !!campo('minuti'), vecchi: ['tipo_attraversamento', 'dimensioni_foro', 'posizione'].filter(k => campo(k)),
    classe: classe ? classe.value : null,
    classeOpzioni: classe ? Array.from(classe.options).map(o => o.value) : [],
    righe: righe.length,
    numero: num ? num.value : null, numeroSolaLettura: num ? num.readOnly : null,
    fonteRif: !!document.getElementById('msm-frif-classe'), fonteData: !!document.getElementById('msm-fdata-classe'),
    avvisoData: (() => { const a = document.getElementById('msm-fdata-avviso-classe'); return a && a.style.display !== 'none' ? a.textContent : ''; })(),
    fonteStato: (document.getElementById('msm-fonte-classe') || {}).innerText || '',
    rilievoDett: !!document.getElementById('msm-fonte-rilievo-dett'),
    moduloPrima: (() => { const b = document.getElementById('msm-modulo-prima'); return !!(b && b.offsetParent); })()
  };
});
// Dentro lo schermo (telefono)
const misure = s => s.page.evaluate(() => {
  const W = innerWidth;
  const R = e => e.getBoundingClientRect();
  const dentro = e => { const r = R(e); return r.width === 0 || (r.left >= -0.5 && r.right <= W + 0.5); };
  const el = Array.from(document.querySelectorAll('#msm-zona, #msm-zona input, #msm-zona select, #msm-att-righe .msm-att-riga, #msm-att-righe input, #msm-att-righe select, #msm-att-righe button, #msm-att-aggiungi, #msm-fonte-classe input, #msm-fonte-classe select'));
  const fuori = el.filter(e => !dentro(e)).map(e => (e.id || e.className) + ':' + Math.round(R(e).left) + '-' + Math.round(R(e).right));
  const mb = document.getElementById('mrt-content').closest('.mb') || document.getElementById('mrt-content');
  return { quanti: el.length, fuori, scorreInLargo: mb.scrollWidth > mb.clientWidth + 1, paginaInLargo: document.documentElement.scrollWidth > W + 1, schermo: W };
});

// Scheda della forma di prima (com'era in produzione prima di sql/312)
function datiVecchi(allegato) {
  return {
    tipo_richiesta: 'definitiva', tipo_intervento: 'sigillatura_attraversamenti',
    classe: 'rei', minuti: '120', numero_attraversamenti: 6, tipo_attraversamento: 'cavi',
    dimensioni_foro: '300 × 200', posizione: 'piano terra, corridoio B', materiale_supporto: 'laterizio',
    fonti_normative: {
      classe: { fonte: 'documento_cliente', valore: 'rei', allegato_id: allegato },
      minuti: { fonte: 'documento_cliente', valore: '120', allegato_id: allegato }
    }
  };
}

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  const fallimenti = [], righe = [], osservazioni = [];
  const KO = m => fallimenti.push(m);
  const con312 = psql(`select to_regprocedure('public.scheda_compartimentazione_attiva()') is not null`) === 't';
  if (SENZA_SQL && con312) fermati('COMP_SENZA_SQL=1 ma sql/312 è eseguito nella copia: prima il ROLLBACK');
  if (!SENZA_SQL && !con312) fermati('sql/312 non eseguito nella copia (o COMP_SENZA_SQL=1)');
  const srv = await avviaSito();
  const base = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo,capo_rappresentanti&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r && !u.capo_rappresentanti).sort((x, y) => String(x.nome).localeCompare(String(y.nome)))[0];
  const ing = primo('ingegnere'), rap = primo('rappresentante'), tit = primo('titolare');
  if (!ing || !rap || !tit) fermati('servono ingegnere, rappresentante e titolare attivi');

  // Dati di prova: cliente, progetto in verifica tecnica con un file e la scheda della forma di prima
  const cli = psql(`insert into public.clienti (ragione_sociale, rappresentante_id, stato, referente_nome, referente_telefono) values (${q(NOME('cliente'))}, ${q(rap.id)}, 'attivo', 'Mario Prova', '050 123456') returning id`).split('\n')[0];
  psql(`insert into public.sedi_cliente (cliente_id, tipo, via, citta) values (${q(cli)}, 'operativa', 'Via delle Prove 1', 'Pisa')`);
  const P = psql(`insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato, fonte_rilievo)
    values (${q(cli)}, ${q(rap.id)}, ${q(NOME('progetto'))}, 'Adeguamento completo', 'Sigillatura attraversamenti al piano terra.', 'in_verifica_tecnica', 'documenti_cliente') returning id`).split('\n')[0];
  const ALL = psql(`insert into public.progetti_tecnici_allegati (progetto_id, nome_file, storage_path, mime_type, dimensione, caricato_da)
    values (${q(P)}, 'progetto_vvf.pdf', ${q(rap.id + '/' + P + '/1700000000000_progetto_vvf.pdf')}, 'application/pdf', 1234, ${q(rap.id)}) returning id`).split('\n')[0];
  psqlAdmin(`insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati, stato) values (${q(P)}, 'compartimentazione', 1, ${q(JSON.stringify(datiVecchi(ALL)))}::jsonb, 'bozza')`);
  if (!SENZA_SQL) {
    // Come l'UPDATE di sql/312 (editor SQL): copia di prima e forma nuova
    psqlAdmin(`update public.progetti_tecnici_schede set copia_prima_312 = jsonb_build_object('dati', dati, 'dati_commerciali', dati_commerciali),
      dati = public.compartimentazione_312_migra(dati, true) where progetto_tecnico_id = ${q(P)} and famiglia = 'compartimentazione'`);
  }
  const prima = schedaDb(P, 1);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    if (SENZA_SQL) {
      // ════ Senza sql/312: il sito resta com'era ═════════════════════════
      const AMMESSI = [{ dove: RPC_312, status: 404 }];
      const html = {}, dati = {};
      for (const senza of [true, false]) {
        const s = await apriSito(browser, base + (senza ? '?senza151=1' : '')); sessioni.push(s);
        await login(s, ing);
        await registraToast(s);
        const tag = senza ? 'senza js/151' : 'con js/151';
        const caricato = await s.page.evaluate(() => typeof sistemaSchedaCompartimentazione === 'function');
        if (caricato === senza) KO('senza sql/312: js/151 ' + (caricato ? 'caricato' : 'non caricato') + ' (' + tag + ')');
        await apriScheda(s, P, 1);
        const st = await statoScheda(s);
        html[tag] = await s.page.evaluate(() => document.getElementById('msm-motore').innerHTML);
        if (st.zona || st.righe || !st.minuti || st.vecchi.length !== 3 || st.fonteRif || st.rilievoDett || !st.moduloPrima) KO('senza sql/312 (' + tag + '): scheda cambiata ' + JSON.stringify(st));
        await scrivi(s, 'msm-c-dimensioni_foro', '120');
        const t = await salva(s);
        if (!t.some(x => /salvata/i.test(x))) KO('senza sql/312 (' + tag + '): salvataggio ' + JSON.stringify(t));
        dati[tag] = schedaDb(P, 1).dati;
        psqlAdmin(`update public.progetti_tecnici_schede set dati = ${q(JSON.stringify(prima.dati))}::jsonb where progetto_tecnico_id = ${q(P)} and famiglia = 'compartimentazione' and numero = 1`);
        await chiudiScheda(s);
        // Finestra del progetto (js/17): niente data e dettaglio della fonte del rilievo
        const prog = await rest('/progetti_tecnici?select=*&id=eq.' + P, tokenServizio());
        const fin = await s.page.evaluate(async p => { progettiClienteDati = [p]; await modificaProgetto(p.id); const r = { dett: !!document.getElementById('mp-fonte-rilievo-dett'), box: document.getElementById('mp-fonte-rilievo-box').style.display }; closeM('m-progetto'); return r; }, prog[0]);
        if (fin.dett || fin.box === 'none') KO('senza sql/312 (' + tag + '): finestra del progetto ' + JSON.stringify(fin));
        const rpc = s.stato.rete.filter(x => x.dove === RPC_312).length;
        if (!senza && !rpc) osservazioni.push('con js/151 senza sql/312 la RPC non è stata chiesta');
        controllaErrori(s, 'senza sql/312, ' + tag, KO, AMMESSI);
        await chiudi(s);
      }
      if (html['senza js/151'] !== html['con js/151']) {
        const a = html['senza js/151'], b = html['con js/151'];
        let i = 0; while (i < a.length && a[i] === b[i]) i++;
        KO('senza sql/312: la scheda con js/151 non è identica (prima differenza al carattere ' + i + ': «' + a.slice(i, i + 80) + '» / «' + b.slice(i, i + 80) + '»)');
      } else righe.push('1. senza sql/312 (dopo il ROLLBACK): scheda di compartimentazione con e senza js/151 IDENTICA (HTML di #msm-motore, ' + html['con js/151'].length + ' caratteri: classe e minuti, tipo, dimensioni del foro, posizione come prima)');
      if (!uguali(dati['senza js/151'], dati['con js/151'])) KO('senza sql/312: dati salvati diversi ' + JSON.stringify(dati));
      else righe.push('   dati salvati identici con e senza js/151; finestra del progetto senza data e dettaglio della fonte; unica richiesta in più: la RPC scheda_compartimentazione_attiva (404, attesa)');
    } else {
      // ════ Con sql/312: ingegnere a 1280 px ═════════════════════════════
      const s = await apriSito(browser, base); sessioni.push(s);
      await s.page.setViewport({ width: 1280, height: 900 });
      await login(s, ing);
      await registraToast(s);
      let tag = 'ingegnere (1280 px)';

      // 1. Scheda migrata
      const m = prima.dati;
      const r0 = (m.attraversamenti || [])[0] || {};
      const fc = (m.fonti_normative || {}).classe || {};
      if (m.classe !== 'rei_120' || 'minuti' in m || 'tipo_attraversamento' in m || 'dimensioni_foro' in m || 'posizione' in m ||
          r0.tipo !== 'cavi' || r0.quanti !== 6 || r0.misura_testo !== '300 × 200' || r0.come_sopra !== false || r0.nota !== 'piano terra, corridoio B' ||
          fc.valore !== 'rei_120' || !fc.prima_312 || (m.fonti_normative || {}).minuti || !prima.copia_prima_312 || prima.copia_prima_312.dati.minuti !== '120') {
        KO('1 migrazione: dati ' + JSON.stringify(prima));
      } else righe.push('1. migrazione (come sql/312): rei + 120 → «rei_120», fonte unita (stesso documento: valore aggiornato, prima_312), prima riga «cavi × 6, 300 × 200 (testo), nota: piano terra, corridoio B», copia_prima_312 con i dati di prima');
      await apriScheda(s, P, 1);
      let st = await statoScheda(s);
      const OPZ = ['', 'ei_30', 'ei_60', 'ei_90', 'ei_120', 'ei_180', 'rei_30', 'rei_60', 'rei_90', 'rei_120', 'rei_180', 'da_definire'];
      if (!st.zona || st.zonaCampi !== 4 || st.minuti || st.vecchi.length || st.classe !== 'rei_120' || !uguali(st.classeOpzioni, OPZ) ||
          st.righe !== 1 || st.numero !== '6' || !st.numeroSolaLettura || !st.fonteRif || !st.fonteData || !/Fonte indicata/.test(st.fonteStato) || st.moduloPrima) {
        KO('1 ' + tag + ': scheda migrata ' + JSON.stringify(st));
      } else righe.push('   ' + tag + ': la scheda migrata si apre: riquadro «📍 Zona di lavorazione» (4 campi), niente minuti/tipo/foro/posizione, classe «REI 120» (menu di 11: EI e REI 30-180, Da definire), 1 riga, numero 6 in sola lettura, fonte ✓ con riferimento e data; «👁 Modulo di prima» nascosto (avrebbe campi vuoti)');
      const riga1 = await s.page.evaluate(() => ({ tipo: v('att-0-tipo'), quanti: v('att-0-quanti'), nota: v('att-0-nota'), testo: (document.getElementById('att-0-misura-nota') || {}).textContent || '', comeSopra: document.getElementById('att-0-come-sopra').checked, zona: document.getElementById('att-0-zona').style.display }));
      if (riga1.tipo !== 'cavi' || riga1.quanti !== '6' || !/300 × 200/.test(riga1.testo) || riga1.comeSopra || riga1.zona === 'none' || riga1.nota !== 'piano terra, corridoio B') KO('1 ' + tag + ': riga migrata ' + JSON.stringify(riga1));

      // 2. Zona composta
      await scrivi(s, 'msm-c-zona_piano', 'primo');
      await scrivi(s, 'msm-c-zona_locale', 'corridoio E');
      await scegli(s, 'msm-c-zona_elemento', 'parete');
      await scegli(s, 'msm-c-zona_orientamento', 'nord_est');
      st = await statoScheda(s);
      if (st.frase !== '📍 Parete nord-est, corridoio E, piano primo') KO('2 ' + tag + ': frase della zona «' + st.frase + '»');
      await scegli(s, 'msm-c-zona_orientamento', '');
      await scegli(s, 'msm-c-zona_elemento', 'solaio');
      const solaio = await s.page.evaluate(() => [v('msm-c-zona_orientamento'), document.getElementById('msm-zona-frase').textContent]);
      if (solaio[0] !== 'nessuno' || solaio[1] !== '📍 Solaio, corridoio E, piano primo') KO('2 ' + tag + ': solaio ' + JSON.stringify(solaio));
      await scegli(s, 'msm-c-zona_elemento', 'parete');
      await scegli(s, 'msm-c-zona_orientamento', 'nord_est');
      if (!fallimenti.some(x => x.startsWith('2 '))) righe.push('2. zona composta mentre si scrive: «Parete nord-est, corridoio E, piano primo»; con «Solaio» il lato vuoto diventa «—» («Solaio, corridoio E, piano primo»)');

      // 3. Righe: cm sulla prima, + 2 righe, togli la terza
      await scegli(s, 'att-0-unita', 'cm');
      await scrivi(s, 'att-0-base', '30');
      await scrivi(s, 'att-0-altezza', '20');
      await premi(s, '#msm-att-aggiungi', 300);
      await scegli(s, 'att-1-tipo', 'tubazioni_plastiche');
      await scrivi(s, 'att-1-quanti', '4');
      await scrivi(s, 'att-1-diametro', '110');
      await premi(s, '#msm-att-aggiungi', 300);
      await scegli(s, 'att-2-tipo', 'canaline');
      await scrivi(s, 'att-2-quanti', '3');
      await s.page.evaluate(() => { document.getElementById('att-2-come-sopra').click(); });
      await scrivi(s, 'att-2-piano', 'secondo');
      st = await statoScheda(s);
      const vista = await s.page.evaluate(() => ({ mm: document.getElementById('att-0-mm').style.display, cm: document.getElementById('att-0-cm').style.display, zona2: document.getElementById('att-2-zona').style.display }));
      if (st.righe !== 3 || st.numero !== '13' || vista.mm !== 'none' || vista.cm !== '' || vista.zona2 !== '') KO('3 ' + tag + ': 3 righe ' + JSON.stringify({ st, vista }));
      await premi(s, '#att-2-togli', 300);
      st = await statoScheda(s);
      const dopoTogli = await s.page.evaluate(() => ({ tipo1: v('att-1-tipo'), d1: v('att-1-diametro'), b0: v('att-0-base'), cs1: document.getElementById('att-1-come-sopra').checked }));
      if (st.righe !== 2 || st.numero !== '10' || dopoTogli.tipo1 !== 'tubazioni_plastiche' || dopoTogli.d1 !== '110' || dopoTogli.b0 !== '30' || !dopoTogli.cs1) KO('3 ' + tag + ': dopo «Togli» ' + JSON.stringify({ st, dopoTogli }));
      else righe.push('3. righe: prima riga in cm (30 × 20), «+ Aggiungi» due volte (tubazioni plastiche × 4 Ø 110 mm come sopra; canaline × 3 al piano secondo), numero 13; «🗑️ Togli» la terza → 2 righe, numero 10, le altre intatte');

      // 4. Numero non valido: niente salvataggio
      await scrivi(s, 'att-1-quanti', 'tre');
      const t4 = await salva(s);
      const intatta = uguali(schedaDb(P, 1).dati, prima.dati);
      if (!t4.some(x => /^err:Attraversamento 2, quanti/.test(x)) || !intatta) KO('4 ' + tag + ': quanti «tre» ' + JSON.stringify(t4) + ' intatta ' + intatta);
      else righe.push('4. «tre» nei quanti della riga 2: «' + t4.find(x => /Attraversamento 2/.test(x)).slice(4) + '», scheda non salvata');
      await scrivi(s, 'att-1-quanti', '4');

      // 5. Fonte della classe
      // 5a. classe cambiata (fonte non toccata): riferimento e data bloccati finché la fonte non si conferma
      await scegli(s, 'msm-c-classe', 'ei_90');
      const bloccati = await s.page.evaluate(() => ({ rif: document.getElementById('msm-frif-classe').disabled, data: document.getElementById('msm-fdata-classe').disabled, stato: document.getElementById('msm-fonte-classe').innerText }));
      await scegli(s, 'msm-c-classe', 'rei_120');
      if (!bloccati.rif || !bloccati.data || !/cambiato dopo la fonte/.test(bloccati.stato)) KO('5 ' + tag + ': classe cambiata, riferimento e data non bloccati ' + JSON.stringify(bloccati));
      else righe.push('5. fonte della classe non toccata, classe cambiata in «EI 90»: «il dato è cambiato dopo la fonte», riferimento e data bloccati finché non si conferma; tornata «REI 120»');

      // 5b. riferimento e data (avviso giallo sopra i 5 anni)
      await scrivi(s, 'msm-frif-classe', 'Tav. 3 rev. B');
      await data(s, 'msm-fdata-classe', '2015-03-01');
      st = await statoScheda(s);
      if (!/più di 5 anni/.test(st.avvisoData)) KO('5 ' + tag + ': nessun avviso per il documento del 2015 ' + JSON.stringify(st.avvisoData));
      const avvisoVecchio = st.avvisoData;
      await data(s, 'msm-fdata-classe', '2024-01-10');
      st = await statoScheda(s);
      if (st.avvisoData) KO('5 ' + tag + ': avviso con un documento del 2024 «' + st.avvisoData + '»');
      await data(s, 'msm-fdata-classe', '2015-03-01');
      if (!fallimenti.some(x => x.startsWith('5 '))) righe.push('   riferimento «Tav. 3 rev. B»; data 01/03/2015 → avviso giallo «' + avvisoVecchio.trim() + '» (non blocca); 10/01/2024 → nessun avviso');

      // 6. Salvataggio
      const t6 = await salva(s);
      const dopo = schedaDb(P, 1);
      const d = dopo.dati;
      const att = d.attraversamenti || [];
      const f6 = (d.fonti_normative || {}).classe || {};
      const attese = [
        { tipo: 'cavi', unita: 'cm', quanti: 6, base: 30, altezza: 20, come_sopra: false, nota: 'piano terra, corridoio B' },
        { tipo: 'tubazioni_plastiche', unita: 'mm', quanti: 4, diametro: 110, come_sopra: true }
      ];
      const ordina = o => Object.keys(o).sort().reduce((x, k) => (x[k] = o[k], x), {});
      if (!t6.some(x => /salvata/i.test(x)) || !uguali(att.map(ordina), attese.map(ordina)) || d.numero_attraversamenti !== 10 ||
          d.zona_piano !== 'primo' || d.zona_locale !== 'corridoio E' || d.zona_elemento !== 'parete' || d.zona_orientamento !== 'nord_est' ||
          d.classe !== 'rei_120' || 'minuti' in d || f6.riferimento !== 'Tav. 3 rev. B' || f6.data_documento !== '2015-03-01' || f6.valore !== 'rei_120' ||
          f6.allegato_id !== ALL || !uguali(dopo.copia_prima_312, prima.copia_prima_312)) {
        KO('6 ' + tag + ': salvato ' + JSON.stringify({ t6, d, copia: !!dopo.copia_prima_312 }));
      } else righe.push('6. salvata: 2 righe come scritte (cm con base e altezza, la misura di testo tolta), numero_attraversamenti 10 (anche dal trigger), zona nei 4 campi, fonte con riferimento, data, file e valore «rei_120», copia_prima_312 invariata');
      // il database conta da solo anche da console
      const daConsole = await s.page.evaluate(async (p) => {
        const r = await db.from('progetti_tecnici_schede').select('id,dati').eq('progetto_tecnico_id', p).eq('famiglia', 'compartimentazione').eq('numero', 1).single();
        const dati = Object.assign({}, r.data.dati, { numero_attraversamenti: 99 });
        dati.attraversamenti = dati.attraversamenti.concat([{ tipo: 'misti', unita: 'mm', quanti: 5, come_sopra: true }]);
        const u = await db.from('progetti_tecnici_schede').update({ dati: dati, copia_prima_312: null }).eq('id', r.data.id).select('dati,copia_prima_312');
        return u.error ? { errore: u.error.message } : { numero: u.data[0].dati.numero_attraversamenti, copia: !!u.data[0].copia_prima_312 };
      }, P);
      if (daConsole.numero !== 15 || !daConsole.copia) KO('6 da console: numero e copia ' + JSON.stringify(daConsole));
      else righe.push('   da console (ingegnere): numero 99 e una riga in più → il database scrive 15; copia_prima_312 a null ignorata (resta)');
      psqlAdmin(`update public.progetti_tecnici_schede set dati = ${q(JSON.stringify(d))}::jsonb where progetto_tecnico_id = ${q(P)} and famiglia = 'compartimentazione' and numero = 1`);

      // 7. A valle: frasi delle righe, etichette dei menu, fonte con riferimento
      await chiudiScheda(s);
      const valle = await s.page.evaluate(async (p) => {
        const r = await db.from('progetti_tecnici_schede').select('*').eq('progetto_tecnico_id', p).eq('famiglia', 'compartimentazione').eq('numero', 1).single();
        const sc = r.data;
        return {
          righe: valoreSchedaTecnica(sc.dati.attraversamenti, 'attraversamenti', 'compartimentazione'),
          copiaAcquisti: valoreSchedaTecnica(sc.dati.attraversamenti),
          classe: valoreSchedaTecnica(sc.dati.classe, 'classe', 'compartimentazione'),
          orient: valoreSchedaTecnica(sc.dati.zona_orientamento, 'zona_orientamento', 'compartimentazione'),
          etichettaOrient: etichettaCampoTecnico('zona_orientamento', 'compartimentazione'),
          etichettaAtt: etichettaCampoTecnico('attraversamenti', 'compartimentazione'),
          fonte: htmlFonteDatoScheda(sc, 'classe').replace(/<[^>]+>/g, ''),
          pareti: valoreSchedaTecnica([{ unita: 'm²', larghezza: 4.5, altezza: 2.7 }], 'pareti_cartongesso', 'compartimentazione')
        };
      }, P);
      const RIGHE_TESTO = '1) Cavi × 6 · 30 × 20 cm · piano terra, corridoio B\n2) Tubazioni plastiche × 4 · Ø 110 mm · zona: come sopra';
      if (valle.righe !== RIGHE_TESTO || valle.copiaAcquisti !== RIGHE_TESTO || valle.classe !== 'REI 120' || valle.orient !== 'NE (nord-est)' ||
          valle.etichettaOrient !== 'Orientamento' || !/Rif\. Tav\. 3 rev\. B · documento del 01\/03\/2015/.test(valle.fonte) || !/più di 5 anni/.test(valle.fonte) || /\{/.test(valle.pareti)) {
        KO('7 a valle: ' + JSON.stringify(valle));
      } else righe.push('7. a valle (valoreSchedaTecnica di preventivo, PDF, scheda cantiere; senza chiave come la copia di Acquisti):\n      ' + valle.righe.replace(/\n/g, '\n      ') +
        '\n   classe «' + valle.classe + '», orientamento «' + valle.orient + '», fonte «' + valle.fonte.trim() + '»; pareti in cartongesso come prima');
      // Vista del progetto (rilievi tecnici del commerciale, js/17)
      const vistaProgetto = await s.page.evaluate(async (p) => {
        if (!document.getElementById('pd-schede-content')) return null;
        await renderSchedeProgettoCommerciale(p);
        return document.getElementById('pd-schede-content').innerText;
      }, P);
      if (vistaProgetto === null) osservazioni.push('7: #pd-schede-content non nella pagina, vista del progetto non provata');
      else if (!/1\) Cavi × 6 · 30 × 20 cm/.test(vistaProgetto) || /"quanti"/.test(vistaProgetto) || !/REI 120/.test(vistaProgetto)) KO('7 vista del progetto: ' + vistaProgetto.slice(0, 600));
      else righe.push('   vista dei rilievi tecnici del progetto (js/17): righe come frasi, «REI 120», nessun JSON');

      // 8. Fonte del rilievo nella scheda: data e dettaglio salvati subito
      await apriScheda(s, P, 1);
      const lab = await s.page.evaluate(() => Array.from(document.querySelectorAll('#msm-fonte-rilievo-dett label')).map(l => l.textContent.trim()));
      if (!uguali(lab, ['Data dei documenti', 'Quali documenti'])) KO('8 ' + tag + ': etichette della fonte del rilievo ' + JSON.stringify(lab));
      await data(s, 'msm-fonte-rilievo-data', '2019-05-02');
      await scrivi(s, 'msm-fonte-rilievo-dettaglio', 'planimetrie piano terra rev. 2');
      await attendiQuiete(s.stato, 600);
      let pr = psql(`select coalesce(fonte_rilievo_data::text,'') || '|' || coalesce(fonte_rilievo_dettaglio,'') from public.progetti_tecnici where id = ${q(P)}`);
      const avvisoRil = await s.page.evaluate(() => document.getElementById('msm-fonte-rilievo-avviso').textContent);
      if (pr !== '2019-05-02|planimetrie piano terra rev. 2' || !/più di 5 anni/.test(avvisoRil)) KO('8 ' + tag + ': fonte del rilievo ' + pr + ' avviso «' + avvisoRil + '»');
      else righe.push('8. fonte del rilievo in cima alla scheda: «Data dei documenti» 02/05/2019 e «Quali documenti» salvati subito, avviso giallo (più di 5 anni)');
      const futura = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
      await prendiToast(s);
      await data(s, 'msm-fonte-rilievo-data', futura);
      const t8 = await prendiToast(s);
      pr = psql(`select coalesce(fonte_rilievo_data::text,'') from public.progetti_tecnici where id = ${q(P)}`);
      const tornata = await s.page.evaluate(() => v('msm-fonte-rilievo-data'));
      if (pr !== '2019-05-02' || !t8.some(x => /futuro/.test(x)) || tornata !== '2019-05-02') KO('8 ' + tag + ': data futura ' + JSON.stringify({ pr, t8, tornata }));
      else righe.push('   data fra 10 giorni: rifiutata dal database («' + t8.find(x => /futuro/.test(x)).slice(4) + '»), il campo torna al 02/05/2019');
      // la richiesta rifiutata (400) è voluta
      s.stato.rete = s.stato.rete.filter(x => !(x.dove === '/progetti_tecnici' && x.status === 400 && /futuro|22023|data/i.test(x.msg)));
      await chiudiScheda(s);
      controllaErrori(s, tag, KO);
      await chiudi(s);

      // ════ Titolare: finestra del progetto (js/17) ═══════════════════════
      {
        const s2 = await apriSito(browser, base); sessioni.push(s2);
        await login(s2, tit);
        await registraToast(s2);
        tag = 'titolare (1280 px)';
        const prog = await rest('/progetti_tecnici?select=*&id=eq.' + P, tokenServizio());
        const fin = await s2.page.evaluate(async p => {
          progettiClienteDati = [p];
          await modificaProgetto(p.id);
          return { labels: Array.from(document.querySelectorAll('#mp-fonte-rilievo-dett label')).map(l => l.textContent.trim()), data: v('mp-fonte-rilievo-data'), dett: v('mp-fonte-rilievo-dettaglio') };
        }, prog[0]);
        if (!uguali(fin.labels, ['Data dei documenti', 'Quali documenti']) || fin.data !== '2019-05-02' || fin.dett !== 'planimetrie piano terra rev. 2') KO('9 ' + tag + ': finestra del progetto ' + JSON.stringify(fin));
        await scegli(s2, 'mp-fonte-rilievo', 'sopralluogo_toli');
        await s2.page.evaluate(() => document.getElementById('mp-fonte-rilievo').dispatchEvent(new Event('change', { bubbles: true })));
        await attendi(150);
        const lab2 = await s2.page.evaluate(() => Array.from(document.querySelectorAll('#mp-fonte-rilievo-dett label')).map(l => l.textContent.trim()));
        await data(s2, 'mp-fonte-rilievo-data', '2026-11-20');
        await scrivi(s2, 'mp-fonte-rilievo-dettaglio', 'Mario Rossi');
        await premi(s2, '#mp-salva', 2500);
        const t9 = await prendiToast(s2);
        const pr9 = psql(`select fonte_rilievo || '|' || coalesce(fonte_rilievo_data::text,'') || '|' || coalesce(fonte_rilievo_dettaglio,'') from public.progetti_tecnici where id = ${q(P)}`);
        const riga = await s2.page.evaluate(async id => { const r = await db.from('progetti_tecnici').select('*').eq('id', id).single(); return etichettaFonteRilievo(r.data.fonte_rilievo) + testoFonteRilievoDettaglio(r.data); }, P);
        if (!uguali(lab2, ['Data del sopralluogo', 'Chi l’ha fatto']) || pr9 !== 'sopralluogo_toli|2026-11-20|Mario Rossi' || riga !== 'Sopralluogo TOLI · Chi l’ha fatto: Mario Rossi · data del sopralluogo 20/11/2026') {
          KO('9 ' + tag + ': salvataggio del progetto ' + JSON.stringify({ lab2, pr9, t9, riga }));
        } else righe.push('9. ' + tag + ': finestra del progetto con «Data dei documenti» e «Quali documenti»; scelto «Sopralluogo TOLI» → «Data del sopralluogo» e «Chi l’ha fatto»; salvato con il progetto; nel dettaglio: «' + riga + '»');
        await s2.page.evaluate(() => { try { closeM('m-progetto'); } catch (e) { /* chiusa */ } });
        controllaErrori(s2, tag, KO);
        await chiudi(s2);
      }

      // ════ 390 px: scheda nuova (numero 2) ═══════════════════════════════
      {
        const s3 = await apriSito(browser, base); sessioni.push(s3);
        await s3.page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
        await login(s3, ing);
        await registraToast(s3);
        tag = 'ingegnere (390 px)';
        await apriScheda(s3, P, 1);
        await s3.page.evaluate(() => { const b = Array.from(document.querySelectorAll('#rsm-barra button, [id^="rsm-tab"]')).find(x => /Nuova scheda/.test(x.textContent)); if (b) b.click(); });
        await attendiQuiete(s3.stato, 1200);
        const nuova = await statoScheda(s3);
        const numeroNuova = await s3.page.evaluate(() => schedaRilievoAperta && schedaRilievoAperta.numero);
        if (numeroNuova !== 2 || !nuova.zona || nuova.righe !== 1 || nuova.numero !== '' || nuova.frase.indexOf('Compila') < 0) KO('10 ' + tag + ': scheda nuova ' + JSON.stringify({ numeroNuova, nuova }));
        await scegli(s3, 'msm-c-classe', 'da_definire');
        await scegli(s3, 'att-0-tipo', 'cavi');
        await scrivi(s3, 'att-0-quanti', '2');
        await premi(s3, '#msm-att-aggiungi', 300);
        await scegli(s3, 'att-1-unita', 'cm');
        await s3.page.evaluate(() => document.getElementById('att-1-unita').dispatchEvent(new Event('change', { bubbles: true })));
        await s3.page.evaluate(() => { document.getElementById('att-1-come-sopra').click(); });
        await attendi(200);
        const mi = await misure(s3);
        await s3.page.evaluate(() => document.getElementById('msm-att-righe').scrollIntoView({ block: 'start' }));
        await attendi(300);
        await s3.page.screenshot({ path: path.join(CARTELLA_OUT, 'attraversamenti-390px.png') });
        await s3.page.evaluate(() => document.getElementById('msm-zona').scrollIntoView({ block: 'start' }));
        await attendi(200);
        await s3.page.screenshot({ path: path.join(CARTELLA_OUT, 'zona-390px.png') });
        if (mi.fuori.length || mi.scorreInLargo || mi.paginaInLargo || mi.quanti < 20) KO('10 ' + tag + ': fuori dallo schermo ' + JSON.stringify(mi));
        else righe.push('10. ' + tag + ': scheda nuova (Scheda 2) con zona, 1 riga vuota, numero vuoto; ' + mi.quanti + ' elementi di zona, righe e fonte dentro lo schermo, niente scorrimento in largo');
        const t10 = await salva(s3);
        const d2 = (schedaDb(P, 2) || {}).dati || {};
        if (!t10.some(x => /salvata/i.test(x)) || d2.classe !== 'da_definire' || (d2.attraversamenti || []).length !== 1 || d2.numero_attraversamenti !== 2 || (schedaDb(P, 2) || {}).copia_prima_312 !== null) {
          KO('10 ' + tag + ': salvataggio della scheda nuova ' + JSON.stringify({ t10, d2 }));
        } else righe.push('    salvata: classe «Da definire», la riga vuota in cm non si salva (1 riga), numero 2, nessun campo nuovo obbligatorio' +
          (t10.some(x => /^warn:/.test(x)) ? ' (avviso: ' + t10.find(x => /^warn:/.test(x)).slice(5, 160) + '…)' : ''));
        await chiudiScheda(s3);
        controllaErrori(s3, tag, KO);
        await chiudi(s3);
      }
    }
  } catch (e) {
    KO('ERRORE DELLA PROVA: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      psqlAdmin(`delete from public.progetti_tecnici_schede where progetto_tecnico_id = ${q(P)}`);
      psql(`delete from public.progetti_tecnici_allegati where progetto_id = ${q(P)}`);
      psql(`delete from public.progetti_tecnici where id = ${q(P)}`);
      psql(`delete from public.sedi_cliente where cliente_id = ${q(cli)}`);
      psql(`delete from public.clienti where id = ${q(cli)}`);
      righe.push('Pulizia: dati di prova tolti dalla copia');
    } catch (e) { osservazioni.push('pulizia incompleta: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (osservazioni.length) console.log('\nOSSERVAZIONI:\n- ' + osservazioni.join('\n- '));
  console.log('\nSchermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nESITO: TUTTO OK' + (SENZA_SQL ? ' (senza sql/312)' : ' (con sql/312)'));
})();
