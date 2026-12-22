#!/usr/bin/env node
// F22.14 revisione o sostituzione sul prezzo al cliente (js/42 con agganci in js/11 e js/180; sql/369). Chrome headless,
// SOLO DATABASE LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>, con sql/94, 96, 114, 124, 357-368 e
// 369). Posta, telefono, finestre nuove e richieste esterne bloccate (solo il sito locale e i CDN).
// 1. Tecnico a 390 px: estintore con la revisione scaduta (⏰) → «➕ Da revisionare»: cliente con contratto, revisione
//    43,50 + ritiro 9,60 contro nuovo 43,20 + smaltimento 9,60 → «1️⃣ Sostituzione» proposta per prima, senza prezzi; il
//    secondo estintore «ci pensa»; buono salvato con la scelta (il database scrive chi e il presidio).
// 2. Segreteria: riquadro nel buono con il confronto (53,10 contro 52,80, oltre l'80%), riga nei «Lavori fuori contratto»,
//    PDF con proposta e scelta senza prezzi; cliente non cliente (20 + 9,60 contro 50 + 9,60) → revisione per prima.
// 3. Rappresentante: «Cosa tocca a me» 1 → finestra con il confronto, il primo bottone è la sostituzione; premuto =
//    scelta scritta nel buono (dopo, rappresentante), il contatore torna a 0.
// 4. Console: update diretto della scelta rifiutato (42501).
// Con F2214_SENZA=1 (copia SENZA sql/369): niente riquadro, il buono si chiude come prima, niente riga in Cosa tocca a me.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> [F2214_SENZA=1] F2214_DOWNLOAD=<cartella> node revisione-sostituzione.spec.js
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia> [F229_SENZA=1] [F229_LARGO_SEG=1280] [F229_LARGO_CT=390] node buono-fattura-ripartenza.spec.js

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
const CARTELLA_OUT = CONF.F2214_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f2214');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F22.14';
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
const SOLO = (CONF.SMOKE_SOLO_RUOLI || 'commerciale').split(',').map(x => x.trim()).filter(Boolean);
const diProva = u => /(^|[^a-z])(prova|test|smoke)/i.test([u.nome, u.cognome, u.email].join(' '));

async function apriSito(browser, url) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false };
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
// chiamata al database dalla console del sito (come un utente che aggira i bottoni)
const daConsole = (s, codice) => s.page.evaluate(new Function('return (async () => {' + codice + '})()'));


