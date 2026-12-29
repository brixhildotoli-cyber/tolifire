#!/usr/bin/env node
// F24.11 Report del venerdì completo (js/196, nessun SQL nuovo). Chrome headless, SOLO DATABASE LOCALE (una copia
// f2411_...: SMOKE_REST_URL della copia + SMOKE_DB_NAME=<copia>). Posta, telefono, finestre nuove e richieste esterne
// bloccate (come test/filtro-rete.js); schermate e download (il PDF) in F2411_DOWNLOAD.
// 1. preparazione (psql sulla copia, trigger spenti): storico di 2 progetti di un rappresentante (uno urgente uscito
//    dalla verifica tecnica, uno tornato da integrare con «Colore / finitura» nella nota), scheda con 2 «non noto», presa
//    in carico tardiva, fine lavori 5 → 8 giorni, quantità corretta a mano, 2 azioni «Entra come», domanda di Acquisti
//    scaduta, ordine libero di 2.500 € da approvare;
// 2. titolare: sezione «📈 Metriche della settimana» con le 12 righe del sommario e il dettaglio di ognuna come nel
//    database; testo per la riunione; «📄 Scarica PDF» scarica report-venerdi-AAAA-MM-GG.pdf con riepilogo, sezioni di
//    F24.2 e metriche; Cosa tocca a me il venerdì; telefono 390 px senza scroll orizzontale;
// 3. altri ruoli: niente pagina, il PDF da console non fa nulla;
// 4. senza registro delle azioni, domande e fine lavori (404 simulati): quelle metriche «Non disponibile», le altre ci sono.
// Uso: cd test && SMOKE_REST_URL=http://127.0.0.1:<porta> SMOKE_DB_NAME=<copia f2411_...> F2411_DOWNLOAD=<cartella>
//      node report-venerdi-completo.spec.js
// La copia si butta dopo: la prova lascia i suoi dati di prova.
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
const CARTELLA_OUT = CONF.F2411_DOWNLOAD || CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-f2411');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F24.11';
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
    // prova «senza dati»: registro delle azioni, domande e fine lavori rispondono come se mancassero
    if (stato.senza65 && /^\/rest\/v1\/(registro_azioni|domande|commesse_fine_lavori|rpc\/fine_lavori_attiva)$/.test(p)) return json(404, { code: 'PGRST205', message: 'Could not find the table in the schema cache (prova F24.11)' });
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

async function apriSito(browser, url, senza65) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], agitoCome: 0, agitoComeValori: new Set(), dialoghi: [], rispondiNo: false, rpc: [], accetta: [], senza65: !!senza65 };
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





