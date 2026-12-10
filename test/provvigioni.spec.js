#!/usr/bin/env node
// sql/123 - F16.45: calcolo delle provvigioni (js/146; agganci in js/44 fattura
// emessa e js/13 dashboard del rappresentante).
// Chrome headless con puppeteer-core, SOLO DATABASE LOCALE (una COPIA:
// SMOKE_REST_URL di un PostgREST sulla copia e SMOKE_DB_NAME=<copia>, con
// sql/94, 95, 120 e 123).
//  1. titolare (1280): fattura di 1.000 € + IVA (800 controlli del contratto,
//     200 diritto di uscita) di un cliente dell'agente: nella fattura
//     «🤝 Provvigione di …» piena 80,00, maturata 0; «💶 Registra pagamento»
//     del totale → 80,00 nel mese dell'incasso, niente sul diritto di uscita;
//     «↩ Annulla» → storno −80,00 (riga nuova, niente cancellato); pagina
//     Fatture «🤝 Provvigioni dei venditori» con il netto.
//  2. segreteria (ruolo non ammesso; registra gli incassi): incasso parziale
//     di 610 € → 40,00 (proporzionale); nessun riquadro; console 42501.
//  3. titolare: «🧾 Fattura dell'agente» → da pagare entro +30 giorni con il
//     promemoria; «✅ Segna pagata»; «📉 Passa a perdita» con il motivo.
//  4. rappresentante (390 px): «💶 Le mie provvigioni» senza costi; console:
//     solo le sue, fattura dell'agente e perdita 42501.
//  5. contabile e tecnico dal database: 42501.
// Fattura, rate e pagamenti: stessi stati con e senza sql/123.
// Con PROVVIGIONI_SENZA_SQL=1 (copia senza sql/123, dopo il ROLLBACK): nessun
// riquadro né sezione, incassi e annullamenti come prima, nessuna richiesta
// alle RPC nuove, nessun errore.
// Uso: cd test && SMOKE_REST_URL=... SMOKE_DB_NAME=... node provvigioni.spec.js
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
const CARTELLA_OUT = CONF.SMOKE_RISULTATI || path.join(os.tmpdir(), 'toli-provvigioni');
const CORE = fs.readFileSync(path.join(SITO, 'js/01-core.js'), 'utf8');
const SU_PROD = (/const SU='([^']+)'/.exec(CORE) || [])[1];
const HOST_PROD = new URL(SU_PROD).host;
function fermati(msg) { console.error('TEST NON AVVIATO: ' + msg); process.exit(2); }
if (!CONF.SMOKE_REST_URL || !CONF.SMOKE_JWT_SECRET) fermati('database locale non avviato: zsh test/locale/avvia-db-locale.sh');
if (!['127.0.0.1', 'localhost'].includes(new URL(CONF.SMOKE_REST_URL).hostname)) fermati('SMOKE_REST_URL deve essere locale');
const LARGHEZZA = Number(CONF.SMOKE_LARGHEZZA || 1280);
const ETICHETTA = 'PROVA F16.45';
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






async function chiudi(s) { if (s.chiuso) return; s.chiuso = true; try { await s.contesto.close(); } catch (e) { /* già chiuso */ } }