const SENZA = CONF.F2214_SENZA === '1';
const P = 'PROVA F22.14';
const uuid = t => (String(t).match(/[0-9a-f]{8}-[0-9a-f-]{27}/) || [])[0];
async function contaToccaAMe(s, id) {
  return s.page.evaluate(async x => { await caricaToccaAMe(); const r = risultatiToccaAMe[x]; return r ? r.n : null; }, id);
}

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const c369 = psql("select count(*) from pg_proc where proname = 'revisione_sostituzione_attivo'");
  if (SENZA && c369 !== '0') fermati('F2214_SENZA=1 ma sql/369 è nel database');
  if (!SENZA && c369 !== '1') fermati('sql/369 non eseguito nel database locale');
  if (psql("select count(*) from information_schema.columns where table_name = 'prodotti_catalogo' and column_name = 'fascia_attiva'") !== '1') fermati('serve sql/94 (fasce del catalogo)');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), tec = primo('tecnico'), rap = primo('rappresentante');
  const R = 'set session_replication_role = replica; ';
  const oggi = psql("select (now() at time zone 'Europe/Rome')::date");
  const ins = sql => uuid(psql(R + sql));
  // ── Dati di prova ────────────────────────────────────────────────────
  const cli = ins("insert into public.clienti (ragione_sociale, rappresentante_id) values (" + q(P + ' Srl') + ", " + q(rap.id) + ") returning id");
  const cli2 = ins("insert into public.clienti (ragione_sociale) values (" + q(P + ' Non cliente Snc') + ") returning id");
  const sede = ins("insert into public.sedi_cliente (cliente_id, tipo, nome, via, citta, km_base, durata_base_min) values (" + q(cli) + ", 'operativa', 'Magazzino', 'Via Prova 1', 'Pisa', 20, 28) returning id");
  const inizio = oggi.slice(0, 8) + '01';
  psql(R + "insert into public.clienti_periodicita (cliente_id, estintore, data_inizio_contratto, data_fine_contratto) values (" + q(cli) +
    ", 'semestrale', " + q(inizio) + ", (" + q(inizio) + "::date + interval '1 year' - interval '1 day')::date)");
  const e1 = ins("insert into public.impianti (cliente_id, sede_id, tipo, matricola, ubicazione, capacita, modello, data_scadenza_revisione, stato) values (" + q(cli) + ", " + q(sede) + ", 'estintore', 'F2214-E1', 'Ingresso', '6kg', 'Polvere ABC', " + q(oggi) + "::date - 10, 'ok') returning id");
  const e2 = ins("insert into public.impianti (cliente_id, sede_id, tipo, matricola, ubicazione, capacita, modello, stato) values (" + q(cli) + ", " + q(sede) + ", 'estintore', 'F2214-E2', 'Magazzino', '6kg', 'Polvere ABC', 'ok') returning id");
  const prodotto = (art, pc, pn) => ins("insert into public.prodotti_catalogo (codice, articolo, prezzo_cliente, prezzo_non_cliente, prezzo_grandi_quantita, fascia_attiva, attivo) values (" +
    q('F2214-' + crypto.randomUUID().slice(0, 8)) + ", " + q(art) + ", " + pc + ", " + pn + ", " + pc + ", true, true) returning id");
  const prodotti = [
    prodotto('Revisione estintore a polvere 6 kg', 43.50, 20.00),
    prodotto('Ritiro e rientro estintore per revisione', 9.60, 9.60),
    prodotto('Estintore a polvere 6 kg 34A 233BC', 43.20, 50.00),
    prodotto('Smaltimento estintore esausto', 9.60, 9.60),
    prodotto('Estintore a polvere 9 kg 55A 233BC', 30.00, 30.00)   // capacità diversa: non va scelto
  ];
  const odl = ins("insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, sede_id, stato, note_per_tecnico) values (" + q(cli) + ", 'ordinario_chiamata', " + q(tec.id) + ", " + q(oggi) + ", " + q(sede) + ", 'pianificato', " + q(P + ' revisione') + ") returning id");

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const testoDi = (s, id) => s.page.evaluate(x => ((document.getElementById(x) || {}).innerText || '').replace(/[\u00a0\u202f]/g, ' '), id);
  try {
    // ── 1. Tecnico a 390 px ───────────────────────────────────────────
    const sTec = await sessioneCome(browser, url, tec, 390); sessioni.push(sTec);
    await sTec.page.evaluate(() => gotoPage('tecnico'));
    await attendiQuiete(sTec.stato, 1500);
    await sTec.page.evaluate(async id => { await disegnaTendinaInterventiTecnico(); ge('tc-odl').value = id; await preloadFromOdl(); }, odl);
    await attendiQuiete(sTec.stato, 1500);
    for (const n of [0, 1, 2]) { await sTec.page.evaluate(x => tnext(x), n); await attendiQuiete(sTec.stato, 900); }
    const spunte = await sTec.page.evaluate((a, b) => {
      let n = 0;
      [a, b].forEach(id => { const cb = ge('upd-' + id); if (cb) { cb.checked = true; togglePresidioDetail(cb); n++; } });
      return n;
    }, e1, e2);
    if (spunte !== 2) KO('passo Presidi: estintori da spuntare trovati ' + spunte);
    await attendiQuiete(sTec.stato, 900);
    await sTec.page.evaluate(() => tnext(3));
    await attendiQuiete(sTec.stato, 2000);
    const vis = await sTec.page.evaluate(() => { const b = ge('tc-revisioni'); return b ? b.style.display : 'manca'; });
    await sTec.page.evaluate(() => { ge('tc18').value = 'Sig. Rossi'; ge('tc4').value = '10:00'; ge('tc17').value = '11:00'; });
    if (SENZA) {
      if (vis === 'none') ok('senza sql/369: nessun riquadro «Estintori da revisionare» nel passo Chiusura'); else KO('senza sql/369 il riquadro si vede: ' + vis);
      await sTec.page.evaluate(() => salvaInt());
      await attendiQuiete(sTec.stato, 3500);
      const st = psql("select o.stato || '|' || s.stato from public.ordini_lavoro o join public.schede_lavoro s on s.odl_id = o.id where o.id = " + q(odl));
      if (st === 'completato|firmata') ok('senza sql/369: il tecnico chiude il buono come prima'); else KO('senza sql/369 salvataggio: ' + st);
      const sch = psql("select id from public.schede_lavoro where odl_id = " + q(odl));
      const sSeg = await sessioneCome(browser, url, seg, 1280); sessioni.push(sSeg);
      await sSeg.page.evaluate(async x => { await openScheda(x); }, sch);
      await attendiQuiete(sSeg.stato, 3000);
      const t = await testoDi(sSeg, 'ms-buono');
      if (/Buono di lavoro/.test(t) && !/Estintori da revisionare/.test(t)) ok('senza sql/369: il buono si apre come prima, senza riquadro nuovo'); else KO('buono senza 369: ' + t.slice(0, 300));
      const sRap = await sessioneCome(browser, url, rap, 390); sessioni.push(sRap);
      const n = await contaToccaAMe(sRap, 'revisioni-da-decidere');
      if (n === null || n === undefined) ok('senza sql/369: nessuna riga «Estintori da revisionare» in Cosa tocca a me del rappresentante'); else KO('rappresentante senza 369: ' + n);
    } else {
      if (vis === 'block') ok('tecnico (390 px): riquadro «🔧 Estintori da revisionare» nel passo Chiusura'); else KO('riquadro revisioni: ' + vis);
      const t0 = await testoDi(sTec, 'tc-revisioni');
      if (/⏰ Revisione già scaduta: F2214-E1/.test(t0)) ok('tecnico: avviso «⏰ Revisione già scaduta» per l\'estintore F2214-E1'); else KO('avviso revisione scaduta: ' + t0.slice(0, 300));
      await sTec.page.evaluate(async id => { ge('tc-rev-presidio').value = id; await aggiungiRevisioneTecnico(); }, e1);
      await attendiQuiete(sTec.stato, 1200);
      await sTec.page.evaluate(async id => { ge('tc-rev-presidio').value = id; await aggiungiRevisioneTecnico(); await aggiungiRevisioneTecnico(); }, e2);
      await attendiQuiete(sTec.stato, 1200);
      const t1 = await testoDi(sTec, 'tc-revisioni');
      const scelte = await sTec.page.evaluate(() => [0, 1].map(i => { const s = ge('tc-rev-scelta-' + i); return s ? s.value + ':' + s.options[0].value : 'manca'; }));
      if (/F2214-E1[\s\S]*Proponi: 1️⃣ Sostituzione con un estintore nuovo/.test(t1) && !/€/.test(t1) && scelte[0] === 'sostituzione:sostituzione')
        ok('tecnico: revisione 43,50 + ritiro 9,60 contro nuovo 43,20 + smaltimento 9,60 → «1️⃣ Sostituzione» proposta per prima (prima scelta della tendina), nessun prezzo a video');
      else KO('proposta del tecnico: ' + t1.slice(0, 400) + ' scelte=' + scelte);
      const nRighe = await sTec.page.evaluate(() => document.querySelectorAll('#tc-revisioni .tc-rev-riga').length);
      if (nRighe === 2) ok('tecnico: doppio tocco su «➕ Da revisionare» = un estintore solo'); else KO('righe dopo il doppio tocco: ' + nRighe);
      await sTec.page.evaluate(() => { ge('tc-rev-scelta-1').value = 'da_decidere'; });
      await sTec.page.screenshot({ path: path.join(CARTELLA_OUT, 'tecnico-revisioni-390.png'), fullPage: true });
      await sTec.page.evaluate(() => salvaInt());
      await attendiQuiete(sTec.stato, 3500);
      const rv = psql("select revisioni_presidi::text from public.schede_lavoro where odl_id = " + q(odl));
      const j = JSON.parse(rv || '[]');
      const a = j.find(x => x.presidio_id === e1) || {}, b = j.find(x => x.presidio_id === e2) || {};
      if (j.length === 2 && a.proposta === 'sostituzione' && a.scelta === 'sostituzione' && a.scelta_ruolo === 'tecnico' && a.scelta_dove === 'sul_posto' &&
          /^Estintore — matricola F2214-E1 — Ingresso/.test(a.presidio || '') && b.scelta === 'da_decidere' && !b.scelta_il)
        ok('buono salvato: F2214-E1 proposta e scelta «sostituzione» (scritta dal tecnico sul posto, presidio dal registro), F2214-E2 «da decidere»');
      else KO('revisioni nel buono: ' + rv);
      const boxDopo = await sTec.page.evaluate(() => { const b = ge('tc-revisioni'); return b ? b.style.display + '|' + b.innerHTML.length : 'manca'; });
      if (boxDopo === 'none|0') ok('tecnico: dopo il salvataggio il riquadro si svuota'); else KO('riquadro dopo il salvataggio: ' + boxDopo);
      const sch = psql("select id from public.schede_lavoro where odl_id = " + q(odl));

      // ── 2. Segreteria ──────────────────────────────────────────────
      const sSeg = await sessioneCome(browser, url, seg, 1280); sessioni.push(sSeg);
      await sSeg.page.evaluate(async x => { await openScheda(x); }, sch);
      await attendiQuiete(sSeg.stato, 3500);
      const tb = await testoDi(sSeg, 'ms-buono');
      if (/ESTINTORI DA REVISIONARE: REVISIONE O SOSTITUZIONE \(2\)/i.test(tb) && /revisione 43,50 € \+ ritiro e rientro 9,60 € = 53,10 € contro nuovo 43,20 € \+ smaltimento 9,60 € = 52,80 €: la revisione costa il 100,6% del nuovo \(soglia delle Regole 80%: oltre\) → prima la sostituzione/.test(tb))
        ok('segreteria: nel buono il confronto «53,10 € contro 52,80 €, 100,6% del nuovo, oltre l\'80% → prima la sostituzione»');
      else KO('buono della segreteria: ' + tb.slice(0, 1200));
      if (/Scelta del cliente: 🆕 Sostituzione con un estintore nuovo \(detta sul posto, scritta da/.test(tb) && /Da decidere: il cliente ci pensa/.test(tb)) ok('segreteria: scelta del cliente scritta nel buono (sul posto) e «da decidere»'); else KO('scelte nel buono: ' + tb.slice(0, 800));
      if (/Estintori da revisionare: matricola F2214-E1 — Ingresso → sostituzione con un nuovo; matricola F2214-E2 — Magazzino → il cliente deve ancora scegliere/.test(tb)) ok('segreteria: riga nei «Lavori fuori contratto»'); else KO('lavori fuori contratto: ' + (tb.split(/Lavori fuori contratto/i)[1] || tb).slice(0, 600));
      const pdf = await sSeg.page.evaluate(async x => {
        const r = await db.from('schede_lavoro').select('*').eq('id', x).single();
        const out = [];
        const doc = { setFontSize() {}, setFont() {}, setTextColor() {}, text(t) { out.push([].concat(t).join(' ')); }, splitTextToSize(t) { return [t]; }, addPage() {}, autoTable() {}, lastAutoTable: { finalY: 0 } };
        await sezioniBuonoLavoroPDF(doc, r.data, 20, 15, 210);
        return out.join('\n');
      }, sch);
      if (/ESTINTORI DA REVISIONARE: REVISIONE O SOSTITUZIONE/.test(pdf) && /F2214-E1 — Ingresso: proposta sostituzione con un estintore nuovo \(in alternativa la revisione\); scelta del cliente: sostituzione con un estintore nuovo/.test(pdf) && !/€/.test(pdf))
        ok('PDF del buono: proposta e scelta del cliente, nessun prezzo');
      else KO('PDF: ' + pdf.slice(0, 800));
      const nc = await sSeg.page.evaluate(async (cli2, e1) => {
        const f = await fasciaRevisioneCliente(cli2, null);
        const p = (await db.from('impianti').select('*').eq('id', e1).single()).data;
        const c = confrontoRevisioneNuovo(p, await catalogoRevisioneSostituzione(), f);
        return f + '|' + c.totRevisione + '|' + c.totNuovo + '|' + c.proposta + '|' + c.voci.nuovo.prodotto.articolo;
      }, cli2, e1);
      if (nc === 'non_cliente|29.6|59.6|revisione|Estintore a polvere 6 kg 34A 233BC') ok('non cliente: 20 + 9,60 = 29,60 contro 50 + 9,60 = 59,60 → revisione per prima (estintore nuovo da 6 kg, non quello da 9 kg)');
      else KO('non cliente: ' + nc);
      const cons = await daConsole(sSeg, "const r = await db.from('schede_lavoro').update({ revisioni_presidi: [] }).eq('id', '" + sch + "').select('id'); return r.error ? r.error.code : 'passato';");
      if (cons === '42501') ok('console: la segreteria non cambia la scelta con un update diretto (42501)'); else KO('update diretto: ' + cons);

      // ── 3. Rappresentante ──────────────────────────────────────────
      const sRap = await sessioneCome(browser, url, rap, 390); sessioni.push(sRap);
      const n1 = await contaToccaAMe(sRap, 'revisioni-da-decidere');
      if (n1 === 1) ok('rappresentante: «🔧 Estintori da revisionare: il cliente deve scegliere» = 1 in Cosa tocca a me'); else KO('contatore del rappresentante: ' + n1);
      await sRap.page.evaluate(() => apriRevisioniDaDecidere());
      await attendiQuiete(sRap.stato, 2500);
      const tm = await testoDi(sRap, 'm-revisioni-decidere');
      const primoBtn = await sRap.page.evaluate(() => { const b = document.querySelector('#m-revisioni-decidere .buono-revisione button'); return b ? b.textContent + '|' + b.dataset.c : 'manca'; });
      if (/F2214-E2/.test(tm) && /= 53,10 € contro/.test(tm) && primoBtn === '🆕 Il cliente sceglie la sostituzione|sostituzione') ok('rappresentante: finestra con il confronto, primo bottone «🆕 Il cliente sceglie la sostituzione»');
      else KO('finestra del rappresentante: ' + tm.slice(0, 600) + ' / ' + primoBtn);
      await sRap.page.screenshot({ path: path.join(CARTELLA_OUT, 'rappresentante-revisioni-390.png'), fullPage: true });
      await sRap.page.evaluate(() => { const b = document.querySelector('#m-revisioni-decidere .buono-revisione button'); b.click(); b.click(); });
      await attendiQuiete(sRap.stato, 2500);
      const dopo = JSON.parse(psql("select revisioni_presidi::text from public.schede_lavoro where id = " + q(sch)));
      const b2 = dopo.find(x => x.presidio_id === e2) || {};
      if (b2.scelta === 'sostituzione' && b2.scelta_ruolo === 'rappresentante' && b2.scelta_dove === 'dopo' && b2.scelta_prima === 'da_decidere') ok('rappresentante: scelta «sostituzione» scritta nel buono (dopo, con il suo nome)'); else KO('scelta del rappresentante: ' + JSON.stringify(b2));
      const tm2 = await testoDi(sRap, 'm-revisioni-decidere');
      const n2 = await contaToccaAMe(sRap, 'revisioni-da-decidere');
      if (/Nessun estintore in attesa/.test(tm2) && n2 === 0) ok('rappresentante: finestra vuota e contatore a 0 dopo la scelta'); else KO('dopo la scelta: ' + tm2.slice(0, 200) + ' / ' + n2);
    }
    // ── Errori ─────────────────────────────────────────────────────────
    for (const s of sessioni) {
      const js = s.stato.erroriJs;
      const reti = s.stato.rete.filter(r => !rpcAttivaMancante(r)).filter(r => !(r.status === 400 || r.status === 401 || r.status === 403 || r.status === 404) || /revision|fascia_revisione/.test(r.dove) && !/schede_lavoro/.test(r.dove));
      if (js.length) KO('errori JavaScript: ' + js.join(' | '));
      if (reti.length) KO('richieste fallite: ' + JSON.stringify(reti.slice(0, 5)));
      if (s.stato.bloccate.length) ok('richieste esterne bloccate: ' + [...new Set(s.stato.bloccate)].join(', '));
    }
    if (!sessioni.some(s => s.stato.erroriJs.length)) ok('nessun errore JavaScript nelle pagine');
  } catch (e) {
    KO('ERRORE DELLA PROVA: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    // pulizia dei dati di prova
    try {
      psql(R + "delete from public.schede_foto where scheda_id in (select id from public.schede_lavoro where cliente_id = " + q(cli) + ")" +
        "; delete from public.schede_lavoro where cliente_id = " + q(cli) + "; delete from public.ordini_lavoro where cliente_id = " + q(cli) +
        "; delete from public.impianti where cliente_id = " + q(cli) + "; delete from public.clienti_periodicita where cliente_id = " + q(cli) +
        "; delete from public.prodotti_catalogo where id in (" + prodotti.map(q).join(', ') + ")" +
        "; delete from public.sedi_cliente where cliente_id = " + q(cli) + "; delete from public.clienti where id in (" + q(cli) + ", " + q(cli2) + ")");
    } catch (e) { console.warn('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK (' + righe.length + ' controlli)');
  process.exit(fallimenti.length ? 1 : 0);
})();
