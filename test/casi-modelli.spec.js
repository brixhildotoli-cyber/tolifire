#!/usr/bin/env node
// F16.32 (js/165, sql/341 con 316, 319, 320 e 96): casi dei modelli nella
// generazione delle voci. Chrome headless con puppeteer-core, SOLO DATABASE
// LOCALE (una COPIA: SMOKE_REST_URL di un PostgREST sulla copia e
// SMOKE_DB_NAME=<copia>, con sql/96, 311, 316-329, 341) e il sito di prima in
// CASI_SITO_PRIMA (git archive HEAD).
//  1. Acquisti, «🏠 Posa con materiale del cliente»: porta e maniglione a
//     costo e prezzo 0 «(fornito dal cliente)» con fornito_dal_cliente, posa
//     e corretta posa normali, voce delle condizioni (DoP, garanzia), caso
//     salvato sul preventivo, avviso DoP nel riquadro dell'editor.
//  2. Capo tecnico nella commessa: «📥 Segna dal preventivo» → materiale del
//     cliente segnato (sql/146).
//  3. Acquisti, «📦 Solo fornitura»: posa e corretta posa proposte ➖ (spuntate),
//     porta e maniglione tornano fornite da noi, DoP e marcatura CE.
//  4. Titolare, «🤝 Subappalto» + ⚡ Urgenza + 🌙 Notturno: posa a 0 «in
//     subappalto», voce a corpo, urgenza dalla regola (50%), notturno «non
//     calcolata» (regola vuota); poi costo dell'offerta del subappaltatore e
//     rigenerando la maggiorazione si aggiorna (+50%).
//  5. Rappresentante e tecnico da console: rifiutati dal database.
//  6. Editor dei modelli (titolare): «tipo» della riga salvato.
// Con CASI_SENZA_SQL=1 (dopo il ROLLBACK di sql/341): editor e finestra
// identici al sito di prima, nessuna scelta del caso.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... CASI_SITO_PRIMA=... node casi-modelli.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-casi-modelli');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/341';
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
    if ((metodo === 'POST' || metodo === 'PUT') && m && !m[1]) { stato.caricamenti.push(m[2]); return json(200, { Key: m[2], Id: crypto.randomUUID() }); }
    if (metodo === 'DELETE') return json(200, []);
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
  const stato = { dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], funzioni: [], percorso: null, agitoCome: 0, agitoComeValori: new Set() };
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