// ── Prova F16.45 ───────────────────────────────────────────────────────
const SENZA_SQL = CONF.PROVVIGIONI_SENZA_SQL === '1';
const SUFFISSO = String(Date.now()).slice(-6);
const RE_RPC_NUOVE = /\/rpc\/(provvigioni_prospetto|provvigioni_fattura|registra_fattura_agente|segna_provvigioni_pagate|storna_provvigioni_perdita)/;
const q = x => "'" + String(x).replace(/'/g, "''") + "'";
function contaRpc(s) {
  s.stato.rpcNuove = 0;
  s.page.on('request', r => { if (RE_RPC_NUOVE.test(r.url())) s.stato.rpcNuove++; });
}
const norm = t => String(t || '').replace(/ /g, ' ').replace(/\s+/g, ' ');
// fattura emessa dalla segreteria con una rata del totale (bozza scritta qui)
function creaFattura(cli, seg, righe) {
  const id = psqlAdmin(`insert into public.fatture (cliente_id, stato, tipo_documento, origine, iva_perc, data_emissione, split_payment, note)
    values (${q(cli)}, 'bozza', 'fattura', 'vendita', 22, current_date, false, ${q(ETICHETTA)}) returning id`).split('\n')[0];
  righe.forEach((r, i) => psqlAdmin(`insert into public.fatture_righe (fattura_id, ordine_riga, descrizione, quantita, prezzo_unitario, origine)
    values (${q(id)}, ${i + 1}, ${q(r[0])}, 1, ${r[1]}, ${q(r[2])})`));
  psqlAdmin(`select set_config('request.jwt.claims', ${q(JSON.stringify({ sub: seg.id, role: 'authenticated', email: seg.email }))}, false);
    set role authenticated;
    select public.emetti_fattura(${q(id)}, current_date, 'Bonifico', jsonb_build_array(jsonb_build_object('data_scadenza', current_date + 30, 'importo', (select totale from public.fatture where id = ${q(id)}))))`);
  return id;
}
const rata = f => psql(`select id from public.fatture_scadenze where fattura_id = ${q(f)} order by numero_rata limit 1`);
const statoFattura = f => psql(`select f.stato || '|' || f.stato_pagamento || '|' || coalesce(f.data_pagamento::text, '-') || '|' ||
    (select string_agg(s.stato || ':' || coalesce(s.importo_pagato::text, '-'), ',' order by s.numero_rata) from public.fatture_scadenze s where s.fattura_id = f.id) || '|' ||
    (select coalesce(string_agg(p.importo::text || ':' || (p.annullato_il is not null)::text, ',' order by p.registrato_il), '-') from public.fatture_pagamenti p where p.fattura_id = f.id)
  from public.fatture f where f.id = ${q(f)}`).replace(/\d{4}-\d{2}-\d{2}/g, 'DATA');
const nettoF = f => SENZA_SQL ? '0' : psql(`select coalesce(sum(importo), 0) from public.provvigioni where fattura_id = ${q(f)}`);

async function apriFatturaUI(s, id) {
  await s.page.evaluate(id => apriFattura(id), id);
  await attendiQuiete(s.stato, 1500);
  return s.page.evaluate(() => ({ prov: ge('mfat-provvigioni') ? ge('mfat-provvigioni').innerText : null, box: ge('mfat-emessa') ? ge('mfat-emessa').innerText : '' }));
}
async function pagaUI(s, f, importo) {
  await s.page.evaluate(id => apriPagamentoFattura(id), rata(f));
  await attendiQuiete(s.stato, 800);
  await s.page.evaluate(imp => { if (imp) ge('mpg-importo').value = imp; ge('mpg-conferma').checked = true; aggiornaPagamentoFattura(); }, importo || null);
  await s.page.evaluate(() => salvaPagamentoFattura());
  await attendiQuiete(s.stato, 1800);
}
async function annullaUI(s, pag) {
  await s.page.evaluate(id => apriAnnullaPagamento(id), pag);
  await s.page.evaluate(() => { ge('map-motivo').value = 'Incasso registrato per errore (prova F16.45)'; ge('map-salva').disabled = false; });
  await s.page.evaluate(() => salvaAnnullaPagamento());
  await attendiQuiete(s.stato, 1800);
}

(async () => {
  fs.mkdirSync(path.join(CARTELLA_OUT, 'download'), { recursive: true });
  const fallimenti = [], righe = [];
  const KO = m => fallimenti.push(m);
  const con123 = psql("select count(*) from pg_class where oid = to_regclass('public.provvigioni')") === '1';
  if (SENZA_SQL && con123) fermati('PROVVIGIONI_SENZA_SQL=1 ma sql/123 è eseguito: prima il ROLLBACK');
  if (!SENZA_SQL && !con123) fermati('sql/123 non eseguito nel database di prova (o PROVVIGIONI_SENZA_SQL=1)');

  const srv = await avviaSito();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const utenti = await rest('/utenti?select=id,email,nome,cognome,ruolo,attivo,capo_rappresentanti&attivo=eq.true&order=id', tokenServizio());
  BACK.perEmail = {}; BACK.perId = {};
  utenti.forEach(u => { BACK.perEmail[String(u.email).toLowerCase()] = u; BACK.perId[u.id] = u; });
  const primo = r => utenti.filter(u => u.ruolo === r && !u.capo_rappresentanti).sort((x, y) => String(x.nome).localeCompare(String(y.nome)))[0];
  const tit = primo('titolare'), rap = primo('rappresentante'), seg = primo('segreteria'), cont = primo('contabile'), tec = primo('tecnico');
  if (!tit || !rap || !seg || !cont || !tec) fermati('servono titolare, rappresentante, segreteria, contabile e tecnico attivi');
  const cli = psql(`insert into public.clienti (ragione_sociale, rappresentante_id, citta, provincia, piva) values ('PROVA F16.45 cliente agente ${SUFFISSO}', ${q(rap.id)}, 'Pisa', 'PI', '0${SUFFISSO}0001') returning id`).split('\n')[0];
  const RIGHE = [['Controlli periodici estintori del contratto (prova F16.45)', 800, 'contratto'], ['Diritto di uscita (12 km dalla base)', 200, 'manuale']];
  const f1 = creaFattura(cli, seg, RIGHE);
  const f2 = creaFattura(cli, seg, RIGHE);
  const meseOggi = psql("select to_char(current_date, 'YYYY-MM-01')");
  const stati = [];

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 240000, args: ['--no-first-run', '--disable-features=Translate'] });
  const sessioni = [];
  // già oggi: js/52 controlla se c'è la nota di credito parziale chiamandola su una fattura inesistente
  const giaOggi = x => (x.dove === '/progetti_tecnici_allegati' && /uuid: "null"/.test(String(x.msg)))
    || (x.dove === '/rpc/emetti_nota_credito_parziale' && /Fattura non trovata/.test(String(x.msg)));
  const rifiutiAttesi = x => giaOggi(x) || /42501|403/.test(String(x.status)) || /42501/.test(String(x.msg));
  try {
    // ── 1. titolare: incasso del totale e annullamento ───────────────────
    const t = await apriSito(browser, url); sessioni.push(t); contaRpc(t);
    await login(t, tit);
    const pronto = await t.page.evaluate(() => provvigioniPronte());
    if (pronto !== !SENZA_SQL) KO('1: provvigioniPronte() = ' + pronto);
    let fa = await apriFatturaUI(t, f1);
    if (SENZA_SQL) {
      if (fa.prov !== null) KO('1: senza sql/123 riquadro nella fattura');
      else righe.push('1. titolare senza sql/123: fattura come prima (nessun riquadro della provvigione)');
    } else if (!fa.prov || !/Provvigione piena 80,00/.test(norm(fa.prov)) || !/diritto di uscita: niente provvigione/.test(norm(fa.prov)) || !/Maturata con gli incassi 0,00/.test(norm(fa.prov))) {
      KO('1: riquadro della fattura prima dell\'incasso: ' + norm(fa.prov));
    } else righe.push('1. titolare, fattura 1.000 € + IVA: "' + norm(fa.prov).slice(0, 220) + '"');
    await pagaUI(t, f1);
    stati.push('pagata: ' + statoFattura(f1));
    if (statoFattura(f1).split('|')[1] !== 'pagata') KO('1: incasso del totale non registrato: ' + statoFattura(f1));
    if (!SENZA_SQL) {
      const r = psql(`select count(*) || '|' || sum(importo) || '|' || bool_and(mese = ${q(meseOggi)} and maturata_il = current_date and descrizione not ilike '%uscita%' and aliquota = 10) from public.provvigioni where fattura_id = ${q(f1)}`);
      if (r !== '1|80.00|true') KO('1: provvigione dopo l\'incasso: ' + r);
      else righe.push('   «💶 Registra pagamento» di 1.220,00 €: provvigione 80,00 € nel mese dell\'incasso (' + meseOggi.slice(0, 7) + '), niente sul diritto di uscita');
      fa = await apriFatturaUI(t, f1);
      if (!/Maturata con gli incassi 80,00/.test(norm(fa.prov))) KO('1: riquadro dopo l\'incasso: ' + norm(fa.prov));
      await t.page.screenshot({ path: path.join(CARTELLA_OUT, '1-titolare-fattura.png'), fullPage: true });
    } else await apriFatturaUI(t, f1);
    const pag1 = psql(`select id from public.fatture_pagamenti where fattura_id = ${q(f1)} and annullato_il is null`);
    await annullaUI(t, pag1);
    stati.push('annullato: ' + statoFattura(f1));
    if (psql(`select annullato_il is not null from public.fatture_pagamenti where id = ${q(pag1)}`) !== 't') KO('1: annullamento non registrato');
    if (!SENZA_SQL) {
      const r = psql(`select count(*) || '|' || sum(importo) || '|' || count(*) filter (where tipo = 'storno' and importo = -80) || '|' || count(*) filter (where tipo = 'maturazione' and stornata_il is not null) from public.provvigioni where fattura_id = ${q(f1)}`);
      if (r !== '2|0.00|1|1') KO('1: storno dopo l\'annullamento: ' + r);
      else righe.push('   «↩ Annulla» l\'incasso: riga di storno −80,00 €, la maturazione resta con «stornata il», netto 0');
    }
    await t.page.evaluate(() => gotoPage('fatture'));
    await attendiQuiete(t.stato, 2000);
    const fb = await t.page.evaluate(() => ge('fat-provvigioni-box') ? ge('fat-provvigioni-box').innerText : null);
    if (SENZA_SQL) { if (fb !== null) KO('1: senza sql/123 riquadro nella pagina Fatture'); else righe.push('   pagina Fatture come prima'); }
    else if (!fb || !/Provvigioni dei venditori/.test(fb)) KO('1: riquadro della pagina Fatture: ' + fb);
    else righe.push('   pagina Fatture «🤝 Provvigioni dei venditori»: "' + norm(fb).slice(0, 200) + '"');
    if (t.stato.erroriJs.length) KO('errori JavaScript del titolare (1): ' + t.stato.erroriJs.join(' | '));
    if (t.stato.rete.filter(x => !giaOggi(x)).length) KO('richieste in errore del titolare (1): ' + JSON.stringify(t.stato.rete.filter(x => !giaOggi(x)).slice(0, 5)));
    if (SENZA_SQL && t.stato.rpcNuove) KO('1: senza sql/123 richieste alle RPC nuove: ' + t.stato.rpcNuove);
    await chiudi(t);

    // ── 2. segreteria: incasso parziale, ruolo non ammesso ────────────────
    const g = await apriSito(browser, url); sessioni.push(g); contaRpc(g);
    await login(g, seg);
    fa = await apriFatturaUI(g, f2);
    if (fa.prov !== null) KO('2: riquadro della provvigione alla segreteria');
    await pagaUI(g, f2, '610,00');
    stati.push('parziale: ' + statoFattura(f2));
    if (statoFattura(f2).split('|')[1] !== 'parzialmente_pagata') KO('2: incasso parziale non registrato: ' + statoFattura(f2));
    if (!SENZA_SQL) {
      if (nettoF(f2) !== '40.00') KO('2: provvigione dell\'incasso parziale: ' + nettoF(f2));
      else righe.push('2. segreteria registra 610,00 € di 1.220,00 €: provvigione 40,00 € (in proporzione, scelta dichiarata); nessun riquadro per lei');
      const cons = await g.page.evaluate(async f => {
        const a = await db.rpc('provvigioni_prospetto', { p_mese: null });
        const b = await db.rpc('provvigioni_fattura', { p_fattura: f });
        const c = await db.from('provvigioni').select('id');
        const d = await db.rpc('storna_provvigioni_perdita', { p_fattura: f, p_motivo: 'prova segreteria' });
        return { prospetto: a.error ? a.error.code : 'letto', fattura: b.error ? b.error.code : 'letto', tabella: c.error ? c.error.code : (c.data || []).length + ' righe', perdita: d.error ? d.error.code : 'fatto' };
      }, f2);
      if (cons.prospetto !== '42501' || cons.fattura !== '42501' || cons.tabella !== '0 righe' || cons.perdita !== '42501') KO('2: console della segreteria: ' + JSON.stringify(cons));
      else righe.push('   console della segreteria: prospetto ' + cons.prospetto + ', fattura ' + cons.fattura + ', tabella ' + cons.tabella + ', perdita ' + cons.perdita);
    } else righe.push('2. segreteria senza sql/123: incasso parziale di 610,00 € registrato come prima');
    await g.page.evaluate(() => gotoPage('fatture'));
    await attendiQuiete(g.stato, 1500);
    if (await g.page.evaluate(() => !!ge('fat-provvigioni-box'))) KO('2: riquadro della pagina Fatture alla segreteria');
    if (g.stato.erroriJs.length) KO('errori JavaScript della segreteria: ' + g.stato.erroriJs.join(' | '));
    const reteG = g.stato.rete.filter(x => !rifiutiAttesi(x));
    if (reteG.length) KO('richieste in errore della segreteria: ' + JSON.stringify(reteG.slice(0, 5)));
    if (SENZA_SQL && g.stato.rpcNuove) KO('2: senza sql/123 richieste alle RPC nuove');
    await chiudi(g);

    // ── 3. titolare: fattura dell'agente, pagata, perdita ─────────────────
    if (!SENZA_SQL) {
      const t2 = await apriSito(browser, url); sessioni.push(t2);
      await login(t2, tit);
      await t2.page.evaluate(() => gotoPage('fatture'));
      await attendiQuiete(t2.stato, 2000);
      const i = await t2.page.evaluate(id => (PROVV.prospetto.venditori || []).findIndex(v => v.venditore_id === id), rap.id);
      if (i === -1) KO('3: venditore non nel prospetto');
      else {
        const testo = await t2.page.evaluate(() => ge('fat-provvigioni-box').innerText);
        const netto = psql(`select sum(importo) from public.provvigioni where venditore_id = ${q(rap.id)} and mese = ${q(meseOggi)}`);
        righe.push('3. titolare, prospetto del mese: netto di ' + rap.nome + ' = ' + netto + ' € (dal database)');
        await t2.page.evaluate(i => apriFatturaAgente(i), i);
        await t2.page.evaluate(() => { ge('pva-numero').value = '7/2026 prova'; ge('pva-importo').value = '40'; aggiornaScadenzaAgente(); });
        const entro = await t2.page.evaluate(() => ge('pva-entro').innerText);
        await t2.page.screenshot({ path: path.join(CARTELLA_OUT, '3-titolare-fattura-agente.png') });
        await t2.page.evaluate(() => salvaFatturaAgente());
        await attendiQuiete(t2.stato, 1500);
        const l = psql(`select (pagare_entro = current_date + 30) || '|' || (select tipo || ':' || stato from public.avvisi a where a.id = l.avviso_id) from public.provvigioni_liquidazioni l where venditore_id = ${q(rap.id)} and mese = ${q(meseOggi)}`);
        if (l !== 'true|provvigioni_da_pagare:aperto') KO('3: fattura dell\'agente: ' + l + ' / ' + entro);
        else righe.push('   «🧾 Fattura dell\'agente»: "' + norm(entro) + '", promemoria al titolare aperto');
        await t2.page.screenshot({ path: path.join(CARTELLA_OUT, '3-titolare-prospetto.png'), fullPage: true });
        const i2 = await t2.page.evaluate(id => (PROVV.prospetto.venditori || []).findIndex(v => v.venditore_id === id), rap.id);
        await t2.page.evaluate(i => apriProvvigioniPagate(i), i2);
        await t2.page.evaluate(() => salvaProvvigioniPagate());
        await attendiQuiete(t2.stato, 1500);
        const p = psql(`select (pagata_il = current_date) || '|' || (select stato from public.avvisi a where a.id = l.avviso_id) from public.provvigioni_liquidazioni l where venditore_id = ${q(rap.id)} and mese = ${q(meseOggi)}`);
        if (p !== 'true|fatto') KO('3: segna pagata: ' + p);
        else righe.push('   «✅ Segna pagata»: pagata oggi, promemoria chiuso (nessun pagamento fatto dal gestionale)');
        if (!/Pagata il/.test(await t2.page.evaluate(() => ge('fat-provvigioni-box').innerText))) KO('3: prospetto senza "Pagata il"');
      }
      await apriFatturaUI(t2, f2);
      t2.stato.rispostaPrompt = 'Cliente fallito (prova F16.45)';
      await t2.page.evaluate(() => passaProvvigioniPerdita());
      await attendiQuiete(t2.stato, 1800);
      const pe = psql(`select coalesce(sum(importo), 0) || '|' || count(*) filter (where origine_storno = 'perdita') from public.provvigioni where fattura_id = ${q(f2)}`);
      if (pe !== '0.00|1') KO('3: passa a perdita: ' + pe);
      else righe.push('   fattura passata a perdita con il motivo: storno −40,00 €, netto della fattura 0 (le righe restano)');
      if (statoFattura(f2) !== stati[2].replace('parziale: ', '')) KO('3: la perdita ha cambiato la fattura: ' + statoFattura(f2));
      if (t2.stato.erroriJs.length) KO('errori JavaScript del titolare (3): ' + t2.stato.erroriJs.join(' | '));
      if (t2.stato.rete.filter(x => !giaOggi(x)).length) KO('richieste in errore del titolare (3): ' + JSON.stringify(t2.stato.rete.filter(x => !giaOggi(x)).slice(0, 5)));
      await chiudi(t2);
    }

    // ── 4. rappresentante a 390 px ───────────────────────────────────────
    const r = await apriSito(browser, url); sessioni.push(r); contaRpc(r);
    await r.page.setViewport({ width: 390, height: 844 });
    await login(r, rap);
    await attendiQuiete(r.stato, 2500);
    const sez = await r.page.evaluate(() => ge('rap-provvigioni-box') ? ge('rap-provvigioni-box').innerText : null);
    if (SENZA_SQL) {
      if (sez !== null) KO('4: senza sql/123 sezione delle provvigioni'); else righe.push('4. rappresentante senza sql/123: dashboard come prima');
    } else {
      if (!sez || /costo|pavimento|margine/i.test(sez)) KO('4: sezione del rappresentante: ' + sez);
      else righe.push('4. rappresentante (390 px), «💶 Le mie provvigioni»: "' + norm(sez).slice(0, 200) + '"');
      await r.page.evaluate(() => { const d = document.querySelector('#rap-provvigioni-box details'); if (d) d.open = true; });
      const dett = await r.page.evaluate(() => ge('rap-provvigioni-box').innerText);
      if (!/80,00/.test(norm(dett)) || !/-80,00|−80,00/.test(norm(dett))) KO('4: righe del rappresentante senza maturazione e storno: ' + norm(dett).slice(0, 400));
      const largo = await r.page.evaluate(() => { const b = ge('rap-provvigioni-box'); return b.scrollWidth <= b.clientWidth + 2; });
      if (!largo) KO('4: la sezione esce dallo schermo a 390 px');
      await r.page.evaluate(() => ge('rap-provvigioni-box').scrollIntoView());
      await r.page.screenshot({ path: path.join(CARTELLA_OUT, '4-rappresentante-390.png') });
      const cons = await r.page.evaluate(async (f, me) => {
        const a = await db.rpc('provvigioni_prospetto', { p_mese: null });
        const b = await db.rpc('registra_fattura_agente', { p_venditore: me, p_mese: new Date().toISOString().slice(0, 8) + '01', p_numero: 'X', p_data: new Date().toISOString().slice(0, 10), p_importo: 1, p_note: null });
        const c = await db.rpc('storna_provvigioni_perdita', { p_fattura: f, p_motivo: 'prova rappresentante' });
        const d = await db.from('provvigioni').delete().neq('id', '00000000-0000-0000-0000-000000000000').select('id');
        return { venditori: a.error ? a.error.code : (a.data.venditori || []).map(v => v.venditore_id === me ? 'io' : 'altro').join(','), testo: a.error ? '' : JSON.stringify(a.data),
                 agente: b.error ? b.error.code : 'fatto', perdita: c.error ? c.error.code : 'fatto', cancella: d.error ? d.error.code : (d.data || []).length + ' cancellate' };
      }, f1, rap.id);
      if (cons.venditori !== 'io' || /costo|pavimento|margine/i.test(cons.testo) || cons.agente !== '42501' || cons.perdita !== '42501' || !/42501|0 cancellate/.test(cons.cancella)) KO('4: console del rappresentante: ' + JSON.stringify(Object.assign({}, cons, { testo: cons.testo.slice(0, 200) })));
      else righe.push('   console: prospetto solo suo, senza costi; fattura dell\'agente ' + cons.agente + ', perdita ' + cons.perdita + ', cancellazione ' + cons.cancella);
    }
    if (r.stato.erroriJs.length) KO('errori JavaScript del rappresentante: ' + r.stato.erroriJs.join(' | '));
    const reteR = r.stato.rete.filter(x => !rifiutiAttesi(x));
    if (reteR.length) KO('richieste in errore del rappresentante: ' + JSON.stringify(reteR.slice(0, 5)));
    if (SENZA_SQL && r.stato.rpcNuove) KO('4: senza sql/123 richieste alle RPC nuove');
    await chiudi(r);

    // ── 5. contabile e tecnico dal database ──────────────────────────────
    if (!SENZA_SQL) {
      const ck = await rest('/rpc/provvigioni_prospetto', tokenDi(cont), { metodo: 'POST', corpo: {} }).then(() => 'letto').catch(e => e.message);
      const tk = await rest('/rpc/provvigioni_prospetto', tokenDi(tec), { metodo: 'POST', corpo: {} }).then(() => 'letto').catch(e => e.message);
      const ct = await rest('/provvigioni?select=id', tokenDi(cont)).then(x => x.length + ' righe').catch(e => e.message);
      if (!/42501|403/.test(ck) || !/42501|403/.test(tk) || ct !== '0 righe') KO('5: contabile/tecnico: ' + ck + ' / ' + tk + ' / ' + ct);
      else righe.push('5. contabile e tecnico dal database: ' + ck.slice(0, 90) + '; tabella al contabile: ' + ct);
    }
    righe.push('Stati di fattura e rate (uguali con e senza sql/123): ' + stati.join(' ; '));
    const attesi = ['pagata: emessa|pagata|DATA|pagata:1220.00|1220.00:false', 'annullato: emessa|da_pagare|-|aperta:-|1220.00:true', 'parziale: emessa|parzialmente_pagata|-|aperta:610.00|610.00:false'];
    if (JSON.stringify(stati) !== JSON.stringify(attesi)) KO('stati di fattura e rate diversi da quelli di sempre: ' + JSON.stringify(stati));
  } catch (e) {
    KO('eccezione: ' + (e.stack || e.message));
  } finally {
    for (const s of sessioni) await chiudi(s);
    await browser.close();
    srv.close();
    try {
      const fatture = `select id from public.fatture where cliente_id = ${q(cli)}`;
      if (con123) {
        psqlAdmin(`delete from public.provvigioni where fattura_id in (${fatture})`);
        psqlAdmin(`delete from public.avvisi where tipo in ('provvigioni_da_pagare', 'provvigioni_errore') and rif_id in (select id::text from public.provvigioni_liquidazioni where venditore_id = ${q(rap.id)} and mese = ${q(meseOggi)} and fattura_agente_numero like '%prova%')`);
        psqlAdmin(`delete from public.provvigioni_liquidazioni where venditore_id = ${q(rap.id)} and mese = ${q(meseOggi)} and fattura_agente_numero like '%prova%'`);
      }
      psqlAdmin(`set session_replication_role = replica; delete from public.fatture_pagamenti where fattura_id in (${fatture}); delete from public.fatture where cliente_id = ${q(cli)}; delete from public.clienti where id = ${q(cli)}`);
    } catch (e) { KO('pulizia: ' + e.message); }
  }
  console.log(righe.join('\n'));
  if (fallimenti.length) { console.log('\nFALLITO:\n- ' + fallimenti.join('\n- ')); process.exit(1); }
  console.log('\nTUTTO OK' + (SENZA_SQL ? ' (senza sql/123)' : ' (con sql/123)'));
  process.exit(0);
})();
