#!/usr/bin/env node
// "Annulla" nel preventivo anche dopo Salva e Genera PDF (richiesta di Erika
// del 03/12; js/18c, js/18e). Chrome headless con puppeteer-core, SOLO
// DATABASE LOCALE (test/locale/avvia-db-locale.sh; nessun SQL applicato o tolto).
//  1. Acquisti apre un preventivo in bozza (voce A con sconto di Acquisti 10% e
//     codice dell'ente, voce B): cambia il prezzo di A, aggiunge una voce,
//     elimina B, salva, genera il PDF (cartella dei risultati, mai i Download);
//     lo storico di "Annulla" resta, le voci ricaricate hanno sconto e codice;
//  2. annulla (bottone e Ctrl+Z) fino allo stato di partenza: voci e totali
//     come prima, avviso «Modifiche non salvate» e «PDF ... non corrisponde»;
//     salva → database come prima (nessuna voce orfana), resta l'avviso del
//     PDF finché non si rigenera;
//  3. voce con lo sconto del rappresentante (sql/309) eliminata, salvata e
//     rimessa con "Annulla": torna senza sconto (come fa il database), avviso,
//     totale del sito = totale del database;
//  4. cambio di preventivo e riapertura: lo storico si azzera;
//  5. preventivo con l'esito del cliente: per Acquisti resta bloccato
//     (campi spenti, "Annulla" rifiutato).
// Alla fine si tolgono preventivi e progetto di prova.
// Uso: cd test && SMOKE_RISULTATI=<cartella> node annulla-preventivo.spec.js   (uscita 0 = TUTTO OK)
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-annulla-preventivo');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA annulla preventivo';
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
  page.on('dialog', d => { stato.dialoghi.push(d.message()); d.accept(d.type() === 'prompt' ? (d.defaultValue() || ETICHETTA) : undefined); });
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
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [] };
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
const q = s => "'" + String(s).replace(/'/g, "''") + "'";
const pdfScaricati = () => {
  const d = path.join(CARTELLA_OUT, 'download');
  return fs.existsSync(d) ? fs.readdirSync(d).filter(f => /\.pdf$/i.test(f)).map(f => path.join(d, f)) : [];
};
async function attendiPdfNuovo(prima, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const nuovi = pdfScaricati().filter(f => !prima.includes(f) && fs.statSync(f).size > 0);
    if (nuovi.length) { await attendi(400); return nuovi[0]; }
    await attendi(200);
  }
  return null;
}

