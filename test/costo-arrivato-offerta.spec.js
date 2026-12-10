#!/usr/bin/env node
// F16.13 - costo «arrivato in cantiere» delle offerte dei fornitori (js/153,
// sql/313 sopra sql/241). Chrome headless con puppeteer-core, SOLO DATABASE
// LOCALE (una COPIA: SMOKE_REST_URL di un PostgREST sulla copia e
// SMOKE_DB_NAME=<copia>). Con sql/313:
//  1. Acquisti (commerciale): nel riquadro del fornitore EMME la riga
//     «🚚 Arrivato in cantiere» con 16.366,45 € (1.000 kg a fusti da 206 kg
//     = 5 fusti, sconto 70% su 25,95 = 7,785; 1.000 kg a 8 €/lt con 1,03
//     kg/lt e fusti da 200 lt; minimo di riga 10 pezzi; imballo 9,90 +
//     sponda 16 + trasporto 300 + incremento 2,00);
//  2. SQL e JS (calcolaCostoArrivatoOfferta) danno gli stessi numeri al
//     centesimo su tre offerte (EMME; Beta con minimo d'ordine, trasporto
//     stimato dalla media, scarico nostro, clausola aperta; Gamma in USD e
//     IVA inclusa, con una riga non confrontabile);
//  3. «📋 Dettaglio per posizione»: riquadro del costo arrivato, campi
//     «Contenuto della confezione» e «Quantità minima», contenuto cambiato →
//     il costo cambia subito; salvato → il database dà lo stesso totale;
//  4. «📥 Inserisci offerta» (Beta): riquadro con 610,10 € e «stimato»;
//  5. 390 px: la finestra non scorre di lato;
//  6. titolare: Impostazioni > Regole, gruppo nuovo, 3% → 5%: il costo di
//     Beta diventa 618,50 €;
//  7. rappresentante: niente riquadro e rifiuto dal database (42501) da
//     console.
// Con COSTO_ARRIVATO_SENZA_SQL=1 (sql/241 sì, sql/313 no): niente riquadri
// né campi nuovi, nessuna richiesta alle funzioni nuove (solo il controllo
// costo_arrivato_offerte_attivo, 404), nessun errore.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node costo-arrivato-offerta.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-costo-arrivato-offerta');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.13';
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





