#!/usr/bin/env node
// F24.6 Cruscotto del titolare (js/193, js/46, sql/380). Chrome headless, SOLO DATABASE LOCALE (una copia f246_... con
// sql/380: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta, telefono, finestre nuove e richieste esterne
// bloccate (come test/filtro-rete.js); schermate e download in F246_DOWNLOAD.
// 1. titolare: il riquadro «🧭 Cruscotto» sotto «Cosa tocca a me», le tessere di sempre ci sono ancora; pipeline
//    con 8 fasi in €; un infortunio di prova in «🚨 Casi gravi aperti» (tocco = scheda dell'evento);
// 2. un avviso di prova al capo tecnico scaduto ieri: riga «Capo tecnico» con «in ritardo»; tocco 1 sulla riga,
//    tocco 2 sull'avviso = finestra 🔔 Avvisi su quell'avviso; ✓ Fatto lo sblocca e sparisce dal cruscotto;
// 3. persone con «👁️ Entra come» (ci entra davvero: banner e dashboard del capo tecnico, poi Esci);
// 4. capo tecnico (e gli altri 6 ruoli) dalla console: pipeline_euro, casi_gravi_aperti, cruscotto_persone
//    rifiutate dal database (42501); niente riquadro per loro;
// 5. titolare a 390 px senza scorrimento orizzontale; 6. senza sql/380 (RPC 404 simulate): niente riquadro, nessun errore.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia f246_...> F246_DOWNLOAD=<cartella>
//      node cruscotto-titolare.spec.js
//      node novita-emergenza.spec.js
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
const CARTELLA_OUT = CONF.F246_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f246');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F24.6';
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
    // prova «senza sql/380»: le funzioni del cruscotto rispondono come se mancassero
    if (stato.senza380 && /^\/rest\/v1\/rpc\/(cruscotto_titolare_attivo|pipeline_euro|casi_gravi_aperti|cruscotto_persone)$/.test(p)) return json(404, { code: 'PGRST202', message: 'Could not find the function public.' + p.split('/').pop() + ' (prova F24.6)' });
    const auth = (h.authorization || '').replace(/^Bearer\s+/i, '');
    const intest = {};
    // F14.18: anche x-agito-come (fetch personalizzato di js/01)
    ['accept', 'content-type', 'prefer', 'range', 'range-unit', 'accept-profile', 'content-profile', 'x-agito-come'].forEach(k => { if (h[k]) intest[k] = h[k]; });
    if (h['x-agito-come']) { stato.agitoCome++; stato.agitoComeValori.add(h['x-agito-come']); }
    intest.authorization = 'Bearer ' + (verifica(auth) ? auth : tokenAnon());
    const corpo = ['GET', 'HEAD'].includes(metodo) ? undefined : req.postData();
    if (p.startsWith('/rest/v1/rpc/')) { stato.rpc.push(p.slice('/rest/v1/rpc/'.length)); if (p === '/rest/v1/rpc/accetta_preventivo') stato.accetta.push(corpo || ''); }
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
    // i PDF scaricati (jsPDF) passano da un indirizzo data:/blob: del browser, non da internet
    if (url.protocol === 'data:' || url.protocol === 'blob:') return req.continue();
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
const diProva = u => /(^|[^a-z])(prova|test|smoke)/i.test([u.nome, u.cognome, u.email].join(' '));

async function apriSito(browser, url, senza380) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false, rpc: [], accetta: [], senza380: !!senza380 };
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





