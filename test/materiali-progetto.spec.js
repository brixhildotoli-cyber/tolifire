#!/usr/bin/env node
// Lavori in più sull'interfaccia (10/12): materiali del progetto tecnico a
// righe (js/17 MACROCATEGORIE_MATERIALI, disegnaMaterialiProgetto da
// preparaBozzaProgetto, «+ Aggiungi materiale», ✕), scritti nel campo
// nascosto mp-materiali = materiali_note, una riga «Categoria: tipologia».
// Nessun SQL nuovo.
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE e su una COPIA
// (SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>; con
// il database postgres il test non parte).
// Rappresentante a 390 px (telefono) e titolare a 1280 px:
//  1. nuovo progetto con 2 materiali, una riga tolta con ✕ e una lasciata
//     vuota → materiali_note di 2 righe; righe dentro lo schermo, ✕ che non
//     copre il menu (schermate in SMOKE_RISULTATI).
//  2. riaperto in modifica → stesse righe e categorie.
//  3. progetto vecchio con testo libero (più righe, «:» non di categoria,
//     riga vuota, spazi, virgolette) → righe con tutto il testo; salvato
//     senza toccare = invariato; toccata una riga = nessun testo perso.
//  4. bozza automatica: materiali scritti, pagina ricaricata, «Nuovo
//     progetto» → ripresi.
//  5. scheda del progetto (e del preventivo, titolare): materiali su righe
//     separate.
// Nessun errore JavaScript, in console o di rete.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=<copia> node materiali-progetto.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-materiali-progetto');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA MATERIALI';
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
// fattura di prova emessa nel passato: trigger delle fatture spenti solo per quell'istruzione (supabase_admin)
function psqlAdmin(sql) {
  const r = spawnSync(process.env.DOCKER || 'docker', ['exec', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', CONF.SMOKE_DB_NAME || 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
    { encoding: 'utf8', env: Object.assign({}, process.env, { PATH: process.env.PATH + ':' + path.join(os.homedir(), '.docker/bin') }) });
  if (r.status !== 0) throw new Error('psql: ' + (r.stderr || r.stdout).trim().slice(0, 300));
  return r.stdout.trim();
}


async function chiudi(s) { if (s.chiuso) return; s.chiuso = true; try { await s.contesto.close(); } catch (e) { /* già chiuso */ } }

// ── Prova: materiali del progetto tecnico a righe ──────────────────────
const DB_NOME = CONF.SMOKE_DB_NAME || 'postgres';
if (DB_NOME === 'postgres') fermati('serve una COPIA del database di prova (SMOKE_DB_NAME=<copia>), mai il database postgres');
const SUFFISSO = String(Date.now()).slice(-6);
const q = x => "'" + String(x).replace(/'/g, "''") + "'";
const NOME = x => ETICHETTA + ' ' + x + ' ' + SUFFISSO;
const MATERIALI_NUOVI = 'Viteria e fissaggi: viti a stella\nPorte REI e tagliafuoco: 4 porte REI 120';
// Testo libero di un progetto vecchio: più righe, «:» non di categoria, riga vuota, spazi, virgolette
const MATERIALI_VECCHI = '4 porte REI 120 a due ante\nNota: portare il campione del colore RAL 9010\n\n  Estintori : 3 da 6 kg a polvere  \nmaniglione antipanico "push bar" 90 cm\nchiudiporta aerei: 2 pezzi';

async function registraToast(s) {
  await s.page.evaluate(() => {
    window.__toast = [];
    const prima = toast;
    toast = function(m) { window.__toast.push(String(m)); return prima.apply(this, arguments); };
  });
}
async function prendiToast(s) { return s.page.evaluate(() => { const x = (window.__toast || []).slice(); if (window.__toast) window.__toast.length = 0; return x; }); }
async function scrivi(s, sel, testo) {
  await s.page.evaluate(sel => { document.querySelector(sel).value = ''; }, sel);
  await s.page.type(sel, testo);
}
async function premi(s, sel, attesa) {
  const ok = await s.page.evaluate(sel => { const b = document.querySelector(sel); if (!b) return false; b.click(); return true; }, sel);
  if (!ok) throw new Error('bottone non trovato: ' + sel);
  await attendiQuiete(s.stato, attesa || 900);
}
const finestraAperta = (s, id) => s.page.evaluate(id => ge(id).classList.contains('on'), id);
// Righe dei materiali come le vede chi compila: categoria scelta e tipologia scritta
const righeMateriali = s => s.page.evaluate(() => Array.from(document.querySelectorAll('#mp-materiali-righe .mp-mat-riga')).map(r => ({ categoria: r.querySelector('select').value, tipologia: r.querySelector('input').value })));
async function compilaRiga(s, n, categoria, tipologia) {
  const sel = '#mp-materiali-righe .mp-mat-riga:nth-child(' + n + ')';
  if (categoria) await s.page.select(sel + ' select', categoria);
  if (tipologia) await s.page.type(sel + ' input', tipologia);
}
const aggiungiRiga = s => premi(s, '#m-progetto button[onclick="aggiungiRigaMaterialeProgetto()"]', 200);
const togliRiga = (s, n) => premi(s, '#mp-materiali-righe .mp-mat-riga:nth-child(' + n + ') button', 200);
async function apriCliente(s, id) {
  await s.page.evaluate(id => openClienteDetail(id), id);
  await attendiQuiete(s.stato, 1500);
  await premi(s, '#pg-cliente-detail .tab[onclick*="cd-progetti"]', 1200);
}
async function salvaFinestraProgetto(s) {
  await s.page.evaluate(() => {
    // F15.17: se compare l'avviso del progetto doppio si crea comunque (come smoke.spec.js)
    window.__doppione = setInterval(() => { const m = document.getElementById('m-progetto-doppione'); if (m && m.classList.contains('on')) { ge('pdp-motivo').value = 'Prova automatica'; ge('pdp-crea').click(); } }, 100);
  });
  await premi(s, '#mp-salva', 2500);
  await s.page.waitForFunction(() => !ge('mp-salva').disabled, { timeout: 30000 });
  await attendiQuiete(s.stato, 800);
  await s.page.evaluate(() => clearInterval(window.__doppione));
}
const materialiDb = id => psql(`select coalesce(materiali_note, '<null>') from public.progetti_tecnici where id = ${q(id)}`);
// Testo (con a capo) del riquadro che segue un titolo, nella pagina visibile
function testoDopoTitolo(s, titolo) {
  return s.page.evaluate(titolo => {
    const t = Array.from(document.querySelectorAll('.page.on div')).find(d => d.children.length === 0 && d.textContent.trim() === titolo);
    const box = t && t.nextElementSibling;
    return box ? box.innerText : null;
  }, titolo);
}
function controllaErrori(s, chi, KO) {
  if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | '));
  if (s.stato.console.length) KO('errori in console (' + chi + '): ' + s.stato.console.slice(0, 5).join(' | '));
  if (s.stato.rete.length) KO('richieste in errore (' + chi + '): ' + JSON.stringify(s.stato.rete.slice(0, 5)));
}
const uguali = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo,capo_rappresentanti&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r && !u.capo_rappresentanti).sort((x, y) => String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), rap = primo('rappresentante'), com = primo('commerciale');
  if (!tit || !rap || !com) fermati('servono un titolare, un rappresentante e un commerciale attivi');
  const pdf = path.join(CARTELLA_OUT, 'allegato-prova.pdf');
  fs.writeFileSync(pdf, '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

  // Cliente del rappresentante con l'anagrafica completa (js/09 la chiede per i progetti)
  const cli = psql(`insert into public.clienti (ragione_sociale, rappresentante_id, stato, referente_nome, referente_telefono) values (${q(NOME('cliente'))}, ${q(rap.id)}, 'attivo', 'Mario Prova', '050 123456') returning id`).split('\n')[0];
  psql(`insert into public.sedi_cliente (cliente_id, tipo, via, citta) values (${q(cli)}, 'operativa', 'Via delle Prove 1', 'Pisa')`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    for (const [chi, u, larghezza] of [['rappresentante', rap, 390], ['titolare', tit, 1280]]) {
      const s = await apriSito(browser, url); sessioni.push(s);
      await s.page.setViewport({ width: larghezza, height: larghezza < 500 ? 844 : 900 });
      await login(s, u);
      await registraToast(s);
      const tag = chi + ' (' + larghezza + ' px)';
      // progetto vecchio con testo libero, uno per ruolo
      const vecchio = psql(`insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, materiali_note, stato)
        values (${q(cli)}, ${q(rap.id)}, ${q(NOME('vecchio ' + chi))}, 'Porte REI / tagliafuoco', 'Progetto vecchio (prova materiali)', ${q(MATERIALI_VECCHI)}, 'bozza') returning id`).split('\n')[0];
      psql(`insert into public.progetti_tecnici_allegati (progetto_id, nome_file, storage_path, mime_type, dimensione, caricato_da)
        values (${q(vecchio)}, 'rilievo.pdf', ${q('progetti/' + vecchio + '/rilievo.pdf')}, 'application/pdf', 1000, ${q(rap.id)})`);

      // ── 1. nuovo progetto con 2 materiali, una riga tolta con ✕ e una vuota ─
      await apriCliente(s, cli);
      await premi(s, '#btn-nuovo-progetto', 1500);
      if (!(await finestraAperta(s, 'm-progetto'))) { KO('1 ' + tag + ': la finestra del nuovo progetto non si apre'); await chiudi(s); continue; }
      let rr = await righeMateriali(s);
      if (!uguali(rr, [{ categoria: '', tipologia: '' }])) KO('1 ' + tag + ': all\'apertura righe ' + JSON.stringify(rr));
      const opzioni = await s.page.evaluate(() => Array.from(document.querySelectorAll('#mp-materiali-righe select option')).map(o => o.value).filter(Boolean));
      if (!uguali(opzioni, await s.page.evaluate(() => MACROCATEGORIE_MATERIALI))) KO('1 ' + tag + ': menu delle categorie ' + JSON.stringify(opzioni));
      const titolo = NOME('nuovo ' + chi);
      await scrivi(s, '#mp-titolo', titolo);
      await s.page.select('#mp-tipologia', 'Porte REI / tagliafuoco');
      await scrivi(s, '#mp-descrizione', 'Progetto di prova dei materiali a righe');
      await compilaRiga(s, 1, 'Viteria e fissaggi', 'viti a stella');
      await aggiungiRiga(s);
      await compilaRiga(s, 2, 'Porte REI e tagliafuoco', '4 porte REI 120');
      await aggiungiRiga(s);
      await compilaRiga(s, 3, 'Estintori', 'riga da togliere');
      await togliRiga(s, 3);
      await aggiungiRiga(s); // riga 3 vuota, lasciata così
      rr = await righeMateriali(s);
      const nascosto = await s.page.evaluate(() => v('mp-materiali'));
      if (rr.length !== 3 || nascosto !== MATERIALI_NUOVI) KO('1 ' + tag + ': dopo ✕ e riga vuota righe ' + JSON.stringify(rr) + ', campo nascosto ' + JSON.stringify(nascosto));
      // telefono: le righe stanno nello schermo e il ✕ non copre il menu
      const misure = await s.page.evaluate(() => Array.from(document.querySelectorAll('#mp-materiali-righe .mp-mat-riga')).map(r => {
        const b = r.querySelector('button').getBoundingClientRect(), se = r.querySelector('select').getBoundingClientRect(), i = r.querySelector('input').getBoundingClientRect(), c = r.getBoundingClientRect();
        return { dentro: c.right <= innerWidth + 0.5 && i.right <= c.right + 0.5, menuLibero: se.right <= b.left + 0.5, menu: Math.round(se.width), campo: Math.round(i.width) };
      }));
      if (misure.some(m => !m.dentro || !m.menuLibero || m.menu < 150 || m.campo < 200)) KO('1 ' + tag + ': righe dei materiali non leggibili ' + JSON.stringify(misure));
      await s.page.evaluate(() => document.querySelector('#mp-materiali-righe').scrollIntoView({ block: 'center' }));
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'materiali-' + chi + '-' + larghezza + 'px.png') });
      if (chi === 'rappresentante') {
        const input = await s.page.$('#mp-file');
        await input.uploadFile(pdf);
        await s.page.evaluate(() => ge('mp-file').dispatchEvent(new Event('change', { bubbles: true })));
      }
      await salvaFinestraProgetto(s);
      const idNuovo = psql(`select id from public.progetti_tecnici where titolo = ${q(titolo)}`);
      const salvato = idNuovo ? materialiDb(idNuovo) : null;
      if (salvato !== MATERIALI_NUOVI) KO('1 ' + tag + ': materiali_note salvato ' + JSON.stringify(salvato) + ' (toast ' + JSON.stringify(await prendiToast(s)) + ')');
      else righe.push('1. ' + tag + ': nuovo progetto, 2 materiali (+ una riga tolta con ✕ e una vuota) → materiali_note = 2 righe ' + JSON.stringify(salvato) + '; righe leggibili ' + JSON.stringify(misure.map(m => m.menu + '/' + m.campo + ' px')));

      if (idNuovo) {
        // ── 2. riaperto in modifica: righe e scelte uguali ─────────────────
        await apriCliente(s, cli);
        await s.page.evaluate(id => modificaProgetto(id), idNuovo);
        await attendiQuiete(s.stato, 1200);
        rr = await righeMateriali(s);
        const attese = [{ categoria: 'Viteria e fissaggi', tipologia: 'viti a stella' }, { categoria: 'Porte REI e tagliafuoco', tipologia: '4 porte REI 120' }];
        if (!uguali(rr, attese)) KO('2 ' + tag + ': riaperto in modifica righe ' + JSON.stringify(rr));
        else righe.push('2. ' + tag + ': riaperto in modifica, stesse 2 righe con le stesse categorie');
        await s.page.evaluate(() => closeM('m-progetto'));

        // ── 5. scheda del progetto: materiali su righe separate ─────────────
        await s.page.evaluate(id => openProgettoDetail(id), idNuovo);
        await attendiQuiete(s.stato, 1500);
        const scheda = await testoDopoTitolo(s, 'Materiali necessari');
        const lineeScheda = String(scheda || '').split('\n').map(x => x.trim()).filter(Boolean);
        if (!uguali(lineeScheda, MATERIALI_NUOVI.split('\n'))) KO('5 ' + tag + ': scheda del progetto, materiali ' + JSON.stringify(scheda));
        else righe.push('5. ' + tag + ': scheda del progetto, «Materiali necessari» su 2 righe separate');
        await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'scheda-progetto-' + chi + '-' + larghezza + 'px.png'), fullPage: false });
      }

      // ── 3. progetto vecchio con testo libero ──────────────────────────────
      await apriCliente(s, cli);
      await s.page.evaluate(id => modificaProgetto(id), vecchio);
      await attendiQuiete(s.stato, 1200);
      rr = await righeMateriali(s);
      const attesiVecchi = [
        { categoria: '', tipologia: '4 porte REI 120 a due ante' },
        { categoria: '', tipologia: 'Nota: portare il campione del colore RAL 9010' },
        { categoria: 'Estintori', tipologia: '3 da 6 kg a polvere' },
        { categoria: '', tipologia: 'maniglione antipanico "push bar" 90 cm' },
        { categoria: '', tipologia: 'chiudiporta aerei: 2 pezzi' }];
      if (!uguali(rr, attesiVecchi)) KO('3 ' + tag + ': testo vecchio riaperto come righe ' + JSON.stringify(rr));
      else righe.push('3. ' + tag + ': progetto vecchio riaperto: 5 righe con il testo (anche «Nota:», «chiudiporta aerei:» e le virgolette), «Estintori : …» riconosciuto come categoria');
      await salvaFinestraProgetto(s);
      let dopo = materialiDb(vecchio);
      if (dopo !== MATERIALI_VECCHI) KO('3 ' + tag + ': salvato senza toccare i materiali, testo cambiato: ' + JSON.stringify(dopo));
      else righe.push('   salvato senza toccare i materiali: materiali_note invariato (anche riga vuota e spazi)');
      // toccando una riga: nessun testo perso (solo righe vuote e spazi tolti)
      await apriCliente(s, cli);
      await s.page.evaluate(id => modificaProgetto(id), vecchio);
      await attendiQuiete(s.stato, 1200);
      await s.page.focus('#mp-materiali-righe .mp-mat-riga:nth-child(1) input');
      await s.page.keyboard.press('End');
      await s.page.keyboard.type(' (verniciate)');
      await salvaFinestraProgetto(s);
      dopo = materialiDb(vecchio);
      const atteso = '4 porte REI 120 a due ante (verniciate)\nNota: portare il campione del colore RAL 9010\nEstintori: 3 da 6 kg a polvere\nmaniglione antipanico "push bar" 90 cm\nchiudiporta aerei: 2 pezzi';
      if (dopo !== atteso) KO('3 ' + tag + ': toccata una riga del testo vecchio, salvato ' + JSON.stringify(dopo));
      else righe.push('   toccata una riga: testo conservato riga per riga (tolti solo riga vuota e spazi, «Estintori : » diventa «Estintori: »)');

      // ── 4. bozza automatica: scrivi, ricarica, riapri ──────────────────────
      await apriCliente(s, cli);
      await premi(s, '#btn-nuovo-progetto', 1500);
      await scrivi(s, '#mp-titolo', NOME('bozza ' + chi));
      await compilaRiga(s, 1, 'Luci di emergenza', '6 lampade SE 1 h');
      await aggiungiRiga(s);
      await compilaRiga(s, 2, 'Segnaletica e cartelli', 'cartelli uscita');
      await attendi(1500); // la bozza si salva 0,8 s dopo l'ultima battuta
      await s.page.reload({ waitUntil: 'load' });
      await s.page.waitForFunction(() => typeof ROLE !== 'undefined' && ROLE && typeof ME !== 'undefined' && ME && document.querySelector('.page.on'), { timeout: 30000 });
      await attendiQuiete(s.stato, 1500);
      await registraToast(s);
      await apriCliente(s, cli);
      await premi(s, '#btn-nuovo-progetto', 1500);
      rr = await righeMateriali(s);
      const tit2 = await s.page.evaluate(() => v('mp-titolo'));
      if (!uguali(rr, [{ categoria: 'Luci di emergenza', tipologia: '6 lampade SE 1 h' }, { categoria: 'Segnaletica e cartelli', tipologia: 'cartelli uscita' }]) || tit2 !== NOME('bozza ' + chi)) KO('4 ' + tag + ': bozza dopo il ricaricamento: titolo ' + tit2 + ', righe ' + JSON.stringify(rr));
      else righe.push('4. ' + tag + ': bozza automatica: dopo il ricaricamento della pagina «Nuovo progetto» riprende titolo e le 2 righe dei materiali');
      await s.page.evaluate(() => { cancellaBozzaProgetto(); closeM('m-progetto'); });

      // ── 5b. preventivo del progetto (titolare): materiali su righe separate ─
      if (chi === 'titolare' && idNuovo) {
        const prev = psql(`insert into public.preventivi (cliente_id, commerciale_id, progetto_tecnico_id, stato, note) values (${q(cli)}, ${q(com.id)}, ${q(idNuovo)}, 'bozza', ${q(ETICHETTA)}) returning id`).split('\n')[0];
        await s.page.evaluate(id => openPreventivoDetail(id), prev);
        await attendiQuiete(s.stato, 2000);
        const pv = await testoDopoTitolo(s, 'Materiali o note ricevute');
        const lineePv = String(pv || '').split('\n').map(x => x.trim()).filter(Boolean);
        if (!uguali(lineePv, MATERIALI_NUOVI.split('\n'))) KO('5 ' + tag + ': scheda del preventivo, materiali ' + JSON.stringify(pv));
        else righe.push('5. ' + tag + ': scheda del preventivo, «Materiali o note ricevute» su 2 righe separate');
        await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'preventivo-titolare.png') });
      }
      controllaErrori(s, tag, KO);
      await chiudi(s);
    }
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      psql(`delete from public.preventivi where cliente_id = ${q(cli)}`);
      psql(`delete from public.progetti_tecnici where cliente_id = ${q(cli)}`);
      psql(`delete from public.sedi_cliente where cliente_id = ${q(cli)}`);
      psql(`delete from public.clienti where id = ${q(cli)}`);
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK');
  process.exit(0);
})();
