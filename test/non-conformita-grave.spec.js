#!/usr/bin/env node
// F22.4 non conformità grave nel Service (sql/360 + js/11, js/04, js/06, js/46, js/58), Chrome headless,
// SOLO DATABASE LOCALE (una copia: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>), con sql/360.
// Tecnico (390 px): «🚨 Non conformità grave» nella scheda, firma con il dito sul telefono, salvataggio: avviso
// urgente al capo tecnico e al rappresentante, modulo PDF; seconda scheda senza firma (conferma). Rappresentante:
// «✉️ Manda per email». Il giorno dopo: segreteria con l'avviso e la riga in Cosa tocca a me, approvazione con
// conferma. Capo tecnico: «✔️ Presa visione ricevuta per email» (avviso della segreteria chiuso). Da console
// Acquisti, ingegnere e contabile rifiutati dal database.
// Con NC_GRAVE_SENZA=1 (database SENZA sql/360): nessun riquadro, scheda salvata come prima, nessun errore.
// Uso: cd test && node non-conformita-grave.spec.js   (uscita 0 = TUTTO OK)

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
const CARTELLA_OUT = CONF.NC_GRAVE_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-nc-grave');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F22.4';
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





const SENZA = CONF.NC_GRAVE_SENZA === '1';
const ODL_NOTA = 'PROVA F22.4';
async function nuovoIntervento(cli, tecId) {
  return psql("set session_replication_role = replica; insert into public.ordini_lavoro (cliente_id, tipo, tecnico_id, data_pianificata, stato, note_per_tecnico) values (" +
    q(cli) + ", 'ordinario_programmato', " + q(tecId) + ", current_date, 'pianificato', " + q(ODL_NOTA) + ") returning id").split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
}
async function aprireScheda(s, odl) {
  await s.page.evaluate(() => gotoPage('tecnico'));
  await attendiQuiete(s.stato, 1500);
  await s.page.evaluate(async id => { await disegnaTendinaInterventiTecnico(); ge('tc-odl').value = id; await preloadFromOdl(); }, odl);
  await attendiQuiete(s.stato, 1500);
  await s.page.evaluate(() => { tnext(0); });
  await attendi(300);
  await s.page.evaluate(() => { tnext(1); });
  await attendiQuiete(s.stato, 800);
}
async function firmaConIlDito(s) {
  const r = await s.page.evaluate(() => { const b = ge('ncf-tela').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
  await s.page.mouse.move(r.x + r.w * 0.1, r.y + r.h * 0.6);
  await s.page.mouse.down();
  for (let i = 1; i <= 20; i++) await s.page.mouse.move(r.x + r.w * (0.1 + i * 0.035), r.y + r.h * (0.6 - 0.3 * Math.sin(i / 3)));
  await s.page.mouse.up();
}
async function contaToccaAMe(s, id) {
  return s.page.evaluate(async x => { await caricaToccaAMe(); const r = risultatiToccaAMe[x]; return r ? r.n : null; }, id);
}

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const c360 = psql("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'schede_lavoro' and column_name = 'nc_grave'");
  if (SENZA && c360 !== '0') fermati('NC_GRAVE_SENZA=1 ma sql/360 è nel database');
  if (!SENZA && c360 !== '1') fermati('sql/360 non eseguito nel database locale');
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const ct = primo('capo_tecnico'), seg = primo('segreteria'), com = primo('commerciale'), tec = primo('tecnico'), rap = primo('rappresentante'),
    ing = primo('ingegnere'), cont = primo('contabile');
  const [cli, rapPrima] = psql("select id || '|' || coalesce(rappresentante_id::text, '') from public.clienti where eliminato_il is null order by creato_il limit 1").split('|');
  // il cliente di prova è del rappresentante (rimesso com'era alla fine)
  psql("set session_replication_role = replica; update public.clienti set rappresentante_id = " + q(rap.id) + " where id = " + q(cli));
  const avvisiPrima = SENZA ? 0 : Number(psql('select coalesce(max(id), 0) from public.avvisi'));
  const odl1 = await nuovoIntervento(cli, tec.id), odl2 = await nuovoIntervento(cli, tec.id);
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 90000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  try {
    // 1. Tecnico a 390 px
    let s = await sessioneCome(browser, url, tec, 390); sessioni.push(s);
    await aprireScheda(s, odl1);
    const card = await s.page.evaluate(() => getComputedStyle(ge('tc-nc-card')).display !== 'none');
    if (SENZA) {
      if (card) KO('senza sql/360 il riquadro «Non conformità grave» non deve comparire');
      else righe.push('tecnico senza sql/360: nessun riquadro «Non conformità grave»');
      await s.page.evaluate(() => tnext(2));
      await attendiQuiete(s.stato, 800);
      await s.page.evaluate(() => tnav(4));
      await attendiQuiete(s.stato, 800);
      if (await s.page.evaluate(() => getComputedStyle(ge('tc-nc-presa')).display !== 'none')) KO('senza sql/360 compare la presa visione');
      await s.page.evaluate(() => salvaInt());
      await attendiQuiete(s.stato, 2500);
      const r = psql("select o.stato || '|' || s.stato from public.ordini_lavoro o join public.schede_lavoro s on s.odl_id = o.id where o.id = " + q(odl1));
      if (r !== 'completato|firmata') KO('senza sql/360 la scheda non si salva come prima: ' + r); else righe.push('tecnico senza sql/360: scheda salvata come prima (intervento completato, scheda firmata)');
      await chiudi(s);
      s = await sessioneCome(browser, url, seg, 1280); sessioni.push(s);
      const sid = psql('select id from public.schede_lavoro where odl_id = ' + q(odl1));
      await s.page.evaluate(async id => { await openScheda(id); }, sid);
      await attendiQuiete(s.stato, 2000);
      if (await s.page.evaluate(() => getComputedStyle(ge('ms-nc-grave')).display !== 'none')) KO('senza sql/360 la scheda mostra il riquadro');
      await s.page.evaluate(async id => { await chgStato(id, 'approvata'); }, sid);
      await attendiQuiete(s.stato, 1500);
      if (psql('select stato from public.schede_lavoro where id = ' + q(sid)) !== 'approvata') KO('senza sql/360 l\'approvazione non va'); else righe.push('segreteria senza sql/360: scheda e approvazione come prima');
      if (await contaToccaAMe(s, 'nc-grave-giorno-dopo') !== null) KO('senza sql/360 la riga di Cosa tocca a me deve restare nascosta');
      await chiudi(s);
    } else {
      if (!card) throw new Error('tecnico: manca il riquadro «Non conformità grave»');
      await s.page.evaluate(() => { ge('tc-nc-grave').checked = true; toggleNcGrave(); });
      // senza testo non va avanti
      const fermo = await s.page.evaluate(() => { tnext(2); return ge('ts2').classList.contains('on'); });
      if (!fermo) KO('tecnico: con la spunta e senza testo è andato avanti');
      await s.page.evaluate(() => { aggiungiEsempioNcGrave(0); ge('tc-nc-testo').value += 'magazzino piano terra, chiudiporta rotto'; ge('tc-nc-proposta').value = 'Sostituzione del chiudiporta'; });
      const esito = await s.page.evaluate(() => v('tc13'));
      if (esito !== 'non_conforme_urgente') KO('esito non portato a «Non conforme — URGENTE»: ' + esito);
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'tecnico-nc-390.png') });
      await s.page.evaluate(() => tnext(2));
      await attendiQuiete(s.stato, 1200);
      await s.page.evaluate(() => tnav(4));
      await attendiQuiete(s.stato, 1200);
      if (!(await s.page.evaluate(() => getComputedStyle(ge('tc-nc-presa')).display !== 'none'))) KO('passo Chiusura: manca la presa visione');
      await s.page.evaluate(() => { ge('tc-nc-resp').value = 'Mario Rossi'; ge('tc-nc-email').value = ''; });
      // anteprima del modulo prima della firma
      const primaDl = fs.readdirSync(path.join(CARTELLA_OUT, 'download')).length;
      await s.page.evaluate(() => stampaModuloNcGrave(datiNcGraveTecnico()));
      await attendi(2500);
      const dirDl = path.join(CARTELLA_OUT, 'download');
      const anteprima = fs.readdirSync(dirDl).filter(f => /^Non_conformita_grave_.*\.pdf$/.test(f));
      if (!anteprima.length) KO('anteprima del modulo PDF non scaricata');
      anteprima.forEach(f => fs.renameSync(path.join(dirDl, f), path.join(dirDl, 'anteprima-' + Date.now() + '-' + f)));
      // firma con il dito
      await s.page.evaluate(() => apriFirmaNc(''));
      await attendi(300);
      await s.page.evaluate(() => confermaFirmaNc());
      if (await s.page.evaluate(() => !!NCG.firma)) KO('firma vuota accettata');
      await firmaConIlDito(s);
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'tecnico-firma-390.png') });
      await s.page.evaluate(() => confermaFirmaNc());
      if (!(await s.page.evaluate(() => !!NCG.firma && /Firmato da Mario Rossi/.test(ge('tc-nc-firma-stato').textContent)))) KO('firma non presa');
      else righe.push('tecnico (390 px): «🚨 Non conformità grave» con esempi, testo obbligatorio solo con la spunta, firma con il dito («✓ Conferma firma»), firma vuota rifiutata');
      await s.page.evaluate(() => { const b = ge('savebtn'); b.click(); b.click(); });
      await attendiQuiete(s.stato, 3000);
      const sc1 = psql("select id || '|' || nc_grave || '|' || coalesce(nc_grave_presa_visione, '-') || '|' || coalesce(nc_grave_presa_visione_nome, '-') || '|' || (nc_grave_firma like 'data:image/png;base64,%') || '|' || (nc_grave_presa_visione_il is not null) from public.schede_lavoro where odl_id = " + q(odl1));
      const [s1] = sc1.split('|');
      if (sc1.split('\n').length !== 1 || sc1.slice(s1.length) !== '|true|firma|Mario Rossi|true|true') KO('scheda 1: ' + sc1);
      else righe.push('tecnico: scheda salvata (una, doppio tocco) con la non conformità e la firma (nome, data e ora dal database)');
      const av = psql("select string_agg(coalesce(destinatario_ruolo, '') || ':' || coalesce(destinatario_id::text, '') || ':' || urgente, ',' order by id) from public.avvisi where tipo = 'nc_grave' and rif_id = " + q(s1) + " and id > " + avvisiPrima);
      if (av !== 'capo_tecnico::true,titolare:' + rap.id + ':true' && av !== 'capo_tecnico::true,rappresentante:' + rap.id + ':true') KO('avvisi urgenti: ' + av);
      else righe.push('database: avviso URGENTE al capo tecnico e al rappresentante del cliente con la proposta di intervento');
      const finestra = await s.page.evaluate(() => ge('m-nc-grave').classList.contains('on') ? ge('ncg-corpo').innerText : '');
      if (!/Presa visione con la firma di Mario Rossi/.test(finestra)) KO('finestra dopo il salvataggio: ' + finestra.slice(0, 300)); else righe.push('tecnico: dopo il salvataggio la finestra «🚨 Non conformità grave» con la firma');
      await s.page.evaluate(id => stampaModuloNcGrave(id), s1);
      await attendi(2500);
      const pdf = fs.readdirSync(dirDl).filter(f => /^Non_conformita_grave_.*\.pdf$/.test(f));
      const dim = pdf.length ? fs.statSync(path.join(dirDl, pdf[0])).size : 0;
      if (fs.readdirSync(dirDl).length - primaDl < 2 || !pdf.length || dim < 5000) KO('modulo PDF della scheda salvata non scaricato (' + dim + ' byte)');
      else righe.push('modulo di comunicazione PDF scaricato: anteprima prima della firma e scheda salvata con la firma (' + dim + ' byte)');
      await s.page.evaluate(() => closeM('m-nc-grave'));
      // seconda scheda senza firma: conferma e salvataggio
      await aprireScheda(s, odl2);
      await s.page.evaluate(() => { ge('tc-nc-grave').checked = true; toggleNcGrave(); aggiungiEsempioNcGrave(1); ge('tc-nc-testo').value += 'UNI 45 del corridoio'; });
      await s.page.evaluate(() => tnext(2));
      await attendiQuiete(s.stato, 1200);
      await s.page.evaluate(() => tnav(4));
      await attendiQuiete(s.stato, 1200);
      await s.page.evaluate(() => { ge('tc-nc-resp').value = 'Mario Rossi'; ge('tc-nc-email').value = ''; });
      s.dialoghi = [];
      s.page.on('dialog', d => s.dialoghi.push(d.message()));
      await s.page.evaluate(() => salvaInt());
      await attendiQuiete(s.stato, 3000);
      const s2 = psql("select id || '|' || nc_grave || '|' || coalesce(nc_grave_presa_visione, '-') from public.schede_lavoro where odl_id = " + q(odl2));
      const s2id = s2.split('|')[0];
      if (!/\|true\|-$/.test(s2) || !s.dialoghi.some(m => /non ha firmato la presa visione/.test(m))) KO('scheda 2 senza firma: ' + s2 + ' / ' + s.dialoghi.join(' | '));
      else righe.push('tecnico: senza firma solo una conferma («Salvare lo stesso?»), la scheda si salva e la non conformità resta aperta');
      const nTec = await contaToccaAMe(s, 'nc-grave-senza-presa-visione');
      if (nTec !== 1) KO('Cosa tocca a me del tecnico: ' + nTec); else righe.push('tecnico: in Cosa tocca a me «Non conformità gravi senza presa visione» (1)');
      await chiudi(s);
      // 2. Rappresentante: dall'avviso, «Manda per email»
      s = await sessioneCome(browser, url, rap, 390); sessioni.push(s);
      const nRap = await contaToccaAMe(s, 'nc-grave-senza-presa-visione');
      if (nRap !== 1) KO('Cosa tocca a me del rappresentante: ' + nRap);
      await s.page.evaluate(() => leggiMieiAvvisi(true));
      const azione = await s.page.evaluate(async id => {
        const r = await db.from('avvisi').select('*').eq('tipo', 'nc_grave').eq('rif_id', id).limit(1);
        const a = (r.data || [])[0];
        if (!a) return 'nessun avviso';
        const az = (AZIONI_RAPIDE_AVVISO.nc_grave || [])[0];
        if (!az || !az.puo(a)) return 'azione mancante';
        await az.fai(a);
        return 'ok';
      }, s2id);
      await attendiQuiete(s.stato, 1500);
      if (azione !== 'ok') KO('rappresentante: avviso ' + azione);
      await s.page.evaluate(() => { ge('ncg-email').value = 'mario.rossi@prova-f224.it'; });
      await s.page.screenshot({ path: path.join(CARTELLA_OUT, 'rappresentante-nc-390.png') });
      // la mail NON si apre davvero (niente programma di posta del Mac durante la prova): si controlla solo l'indirizzo
      await s.page.evaluate(() => { window.__mailNc = ''; apriMailNcGrave = h => { window.__mailNc = h; }; });
      await s.page.evaluate(() => document.querySelector('#ncg-corpo button[onclick^="mandaEmailNcGrave"]').click());
      await attendi(500);
      if (!/^mailto:mario\.rossi%40prova-f224\.it\?subject=/.test(await s.page.evaluate(() => window.__mailNc))) KO('rappresentante: mail non preparata');
      await attendiQuiete(s.stato, 2000);
      const em = psql('select coalesce(nc_grave_email, \'-\') || \'|\' || (nc_grave_email_inviata_il is not null) || \'|\' || coalesce(nc_grave_presa_visione, \'-\') from public.schede_lavoro where id = ' + q(s2id));
      if (em !== 'mario.rossi@prova-f224.it|true|-') KO('rappresentante: email ' + em);
      else righe.push('rappresentante (390 px): Cosa tocca a me (1), «🚨 Apri la non conformità» dall\'avviso urgente, «✉️ Manda per email» registrata (presa visione ancora da avere)');
      await chiudi(s);
      // 3. Il giorno dopo: segreteria
      psql("set session_replication_role = replica; update public.schede_lavoro set creato_il = now() - interval '1 day' where id = " + q(s2id));
      s = await sessioneCome(browser, url, seg, 1280); sessioni.push(s);
      const nSeg = await contaToccaAMe(s, 'nc-grave-giorno-dopo');
      await attendiQuiete(s.stato, 1500);
      const avSeg = psql("select count(*) || '|' || bool_and(urgente) from public.avvisi where tipo = 'nc_grave_presa_visione' and destinatario_ruolo = 'segreteria' and stato = 'aperto' and rif_id = " + q(s2id));
      if (nSeg !== 1 || avSeg !== '1|true') KO('segreteria il giorno dopo: riga ' + nSeg + ', avviso ' + avSeg);
      else righe.push('segreteria il giorno dopo: riga «Non conformità gravi senza presa visione da ieri o prima» (1) e avviso URGENTE nella campanella');
      await s.page.evaluate(async id => { await openScheda(id); }, s2id);
      await attendiQuiete(s.stato, 2000);
      const box = await s.page.evaluate(() => (ge('ms-nc-grave') || {}).innerText || '');
      if (!/Non conformità grave/.test(box) || !/Senza presa visione/.test(box)) KO('scheda della segreteria: ' + box);
      s.dialoghi = [];
      s.page.on('dialog', d => s.dialoghi.push(d.message()));
      await s.page.evaluate(async id => { await chgStato(id, 'approvata'); }, s2id);
      await attendiQuiete(s.stato, 1500);
      if (psql('select stato from public.schede_lavoro where id = ' + q(s2id)) !== 'approvata' || !s.dialoghi.some(m => /SENZA la presa visione/.test(m))) KO('approvazione con conferma: ' + s.dialoghi.join(' | '));
      else righe.push('segreteria: riquadro 🚨 nella scheda; approvazione senza presa visione = solo una conferma');
      await chiudi(s);
      // 4. Capo tecnico: presa visione ricevuta per email
      s = await sessioneCome(browser, url, ct, 1280); sessioni.push(s);
      const nCt = await contaToccaAMe(s, 'nc-grave-senza-presa-visione');
      if (nCt !== 1) KO('Cosa tocca a me del capo tecnico: ' + nCt);
      await s.page.evaluate(() => vaiToccaAMe('nc-grave-senza-presa-visione'));
      await attendiQuiete(s.stato, 1500);
      const el = await s.page.evaluate(() => (ge('ncg-elenco') || {}).innerText || '');
      if (!/Senza presa visione/.test(el) || !/Mail mandata/.test(el) || !/Presa visione firmata/.test(el)) KO('elenco del capo tecnico: ' + el.slice(0, 300));
      await s.page.evaluate(id => apriNcGrave(id), s2id);
      await attendiQuiete(s.stato, 1500);
      await s.page.evaluate(() => { ge('ncg-resp').value = 'Mario Rossi'; document.querySelector('#ncg-corpo button[onclick^="presaVisioneEmailNcGrave"]').click(); });
      await attendiQuiete(s.stato, 2000);
      const pv = psql("select nc_grave_presa_visione || '|' || nc_grave_presa_visione_nome || '|' || (nc_grave_presa_visione_da_nome is not null) from public.schede_lavoro where id = " + q(s2id));
      const chiuso = psql("select string_agg(stato, ',') from public.avvisi where tipo = 'nc_grave_presa_visione' and rif_id = " + q(s2id));
      if (pv !== 'email|Mario Rossi|true' || chiuso !== 'fatto') KO('capo tecnico: presa visione ' + pv + ', avviso segreteria ' + chiuso);
      else righe.push('capo tecnico: elenco da Cosa tocca a me, «✔️ Presa visione ricevuta per email»: registrata, avviso della segreteria chiuso da solo');
      await chiudi(s);
      // 5. Console: ruoli non ammessi e update diretti rifiutati dal database
      const s3 = psql("set session_replication_role = replica; insert into public.schede_lavoro (tecnico_id, cliente_id, data_intervento, stato, nc_grave, nc_grave_testo, lavori_eseguiti) values (" + q(tec.id) + ", " + q(cli) + ", current_date, 'firmata', true, 'Centrale di rivelazione in guasto', 'PROVA F22.4 console') returning id").split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
      for (const [u, nome] of [[com, 'Acquisti (commerciale)'], [ing, 'ingegnere'], [cont, 'contabile']]) {
        if (!u) continue;
        try { await rest('/rpc/registra_presa_visione_nc', tokenDi(u), { metodo: 'POST', corpo: { p_scheda_id: s3, p_modo: 'email', p_nome: 'Console' } }); KO(nome + ': presa visione registrata da console'); }
        catch (e) { righe.push('console di ' + nome + ': registra_presa_visione_nc rifiutata (' + e.message.slice(0, 80) + ')'); }
      }
      try { await rest('/schede_lavoro?id=eq.' + s3, tokenDi(tec), { metodo: 'PATCH', corpo: { nc_grave_presa_visione: 'email', nc_grave_presa_visione_nome: 'Console', nc_grave_presa_visione_il: new Date().toISOString() } }); KO('tecnico: presa visione scritta da console'); }
      catch (e) { righe.push('console del tecnico: update diretto della presa visione rifiutato (' + e.message.slice(0, 80) + ')'); }
      try { await rest('/rpc/avvisa_nc_grave_senza_presa_visione', tokenDi(rap), { metodo: 'POST', corpo: {} }); KO('rappresentante: avviso del giorno dopo da console'); }
      catch (e) { righe.push('console del rappresentante: avviso del giorno dopo rifiutato (' + e.message.slice(0, 60) + ')'); }
    }
    for (const x of sessioni) {
      if (x.stato.erroriJs.length) KO('errori JavaScript: ' + x.stato.erroriJs.join(' | '));
      if (x.stato.console.length) righe.push('(console: ' + x.stato.console.slice(0, 3).join(' | ') + ')');
      const rete = x.stato.rete.filter(r => !rpcAttivaMancante(r) && !(/^\/impianti$/.test(r.dove) && /relationship between 'impianti' and 'impianti'/.test(r.msg)) && !/_attiv[oie]$|stati_fornitore_controlli|elimina_richiesta_acquisto|emetti_nota_credito_parziale/.test(r.dove) && !/storage\.objects/.test(r.msg || '') && (r.status >= 500 || /does not exist|Could not find/i.test(r.msg)));
      if (rete.length) KO('errori del database: ' + rete.map(r => r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg).join(' | '));
      const r400 = x.stato.rete.filter(r => /ordini_lavoro|schede_lavoro|nc_grave|presa_visione|avvisi/.test(r.dove) && !/nc_grave_attiva/.test(r.dove));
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
        (SENZA ? '' : "delete from public.avvisi where tipo in ('nc_grave', 'nc_grave_presa_visione') and id > " + avvisiPrima + "; ") +
        "delete from public.schede_lavoro where odl_id in (select id from public.ordini_lavoro where note_per_tecnico = " + q(ODL_NOTA) + ") or lavori_eseguiti like 'PROVA F22.4%'; " +
        "delete from public.ordini_lavoro where note_per_tecnico = " + q(ODL_NOTA) + "; " +
        "update public.clienti set rappresentante_id = " + (rapPrima ? q(rapPrima) : 'null') + " where id = " + q(cli));
    } catch (e) { console.error('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log(r));
  console.log('Schermate: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