// ── Prova F16.13 ───────────────────────────────────────────────────────
const SENZA_SQL = CONF.COSTO_ARRIVATO_SENZA_SQL === '1';
const NOTA = 'PROVA F16.13';
const testo = (s, sel) => s.page.evaluate(q => { const b = document.querySelector(q); return b ? b.innerText.replace(/\s+/g, ' ') : ''; }, sel);
const funzioniNuove = x => /costo_arrivato_offerta|media_trasporto_fornitore/.test(x);
async function apriFornitori(s, preventivoId) {
  await s.page.evaluate(async id => { await openPreventivoDetail(id); }, preventivoId);
  await attendiQuiete(s.stato, 1200);
  await s.page.evaluate(() => { const t = [...document.querySelectorAll('#pg-preventivo-detail .tab')].find(x => /Fornitori/.test(x.textContent)); if (t) t.click(); });
  await attendiQuiete(s.stato, 1500);
}
async function scrivi(s, campi) {
  await s.page.evaluate(c => {
    Object.keys(c).forEach(id => {
      const el = ge(id); if (!el) throw new Error('manca il campo ' + id);
      el.value = c[id]; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
  }, campi);
  await attendi(200);
}
const compatto = (s, pf) => s.page.evaluate(id => { const el = document.querySelector('[data-off-str="' + id + '"] .ca-compatto'); return el ? el.innerText.replace(/\s+/g, ' ') : ''; }, pf);

// confronto SQL / JS nella pagina (stesse righe del database)
async function confrontaSqlJs(s, offertaId) {
  return s.page.evaluate(async id => {
    const { data: t } = await db.from('preventivi_fornitori_offerte').select('*').eq('id', id).single();
    const { data: righe } = await db.from('preventivi_fornitori_offerta_righe').select('*').eq('offerta_id', id).order('ordine');
    const { data: pf } = await db.from('preventivi_fornitori').select('fornitore_id').eq('id', t.preventivo_fornitore_id).single();
    const { data: sql, error } = await db.rpc('costo_arrivato_offerta', { p_offerta_id: id });
    if (error) return { errore: error.message };
    const media = await mediaTrasportoCA(pf.fornitore_id, id);
    const js = calcolaCostoArrivatoOfferta(t, righe, { parametri: await parametriCostoArrivato(), media_trasporto: media });
    const diff = [];
    const num = (a, b, k, dove) => {
      if (a === null || a === undefined || b === null || b === undefined) { if (!((a === null || a === undefined) && (b === null || b === undefined))) diff.push(dove + k + ': sql ' + a + ' js ' + b); return; }
      if (typeof a === 'boolean' || typeof b === 'boolean' || typeof a === 'string' && isNaN(Number(a))) { if (String(a) !== String(b)) diff.push(dove + k + ': sql ' + a + ' js ' + b); return; }
      if (Math.abs(Number(a) - Number(b)) > 0.0049) diff.push(dove + k + ': sql ' + a + ' js ' + b);
    };
    ['merce', 'spese', 'trasporto', 'imballo', 'sponda', 'scarico', 'altre_spese', 'integrazione', 'aumento', 'trasporto_stimato', 'scarico_stimato',
      'stime', 'totale', 'totale_senza_stime', 'media_trasporto', 'stimato', 'aumento_stimato', 'confrontabile', 'completa', 'scaduta', 'validita_presunta',
      'validita_fino', 'trasporto_fonte'].forEach(k => num(sql[k], js[k], k, ''));
    if (sql.righe.length !== js.righe.length) diff.push('numero di righe');
    sql.righe.forEach((r, i) => {
      const j = js.righe[i] || {};
      ['stato', 'inclusa', 'fabbisogno', 'quantita_acquisto', 'numero_confezioni', 'quantita_richiesta_equivalente', 'eccedenza', 'eccedenza_richiesta',
        'quantita_diversa', 'prezzo_netto', 'merce', 'quota_spese', 'costo_arrivato', 'costo_unitario'].forEach(k => num(r[k], j[k], k, r.codice_posizione + '.'));
    });
    if (JSON.stringify(sql.avvisi) !== JSON.stringify(js.avvisi)) diff.push('avvisi: ' + JSON.stringify(sql.avvisi) + ' / ' + JSON.stringify(js.avvisi));
    return { diff, totale: sql.totale, jsTotale: js.totale, righe: sql.righe.filter(r => r.inclusa).length };
  }, offertaId);
}

(async () => {
  fs.mkdirSync(CARTELLA_OUT, { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  const con241 = psql("select to_regclass('public.preventivi_fornitori_offerte') is not null") === 't';
  const con313 = psql("select to_regprocedure('public.costo_arrivato_offerta(uuid, uuid[])') is not null") === 't';
  if (!con241) fermati('sql/241 non eseguito nel database di prova');
  if (SENZA_SQL && con313) fermati('COSTO_ARRIVATO_SENZA_SQL=1 ma sql/313 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con313) fermati('sql/313 non eseguito nel database di prova (o COSTO_ARRIVATO_SENZA_SQL=1)');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), com = primo('commerciale'), rap = primo('rappresentante');

  const dove = `select id from public.preventivi where note = '${NOTA}'`;
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.preventivi_fornitori_offerta_righe where offerta_id in (select o.id from public.preventivi_fornitori_offerte o join public.preventivi_fornitori pf on pf.id = o.preventivo_fornitore_id where pf.preventivo_id in (${dove}));
    delete from public.preventivi_fornitori_offerte where preventivo_fornitore_id in (select id from public.preventivi_fornitori where preventivo_id in (${dove}));
    delete from public.preventivi_fornitori where preventivo_id in (${dove});
    delete from public.preventivi_voci where preventivo_id in (${dove});
    delete from public.preventivi where note = '${NOTA}';
    delete from public.fornitori where ragione_sociale like '${NOTA}%';
    delete from public.clienti where ragione_sociale like '${NOTA}%';
    ${con313 ? "update public.regole set valore = 3 where chiave = 'offerte_aumento_prudenziale_perc';" : ''}`);
  pulisci();
  const uuid = t => t.split('\n').find(x => /^[0-9a-f-]{36}$/.test(x));
  const cli = uuid(psqlAdmin(`insert into public.clienti (ragione_sociale, citta, stato) values ('${NOTA} Cliente', 'Milano', 'attivo') returning id`));
  const nuovoPrev = () => uuid(psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi (cliente_id, commerciale_id, stato, totale_imponibile, iva_perc, note, data_emissione)
    values ('${cli}', '${com.id}', 'bozza', 5000, 22, '${NOTA}', current_date) returning id`));
  const prev = nuovoPrev(), prev2 = nuovoPrev();
  psqlAdmin(`set session_replication_role = replica;
    insert into public.preventivi_voci (preventivo_id, categoria, descrizione, unita_misura, quantita, costo_unitario, prezzo_unitario, ordinamento)
    values ('${prev}', 'materiale', 'Schiumogeno AFFF ${NOTA}', 'kg', 1000, 8, 12, 0)`);
  const forn = n => uuid(psqlAdmin(`insert into public.fornitori (ragione_sociale) values ('${NOTA} ${n}') returning id`));
  const fA = forn('EMME'), fB = forn('Beta'), fC = forn('Gamma');
  const pfDi = (p, f, tip) => uuid(psqlAdmin(`insert into public.preventivi_fornitori (preventivo_id, fornitore_id, tipologia, stato) values ('${p}', '${f}', '${tip}', 'risposta_ricevuta') returning id`));
  const pfA = pfDi(prev, fA, 'Schiumogeni'), pfB = pfDi(prev, fB, 'Schiumogeni'), pfB2 = pfDi(prev2, fB, 'Schiumogeni'), pfC = pfDi(prev, fC, 'Estintori');
  const offerta = (pf, testata) => {
    const k = Object.keys(testata);
    return uuid(psqlAdmin(`insert into public.preventivi_fornitori_offerte (preventivo_fornitore_id, revisione, ${k.join(', ')})
      values ('${pf}', 0, ${k.map(x => testata[x] === null ? 'null' : `'${testata[x]}'`).join(', ')}) returning id`));
  };
  const riga = (off, ordine, r) => {
    if (!con313) { delete r.confezione_contenuto; delete r.quantita_minima; }
    const k = Object.keys(r);
    psqlAdmin(`insert into public.preventivi_fornitori_offerta_righe (offerta_id, ordine, ${k.join(', ')})
      values ('${off}', ${ordine}, ${k.map(x => `'${r[x]}'`).join(', ')})`);
  };
  const offA = offerta(pfA, { numero_offerta: 'EMME-1', data_offerta: '2026-12-01', validita_fino: '2027-01-31', trasporto_tipo: 'a_parte', trasporto_importo: 300, imballo_importo: 9.90, sponda_importo: 16, aumento_tipo: 'fisso', aumento_valore: 2.00, minimo_ordine_importo: 500 });
  riga(offA, 1, { codice_posizione: 'P-01', richiesta_descrizione: 'Schiumogeno AFFF 3%', richiesta_quantita: 1000, richiesta_unita: 'kg', prodotto: 'Schiumogeno AFFF 3%', quantita: 1000, unita: 'kg', confezione: 'fusto 200 Lt/206 Kg', confezione_contenuto: 206, prezzo_listino: 25.95, sconto_testo: '70' });
  riga(offA, 2, { codice_posizione: 'P-02', richiesta_quantita: 1000, richiesta_unita: 'kg', quantita: 1000, unita: 'lt', fattore_conversione: 1.03, confezione: 'fusto 200 Lt', confezione_contenuto: 200, prezzo_netto: 8 });
  riga(offA, 3, { codice_posizione: 'P-03', richiesta_quantita: 3, richiesta_unita: 'pz', quantita: 3, unita: 'pz', quantita_minima: 10, prezzo_netto: 2 });
  riga(offA, 4, { codice_posizione: 'P-04', quantita: 1, unita: 'pz', prezzo_netto: 1000, in_piu: true });
  offerta(pfB2, { data_offerta: '2026-11-20', trasporto_tipo: 'a_parte', trasporto_importo: 73.20, prezzi_iva: true, aliquota_iva: 22 });
  const offB = offerta(pfB, { data_offerta: '2026-12-02', validita_fino: '2027-01-15', trasporto_tipo: 'non_indicato', scarico_incluso: false, aumento_tipo: 'clausola_aperta', minimo_ordine_importo: 500 });
  riga(offB, 1, { codice_posizione: 'P-01', richiesta_quantita: 42, richiesta_unita: 'pz', quantita: 42, unita: 'pz', prezzo_netto: 10 });
  const offC = offerta(pfC, { validita_fino: '2027-02-28', valuta: 'USD', cambio: 0.9, prezzi_iva: true, aliquota_iva: 22, trasporto_tipo: 'non_indicato', imballo_importo: 12.20 });
  riga(offC, 1, { codice_posizione: 'P-01', richiesta_quantita: 10, richiesta_unita: 'nr', quantita: 10, unita: 'pz', prezzo_netto: 122 });
  riga(offC, 2, { codice_posizione: 'P-02', richiesta_quantita: 10, richiesta_unita: 'pz', quantita: 12, unita: 'kg', prezzo_netto: 3.333 });
  const improntaVoci = () => psql(`select md5(string_agg(t::text, '|' order by t.id)) from (select v.* from public.preventivi_voci v where v.preventivo_id = '${prev}') t`);
  const impronta0 = improntaVoci();

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const richiesteNuove = [];
  const segui = s => s.page.on('request', r => { if (funzioniNuove(r.url()) || /costo_arrivato_offerte_attivo/.test(r.url())) richiesteNuove.push(r.method() + ' ' + r.url()); });
  try {
    if (SENZA_SQL) {
      const a = await apriSito(browser, url); sessioni.push(a); segui(a);
      await login(a, com);
      await apriFornitori(a, prev);
      const n = await a.page.evaluate(() => ({ dett: document.querySelectorAll('[data-off-str]').length, ca: document.querySelectorAll('.ca-compatto').length }));
      if (n.dett < 3 || n.ca) KO('senza: riquadro dei fornitori: ' + JSON.stringify(n));
      else righe.push('Acquisti senza sql/313: righe «📋 Dettaglio per posizione» come prima (' + n.dett + '), nessuna riga «🚚 Arrivato in cantiere»');
      await a.page.evaluate(async id => { await apriOffertaStrutturata(id); }, pfA);
      await attendiQuiete(a.stato, 1200);
      const m = await a.page.evaluate(() => ({ box: !!ge('ofs-costo-arrivato'), campo: !!ge('ofr-conf-cont-0'), etichetta: (document.querySelector('label[for="ofr-fattore-0"]') || {}).textContent, totale: ge('ofs-totale') ? ge('ofs-totale').innerText : '' }));
      if (m.box || m.campo || m.etichetta !== 'Pezzi per confezione' || !/Totale/.test(m.totale)) KO('senza: finestra del dettaglio: ' + JSON.stringify(m));
      else righe.push('«📋 Dettaglio per posizione» come prima: «Pezzi per confezione», nessun campo nuovo, nessun riquadro del costo arrivato');
      if (a.stato.erroriJs.length) KO('errori JavaScript: ' + a.stato.erroriJs.join(' | '));
      await chiudi(a);
      const t = await apriSito(browser, url); sessioni.push(t); segui(t);
      await login(t, tit);
      await t.page.evaluate(() => gotoPage('impostazioni'));
      await attendiQuiete(t.stato, 1500);
      const g = await t.page.evaluate(() => ({ gruppo: !!document.querySelector('.regola-gruppo[data-gruppo="offerte"]'), regole: document.querySelectorAll('.regola-riga').length }));
      if (g.gruppo || !g.regole) KO('senza: Regole del titolare: ' + JSON.stringify(g)); else righe.push('titolare: Regole come prima (' + g.regole + ' regole, nessun gruppo «offerte»)');
      if (t.stato.erroriJs.length) KO('errori JavaScript (titolare): ' + t.stato.erroriJs.join(' | '));
      await chiudi(t);
      const r = await apriSito(browser, url); sessioni.push(r); segui(r);
      await login(r, rap);
      if (r.stato.erroriJs.length) KO('errori JavaScript (rappresentante): ' + r.stato.erroriJs.join(' | ')); else righe.push('rappresentante: nessun errore');
      await chiudi(r);
      const altre = richiesteNuove.filter(x => funzioniNuove(x));
      const controlli = richiesteNuove.filter(x => /costo_arrivato_offerte_attivo/.test(x)).length;
      if (altre.length) KO('senza sql/313 il sito chiama le funzioni nuove: ' + altre.slice(0, 3).join(' '));
      else righe.push('nessuna richiesta alle funzioni nuove (solo ' + controlli + ' controllo costo_arrivato_offerte_attivo, 404, per Acquisti e titolare)');
    } else {
      // ── 1. Acquisti: riga nel riquadro del fornitore ────────────────────
      const a = await apriSito(browser, url); sessioni.push(a); segui(a);
      await login(a, com);
      await apriFornitori(a, prev);
      const cA = await compatto(a, pfA), cB = await compatto(a, pfB), cC = await compatto(a, pfC);
      if (!/16\.366,45/.test(cA) || /stimato/.test(cA) || !/610,10/.test(cB) || !/stimato/.test(cB) || !/1\.?028,51/.test(cC))
        KO('1: righe nel riquadro: ' + JSON.stringify({ cA, cB, cC }));
      else righe.push('1. riquadro dei fornitori: EMME «' + cA + '»; Beta «' + cB + '»; Gamma «' + cC + '»');
      // ── 2. SQL e JS ────────────────────────────────────────────────────
      for (const [nome, id, atteso] of [['EMME', offA, 16366.45], ['Beta', offB, 610.10], ['Gamma', offC, 1028.51]]) {
        const x = await confrontaSqlJs(a, id);
        if (x.errore || x.diff.length || Number(x.totale) !== atteso) KO('2: SQL e JS ' + nome + ': ' + JSON.stringify(x));
        else righe.push('2. ' + nome + ': SQL ' + x.totale + ' = JS ' + x.jsTotale + ' (tutti i numeri di testata e delle ' + x.righe + ' righe uguali al centesimo, avvisi uguali)');
      }
      // ── 3. finestra del dettaglio ──────────────────────────────────────
      await a.page.evaluate(async id => { await apriOffertaStrutturata(id); }, pfA);
      await attendiQuiete(a.stato, 1500);
      const d0 = await a.page.evaluate(() => ({
        box: ge('ofs-costo-arrivato') ? ge('ofs-costo-arrivato').innerText.replace(/\s+/g, ' ') : '',
        tot: (document.querySelector('#ofs-costo-arrivato [data-ca-totale]') || {}).getAttribute ? document.querySelector('#ofs-costo-arrivato [data-ca-totale]').getAttribute('data-ca-totale') : '',
        cont: ge('ofr-conf-cont-0') ? ge('ofr-conf-cont-0').value : null, qmin: ge('ofr-qmin-2') ? ge('ofr-qmin-2').value : null,
        etichetta: (document.querySelector('label[for="ofr-fattore-0"]') || {}).textContent,
        p01: (document.querySelector('#ofs-costo-arrivato [data-ca-riga="P-01"]') || {}).textContent || ''
      }));
      if (d0.tot !== '16366.45' || d0.cont !== '206' || d0.qmin !== '10' || d0.etichetta !== 'Fattore di conversione' || !/compri 1\.?030 kg \(5 conf\.\), \+30 kg in più/.test(d0.p01))
        KO('3a: finestra del dettaglio: ' + JSON.stringify(d0));
      else righe.push('3a. «📋 Dettaglio per posizione»: riquadro «' + d0.box.slice(0, 150) + '…»; P-01 «' + d0.p01.trim() + '»; campi contenuto 206 e minimo 10; «Fattore di conversione»');
      await a.page.evaluate(() => { document.querySelectorAll('#m-offerta-strutturata details').forEach(d => { d.open = true; }); });
      await a.page.screenshot({ path: path.join(CARTELLA_OUT, '3-dettaglio-costo-arrivato.png'), fullPage: false });
      await scrivi(a, { 'ofr-conf-cont-0': '250' });
      const d1 = await a.page.evaluate(() => document.querySelector('#ofs-costo-arrivato [data-ca-totale]').getAttribute('data-ca-totale'));
      await a.page.click('#ofs-salva');
      await attendiQuiete(a.stato, 1500);
      const salvato = psql(`select confezione_contenuto from public.preventivi_fornitori_offerta_righe r join public.preventivi_fornitori_offerte o on o.id = r.offerta_id where o.preventivo_fornitore_id = '${pfA}' and o.stato = 'in_vigore' and r.codice_posizione = 'P-01'`);
      const x3 = await confrontaSqlJs(a, offA);
      if (d1 !== '16132.9' || salvato !== '250.0000' || x3.diff.length || Number(x3.totale) !== 16132.90) KO('3b: contenuto 250: ' + JSON.stringify({ d1, salvato, x3 }));
      else righe.push('3b. contenuto della confezione 250 kg: il riquadro passa subito a 16.132,90 (4 fusti = 1.000 kg, niente eccedenza); salvato, il database dà ' + x3.totale + ' come il sito');
      if (a.stato.erroriJs.length) KO('errori JavaScript (Acquisti): ' + a.stato.erroriJs.join(' | '));
      // ── 4. inserimento rapido ──────────────────────────────────────────
      await apriFornitori(a, prev);
      await a.page.evaluate(async id => { await apriOffertaRapida(id); }, pfB);
      await attendiQuiete(a.stato, 1500);
      const r4 = await testo(a, '#ofv-costo-arrivato');
      if (!/610,10/.test(r4) || !/stimato/.test(r4) || !/integrazione al minimo d'ordine 80,00/.test(r4) || !/media del fornitore/.test(r4)) KO('4: inserimento rapido: ' + r4);
      else righe.push('4. «📥 Inserisci offerta» Beta: «' + r4.slice(0, 220) + '…»');
      await chiudi(a);
      // ── 5. 390 px ───────────────────────────────────────────────────────
      const m = await apriSito(browser, url); sessioni.push(m);
      await m.page.setViewport({ width: 390, height: 844 });
      await login(m, com);
      await apriFornitori(m, prev);
      const c390 = await compatto(m, pfB);
      await m.page.evaluate(async id => { await apriOffertaStrutturata(id); }, pfA);
      await attendiQuiete(m.stato, 1500);
      await m.page.evaluate(() => { document.querySelectorAll('#ofs-costo-arrivato details').forEach(d => { d.open = true; }); ge('ofs-costo-arrivato').scrollIntoView(); });
      const mob = await m.page.evaluate(() => {
        const mo = document.querySelector('#m-offerta-strutturata .modal'), b = ge('ca-box');
        return { box: !!b, largo: document.documentElement.scrollWidth <= window.innerWidth + 1, modale: mo.scrollWidth <= mo.clientWidth + 1, boxDentro: b ? b.scrollWidth <= b.clientWidth + 1 : false };
      });
      await m.page.screenshot({ path: path.join(CARTELLA_OUT, '5-costo-arrivato-390.png'), fullPage: false });
      if (!/618,50|610,10/.test(c390) || !mob.box || !mob.largo || !mob.modale || !mob.boxDentro) KO('5: 390 px: ' + JSON.stringify({ c390, mob }));
      else righe.push('5. a 390 px: riga del riquadro «' + c390 + '», riquadro del costo nella finestra senza scorrimento laterale');
      if (m.stato.erroriJs.length) KO('errori JavaScript (390 px): ' + m.stato.erroriJs.join(' | '));
      await chiudi(m);
      // ── 6. titolare: 3% → 5% ────────────────────────────────────────────
      const t = await apriSito(browser, url); sessioni.push(t);
      await login(t, tit);
      await t.page.evaluate(() => gotoPage('impostazioni'));
      await attendiQuiete(t.stato, 1500);
      const g = await t.page.evaluate(() => ({ gruppo: (document.querySelector('.regola-gruppo[data-gruppo="offerte"]') || {}).textContent || '', n: document.querySelectorAll('.regola-riga[data-gruppo="offerte"]').length, v: ge('reg-offerte_aumento_prudenziale_perc') ? ge('reg-offerte_aumento_prudenziale_perc').value : null }));
      await scrivi(t, { 'reg-offerte_aumento_prudenziale_perc': '5' });
      await t.page.click('#si-regole-salva');
      await attendiQuiete(t.stato, 1500);
      const valore = psql("select valore from public.regole where chiave = 'offerte_aumento_prudenziale_perc'");
      await apriFornitori(t, prev);
      const cB5 = await compatto(t, pfB);
      if (!/Offerte dei fornitori/.test(g.gruppo) || g.n !== 7 || g.v !== '3' || valore !== '5' || !/618,50/.test(cB5)) KO('6: titolare: ' + JSON.stringify({ g, valore, cB5 }));
      else righe.push('6. titolare: Regole «' + g.gruppo + '» (7 regole), aumento prudenziale 3 → 5: Beta «' + cB5 + '»');
      const x6 = await confrontaSqlJs(t, offB);
      if (x6.diff.length || Number(x6.totale) !== 618.50) KO('6b: SQL e JS dopo il 5%: ' + JSON.stringify(x6)); else righe.push('6b. dopo il 5%: SQL ' + x6.totale + ' = JS ' + x6.jsTotale);
      if (t.stato.erroriJs.length) KO('errori JavaScript (titolare): ' + t.stato.erroriJs.join(' | '));
      await chiudi(t);
      // ── 7. rappresentante ───────────────────────────────────────────────
      const r = await apriSito(browser, url); sessioni.push(r);
      await login(r, rap);
      const rp = await r.page.evaluate(async id => {
        const { error } = await db.rpc('costo_arrivato_offerta', { p_offerta_id: id });
        const { error: e2 } = await db.rpc('media_trasporto_fornitore', { p_fornitore: '00000000-0000-0000-0000-000000000000' });
        return { puo: puoCostoArrivato(), codice: error && error.code, msg: error && error.message, codice2: e2 && e2.code, ca: document.querySelectorAll('.ca-compatto,#ca-box').length };
      }, offA);
      if (rp.puo || rp.codice !== '42501' || rp.codice2 !== '42501' || rp.ca) KO('7: rappresentante: ' + JSON.stringify(rp));
      else righe.push('7. rappresentante: niente riquadri; da console costo_arrivato_offerta → 42501 «' + rp.msg + '», media_trasporto_fornitore → 42501');
      await chiudi(r);
      if (improntaVoci() !== impronta0) KO('voci del preventivo al cliente cambiate'); else righe.push('voci del preventivo al cliente invariate');
    }
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try { pulisci(); righe.push('pulizia: cliente, preventivi, fornitori e offerte di prova tolti' + (con313 ? ', regola rimessa a 3' : '')); } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/313)' : ' (con sql/313)'));
})();
