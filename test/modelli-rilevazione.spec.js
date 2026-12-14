#!/usr/bin/env node
// F16.28 (sql/327, con 316 e 319-326; anche con sql/312): modello di
// partenza della rilevazione incendi (evacuatori di fumo e calore e luci di
// emergenza non hanno una lavorazione nel catalogo: nessun modello).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>, con
// sql/311, 316-326 e 327; facoltativo sql/312, che non tocca questi campi).
//  1. Ingegnere: apre la bozza di sql/327 (Verifiche tecniche → Modelli di
//     preventivo): nessun errore sotto le righe; «🧪 Prova su una
//     posizione»: nuovo impianto con 20 rivelatori ottici e 300 m di cavo
//     resistente al fuoco (esempio del piano) → centrale, 2 batterie, posa
//     della centrale, rivelatori 20, posa 20, cavo 300, posa 300, collaudo,
//     DiCo; ampliamento senza progetto con tutti i componenti → somme delle
//     pose, progettazione UNI 9795, niente centrale; sostituzione della
//     centrale; manutenzione → nessuna riga; scheda vuota → solo collaudo e
//     DiCo, nessun «⚠️».
//  2. Acquisti (sql/323): apre la bozza dal Catalogo, nessun errore, nessun
//     «✅ Attiva».
//  3. Titolare: attiva la bozza («✅ Attiva»): unico modello attivo della
//     rilevazione.
//  4. Acquisti: «🧮 Genera voci dal modello» su un progetto con 2 schede
//     (esempio del piano; ampliamento con termici, pulsanti e sirene): righe
//     e quantità attese per scheda, applicate e salvate (origine modello,
//     batterie sotto la centrale, categorie), modello_versione
//     «rilevazione_incendi vN».
// Alla fine dati di prova cancellati e modelli rimessi com'erano (stato,
// attivazione, aggiornato_il, aggiornato_da e aggiornato_da_nome di prima:
// una bozza intatta resta con aggiornato_il = creato_il, così il ROLLBACK di
// sql/327 la riconosce ancora; controllo con md5).
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node modelli-rilevazione.spec.js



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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-modelli-rilevazione');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA sql/327';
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



// ── Prova F16.28 (sql/327) ─────────────────────────────────────────────
const NOTA = 'PROVA sql/327';
const NOME_RIL = 'Rilevazione incendi: componenti dalle quantità del progetto, collaudo e DiCo';
const CENTRALE = 'Centrale di rivelazione e segnalazione incendi (EN 54-2 / EN 54-4, tipo dalla scheda)';
const BATTERIE = 'Batterie tampone della centrale (12 V, capacità dal calcolo di autonomia)';
const POSA_CEN = 'Posa in opera, cablaggio e programmazione della centrale';
const RIV_OTT = 'Rivelatore ottico di fumo con base (EN 54-7)';
const RIV_TER = 'Rivelatore termico o termovelocimetrico con base (EN 54-5)';
const RIV_SPE = 'Rivelatore multicriterio, di gas o di fiamma UV-IR con base';
const POSA_RIV = 'Posa in opera dei rivelatori puntiformi';
const BARRIERA = 'Barriera lineare ottica di fumo (EN 54-12)';
const POSA_BAR = 'Posa in opera e allineamento delle barriere lineari';
const ASD = 'Rivelatore ad aspirazione ASD (EN 54-20)';
const TUBO_ASD = 'Tubazione di campionamento del rivelatore ad aspirazione (m)';
const INST_ASD = 'Installazione della tubazione di campionamento e taratura del rivelatore ad aspirazione (m)';
const TERMOSENS = 'Cavo termosensibile lineare (m)';
const POSA_TERMOSENS = 'Posa in opera del cavo termosensibile (m)';
const PULSANTE = 'Pulsante manuale di allarme incendio (EN 54-11)';
const SIRENA = 'Pannello ottico-acustico o sirena di allarme incendio (EN 54-3 / EN 54-23)';
const POSA_ALL = 'Posa in opera di pulsanti manuali e pannelli ottico-acustici';
const CAVO_SCH = 'Cavo schermato twistato per rivelazione incendi (m)';
const CAVO_RES = 'Cavo resistente al fuoco FTG18M / PH30-PH120 (m)';
const POSA_CAVI = 'Posa in opera dei cavi (m)';
const TARGA = 'Targa o cartello di segnalazione dei componenti';
const SIGILLATURA = 'Sigillatura certificata degli attraversamenti dei cavi tra compartimenti';
const ETICHETTA_ATTR = 'Etichetta di identificazione dell\'attraversamento';
const PROGETTAZIONE = 'Progettazione dell\'impianto secondo UNI 9795';
const COLLAUDO = 'Collaudo dell\'installazione: programmazione, prove funzionali e prove con fumo (UNI 9795)';
const DICO = 'Dichiarazione di conformità dell\'installazione (DiCo, DM 37/08)';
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

