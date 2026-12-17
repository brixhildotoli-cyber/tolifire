#!/usr/bin/env node
// Fattura finale, saldo e chiusura della commessa (js/38, js/36, js/44, F21.7;
// sql/353). Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una
// COPIA: SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>;
// il test mette e toglie i propri dati di prova). Serve sql/350 (documenti
// finali). Da far girare CON sql/353 e SENZA (dopo il 353-...-ROLLBACK): il
// test capisce da solo quale dei due.
// Dati: 4 commesse in fine lavori da 3.000 €:
//   A: DiCo «da firmare» (solo il file DiCo nella cartella Chiusura);
//   B: corretta posa «consegnata» 8 giorni dopo la fine lavori, fatture vere
//      (anticipo e finale) tutte pagate;
//   C: corretta posa «firmata», nessuna fattura finale;
//   D: corretta posa «in raccolta», nessuna fattura finale.
// Con sql/353:
//  1. Segreteria, A: riga dell'ordine (⏳ Documenti firmati), avviso giallo;
//     «Registra fattura finale»: conferma sui documenti non firmati (Annulla =
//     niente), OK = registrata con «prima della firma»; «Chiudi la commessa»:
//     avviso e conferma (Annulla = resta in fine lavori), OK = chiusa, nello
//     storico «NON ancora consegnati».
//  2. Segreteria, C (firmata): «Emetti fattura finale» senza domanda sui
//     documenti, la finestra dell'emissione si apre (con A prima della firma la
//     conferma, Annulla = finestra chiusa).
//  3. Segreteria, B: «💰 Incassata», 8 giorni da fine lavori all'invio,
//     «Chiudi la commessa» senza domande sui documenti.
//  4. Titolare, D: «Chiudi comunque» con il motivo (chiusura forzata).
//  5. Tecnico, rappresentante, Acquisti, capo tecnico da console: 42501.
// Senza sql/353: nessuna riga nuova, la fattura si registra con la sola
// conferma di sempre, la chiusura come prima (A senza dichiarazione:
// bloccata come prima; B si chiude), nessun errore (solo il 404 di
// rpc/fattura_finale_saldo_attiva).
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node fattura-finale-saldo.spec.js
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
const PDF_PROVA = '%PDF-1.4\n% PROVA F21.7 fattura finale\n%%EOF\n';
const CONF = Object.assign({}, leggiEnv(process.env.SMOKE_ENV_FILE || '.smoke-locale.env'), process.env);
const CHROME = CONF.SMOKE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-fattura-finale-saldo');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F21.7';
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
    // F21.2: le foto della checklist (link firmati) rispondono con una JPEG di prova
    // F21.5: i link firmati restituiscono sempre lo stesso PDF di prova (impronta nota)
    if (metodo === 'GET' && p.startsWith('/storage/v1/object/sign/')) {
      stato.fotoLette = (stato.fotoLette || 0) + 1;
      return { status: 200, headers: Object.assign({ 'content-type': 'application/pdf' }, CORS), body: PDF_PROVA };
    }

    // F21.4: scaricare un file (download di supabase-js) = un PDF di prova
    if (metodo === 'GET' && /^\/storage\/v1\/object\/(authenticated\/)?[^/]+\/.+/.test(p) && !/^\/storage\/v1\/object\/(sign|public|info|list)\//.test(p)) {
      stato.scaricati = (stato.scaricati || 0) + 1;
      return { status: 200, headers: Object.assign({ 'content-type': 'application/pdf' }, CORS), body: PDF_PROVA };
    }
    // Locale: nessun file vero. I caricamenti riescono e si contano.
    const m = /^\/storage\/v1\/object\/(list|sign|public|authenticated|info)?\/?(.*)$/.exec(p);
    if (metodo === 'POST' && m && m[1] === 'list') return json(200, []);
    if (metodo === 'POST' && m && m[1] === 'sign') return json(200, m[2].includes('/') ? { signedURL: '/object/sign/' + m[2] + '?token=smoke' } : firmeInBloccoProva(m[2], req.postData()));
    if ((metodo === 'POST' || metodo === 'PUT') && m && !m[1]) {
      // finto storage: il file «c'è» per le funzioni del database (owner = chi carica)
      stato.caricamenti.push(m[2]);
      const c = verifica((h.authorization || '').replace(/^Bearer\s+/i, ''));
      const bucket = m[2].split('/')[0], nome = m[2].split('/').slice(1).join('/');
      psqlAdmin(`insert into storage.objects (bucket_id, name, owner_id, metadata) values ('${bucket}', '${nome.replace(/'/g, "''")}', '${c && c.sub}', '{"size":"1234","mimetype":"application/pdf"}')`);
      return json(200, { Key: m[2], Id: crypto.randomUUID() });
    }
    if (metodo === 'DELETE') {
      const bucket = (/^\/storage\/v1\/object\/([^/]+)$/.exec(p) || [])[1];
      let nomi = [];
      try { nomi = JSON.parse(req.postData() || '{}').prefixes || []; } catch (e) { nomi = []; }
      if (bucket && nomi.length) {
        stato.rimossi.push(...nomi);
        psqlAdmin(`delete from storage.objects where bucket_id = '${bucket}' and name in (${nomi.map(n => "'" + String(n).replace(/'/g, "''") + "'").join(',')})`);
      }
      return json(200, []);
    }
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
  await page.setViewport({ width: stato.larghezza || LARGHEZZA, height: 900 });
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

