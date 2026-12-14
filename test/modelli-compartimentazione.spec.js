#!/usr/bin/env node
// F16.26 (sql/325, con 316 e 319-324; anche con sql/312): modello di
// partenza della compartimentazione, sigillatura degli attraversamenti.
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>, con
// sql/311, 316-324 e 325; facoltativo sql/312).
//  1. Ingegnere: apre la bozza di sql/325 (Verifiche tecniche → Modelli di
//     preventivo): nessun errore sotto le righe; «🧪 Prova su una posizione»
//     con 10 attraversamenti e ripristino → sigillatura, 10 etichette, posa,
//     ripristino, corretta posa; senza ripristino niente ripristino; una
//     parete → nessuna riga; senza numero «⚠️» sulle righe che lo usano.
//  2. Acquisti (sql/323): apre la bozza dal Catalogo, nessun errore, nessun
//     «✅ Attiva».
//  3. Titolare: attiva la bozza («✅ Attiva»): unico modello attivo della
//     compartimentazione.
//  4. Acquisti: «🧮 Genera voci dal modello» su un progetto con 3 schede di
//     compartimentazione (10 attraversamenti di tubi in plastica Ø 110 con
//     ripristino, 4 attraversamenti di cavi senza ripristino, una parete in
//     cartongesso 10 × 5 m): righe e quantità attese per scheda (la parete
//     non propone nulla), applicate e salvate (origine modello, etichetta
//     sotto la sigillatura, categorie), modello_versione
//     «compartimentazione vN». Con sql/312 le righe degli attraversamenti
//     (tipo, quanti, diametro) e il numero contato dal database.
// Alla fine dati di prova cancellati e modelli rimessi com'erano (stato,
// attivazione e aggiornato_il di prima: una bozza intatta resta con
// aggiornato_il = creato_il, così il ROLLBACK di sql/325 la riconosce
// ancora; controllo con md5).
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node modelli-compartimentazione.spec.js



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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-modelli-compartimentazione');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/325';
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


// ── Prova F16.26 (sql/325) ─────────────────────────────────────────────
const NOTA = 'PROVA sql/325';
const NOME_325 = 'Compartimentazione: sigillatura degli attraversamenti';
const SIGILLATURA = 'Sigillatura certificata degli attraversamenti (sistema classificato EI secondo tipo e diametro: collare, benda, sacchetto, mastice, schiuma o pannello)';
const ETICHETTA_ATTR = 'Etichetta di identificazione dell\'attraversamento';
const POSA = 'Posa in opera della sigillatura degli attraversamenti';
const RIPRISTINO = 'Ripristino del supporto attorno agli attraversamenti (parete, solaio o controsoffitto)';
const CORRETTA = 'Dichiarazione di corretta posa in opera';
const toastTesto = s => s.page.evaluate(() => (ge('toast') || {}).textContent || '');
async function vaiA(s, pagina) { await s.page.evaluate(p => gotoPage(p), pagina); await attendiQuiete(s.stato, 1500); }
async function apriEditor(s, preventivoId) {
  await s.page.evaluate(async id => { await openPreventivoDetail(id); }, preventivoId);
  await attendiQuiete(s.stato, 1200);
  await s.page.evaluate(() => { const t = [...document.querySelectorAll('#pg-preventivo-detail .tab')].find(x => /pvd-costi/.test(x.getAttribute('onclick') || '')); if (t) t.click(); });
  await s.page.waitForSelector('#pvv-totale-vendita', { timeout: 20000 });
  await attendiQuiete(s.stato, 1500);
}
const salva = async s => { const ok = await s.page.evaluate(async () => await salvaVociPreventivo()); await attendiQuiete(s.stato, 1500); return ok; };
async function apriGenera(s) {
  await s.page.click('#pgm-bottone');
  await s.page.waitForFunction(() => ge('m-genera-voci-modello') && ge('m-genera-voci-modello').classList.contains('on') && !ge('pgm-elenco').querySelector('.load'), { timeout: 20000 });
  await attendiQuiete(s.stato, 500);
  return s.page.evaluate(() => [...document.querySelectorAll('#pgm-elenco .pgm-luogo')].map(l => ({
    gruppo: l.querySelector('div').innerText.replace(/\s+/g, ' ').trim(),
    righe: [...l.querySelectorAll('.pgm-riga')].map(r => r.getAttribute('data-tipo') + ':' + r.innerText.replace(/\s+/g, ' ').trim())
  })));
}
// voci nel database: descrizione|voce sopra|gruppo|origine|quantità|calcolata|categoria
const vociElenco = id => psql(`select coalesce(string_agg(concat_ws('|', descrizione, coalesce((select p.descrizione from public.preventivi_voci p where p.id = v.padre_voce_id), '-'),
  coalesce((select ps.codice from public.progetti_tecnici_posizioni ps where ps.id = v.posizione_id), coalesce(gruppo, '-')), coalesce(origine, '-'), quantita::numeric(12,2), coalesce(quantita_calcolata::numeric(12,2)::text, '-'), categoria), ';' order by ordinamento, descrizione), '')
  from public.preventivi_voci v where preventivo_id = '${id}'`).split(';').filter(Boolean).map(r => r.split('|'));