// ── Prova F16.32 (sql/341) ─────────────────────────────────────────────
const SENZA_SQL = CONF.CASI_SENZA_SQL === '1';
const NOTA = 'PROVA sql/341';
const SITO_PRIMA = CONF.CASI_SITO_PRIMA ? path.resolve(CONF.CASI_SITO_PRIMA) : null;
const testo = (s, sel) => s.page.evaluate(q => { const b = document.querySelector(q); return b ? b.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
const toastTesto = s => s.page.evaluate(() => (ge('toast') || {}).textContent || '');
async function apriEditor(s, preventivoId) {
  await s.page.evaluate(async id => { await openPreventivoDetail(id); }, preventivoId);
  await attendiQuiete(s.stato, 1200);
  await s.page.evaluate(() => { const t = [...document.querySelectorAll('#pg-preventivo-detail .tab')].find(x => /pvd-costi/.test(x.getAttribute('onclick') || '')); if (t) t.click(); });
  await s.page.waitForSelector('#pvv-totale-vendita', { timeout: 20000 });
  await attendiQuiete(s.stato, 1500);
}
const salva = async s => { const ok = await s.page.evaluate(async () => await salvaVociPreventivo()); await attendiQuiete(s.stato, 1500); return ok; };
const leggiProposta = s => s.page.evaluate(() => [...document.querySelectorAll('#pgm-elenco .pgm-luogo')].map(l => ({
  gruppo: l.querySelector('div').innerText.replace(/\s+/g, ' ').trim(),
  righe: [...l.querySelectorAll('.pgm-riga')].map(r => {
    const c = r.querySelector('.pgm-scelta');
    return r.getAttribute('data-tipo') + (c ? (c.checked ? '[x]' : '[ ]') : '') + ':' + r.innerText.replace(/\s+/g, ' ').trim();
  })
})));
async function apriGenera(s) {
  await s.page.click('#pgm-bottone');
  await s.page.waitForFunction(() => ge('m-genera-voci-modello') && ge('m-genera-voci-modello').classList.contains('on') && !ge('pgm-elenco').querySelector('.load'), { timeout: 20000 });
  await attendiQuiete(s.stato, 500);
  return leggiProposta(s);
}
async function scegliCaso(s, caso, magg) {
  await s.page.evaluate((c, m) => {
    const sel = ge('pcm-caso'); sel.value = c; sel.dispatchEvent(new Event('change'));
    (m || []).forEach(k => { const cb = [...document.querySelectorAll('.pcm-magg')].find(x => x.value === k); if (cb && !cb.checked) { cb.checked = true; cb.dispatchEvent(new Event('change')); } });
  }, caso, magg);
  await attendi(300);
  return leggiProposta(s);
}
async function applica(s) { await s.page.click('#pgm-applica'); await attendiQuiete(s.stato, 600); }
// voci nel database: descrizione|gruppo|origine|quantità|costo|prezzo|fornito|categoria
const vociElenco = id => {
  const t = psql(`select coalesce(string_agg(concat_ws('|', descrizione, coalesce(gruppo, '-'), coalesce(origine, '-'), quantita::numeric(12,2),
    costo_unitario::numeric(12,2), prezzo_unitario::numeric(12,2), fornito_dal_cliente, categoria), '§§' order by ordinamento, descrizione), '')
    from public.preventivi_voci where preventivo_id = '${id}'`);
  return t.split('§§').filter(Boolean).map(r => r.split('|'));
};
const tipoRiga = (prop, gruppo, parola) => ((prop.find(l => l.gruppo.includes(gruppo)) || { righe: [] }).righe.find(r => r.includes(parola)) || '').split(':')[0];

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  if (!SITO_PRIMA || !fs.existsSync(path.join(SITO_PRIMA, 'index.html'))) fermati('serve CASI_SITO_PRIMA=<cartella col sito di prima (git archive HEAD)>');
  const con341 = psql("select count(*) from pg_proc where proname = 'casi_modelli_attivi'") === '1';
  const con320 = psql("select count(*) from pg_proc where proname = 'modelli_preventivo_generazione_attiva'") === '1';
  if (!con320) fermati('serve sql/320 (con 316 e 319) nella copia');
  if (SENZA_SQL && con341) fermati('CASI_SENZA_SQL=1 ma sql/341 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con341) fermati('sql/341 non eseguito nel database di prova (o CASI_SENZA_SQL=1)');

  const srv = await avviaSito();
  const srvPrima = await avviaSito(SITO_PRIMA);
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const urlPrima = 'http://127.0.0.1:' + srvPrima.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante'), ct = primo('capo_tecnico'), tec = primo('tecnico');

  const lavPorte = psql("select id from public.lavorazioni where codice = 'porte_rei'");
  const modelliPrima = psql("select coalesce(string_agg(id || ':' || stato, ',' order by id), '') from public.modelli_preventivo");
  const idModello = psql(`select id from public.modelli_preventivo where lavorazione_id = ${lavPorte} and nome = 'Porte, portoni e serrande tagliafuoco: tutti gli interventi' order by versione desc limit 1`);
  const idBozza = psql(`select id from public.modelli_preventivo where lavorazione_id = ${lavPorte} and nome = 'Porte tagliafuoco: nuova e sostituzione' and stato = 'bozza' order by versione desc limit 1`);
  const righeBozzaPrima = idBozza ? psql(`select righe::text from public.modelli_preventivo where id = '${idBozza}'`) : '';
  const commessa = psql("select id from public.commesse where stato not in ('chiusa', 'annullata') order by id limit 1");
  const prevCommessaPrima = commessa ? psql(`select coalesce(preventivo_id::text, '') from public.commesse where id = '${commessa}'`) : '';
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    ${commessa ? `delete from public.commesse_materiale_cliente where commessa_id = '${commessa}' and segnato_il > now() - interval '1 day' and descrizione in ('Porta tagliafuoco', 'Maniglione antipanico');
    update public.commesse set preventivo_id = ${prevCommessaPrima ? `'${prevCommessaPrima}'` : 'null'} where id = '${commessa}';` : ''}
    delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi where note = '${NOTA}';
    delete from public.progetti_tecnici_posizioni where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo = '${NOTA}');
    delete from public.progetti_tecnici_schede where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo = '${NOTA}');
    delete from public.progetti_tecnici where titolo = '${NOTA}';
    delete from public.clienti where ragione_sociale like '${NOTA}%';`);
  if (!idModello) fermati('modello di partenza delle porte di sql/324 non trovato');
  pulisci();
  const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const cli = uuid(psqlAdmin(`insert into public.clienti (ragione_sociale, citta, stato, rappresentante_id) values ('${NOTA} Cliente', 'Milano', 'attivo', '${rap.id}') returning id`));
  const prog = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato)
    values ('${cli}', '${rap.id}', '${NOTA}', 'porte_rei', 'Prova casi dei modelli', 'in_preventivazione') returning id`));
  const scheda = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati)
    values ('${prog}', 'porte_rei', 1, '{"tipo_intervento": "fornitura_e_posa", "tipologia": "battente_singolo", "maniglione": "si", "rei": "rei_120", "dispositivo_sgancio": "no", "stato_vano": "idoneo", "collegato_rilevazione": "no", "funzionamento": "manuale", "smaltimento": "no"}') returning id`));
  psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_posizioni (progetto_tecnico_id, scheda_id, numero, ubicazione, quantita, dati)
    values ('${prog}', '${scheda}', 1, 'Ufficio', 2, '{"larghezza": 90, "altezza": 210}')`);
  const prevA = uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi (cliente_id, commerciale_id, rappresentante_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note, data_emissione)
    values ('${cli}', '${com.id}', '${rap.id}', '${prog}', 'bozza', 300, 22, '${NOTA}', current_date) returning id`));
  psqlAdmin(`set session_replication_role = replica; insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
    values ('${prevA}', 'servizio', 'Sopralluogo PROVA341', 'a corpo', 1, 100, 300, 0)`);
  // modello delle porte di sql/324 attivato come dall'editor SQL
  psql(`update public.modelli_preventivo set stato = 'attivo' where id = '${idModello}'`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) &&
      !(x.dove === '/preventivi_condizioni_diverse' && /relationship/.test(x.msg)) && !(ammessi && ammessi(x)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  try {
    if (SENZA_SQL) {
      // ── Senza sql/341: editor identico al sito di prima, nessuna scelta ──
      for (const u of [com, tit]) {
        const p0 = await apriSito(browser, urlPrima); sessioni.push(p0);
        await login(p0, u); await apriEditor(p0, prevA);
        const prima = await testo(p0, '#pvd-costi-content');
        const propPrima = await apriGenera(p0);
        await chiudi(p0);
        const a = await apriSito(browser, url); sessioni.push(a);
        await login(a, u); await apriEditor(a, prevA);
        const ora_ = await testo(a, '#pvd-costi-content');
        const propOra = await apriGenera(a);
        const scelta = await a.page.evaluate(() => !!ge('pcm-casi') || !!ge('pcm-caso-box'));
        if (prima !== ora_ || scelta || JSON.stringify(propPrima) !== JSON.stringify(propOra))
          KO('senza sql/341 (' + u.ruolo + '): ' + JSON.stringify({ uguale: prima === ora_, scelta, propPrima, propOra }).slice(0, 900));
        else righe.push('senza sql/341: ' + u.ruolo + ' editor e finestra «Genera voci dal modello» identici al sito di prima (' + propOra.reduce((n, l) => n + l.righe.length, 0) + ' righe), nessuna scelta del caso');
        erroriJs(a, u.ruolo); erroriRete(a, u.ruolo);
        await chiudi(a);
      }
    } else {
      // ── 1. Acquisti: posa con materiale del cliente ───────────────────
      const a = await apriSito(browser, url); sessioni.push(a);
      await login(a, com);
      await apriEditor(a, prevA);
      const prop0 = await apriGenera(a);
      const casoIniziale = await a.page.evaluate(() => ge('pcm-caso') && ge('pcm-caso').value);
      const p01 = l => (l.find(x => x.gruppo.includes('P-01')) || { righe: [] }).righe;
      if (casoIniziale !== 'normale' || p01(prop0).length !== 4) KO('1. apertura: ' + JSON.stringify({ casoIniziale, prop0 }));
      const prop1 = await scegliCaso(a, 'materiale_cliente');
      fs.mkdirSync(CARTELLA_OUT, { recursive: true });
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, 'caso-materiale-cliente.png') });
      if (p01(prop1).filter(r => r.startsWith('nuova[x]')).length !== 4 || tipoRiga(prop1, 'Condizioni', 'DoP') !== 'nuova[x]' ||
          !/DoP del cliente obbligatoria/.test(await testo(a, '#pcm-casi')))
        KO('1. proposta materiale del cliente: ' + JSON.stringify(prop1));
      await applica(a);
      if (!(await salva(a))) KO('1. salvataggio: ' + await toastTesto(a));
      const v1 = vociElenco(prevA);
      const trova = (v, d) => v.find(r => r[0].startsWith(d));
      const porta1 = trova(v1, 'Porta tagliafuoco'), man1 = trova(v1, 'Maniglione'), posa1 = trova(v1, 'Posa in opera'), cp1 = trova(v1, 'Dichiarazione di corretta posa'), cl1 = trova(v1, 'Condizioni per il materiale');
      const caso1 = psql(`select coalesce(caso_modello, '-') from public.preventivi where id = '${prevA}'`);
      const box1 = await testo(a, '#pcm-caso-box');
      if (!porta1 || porta1[0] !== 'Porta tagliafuoco (fornito dal cliente)' || porta1[6] !== 't' || porta1[4] !== '0.00' || porta1[5] !== '0.00' || porta1[3] !== '2.00' ||
          !man1 || man1[6] !== 't' || !/fornito dal cliente/.test(man1[0]) || !posa1 || posa1[6] !== 'f' || /fornito/.test(posa1[0]) || !cp1 || cp1[6] !== 'f' ||
          !cl1 || cl1[1] !== 'Condizioni dell\'offerta' || cl1[2] !== 'modello' || caso1 !== 'materiale_cliente' || !/2 voci fornite dal cliente/.test(box1) || !/DoP del cliente obbligatoria/.test(box1))
        KO('1. dopo il salvataggio: ' + JSON.stringify({ v1, caso1, box1 }));
      else righe.push('1. materiale del cliente: porta (2) e maniglione a costo 0 e prezzo 0 «(fornito dal cliente)» con fornito_dal_cliente, posa e corretta posa normali, voce «Condizioni…» (DoP, garanzia sulla sola posa) nel gruppo «Condizioni dell\'offerta», caso_modello «materiale_cliente», riquadro: «' + box1.slice(0, 90) + '…»');
      erroriJs(a, 'commerciale'); erroriRete(a, 'commerciale');
      await chiudi(a);

      // ── 2. Capo tecnico: materiale del cliente dalla commessa ─────────
      if (commessa) {
        psqlAdmin(`set session_replication_role = replica; update public.commesse set preventivo_id = '${prevA}' where id = '${commessa}'`);
        const c = await apriSito(browser, url); sessioni.push(c);
        await login(c, ct);
        await c.page.evaluate(async id => { await openCommessaDetail(id); }, commessa);
        await attendiQuiete(c.stato, 2500);
        await c.page.waitForSelector('#pcm-materiale-preventivo', { timeout: 15000 }).catch(() => null);
        const avviso = await testo(c, '#pcm-materiale-preventivo');
        await c.page.evaluate(() => { const b = ge('pcm-materiale-preventivo') && ge('pcm-materiale-preventivo').querySelector('button'); if (b) b.click(); });
        await attendiQuiete(c.stato, 2000);
        const segnati = psql(`select coalesce(string_agg(descrizione || '=' || quantita::numeric(8,2), ',' order by descrizione), '') from public.commesse_materiale_cliente where commessa_id = '${commessa}' and stato = 'atteso' and descrizione in ('Porta tagliafuoco', 'Maniglione antipanico')`);
        const dopo = await c.page.evaluate(() => !!ge('pcm-materiale-preventivo'));
        if (!/2 voci sono fornite/.test(avviso) || segnati !== 'Maniglione antipanico=2.00,Porta tagliafuoco=2.00' || dopo)
          KO('2. commessa: ' + JSON.stringify({ avviso, segnati, dopo }));
        else righe.push('2. capo tecnico nella commessa: «' + avviso.slice(0, 80) + '…» → «📥 Segna dal preventivo»: porta e maniglione (2) nel materiale del cliente «atteso», l\'avviso sparisce');
        erroriJs(c, 'capo tecnico'); erroriRete(c, 'capo tecnico');
        await chiudi(c);
      } else righe.push('2. commessa: nessuna commessa aperta nella copia, prova saltata');

      // ── 3. Acquisti: solo fornitura ───────────────────────────────────
      const b = await apriSito(browser, url); sessioni.push(b);
      await login(b, com);
      await apriEditor(b, prevA);
      await apriGenera(b);
      const casoSalvato = await b.page.evaluate(() => ge('pcm-caso').value);
      const prop3 = await scegliCaso(b, 'solo_fornitura');
      await b.page.screenshot({ path: path.join(CARTELLA_OUT, 'caso-solo-fornitura.png') });
      if (casoSalvato !== 'materiale_cliente' || tipoRiga(prop3, 'P-01', 'Porta tagliafuoco') !== 'caso[x]' || tipoRiga(prop3, 'P-01', 'Maniglione') !== 'caso[x]' ||
          tipoRiga(prop3, 'P-01', 'Posa in opera') !== 'togli[x]' || tipoRiga(prop3, 'P-01', 'corretta posa') !== 'togli[x]' ||
          tipoRiga(prop3, 'Condizioni', 'Condizioni per') !== 'togli[x]' || tipoRiga(prop3, 'Condizioni', 'marcatura CE') !== 'nuova[x]')
        KO('3. proposta solo fornitura: ' + JSON.stringify({ casoSalvato, prop3 }));
      await applica(b);
      await salva(b);
      const v3 = vociElenco(prevA);
      const porta3 = trova(v3, 'Porta tagliafuoco');
      if (trova(v3, 'Posa in opera') || trova(v3, 'Dichiarazione di corretta posa') || trova(v3, 'Condizioni per') || !trova(v3, 'DoP (dichiarazione') ||
          !porta3 || porta3[0] !== 'Porta tagliafuoco' || porta3[6] !== 'f' || !trova(v3, 'Sopralluogo PROVA341') ||
          psql(`select caso_modello from public.preventivi where id = '${prevA}'`) !== 'solo_fornitura')
        KO('3. dopo il salvataggio: ' + JSON.stringify(v3));
      else righe.push('3. solo fornitura (il caso salvato riparte da «materiale del cliente»): posa, corretta posa e condizioni tolte (proposte ➖ spuntate), porta e maniglione tornano «fornito e posato da noi» (nota tolta, segno false), voce «DoP e marcatura CE», voce a mano intatta');
      erroriJs(b, 'commerciale'); erroriRete(b, 'commerciale');
      await chiudi(b);

      // ── 4. Titolare: subappalto + urgenza + notturno ──────────────────
      const t = await apriSito(browser, url); sessioni.push(t);
      await login(t, tit);
      await apriEditor(t, prevA);
      await apriGenera(t);
      const prop4 = await scegliCaso(t, 'subappalto', ['urgenza', 'notturno']);
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, 'caso-subappalto.png') });
      const testa4 = await testo(t, '#pcm-casi');
      if (tipoRiga(prop4, 'P-01', 'Posa in opera') !== 'nuova[x]' || !/"subappalto"/.test(await t.page.evaluate(() => JSON.stringify(GENERA_MODELLO.proposta.righe.filter(x => x.riga && /Posa in opera/.test(x.riga.componente)).map(x => x.riga._stato)))) ||
          tipoRiga(prop4, 'P-01', 'corretta posa') !== 'nuova[x]' || tipoRiga(prop4, 'Condizioni', 'marcatura CE') !== 'togli[x]' ||
          tipoRiga(prop4, 'Condizioni', 'subappalto, a corpo') !== 'nuova[x]' || tipoRiga(prop4, 'Condizioni', 'lavoro urgente') !== 'nuova[x]' ||
          tipoRiga(prop4, 'Condizioni', 'lavoro notturno') !== 'errore' || !/costo dell'offerta|costo della voce a corpo/i.test(testa4))
        KO('4. proposta subappalto: ' + JSON.stringify({ prop4, testa4 }));
      await applica(t);
      await salva(t);
      const v4 = vociElenco(prevA);
      const posa4 = trova(v4, 'Posa in opera'), corpo4 = trova(v4, 'Manodopera di posa in subappalto'), urg4 = trova(v4, 'Maggiorazione per lavoro urgente');
      const magg4 = psql(`select caso_modello || ' ' || array_to_string(maggiorazioni_modello, ',') from public.preventivi where id = '${prevA}'`);
      if (!posa4 || !/in subappalto: compreso nella voce a corpo/.test(posa4[0]) || posa4[4] !== '0.00' || posa4[3] !== '2.00' ||
          !corpo4 || corpo4[7] !== 'manodopera' || !urg4 || !/\+50% sulla manodopera/.test(urg4[0]) || trova(v4, 'DoP (dichiarazione') || magg4 !== 'subappalto urgenza,notturno')
        KO('4. dopo il salvataggio: ' + JSON.stringify({ v4, magg4 }));
      else righe.push('4. subappalto + urgenza + notturno: posa (2) resta «in subappalto: compreso nella voce a corpo» a costo 0, voce a corpo «Manodopera di posa in subappalto» (manodopera), «Maggiorazione per lavoro urgente: +50% sulla manodopera», notturno «non calcolata» (regola vuota), DoP tolta, preventivo «' + magg4 + '»');
      // offerta del subappaltatore: costo 1000, prezzo 1500 → urgenza 500 / 750
      psqlAdmin(`set session_replication_role = replica; update public.preventivi_voci set costo_unitario = 1000, prezzo_unitario = 1500 where preventivo_id = '${prevA}' and descrizione like 'Manodopera di posa in subappalto%'`);
      await apriEditor(t, prevA);
      const prop4b = await apriGenera(t);
      const ripresi = await t.page.evaluate(() => [ge('pcm-caso').value].concat([...document.querySelectorAll('.pcm-magg')].filter(x => x.checked).map(x => x.value)).join(','));
      const urgRiga = (prop4b.find(l => l.gruppo.includes('Condizioni')) || { righe: [] }).righe.find(r => r.includes('lavoro urgente')) || '';
      if (ripresi !== 'subappalto,urgenza,notturno' || !urgRiga.startsWith('caso[x]') || !/500,00/.test(urgRiga) || !/750,00/.test(urgRiga))
        KO('4b. rigenerando dopo l\'offerta del subappaltatore: ' + JSON.stringify({ ripresi, prop4b }));
      await applica(t);
      await salva(t);
      const urg4b = trova(vociElenco(prevA), 'Maggiorazione per lavoro urgente');
      if (!urg4b || urg4b[4] !== '500.00' || urg4b[5] !== '750.00') KO('4b. maggiorazione: ' + JSON.stringify(urg4b));
      else righe.push('4b. scritto il costo dell\'offerta del subappaltatore (1.000 / 1.500 €): rigenerando la finestra riparte da subappalto + urgenza + notturno e propone «🔁 costo 0 → 500, prezzo 0 → 750»; applicato e salvato');
      erroriJs(t, 'titolare'); erroriRete(t, 'titolare');

      // ── 6. Editor dei modelli: «tipo» della riga ──────────────────────
      if (idBozza) {
        await t.page.evaluate(async id => { await apriModelliPreventivo(); await apriModelloPreventivo(id); }, idBozza);
        await attendiQuiete(t.stato, 1200);
        const selettori = await t.page.evaluate(() => document.querySelectorAll('.pcm-tipo-riga select').length);
        await t.page.evaluate(() => { const s = document.querySelector('#mmp1-riga-0 .pcm-tipo-riga select'); s.value = 'materiale'; s.dispatchEvent(new Event('change')); });
        const nonSalvate = await t.page.evaluate(() => typeof modificheNonSalvateModelloPrev === 'function' ? modificheNonSalvateModelloPrev() : null);
        await t.page.evaluate(async () => { await salvaModelloPreventivo(); });
        await attendiQuiete(t.stato, 1000);
        const tipo0 = psql(`select coalesce(righe -> 0 ->> 'tipo', '-') || ' ' || (righe -> 1 ? 'tipo')::text from public.modelli_preventivo where id = '${idBozza}'`);
        if (!selettori || nonSalvate !== true || tipo0 !== 'materiale false') KO('6. editor dei modelli: ' + JSON.stringify({ selettori, nonSalvate, tipo0 }));
        else righe.push('6. editor dei modelli (titolare): select «Tipo per i casi» su ' + selettori + ' righe; riga 1 = Materiale → «modifiche non salvate», salvata nel database (le altre righe senza «tipo»)');
        erroriJs(t, 'titolare modelli'); erroriRete(t, 'titolare modelli');
      }
      await chiudi(t);

      // ── 5. Rappresentante e tecnico da console ────────────────────────
      const prima5 = psql(`select caso_modello || '|' || (select count(*) from public.preventivi_voci where preventivo_id = '${prevA}' and fornito_dal_cliente) from public.preventivi where id = '${prevA}'`);
      const tenta = async (u, tabella, filtro, corpo) => {
        try { const r = await rest('/' + tabella + '?' + filtro, tokenDi(u), { metodo: 'PATCH', corpo, headers: { Prefer: 'return=representation' } }); return 'righe ' + (r || []).length; }
        catch (e) { return /42501|403|permission|consentit|scrivono/i.test(e.message) ? 'rifiutato' : 'errore ' + e.message.slice(0, 80); }
      };
      const r1 = await tenta(rap, 'preventivi', 'id=eq.' + prevA, { caso_modello: 'normale' });
      const r2 = await tenta(rap, 'preventivi_voci', 'preventivo_id=eq.' + prevA, { fornito_dal_cliente: true });
      const r3 = await tenta(tec, 'preventivi', 'id=eq.' + prevA, { maggiorazioni_modello: ['festivo'] });
      const r4 = await tenta(tec, 'preventivi_voci', 'preventivo_id=eq.' + prevA, { fornito_dal_cliente: true });
      const dopo5 = psql(`select caso_modello || '|' || (select count(*) from public.preventivi_voci where preventivo_id = '${prevA}' and fornito_dal_cliente) from public.preventivi where id = '${prevA}'`);
      const okR = x => x === 'rifiutato' || x === 'righe 0';
      if (![r1, r2, r3, r4].every(okR) || prima5 !== dopo5) KO('5. console: ' + JSON.stringify({ r1, r2, r3, r4, prima5, dopo5 }));
      else righe.push('5. da console (REST con il loro token): rappresentante caso ' + r1 + ', voci ' + r2 + '; tecnico maggiorazioni ' + r3 + ', voci ' + r4 + '; nulla cambiato (' + dopo5 + ')');
    }
  } catch (e) {
    KO('ECCEZIONE: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close(); srvPrima.close();
    try {
      pulisci();
      psqlAdmin(`set session_replication_role = replica;
        ${idBozza && righeBozzaPrima ? `update public.modelli_preventivo set righe = '${righeBozzaPrima.replace(/'/g, "''")}'::jsonb where id = '${idBozza}';` : ''}
        ${modelliPrima.split(',').filter(Boolean).map(x => { const [id, st] = x.split(':'); return `update public.modelli_preventivo set stato = '${st}', attivato_da = null, attivato_da_nome = null, attivato_il = null, ritirato_il = null where id = '${id}';`; }).join('\n')}`);
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