async function sessioneCome(browser, url, u, largo, senza65) {
  const s = await apriSito(browser, url, senza65);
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

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  if (!/^f2411_/.test(CONF.SMOKE_DB_NAME || '')) fermati('SMOKE_DB_NAME deve essere una copia f2411_...');
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const ok = m => righe.push(m);
  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.id).localeCompare(String(y.id)))[0];
  const nome = u => [u.nome, u.cognome].filter(Boolean).join(' ').trim();
  const tit = primo('titolare'), com = primo('commerciale');

  // ── 1. dati di prova della settimana (copia usa e getta, come supabase_admin, trigger spenti) ──
  const rap = utenti.find(u => u.ruolo === 'rappresentante' && psql('select count(*) from public.progetti_tecnici where rappresentante_id = ' + q(u.id)) >= 2);
  if (!rap) fermati('nessun rappresentante con 2 progetti');
  const [p1, p2] = psql('select id from public.progetti_tecnici where rappresentante_id = ' + q(rap.id) + ' order by id limit 2').split('\n');
  const codColore = psql("select codice from public.lavorazioni_campi where etichetta = 'Colore / finitura' limit 1") || 'colore';
  const commessa = psql("select id || '|' || codice from public.commesse where stato not in ('chiusa','annullata') order by codice limit 1").split('|');
  const commessa2 = psql("select id || '|' || codice from public.commesse where id <> " + q(commessa[0]) + " and not exists (select 1 from public.commesse_fine_lavori f where f.commessa_id = commesse.id) order by codice limit 1").split('|');
  const voce = psql("select v.id || '|' || p.numero from public.preventivi_voci v join public.preventivi p on p.id = v.preventivo_id order by v.id limit 1").split('|');
  const fornitore = psql('select id || \'|\' || ragione_sociale from public.fornitori order by id limit 1').split('|');
  const sql = [
    'set session_replication_role = replica;',
    "insert into public.progetti_tecnici_storico (progetto_id, tipo_evento, descrizione, stato_precedente, stato_successivo, creato_il) values " +
      "(" + q(p1) + ", 'stato', 'PROVA F24.11', 'bozza', 'in_verifica_tecnica', now() - interval '3 days'), " +
      "(" + q(p1) + ", 'stato', 'PROVA F24.11', 'in_verifica_tecnica', 'in_preventivazione', now() - interval '1 day'), " +
      "(" + q(p2) + ", 'stato', 'PROVA F24.11', 'bozza', 'inviato_a_commerciale', now() - interval '2 days'), " +
      "(" + q(p2) + ", 'stato', 'PROVA F24.11', 'inviato_a_commerciale', 'da_integrare', now() - interval '20 hours');",
    'update public.progetti_tecnici set urgente = true where id = ' + q(p1) + ';',
    "update public.progetti_tecnici set nota_integrazione = 'PROVA F24.11: manca il Colore / finitura della porta' where id = " + q(p2) + ';',
    "insert into public.progetti_tecnici_schede (progetto_tecnico_id, famiglia, dati) values (" + q(p1) + ", 'porte_rei', jsonb_build_object(" + q(codColore) + ", 'non_noto', 'posizioni', jsonb_build_array(jsonb_build_object(" + q(codColore) + ", 'non_noto'))));",
    "insert into public.commesse_storico (commessa_id, da_stato, a_stato, tipo, nota, cambiato_da_nome, cambiato_il) values " +
      "(" + q(commessa[0]) + ", 'approvata', 'materiali_ordinati', 'avanti', 'PROVA F24.11', 'Prova', now() - interval '12 days'), " +
      "(" + q(commessa[0]) + ", 'materiali_ordinati', 'in_preparazione', 'avanti', 'PROVA F24.11', 'Capo prova', now() - interval '1 day');",
    "insert into public.commesse_fine_lavori (commessa_id, data_fine, giorni_stimati, giorni_effettivi, causa_ritardo, causa_testo, segnata_il) values (" + q(commessa2[0]) + ", current_date, 5, 8, 'altro', 'PROVA F24.11 pioggia', now());",
    "update public.preventivi_voci set quantita_calcolata = 10, quantita = 12, quantita_motivo = 'misura_ricontrollata', aggiornato_il = now() where id = " + q(voce[0]) + ';',
    "insert into public.registro_azioni (tabella, record_id, azione, campo, utente_reale, utente_reale_nome, ruolo_reale, agito_come_ruolo, agito_come_utente, quando) values " +
      "('preventivi', 'x', 'modifica', 'note', " + q(tit.id) + ", " + q(nome(tit) + ' PROVA') + ", 'titolare', 'commerciale', " + q(com.id) + ", now() - interval '2 hours'), " +
      "('preventivi_voci', 'y', 'modifica', 'quantita', " + q(tit.id) + ", " + q(nome(tit) + ' PROVA') + ", 'titolare', 'commerciale', " + q(com.id) + ", now() - interval '1 hour');",
    "insert into public.domande (rif_tabella, rif_id, testo, da_id, da_nome, da_ruolo, a_ruolo, stato, scadenza, creato_il) values ('progetti_tecnici', " + q(p2) + ", 'PROVA F24.11: il fornitore chiede il Colore / finitura', " + q(com.id) + ", " + q(nome(com)) + ", 'commerciale', 'rappresentante', 'aperta', now() - interval '1 hour', now() - interval '1 day');",
    "insert into public.ordini_fornitori (commessa_id, numero, codice, fornitore_id, fornitore_ragione_sociale, importo, data_ordine, arrivo_previsto, stato, origine, creato_da_nome, creato_il) values (" +
      q(commessa[0]) + ", 9411, 'PROVA-F2411', " + q(fornitore[0]) + ", " + q(fornitore[1]) + ", 2500, current_date, current_date + 7, 'da_approvare', 'libero', 'Acquisti prova', now());"
  ];
  psqlAdmin(sql.join('\n'));
  ok('preparati i dati di prova: 2 progetti di ' + nome(rap) + ' (1 urgente uscito dalla verifica, 1 tornato da integrare), presa in carico tardiva di ' + commessa[1] + ', fine lavori di ' + commessa2[1] + ', quantità corretta nel preventivo ' + voce[1] + ', 2 azioni «Entra come», 1 domanda di Acquisti scaduta, 1 ordine libero di 2.500 €');

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const apriReport = async s => {
    await s.page.evaluate(() => gotoPage('report-venerdi'));
    await s.page.waitForFunction(() => { const b = document.getElementById('rv-contenuto'); return b && document.getElementById('rv-metriche') && !document.getElementById('rvc-attesa'); }, { timeout: 60000 });
    await attendiQuiete(s.stato, 1200);
  };
  const testoDi = (s, id) => s.page.evaluate(i => (document.getElementById(i) || {}).innerText || '', id);
  try {
    // ── 2. titolare: metriche ──
    const st = await sessioneCome(browser, url, tit, LARGHEZZA);
    sessioni.push(st);
    await apriReport(st);
    const som = await st.page.evaluate(() => [...document.querySelectorAll('#rvc-sommario tbody tr')].map(tr => [...tr.cells].map(c => c.innerText)));
    if (som.length !== 12) KO('sommario delle metriche con ' + som.length + ' righe: ' + JSON.stringify(som.map(r => r[0])));
    else ok('titolare: «📈 Metriche della settimana» con le 12 righe del sommario (' + som.map(r => r[0]).join(', ') + ')');
    const corsie = await testoDi(st, 'rvc-corsie');
    if (!/Verifica tecnica \(ingegnere\)\s+🚨 urgente\s+1\s+\d+ giorn/.test(corsie)) KO('tempi per corsia «' + corsie + '»'); else ok('tempi per corsia: verifica tecnica, corsia urgente, 1 uscito con i giorni lavorativi nella fase');
    const vend = await testoDi(st, 'rvc-venditori');
    const rigaVend = vend.split('\n').find(r => r.indexOf(nome(rap)) >= 0) || '';
    if (!/\t?2\s+1\s+50%\s+2 in 1 progetto/.test(rigaVend)) KO('completezza del venditore «' + rigaVend + '» in «' + vend.slice(0, 300) + '»'); else ok('completezza: ' + nome(rap) + ' 2 inviati, 1 tornato da integrare, 50%, 2 campi «non noto» in 1 progetto');
    const prese = await testoDi(st, 'rvc-prese');
    if (prese.indexOf(commessa[1]) < 0 || !/Capo prova/.test(prese)) KO('prese in carico «' + prese.slice(0, 300) + '»'); else ok('prese in carico in ritardo: ' + commessa[1] + ' presa da «Capo prova» oltre la regola');
    const spese = await testoDi(st, 'rvc-spese');
    if (!/PROVA-F2411/.test(spese) || !/2\.?500,00/.test(spese) || !/da approvare/.test(spese)) KO('spese «' + spese.slice(0, 300) + '»'); else ok('spese fuori budget: ordine libero PROVA-F2411 di 2.500,00 € da approvare (sopra la soglia)');
    const dom = await testoDi(st, 'rvc-domande');
    if (!/Acquisti\s+Rappresentante\s+1\s+1\s+1/.test(dom) || !/Di Acquisti \(anche quelle girate dai fornitori\): 1/.test(dom)) KO('domande «' + dom.slice(0, 300) + '»'); else ok('domande: Acquisti → Rappresentante 1, senza risposta 1, scaduta 1');
    const err = await testoDi(st, 'rvc-errori');
    if (!/Progetti tornati da integrare\s+1/.test(err)) KO('errori nostri «' + err.slice(0, 300) + '»'); else ok('da rivedere per errore nostro: 1 progetto tornato da integrare');
    const campi = await testoDi(st, 'rvc-campi');
    if (!/Colore \/ finitura\s+2\s+[23]/.test(campi)) KO('campi «' + campi.slice(0, 300) + '»'); else ok('campi che causano domande: «Colore / finitura» 2 volte non noto e citato nella nota e nella domanda');
    const gg = await testoDi(st, 'rvc-giorni');
    if (gg.indexOf(commessa2[1]) < 0 || !/\+3/.test(gg) || !/pioggia/.test(gg)) KO('giorni stimati «' + gg.slice(0, 300) + '»'); else ok('giorni stimati ed effettivi: ' + commessa2[1] + ' 5 → 8, scarto +3, causa');
    const corr = await testoDi(st, 'rvc-correzioni');
    if (!/Misura ricontrollata/.test(corr) || corr.indexOf(voce[1]) < 0) KO('correzioni «' + corr.slice(0, 300) + '»'); else ok('correzioni manuali: preventivo ' + voce[1] + ' quantità 10 → 12 con il motivo');
    const ec = await testoDi(st, 'rvc-entra-come');
    if (ec.indexOf(nome(tit) + ' PROVA') < 0 || !/Acquisti \(/.test(ec) || !/\t2\t|\s2\s+preventivi/.test(ec)) KO('Entra come «' + ec.slice(0, 300) + '»'); else ok('azioni «Entra come»: ' + nome(tit) + ' come Acquisti (' + nome(com) + '), 2 azioni');
    const av = await testoDi(st, 'rvc-avanzamento');
    if (!/F24\.11/.test(av)) KO('avanzamento «' + av.slice(0, 300) + '»'); else ok('avanzamento dei lavori: F24.11 tra le novità della settimana');
    const doc = await testoDi(st, 'rvc-documenti');
    if (!doc) KO('documenti finali mancanti'); else ok('documenti finali: «' + doc.split('\n').slice(1, 3).join(' / ').slice(0, 120) + '»');
    const testo = await st.page.evaluate(() => document.getElementById('rv-testo').value);
    if (!/7\. METRICHE DELLA SETTIMANA/.test(testo) || !/Completezza dei venditori: .*50%/.test(testo)) KO('testo per la riunione senza metriche'); else { ok('testo per la riunione con «7. METRICHE DELLA SETTIMANA»'); fs.writeFileSync(path.join(CARTELLA_OUT, 'testo-riunione.txt'), testo); }
    // le 4 parti di F24.2 restano
    const vecchie = await st.page.evaluate(() => ['rv-ferme', 'rv-avvisi', 'rv-integrazioni', 'rv-decisioni'].filter(i => document.getElementById(i)).length + '/' + document.querySelectorAll('#rv-riepilogo .stat').length);
    if (vecchie !== '4/4') KO('parti di F24.2 ' + vecchie); else ok('le 4 parti e i 4 numeri di F24.2 restano');
    await st.page.screenshot({ path: path.join(CARTELLA_OUT, 'report-completo.png'), fullPage: true });
    // ── PDF ──
    const cartellaPdf = path.join(CARTELLA_OUT, 'download');
    fs.readdirSync(cartellaPdf).filter(f => /^report-venerdi-/.test(f)).forEach(f => fs.unlinkSync(path.join(cartellaPdf, f)));
    const t0 = Date.now();
    await st.page.click('#rv-btn-pdf');
    let filePdf = null;
    while (Date.now() - t0 < 40000) {
      const f = fs.readdirSync(cartellaPdf).find(x => /^report-venerdi-\d{4}-\d{2}-\d{2}\.pdf$/.test(x));
      if (f) { filePdf = path.join(cartellaPdf, f); break; }
      await attendi(300);
    }
    if (!filePdf) KO('PDF non scaricato con «📄 Scarica PDF»');
    else {
      await attendi(800);
      const buf = fs.readFileSync(filePdf);
      const t = buf.toString('latin1');
      const pagine = (t.match(/\/Type \/Page\b/g) || []).length;
      const manca = ['Metriche della settimana', 'Tempi per corsia', 'Completezza', 'PROVA-F2411', 'Pratiche ferme per stato', 'Avvisi scaduti per persona', nome(rap)].filter(x => t.indexOf(x) < 0);
      if (!t.startsWith('%PDF') || buf.length < 5000 || manca.length) KO('PDF ' + path.basename(filePdf) + ' ' + buf.length + ' byte, mancano: ' + manca.join(', '));
      else ok('«📄 Scarica PDF»: ' + path.basename(filePdf) + ' (' + Math.round(buf.length / 1024) + ' KB, ' + pagine + ' pagine) con riepilogo, sezioni di F24.2 e metriche');
    }
    // Cosa tocca a me: il venerdì «aprilo per la riunione o scaricalo in PDF»
    const fonte = await st.page.evaluate(async () => { const f = FONTI_TOCCA_A_ME.find(x => x.id === 'report-venerdi'); const r = f ? await f.conta() : 'manca'; return JSON.stringify(r) + ' giorno ' + new Date().getDay(); });
    if (/manca/.test(fonte) || (/giorno 5$/.test(fonte) ? !/scaricalo in PDF/.test(fonte) : !/^null/.test(fonte))) KO('fonte di Cosa tocca a me: ' + fonte); else ok('Cosa tocca a me: etichetta del venerdì (' + fonte + ')');
    await chiudi(st);
    // ── telefono 390 px ──
    const sm = await sessioneCome(browser, url, tit, 390);
    sessioni.push(sm);
    await apriReport(sm);
    const largo = await sm.page.evaluate(() => document.documentElement.scrollWidth);
    if (largo > 400) KO('390 px: la pagina scorre di lato (' + largo + ' px)'); else ok('telefono 390 px: metriche senza scroll orizzontale della pagina');
    await sm.page.screenshot({ path: path.join(CARTELLA_OUT, 'report-completo-390.png'), fullPage: true });
    await chiudi(sm);
    // ── 3. altri ruoli: niente pagina e niente funzione di PDF utile ──
    for (const ruolo of ['segreteria', 'capo_tecnico', 'tecnico', 'rappresentante', 'commerciale', 'ingegnere']) {
      const u = primo(ruolo);
      if (!u) { KO('manca un utente ' + ruolo); continue; }
      const s = await sessioneCome(browser, url, u, LARGHEZZA);
      sessioni.push(s);
      const r = await s.page.evaluate(async () => { gotoPage('report-venerdi'); await scaricaPdfReportVenerdi(); await new Promise(x => setTimeout(x, 400)); return document.getElementById('pg-report-venerdi').classList.contains('on') + '/' + document.getElementById('rv-contenuto').innerText.length; });
      if (r !== 'false/0') KO(ruolo + ': report raggiungibile ' + r); else ok(ruolo + ': niente pagina, «Scarica PDF» da console non fa nulla');
      await chiudi(s);
    }
    // ── 4. senza registro delle azioni, domande e fine lavori (404 simulati) ──
    const sz = await sessioneCome(browser, url, tit, LARGHEZZA, true);
    sessioni.push(sz);
    await apriReport(sz);
    const t4 = await sz.page.evaluate(() => ['rvc-entra-come', 'rvc-domande', 'rvc-giorni', 'rvc-venditori'].map(i => (document.getElementById(i) || {}).innerText || '').join(' || '));
    const pezzi = t4.split(' || ');
    if (!/Non disponibile/.test(pezzi[0]) || !/Non disponibile/.test(pezzi[1]) || !/Non disponibile/.test(pezzi[2]) || /Non disponibile/.test(pezzi[3])) KO('senza dati: «' + t4.slice(0, 400) + '»');
    else ok('senza registro, domande e fine lavori: quelle tre metriche «Non disponibile», le altre ci sono');
    sz.stato.rete = sz.stato.rete.filter(r => !(r.status === 404 && /^\/(registro_azioni|domande|commesse_fine_lavori)$/.test(r.dove)));
    sz.stato.console = sz.stato.console.filter(c => !/registro_azioni|domande|fine lavori|Fine lavori|Entra come|schema cache/i.test(c));
    await chiudi(sz);
    sessioni.forEach(x => {
      x.stato.erroriJs.forEach(e => KO('errore JS: ' + e));
      x.stato.rete.filter(r => !rpcAttivaMancante(r)).forEach(r => KO('rete: ' + r.metodo + ' ' + r.dove + ' ' + r.status + ' ' + r.msg));
      x.stato.console.filter(t => !/404|403|Failed/.test(t)).forEach(t => KO('console: ' + t));
    });
    const bloccate = [...new Set([].concat.apply([], sessioni.map(x => x.stato.bloccate)))];
    if (bloccate.length) ok('richieste esterne bloccate: ' + bloccate.join(', '));
  } catch (e) {
    KO('eccezione: ' + (e && e.stack || e));
  } finally {
    for (const x of sessioni) await chiudi(x);
    await browser.close();
    srv.close();
  }
  righe.forEach(r => console.log('ok: ' + r));
  console.log('Schermate e file: ' + CARTELLA_OUT);
  if (fallimenti.length) { fallimenti.forEach(f => console.log('FALLITO: ' + f)); console.log('FALLITO'); process.exit(1); }
  console.log('TUTTO OK');
})();