// Righe attese per scheda (in ordine): nome · quantità (sottocomponente: "componente → sotto")
const ATTESE = {
  // esempio del piano: nuovo impianto, 20 rivelatori e 300 m di cavo
  piano: [CENTRALE + '·1', CENTRALE + ' → ' + BATTERIE + '·2', POSA_CEN + '·1', RIV_OTT + '·20', POSA_RIV + '·20', CAVO_RES + '·300', POSA_CAVI + '·300', COLLAUDO + '·1', DICO + '·1'],
  // ampliamento senza progetto: 5 termici, 4 pulsanti, 3 sirene, 80 m di cavo schermato
  ampliamento: [RIV_TER + '·5', POSA_RIV + '·5', PULSANTE + '·4', SIRENA + '·3', POSA_ALL + '·7', CAVO_SCH + '·80', POSA_CAVI + '·80', PROGETTAZIONE + '·1', COLLAUDO + '·1', DICO + '·1']
};
// Categorie dal testo (js/160): pose, installazione, collaudo dell'installazione e DiCo manodopera; il resto materiale
// (Progettazione esce «materiale»: caso dubbio, nessuna parola di js/160 la porta a «servizio»)
const CATEGORIE_ATTESE = { [CENTRALE]: 'materiale', [BATTERIE]: 'materiale', [POSA_CEN]: 'manodopera', [RIV_OTT]: 'materiale', [RIV_TER]: 'materiale',
  [POSA_RIV]: 'manodopera', [PULSANTE]: 'materiale', [SIRENA]: 'materiale', [POSA_ALL]: 'manodopera', [CAVO_RES]: 'materiale', [CAVO_SCH]: 'materiale',
  [POSA_CAVI]: 'manodopera', [PROGETTAZIONE]: 'materiale', [COLLAUDO]: 'manodopera', [DICO]: 'manodopera' };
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
  const lavRil = psql("select id from public.lavorazioni where codice = 'rilevazione_incendi'");
  const idRil = psql(`select id from public.modelli_preventivo where lavorazione_id = ${lavRil} and nome = '${NOME_RIL}' and stato = 'bozza'`);
  if (!idRil) fermati('bozza di sql/327 non trovata (eseguire sql/327 sulla copia)');
  const verRil = psql(`select versione from public.modelli_preventivo where id = '${idRil}'`);
  const modelliPrima = psql("select coalesce(string_agg(id || ':' || stato, ',' order by id), '') from public.modelli_preventivo");
  // id|stato|aggiornato_il|attivato_da|attivato_da_nome|attivato_il|ritirato_il|aggiornato_da|aggiornato_da_nome di prima
  // (rimessi uguali alla fine: una bozza intatta resta con aggiornato_il = creato_il e il ROLLBACK di sql/327 la riconosce ancora)
  const statiPrima = psql(`select coalesce(string_agg(concat_ws('|', id, stato, aggiornato_il, coalesce(attivato_da::text, ''), coalesce(attivato_da_nome, ''), coalesce(attivato_il::text, ''), coalesce(ritirato_il::text, ''), coalesce(aggiornato_da::text, ''), coalesce(aggiornato_da_nome, '')), ';' order by id), '') from public.modelli_preventivo`);
  const md5Prima = psql("select md5(string_agg(id || stato || nome || coalesce(nota, '') || righe::text || aggiornato_il::text || coalesce(aggiornato_da::text, '') || coalesce(aggiornato_da_nome, ''), ',' order by id)) from public.modelli_preventivo");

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
    values ('${cli}', '${rap.id}', '${NOTA}', 'rilevazione_incendi', 'Prova modello rilevazione incendi', 'in_preventivazione') returning id`));
  const scheda = (n, famiglia, dati) => uuid(psqlAdmin(`set session_replication_role = replica; insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, numero, dati)
    values ('${prog}', '${famiglia}', ${n}, '${JSON.stringify(dati).replace(/'/g, "''")}') returning id`));
  scheda(1, 'rilevazione_incendi', { tipo_intervento: 'nuovo_impianto', progetto_esistente: 'si', sorveglianza: 'totale', centrale_tipo: 'analogica_indirizzata', loop: 1, rivelatori_ottici: 20, cavo_resistente: 300, posa: 'canalina_esistente', canalizzazioni_da: 'noi' });
  scheda(2, 'rilevazione_incendi', { tipo_intervento: 'ampliamento', progetto_esistente: 'no', rivelatori_termici: 5, rivelatori_ottici: 0, pulsanti_manuali: 4, sirene: 3, cavo_schermato: 80, marca: 'esistente' });
  const prev = uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi (cliente_id, commerciale_id, rappresentante_id, progetto_tecnico_id, stato, totale_imponibile, iva_perc, note, data_emissione)
    values ('${cli}', '${com.id}', '${rap.id}', '${prog}', 'bozza', 300, 22, '${NOTA}', current_date) returning id`));
  psqlAdmin(`set session_replication_role = replica; insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
    values ('${prev}', 'servizio', 'Sopralluogo PROVA327', 'a corpo', 1, 100, 300, 0)`);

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
  const apriModello = async (s, id) => {
    await s.page.evaluate(async x => { await apriModelloPreventivo(x); }, id);
    await attendiQuiete(s.stato, 800);
    return s.page.evaluate(() => ({
      righe: MODELLI_PREV.aperto.righe.length, errori: controllaRigheModello(MODELLI_PREV.aperto.righe, campiModelloAperto()).length,
      titolo: ge('mmp1-titolo').innerText, modificabile: modelloApertoModificabile()
    }));
  };
  const uguale = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  try {
    // ── 1. Ingegnere: apre la bozza e la prova ───────────────────────
    const g = await apriSito(browser, url); sessioni.push(g);
    await login(g, ing); await vaiA(g, 'verifiche-tecniche');
    await g.page.evaluate(async () => { await apriModelliPreventivo(); });
    await attendiQuiete(g.stato, 800);
    const sv = await apriModello(g, idRil);
    if (sv.righe !== 26 || sv.errori !== 0 || !sv.modificabile) KO('1. ingegnere, bozza della rilevazione: ' + JSON.stringify(sv));
    else righe.push('1. ingegnere: «' + sv.titolo + '» in bozza, 26 righe, nessun errore del valutatore, modificabile' + (con312 ? ' (con sql/312)' : ''));
    const p1 = await provaPosizione(g, { tipo_intervento: 'nuovo_impianto', progetto_esistente: 'si', centrale_tipo: 'analogica_indirizzata', rivelatori_ottici: 20, cavo_resistente: 300 });
    await g.page.evaluate(() => ge('mmp1-risultato').scrollIntoView({ block: 'center' }));
    await g.page.screenshot({ path: path.join(CARTELLA_OUT, 'prova-20-rivelatori-300-m.png') });
    if (!uguale(p1, ATTESE.piano)) KO('1a. nuovo impianto 20 rivelatori 300 m: ' + JSON.stringify(p1));
    else righe.push('1a. «🧪 Prova» nuovo impianto con 20 rivelatori ottici e 300 m di cavo resistente al fuoco: centrale 1 + 2 batterie + posa, rivelatori 20, posa 20, cavo 300, posa 300, collaudo 1, DiCo 1');
    const p2 = await provaPosizione(g, { tipo_intervento: 'ampliamento', progetto_esistente: 'no', rivelatori_ottici: 12, rivelatori_termici: 5, rivelatori_speciali: 3,
      barriere: 2, vesda_unita: 1, vesda_tubazione: '40.5', cavo_termosensibile: 25, pulsanti_manuali: 4, sirene: 3, cavo_schermato: 450, cavo_resistente: 120,
      cartellonistica: 6, sigillature: 3 });
    const atteso2 = [RIV_OTT + '·12', RIV_TER + '·5', RIV_SPE + '·3', POSA_RIV + '·20', BARRIERA + '·2', POSA_BAR + '·2', ASD + '·1', TUBO_ASD + '·41', INST_ASD + '·41',
      TERMOSENS + '·25', POSA_TERMOSENS + '·25', PULSANTE + '·4', SIRENA + '·3', POSA_ALL + '·7', CAVO_SCH + '·450', CAVO_RES + '·120', POSA_CAVI + '·570',
      TARGA + '·6', SIGILLATURA + '·3', SIGILLATURA + ' → ' + ETICHETTA_ATTR + '·3', PROGETTAZIONE + '·1', COLLAUDO + '·1', DICO + '·1'];
    if (!uguale(p2, atteso2)) KO('1b. ampliamento completo: ' + JSON.stringify(p2));
    else righe.push('1b. ampliamento senza progetto con tutti i componenti: niente centrale, posa rivelatori 12 + 5 + 3 = 20, ASD 41 m (40,5 all\'intero superiore), posa pulsanti e sirene 7, posa cavi 450 + 120 = 570, sigillature 3 con 3 etichette, progettazione UNI 9795, collaudo, DiCo (23 righe)');
    const p3 = await provaPosizione(g, { tipo_intervento: 'sostituzione_centrale', progetto_esistente: 'si', centrale_tipo: 'convenzionale' });
    if (!uguale(p3, [CENTRALE + '·1', CENTRALE + ' → ' + BATTERIE + '·2', POSA_CEN + '·1', COLLAUDO + '·1', DICO + '·1'])) KO('1c. sostituzione della centrale: ' + JSON.stringify(p3));
    else righe.push('1c. sostituzione della centrale: centrale, 2 batterie, posa e programmazione, collaudo, DiCo');
    const p4 = await provaPosizione(g, { tipo_intervento: 'manutenzione', rivelatori_ottici: 40, pulsanti_manuali: 6, cavo_schermato: 200 });
    if (p4.length) KO('1d. manutenzione: ' + JSON.stringify(p4));
    else righe.push('1d. manutenzione (con le quantità dell\'impianto esistente): nessuna riga');
    const p5 = await provaPosizione(g, {});
    if (!uguale(p5, [COLLAUDO + '·1', DICO + '·1'])) KO('1e. scheda vuota: ' + JSON.stringify(p5));
    else righe.push('1e. scheda vuota: solo collaudo e DiCo, nessun «⚠️» (le righe dei componenti valgono solo con il numero > 0)');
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
    }), idRil);
    await a0.page.evaluate(async x => { await apriModelloPreventivo(x); }, idRil);
    await attendiQuiete(a0.stato, 800);
    const errA = await a0.page.evaluate(() => MODELLI_PREV.aperto ? controllaRigheModello(MODELLI_PREV.aperto.righe, campiModelloAperto()).length : -1);
    if (!elencoA.vede || elencoA.attiva || errA !== 0) KO('2. Acquisti, bozza di sql/327: ' + JSON.stringify({ elencoA, errA }));
    else righe.push('2. Acquisti dal Catalogo: vede e apre la bozza, nessun errore, nessun «✅ Attiva»');
    erroriJs(a0, 'commerciale'); erroriRete(a0, 'commerciale');
    await chiudi(a0);

    // ── 3. Titolare: attiva la bozza di sql/327 ───────────────────────
    const t = await apriSito(browser, url); sessioni.push(t);
    await login(t, tit); await vaiA(t, 'verifiche-tecniche');
    await t.page.evaluate(async () => { await apriModelliPreventivo(); });
    await attendiQuiete(t.stato, 800);
    await t.page.evaluate(async x => { await cambiaStatoModelloPreventivo(x, 'attivo'); }, idRil);
    await attendiQuiete(t.stato, 1000);
    const conferma = t.stato.dialoghi.find(d => /Attivare il modello/.test(d)) || '';
    const attivo = psql(`select count(*) from public.modelli_preventivo where id = '${idRil}' and stato = 'attivo'`);
    const altriAttivi = psql(`select count(*) from public.modelli_preventivo where lavorazione_id <> ${lavRil} and stato = 'attivo'`);
    const unici = psql(`select count(*) from public.modelli_preventivo where lavorazione_id = ${lavRil} and stato = 'attivo'`);
    if (attivo !== '1' || unici !== '1' || altriAttivi !== '0') KO('3. titolare attiva: ' + JSON.stringify({ attivo, unici, conferma, altriAttivi }));
    else righe.push('3. titolare: «✅ Attiva» (' + conferma.split('\n').slice(0, 2).join(' ') + ') → un solo modello attivo per rilevazione_incendi, modelli delle altre lavorazioni non toccati');
    erroriJs(t, 'titolare'); erroriRete(t, 'titolare');
    await chiudi(t);

    // ── 4. Acquisti: genera le voci dal modello attivo ────────────────
    const a = await apriSito(browser, url); sessioni.push(a);
    await login(a, com);
    await apriEditor(a, prev);
    const prop = await apriGenera(a);
    await a.page.screenshot({ path: path.join(CARTELLA_OUT, 'genera-rilevazione.png') });
    const gruppi = prop.map(l => l.righe.map(rigaBreve));
    // nella finestra il sottocomponente compare come «↳ nome» (nella prova come «componente → nome»)
    const nellaFinestra = x => x.map(r => r.startsWith(CENTRALE + ' → ') ? '↳ ' + r.slice((CENTRALE + ' → ').length) : r);
    const trovato = {
      piano: gruppi.find(x => x[0] === CENTRALE + '·1') || [],
      ampliamento: gruppi.find(x => x[0] === RIV_TER + '·5') || []
    };
    const diversi = Object.keys(ATTESE).filter(k => !uguale(trovato[k], nellaFinestra(ATTESE[k])));
    if (prop.length !== 2 || diversi.length) KO('4. proposta: ' + JSON.stringify({ diversi, prop }));
    else righe.push('4. proposta su 2 schede (' + prop.map(l => l.gruppo.replace(/^📂 /, '').slice(0, 40)).join(', ') + '): esempio del piano → centrale, 2 batterie, posa, 20 rivelatori, posa 20, 300 m di cavo, posa 300, collaudo, DiCo; ampliamento → 10 righe con progettazione');
    await a.page.click('#pgm-applica');
    await attendiQuiete(a.stato, 600);
    if (!(await salva(a))) KO('4. salvataggio non riuscito: ' + await toastTesto(a));
    const v = vociElenco(prev);
    const generate = v.filter(r => r[3] === 'modello');
    const totaleAtteso = Object.values(ATTESE).reduce((n, x) => n + x.length, 0);
    const catSbagliate = Object.keys(CATEGORIE_ATTESE).filter(d => generate.filter(r => r[0] === d).some(r => r[6] !== CATEGORIE_ATTESE[d]));
    const qta = d => generate.filter(r => r[0] === d).map(r => Number(r[4])).sort((x, y) => x - y).join(',');
    const versione = psql(`select coalesce(modello_versione, '-') from public.preventivi where id = '${prev}'`);
    const batterie = generate.find(r => r[0] === BATTERIE) || [];
    if (generate.length !== totaleAtteso || catSbagliate.length || qta(RIV_OTT) !== '20' || qta(CAVO_RES) !== '300' || qta(POSA_CAVI) !== '80,300' ||
        qta(DICO) !== '1,1' || qta(COLLAUDO) !== '1,1' || batterie[1] !== CENTRALE || qta(BATTERIE) !== '2' ||
        versione !== 'rilevazione_incendi v' + verRil || !v.find(r => r[0] === 'Sopralluogo PROVA327' && r[3] === '-'))
      KO('4. dopo il salvataggio: ' + JSON.stringify({ n: generate.length, totaleAtteso, catSbagliate, versione, v }));
    else righe.push('4. salvate ' + generate.length + ' voci origine modello (rivelatori 20, cavo 300, DiCo e collaudo uno per scheda, batterie sotto la centrale; pose, collaudo e DiCo manodopera, componenti e progettazione materiale), modello_versione «' + versione + '», voce a mano invariata');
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
      const md5Dopo = psql("select md5(string_agg(id || stato || nome || coalesce(nota, '') || righe::text || aggiornato_il::text || coalesce(aggiornato_da::text, '') || coalesce(aggiornato_da_nome, ''), ',' order by id)) from public.modelli_preventivo");
      if (md5Dopo !== md5Prima) KO('pulizia: modelli diversi da prima (md5)');
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
