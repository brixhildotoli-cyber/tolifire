#!/usr/bin/env node
// Lavori in più sull'interfaccia (10/12): anagrafica obbligatoria del
// rappresentante (js/09 saveCli, segnaObbligatoriClienteRappresentante,
// anagraficaClientePerProgettoCompleta; agganci in js/17 apriNuovoProgetto,
// inviaProgettoAUfficioTecnico, inviaProgettoAlCommerciale e js/67
// inviaProgettoConSmistamento). Nessun SQL nuovo.
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE e su una COPIA
// (SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>; con
// il database postgres il test non parte). Le regole di smistamento della
// copia devono essere spente: il test accende la regola 1 e la rispegne.
//  A. rappresentante, nuovo cliente: asterischi su Referente, Telefono,
//     Via / Piazza e tab Sedi; solo ragione sociale → non si salva, messaggio
//     con referente, telefono e sede; senza sede → tab Sedi; città senza via
//     → sede non aggiunta («Inserisci anche la via della sede»), né col
//     bottone né al salvataggio; completato con «Aggiungi sede» → salvato.
//  B. sede scritta senza premere «Aggiungi sede» → aggiunta da sé, salvato.
//  B2. sede scritta in «Nuovo cliente» chiuso con Annulla: non finisce nel
//     cliente modificato dopo né in un secondo «Nuovo cliente».
//  La finestra del cliente si apre sempre sul tab Anagrafica con i campi
//  della sede nuova vuoti (Nuovo cliente, Modifica, tutti i ruoli).
//  C. cliente vecchio incompleto: «+ Nuovo progetto» bloccato (toast e
//     conferma con cosa manca); Annulla = nessuna finestra; OK = scheda del
//     cliente in modifica.
//  E. modifica del cliente vecchio: non si salva finché non è completo.
//  D. progetto in bozza di un cliente incompleto: ogni bottone d'invio
//     visibile (scheda cliente e pagina Progetti) bloccato, nessuna conferma
//     d'invio, stato bozza; con OK si apre la scheda del cliente.
//  F. cliente completato: «+ Nuovo progetto» apre la finestra; «🔧 Invia a
//     ufficio tecnico» e «📤 Invia ad Acquisti» inviano come prima.
//  D2/F4. smistamento acceso: «📤 Invia il progetto» bloccato sul cliente
//     incompleto, inviato dopo il completamento.
//  G. titolare e segreteria: nessun asterisco, cliente con sola ragione
//     sociale salvato, sede con la sola città aggiunta come prima; titolare:
//     nessun blocco su Nuovo progetto e invio.
// Nessun errore JavaScript o in console in tutte le sessioni.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=<copia> node anagrafica-rappresentante.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-anagrafica-rappresentante');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA INTERFACCIA';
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