// ── Azioni nell'editor delle voci (come i bottoni) ─────────────────────
async function apriPreventivo(s, id) {
  await s.page.evaluate(async id => { await openPreventivoDetail(id); }, id);
  await attendiQuiete(s.stato, 1200);
  await s.page.waitForSelector('#pvd-costi-content .pvv-prezzo, #pvd-costi-content .empty', { timeout: 10000 });
  // tab "Costi" visibile (Ctrl+Z vale solo con il cursore nell'editor)
  await s.page.evaluate(() => { const t = document.querySelector('.tab[onclick*="pvd-costi"]'); if (t) t.click(); });
  await attendi(200);
}
// campo "classe" della voce n, come se si scrivesse (oninput del sito)
async function scrivi(s, selettore, indice, valore) {
  const ok = await s.page.evaluate((sel, i, x) => {
    const el = document.querySelectorAll('#pvd-costi-content ' + sel)[i];
    if (!el) return false;
    el.value = x;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }, selettore, indice, valore);
  if (!ok) throw new Error('campo ' + selettore + ' n. ' + indice + ' non trovato');
  await attendi(150);
}
const DESCR = 'input[oninput*="\'descrizione\'"]';
async function clicca(s, onclick) {
  const ok = await s.page.evaluate(o => {
    const b = Array.from(document.querySelectorAll('#pvd-costi-content button')).find(x => (x.getAttribute('onclick') || '').trim() === o);
    if (!b) return false;
    b.click();
    return true;
  }, onclick);
  if (!ok) throw new Error('bottone ' + onclick + ' non trovato');
  await attendi(300);
  await attendiQuiete(s.stato, 800);
}
async function ctrlZ(s) {
  await s.page.focus('#pvd-costi-content .pvv-prezzo');
  await s.page.keyboard.down('Control');
  await s.page.keyboard.press('z');
  await s.page.keyboard.up('Control');
  await attendi(250);
}
const avvisi = s => s.page.evaluate(() => Array.from(document.querySelectorAll('.pvv-avvisi-modifiche')).map(e => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' || '));
const statoEditor = s => s.page.evaluate(() => ({
  storico: storicoUndoPreventivo.length,
  eliminate: vociEliminatePreventivo.slice(),
  voci: vociPreventivoDati.map(v => ({ id: v.id || null, d: v.descrizione, q: Number(v.quantita), c: Number(v.costo_unitario), p: Number(v.prezzo_unitario), sa: Number(v.sconto_acquisti_perc || 0), cod: v.codice_cliente || '', sr: Number(v.sconto_perc || 0) })),
  vendita: (document.getElementById('pvv-totale-vendita') || {}).textContent || '',
  imponibile: imponibileConScontiPreventivo(totaleVociClientePreventivo(vociPreventivoDati), vociPreventivoDati, scontoPreventivoEditor),
  bloccate: vociPreventivoBloccate,
  toast: (document.getElementById('toast') || {}).textContent || ''
}));
const vociDb = id => psql("select coalesce(string_agg(descrizione || '|' || quantita::numeric(12,2) || '|' || costo_unitario::numeric(12,2) || '|' || prezzo_unitario::numeric(12,2) || '|' || sconto_acquisti_perc::numeric(5,2) || '|' || coalesce(codice_cliente, '') || '|' || ordinamento, ' ; ' order by ordinamento), '') from public.preventivi_voci where preventivo_id = " + q(id));
const totaleDb = id => psql('select totale_imponibile::numeric(14,2) from public.preventivi where id = ' + q(id));

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (psql("select to_regprocedure('public.applica_sconto_preventivo_voci(uuid,numeric,jsonb,text)') is not null") !== 't') fermati('sql/309 non eseguito nel database locale');

  const riga = psql("select c.id || '|' || c.rappresentante_id from public.clienti c join public.utenti u on u.id = c.rappresentante_id and u.ruolo = 'rappresentante' and u.attivo order by c.ragione_sociale limit 1");
  if (!riga) fermati('serve un cliente con un rappresentante attivo');
  const [clienteId, rapId] = riga.split('|');
  const comId = psql("select id from public.utenti where ruolo = 'commerciale' and attivo order by nome, id limit 1");
  const progettoId = psql("insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato) values (" +
    q(clienteId) + ", " + q(rapId) + ", " + q(ETICHETTA) + ", 'porte_rei', 'Prova di Annulla dopo il salvataggio', 'in_preventivazione') returning id").split('\n')[0];
  const nuovoPreventivo = totale => psql("insert into public.preventivi (cliente_id, commerciale_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note) values (" +
    q(clienteId) + ", " + q(comId) + ", " + q(progettoId) + ", 'bozza', " + totale + ", 22, " + q(ETICHETTA) + ") returning id").split('\n')[0];
  const preventivi = [];
  const p1 = nuovoPreventivo(1300); preventivi.push(p1);
  psql("insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, sconto_acquisti_perc, codice_cliente, ordinamento) values (" +
    q(p1) + ", 'materiale', 'Porta REI 60 90x210', 'pz', 2, 300, 500, 10, 'E.01', 0), (" + q(p1) + ", 'manodopera', 'Posa in opera', 'pz', 1, 200, 400, 0, null, 1)");
  const voceB = psql('select id from public.preventivi_voci where preventivo_id = ' + q(p1) + ' and ordinamento = 1');
  const PRIMA = vociDb(p1);

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const com = BACK.perId[comId];

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    const s = await apriSito(browser, url); sessioni.push(s);
    await login(s, com);
    await apriPreventivo(s, p1);

    // 1. tre modifiche, salva, PDF
    await scrivi(s, '.pvv-prezzo', 0, '650');                 // prezzo di A
    await s.page.evaluate(() => aggiungiVocePreventivo());     // voce aggiunta
    await attendi(200);
    await scrivi(s, DESCR, 2, 'Maniglione antipanico');
    await scrivi(s, '.pvv-quantita', 2, '1');
    await scrivi(s, '.pvv-prezzo', 2, '120');
    await s.page.evaluate(id => eliminaVocePreventivo(id), voceB); // voce eliminata (conferma accettata)
    await attendi(200);
    const e0 = await statoEditor(s);
    if (e0.storico !== 6) KO('1: punti di "Annulla" prima del salvataggio ' + e0.storico + ' (attesi 6)');
    await clicca(s, 'salvaVociPreventivo()');
    const dopoSalva = vociDb(p1);
    if (!/^Porta REI 60 90x210\|2\.00\|300\.00\|650\.00\|10\.00\|E\.01\|0 ; Maniglione antipanico\|1\.00\|0\.00\|120\.00\|0\.00\|\|1$/.test(dopoSalva)) KO('1: voci salvate: ' + dopoSalva);
    if (totaleDb(p1) !== '1290.00') KO('1: totale salvato ' + totaleDb(p1) + ' (atteso 2 x 585 + 120 = 1.290)');
    const e1 = await statoEditor(s);
    if (e1.storico !== 6) KO('1: dopo "Salva" lo storico di "Annulla" è ' + e1.storico + ' (atteso 6)');
    if (e1.voci[0].sa !== 10 || e1.voci[0].cod !== 'E.01') KO('1: voce A ricaricata senza sconto di Acquisti o codice: ' + JSON.stringify(e1.voci[0]));
    if (await avvisi(s)) KO('1: avviso dopo il salvataggio senza "Annulla": ' + await avvisi(s));
    const prima = pdfScaricati();
    await clicca(s, 'generaPreventivoClientePDF()');
    await attendiQuiete(s.stato, 1500);
    const pdf1 = await attendiPdfNuovo(prima);
    if (!pdf1) KO('1: PDF non generato');
    const pdfDb = psql('select (preventivo_cliente_pdf_path is not null)::text from public.preventivi where id = ' + q(p1));
    if (pdfDb !== 'true') KO('1: PDF non registrato nel preventivo');
    const e2 = await statoEditor(s);
    if (e2.storico !== 6) KO('1: dopo "Genera PDF" lo storico di "Annulla" è ' + e2.storico + ' (atteso 6)');
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, '1-dopo-salva-e-pdf.png'), fullPage: true });
    if (!fallimenti.length) righe.push('1. Acquisti: prezzo cambiato, voce aggiunta, voce eliminata, salva (totale 1.290) e PDF: lo storico di "Annulla" resta (6 punti), voce A ricaricata con sconto di Acquisti 10% e codice E.01');

    // 2. Annulla fino allo stato di partenza
    await clicca(s, 'annullaUltimaModificaPreventivo()');        // eliminazione di B
    for (let i = 0; i < 5; i++) {
      const n = (await statoEditor(s)).storico;
      await ctrlZ(s);
      if ((await statoEditor(s)).storico !== n - 1) KO('2: Ctrl+Z n. ' + (i + 1) + ' non annulla (storico ' + n + ')');
    }                   // voce nuova (3 campi + aggiunta) e prezzo
    const e3 = await statoEditor(s);
    const voci3 = e3.voci.map(v => v.d + '|' + v.q + '|' + v.p + '|' + v.sa + '|' + v.cod).join(' ; ');
    if (voci3 !== 'Porta REI 60 90x210|2|500|10|E.01 ; Posa in opera|1|400|0|') KO('2: dopo gli annullamenti le voci sono ' + voci3);
    if (e3.voci[1].id !== null) KO('2: la voce B (cancellata dal database) non torna come voce nuova');
    if (e3.eliminate.length !== 1) KO('2: voci da cancellare al salvataggio ' + JSON.stringify(e3.eliminate) + ' (attesa 1: il maniglione)');
    if (!/1\.?300,00/.test(e3.vendita) || e3.imponibile !== 1300) KO('2: totale mostrato ' + e3.vendita + ' / ' + e3.imponibile + ' (atteso 1.300,00)');
    const a3 = await avvisi(s);
    if (!/Modifiche non salvate: premi 💾 Salva preventivo/.test(a3)) KO('2: manca «Modifiche non salvate»: ' + a3);
    if (!/PDF cliente già generato non corrisponde più/.test(a3)) KO('2: manca l\'avviso del PDF: ' + a3);
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, '2-dopo-annulla.png'), fullPage: true });
    await clicca(s, 'salvaVociPreventivo()');
    const dopo2 = vociDb(p1);
    if (dopo2 !== PRIMA) KO('2: dopo il nuovo salvataggio il database è\n   ' + dopo2 + '\n   invece di\n   ' + PRIMA);
    if (totaleDb(p1) !== '1300.00') KO('2: totale ' + totaleDb(p1) + ' (atteso 1.300 come prima)');
    const orfane = psql("select count(*) from public.preventivi_voci where descrizione = 'Maniglione antipanico' and preventivo_id = " + q(p1));
    if (orfane !== '0') KO('2: il maniglione è rimasto nel database');
    const a4 = await avvisi(s);
    if (/Modifiche non salvate/.test(a4)) KO('2: dopo il salvataggio dice ancora «Modifiche non salvate»');
    if (!/non corrisponde più/.test(a4)) KO('2: dopo il salvataggio sparisce l\'avviso del PDF prima di rigenerarlo');
    const prima2 = pdfScaricati();
    await clicca(s, 'generaPreventivoClientePDF()');
    await attendiQuiete(s.stato, 1500);
    if (!(await attendiPdfNuovo(prima2))) KO('2: secondo PDF non generato');
    if (await avvisi(s)) KO('2: dopo il nuovo PDF restano avvisi: ' + await avvisi(s));
    if (!fallimenti.length) righe.push('2. 6 annullamenti (bottone + Ctrl+Z): voci e totale come prima (1.300), «Modifiche non salvate» e «PDF ... non corrisponde»; salva → database identico a prima, nessuna voce orfana; nuovo PDF → avvisi spariti');

    // 4a. altro preventivo: lo storico si azzera
    await scrivi(s, '.pvv-prezzo', 0, '510');
    const p2 = nuovoPreventivo(1500); preventivi.push(p2);
    psql("insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento) values (" +
      q(p2) + ", 'materiale', 'Rilevatore di fumo', 'pz', 10, 40, 100, 0), (" + q(p2) + ", 'manodopera', 'Collaudo', 'pz', 1, 200, 500, 1)");
    psql('update public.preventivi_voci set sconto_perc = 5 where preventivo_id = ' + q(p2) + ' and ordinamento = 0');
    const voceC = psql('select id from public.preventivi_voci where preventivo_id = ' + q(p2) + ' and ordinamento = 0');
    await apriPreventivo(s, p2);
    const e5 = await statoEditor(s);
    if (e5.storico !== 0 || await avvisi(s)) KO('4: aprendo un altro preventivo lo storico non si azzera (' + e5.storico + ') o restano avvisi');
    await s.page.evaluate(() => annullaUltimaModificaPreventivo());
    if (!/Non ci sono modifiche da annullare/.test((await statoEditor(s)).toast)) KO('4: "Annulla" sul preventivo appena aperto non dice "Non ci sono modifiche"');

    // 3. voce con lo sconto del rappresentante eliminata, salvata e rimessa
    if (e5.voci[0].sr !== 5) KO('3: sconto del rappresentante della voce non letto: ' + JSON.stringify(e5.voci[0]));
    await s.page.evaluate(id => eliminaVocePreventivo(id), voceC);
    await clicca(s, 'salvaVociPreventivo()');
    if (psql('select count(*) from public.preventivi_voci where preventivo_id = ' + q(p2)) !== '1') KO('3: voce C non cancellata');
    await clicca(s, 'annullaUltimaModificaPreventivo()');
    const e6 = await statoEditor(s);
    if (e6.voci[0].sr !== 0) KO('3: la voce rimessa ha ancora lo sconto del rappresentante nell\'editor: ' + e6.voci[0].sr);
    if (!/sconto del rappresentante/.test(e6.toast)) KO('3: nessun avviso dello sconto che non torna: ' + e6.toast);
    const testoEditor = await s.page.$eval('#pvd-costi-content', e => e.textContent);
    if (/Sconto del rappresentante su questa voce/.test(testoEditor)) KO('3: l\'editor mostra ancora la riga dello sconto della voce rimessa');
    await clicca(s, 'salvaVociPreventivo()');
    const c3 = psql('select sconto_perc::numeric(5,2) || \'|\' || prezzo_unitario::numeric(12,2) from public.preventivi_voci where preventivo_id = ' + q(p2) + " and descrizione = 'Rilevatore di fumo'");
    const tot3 = totaleDb(p2);
    const e7 = await statoEditor(s);
    if (c3 !== '0.00|100.00') KO('3: voce C nel database ' + c3);
    if (Number(tot3) !== e7.imponibile || tot3 !== '1500.00') KO('3: totale del database ' + tot3 + ', del sito ' + e7.imponibile + ' (atteso 1.500)');
    if (!fallimenti.length) righe.push('3. voce con sconto del rappresentante 5% eliminata, salvata e rimessa: torna senza sconto (avviso), totale sito = database = 1.500');
    if (!fallimenti.length) righe.push('4. aprendo un altro preventivo lo storico si azzera ("Non ci sono modifiche da annullare")');

    // 4b. riaprire lo stesso preventivo azzera
    await scrivi(s, '.pvv-prezzo', 1, '550');
    await apriPreventivo(s, p2);
    if ((await statoEditor(s)).storico !== 0) KO('4: riaprendo lo stesso preventivo lo storico non si azzera');
    else righe.push('4b. riaprendo lo stesso preventivo lo storico si azzera (modifica non salvata persa come prima)');

    // 5. esito del cliente: Acquisti bloccato
    psql("update public.preventivi set stato = 'rifiutato', motivo_rifiuto = " + q(ETICHETTA) + ' where id = ' + q(p1));
    await apriPreventivo(s, p1);
    const e8 = await statoEditor(s);
    const spenti = await s.page.evaluate(() => Array.from(document.querySelectorAll('#pvd-costi-content input')).every(x => x.disabled));
    const bottoneAnnulla = await s.page.evaluate(() => { const b = Array.from(document.querySelectorAll('#pvd-costi-content button')).find(x => /annullaUltima/.test(x.getAttribute('onclick') || '')); return b ? getComputedStyle(b).display : 'manca'; });
    await s.page.evaluate(() => annullaUltimaModificaPreventivo());
    const e9 = await statoEditor(s);
    if (!e8.bloccate || !spenti || bottoneAnnulla !== 'none') KO('5: dopo l\'esito l\'editor di Acquisti non è bloccato (bloccate=' + e8.bloccate + ', campi spenti=' + spenti + ', Annulla=' + bottoneAnnulla + ')');
    if (!/esito/.test(e9.toast) || JSON.stringify(e9.voci) !== JSON.stringify(e8.voci)) KO('5: "Annulla" dopo l\'esito non rifiutato: ' + e9.toast);
    if (vociDb(p1) !== PRIMA) KO('5: voci cambiate dopo l\'esito');
    await s.page.screenshot({ path: path.join(CARTELLA_OUT, '5-esito-bloccato.png'), fullPage: true });
    if (!fallimenti.length) righe.push('5. con l\'esito del cliente Acquisti resta bloccato: campi spenti, bottone "Annulla" nascosto, Ctrl+Z / Annulla rifiutato');

    for (const x of sessioni) {
      if (x.stato.erroriJs.length) KO('errori JavaScript (' + x.stato.erroriJs.join(' | ') + ')');
      const rete = x.stato.rete.filter(r => (r.status >= 500 || /does not exist|Could not find/i.test(r.msg)) && !/elenco_clienti_presidi_tecnico/.test(r.dove));
      if (rete.length) KO('errori del database: ' + rete.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* già chiuso */ } }
    await browser.close();
    srv.close();
    try {
      preventivi.forEach(function(id) {
        psql("update public.preventivi set stato = 'bozza' where id = " + q(id));
        psql('delete from public.preventivi where id = ' + q(id));
      });
      psql('delete from public.progetti_tecnici where id = ' + q(progettoId));
      const resti = psql('select (select count(*) from public.preventivi_voci v where not exists (select 1 from public.preventivi p where p.id = v.preventivo_id)) || \'|\' || (select count(*) from public.preventivi where note = ' + q(ETICHETTA) + ')');
      if (resti !== '0|0') KO('pulizia: restano voci orfane o preventivi di prova (' + resti + ')');
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(x => console.log(x));
  console.log('Schermate e PDF: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