// Righe attese per scheda (in ordine): "↳ " = sottocomponente; nome · quantità
const ATTESE = {
  tubi: [SIGILLATURA + '·10', '↳ ' + ETICHETTA_ATTR + '·10', POSA + '·10', RIPRISTINO + '·10', CORRETTA + '·1'],
  cavi: [SIGILLATURA + '·4', '↳ ' + ETICHETTA_ATTR + '·4', POSA + '·4', CORRETTA + '·1']
};
const CATEGORIE_ATTESE = { [SIGILLATURA]: 'materiale', [ETICHETTA_ATTR]: 'materiale', [POSA]: 'manodopera', [RIPRISTINO]: 'materiale', [CORRETTA]: 'manodopera' };
// testo di una riga «nuova» della finestra → "nome·quantità"
const rigaBreve = r => { const m = /^nuova:➕ (.+?) · quantità ([0-9,]+)/.exec(r); return m ? m[1] + '·' + m[2] : r; };

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const ha = (sql) => psql(sql) === '1';
  if (!ha("select count(*) from pg_proc where proname = 'modelli_preventivo_generazione_attiva'")) fermati('servono sql/316, 319, 320 nella copia');
  if (!ha("select count(*) from pg_proc where proname = 'modelli_preventivo_acquisti_attiva'")) fermati('serve sql/323 nella copia');
  const con312 = ha("select count(*) from pg_proc where proname = 'scheda_compartimentazione_attiva'");
  const lav = psql("select id from public.lavorazioni where codice = 'compartimentazione'");
  const id325 = psql(`select id from public.modelli_preventivo where lavorazione_id = ${lav} and nome = '${NOME_325}' and stato = 'bozza'`);
  if (!id325) fermati('bozza di sql/325 non trovata (eseguire sql/325 sulla copia)');
  const ver325 = psql(`select versione from public.modelli_preventivo where id = '${id325}'`);
  const modelliPrima = psql("select coalesce(string_agg(id || ':' || stato, ',' order by id), '') from public.modelli_preventivo");
  // id|stato|aggiornato_il|attivato_da|attivato_da_nome|attivato_il|ritirato_il di prima (rimessi uguali alla fine: una
  // bozza intatta resta con aggiornato_il = creato_il e il ROLLBACK di sql/325 la riconosce ancora)
  const statiPrima = psql(`select coalesce(string_agg(concat_ws('|', id, stato, aggiornato_il, coalesce(attivato_da::text, ''), coalesce(attivato_da_nome, ''), coalesce(attivato_il::text, ''), coalesce(ritirato_il::text, ''), coalesce(aggiornato_da::text, ''), coalesce(aggiornato_da_nome, '')), ';' order by id), '') from public.modelli_preventivo`);
  const md5Prima = psql("select md5(string_agg(id || stato || nome || coalesce(nota, '') || righe::text || aggiornato_il::text, ',' order by id)) from public.modelli_preventivo");

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante'), ing = primo('ingegnere');

  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.preventivi_voci where preventivo_id in (select id from public.preventivi where note = '${NOTA}');
    delete from public.preventivi where note = '${NOTA}';
    delete from public.progetti_tecnici_posizioni where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo = '${NOTA}');
    delete from public.progetti_tecnici_schede where progetto_tecnico_id in (select id from public.progetti_tecnici where titolo = '${NOTA}');
    delete from public.progetti_tecnici where titolo = '${NOTA}';
    delete from public.clienti where ragione_sociale like '${NOTA}%';`);
  pulisci();
  const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const cli = uuid(psqlAdmin(`insert into public.clienti (ragione_sociale, citta, stato, rappresentante_id) values ('${NOTA} Cliente', 'Milano', 'attivo', '${rap.id}') returning id`));
  const prog = uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici (cliente_id, rappresentante_id, titolo, tipologia, descrizione_tecnica, stato)
    values ('${cli}', '${rap.id}', '${NOTA}', 'compartimentazione', 'Prova modello compartimentazione e sigillature', 'in_preventivazione') returning id`));
  const scheda = (n, dati) => uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati)
    values ('${prog}', 'compartimentazione', ${n}, '${JSON.stringify(dati).replace(/'/g, "''")}') returning id`));
  // Con sql/312: righe degli attraversamenti (il numero lo conta il trigger
  // del database); senza: tipo e numero nei campi di prima.
  const attr = (tipo, quanti, diametro) => con312
    ? { classe: 'ei_120', attraversamenti: [{ tipo, quanti, unita: 'mm', diametro, come_sopra: true }] }
    : { classe: 'ei', minuti: '120', tipo_attraversamento: tipo, numero_attraversamenti: quanti, dimensioni_foro: String(diametro) };
  const sTubi = scheda(1, Object.assign({ tipo_intervento: 'sigillatura_attraversamenti', materiale_supporto: 'cartongesso', ripristino: 'si', altezza_lavoro: 'normale' }, attr('tubazioni_plastiche', 10, 110)));
  const sCavi = scheda(2, Object.assign({ tipo_intervento: 'sigillatura_attraversamenti', materiale_supporto: 'laterizio', ripristino: 'no' }, attr('cavi', 4, 80)));
  scheda(3, { tipo_intervento: 'parete', classe: con312 ? 'ei_60' : 'ei', pareti_cartongesso: [{ unita: 'm²', larghezza: 10, altezza: 5, angolo: '', misura_angolo: null, quantita_angoli: null }] });
  if (con312) {
    // il trigger di sql/312 conta i quanti (come quando si salva dal sito)
    psqlAdmin(`update public.progetti_tecnici_schede set dati = dati where id in ('${sTubi}', '${sCavi}')`);
    const n = psql(`select string_agg(dati ->> 'numero_attraversamenti', ',' order by numero) from public.progetti_tecnici_schede where id in ('${sTubi}', '${sCavi}')`);
    if (n !== '10,4') KO('0. sql/312: numero_attraversamenti contato dalle righe ' + n);
    else righe.push('0. con sql/312: numero degli attraversamenti contato dal database dalle righe (10 tubi in plastica Ø 110, 4 cavi Ø 80)');
  }
  const prev = uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi (cliente_id, commerciale_id, rappresentante_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note, data_emissione)
    values ('${cli}', '${com.id}', '${rap.id}', '${prog}', 'bozza', 300, 22, '${NOTA}', current_date) returning id`));
  psqlAdmin(`set session_replication_role = replica; insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
    values ('${prev}', 'servizio', 'Sopralluogo PROVA325', 'a corpo', 1, 100, 300, 0)`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) && !(x.dove === '/preventivi_condizioni_diverse' && /relationship/.test(x.msg)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  // «🧪 Prova su una posizione» nella finestra del modello aperto
  const provaPosizione = async (s, valori) => s.page.evaluate(v => {
    campiModelloAperto().forEach(c => { const el = ge('mmp1-p-' + c.codice); if (el) el.value = v[c.codice] !== undefined ? String(v[c.codice]) : ''; });
    provaModelloPreventivo();
    return [...ge('mmp1-risultato').querySelectorAll('tbody tr')].map(tr => [...tr.children].map(td => td.innerText.replace(/\s+/g, ' ').trim()))
      .filter(c => !/non vale/.test(c[2])).map(c => c[1].replace(/ obbligatoria$/, '').split(' → ').slice(1).join(' → ') + '·' + c[2]);
  }, valori);
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  try {
    // ── 1. Ingegnere: apre la bozza e la prova ───────────────────────
    const g = await apriSito(browser, url); sessioni.push(g);
    await login(g, ing); await vaiA(g, 'verifiche-tecniche');
    await g.page.evaluate(async () => { await apriModelliPreventivo(); });
    await attendiQuiete(g.stato, 800);
    await g.page.evaluate(async id => { await apriModelloPreventivo(id); }, id325);
    await attendiQuiete(g.stato, 800);
    const statoG = await g.page.evaluate(() => ({
      righe: MODELLI_PREV.aperto.righe.length, errori: controllaRigheModello(MODELLI_PREV.aperto.righe, campiModelloAperto()).length,
      titolo: ge('mmp1-titolo').innerText, modificabile: modelloApertoModificabile()
    }));
    if (statoG.righe !== 5 || statoG.errori !== 0 || !statoG.modificabile) KO('1. ingegnere, bozza di sql/325: ' + JSON.stringify(statoG));
    else righe.push('1. ingegnere: «' + statoG.titolo + '» in bozza, 5 righe, nessun errore del valutatore, modificabile' + (con312 ? ' (con sql/312)' : ''));
    const dieci = { tipo_intervento: 'sigillatura_attraversamenti', numero_attraversamenti: 10, ripristino: 'si' };
    const p1 = await provaPosizione(g, dieci);
    await g.page.evaluate(() => ge('mmp1-risultato').scrollIntoView({ block: 'center' }));
    await g.page.screenshot({ path: path.join(CARTELLA_OUT, 'prova-10-attraversamenti.png') });
    const attesoP1 = [SIGILLATURA + '·10', SIGILLATURA + ' → ' + ETICHETTA_ATTR + '·10', POSA + '·10', RIPRISTINO + '·10', CORRETTA + '·1'];
    if (JSON.stringify(p1) !== JSON.stringify(attesoP1)) KO('1a. prova 10 attraversamenti con ripristino: ' + JSON.stringify(p1));
    else righe.push('1a. «🧪 Prova» 10 attraversamenti con ripristino: ' + p1.map(x => x.replace(/ \(sistema.*?\)/, '')).join(' | '));
    const p2 = await provaPosizione(g, Object.assign({}, dieci, { ripristino: 'no' }));
    if (p2.length !== 4 || p2.some(x => /Ripristino/.test(x))) KO('1b. senza ripristino: ' + JSON.stringify(p2));
    else righe.push('1b. senza ripristino: 4 righe, niente ripristino');
    const p3 = await provaPosizione(g, { tipo_intervento: 'parete' });
    if (p3.length) KO('1c. parete: ' + JSON.stringify(p3));
    else righe.push('1c. parete: nessuna riga (pareti in cartongesso non ancora nel modello)');
    const p4 = await provaPosizione(g, { tipo_intervento: 'sigillatura_attraversamenti' });
    // la formula è il solo campo: senza il numero il valutatore dice «il risultato deve essere un numero»
    if (p4.filter(x => /·⚠️ formula:/.test(x)).length !== 3 || !p4.includes(CORRETTA + '·1')) KO('1d. senza numero: ' + JSON.stringify(p4));
    else righe.push('1d. senza numero degli attraversamenti: sigillatura, etichetta e posa «⚠️ formula: …» (si completa la scheda), corretta posa 1');
    erroriJs(g, 'ingegnere'); erroriRete(g, 'ingegnere');
    await chiudi(g);

    // ── 2. Acquisti apre la bozza dal Catalogo ────────────────────────
    const a0 = await apriSito(browser, url); sessioni.push(a0);
    await login(a0, com); await vaiA(a0, 'catalogo');
    await a0.page.click('#btn-modelli-prev-catalogo');
    await attendiQuiete(a0.stato, 1000);
    const elencoA = await a0.page.evaluate(id => ({
      vede: [...document.querySelectorAll('#mmp-elenco button')].some(b => b.dataset.id === id),
      attiva: [...document.querySelectorAll('#mmp-elenco button')].some(b => /✅ Attiva|⏹ Ritira/.test(b.innerText) && b.offsetParent !== null)
    }), id325);
    await a0.page.evaluate(async id => { await apriModelloPreventivo(id); }, id325);
    await attendiQuiete(a0.stato, 800);
    const errA = await a0.page.evaluate(() => MODELLI_PREV.aperto ? controllaRigheModello(MODELLI_PREV.aperto.righe, campiModelloAperto()).length : -1);
    if (!elencoA.vede || elencoA.attiva || errA !== 0) KO('2. Acquisti, bozza di sql/325: ' + JSON.stringify({ elencoA, errA }));
    else righe.push('2. Acquisti dal Catalogo: vede e apre la bozza, nessun errore, nessun «✅ Attiva»');
    erroriJs(a0, 'commerciale'); erroriRete(a0, 'commerciale');
    await chiudi(a0);

    // ── 3. Titolare: attiva la bozza di sql/325 ───────────────────────
    const t = await apriSito(browser, url); sessioni.push(t);
    await login(t, tit); await vaiA(t, 'verifiche-tecniche');
    await t.page.evaluate(async () => { await apriModelliPreventivo(); });
    await attendiQuiete(t.stato, 800);
    await t.page.evaluate(async id => { await cambiaStatoModelloPreventivo(id, 'attivo'); }, id325);
    await attendiQuiete(t.stato, 1000);
    const stati = psql(`select string_agg(versione || ':' || stato, ',' order by versione) from public.modelli_preventivo where lavorazione_id = ${lav}`);
    const conferma = t.stato.dialoghi.find(d => /Attivare il modello/.test(d)) || '';
    const altriAttivi = psql(`select count(*) from public.modelli_preventivo where lavorazione_id <> ${lav} and stato = 'attivo'`);
    if (psql(`select stato from public.modelli_preventivo where id = '${id325}'`) !== 'attivo' || altriAttivi !== '0') KO('3. titolare attiva: ' + JSON.stringify({ stati, conferma, altriAttivi }));
    else righe.push('3. titolare: «✅ Attiva» (' + conferma.split('\n').slice(0, 2).join(' ') + ') → versioni compartimentazione ' + stati + ', modelli delle altre lavorazioni non toccati');
    erroriJs(t, 'titolare'); erroriRete(t, 'titolare');
    await chiudi(t);

    // ── 4. Acquisti: genera le voci dal modello attivo ────────────────
    const a = await apriSito(browser, url); sessioni.push(a);
    await login(a, com);
    await apriEditor(a, prev);
    const prop = await apriGenera(a);
    await a.page.screenshot({ path: path.join(CARTELLA_OUT, 'genera-compartimentazione.png') });
    // un gruppo per scheda (senza posizioni): la parete non propone nulla
    const gruppi = prop.map(l => l.righe.map(rigaBreve));
    const trovato = { tubi: gruppi.find(x => x[0] === SIGILLATURA + '·10') || [], cavi: gruppi.find(x => x[0] === SIGILLATURA + '·4') || [] };
    const diversi = Object.keys(ATTESE).filter(k => JSON.stringify(trovato[k]) !== JSON.stringify(ATTESE[k]));
    if (prop.length !== 2 || diversi.length) KO('4. proposta: ' + JSON.stringify({ diversi, prop }));
    else righe.push('4. proposta su 2 schede (' + prop.map(l => l.gruppo.replace(/^📂 /, '').slice(0, 30)).join(', ') + '; la parete non propone nulla): tubi Ø 110 ' + ATTESE.tubi.length + ' righe (10 sigillature, 10 etichette, 10 pose, 10 ripristini, 1 corretta posa), cavi ' + ATTESE.cavi.length + ' righe');
    await a.page.click('#pgm-applica');
    await attendiQuiete(a.stato, 600);
    if (!(await salva(a))) KO('4. salvataggio non riuscito: ' + await toastTesto(a));
    const v = vociElenco(prev);
    const generate = v.filter(r => r[3] === 'modello');
    const totaleAtteso = Object.values(ATTESE).reduce((n, x) => n + x.length, 0);
    const etichette = generate.filter(r => r[0] === ETICHETTA_ATTR);
    const catSbagliate = Object.keys(CATEGORIE_ATTESE).filter(d => generate.filter(r => r[0] === d).some(r => r[6] !== CATEGORIE_ATTESE[d]));
    const versione = psql(`select coalesce(modello_versione, '-') from public.preventivi where id = '${prev}'`);
    if (generate.length !== totaleAtteso || etichette.length !== 2 || etichette.some(r => r[1] !== SIGILLATURA) ||
        etichette.map(r => Number(r[4])).sort((x, y) => x - y).join(',') !== '4,10' || catSbagliate.length ||
        versione !== 'compartimentazione v' + ver325 || !v.find(r => r[0] === 'Sopralluogo PROVA325' && r[3] === '-'))
      KO('4. dopo il salvataggio: ' + JSON.stringify({ n: generate.length, totaleAtteso, etichette, catSbagliate, versione, v }));
    else righe.push('4. salvate ' + generate.length + ' voci origine modello (etichette 10 e 4 sotto la sigillatura; posa manodopera, sigillatura e ripristino materiale), modello_versione «' + versione + '», voce a mano invariata');
    erroriJs(a, 'commerciale'); erroriRete(a, 'commerciale');
    await chiudi(a);
  } catch (e) {
    KO('ECCEZIONE: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      pulisci();
      psqlAdmin(`set session_replication_role = replica;
        ${statiPrima.split(';').filter(Boolean).map(x => {
          const [id, st, agg, ada, adn, ail, ril, agda, agdn] = x.split('|');
          const t = y => y ? `'${y.replace(/'/g, "''")}'` : 'null';
          return `update public.modelli_preventivo set stato = '${st}', attivato_da = ${t(ada)}, attivato_da_nome = ${t(adn)}, attivato_il = ${t(ail)}, ritirato_il = ${t(ril)}, aggiornato_da = ${t(agda)}, aggiornato_da_nome = ${t(agdn)}, aggiornato_il = '${agg}' where id = '${id}';`;
        }).join('\n')}`);
      if (psql("select coalesce(string_agg(id || ':' || stato, ',' order by id), '') from public.modelli_preventivo") !== modelliPrima) KO('pulizia: modelli non rimessi com\'erano');
      const md5Dopo = psql("select md5(string_agg(id || stato || nome || coalesce(nota, '') || righe::text || aggiornato_il::text, ',' order by id)) from public.modelli_preventivo");
      if (md5Dopo !== md5Prima) KO('pulizia: modelli diversi da prima (md5)');
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