// ── Prova: anagrafica obbligatoria del rappresentante ──────────────────
const DB_NOME = CONF.SMOKE_DB_NAME || 'postgres';
if (DB_NOME === 'postgres') fermati('serve una COPIA del database di prova (SMOKE_DB_NAME=<copia>), mai il database postgres');
const SUFFISSO = String(Date.now()).slice(-6);
const q = x => "'" + String(x).replace(/'/g, "''") + "'";
const NOME = x => ETICHETTA + ' ' + x + ' ' + SUFFISSO;
const RE_ANAGRAFICA = /anagrafica del cliente completa/;
const RE_INVIO = /^Inviare il progetto|^📤 Inviare il progetto/;

// Tiene i messaggi di toast() (js/01) per controllarli dopo ogni passo
async function registraToast(s) {
  await s.page.evaluate(() => {
    window.__toast = [];
    const prima = toast;
    toast = function(m) { window.__toast.push(String(m)); return prima.apply(this, arguments); };
  });
}
async function prendiToast(s) { return s.page.evaluate(() => { const x = window.__toast.slice(); window.__toast.length = 0; return x; }); }
function prendiDialoghi(s) { const x = s.stato.dialoghi.slice(); s.stato.dialoghi.length = 0; return x; }
async function scrivi(s, sel, testo) {
  await s.page.evaluate(sel => { const el = document.querySelector(sel); el.value = ''; }, sel);
  await s.page.type(sel, testo);
}
async function premi(s, sel, attesa) {
  const ok = await s.page.evaluate(sel => { const b = document.querySelector(sel); if (!b) return false; b.click(); return true; }, sel);
  if (!ok) throw new Error('bottone non trovato: ' + sel);
  await attendiQuiete(s.stato, attesa || 900);
}
async function tabCliente(s, idTab) { await premi(s, '#m-cli .tab[onclick*="' + idTab + '"]', 200); }
// «Nuovo cliente»: la finestra deve aprirsi sempre sul tab Anagrafica con i campi della sede nuova vuoti
const APERTURE_SBAGLIATE = [];
async function controllaApertura(s, dove) {
  const x = await s.page.evaluate(() => ({ tab: ['mct-ana', 'mct-fat', 'mct-sedi'].find(id => ge(id).classList.contains('on')),
    sede: ['ns-nome', 'ns-via', 'ns-civ', 'ns-cap', 'ns-cit', 'ns-prov', 'ns-zona'].map(id => v(id)).join('') }));
  if (x.tab !== 'mct-ana' || x.sede) APERTURE_SBAGLIATE.push(dove + ': tab ' + x.tab + ', campi della sede nuova «' + x.sede + '»');
  return x;
}
async function nuovoCliente(s, dove) {
  await s.page.evaluate(() => openNewCli());
  await attendiQuiete(s.stato, 600);
  return controllaApertura(s, dove || 'Nuovo cliente');
}
const salvaCliente = s => premi(s, '#m-cli button[onclick="saveCli()"]', 1500);
const finestraAperta = (s, id) => s.page.evaluate(id => ge(id).classList.contains('on'), id);
const tabAttivo = s => s.page.evaluate(() => ['mct-ana', 'mct-fat', 'mct-sedi'].find(id => ge(id).classList.contains('on')));
function asterischi(s) {
  return s.page.evaluate(() => {
    const lab = id => ge(id).closest('.f').querySelector('label').textContent.trim();
    return { referente: lab('mc4'), telefono: lab('mc5'), via: lab('ns-via'), sedi: document.querySelector('#m-cli .tab[onclick*="mct-sedi"]').firstChild.nodeValue.trim() };
  });
}
// Bottoni d'invio visibili sulle schede dei progetti (contenitore: scheda cliente o pagina Progetti)
async function bottoniInvio(s, contenitore, titolo) {
  return s.page.evaluate((contenitore, titolo) => {
    const card = Array.from(document.querySelectorAll('#' + contenitore + ' .card')).find(c => c.innerText.includes(titolo));
    if (!card) return null;
    return Array.from(card.querySelectorAll('button')).filter(b => /invia|richiedi verifica/i.test(b.textContent) && b.offsetParent !== null).map(b => b.textContent.trim().replace(/\s+/g, ' '));
  }, contenitore, titolo);
}
async function premiInvio(s, contenitore, titolo, testo) {
  const ok = await s.page.evaluate((contenitore, titolo, testo) => {
    const card = Array.from(document.querySelectorAll('#' + contenitore + ' .card')).find(c => c.innerText.includes(titolo));
    const b = card && Array.from(card.querySelectorAll('button')).find(b => b.textContent.trim().replace(/\s+/g, ' ') === testo);
    if (!b) return false;
    b.click();
    return true;
  }, contenitore, titolo, testo);
  if (!ok) throw new Error('bottone «' + testo + '» non trovato per ' + titolo);
  await attendiQuiete(s.stato, 1500);
}
const statoProgetto = id => psql(`select stato from public.progetti_tecnici where id = ${q(id)}`);
function creaProgetto(cli, rapId, caricatoDa, titolo) {
  const id = psql(`insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato)
    values (${q(cli)}, ${q(rapId)}, ${q(titolo)}, 'porte_rei', 'Sostituzione porte REI 120 (prova interfaccia)', 'bozza') returning id`).split('\n')[0];
  psql(`insert into public.progetti_tecnici_allegati (progetto_id, nome_file, storage_path, mime_type, dimensione, caricato_da)
    values (${q(id)}, 'rilievo.pdf', ${q('progetti/' + id + '/rilievo.pdf')}, 'application/pdf', 1000, ${q(caricatoDa)})`);
  return id;
}
async function apriCliente(s, id) {
  await s.page.evaluate(id => openClienteDetail(id), id);
  await attendiQuiete(s.stato, 1500);
  // tab «📐 Progetti tecnici» della scheda cliente (lì «+ Nuovo progetto» e i bottoni d'invio)
  await premi(s, '#pg-cliente-detail .tab[onclick*="cd-progetti"]', 1200);
  await s.page.waitForFunction(() => !/Caricamento/.test((ge('cd-progetti-lista') || {}).innerText || ''), { timeout: 20000 }).catch(() => {});
}
async function apriPaginaProgetti(s) {
  await s.page.evaluate(() => gotoPage('progetti'));
  await attendiQuiete(s.stato, 1500);
  await s.page.waitForFunction(() => !/Caricamento/.test((ge('progetti-lista') || {}).innerText || ''), { timeout: 20000 }).catch(() => {});
}
function controllaErrori(s, chi, KO, benigni) {
  if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | '));
  if (s.stato.console.length) KO('errori in console (' + chi + '): ' + s.stato.console.slice(0, 5).join(' | '));
  const rete = s.stato.rete.filter(x => !(benigni && benigni(x)));
  if (rete.length) KO('richieste in errore (' + chi + '): ' + JSON.stringify(rete.slice(0, 5)));
}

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
  const tit = primo('titolare'), rap = primo('rappresentante'), seg = primo('segreteria');
  if (!tit || !rap || !seg) fermati('servono un titolare, un rappresentante e una segreteria attivi');
  const regoleAccese = psql("select count(*) from public.regole_smistamento where attiva");
  if (regoleAccese !== '0') fermati('le regole di smistamento della copia devono partire spente (accese: ' + regoleAccese + ')');

  // Clienti vecchi del rappresentante, incompleti (solo ragione sociale)
  const cliVecchio = psql(`insert into public.clienti (ragione_sociale, rappresentante_id, stato) values (${q(NOME('vecchio'))}, ${q(rap.id)}, 'attivo') returning id`).split('\n')[0];
  const cliSmist = psql(`insert into public.clienti (ragione_sociale, rappresentante_id, stato) values (${q(NOME('smistamento'))}, ${q(rap.id)}, 'attivo') returning id`).split('\n')[0];
  const pr1 = creaProgetto(cliVecchio, rap.id, rap.id, NOME('progetto 1'));
  const pr2 = creaProgetto(cliVecchio, rap.id, rap.id, NOME('progetto 2'));
  const pr3 = creaProgetto(cliSmist, rap.id, rap.id, NOME('progetto 3'));

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    // ── A. rappresentante: nuovo cliente ─────────────────────────────────
    const r = await apriSito(browser, url); sessioni.push(r);
    await login(r, rap);
    await registraToast(r);
    await nuovoCliente(r);
    const ast = await asterischi(r);
    if (ast.referente !== 'Referente *' || ast.telefono !== 'Telefono *' || ast.via !== 'Via / Piazza *' || ast.sedi !== 'Sedi *') KO('A: asterischi del rappresentante: ' + JSON.stringify(ast));
    else righe.push('A. rappresentante, nuovo cliente: asterischi su Referente, Telefono, Via / Piazza e tab Sedi');
    await scrivi(r, '#mc1', NOME('nuovo A'));
    await salvaCliente(r);
    let t = await prendiToast(r);
    let n = psql(`select count(*) from public.clienti where ragione_sociale = ${q(NOME('nuovo A'))}`);
    const msgA = t.find(x => /Per salvare il cliente/.test(x)) || '';
    if (n !== '0' || !/il referente/.test(msgA) || !/il telefono/.test(msgA) || !/una sede con via e città/.test(msgA) || !(await finestraAperta(r, 'm-cli')) || (await tabAttivo(r)) !== 'mct-ana') {
      KO('A1: solo ragione sociale: clienti ' + n + ', toast ' + JSON.stringify(t) + ', tab ' + (await tabAttivo(r)));
    } else righe.push('   solo ragione sociale: non si salva, finestra aperta sul tab Anagrafica, «' + msgA + '»');
    await tabCliente(r, 'mct-ana');
    await scrivi(r, '#mc4', 'Mario Prova');
    await scrivi(r, '#mc5', '050 1234567');
    await salvaCliente(r);
    t = await prendiToast(r);
    const msgA2 = t.find(x => /Per salvare il cliente/.test(x)) || '';
    if (psql(`select count(*) from public.clienti where ragione_sociale = ${q(NOME('nuovo A'))}`) !== '0' || /referente|telefono/.test(msgA2) || !/sede/.test(msgA2) || (await tabAttivo(r)) !== 'mct-sedi') KO('A2: senza sede: ' + JSON.stringify(t) + ' tab ' + (await tabAttivo(r)));
    else righe.push('   con referente e telefono, senza sede: non si salva, apre il tab Sedi, «' + msgA2 + '»');
    // città senza via: per il rappresentante la sede non si aggiunge, né col bottone né al salvataggio
    await scrivi(r, '#ns-cit', 'Pisa');
    await premi(r, '#mct-sedi button[onclick="addSede()"]', 300);
    t = await prendiToast(r);
    let sediA3 = await r.page.evaluate(() => pendingSedi.length);
    if (sediA3 !== 0 || !t.some(x => /Inserisci anche la via della sede/.test(x))) KO('A3: città senza via con «Aggiungi sede»: sedi ' + sediA3 + ' ' + JSON.stringify(t));
    else righe.push('   solo città senza via, «Aggiungi sede»: non aggiunta («Inserisci anche la via della sede»)');
    await salvaCliente(r);
    t = await prendiToast(r);
    sediA3 = await r.page.evaluate(() => pendingSedi.length);
    if (sediA3 !== 0 || psql(`select count(*) from public.clienti where ragione_sociale = ${q(NOME('nuovo A'))}`) !== '0' || !t.some(x => /Inserisci anche la via della sede/.test(x)) || (await tabAttivo(r)) !== 'mct-sedi') KO('A3: città senza via al salvataggio: sedi ' + sediA3 + ' ' + JSON.stringify(t));
    else righe.push('   solo città senza via, «Salva cliente»: non si salva, sede non aggiunta, resta sul tab Sedi');
    await scrivi(r, '#ns-via', 'Via delle Prove');
    await scrivi(r, '#ns-civ', '1');
    await scrivi(r, '#ns-cit', 'Pisa');
    await premi(r, '#mct-sedi button[onclick="addSede()"]', 300);
    await salvaCliente(r);
    t = await prendiToast(r);
    let dbA = psql(`select c.rappresentante_id || '|' || coalesce(c.referente_nome,'') || '|' || coalesce(c.referente_telefono,'') || '|' || (select string_agg(coalesce(s.via,'') || ',' || coalesce(s.citta,''), ';') from public.sedi_cliente s where s.cliente_id = c.id) from public.clienti c where c.ragione_sociale = ${q(NOME('nuovo A'))}`);
    if (dbA !== rap.id + '|Mario Prova|050 1234567|Via delle Prove,Pisa' || (await finestraAperta(r, 'm-cli'))) KO('A4: completato: ' + dbA + ' toast ' + JSON.stringify(t));
    else righe.push('   completato (sede con «Aggiungi sede»): salvato, «' + t.filter(x => /Cliente/.test(x)).join(' ') + '», sede Via delle Prove, Pisa');

    // ── B. sede scritta senza premere «Aggiungi sede» ────────────────────
    await nuovoCliente(r);
    await scrivi(r, '#mc1', NOME('nuovo B'));
    await scrivi(r, '#mc4', 'Lucia Prova');
    await scrivi(r, '#mc5', '0583 765432');
    await tabCliente(r, 'mct-sedi');
    await scrivi(r, '#ns-via', 'Via Roma');
    await scrivi(r, '#ns-cit', 'Lucca');
    await salvaCliente(r);
    t = await prendiToast(r);
    const dbB = psql(`select (select string_agg(coalesce(s.via,'') || ',' || coalesce(s.citta,''), ';') from public.sedi_cliente s where s.cliente_id = c.id) from public.clienti c where c.ragione_sociale = ${q(NOME('nuovo B'))}`);
    if (dbB !== 'Via Roma,Lucca' || (await finestraAperta(r, 'm-cli'))) KO('B: sede non aggiunta col bottone: ' + dbB + ' toast ' + JSON.stringify(t));
    else righe.push('B. sede scritta senza «Aggiungi sede»: aggiunta da sé e cliente salvato (' + t.join(' / ') + ')');

    // ── B2. sede scritta in una finestra chiusa con «Annulla» ────────────
    // I campi della sede nuova non si svuotano aprendo un altro cliente
    // (openNewCli e editCli non toccano ns-*): con l'aggiunta automatica la
    // sede finirebbe, senza che si veda, nel cliente salvato dopo.
    const idA = psql(`select id from public.clienti where ragione_sociale = ${q(NOME('nuovo A'))}`);
    await nuovoCliente(r);
    await tabCliente(r, 'mct-sedi');
    await scrivi(r, '#ns-via', 'Via Residuo');
    await scrivi(r, '#ns-cit', 'Vicopisano');
    await premi(r, '#m-cli button[onclick="closeM(\'m-cli\')"]', 300);
    await r.page.evaluate(id => editCliById(id), idA);
    await attendiQuiete(r.stato, 1200);
    await controllaApertura(r, 'Modifica dopo Annulla');
    const residuo = await r.page.evaluate(() => v('ns-via') + '|' + v('ns-cit'));
    await salvaCliente(r);
    t = await prendiToast(r);
    const sediDopo = psql(`select string_agg(via || ',' || citta, ';' order by via) from public.sedi_cliente where cliente_id = ${q(idA)}`);
    if (sediDopo !== 'Via delle Prove,Pisa') KO('B2 (DIFETTO): sede scritta in un altro cliente e chiusa con Annulla, riaprendo «' + NOME('nuovo A') + '» i campi della sede nuova contengono ancora «' + residuo + '» e «Salva cliente» la aggiunge da sé: sedi ora ' + sediDopo + ' (toast ' + JSON.stringify(t) + ')');
    else righe.push('B2. sede scritta in un\'altra finestra chiusa con Annulla: non finisce nel cliente modificato dopo');
    psql(`delete from public.sedi_cliente where cliente_id = ${q(idA)} and via = 'Via Residuo'`);
    await r.page.evaluate(() => closeM('m-cli'));
    // idem con un secondo «Nuovo cliente»
    await nuovoCliente(r);
    await tabCliente(r, 'mct-sedi');
    await scrivi(r, '#ns-via', 'Via Residuo Due');
    await scrivi(r, '#ns-cit', 'Calci');
    await premi(r, '#m-cli button[onclick="closeM(\'m-cli\')"]', 300);
    const ap = await nuovoCliente(r, 'secondo Nuovo cliente dopo Annulla');
    await scrivi(r, '#mc1', NOME('nuovo C'));
    await scrivi(r, '#mc4', 'Carla Prova');
    await scrivi(r, '#mc5', '050 999888');
    await tabCliente(r, 'mct-sedi');
    await scrivi(r, '#ns-via', 'Via Giusta');
    await scrivi(r, '#ns-cit', 'Buti');
    await premi(r, '#mct-sedi button[onclick="addSede()"]', 300);
    await salvaCliente(r);
    t = await prendiToast(r);
    const sediC = psql(`select string_agg(s.via || ',' || s.citta, ';' order by s.via) from public.sedi_cliente s join public.clienti c on c.id = s.cliente_id where c.ragione_sociale = ${q(NOME('nuovo C'))}`);
    if (sediC !== 'Via Giusta,Buti' || ap.sede) KO('B2 (secondo Nuovo cliente): campi riaperti «' + ap.sede + '», sedi salvate ' + sediC + ' ' + JSON.stringify(t));
    else righe.push('    idem con un secondo «Nuovo cliente»: campi della sede vuoti, salvata solo la sede giusta (Via Giusta, Buti)');

    // ── C. cliente vecchio incompleto: «Nuovo progetto» bloccato ─────────
    await apriCliente(r, cliVecchio);
    prendiDialoghi(r); await prendiToast(r);
    r.stato.rifiutaConfirm = true;
    await premi(r, '#btn-nuovo-progetto', 1200);
    let d = prendiDialoghi(r); t = await prendiToast(r);
    const okC1 = d.length === 1 && RE_ANAGRAFICA.test(d[0]) && /Manca: referente, telefono, una sede con via e città/.test(d[0]) && t.some(x => /Prima completa l.anagrafica del cliente: manca referente, telefono, una sede con via e città/.test(x));
    if (!okC1 || (await finestraAperta(r, 'm-progetto')) || (await finestraAperta(r, 'm-cli'))) KO('C1: Nuovo progetto (Annulla): dialoghi ' + JSON.stringify(d) + ' toast ' + JSON.stringify(t));
    else righe.push('C. cliente vecchio incompleto, «+ Nuovo progetto»: bloccato, «' + t[t.length - 1] + '»; con Annulla nessuna finestra');
    r.stato.rifiutaConfirm = false;
    await premi(r, '#btn-nuovo-progetto', 1500);
    d = prendiDialoghi(r); await prendiToast(r);
    const idModale = await r.page.evaluate(() => v('mc-edit-id'));
    await controllaApertura(r, 'scheda aperta dall\'avviso di Nuovo progetto');
    if (d.length !== 1 || !RE_ANAGRAFICA.test(d[0]) || !(await finestraAperta(r, 'm-cli')) || idModale !== cliVecchio || (await finestraAperta(r, 'm-progetto'))) KO('C2: Nuovo progetto (OK): dialoghi ' + JSON.stringify(d) + ' scheda ' + idModale);
    else righe.push('   con OK: si apre la scheda del cliente in modifica (nessun progetto)');
    await r.page.screenshot({ path: path.join(CARTELLA_OUT, 'C-scheda-cliente-aperta.png') });

    // ── E. modifica del cliente vecchio: non si salva finché non è completo ─
    await salvaCliente(r);
    t = await prendiToast(r);
    let dbE = psql(`select coalesce(referente_nome,'') || '|' || coalesce(referente_telefono,'') || '|' || (select count(*) from public.sedi_cliente where cliente_id = ${q(cliVecchio)}) from public.clienti where id = ${q(cliVecchio)}`);
    if (dbE !== '||0' || !t.some(x => /il referente, il telefono, una sede con via e città/.test(x)) || !(await finestraAperta(r, 'm-cli'))) KO('E1: modifica senza dati: ' + dbE + ' ' + JSON.stringify(t));
    else righe.push('E. modifica del cliente vecchio senza dati: non si salva («' + t.find(x => /Per salvare/.test(x)) + '»)');
    await tabCliente(r, 'mct-ana');
    await scrivi(r, '#mc4', 'Anna Prova');
    await salvaCliente(r);
    t = await prendiToast(r);
    dbE = psql(`select coalesce(referente_nome,'') from public.clienti where id = ${q(cliVecchio)}`);
    if (dbE !== '' || !t.some(x => /Per salvare il cliente inserisci il telefono, una sede/.test(x))) KO('E2: solo referente: ' + dbE + ' ' + JSON.stringify(t));
    else righe.push('   con il solo referente: non si salva («' + t.find(x => /Per salvare/.test(x)) + '»)');
    await tabCliente(r, 'mct-ana');
    await scrivi(r, '#mc5', '050 7654321');
    await tabCliente(r, 'mct-sedi');
    await scrivi(r, '#ns-via', 'Via Vecchia');
    await scrivi(r, '#ns-cit', 'Cascina');
    await premi(r, '#mct-sedi button[onclick="addSede()"]', 300);
    await salvaCliente(r);
    t = await prendiToast(r);
    dbE = psql(`select coalesce(referente_nome,'') || '|' || coalesce(referente_telefono,'') || '|' || (select string_agg(via || ',' || citta, ';') from public.sedi_cliente where cliente_id = ${q(cliVecchio)}) from public.clienti where id = ${q(cliVecchio)}`);
    if (dbE !== 'Anna Prova|050 7654321|Via Vecchia,Cascina' || (await finestraAperta(r, 'm-cli'))) KO('E3: completato: ' + dbE + ' ' + JSON.stringify(t));
    else righe.push('   completato: salvato («' + t.filter(x => /Cliente/.test(x)).join(' ') + '»)');

    // ── D. invio bloccato: progetto in bozza del cliente incompleto cliSmist ─
    // (bottoni della scheda cliente e della pagina Progetti)
    const titolo3 = NOME('progetto 3');
    await apriCliente(r, cliSmist);
    let bottoni = await bottoniInvio(r, 'cd-progetti-lista', titolo3);
    righe.push('D. progetto in bozza del cliente incompleto, scheda cliente, bottoni: ' + JSON.stringify(bottoni));
    if (!bottoni || !bottoni.length) KO('D: nessun bottone di invio nella scheda cliente');
    for (const b of bottoni || []) {
      prendiDialoghi(r); await prendiToast(r);
      r.stato.rifiutaConfirm = true;
      await premiInvio(r, 'cd-progetti-lista', titolo3, b);
      d = prendiDialoghi(r); t = await prendiToast(r);
      const st = statoProgetto(pr3);
      if (st !== 'bozza' || d.length !== 1 || !RE_ANAGRAFICA.test(d[0]) || d.some(x => RE_INVIO.test(x)) || !t.some(x => /Prima completa/.test(x))) KO('D: «' + b + '» non bloccato: stato ' + st + ' dialoghi ' + JSON.stringify(d) + ' toast ' + JSON.stringify(t));
      else righe.push('   «' + b + '»: bloccato (stato bozza, avviso dell\'anagrafica, nessuna conferma d\'invio)');
    }
    r.stato.rifiutaConfirm = false;
    await apriPaginaProgetti(r);
    bottoni = await bottoniInvio(r, 'progetti-lista', titolo3);
    righe.push('   pagina Progetti, bottoni: ' + JSON.stringify(bottoni));
    if (!bottoni || !bottoni.length) KO('D: nessun bottone di invio nella pagina Progetti');
    for (const b of bottoni || []) {
      prendiDialoghi(r); await prendiToast(r);
      r.stato.rifiutaConfirm = true;
      await premiInvio(r, 'progetti-lista', titolo3, b);
      d = prendiDialoghi(r); t = await prendiToast(r);
      const st = statoProgetto(pr3);
      if (st !== 'bozza' || d.length !== 1 || !RE_ANAGRAFICA.test(d[0]) || d.some(x => RE_INVIO.test(x))) KO('D: pagina Progetti «' + b + '» non bloccato: stato ' + st + ' dialoghi ' + JSON.stringify(d));
      else righe.push('   «' + b + '»: bloccato');
    }
    // con OK sull'avviso si apre la scheda del cliente
    r.stato.rifiutaConfirm = false;
    await premiInvio(r, 'progetti-lista', titolo3, bottoni[0]);
    d = prendiDialoghi(r);
    if (!(await finestraAperta(r, 'm-cli')) || (await r.page.evaluate(() => v('mc-edit-id'))) !== cliSmist || statoProgetto(pr3) !== 'bozza') KO('D: con OK non si apre la scheda del cliente: ' + JSON.stringify(d));
    else righe.push('   con OK sull\'avviso: si apre la scheda del cliente da completare');
    await r.page.evaluate(() => closeM('m-cli'));

    // ── F. cliente completato: crea e invio come prima ───────────────────
    await apriCliente(r, cliVecchio);
    prendiDialoghi(r); await prendiToast(r);
    await premi(r, '#btn-nuovo-progetto', 1500);
    d = prendiDialoghi(r);
    if (!(await finestraAperta(r, 'm-progetto')) || d.some(x => RE_ANAGRAFICA.test(x))) KO('F1: Nuovo progetto sul cliente completo: ' + JSON.stringify(d));
    else righe.push('F. cliente completato: «+ Nuovo progetto» apre la finestra del progetto');
    await r.page.evaluate(() => closeM('m-progetto'));
    const titolo1 = NOME('progetto 1'), titolo2 = NOME('progetto 2');
    bottoni = await bottoniInvio(r, 'cd-progetti-lista', titolo1);
    righe.push('   bottoni del progetto 1: ' + JSON.stringify(bottoni));
    prendiDialoghi(r);
    await premiInvio(r, 'cd-progetti-lista', titolo1, '🔧 Invia a ufficio tecnico');
    d = prendiDialoghi(r);
    if (statoProgetto(pr1) !== 'in_verifica_tecnica' || d.some(x => RE_ANAGRAFICA.test(x))) KO('F2: invio all\'ufficio tecnico: ' + statoProgetto(pr1) + ' ' + JSON.stringify(d));
    else righe.push('   «🔧 Invia a ufficio tecnico»: inviato (in_verifica_tecnica), dialoghi ' + JSON.stringify(d.map(x => x.slice(0, 60))));
    await apriCliente(r, cliVecchio);
    prendiDialoghi(r);
    await premiInvio(r, 'cd-progetti-lista', titolo2, '📤 Invia ad Acquisti');
    d = prendiDialoghi(r);
    if (statoProgetto(pr2) !== 'inviato_a_commerciale' || d.some(x => RE_ANAGRAFICA.test(x))) KO('F3: invio ad Acquisti: ' + statoProgetto(pr2) + ' ' + JSON.stringify(d));
    else righe.push('   «📤 Invia ad Acquisti»: inviato (inviato_a_commerciale)');
    controllaErrori(r, 'rappresentante', KO);
    await chiudi(r);

    // ── D2/F4. con lo smistamento acceso: «📤 Invia il progetto» ───────────
    psql("update public.regole_smistamento set attiva = true where id = 1");
    const r2 = await apriSito(browser, url); sessioni.push(r2);
    await login(r2, rap);
    await registraToast(r2);
    await apriCliente(r2, cliSmist);
    bottoni = await bottoniInvio(r2, 'cd-progetti-lista', titolo3);
    if (JSON.stringify(bottoni) !== JSON.stringify(['📤 Invia il progetto'])) KO('D2: bottoni con lo smistamento: ' + JSON.stringify(bottoni));
    r2.stato.rifiutaConfirm = true;
    await premiInvio(r2, 'cd-progetti-lista', titolo3, '📤 Invia il progetto');
    d = prendiDialoghi(r2);
    if (statoProgetto(pr3) !== 'bozza' || d.length !== 1 || !RE_ANAGRAFICA.test(d[0])) KO('D2: smistamento non bloccato: ' + statoProgetto(pr3) + ' ' + JSON.stringify(d));
    else righe.push('D2. smistamento acceso, «📤 Invia il progetto» (scheda cliente): bloccato');
    await apriPaginaProgetti(r2);
    await premiInvio(r2, 'progetti-lista', titolo3, '📤 Invia il progetto');
    d = prendiDialoghi(r2);
    if (statoProgetto(pr3) !== 'bozza' || d.length !== 1 || !RE_ANAGRAFICA.test(d[0])) KO('D2: smistamento (pagina Progetti) non bloccato: ' + JSON.stringify(d));
    else righe.push('    pagina Progetti, «📤 Invia il progetto»: bloccato');
    // completato il cliente (dal database), l'invio con lo smistamento va avanti
    psql(`update public.clienti set referente_nome = 'Paolo Prova', referente_telefono = '050 111222' where id = ${q(cliSmist)}`);
    psql(`insert into public.sedi_cliente (cliente_id, tipo, via, citta) values (${q(cliSmist)}, 'operativa', 'Via Smistamento', 'Pontedera')`);
    r2.stato.rifiutaConfirm = false;
    await apriPaginaProgetti(r2);
    await premiInvio(r2, 'progetti-lista', titolo3, '📤 Invia il progetto');
    await attendiQuiete(r2.stato, 1500);
    d = prendiDialoghi(r2); t = await prendiToast(r2);
    const st3 = statoProgetto(pr3);
    if (st3 === 'bozza' || d.some(x => RE_ANAGRAFICA.test(x))) KO('F4: invio con lo smistamento dopo il completamento: ' + st3 + ' ' + JSON.stringify(d) + ' ' + JSON.stringify(t));
    else righe.push('F4. cliente completato, «📤 Invia il progetto»: inviato (' + st3 + '; ' + t.filter(x => /inviato/i.test(x)).join(' ') + ')');
    controllaErrori(r2, 'rappresentante con smistamento', KO);
    await chiudi(r2);
    psql("update public.regole_smistamento set attiva = false where id = 1");

    // ── G. titolare e segreteria: come prima ─────────────────────────────
    for (const [chi, u] of [['titolare', tit], ['segreteria', seg]]) {
      const s = await apriSito(browser, url); sessioni.push(s);
      await login(s, u);
      await registraToast(s);
      await nuovoCliente(s);
      const a = await asterischi(s);
      if (a.referente !== 'Referente' || a.telefono !== 'Telefono' || a.via !== 'Via / Piazza' || a.sedi !== 'Sedi') KO('G: asterischi per ' + chi + ': ' + JSON.stringify(a));
      await scrivi(s, '#mc1', NOME('nuovo ' + chi));
      await salvaCliente(s);
      t = await prendiToast(s);
      const idNuovo = psql(`select id from public.clienti where ragione_sociale = ${q(NOME('nuovo ' + chi))}`);
      if (!idNuovo || (await finestraAperta(s, 'm-cli'))) KO('G: ' + chi + ', cliente con sola ragione sociale non salvato: ' + JSON.stringify(t));
      else righe.push('G. ' + chi + ': nessun asterisco, cliente con sola ragione sociale salvato (' + t.join(' / ') + ')');
      // sede con la sola città: per gli altri ruoli si aggiunge come prima
      await nuovoCliente(s, 'Nuovo cliente (' + chi + ')');
      await tabCliente(s, 'mct-sedi');
      await scrivi(s, '#ns-cit', 'Pisa');
      await premi(s, '#mct-sedi button[onclick="addSede()"]', 300);
      const nSedi = await s.page.evaluate(() => pendingSedi.length);
      if (nSedi !== 1) KO('G: ' + chi + ', sede con la sola città non aggiunta');
      else righe.push('   ' + chi + ': sede con la sola città aggiunta come prima');
      await s.page.evaluate(() => closeM('m-cli'));
      if (chi === 'titolare') {
        await apriCliente(s, idNuovo);
        prendiDialoghi(s);
        await premi(s, '#btn-nuovo-progetto', 1500);
        d = prendiDialoghi(s);
        if (!(await finestraAperta(s, 'm-progetto')) || d.some(x => RE_ANAGRAFICA.test(x))) KO('G: titolare, Nuovo progetto sul cliente incompleto: ' + JSON.stringify(d));
        else righe.push('   titolare, cliente incompleto: «+ Nuovo progetto» apre la finestra del progetto');
        await s.page.evaluate(() => closeM('m-progetto'));
        const pr4 = creaProgetto(idNuovo, rap.id, tit.id, NOME('progetto 4'));
        // per il titolare resta il controllo di sempre della fonte del rilievo (js/56): la si mette
        psql(`update public.progetti_tecnici set fonte_rilievo = 'sopralluogo_toli' where id = ${q(pr4)}`);
        await apriCliente(s, idNuovo);
        prendiDialoghi(s);
        await premiInvio(s, 'cd-progetti-lista', NOME('progetto 4'), '🔧 Invia a ufficio tecnico');
        d = prendiDialoghi(s);
        if (statoProgetto(pr4) !== 'in_verifica_tecnica' || d.some(x => RE_ANAGRAFICA.test(x))) KO('G: titolare, invio del progetto del cliente incompleto: ' + statoProgetto(pr4) + ' ' + JSON.stringify(d));
        else righe.push('   titolare, progetto del cliente incompleto: «🔧 Invia a ufficio tecnico» inviato senza blocchi');
      }
      controllaErrori(s, chi, KO);
      await chiudi(s);
    }
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      psql("update public.regole_smistamento set attiva = false where id = 1");
      const clienti = psql(`select string_agg(quote_literal(id::text), ',') from public.clienti where ragione_sociale like ${q(ETICHETTA + ' % ' + SUFFISSO)}`);
      if (clienti) {
        psql(`delete from public.progetti_tecnici where cliente_id::text in (${clienti})`);
        psql(`delete from public.sedi_cliente where cliente_id::text in (${clienti})`);
        psql(`delete from public.clienti where id::text in (${clienti})`);
      }
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  if (APERTURE_SBAGLIATE.length) KO('finestra del cliente non aperta su Anagrafica con la sede nuova vuota: ' + APERTURE_SBAGLIATE.join(' | '));
  else righe.push('Finestra del cliente: sempre aperta sul tab Anagrafica con i campi della sede nuova vuoti (' + 'Nuovo cliente, Modifica, scheda dall\'avviso; tutti i ruoli)');
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK');
  process.exit(0);
})();