async function sessioneCome(browser, url, u, largo, senza380) {
  const s = await apriSito(browser, url, senza380);
  await s.page.setViewport({ width: largo, height: 900 });
  await login(s, u);
  return s;
}
// chiamata al database dalla console del sito (come un utente che aggira i bottoni)
const daConsole = (s, codice) => s.page.evaluate(new Function('return (async () => {' + codice + '})()'));
function psqlAdmin(sql, file) {
  const args = ['exec', '-i', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', CONF.SMOKE_DB_NAME, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At'];
  if (!file) args.push('-c', sql);
  const r = spawnSync(process.env.DOCKER || 'docker', args,
    { encoding: 'utf8', input: file ? fs.readFileSync(file, 'utf8') : undefined, env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}



const RUOLI = ['titolare', 'segreteria', 'contabile', 'capo_tecnico', 'tecnico', 'commerciale', 'rappresentante', 'ingegnere'];
const SEGNO = 'Prova F24.6';

async function cruscotto(s) {
  return s.page.evaluate(async () => {
    await caricaCruscottoTitolare();
    const box = document.getElementById('tit-cruscotto');
    const out = { testo: box ? box.innerText.replace(/\s+/g, ' ') : '', fasi: box ? box.querySelectorAll('.cru-fase').length : 0,
      ruoli: box ? [...box.querySelectorAll('details.cru-ruolo')].map(d => d.dataset.ruolo) : [], casi: box ? box.querySelectorAll('.cru-caso').length : 0,
      visibile: !!(box && box.offsetParent !== null && box.innerHTML.trim()) };
    const ct = box && box.querySelector('details.cru-ruolo[data-ruolo="capo_tecnico"] .cru-ruolo-riga');
    out.rigaCt = ct ? ct.innerText.replace(/\s+/g, ' ') : '';
    return out;
  });
}

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  if (!/^f246_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f246_...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  if (psql("select to_regprocedure('public.pipeline_euro()') is not null") !== 't') fermati('la copia non ha sql/380');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r || (r === 'titolare' && u.ruolo === 'informatico'))
    .sort((x, y) => ((y.ruolo === r) - (x.ruolo === r)) || (diProva(y) - diProva(x)) || String(x.id).localeCompare(String(y.id)))[0];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  let idAvviso = null, idEvento = null;
  try {
    const tit = primo('titolare'), ct = primo('capo_tecnico');
    // pratica di prova di un'altra persona, in ritardo: avviso al capo tecnico scaduto ieri (nato dal titolare)
    idAvviso = Number(psqlAdmin("insert into public.avvisi (tipo, testo, destinatario_id, destinatario_ruolo, destinatario_nome, scadenza, prova, creato_da, creato_da_nome) values ('prova', " +
      q(SEGNO + ' pratica ferma del capo tecnico') + ", " + q(ct.id) + ", 'capo_tecnico', " + q((ct.nome + ' ' + ct.cognome).trim()) + ", now() - interval '1 day', true, " + q(tit.id) + ", 'Prova') returning id").split('\n').pop());
    idEvento = psqlAdmin("insert into public.eventi_sicurezza (tipo, accaduto_il, luogo, descrizione, stato, registrato_da, registrato_da_nome, registrato_da_ruolo) values ('infortunio', now() - interval '2 days', 'Cantiere di prova', " +
      q(SEGNO + ' taglio a una mano') + ", 'aperto', " + q(tit.id) + ", 'Prova', 'titolare') returning id").split('\n').pop();
    ok('dati di prova: avviso ' + idAvviso + ' al capo tecnico scaduto ieri, infortunio aperto');

    // ── 1. titolare ──
    const st = await sessioneCome(browser, url, tit, LARGHEZZA);
    sessioni.push(st);
    const x = await cruscotto(st);
    const ordine = await st.page.evaluate(() => { const t = document.getElementById('tam-titolare'), c = document.getElementById('tit-cruscotto'); return !!(t && c && (t.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING)); });
    const tessere = await st.page.evaluate(() => ['tit-k-completati', 'tit-k-ritardo', 'tit-k-presidi-scad', 'tit-k-da-approvare', 'tit-chart-bars', 'tit-ritardo-lista'].every(id => document.getElementById(id) && document.getElementById(id).offsetParent !== null));
    if (!x.visibile || !ordine) KO('titolare: cruscotto non visibile sotto «Cosa tocca a me» ' + JSON.stringify(x).slice(0, 300)); else ok('titolare: «🧭 Cruscotto» visibile subito sotto «📌 Cosa tocca a me»');
    if (!tessere) KO('titolare: tessere di sempre sparite'); else ok('titolare: tessere, grafico e «Interventi in ritardo» di sempre ancora visibili');
    if (x.fasi !== 8 || !/Pipeline in €/.test(x.testo) || !/€/.test(x.testo)) KO('pipeline: ' + x.fasi + ' fasi'); else ok('pipeline in €: 8 fasi («' + (x.testo.match(/Progetti [^→]*/) || ['?'])[0].trim() + '» …)');
    if (!x.casi || x.testo.indexOf(SEGNO + ' taglio a una mano') < 0) KO('casi gravi: infortunio di prova assente'); else ok('casi gravi aperti: «Infortunio – Cantiere di prova» con ' + x.casi + ' righe');
    if (!x.ruoli.includes('capo_tecnico') || !/in ritardo/.test(x.rigaCt) || /^.*\b0 in ritardo/.test(x.rigaCt)) KO('riga capo tecnico: «' + x.rigaCt + '» ruoli ' + x.ruoli.join(','));
    else ok('una riga per ruolo (' + x.ruoli.join(', ') + '); capo tecnico «' + x.rigaCt.replace(/›/g, '').trim() + '»');
    if (x.ruoli.includes('contabile') || x.ruoli.includes('titolare')) KO('righe di contabile o titolare non volute');
    await st.page.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-cruscotto.png'), fullPage: false });
    // tocco sul caso grave: scheda dell'evento
    await st.page.evaluate(() => { const b = document.querySelector('#tit-cruscotto .cru-caso'); if (b) b.click(); });
    await attendiQuiete(st.stato, 1200);
    const ev = await st.page.evaluate(() => [...document.querySelectorAll('.modal.on, .mo.on, [id^="m-"].on')].map(m => m.id).join(','));
    if (!ev) KO('caso grave: il tocco non apre nessuna finestra'); else ok('tocco sul caso grave: si apre «' + ev + '»');
    await st.page.evaluate(() => document.querySelectorAll('[id^="m-"].on').forEach(m => closeM(m.id)));

    // ── 2. due tocchi: riga del ruolo, avviso in ritardo ──
    await st.page.evaluate(() => { const s = document.querySelector('#tit-cruscotto details.cru-ruolo[data-ruolo="capo_tecnico"] > summary'); if (s) s.click(); });
    await attendi(300);
    const vis = await st.page.evaluate(id => { const b = document.querySelector('#tit-cruscotto .cru-avviso[data-avviso="' + id + '"]'); return b ? { v: b.offsetParent !== null, t: b.innerText.replace(/\s+/g, ' ') } : null; }, idAvviso);
    if (!vis || !vis.v) KO('tocco 1: avviso in ritardo non visibile nella riga aperta ' + JSON.stringify(vis)); else ok('tocco 1 (riga Capo tecnico): «' + vis.t.replace(/›/g, '').trim() + '»');
    await st.page.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-riga-aperta.png'), fullPage: false });
    await st.page.evaluate(id => { const b = document.querySelector('#tit-cruscotto .cru-avviso[data-avviso="' + id + '"]'); if (b) b.click(); }, idAvviso);
    await attendiQuiete(st.stato, 1500);
    const fin = await st.page.evaluate(id => ({ aperta: document.getElementById('m-avvisi') && document.getElementById('m-avvisi').classList.contains('on'), card: !!document.querySelector('#avv-' + id), fatto: !!document.querySelector('#avv-' + id + ' .btn.p') }), idAvviso);
    if (!fin.aperta || !fin.card || !fin.fatto) KO('tocco 2: finestra 🔔 Avvisi non sull\'avviso ' + JSON.stringify(fin)); else ok('tocco 2: «🔔 Avvisi» aperta sull\'avviso del capo tecnico, con «✓ Fatto»');
    await st.page.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-avviso.png'), fullPage: false });
    // sblocca: ✓ Fatto dalla finestra
    await st.page.evaluate(id => { const b = document.querySelector('#avv-' + id + ' .btn.p'); if (b) b.click(); }, idAvviso);
    await attendi(400);
    const rpcPrima = st.stato.rpc.slice();
    await st.page.evaluate(() => { ge('avc-esito').value = 'sbloccata dal cruscotto (prova F24.6)'; ge('avc-conferma').click(); });
    await attendiQuiete(st.stato, 2500);
    const statoDb = psql('select stato from public.avvisi where id = ' + idAvviso);
    await st.page.evaluate(() => closeM('m-avvisi'));
    await attendi(1800);
    await attendiQuiete(st.stato, 500);
    const nuove = st.stato.rpc.slice(rpcPrima.length);
    if (!nuove.includes('cruscotto_persone') || nuove.includes('pipeline_euro') || nuove.includes('casi_gravi_aperti')) KO('dopo ✓ Fatto rilette: ' + nuove.join(','));
    else ok('dopo ✓ Fatto rilette solo persone e avvisi in ritardo (' + nuove.filter(r => /cruscotto|pipeline|casi/.test(r)).join(', ') + '), non pipeline né fonti');
    const dopo = await st.page.evaluate(id => !!document.querySelector('#tit-cruscotto .cru-avviso[data-avviso="' + id + '"]'), idAvviso);
    if (statoDb !== 'fatto' || dopo) KO('sblocco: stato ' + statoDb + ', ancora nel cruscotto ' + dopo); else ok('sbloccata: ✓ Fatto → avviso «fatto» nel database, sparito dal cruscotto');

    // ── 3. Entra come dalla riga ──
    const riga = await st.page.evaluate(() => { const d = document.querySelector('#tit-cruscotto details.cru-ruolo[data-ruolo="capo_tecnico"]'); if (d && !d.open) d.open = true; return [...document.querySelectorAll('#tit-cruscotto details.cru-ruolo[data-ruolo="capo_tecnico"] .cru-persona button')].map(b => b.dataset.id); });
    if (!riga.includes(ct.id)) KO('persone: manca «👁️ Entra come» per il capo tecnico'); else {
      await Promise.all([st.page.waitForNavigation({ waitUntil: 'load', timeout: 60000 }), st.page.evaluate(id => { document.querySelector('#tit-cruscotto .cru-persona button[data-id="' + id + '"]').click(); }, ct.id)]);
      await st.page.waitForFunction(() => typeof ROLE !== 'undefined' && ROLE && document.querySelector('.page.on'), { timeout: 30000 });
      await attendiQuiete(st.stato, 1500);
      const come = await st.page.evaluate(() => ({ ruolo: ROLE, banner: !!(document.getElementById('entra-come-banner') && getComputedStyle(document.getElementById('entra-come-banner')).display !== 'none'), cru: (document.getElementById('tit-cruscotto') || {}).innerHTML || '' }));
      if (come.ruolo !== 'capo_tecnico' || !come.banner || come.cru) KO('Entra come: ' + JSON.stringify(come).slice(0, 200)); else ok('«👁️ Entra come» dalla riga: dashboard del capo tecnico con il banner, niente cruscotto');
      await Promise.all([st.page.waitForNavigation({ waitUntil: 'load', timeout: 60000 }), st.page.evaluate(() => esciDaEntraCome())]);
      await st.page.waitForFunction(() => typeof ROLE !== 'undefined' && ROLE === 'titolare' && document.querySelector('.page.on'), { timeout: 30000 });
      await attendiQuiete(st.stato, 1500);
      ok('↩️ Esci: di nuovo titolare');
    }

    // ── 4. gli altri ruoli: rifiuto dal database (console) e niente riquadro ──
    for (const ruolo of RUOLI.filter(r => r !== 'titolare')) {
      const u = primo(ruolo);
      if (!u) { KO('manca un utente ' + ruolo); continue; }
      const s = await sessioneCome(browser, url, u, ruolo === 'tecnico' ? 390 : LARGHEZZA);
      sessioni.push(s);
      const r = await daConsole(s, "const out = []; for (const f of ['pipeline_euro', 'casi_gravi_aperti', 'cruscotto_persone']) { const x = await db.rpc(f); out.push(f + ':' + (x.error ? x.error.code : 'DATI ' + JSON.stringify(x.data).slice(0, 60))); } return out.join(' ');");
      const box = await s.page.evaluate(() => (document.getElementById('tit-cruscotto') || {}).innerHTML || '');
      if ((r.match(/:42501/g) || []).length !== 3 || box) KO(ruolo + ': ' + r + (box ? ' + riquadro' : '')); else ok(ruolo + ' dalla console: ' + r);
      s.stato.rete = s.stato.rete.filter(z => !/pipeline_euro|casi_gravi_aperti|cruscotto_persone/.test(z.dove));
      await chiudi(s);
    }

    // ── 5. titolare a 390 px ──
    const sm = await sessioneCome(browser, url, tit, 390);
    sessioni.push(sm);
    await cruscotto(sm);
    await sm.page.evaluate(() => { const d = document.querySelector('#tit-cruscotto details.cru-ruolo'); if (d) d.open = true; });
    const largo = await sm.page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    await sm.page.evaluate(() => document.getElementById('tit-cruscotto').scrollIntoView());
    await sm.page.screenshot({ path: path.join(CARTELLA_OUT, 'titolare-390.png') });
    if (largo[0] > largo[1] + 1) KO('390 px: scorrimento orizzontale ' + largo.join('/')); else ok('titolare a 390 px: niente scorrimento orizzontale (' + largo.join('/') + ')');

    // ── 6. senza sql/380 ──
    const sz = await sessioneCome(browser, url, tit, LARGHEZZA, true);
    sessioni.push(sz);
    await attendiQuiete(sz.stato, 1500);
    const z = await sz.page.evaluate(() => ({ box: (document.getElementById('tit-cruscotto') || {}).innerHTML || '', tam: !!document.querySelector('#tam-titolare .tam-card'), kpi: (document.getElementById('tit-k-completati') || {}).textContent }));
    if (z.box || !z.tam || z.kpi === '—') KO('senza sql/380: ' + JSON.stringify(z).slice(0, 200)); else ok('senza sql/380: nessun riquadro, «Cosa tocca a me» e tessere come prima (completati ' + z.kpi + ')');
    sz.stato.rete = sz.stato.rete.filter(r => !/cruscotto_titolare_attivo/.test(r.dove));

    sessioni.forEach(s => {
      s.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      s.stato.rete.filter(r => !rpcAttivaMancante(r)).forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
      s.stato.console.filter(t => !/404|403|Failed/.test(t)).forEach(t => KO('console: ' + t));
    });
    const bloccate = [...new Set([].concat(...sessioni.map(s => s.stato.bloccate)))];
    if (bloccate.length) ok('richieste esterne bloccate: ' + bloccate.join(', '));
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      psqlAdmin("update public.avvisi set stato = 'annullato', esito = 'fine prova F24.6', chiuso_il = now() where testo like " + q(SEGNO + '%') + " and stato = 'aperto'");
      if (idEvento) psqlAdmin("update public.eventi_sicurezza set stato = 'chiuso', chiuso_il = now(), chiuso_da_nome = 'Prova' where id = " + q(idEvento));
    } catch (e) { /* copia */ }
  }
  righe.forEach(r => console.log('ok: ' + r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
  process.exit(0);
})();