async function apriSito(browser, url, larghezza) {
  const contesto = browser.createBrowserContext ? await browser.createBrowserContext() : await browser.createIncognitoBrowserContext();
  const stato = { larghezza: larghezza, dialoghi: [], rifiutaConfirm: false, inCorso: 0, deviate: new Set(), ultima: 0, erroriJs: [], console: [], rete: [], bloccate: [], caricamenti: [], rimossi: [], funzioni: [], percorso: null, agitoCome: 0, agitoComeValori: new Set() };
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






// ── Prova fattura finale, saldo e chiusura (F21.7) ──────────────────────
const q = x => x === null || x === undefined ? 'null' : "'" + String(x).replace(/'/g, "''") + "'";
const uuid = () => crypto.randomUUID();

(async () => {
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  if (!CONF.SMOKE_DB_NAME || CONF.SMOKE_DB_NAME === 'postgres') fermati('serve SMOKE_DB_NAME=<copia del database> (non postgres)');
  if (psql("select count(*) from pg_proc where proname = 'documenti_finali_attiva'") !== '1') fermati('serve sql/350 sulla copia');
  const con353 = psql("select count(*) from pg_proc where proname = 'fattura_finale_saldo_attiva'") === '1';
  righe.push('database: ' + CONF.SMOKE_DB_NAME + (con353 ? ' CON sql/353' : ' SENZA sql/353'));

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r).sort((x, y) => (diProva(y) - diProva(x)) || String(x.nome).localeCompare(String(y.nome)))[0];
  const seg = primo('segreteria'), com = primo('commerciale'), ct = primo('capo_tecnico'), tec = primo('tecnico'), rapp = primo('rappresentante'), tit = primo('titolare');
  if (!seg || !com || !ct || !tec || !rapp || !tit) fermati('servono segreteria, commerciale, capo tecnico, tecnico, rappresentante e titolare attivi');

  const ID = { cli: uuid(), pa: uuid(), pb: uuid(), pc: uuid(), pd: uuid(), a: uuid(), b: uuid(), c: uuid(), d: uuid(),
               a_dico: uuid(), b_dmo: uuid(), c_dmo: uuid(), d_dmo: uuid(), b_ant: uuid(), b_fin: uuid() };
  const COMMESSE = ['a', 'b', 'c', 'd'].map(k => ID[k]);
  const lista = COMMESSE.map(q).join(',');
  const pulisci = () => psqlAdmin(`set session_replication_role = replica;
    delete from public.avvisi where rif_id::text in (${lista}) or rif_id::text = ${q(ID.cli)};
    delete from public.scadenze where oggetto_tipo = 'commessa' and oggetto_id in (${lista});
    delete from public.fatture_pagamenti where fattura_id in (select id from public.fatture where cliente_id = ${q(ID.cli)});
    delete from public.fatture_scadenze where fattura_id in (select id from public.fatture where cliente_id = ${q(ID.cli)});
    delete from public.fatture_righe where fattura_id in (select id from public.fatture where cliente_id = ${q(ID.cli)});
    delete from public.fatture where cliente_id = ${q(ID.cli)};
    delete from public.documenti_finali_storico where commessa_id in (${lista});
    delete from public.documenti_finali where commessa_id in (${lista});
    delete from public.commesse_documenti where commessa_id in (${lista});
    delete from public.commesse_storico where commessa_id in (${lista});
    delete from public.commesse where id in (${lista});
    delete from public.preventivi where id in (${[ID.pa, ID.pb, ID.pc, ID.pd].map(q).join(',')});
    delete from public.clienti where id = ${q(ID.cli)};`);
  psqlAdmin(`set session_replication_role = replica;
    insert into public.clienti (id, ragione_sociale, piva, codice_fiscale, indirizzo, cap, citta, provincia, stato, giorni_pagamento)
      values (${q(ID.cli)}, 'PROVA F21.7 Condominio Serchio', '01234567892', '01234567892', 'Via Serchio 1', '56100', 'Pisa', 'PI', 'attivo', 30);
    insert into public.preventivi (id, cliente_id, stato, totale_imponibile, iva_perc, note, data_emissione, anticipo_richiesto) values
      (${q(ID.pa)}, ${q(ID.cli)}, 'accettato', 3000, 22, 'PROVA F21.7 A', current_date - 90, false),
      (${q(ID.pb)}, ${q(ID.cli)}, 'accettato', 3000, 22, 'PROVA F21.7 B', current_date - 90, false),
      (${q(ID.pc)}, ${q(ID.cli)}, 'accettato', 3000, 22, 'PROVA F21.7 C', current_date - 90, false),
      (${q(ID.pd)}, ${q(ID.cli)}, 'accettato', 3000, 22, 'PROVA F21.7 D', current_date - 90, false);
    insert into public.commesse (id, anno, numero, cliente_id, preventivo_id, titolo, importo_imponibile, stato, data_inizio, creato_il) values
      (${q(ID.a)}, 2099, 981, ${q(ID.cli)}, ${q(ID.pa)}, 'PROVA F21.7 A DiCo da firmare', 3000, 'fine_lavori', current_date - 40, now() - interval '60 days'),
      (${q(ID.b)}, 2099, 982, ${q(ID.cli)}, ${q(ID.pb)}, 'PROVA F21.7 B consegnata e pagata', 3000, 'fine_lavori', current_date - 40, now() - interval '60 days'),
      (${q(ID.c)}, 2099, 983, ${q(ID.cli)}, ${q(ID.pc)}, 'PROVA F21.7 C firmata', 3000, 'fine_lavori', current_date - 40, now() - interval '60 days'),
      (${q(ID.d)}, 2099, 984, ${q(ID.cli)}, ${q(ID.pd)}, 'PROVA F21.7 D in raccolta', 3000, 'fine_lavori', current_date - 40, now() - interval '60 days');
    insert into public.commesse_storico (commessa_id, a_stato, tipo, cambiato_il)
      select x, 'approvata', 'nascita', now() - interval '60 days' from unnest(array[${lista}]::uuid[]) x;
    insert into public.commesse_storico (commessa_id, da_stato, a_stato, tipo, cambiato_il)
      select x, 'in_corso', 'fine_lavori', 'avanti', now() - interval '10 days' from unnest(array[${lista}]::uuid[]) x;
    insert into public.commesse_documenti (id, commessa_id, cartella, nome_file, storage_path, tipo_mime, caricato_da_nome, dimensione) values
      (${q(ID.a_dico)}, ${q(ID.a)}, 'chiusura', 'DiCo_37-08_2099-981_PROVA.pdf', ${q(ID.a + '/chiusura/1_dico.pdf')}, 'application/pdf', 'Prova', 19),
      (${q(ID.b_dmo)}, ${q(ID.b)}, 'chiusura', 'Dichiarazione_messa_in_opera_2099-982_PROVA.pdf', ${q(ID.b + '/chiusura/1_dmo.pdf')}, 'application/pdf', 'Prova', 18),
      (${q(ID.c_dmo)}, ${q(ID.c)}, 'chiusura', 'Dichiarazione_messa_in_opera_2099-983_PROVA.pdf', ${q(ID.c + '/chiusura/1_dmo.pdf')}, 'application/pdf', 'Prova', 18),
      (${q(ID.d_dmo)}, ${q(ID.d)}, 'chiusura', 'Dichiarazione_messa_in_opera_2099-984_PROVA.pdf', ${q(ID.d + '/chiusura/1_dmo.pdf')}, 'application/pdf', 'Prova', 18);
    insert into public.documenti_finali (commessa_id, tipo, stato, documento_id, impronta_sha256, dimensione, firmato_il, firmato_formato, firmato_da_nome,
                                         inviato_canale, inviato_destinatario, inviato_il, inviato_da_nome) values
      (${q(ID.a)}, 'dico_37_08', 'da_firmare', ${q(ID.a_dico)}, repeat('a', 64), 19, null, null, null, null, null, null, null),
      (${q(ID.b)}, 'corretta_posa', 'inviato', ${q(ID.b_dmo)}, repeat('b', 64), 18, now() - interval '5 days', 'pades', 'Ing. Prova',
       'pec', 'cliente@pec.prova.it', ((now() at time zone 'Europe/Rome')::date - 2), 'Prova'),
      (${q(ID.c)}, 'corretta_posa', 'firmato', ${q(ID.c_dmo)}, repeat('c', 64), 18, now() - interval '2 days', 'pades', 'Ing. Prova', null, null, null, null),
      (${q(ID.d)}, 'corretta_posa', 'in_raccolta', ${q(ID.d_dmo)}, null, null, null, null, null, null, null, null, null);
    insert into public.fatture (id, numero, anno, progressivo, cliente_id, commessa_id, preventivo_id, imponibile, totale, stato, tipo_documento, origine, stato_pagamento, split_payment, data_emissione) values
      (${q(ID.b_ant)}, '2099/9801', 2099, 9801, ${q(ID.cli)}, ${q(ID.b)}, ${q(ID.pb)}, 1000, 1220, 'emessa', 'fattura', 'anticipo', 'pagata', false, current_date - 50),
      (${q(ID.b_fin)}, '2099/9802', 2099, 9802, ${q(ID.cli)}, ${q(ID.b)}, null, 2000, 2440, 'emessa', 'fattura', 'finale', 'pagata', false, current_date - 5);
    update public.commesse set fattura_finale_numero = '2099/9802', fattura_finale_data = current_date - 5, fattura_finale_importo = 3000,
           fattura_finale_calcolato = 3000, fattura_finale_con_extra = true where id = ${q(ID.b)};`);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  const erroriJs = (s, chi) => { if (s.stato.erroriJs.length) KO('errori JavaScript (' + chi + '): ' + s.stato.erroriJs.join(' | ')); };
  const erroriRete = (s, chi, ammessi) => {
    const e = s.stato.rete.filter(x => !(x.status === 404 && /^\/rpc\/\w+_attiv[aeio]$/.test(x.dove)) && !(ammessi || []).includes(x.dove) && !(x.status === 400 && /relationship/.test(x.msg)));
    if (e.length) KO('errori di rete (' + chi + '): ' + JSON.stringify(e.slice(0, 5)));
  };
  const entra = async (u, larghezza) => { const s = await apriSito(browser, url, larghezza); sessioni.push(s); await login(s, u); return s; };
  const apri = async (s, id) => { await s.page.evaluate(async x => { await openCommessaDetail(x); }, id); await attendiQuiete(s.stato, 2500); };
  const testo = (s, id) => s.page.evaluate(x => ge(x) ? ge(x).innerText : '', id);
  const c = (id, col) => psql(`select coalesce(${col}::text, '-') from public.commesse where id = ${q(id)}`);
  const registraFattura = async (s, numero, rifiuta) => {
    await s.page.evaluate(() => apriFatturaFinale());
    await attendiQuiete(s.stato, 600);
    await s.page.evaluate(n => { ge('ffc-numero').value = n; aggiornaFatturaFinale(false); }, numero);
    s.stato.dialoghi = []; s.stato.rifiutaConfirm = !!rifiuta;
    await s.page.evaluate(async () => { await salvaFatturaFinale(); });
    await attendiQuiete(s.stato, 2000);
    s.stato.rifiutaConfirm = false;
    return s.stato.dialoghi.slice();
  };
  const chiudiCommessa = async (s, nota, rifiuta) => {
    await s.page.evaluate(() => apriChiusuraCommessa());
    await attendiQuiete(s.stato, 600);
    const punti = await s.page.evaluate(() => ({ testo: ge('chc-punti').innerText, avviso: !!document.querySelector('#chc-punti [data-avviso-non-inviati]') }));
    if (nota) await s.page.evaluate(n => { ge('chc-nota').value = n; aggiornaChiusuraCommessa(); }, nota);
    s.stato.dialoghi = []; s.stato.rifiutaConfirm = !!rifiuta;
    await s.page.evaluate(async () => { await salvaChiusuraCommessa(); });
    await attendiQuiete(s.stato, 2500);
    s.stato.rifiutaConfirm = false;
    await s.page.evaluate(() => { try { closeM('m-chiusura-commessa'); closeM('m-fattura-finale'); } catch (e) { /* già chiuse */ } });
    return { punti, dialoghi: s.stato.dialoghi.slice() };
  };

  try {
    // 1. Segreteria, A
    const s1 = await entra(seg);
    await apri(s1, ID.a);
    const box1 = await testo(s1, 'cmd-fattura-finale');
    const gialli1 = await s1.page.evaluate(() => document.querySelectorAll('#cmd-fattura-finale [data-avviso-prima-firma]').length);
    const ordine1 = await s1.page.evaluate(() => document.querySelectorAll('#cmd-fattura-finale [data-ordine-fine-commessa]').length);
    if (con353) {
      if (!ordine1 || !gialli1 || !/⏳ ✍️ Documenti firmati/.test(box1) || !/DiCo \(D\.M\. 37\/08\) da firmare/.test(box1)) KO('1. box di A: ' + box1.slice(0, 600));
      else righe.push('1. segreteria, A: riga «⏳ ✍️ Documenti firmati → ⏳ 💶 Fattura finale → …» e avviso giallo «Documenti finali non ancora firmati: DiCo (D.M. 37/08) da firmare»');
      const d1 = await registraFattura(s1, 'F217-A', true);
      if (c(ID.a, 'fattura_finale_numero') !== '-' || !d1.some(x => /Documenti finali non ancora firmati: DiCo/.test(x) && /lo stesso\?/.test(x))) KO('1. fattura di A, Annulla: ' + JSON.stringify(d1));
      else righe.push('1. «Registra fattura finale» prima della firma: conferma «Documenti finali non ancora firmati… Registrare la fattura finale lo stesso?», Annulla = niente');
      const d1b = await registraFattura(s1, 'F217-A', false);
      const pf = psql(`select coalesce(fattura_finale_dettaglio -> 'prima_della_firma' ->> 'testo', '-') from public.commesse where id = ${q(ID.a)}`);
      if (c(ID.a, 'fattura_finale_numero') !== 'F217-A' || !/DiCo/.test(pf) || d1b.length !== 1) KO('1. fattura di A, OK: ' + pf + ' ' + JSON.stringify(d1b));
      else righe.push('1. OK = fattura F217-A registrata con «prima della firma» (' + pf + '), una sola domanda');
      const box1b = await testo(s1, 'cmd-fattura-finale');
      if (!/Fattura registrata prima della firma dei documenti/.test(box1b)) KO('1. box dopo la fattura: ' + box1b.slice(0, 500));
      const chiusura1 = await testo(s1, 'cmd-chiusura');
      if (!/Documenti finali non ancora consegnati al cliente: DiCo/.test(chiusura1) || !/documenti finali firmati → fattura finale → saldo/.test(chiusura1)) KO('1. riepilogo della chiusura: ' + chiusura1.slice(0, 600));
      else righe.push('1. riepilogo «Fine lavori»: ordine E1 e «⚠️ Documenti finali non ancora consegnati al cliente: DiCo … da firmare»');
      const k1 = await chiudiCommessa(s1, null, true);
      if (c(ID.a, 'stato') !== 'fine_lavori' || !k1.punti.avviso || !k1.dialoghi.some(x => /Chiudere la commessa 2099-981 lo stesso\?/.test(x))) KO('1. chiusura di A, Annulla: ' + JSON.stringify(k1));
      else righe.push('1. «Chiudi la commessa»: avviso giallo nella finestra e conferma «Chiudere la commessa … lo stesso?», Annulla = resta in fine lavori');
      await apri(s1, ID.a);
      const k1b = await chiudiCommessa(s1, 'cliente avvisato', false);
      const st1 = psql(`select coalesce(max(nota), '-') from public.commesse_storico where commessa_id = ${q(ID.a)} and a_stato = 'chiusa'`);
      if (c(ID.a, 'stato') !== 'chiusa' || c(ID.a, 'chiusura_forzata') !== 'false' || !/NON ancora consegnati/.test(st1)) KO('1. chiusura di A, OK: ' + st1 + ' ' + JSON.stringify(k1b.dialoghi));
      else righe.push('1. OK = A chiusa (non forzata), nello storico «' + st1.slice(0, 120) + '…»');
    } else {
      if (ordine1 || gialli1) KO('1. senza sql/353: box di A con righe nuove');
      const d1 = await registraFattura(s1, 'F217-A', false);
      if (c(ID.a, 'fattura_finale_numero') !== 'F217-A' || d1.length !== 1 || !/Confermi la fattura finale/.test(d1[0])) KO('1. senza sql/353: fattura di A ' + JSON.stringify(d1));
      else righe.push('1. senza sql/353: fattura di A registrata con la sola conferma di sempre, nessuna riga nuova');
      const bott = await s1.page.evaluate(() => { const b = ge('cmd-chiudi-commessa'); return b ? b.disabled : null; });
      const chiusura1 = await testo(s1, 'cmd-chiusura');
      if (bott !== true || !/Manca la dichiarazione di corretta messa in opera/.test(chiusura1)) KO('1. senza sql/353: chiusura di A ' + bott + ' ' + chiusura1.slice(0, 400));
      else righe.push('1. senza sql/353: A senza «Dichiarazione…messa in opera» non si chiude, come prima');
    }

    // 2. Segreteria: emissione (finestra) su C firmata e su A? (A ormai chiusa: si usa D, in raccolta)
    await apri(s1, ID.c);
    const box2 = await testo(s1, 'cmd-fattura-finale');
    s1.stato.dialoghi = [];
    await s1.page.evaluate(async () => { await apriEmissioneFinale(); });
    await attendiQuiete(s1.stato, 1500);
    const aperta2 = await s1.page.evaluate(() => getComputedStyle(ge('m-emetti-fattura')).display !== 'none');
    const conf2 = await s1.page.evaluate(() => emissione && emissione.confermaDocumenti);
    await s1.page.evaluate(() => closeM('m-emetti-fattura'));
    if (!aperta2 || s1.stato.dialoghi.length || (con353 && (conf2 !== false || /Documenti finali non ancora firmati/.test(box2) || !/✅ ✍️ Documenti firmati/.test(box2)))) KO('2. emissione su C firmata: ' + JSON.stringify({ aperta2, conf2, d: s1.stato.dialoghi, box: box2.slice(0, 300) }));
    else righe.push('2. C (firmata): «Emetti fattura finale» apre la finestra senza domande sui documenti' + (con353 ? ' (riga «✅ ✍️ Documenti firmati»)' : ''));
    await apri(s1, ID.d);
    s1.stato.dialoghi = []; s1.stato.rifiutaConfirm = true;
    await s1.page.evaluate(async () => { await apriEmissioneFinale(); });
    await attendiQuiete(s1.stato, 1500);
    s1.stato.rifiutaConfirm = false;
    const aperta2b = await s1.page.evaluate(() => getComputedStyle(ge('m-emetti-fattura')).display !== 'none');
    await s1.page.evaluate(() => closeM('m-emetti-fattura'));
    if (con353) {
      if (aperta2b || !s1.stato.dialoghi.some(x => /Documenti finali non ancora firmati: Dichiarazione di corretta posa in raccolta/.test(x) && /Emettere la fattura finale lo stesso\?/.test(x))) KO('2. emissione su D in raccolta, Annulla: ' + JSON.stringify({ aperta2b, d: s1.stato.dialoghi }));
      else righe.push('2. D (in raccolta): «Emetti fattura finale» chiede «… Emettere la fattura finale lo stesso?», Annulla = la finestra non si apre');
      s1.stato.dialoghi = [];
      await s1.page.evaluate(async () => { await apriEmissioneFinale(); });
      await attendiQuiete(s1.stato, 1500);
      const conf2c = await s1.page.evaluate(() => emissione && emissione.confermaDocumenti);
      await s1.page.evaluate(() => closeM('m-emetti-fattura'));
      if (conf2c !== true) KO('2. emissione su D, OK: conferma ' + conf2c);
      else righe.push('2. OK = finestra dell\'emissione aperta, la conferma passa al database (p_conferma_documenti)');
    } else if (!aperta2b || s1.stato.dialoghi.length) KO('2. senza sql/353: emissione su D ' + JSON.stringify(s1.stato.dialoghi));
    else righe.push('2. senza sql/353: «Emetti fattura finale» su D come prima, nessuna domanda');

    // 3. Segreteria, B: incassata, giorni, chiusura senza domande
    await apri(s1, ID.b);
    const box3 = await testo(s1, 'cmd-fattura-finale');
    if (con353 && (!/Incassata: tutte le fatture della commessa sono pagate/.test(box3) || !/Da fine lavori all'invio dei documenti: 8 giorni/.test(box3) || !/✅ 📤 Invio al cliente/.test(box3)))
      KO('3. box di B: ' + box3.slice(0, 600));
    else if (con353) righe.push('3. B: «💰 Incassata: tutte le fatture della commessa sono pagate», «Da fine lavori all\'invio dei documenti: 8 giorni», «✅ 📤 Invio al cliente»');
    if (!con353 && /Incassata/.test(box3)) KO('3. senza sql/353: incasso nel box');
    const k3 = await chiudiCommessa(s1, null, false);
    if (c(ID.b, 'stato') !== 'chiusa' || k3.punti.avviso || k3.dialoghi.length !== 1 || !/Confermi la chiusura/.test(k3.dialoghi[0])) KO('3. chiusura di B: ' + JSON.stringify(k3));
    else righe.push('3. B: «Chiudi la commessa» con la sola conferma di sempre → chiusa');
    erroriJs(s1, 'segreteria'); erroriRete(s1, 'segreteria');
    await chiudi(s1);

    // 4. Titolare, D: chiusura forzata con il motivo
    const s4 = await entra(tit);
    await apri(s4, ID.d);
    const bott4 = await s4.page.evaluate(() => ge('cmd-chiudi-commessa') ? ge('cmd-chiudi-commessa').textContent : '');
    const k4 = await chiudiCommessa(s4, 'fattura fatta dal commercialista', false);
    if (!/Chiudi comunque/.test(bott4) || c(ID.d, 'stato') !== 'chiusa' || c(ID.d, 'chiusura_forzata') !== 'true') KO('4. titolare, D: ' + bott4 + ' ' + JSON.stringify(k4));
    else righe.push('4. titolare, D (senza fattura finale' + (con353 ? ', documenti in raccolta' : '') + '): «Chiudi comunque» con il motivo → chiusura forzata');
    erroriJs(s4, 'titolare'); erroriRete(s4, 'titolare');
    await chiudi(s4);

    // 5. Ruoli non ammessi da console
    if (con353) {
      for (const [u, chi] of [[tec, 'tecnico'], [rapp, 'rappresentante'], [com, 'Acquisti'], [ct, 'capo tecnico']]) {
        const s5 = await entra(u);
        const r5 = await s5.page.evaluate(async x => {
          const a = await db.rpc('chiudi_commessa', { p_commessa_id: x, p_nota: 'prova', p_conferma_documenti: true });
          const b = await db.rpc('registra_fattura_finale_commessa', { p_commessa_id: x, p_numero: 'X', p_data: dataLocaleISO(), p_importo: 1, p_con_extra: true, p_nota: null, p_conferma_documenti: true });
          const d = await db.rpc('emetti_fattura_finale_commessa', { p_commessa_id: x, p_importo: null, p_con_extra: true, p_nota: null, p_data: dataLocaleISO(), p_modalita_pagamento: null, p_scadenze: null, p_conferma_documenti: true });
          const e = await db.rpc('giorni_fine_lavori_invio', {});
          return [a, b, d, e].map(y => y.error ? y.error.code : 'passata');
        }, ID.c);
        if (r5.some(x => x !== '42501')) KO('5. ' + chi + ' da console: ' + JSON.stringify(r5));
        else righe.push('5. ' + chi + ' da console: chiudere, registrare o emettere la fattura finale e la metrica rifiutati dal database (42501)');
        erroriJs(s5, chi);
        await chiudi(s5);
      }
      if (c(ID.c, 'stato') !== 'fine_lavori' || c(ID.c, 'fattura_finale_numero') !== '-') KO('5. C cambiata dai ruoli non ammessi');
    }
  } catch (e) {
    KO('ECCEZIONE: ' + (e && e.stack || e));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try { pulisci(); } catch (e) { KO('pulizia: ' + e.message); }
  }
  righe.forEach(r => console.log('OK  ' + r));
  fallimenti.forEach(r => console.log('KO  ' + r));
  console.log(fallimenti.length ? 'ESITO: ' + fallimenti.length + ' PROBLEMI' : 'ESITO: TUTTO OK');
  process.exit(fallimenti.length ? 1 : 0);
})();
