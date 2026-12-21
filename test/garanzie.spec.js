#!/usr/bin/env node
// F22.3 reclami e garanzie dopo la chiusura (sql/359 + js/42, js/43, js/05), Chrome headless,
// SOLO DATABASE LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>), con sql/358 e 359.
// Reclamo su una commessa chiusa: il capo tecnico crea dal reclamo l'intervento in garanzia (doppio tocco = uno
// solo); la scheda approvata non è tra quelle da fatturare per la segreteria, il buono dice «non si fattura» e
// mostra causale e costo; da console tecnico e Acquisti rifiutati, la fattura rifiutata dal database.
// Con GARANZIE_SENZA=1 (database con sql/358 ma SENZA sql/359): nessun riquadro, fatture come prima, nessun errore.
// Uso: cd test && node garanzie.spec.js   (uscita 0 = TUTTO OK)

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
const CARTELLA_OUT = CONF.GARANZIE_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-garanzie');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F22.3';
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

const SENZA = CONF.GARANZIE_SENZA === '1';
(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'ticket_clienti' and column_name = 'prima_risposta_entro'") !== '1') fermati('sql/358 non eseguito nel database locale');
  const c359 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'ordini_lavoro' and column_name = 'garanzia_causale'");
  if (SENZA && c359 !== '0') fermati('GARANZIE_SENZA=1 ma sql/359 è nel database');
  if (!SENZA && c359 !== '1') fermati('sql/359 non eseguito nel database locale');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), ct = primo('capo_tecnico'), seg = primo('segreteria'), com = primo('commerciale'), tec = primo('tecnico');
  const [cmId, cliId, statoPrima] = psql("select id || '|' || cliente_id || '|' || stato from public.commesse where cliente_id is not null order by creato_il limit 1").split('|');
  const TITOLO = 'PROVA F22.3 porta REI del magazzino';
  // commessa chiusa per la prova (rimessa com'era alla fine)
  psql("set session_replication_role = replica; update public.commesse set stato = 'chiusa' where id = " + q(cmId));
  const rec = await rest('/ticket_clienti?select=id', tokenDi(seg), { metodo: 'POST', corpo: { cliente_id: cliId, commessa_id: cmId, tipo: 'reclamo', titolo: TITOLO }, headers: { Prefer: 'return=representation' } });
  const recId = rec[0].id;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    // 1. Capo tecnico: «Gestisci» il reclamo
    let s = await sessioneCome(browser, url, ct, 1280); sessioni.push(s);
    await s.page.evaluate(async id => { await apriTicket(id); }, recId);
    await attendiQuiete(s.stato, 1500);
    let t = await s.page.evaluate(() => (ge('m-ticket-body') || {}).innerText || '');
    const riquadro = await s.page.evaluate(() => !!ge('gar-causale'));
    if (SENZA) {
      if (riquadro || /Intervento in garanzia/.test(t)) KO('senza sql/359 il riquadro della garanzia non deve comparire');
      else righe.push('capo tecnico senza sql/359: reclamo come prima (Pianifica intervento), nessun riquadro della garanzia');
      if (!/Pianifica intervento/.test(t)) KO('senza sql/359 manca «Pianifica intervento»');
      await chiudi(s);
      s = await sessioneCome(browser, url, seg, 1280); sessioni.push(s);
      await s.page.evaluate(async () => { await gotoPage('fatture'); });
      await attendiQuiete(s.stato, 2500);
      t = await s.page.evaluate(() => (ge('pg-fatture') || {}).innerText || '');
      if (/in garanzia/.test(t)) KO('senza sql/359 la pagina Fatture non deve parlare di garanzie'); else righe.push('segreteria senza sql/359: pagina Fatture come prima');
      await chiudi(s);
    } else {
      if (!riquadro || !/Commessa .* chiusa: il lavoro da rifare è in garanzia/.test(t)) throw new Error('capo tecnico: riquadro della garanzia mancante: ' + t.slice(0, 300));
      // senza causale non crea nulla
      await s.page.evaluate(d => { ge('gar-data').value = d; }, new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10));
      await s.page.evaluate(() => creaInterventoGaranzia(document.querySelector('button[onclick^="creaInterventoGaranzia"]')));
      await attendiQuiete(s.stato, 800);
      if (psql("select count(*) from public.ordini_lavoro where reclamo_id = " + q(recId)) !== '0') KO('senza causale è stato creato un intervento');
      await s.page.evaluate(id => { ge('gar-tec').value = id; ge('gar-causale').value = 'difetto_installazione'; ge('gar-nota').value = 'Regolare il chiudiporta'; }, tec.id);
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'capo-tecnico-garanzia.png') });
      await s.page.evaluate(() => { const b = document.querySelector('button[onclick^="creaInterventoGaranzia"]'); b.click(); b.click(); });
      await attendiQuiete(s.stato, 2500);
      const o = psql("select count(*) || '|' || max(tipo) || '|' || max(commessa_id::text) || '|' || max(garanzia_causale) || '|' || max(tecnico_id::text) || '|' || max(stato) from public.ordini_lavoro where reclamo_id = " + q(recId));
      const tk = psql("select odl_id || '|' || stato from public.ticket_clienti where id = " + q(recId));
      const odlId = psql("select id from public.ordini_lavoro where reclamo_id = " + q(recId) + " limit 1");
      if (o !== '1|garanzia|' + cmId + '|difetto_installazione|' + tec.id + '|pianificato' || tk !== odlId + '|in_lavorazione') KO('intervento in garanzia: ' + o + ' / reclamo ' + tk);
      else righe.push('capo tecnico: «🛡️ Crea intervento in garanzia» dal reclamo sulla commessa chiusa: un solo intervento (doppio tocco), tipo garanzia, commessa e causale, reclamo in lavorazione');
      t = await s.page.evaluate(() => (ge('m-ticket-body') || {}).innerText || '');
      if (!/Intervento n\. \d+/.test(t) || await s.page.evaluate(() => !!ge('gar-causale'))) KO('dopo la creazione il riquadro deve mostrare l\'intervento senza il modulo: ' + t.slice(0, 200));
      const errDoppio = s.stato.rete.filter(r => /crea_intervento_garanzia/.test(r.dove));
      if (errDoppio.length) KO('doppio tocco: ' + errDoppio.map(r => r.status + ' ' + r.msg).join(' | '));
      await apriCommessa(s, cmId);
      t = await s.page.evaluate(() => (ge('cmd-garanzie') || {}).innerText || '');
      if (!/Interventi in garanzia \(1/.test(t)) KO('commessa: manca l\'elenco delle garanzie: ' + t); else righe.push('capo tecnico: nella commessa «🛡️ Interventi in garanzia (1, senza fattura)»');
      await chiudi(s);
      // 2. Il tecnico esegue: appuntamento fissato e scheda approvata (preparati come amministratore)
      psql("select set_config('toli.appuntamento', 'si', false); update public.ordini_lavoro set appuntamento_giorno = data_pianificata, stato = 'completato' where id = " + q(odlId));
      const schedaId = psql("insert into public.schede_lavoro (odl_id, tecnico_id, cliente_id, data_intervento, stato, ore_lavorate, lavori_eseguiti) values (" + q(odlId) + ", " + q(tec.id) + ", " + q(cliId) + ", current_date, 'approvata', 2, 'PROVA F22.3 regolato il chiudiporta') returning id").split('\n')[0];
      // 3. Segreteria: Fatture, bozza, buono
      s = await sessioneCome(browser, url, seg, 1280); sessioni.push(s);
      await s.page.evaluate(async () => { await gotoPage('fatture'); });
      await attendiQuiete(s.stato, 3000);
      t = await s.page.evaluate(() => (ge('fat-schede-box') || {}).textContent || '');
      if (/PROVA F22\.3|regolato il chiudiporta/.test(t) || !/in garanzia non è in elenco|in garanzia non sono in elenco/.test(t)) KO('Schede da fatturare: ' + t.slice(0, 300));
      else righe.push('segreteria: la scheda in garanzia non è tra le «Schede da fatturare» (riga «🛡️ … non si fattura»)');
      await s.page.evaluate(async id => { await apriBozzaDaScheda(id); }, schedaId);
      await attendiQuiete(s.stato, 1000);
      if (await s.page.evaluate(() => ge('m-fattura') && ge('m-fattura').classList.contains('on'))) KO('apriBozzaDaScheda ha aperto la bozza di un intervento in garanzia');
      else righe.push('segreteria: «Crea bozza» su una scheda in garanzia si ferma («Intervento in garanzia: non si fattura»)');
      await s.page.evaluate(async id => { await openScheda(id); }, schedaId);
      await attendiQuiete(s.stato, 3000);
      t = await s.page.evaluate(() => (ge('ms-buono') || {}).textContent || '');
      const bottoneBozza = await s.page.evaluate(() => !!document.querySelector('#ms-buono button[onclick^="apriBozzaDaScheda"]'));
      if (!/Intervento in garanzia \(senza fattura\)/.test(t) || !/Errore di installazione/.test(t) || !/In garanzia: non si fattura/.test(t) || bottoneBozza || /Su chiamata|si fattura a parte/.test(t))
        KO('buono di lavoro: ' + t.slice(0, 600));
      else righe.push('segreteria: buono con «🛡️ Intervento in garanzia», causale, «non si fattura», niente «Crea bozza fattura» e niente regola fuori contratto');
      if (!/Costo per l'azienda/.test(t)) KO('buono: manca il costo per l\'azienda'); else righe.push('segreteria: nel buono il costo per l\'azienda (ore × tariffa + materiale DDT)');
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'segreteria-buono.png') });
      await chiudi(s);
      // 4. Console: ruoli non ammessi e fattura rifiutati dal database
      for (const [u, nome] of [[com, 'Acquisti (commerciale)'], [tec, 'tecnico']]) {
        try { await rest('/rpc/crea_intervento_garanzia', tokenDi(u), { metodo: 'POST', corpo: { p_reclamo_id: recId, p_data: '2030-01-10', p_causale: 'cortesia' } }); KO(nome + ': intervento in garanzia creato da console'); }
        catch (e) { righe.push('console di ' + nome + ': crea_intervento_garanzia rifiutata (' + e.message.slice(0, 70) + ')'); }
      }
      try { await rest('/ordini_lavoro?id=eq.' + odlId, tokenDi(tec), { metodo: 'PATCH', corpo: { tipo: 'ordinario_chiamata' }, headers: { Prefer: 'return=representation' } }); if (psql("select tipo from public.ordini_lavoro where id = " + q(odlId)) !== 'garanzia') KO('tecnico: garanzia tolta da console'); else righe.push('console del tecnico: nessuna riga cambiata'); }
      catch (e) { righe.push('console del tecnico: garanzia non tolta (' + e.message.slice(0, 60) + ')'); }
      try { await rest('/rpc/salva_bozza_fattura', tokenDi(seg), { metodo: 'POST', corpo: { p_fattura_id: null, p_scheda_id: schedaId, p_iva_perc: 22, p_note: null, p_righe: [{ descrizione: 'x', quantita: 1, prezzo_unitario: 100, origine: 'scheda' }] } }); KO('segreteria: bozza di fattura salvata da console'); }
      catch (e) { righe.push('console della segreteria: bozza di fattura della scheda in garanzia rifiutata (' + e.message.slice(0, 70) + ')'); }
    }
    for (const x of sessioni) {
      if (x.stato.erroriJs.length) KO('errori JavaScript: ' + x.stato.erroriJs.join(' | '));
      if (x.stato.console.length) righe.push('(console: ' + x.stato.console.slice(0, 3).join(' | ') + ')');
      // impianti!impianti_sostituito_da_fkey (js/51, buono di lavoro): PGRST200 anche sul PostgREST locale principale, già così prima di F22.3
      const rete = x.stato.rete.filter(r => !rpcAttivaMancante(r) && !(/^\/impianti$/.test(r.dove) && /relationship between 'impianti' and 'impianti'/.test(r.msg)) && !/_attiv[oie]$|stati_fornitore_controlli|elimina_richiesta_acquisto|emetti_nota_credito_parziale/.test(r.dove) && !/storage\.objects/.test(r.msg || '') && (r.status >= 500 || /does not exist|Could not find/i.test(r.msg)));
      if (rete.length) KO('errori del database: ' + rete.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
      const r400 = x.stato.rete.filter(r => /ordini_lavoro|schede_lavoro|ticket_clienti|garanzi|fatture/.test(r.dove) && !/garanzie_attivo|reclami_attivo/.test(r.dove));
      if (r400.length) KO('richieste rifiutate del sito: ' + r400.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
    }
  } catch (e) {
    KO('interrotto: ' + e.message + ' ' + String(e.stack).split('\n').slice(1, 4).join(' '));
  } finally {
    for (const x of sessioni) { try { if (!x.chiuso) await x.contesto.close(); } catch (e) { /* chiuso */ } }
    await browser.close();
    srv.close();
    try {
      psql("set session_replication_role = replica; " +
        "delete from public.schede_lavoro where lavori_eseguiti like 'PROVA F22.3%'; " +
        "update public.ticket_clienti set odl_id = null where id = " + q(recId) + "; " +
        "delete from public.ordini_lavoro where note_per_tecnico like '%PROVA F22.3%'; " +
        "delete from public.ticket_clienti where titolo like 'PROVA F22.3%'; " +
        "update public.commesse set stato = " + q(statoPrima) + " where id = " + q(cmId));
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log(r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
