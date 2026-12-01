// ── F15.11 — App installabile offline con coda di invio ─────────────
// Nessun SQL: le righe nascono con l'id generato dal telefono
// (crypto.randomUUID), così rimandarle è un "upsert" e non crea doppioni.
//
// Cosa fa:
//  - registra il service worker sw.js?v=<versione> (la versione è il
//    numero ?v= che pubblica.sh mette agli script di index.html): cache
//    dell'app con il nome della versione e librerie CDN (sw.js; i dati già
//    visti da F15.12 sono qui, cifrati in IndexedDB). Chiamato da js/19 all'avvio per tutti i ruoli; la stessa
//    registrazione serve alle notifiche di js/59 (stesso file, stesso
//    indirizzo: registraServiceWorker di js/01 usa indirizzoServiceWorker).
//  - apre il gestionale anche senza rete: all'accesso la riga dell'utente
//    si tiene sul telefono (localStorage "toli_offline_utente", solo chi
//    ha fatto il login, tolta con "Esci"); senza rete js/19 chiama
//    avvioSenzaRete e boot parte da lì. "Esci" svuota anche i dati letti.
//  - CODA DI INVIO in IndexedDB ("toli-coda-offline", archivio "invii"):
//    * file della scheda di rilievo del motore (📷 Foto e video, 📜 fonte
//      del dato; caricaFileNelProgetto di js/56 avvolta, solo cartelle
//      CARTELLE_IN_CODA): id del file del progetto e percorso nello storage
//      generati sul telefono; il file resta nel telefono (ArrayBuffer);
//    * schede di rilievo (salvaRigaSchedaRilievo di js/18 avvolta): id della
//      scheda generato sul telefono per le schede nuove, quello di sempre
//      per le salvate; risalvare la stessa scheda senza rete sostituisce la
//      riga in coda (nessun doppione nemmeno nel telefono).
//    Si invia da sola quando torna la rete (evento online, ogni 45 s, al
//    rientro nell'app, dopo l'accesso), in ordine (prima i file, poi la
//    scheda che li usa), un telefono e una scheda del browser alla volta
//    (navigator.locks). Invio = upsert per id: un file già nello storage
//    (409) o una riga già presente (23505 con lo stesso id) contano come
//    inviati. Errori del database = riga "⚠️ non inviata" con il motivo,
//    "↻ Riprova" e "🗑️ Togli"; errori di rete = si riprova più tardi.
//  - "Non ancora inviato" visibile: pulsante 📤 N nel menu (📴 senza rete),
//    finestra m-coda-offline con l'elenco, 📤 sul tab della scheda e riga
//    in cima alla scheda di rilievo, barra "Senza rete".
//  - iPhone senza app installata: avviso "Installa l'app" (Safari cancella
//    i dati delle pagine non installate dopo 7 giorni senza uso).
//  - F15.12 (in fondo al file): LETTURE SUL TELEFONO cifrate (AES-GCM,
//    chiave legata alla sessione) e valide 7 giorni, ATTESTATI sul telefono
//    con le aperture registrate, POSIZIONI P-xx in coda.
// Non in coda (senza rete restano come prima, con un messaggio chiaro):
// foto delle posizioni (js/66), file della finestra del progetto e
// della verifica tecnica (js/17), invio del progetto, preventivi e ogni
// altra pagina. La coda è pronta per altri tipi: registraTipoCodaOffline.
// Con "Entra come" la coda è spenta (si salverebbe come un altro).

const CODA = {
  db: null, invio: null, contatore: 0, tipi: {}, ultimo: [], avvioSenzaRete: false,
  ultimoSalvataggioInCoda: false, toastFile: null, fileNelGiro: 0, timer: null
};
const CODA_NOME_DB = 'toli-coda-offline';
const CODA_ARCHIVIO = 'invii';
const CHIAVE_UTENTE_OFFLINE = 'toli_offline_utente';
const CHIAVE_INSTALLA_OFFLINE = 'toli_installa_offline_';   // + utente: avviso chiuso il (ms)
const CACHE_DATI_OFFLINE = 'toli-dati';
const CARTELLE_IN_CODA = ['foto_video', 'fonti'];
const CODA_RIPROVA_MS = 45000;

// ── Versione del sito e service worker ──────────────────────────────
function versioneSito() {
  const s = document.querySelector('script[src*="js/19-init.js"]');
  const m = s && /[?&]v=([0-9]+)/.exec(s.getAttribute('src') || '');
  return m ? m[1] : '';
}
function indirizzoServiceWorker() {
  const v = versioneSito();
  return 'sw.js' + (v ? '?v=' + v : '');
}
// Da js/19 all'avvio (non nel portale clienti). Sul Mac (localhost,
// 127.0.0.1: prove e smoke test) solo con localStorage toli_sw_locale = 1:
// il service worker manderebbe le richieste di Supabase alla rete senza
// passare dalle deviazioni verso il database di prova dei test.
function registraServiceWorkerApp() {
  try { if (typeof PORTALE_TOKEN !== 'undefined' && PORTALE_TOKEN) return Promise.resolve(null); } catch (e) { /* niente */ }
  let locale = false;
  try { locale = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && localStorage.getItem('toli_sw_locale') !== '1'; } catch (e) { locale = false; }
  if (locale) return Promise.resolve(null);
  if (typeof registraServiceWorker !== 'function') return Promise.resolve(null);
  return registraServiceWorker();
}

// ── Rete ────────────────────────────────────────────────────────────
function senzaRete() { return navigator.onLine === false; }
function erroreDiRete(e) {
  if (!e) return false;
  if (senzaRete()) return true;
  const m = String((e && (e.message || e.details)) || e || '');
  return /Failed to fetch|Load failed|NetworkError|Network request failed|network error|fetch failed|ERR_INTERNET|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION|The network connection was lost|Internet connection appears to be offline/i.test(m);
}
function erroreDiAccesso(e) {
  if (!e) return false;
  return ['PGRST301', 'PGRST302', 'PGRST303'].includes(e.code) || String(e.status || e.statusCode || '') === '401' ||
    /JWT expired|invalid JWT|not authenticated|Invalid Refresh Token/i.test(String(e.message || ''));
}
function nuovoIdCoda() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
  const b = new Uint8Array(16);
  window.crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b).map(function(x) { return x.toString(16).padStart(2, '0'); }).join('');
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
}
function utenteCoda() {
  try { return (typeof ME_REALE !== 'undefined' && ME_REALE) ? ME_REALE : null; } catch (e) { return null; }
}
function codaOfflineAmmessa() {
  let come = null;
  try { come = typeof ENTRA_COME !== 'undefined' ? ENTRA_COME : null; } catch (e) { come = null; }
  return !!(utenteCoda() && !come && 'indexedDB' in window);
}

// ── IndexedDB ───────────────────────────────────────────────────────
function apriDbCoda() {
  if (CODA.db) return CODA.db;
  CODA.db = new Promise(function(ok, ko) {
    if (!('indexedDB' in window)) { ko(new Error('Questo browser non tiene i dati senza rete')); return; }
    const r = indexedDB.open(CODA_NOME_DB, 1);
    r.onupgradeneeded = function() {
      const d = r.result;
      if (!d.objectStoreNames.contains(CODA_ARCHIVIO)) d.createObjectStore(CODA_ARCHIVIO, { keyPath: 'id' });
    };
    r.onsuccess = function() { ok(r.result); };
    r.onerror = function() { ko(r.error); };
  });
  CODA.db.catch(function() { CODA.db = null; });
  return CODA.db;
}
async function operazioneCoda(modo, fn) {
  const d = await apriDbCoda();
  return new Promise(function(ok, ko) {
    const t = d.transaction(CODA_ARCHIVIO, modo);
    let esito;
    const req = fn(t.objectStore(CODA_ARCHIVIO));
    if (req) req.onsuccess = function() { esito = req.result; };
    t.oncomplete = function() { ok(esito); };
    t.onerror = function() { ko(t.error || (req && req.error)); };
    t.onabort = function() { ko(t.error || new Error('Salvataggio sul telefono annullato')); };
  });
}
async function codaTutti() {
  try { return (await operazioneCoda('readonly', function(s) { return s.getAll(); })) || []; } catch (e) { return []; }
}
function codaPrendi(id) { return operazioneCoda('readonly', function(s) { return s.get(id); }); }
function codaMetti(voce) { return operazioneCoda('readwrite', function(s) { return s.put(voce); }); }
function codaTogli(id) { return operazioneCoda('readwrite', function(s) { return s.delete(id); }); }
function ordineCoda() { CODA.contatore = (CODA.contatore + 1) % 1000; return Date.now() * 1000 + CODA.contatore; }
async function codaMie() {
  const u = utenteCoda();
  if (!u) return [];
  return (await codaTutti()).filter(function(x) { return x.utente_id === u.id; })
    .sort(function(a, b) { return a.ordine - b.ordine; });
}
function testoErroreCoda(e) {
  if (e && e.name === 'QuotaExceededError') return 'Spazio sul telefono finito: libera spazio o invia prima quello che è in attesa';
  return (e && e.message) || String(e || 'errore sconosciuto');
}

// Altri moduli (buono di lavoro, giornale...) possono aggiungere i loro tipi:
// registraTipoCodaOffline('tipo', { invia: async (voce) => {...}, icona, titolo: (voce) => '...' })
function registraTipoCodaOffline(tipo, def) { CODA.tipi[tipo] = def; }

// ── Utente e sessione sul telefono ──────────────────────────────────
function salvaUtenteOffline(ud) {
  try { if (ud && ud.id) localStorage.setItem(CHIAVE_UTENTE_OFFLINE, JSON.stringify(ud)); } catch (e) { /* spazio pieno: niente avvio senza rete */ }
}
function utenteOfflineSalvato() {
  try { const u = JSON.parse(localStorage.getItem(CHIAVE_UTENTE_OFFLINE) || 'null'); return u && u.id ? u : null; } catch (e) { return null; }
}
function chiaveSessioneAuth() {
  try { if (db && db.auth && db.auth.storageKey) return db.auth.storageKey; } catch (e) { /* niente */ }
  return 'sb-' + new URL(SU).hostname.split('.')[0] + '-auth-token';
}
// Utente di Supabase Auth salvato dal client (anche con il token scaduto)
function utenteAuthLocale() {
  try {
    const s = JSON.parse(localStorage.getItem(chiaveSessioneAuth()) || 'null');
    const u = s && (s.user || (s.currentSession && s.currentSession.user));
    return u && u.id ? u : null;
  } catch (e) { return null; }
}
async function svuotaCacheDatiOffline() {
  try { if ('caches' in window) await caches.delete(CACHE_DATI_OFFLINE); } catch (e) { /* niente */ }
  // F15.12: letture e attestati cifrati, chiave e registro delle aperture
  try { if (typeof svuotaLettureOffline === 'function') await svuotaLettureOffline(); } catch (e) { /* niente */ }
}
// Supabase raggiungibile? (risposta qualunque = sì; nessuna risposta = no)
async function supabaseRaggiungibile() {
  if (senzaRete()) return false;
  try {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const t = setTimeout(function() { if (ctl) ctl.abort(); }, 5000);
    await fetch(SU + '/auth/v1/health', { headers: { apikey: SK }, cache: 'no-store', signal: ctl ? ctl.signal : undefined });
    clearTimeout(t);
    return true;
  } catch (e) { return false; }
}

// Da js/19: sessione salvata ma la rete non risponde. idSessione = utente
// della sessione letta (vuoto se il token è scaduto e non si rinnova senza
// rete). Vero = gestionale aperto con l'utente salvato sul telefono.
async function avvioSenzaRete(idSessione) {
  const salvato = utenteOfflineSalvato();
  if (!salvato) return false;
  const auth = utenteAuthLocale();
  const id = idSessione || (auth && auth.id);
  if (!id || id !== salvato.id) return false;
  if (!idSessione && await supabaseRaggiungibile()) return false; // con la rete: si rientra
  CODA.avvioSenzaRete = true;
  try { await boot(salvato); } catch (e) { console.warn('Avvio senza rete:', e && e.message); }
  aggiornaBarraRete();
  return true;
}

// ── Avvolte: boot, Esci, getUser ────────────────────────────────────
if (typeof boot === 'function') {
  const bootSenzaCoda = boot;
  // eslint-disable-next-line no-global-assign
  boot = async function(ud) {
    const prima = utenteOfflineSalvato();
    // Un'altra persona su questo telefono: i dati in cache non sono suoi
    if (ud && ud.id && (!prima || prima.id !== ud.id)) await svuotaCacheDatiOffline();
    salvaUtenteOffline(ud);
    const avvio = bootSenzaCoda.apply(this, arguments);
    // Menu 📤 e barra "Senza rete" subito (ME_REALE è già messo), l'invio
    // solo a boot finito (con "Entra come" la coda resta spenta)
    try { preparaInterfacciaCoda(); } catch (e) { console.warn('Coda offline:', e && e.message); }
    try {
      return await avvio;
    } finally {
      // Anche se un caricamento fallisce (senza rete): la coda deve partire
      try { avviaCodaOffline(); } catch (e) { console.warn('Coda offline:', e && e.message); }
    }
  };
}

if (typeof doLogout === 'function') {
  const doLogoutSenzaCoda = doLogout;
  // eslint-disable-next-line no-global-assign
  doLogout = async function() {
    const n = (await codaMie()).length;
    if (n && !confirm('Ci sono ' + n + (n === 1 ? ' cosa salvata' : ' cose salvate') + ' sul telefono e non ancora inviate.\n\n' +
      'Se esci restano su questo telefono e partono quando rientri tu con la rete. Uscire lo stesso?')) return;
    // Senza rete l'uscita "vera" non arriva al server: si esce da questo telefono
    if (senzaRete() || !(await supabaseRaggiungibile())) {
      try { await db.auth.signOut({ scope: 'local' }); } catch (e) { /* niente */ }
    }
    try { localStorage.removeItem(CHIAVE_UTENTE_OFFLINE); } catch (e) { /* niente */ }
    await svuotaCacheDatiOffline();
    return doLogoutSenzaCoda.apply(this, arguments);
  };
}

// Senza rete supabase-js riprova ogni lettura 3 volte (circa 7 secondi)
// prima di dire che non va: in modalità aereo è inutile, si spegne finché
// la rete non torna (db.rest.retry: undefined = come sempre).
function aggiornaRitentativiDatabase() {
  try { if (typeof db !== 'undefined' && db && db.rest) db.rest.retry = senzaRete() ? false : undefined; } catch (e) { /* niente */ }
}
aggiornaRitentativiDatabase();
window.addEventListener('online', aggiornaRitentativiDatabase);
window.addEventListener('offline', aggiornaRitentativiDatabase);

// Senza rete (modalità aereo) getSession() con il token scaduto prova a
// rinnovarlo per 30 secondi prima di ogni lettura: si usa la sessione
// salvata così com'è (le letture arrivano subito al service worker, che
// risponde con i dati già visti). Con la rete si rinnova come sempre.
(function() {
  if (typeof db === 'undefined' || !db || !db.auth || typeof db.auth.getSession !== 'function') return;
  const getSessionConRete = db.auth.getSession.bind(db.auth);
  db.auth.getSession = async function() {
    if (senzaRete()) {
      try {
        const s = JSON.parse(localStorage.getItem(chiaveSessioneAuth()) || 'null');
        if (s && s.access_token && s.user && s.user.id) return { data: { session: s }, error: null };
      } catch (e) { /* si prova come sempre */ }
    }
    return getSessionConRete.apply(this, arguments);
  };
})();

// Senza rete getUser() (chiamata a /auth/v1/user) fallisce e i caricamenti
// dei file direbbero "Sessione scaduta": vale l'utente della sessione salvata,
// solo se è chi ha fatto l'accesso.
(function() {
  if (typeof db === 'undefined' || !db || !db.auth || typeof db.auth.getUser !== 'function') return;
  const getUserConRete = db.auth.getUser.bind(db.auth);
  db.auth.getUser = async function(jwt) {
    const locale = function() {
      const u = utenteAuthLocale(), me = utenteCoda();
      return u && me && u.id === me.id ? { data: { user: u }, error: null } : null;
    };
    if (!jwt && senzaRete()) { const x = locale(); if (x) return x; }
    const r = await getUserConRete(jwt);
    if (!jwt && r && r.error && erroreDiRete(r.error)) { const x = locale(); if (x) return x; }
    return r;
  };
})();

// ── File del progetto in coda ───────────────────────────────────────
function allegatoDaVoceCoda(voce) {
  return { id: voce.allegato_id, nome_file: voce.nome, storage_path: voce.percorso, mime_type: voce.tipo_mime, caricato_il: voce.creato_il, in_coda: true };
}

async function mettiFileInCoda(progettoId, uid, originale, opz) {
  if (typeof verificaFotoVideoDisponibile === 'function') { try { await verificaFotoVideoDisponibile(); } catch (e) { /* senza rete */ } }
  const prep = await preparaFileProgetto(originale);
  if (prep.errore) return { errore: prep.errore };
  const impronta = prep.impronta || (typeof improntaFileProgetto === 'function' ? await improntaFileProgetto(originale) : null);
  // La stessa foto già in attesa per questo progetto: come il doppione online
  if (impronta) {
    const gia = (await codaMie()).find(function(x) { return x.tipo === 'file_progetto' && x.progetto_id === progettoId && x.impronta === impronta; });
    if (gia) {
      return {
        doppione: allegatoDaVoceCoda(gia),
        errore: '«' + originale.name + '» è già tra i file in attesa di invio' + (gia.nome !== originale.name ? ' (come «' + gia.nome + '»)' : '') +
          ': la stessa foto non vale per due posizioni'
      };
    }
  }
  const id = nuovoIdCoda();
  const nome = (opz.prefisso || '') + String(prep.file.name || originale.name || 'file');
  const percorso = uid + '/' + progettoId + '/' + (opz.cartella ? opz.cartella + '/' : '') + id + '_' + nome.replace(/[^a-zA-Z0-9._-]/g, '_');
  const voce = {
    id: 'file:' + id, tipo: 'file_progetto', utente_id: utenteCoda().id, ordine: ordineCoda(),
    creato_il: new Date().toISOString(), stato: 'in_attesa', errore: '', tentativi: 0,
    progetto_id: progettoId, titolo_progetto: titoloProgettoCoda(progettoId), allegato_id: id, percorso: percorso, nome: nome,
    tipo_mime: prep.tipo, dimensione: prep.file.size, impronta: impronta || null, caricato_da: uid,
    cartella: opz.cartella || '', contenuto: await prep.file.arrayBuffer()
  };
  try { await codaMetti(voce); } catch (e) { return { errore: originale.name + ': non salvato sul telefono: ' + testoErroreCoda(e) }; }
  aggiornaBadgeCoda();
  avvisaFileInCoda();
  return { alleg: allegatoDaVoceCoda(voce), inCoda: true };
}

// Un solo messaggio per i file messi in coda insieme (dopo quello del modulo)
function avvisaFileInCoda() {
  CODA.fileNelGiro++;
  clearTimeout(CODA.toastFile);
  CODA.toastFile = setTimeout(function() {
    const n = CODA.fileNelGiro;
    CODA.fileNelGiro = 0;
    toast('📤 ' + (n === 1 ? '1 file resta' : n + ' file restano') + ' sul telefono (senza rete): ' +
      (n === 1 ? 'parte' : 'partono') + ' da solo quando torna la rete. Ricordati di salvare la scheda.', 'warn');
  }, 900);
}

function titoloProgettoCoda(progettoId) {
  try {
    if (typeof MOTORE_SCHEDE !== 'undefined' && MOTORE_SCHEDE.progetto && MOTORE_SCHEDE.progetto.id === progettoId) return MOTORE_SCHEDE.progetto.titolo || '';
  } catch (e) { /* niente */ }
  return '';
}

if (typeof caricaFileNelProgetto === 'function') {
  const caricaFileConRete = caricaFileNelProgetto;
  // eslint-disable-next-line no-global-assign
  caricaFileNelProgetto = async function(progettoId, uid, originale, opz) {
    opz = opz || {};
    const inCoda = codaOfflineAmmessa() && CARTELLE_IN_CODA.includes(opz.cartella) && typeof preparaFileProgetto === 'function';
    if (!inCoda) {
      if (senzaRete()) return { errore: (originale && originale.name ? originale.name + ': ' : '') + 'senza rete qui non si carica: riprova quando c’è campo (le foto e i file della scheda di rilievo invece restano sul telefono e partono da soli)' };
      return caricaFileConRete.apply(this, arguments);
    }
    if (!senzaRete()) {
      const r = await caricaFileConRete.apply(this, arguments);
      if (!(r && r.errore && !r.doppione && !r.alleg && erroreDiRete({ message: r.errore }))) return r;
    }
    return mettiFileInCoda(progettoId, uid, originale, opz);
  };
}

async function apriFileInCoda(allegatoId) {
  if (!allegatoId) return false;
  let voce = null;
  try { voce = await codaPrendi('file:' + allegatoId); } catch (e) { voce = null; }
  if (!voce || !voce.contenuto) return false;
  const url = URL.createObjectURL(new Blob([voce.contenuto], { type: voce.tipo_mime || 'application/octet-stream' }));
  window.open(url, '_blank', 'noopener');
  setTimeout(function() { URL.revokeObjectURL(url); }, 120000);
  return true;
}

if (typeof apriFileFotoVideoMotore === 'function') {
  const apriFotoVideoConRete = apriFileFotoVideoMotore;
  // eslint-disable-next-line no-global-assign
  apriFileFotoVideoMotore = async function(id, i) {
    const a = (voceFotoVideoMotore(id).allegati || [])[i];
    if (a && await apriFileInCoda(a.allegato_id)) return;
    return apriFotoVideoConRete.apply(this, arguments);
  };
}
if (typeof apriFileFonteMotore === 'function') {
  const apriFonteConRete = apriFileFonteMotore;
  // eslint-disable-next-line no-global-assign
  apriFileFonteMotore = async function(codice) {
    const voce = (typeof MOTORE_SCHEDE !== 'undefined' && MOTORE_SCHEDE.fonti || {})[codice];
    if (voce && await apriFileInCoda(voce.allegato_id)) return;
    return apriFonteConRete.apply(this, arguments);
  };
}

function fileGiaNelloStorage(e) {
  return !!e && (String(e.statusCode || e.status || '') === '409' || /already exists|Duplicate/i.test(String(e.message || '')));
}

async function inviaFileProgettoCoda(voce) {
  if (typeof verificaFotoVideoDisponibile === 'function') await verificaFotoVideoDisponibile();
  const file = new Blob([voce.contenuto], { type: voce.tipo_mime || 'application/octet-stream' });
  const up = await db.storage.from('progetti-tecnici').upload(voce.percorso, file, { contentType: voce.tipo_mime, upsert: false });
  if (up.error && !fileGiaNelloStorage(up.error)) throw up.error;
  const riga = {
    id: voce.allegato_id, progetto_id: voce.progetto_id, nome_file: voce.nome, storage_path: voce.percorso,
    mime_type: voce.tipo_mime, dimensione: voce.dimensione, caricato_da: voce.caricato_da
  };
  if (voce.impronta && typeof fotoVideoAttivi === 'function' && fotoVideoAttivi()) riga.impronta = voce.impronta;
  const ins = await db.from('progetti_tecnici_allegati').insert(riga);
  if (!ins.error) return;
  if (ins.error.code === '23505') {
    const { data } = await db.from('progetti_tecnici_allegati').select('id').eq('id', voce.allegato_id).maybeSingle();
    if (data) return; // già arrivato (rimandato dopo un invio a metà)
  }
  if (!erroreDiRete(ins.error) && !erroreDiAccesso(ins.error)) {
    // Rifiutato (es. stessa foto già nel progetto): il file nello storage non serve
    try { await db.storage.from('progetti-tecnici').remove([voce.percorso]); } catch (e) { /* niente */ }
  }
  throw ins.error;
}
registraTipoCodaOffline('file_progetto', {
  icona: function(v) { return /^video\//.test(v.tipo_mime || '') ? '🎥' : (/^image\//.test(v.tipo_mime || '') ? '📷' : '📎'); },
  titolo: function(v) {
    return (v.cartella === 'fonti' ? 'File della fonte del dato' : 'Foto o file della scheda') + ': «' + v.nome + '»' +
      (v.dimensione ? ' (' + (v.dimensione / 1048576).toFixed(1).replace('.', ',') + ' MB)' : '');
  },
  invia: inviaFileProgettoCoda
});

// ── Schede di rilievo in coda ───────────────────────────────────────
function chiaveSchedaCoda(riga) {
  return riga.id ? 'scheda:' + riga.id : 'scheda:' + riga.progetto_tecnico_id + ':' + riga.famiglia;
}

async function metteSchedaInCoda(rigaScheda, multipla, descrizione) {
  const voce = {
    id: chiaveSchedaCoda(rigaScheda), tipo: 'scheda_rilievo', utente_id: utenteCoda().id, ordine: ordineCoda(),
    creato_il: new Date().toISOString(), stato: 'in_attesa', errore: '', tentativi: 0,
    progetto_id: rigaScheda.progetto_tecnico_id, titolo_progetto: titoloProgettoCoda(rigaScheda.progetto_tecnico_id),
    famiglia: rigaScheda.famiglia, numero: rigaScheda.numero || 1, descrizione: descrizione || '',
    multipla: !!multipla, riga: JSON.parse(JSON.stringify(rigaScheda))
  };
  await codaMetti(voce);
}

// Salvataggio senza rete: stesse regole di salvaRigaSchedaRilievo (js/18),
// ma le righe vanno nella coda e nell'elenco in memoria (la scheda resta
// aperta con i dati appena scritti). giaControllata = arriva dopo un
// tentativo con la rete (controlli e bozze già fatti da js/18).
async function salvaSchedaRilievoInCoda(riga, giaControllata) {
  const s = schedaRilievoAperta;
  const multiple = typeof schedeMultipleAttive === 'function' && schedeMultipleAttive() && s && s.elenco && s.famiglia === riga.famiglia;
  try {
    if (!multiple) {
      // Senza sql/48 (in produzione dal 30/10: ramo solo per un database senza il 48): una scheda per tipo
      if (typeof schedeMultipleDisponibili === 'undefined' || schedeMultipleDisponibili !== false) {
        return { error: { message: 'senza rete la scheda non si salva: aprila una volta con la rete, poi si può compilare anche senza' }, salvate: 0 };
      }
      if (s && s.nomeOriginale && riga.dati && !riga.dati.nome_scheda) riga.dati.nome_scheda = s.nomeOriginale;
      if (s && s.famiglia === riga.famiglia && s.datiOriginali) riga.dati = conservaDatiFuoriModulo(riga.dati, s.datiOriginali);
      if (!giaControllata && typeof controlloSchedeRilievoPrimaDelSalvataggio === 'function') {
        const fermo = controlloSchedeRilievoPrimaDelSalvataggio([{ famiglia: riga.famiglia, dati: riga.dati, prima: (s && s.famiglia === riga.famiglia && s.datiOriginali) || {} }]);
        if (fermo) return { error: fermo, salvate: 0 };
      }
      await metteSchedaInCoda(Object.assign({}, riga), false, etichettaSchedaCoda(riga.famiglia, 1, ''));
      if (s && s.famiglia === riga.famiglia) s.datiOriginali = riga.dati;
      CODA.ultimoSalvataggioInCoda = true;
      aggiornaBadgeCoda();
      return { error: null, salvate: 1, inCoda: true };
    }

    if (!giaControllata) {
      s.bozze[s.numero] = {
        dati: riga.dati,
        nome: String(v('rsm-nome') || '').trim(),
        nuova: !rigaSalvataSchedaRilievo(s.numero)
      };
      const numeriCtl = Object.keys(s.bozze).map(Number);
      if (typeof controlloSchedeRilievoPrimaDelSalvataggio === 'function') {
        const fermo = controlloSchedeRilievoPrimaDelSalvataggio(numeriCtl.map(function(numero) {
          const prima = rigaSalvataSchedaRilievo(numero);
          return {
            famiglia: riga.famiglia, numero: numero,
            dati: conservaDatiFuoriModulo(s.bozze[numero].dati, prima && prima.dati),
            prima: (prima && prima.dati) || {}
          };
        }));
        if (fermo) { s.modificata = true; return { error: fermo, salvate: 0 }; }
      }
    }
    s.modificata = false;

    const numeri = Object.keys(s.bozze).map(Number).sort(function(a, b) { return a - b; });
    let salvate = 0;
    for (const numero of numeri) {
      const bozza = s.bozze[numero];
      const prima = rigaSalvataSchedaRilievo(numero);
      const dati = conservaDatiFuoriModulo(bozza.dati, prima && prima.dati);
      if (bozza.nome) dati.nome_scheda = bozza.nome; else delete dati.nome_scheda;
      const id = (prima && prima.id) || nuovoIdCoda();
      const rigaScheda = Object.assign({}, riga, { id: id, dati: dati, numero: numero });
      await metteSchedaInCoda(rigaScheda, true, etichettaSchedaCoda(riga.famiglia, numero, bozza.nome));
      const nuova = { id: id, numero: numero, dati: dati, aggiornato_il: riga.aggiornato_il || new Date().toISOString(), in_coda: true };
      const i = s.elenco.findIndex(function(x) { return Number(x.numero) === numero; });
      if (i >= 0) s.elenco[i] = Object.assign({}, s.elenco[i], nuova); else s.elenco.push(nuova);
      delete s.bozze[numero];
      salvate++;
    }
    s.elenco.sort(function(a, b) { return Number(a.numero) - Number(b.numero); });
    CODA.ultimoSalvataggioInCoda = true;
    aggiornaBadgeCoda();
    return { error: null, salvate: salvate, inCoda: true };
  } catch (e) {
    if (s) s.modificata = true;
    return { error: { message: 'non salvata sul telefono: ' + testoErroreCoda(e) }, salvate: 0 };
  }
}

function etichettaSchedaCoda(famiglia, numero, nome) {
  const base = typeof etichettaFamigliaTecnica === 'function' ? etichettaFamigliaTecnica(famiglia) : famiglia;
  return base + ' – scheda ' + numero + (nome ? ' (' + nome + ')' : '');
}

if (typeof salvaRigaSchedaRilievo === 'function') {
  const salvaSchedaConRete = salvaRigaSchedaRilievo;
  // eslint-disable-next-line no-global-assign
  salvaRigaSchedaRilievo = async function(riga) {
    CODA.ultimoSalvataggioInCoda = false;
    if (!codaOfflineAmmessa() || !riga || !riga.progetto_tecnico_id) return salvaSchedaConRete.apply(this, arguments);
    if (!senzaRete()) {
      const r = await salvaSchedaConRete.apply(this, arguments);
      if (!r || !r.error || !erroreDiRete(r.error)) return r;
      return salvaSchedaRilievoInCoda(riga, true);
    }
    return salvaSchedaRilievoInCoda(riga, false);
  };
}

if (typeof dopoSalvataggioSchedaRilievo === 'function') {
  const dopoSalvataggioSenzaCoda = dopoSalvataggioSchedaRilievo;
  // eslint-disable-next-line no-global-assign
  dopoSalvataggioSchedaRilievo = async function() {
    const inCoda = CODA.ultimoSalvataggioInCoda;
    CODA.ultimoSalvataggioInCoda = false;
    const r = await dopoSalvataggioSenzaCoda.apply(this, arguments);
    if (inCoda) {
      toast('📤 Salvata sul telefono, non ancora inviata: parte da sola quando torna la rete', 'warn');
      decoraSchedaRilievoCoda();
    }
    return r;
  };
}

// Le schede in coda sopra quelle lette (o, senza rete, sopra quelle già in
// memoria): riaprendo il tab si vedono i dati salvati sul telefono.
async function sovrapponiCodaSchede(s) {
  if (!s || !s.elenco) return false;
  const coda = (await codaMie()).filter(function(x) {
    return x.tipo === 'scheda_rilievo' && x.multipla && x.progetto_id === s.progettoId && x.famiglia === s.famiglia;
  });
  if (!coda.length) {
    s.elenco.forEach(function(x) { delete x.in_coda; });
    return false;
  }
  coda.forEach(function(x) {
    const r = x.riga;
    const voce = { id: r.id, numero: r.numero, dati: r.dati, aggiornato_il: r.aggiornato_il, in_coda: true };
    const i = s.elenco.findIndex(function(y) { return y.id === r.id; });
    if (i >= 0) s.elenco[i] = Object.assign({}, s.elenco[i], voce);
    else if (!s.elenco.some(function(y) { return Number(y.numero) === Number(r.numero); })) s.elenco.push(voce);
  });
  s.elenco.sort(function(a, b) { return Number(a.numero) - Number(b.numero); });
  return true;
}

if (typeof leggiSchedaRilievo === 'function') {
  const leggiSchedaSenzaCoda = leggiSchedaRilievo;
  // eslint-disable-next-line no-global-assign
  leggiSchedaRilievo = async function(famiglia, numeroRichiesto) {
    const prec = schedaRilievoAperta;
    let r = await leggiSchedaSenzaCoda.apply(this, arguments);
    // Senza rete: si riparte da quello che c'era in memoria per lo stesso progetto e tipo
    if (r && r.error && erroreDiRete(r.error) && prec && prec.elenco &&
        prec.progettoId === currentRilievoProgettoId && prec.famiglia === famiglia) {
      const numero = Number(numeroRichiesto) || (prec.elenco.length ? Number(prec.elenco[0].numero) : 1);
      schedaRilievoAperta = {
        progettoId: prec.progettoId, famiglia: famiglia, numero: numero, elenco: prec.elenco, bozze: prec.bozze || {},
        nomeOriginale: '', modificata: false
      };
      r = { dati: {} };
    }
    const s = schedaRilievoAperta;
    if (r && !r.error && s && s.elenco && s.famiglia === famiglia && s.progettoId === currentRilievoProgettoId) {
      await sovrapponiCodaSchede(s);
      const salvata = s.elenco.find(function(x) { return Number(x.numero) === Number(s.numero); }) || null;
      const bozza = (s.bozze || {})[s.numero];
      s.nomeOriginale = String((salvata && salvata.dati && salvata.dati.nome_scheda) || '');
      r = { dati: bozza ? Object.assign({}, bozza.dati) : ((salvata && salvata.dati) || {}) };
    } else if (r && !r.error && s && !s.elenco && s.famiglia === famiglia) {
      // Senza sql/48: la scheda unica in coda
      const x = (await codaMie()).find(function(y) { return y.tipo === 'scheda_rilievo' && !y.multipla && y.progetto_id === s.progettoId && y.famiglia === famiglia; });
      if (x) { s.datiOriginali = x.riga.dati; r = { dati: x.riga.dati }; }
    }
    return r;
  };
}

async function inviaSchedaRilievoCoda(voce) {
  const riga = Object.assign({}, voce.riga);
  if (!voce.multipla) {
    const r = await db.from('progetti_tecnici_schede').upsert(riga, { onConflict: 'progetto_tecnico_id,famiglia' });
    if (r.error) throw r.error;
    return;
  }
  let r = null;
  for (let tentativo = 0; tentativo < 4; tentativo++) {
    // Upsert per id: rimandata dopo un invio a metà = la stessa riga
    r = await db.from('progetti_tecnici_schede').upsert(riga, { onConflict: 'id' });
    if (!r.error || r.error.code !== '23505') break;
    // Numero preso nel frattempo da un'altra scheda nuova: il primo libero
    const { data: ultima } = await db.from('progetti_tecnici_schede').select('numero')
      .eq('progetto_tecnico_id', riga.progetto_tecnico_id).eq('famiglia', riga.famiglia)
      .order('numero', { ascending: false }).limit(1).maybeSingle();
    riga.numero = (Number(ultima && ultima.numero) || 0) + 1;
  }
  if (r.error) throw r.error;
  if (riga.numero !== voce.riga.numero) {
    voce.avviso = 'arrivata come scheda ' + riga.numero + ' (la ' + voce.riga.numero + ' l’aveva già presa un altro)';
  }
}
registraTipoCodaOffline('scheda_rilievo', {
  icona: function() { return '📝'; },
  titolo: function(v) { return 'Scheda di rilievo: ' + (v.descrizione || etichettaSchedaCoda(v.famiglia, v.numero, '')); },
  invia: inviaSchedaRilievoCoda
});

// ── Invio ───────────────────────────────────────────────────────────
// soloErrori false = le righe in attesa; con riprova = anche quelle con errore
async function inviaCodaOffline(opz) {
  opz = opz || {};
  if (CODA.invio) return CODA.invio;
  CODA.invio = (async function() {
    if (!codaOfflineAmmessa()) return null;
    const giro = async function() { return giroInvioCoda(opz); };
    if (navigator.locks && typeof navigator.locks.request === 'function') {
      return navigator.locks.request('toli-coda-offline', { ifAvailable: true }, function(lock) { return lock ? giro() : null; });
    }
    return giro();
  })().finally(function() { CODA.invio = null; aggiornaBadgeCoda(); disegnaCodaOffline(); decoraSchedaRilievoCoda(); });
  return CODA.invio;
}

async function giroInvioCoda(opz) {
  let voci = await codaMie();
  if (opz.riprova) {
    for (const x of voci) if (x.stato === 'errore') { x.stato = 'in_attesa'; await codaMetti(x); }
  }
  voci = voci.filter(function(x) { return x.stato !== 'errore'; });
  if (!voci.length || senzaRete()) return { inviate: 0 };
  // Sessione valida (si rinnova qui se il token è scaduto mentre si era senza rete)
  const { data, error } = await db.auth.getSession();
  if (error && erroreDiRete(error)) return { inviate: 0 };
  if (!data || !data.session) { CODA.serveAccesso = true; return { inviate: 0, accesso: true }; }
  CODA.serveAccesso = false;
  let inviate = 0, errori = 0;
  const avvisi = [];
  for (const voce of voci) {
    const tipo = CODA.tipi[voce.tipo];
    if (!tipo) continue;
    try {
      await tipo.invia(voce);
      await codaTogli(voce.id);
      inviate++;
      if (voce.avviso) avvisi.push(voce.avviso);
    } catch (e) {
      if (erroreDiRete(e) || erroreDiAccesso(e)) {
        if (erroreDiAccesso(e)) CODA.serveAccesso = true;
        break; // si riprova più tardi, nello stesso ordine
      }
      voce.stato = 'errore';
      voce.errore = testoErroreInvioCoda(voce, e);
      voce.tentativi = (voce.tentativi || 0) + 1;
      voce.errore_il = new Date().toISOString();
      try { await codaMetti(voce); } catch (x) { /* niente */ }
      errori++;
    }
  }
  if (inviate || errori) {
    toast((inviate ? '📤 Inviate ' + inviate + (inviate === 1 ? ' cosa salvata' : ' cose salvate') + ' sul telefono' : '') +
      (avvisi.length ? ' (' + avvisi.join('; ') + ')' : '') +
      (errori ? (inviate ? '. ' : '') + '⚠️ ' + errori + ' non inviate: tocca 📤 nel menu' : ''), errori ? 'err' : 'ok');
    if (inviate) aggiornaPagineDopoInvio();
  }
  return { inviate: inviate, errori: errori };
}

function testoErroreInvioCoda(voce, e) {
  let t = '';
  if (voce.tipo === 'scheda_rilievo' && typeof testoErroreSchedaMotore === 'function') t = testoErroreSchedaMotore(e);
  else if (voce.tipo === 'posizione' && typeof erroreScritturaPosizione === 'function') t = erroreScritturaPosizione(e);
  else if (voce.tipo === 'file_progetto' && typeof testoErroreFileProgetto === 'function') t = testoErroreFileProgetto(e);
  return t || testoErroreCoda(e);
}

// Dopo l'invio: la scheda aperta e la scheda progetto rileggono dal database
function aggiornaPagineDopoInvio() {
  try {
    const s = schedaRilievoAperta;
    if (s && s.elenco && !s.modificata && !Object.keys(s.bozze || {}).length && ge('m-rilievo-tecnico') && ge('m-rilievo-tecnico').classList.contains('on')) {
      sovrapponiCodaSchede(s).then(decoraSchedaRilievoCoda);
    }
    // F15.12: elenchi delle posizioni aperti (le posizioni arrivate hanno ora il codice P-xx)
    if (typeof POSIZIONI !== 'undefined' && POSIZIONI.contesti && typeof ridisegnaPosizioni === 'function') {
      aggiornaBadgeCoda().then(function() {
        Object.keys(POSIZIONI.contesti).forEach(function(c) { if (ge(c)) ridisegnaPosizioni(c).catch(function() {}); });
      });
    }
    if (typeof currentProgettoTecnicoId !== 'undefined' && currentProgettoTecnicoId && ge('pd-schede-content') &&
        typeof renderSchedeProgettoCommerciale === 'function' && !(ge('m-rilievo-tecnico') && ge('m-rilievo-tecnico').classList.contains('on'))) {
      renderSchedeProgettoCommerciale(currentProgettoTecnicoId).catch(function() {});
    }
  } catch (e) { /* niente */ }
}

function preparaInterfacciaCoda() {
  preparaBadgeCoda();
  aggiornaBarraRete();
  aggiornaBadgeCoda();
  if (CODA.ascolto) return;
  CODA.ascolto = true;
  window.addEventListener('online', function() {
    aggiornaBarraRete();
    setTimeout(function() { inviaCodaOffline(); }, 1500);
  });
  window.addEventListener('offline', function() { aggiornaBarraRete(); aggiornaBadgeCoda(); });
  document.addEventListener('visibilitychange', function() { if (document.visibilityState === 'visible') inviaCodaOffline(); });
}

function avviaCodaOffline() {
  preparaInterfacciaCoda();
  if (CODA.avviata) { inviaCodaOffline(); return; }
  CODA.avviata = true;
  CODA.timer = setInterval(function() { if (!senzaRete()) inviaCodaOffline(); }, CODA_RIPROVA_MS);
  // Chi lavora fuori sede: il browser non cancelli da solo i dati del telefono
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function() {}); } catch (e) { /* niente */ }
  osservaSchedaRilievoCoda();
  aggiornaBadgeCoda();
  inviaCodaOffline();
  setTimeout(mostraAvvisoInstallaOffline, 2500);
}

// ── Menu, barra e finestra ──────────────────────────────────────────
function preparaBadgeCoda() {
  const nr = document.querySelector('#nav .nr');
  if (!nr || ge('nav-coda')) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.id = 'nav-coda';
  b.className = 'nav-avvisi nav-coda';
  b.style.display = 'none';
  b.title = 'Salvato sul telefono, non ancora inviato';
  b.setAttribute('aria-label', 'Invii in attesa');
  b.onclick = function() { apriCodaOffline(); };
  nr.insertBefore(b, nr.firstChild);
}

async function aggiornaBadgeCoda() {
  const b = ge('nav-coda');
  const voci = await codaMie();
  // F15.12: posizioni in coda tenute anche in memoria (elenco delle posizioni, js/66)
  CODA.posizioni = voci.filter(function(x) { return x.tipo === 'posizione'; });
  if (!b) return;
  const errori = voci.filter(function(x) { return x.stato === 'errore'; }).length;
  if (!voci.length && !senzaRete()) { b.style.display = 'none'; return; }
  b.style.display = '';
  b.classList.toggle('urgenti', errori > 0);
  b.classList.toggle('con-avvisi', voci.length > 0);
  b.innerHTML = (senzaRete() ? '📴' : '📤') + '<span class="nav-avvisi-n">' + voci.length + '</span>';
  b.title = senzaRete() ? 'Senza rete' + (voci.length ? ': ' + voci.length + ' da inviare' : '') : voci.length + ' da inviare' + (errori ? ' (' + errori + ' con errore)' : '');
}

function aggiornaBarraRete() {
  let el = ge('coda-rete');
  if (!el) {
    if (!utenteCoda()) return;
    el = document.createElement('div');
    el.id = 'coda-rete';
    el.className = 'coda-rete';
    el.setAttribute('role', 'status');
    document.body.insertBefore(el, document.body.firstChild);
  }
  if (senzaRete()) {
    el.innerHTML = '📴 <b>Senza rete.</b> Schede di rilievo, loro foto e posizioni si salvano sul telefono e partono da sole quando torna la rete. Il resto si vede com’era l’ultima volta che l’hai aperto con la rete (fino a 7 giorni).';
    el.style.display = 'block';
  } else if (CODA.avvioSenzaRete) {
    el.innerHTML = '✅ <b>La rete è tornata.</b> <button type="button" class="btn sm p" onclick="aggiornaDopoRete()">↻ Aggiorna i dati</button>';
    el.style.display = 'block';
  } else {
    el.style.display = 'none';
  }
}

async function aggiornaDopoRete() {
  await inviaCodaOffline();
  const resta = (await codaMie()).filter(function(x) { return x.stato !== 'errore'; }).length;
  if (resta) { toast('Prima finisce di inviare quello che è sul telefono: riprova tra poco', 'warn'); return; }
  location.reload();
}

function dataOraCoda(iso) {
  try { return new Date(iso).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
}

async function apriCodaOffline() {
  openM('m-coda-offline');
  await disegnaCodaOffline();
}

async function disegnaCodaOffline() {
  const box = ge('cof-elenco');
  if (!box || !(ge('m-coda-offline') && ge('m-coda-offline').classList.contains('on'))) return;
  const voci = await codaMie();
  const stato = ge('cof-stato');
  if (stato) {
    stato.className = 'al2 ' + (senzaRete() ? 'w' : 'i');
    stato.innerHTML = senzaRete()
      ? '📴 Senza rete: quello che vedi qui parte da solo quando torna la rete (non serve tenere aperta questa finestra).'
      : (CODA.serveAccesso ? '🔑 Per inviare serve rientrare: premi <b>Esci</b> e accedi di nuovo (quello che è qui non si perde).'
        : (voci.length ? 'Rete presente: l’invio parte da solo; puoi anche premere <b>📤 Invia ora</b>.' : '✓ Niente da inviare: tutto è arrivato.'));
  }
  const iphone = ge('cof-iphone');
  if (iphone) iphone.style.display = (dispositivoIOSCoda() && !appInstallataCoda()) ? '' : 'none';
  if (!voci.length) { box.innerHTML = '<div style="font-size:13px;color:var(--m)">Nessuna cosa in attesa di invio.</div>'; return; }
  box.innerHTML = voci.map(function(x) {
    const tipo = CODA.tipi[x.tipo] || {};
    const icona = tipo.icona ? tipo.icona(x) : '📦';
    const titolo = tipo.titolo ? tipo.titolo(x) : x.tipo;
    const errore = x.stato === 'errore';
    return '<div class="card" style="margin-bottom:8px;padding:10px 12px' + (errore ? ';border-left:4px solid var(--r)' : '') + '">' +
      '<div style="font-size:13px;font-weight:600;overflow-wrap:anywhere">' + icona + ' ' + esc(titolo) + '</div>' +
      '<div style="font-size:12px;color:var(--m);margin-top:2px">' + (x.titolo_progetto ? 'Progetto «' + esc(x.titolo_progetto) + '» · ' : '') +
        'salvato sul telefono il ' + esc(dataOraCoda(x.creato_il)) + '</div>' +
      (errore
        ? '<div style="font-size:12px;color:var(--r);margin-top:4px">⚠️ Non inviato: ' + esc(x.errore) + '</div>' +
          '<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><button type="button" class="btn sm p" onclick="riprovaCodaOffline()">↻ Riprova</button>' +
          '<button type="button" class="btn sm" onclick="togliVoceCodaOffline(\'' + esc(x.id) + '\')">🗑️ Togli</button></div>'
        : '<div style="font-size:12px;color:#b45309;margin-top:4px">⏳ Non ancora inviato</div>') +
      '</div>';
  }).join('');
}

async function riprovaCodaOffline() {
  if (senzaRete()) { toast('Senza rete: parte da solo quando torna', 'warn'); return; }
  await inviaCodaOffline({ riprova: true });
}

async function inviaOraCodaOffline() {
  if (senzaRete()) { toast('Senza rete: parte da solo quando torna', 'warn'); return; }
  const r = await inviaCodaOffline({ riprova: true });
  if (r && r.accesso) toast('Per inviare serve rientrare: Esci e accedi di nuovo', 'err');
  else if (!(await codaMie()).length) toast('✓ Tutto inviato', 'ok');
}

async function togliVoceCodaOffline(id) {
  const voce = await codaPrendi(id);
  if (!voce) return;
  const tipo = CODA.tipi[voce.tipo] || {};
  if (!confirm('Togliere «' + (tipo.titolo ? tipo.titolo(voce) : voce.tipo) + '» dal telefono?\n\nNon è arrivato al gestionale: togliendolo si perde.' +
    (voce.tipo === 'file_progetto' ? ' Se la scheda lo usa, salvala di nuovo senza questo file.' : ''))) return;
  await codaTogli(id);
  aggiornaBadgeCoda();
  disegnaCodaOffline();
  decoraSchedaRilievoCoda();
}

// 📤 sui tab della scheda di rilievo aperta e riga in cima
function decoraSchedaRilievoCoda() {
  const s = typeof schedaRilievoAperta !== 'undefined' ? schedaRilievoAperta : null;
  const box = ge('mrt-content');
  if (!box) return;
  const inCoda = (s && s.elenco ? s.elenco : []).filter(function(x) { return x.in_coda; }).map(function(x) { return Number(x.numero); });
  inCoda.forEach(function(n) {
    const tab = ge('rsm-tab-' + n);
    if (tab && !tab.querySelector('.coda-tab')) tab.insertAdjacentHTML('beforeend', ' <span class="coda-tab" title="Salvata sul telefono, non ancora inviata">📤</span>');
  });
  box.querySelectorAll('.coda-tab').forEach(function(el) {
    const n = Number(String((el.parentNode && el.parentNode.id) || '').replace('rsm-tab-', ''));
    if (!inCoda.includes(n)) el.remove();
  });
  let riga = ge('coda-scheda-avviso');
  const aperta = s && inCoda.includes(Number(s.numero));
  if (!aperta) { if (riga) riga.remove(); return; }
  if (!riga) {
    riga = document.createElement('div');
    riga.id = 'coda-scheda-avviso';
    riga.className = 'al2 w';
    riga.style.marginBottom = '10px';
    box.insertBefore(riga, box.firstChild);
  }
  riga.innerHTML = '📤 <b>Salvata sul telefono, non ancora inviata.</b> Parte da sola quando torna la rete (con le sue foto). <a href="#" onclick="apriCodaOffline();return false">Vedi cosa è in attesa</a>';
}

function osservaSchedaRilievoCoda() {
  const box = ge('mrt-content');
  if (!box || typeof MutationObserver !== 'function' || box.dataset.codaOsservata) return;
  box.dataset.codaOsservata = '1';
  let attesa = null;
  new MutationObserver(function() {
    clearTimeout(attesa);
    attesa = setTimeout(decoraSchedaRilievoCoda, 60);
  }).observe(box, { childList: true });
}

// ── iPhone: installa l'app ──────────────────────────────────────────
function dispositivoIOSCoda() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function appInstallataCoda() {
  return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
}
function mostraAvvisoInstallaOffline() {
  const u = utenteCoda();
  if (!u || !dispositivoIOSCoda() || appInstallataCoda()) return;
  const chiave = CHIAVE_INSTALLA_OFFLINE + u.id;
  try {
    const chiuso = Number(localStorage.getItem(chiave) || 0);
    if (chiuso && Date.now() - chiuso < 7 * 24 * 3600 * 1000) return;
  } catch (e) { /* niente */ }
  const invitoPush = ge('push-invito');
  if (invitoPush && invitoPush.style.display !== 'none') return; // c'è già l'invito delle notifiche
  let el = ge('coda-installa');
  if (!el) {
    el = document.createElement('div');
    el.id = 'coda-installa';
    el.className = 'push-invito';
    el.setAttribute('role', 'dialog');
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="pin-testo"><b>📲 Installa l’app sull’iPhone</b><br>Senza campo le schede di rilievo e le foto restano sul telefono e partono da sole quando torna la rete. ' +
    'Ma Safari <b>cancella i dati</b> delle pagine non installate dopo 7 giorni senza usarle, anche quelli non ancora inviati. ' +
    'Tocca <b>Condividi</b> ⬆️ in Safari → <b>Aggiungi alla schermata Home</b> e apri Toli Fire dall’icona.</div>' +
    '<div class="pin-azioni"><button type="button" class="btn sm p" onclick="chiudiAvvisoInstallaOffline()">Ho capito</button></div>';
  el.style.display = 'flex';
}
function chiudiAvvisoInstallaOffline() {
  const u = utenteCoda();
  try { if (u) localStorage.setItem(CHIAVE_INSTALLA_OFFLINE + u.id, String(Date.now())); } catch (e) { /* niente */ }
  const el = ge('coda-installa');
  if (el) el.style.display = 'none';
}

// ═══════════════════════════════════════════════════════════════════
// ── F15.12 — Dati in lettura sul telefono (nessun SQL) ──────────────
// LETTURE: ogni lettura del database fatta con la rete (GET e HEAD di
// /rest/v1 e le RPC di sola lettura di RPC_LETTURE_TELEFONO: definizioni dei
// campi delle lavorazioni, cliente e sede, progetto, schede e posizioni,
// scheda_cantiere_commessa di sql/34, miei_giorni_cantiere di sql/35, faldone
// del cantiere...) si tiene in IndexedDB ("toli-letture-offline", archivio
// "letture"), CIFRATA con AES-GCM (WebCrypto). Senza rete (o se la rete non
// risponde) la stessa lettura risponde dal telefono, se è stata fatta con la
// rete negli ultimi 7 GIORNI (LETTURE_VALIDE_MS); più vecchia = si cancella e
// la pagina resta vuota come una pagina mai aperta. Prima la rete, sempre.
// CHIAVE legata alla sessione: una chiave AES-GCM a 256 bit NON esportabile
// (generateKey extractable false: nessuno script la può leggere né copiare),
// una per persona e per sessione di accesso (session_id del token di
// Supabase Auth, uguale finché non si esce; senza session_id l'utente): con
// un nuovo accesso o un'altra persona la chiave di prima e tutto quello che
// cifrava si cancellano; "Esci" cancella chiave, letture e attestati.
// Indirizzi e corpi delle richieste NON si scrivono in chiaro: la chiave
// dell'archivio è l'impronta SHA-256 di persona + richiesta.
// ATTESTATI (documenti di team e subappalti, js/30: formazione, PLE,
// idoneità...): aprendo un attestato con la rete il file si tiene sul
// telefono, cifrato, per 7 giorni ("📥 Tieni sul telefono" li prende tutti in
// una volta da "I miei documenti" e dalla scheda documenti). Senza rete
// "Apri" lo apre dal telefono e l'APERTURA SI REGISTRA (registro sul
// telefono, cifrato: chi, quando, quale attestato, senza rete); dopo 7 giorni
// non si apre più ("aprilo con la rete"). Il registro si vede nella finestra
// 📤/📴 (m-coda-offline, riquadro cof-telefono).
// POSIZIONI P-xx (js/66) in coda: senza rete "Salva" della posizione la
// tiene sul telefono (id generato dal telefono, codice P-xx dato dal
// database all'arrivo), nell'elenco "📤 da inviare"; le foto della posizione
// si aggiungono quando è arrivata.
// Il service worker (sw.js) da F15.12 non tiene più i dati: niente dati in
// chiaro sul telefono.

const LETTURE = { db: null, chiave: null, chiaveDi: '', inCreazione: null, scritture: 0, posizioniRighe: {} };
const LETTURE_NOME_DB = 'toli-letture-offline';
const LETTURE_VALIDE_MS = 7 * 24 * 3600 * 1000;    // 7 giorni
const LETTURE_MASSIME = 1500;                      // righe nell'archivio (le più vecchie escono)
const LETTURE_MAX_BYTE = 3 * 1048576;              // una lettura più grande non si tiene
const ATTESTATI_MAX_BYTE = 15 * 1048576;
const ATTESTATI_MASSIMI = 60;
const APERTURE_MASSIME = 300;
// RPC di sola lettura (le altre RPC scrivono: mai dal telefono)
const RPC_LETTURE_TELEFONO = /^([a-z0-9_]+_attiv[oie]|schede_migrate_motore|scheda_cantiere_commessa|miei_giorni_cantiere|mie_ore_cantiere|controllo_faldone_commessa|preventivo_firmato_commessa|voci_lavori_extra_commessa|presenti_giornale_commessa|impegni_squadra_periodo|importi_extra_commesse|impegni_tecnici_dashboard|ambito_audit_intervento|prezzi_contratto_cliente|elenco_clienti_presidi_tecnico|faldone_cantiere_giorno|mie_sospensioni_cantiere|miei_giornali_caposquadra)$/; // elenco_clienti_presidi_tecnico: sql/257, js/68; faldone_cantiere_giorno e mie_sospensioni_cantiere: sql/173, js/124; miei_giornali_caposquadra: sql/175, js/126

function lettureTelefonoPossibili() {
  return !!(window.crypto && window.crypto.subtle && 'indexedDB' in window && codaOfflineAmmessa());
}

// ── IndexedDB delle letture ─────────────────────────────────────────
function apriDbLetture() {
  if (LETTURE.db) return LETTURE.db;
  LETTURE.db = new Promise(function(ok, ko) {
    const r = indexedDB.open(LETTURE_NOME_DB, 1);
    r.onupgradeneeded = function() {
      const d = r.result;
      if (!d.objectStoreNames.contains('chiavi')) d.createObjectStore('chiavi', { keyPath: 'utente_id' });
      ['letture', 'attestati'].forEach(function(n) {
        if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: 'k' }).createIndex('per_data', 'salvato_il');
      });
      if (!d.objectStoreNames.contains('aperture')) d.createObjectStore('aperture', { keyPath: 'id' }).createIndex('per_data', 'quando');
    };
    r.onsuccess = function() { ok(r.result); };
    r.onerror = function() { ko(r.error); };
  });
  LETTURE.db.catch(function() { LETTURE.db = null; });
  return LETTURE.db;
}
async function operazioneLetture(archivio, modo, fn) {
  const d = await apriDbLetture();
  return new Promise(function(ok, ko) {
    const t = d.transaction(archivio, modo);
    let esito;
    const req = fn(t.objectStore(archivio), t);
    if (req) req.onsuccess = function() { esito = req.result; };
    t.oncomplete = function() { ok(esito); };
    t.onerror = function() { ko(t.error || (req && req.error)); };
    t.onabort = function() { ko(t.error || new Error('Lettura sul telefono annullata')); };
  });
}
// Toglie con un cursore sull'indice per_data le righe salvate prima di "prima"
// (e, se massimo, le più vecchie oltre il massimo)
function potaArchivioLetture(archivio, campoData, massimo) {
  return operazioneLetture(archivio, 'readwrite', function(s) {
    const limite = Date.now() - LETTURE_VALIDE_MS;
    const conta = s.count();
    conta.onsuccess = function() {
      let daTogliere = massimo ? Math.max(0, conta.result - massimo) : 0;
      const cur = s.index('per_data').openCursor();
      cur.onsuccess = function() {
        const c = cur.result;
        if (!c) return;
        if (c.value[campoData] < limite || daTogliere > 0) { c.delete(); if (daTogliere > 0) daTogliere--; c.continue(); }
      };
    };
    return null;
  }).catch(function() { /* niente */ });
}
async function potaLettureTelefono() {
  await potaArchivioLetture('letture', 'salvato_il', LETTURE_MASSIME);
  await potaArchivioLetture('attestati', 'salvato_il', ATTESTATI_MASSIMI);
}

// Cancella tutto (Esci, un'altra persona sul telefono)
async function svuotaLettureOffline() {
  LETTURE.chiave = null; LETTURE.chiaveDi = ''; LETTURE.posizioniRighe = {};
  if (!('indexedDB' in window)) return;
  for (const a of ['letture', 'attestati', 'aperture', 'chiavi']) {
    try { await operazioneLetture(a, 'readwrite', function(s) { return s.clear(); }); } catch (e) { /* niente */ }
  }
}

// ── Chiave legata alla sessione ─────────────────────────────────────
function sessioneIdLocale() {
  try {
    const s = JSON.parse(localStorage.getItem(chiaveSessioneAuth()) || 'null');
    const t = s && s.access_token && String(s.access_token).split('.')[1];
    if (!t) return '';
    const p = JSON.parse(decodeURIComponent(escape(atob(t.replace(/-/g, '+').replace(/_/g, '/')))));
    return String(p.session_id || ('utente:' + (p.sub || '')));
  } catch (e) { return ''; }
}
async function chiaveLetture() {
  const u = utenteCoda();
  const sess = sessioneIdLocale();
  if (!u || !sess) return null;
  const di = u.id + '|' + sess;
  if (LETTURE.chiave && LETTURE.chiaveDi === di) return LETTURE.chiave;
  if (LETTURE.inCreazione && LETTURE.inCreazioneDi === di) return LETTURE.inCreazione;
  LETTURE.inCreazioneDi = di;
  LETTURE.inCreazione = (async function() {
    const rec = await operazioneLetture('chiavi', 'readonly', function(s) { return s.get(u.id); });
    if (rec && rec.sessione === sess && rec.chiave) return rec.chiave;
    // Nuovo accesso (o altra persona): quello cifrato con la chiave di prima non serve più
    for (const a of ['letture', 'attestati', 'aperture']) {
      await operazioneLetture(a, 'readwrite', function(s) { return s.clear(); });
    }
    const chiave = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await operazioneLetture('chiavi', 'readwrite', function(s) {
      s.clear();
      return s.put({ utente_id: u.id, sessione: sess, chiave: chiave, creata_il: Date.now() });
    });
    return chiave;
  })().then(function(k) { LETTURE.chiave = k; LETTURE.chiaveDi = di; return k; })
    .finally(function() { LETTURE.inCreazione = null; LETTURE.inCreazioneDi = ''; });
  return LETTURE.inCreazione;
}

const TESTO_CIFRA = new TextEncoder();
const TESTO_DECIFRA = new TextDecoder();
async function improntaLettura(testo) {
  const h = await crypto.subtle.digest('SHA-256', TESTO_CIFRA.encode(testo));
  return Array.from(new Uint8Array(h)).map(function(x) { return x.toString(16).padStart(2, '0'); }).join('');
}
// contenuto: ArrayBuffer o testo; aad = la chiave della riga (una riga
// cifrata non vale se spostata sotto un'altra chiave)
async function cifraLettura(chiave, k, contenuto) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const dati = typeof contenuto === 'string' ? TESTO_CIFRA.encode(contenuto) : contenuto;
  const cifrato = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: TESTO_CIFRA.encode('toli|' + k) }, chiave, dati);
  return { iv: iv, dati: cifrato };
}
async function decifraLettura(chiave, k, iv, dati) {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv, additionalData: TESTO_CIFRA.encode('toli|' + k) }, chiave, dati);
}

// ── Letture del database ────────────────────────────────────────────
// Descrizione della richiesta se è una lettura da tenere, altrimenti null
function letturaDaTenere(risorsa, opzioni) {
  try {
    const url = new URL(typeof risorsa === 'string' ? risorsa : risorsa.url, location.href);
    if (url.origin !== new URL(SU).origin || url.pathname.indexOf('/rest/v1/') !== 0) return null;
    const o = opzioni || {};
    const metodo = String(o.method || (risorsa && risorsa.method) || 'GET').toUpperCase();
    const h = new Headers(o.headers || (risorsa instanceof Request ? risorsa.headers : undefined));
    if (h.get('x-agito-come') || h.get('x-portale-token')) return null;
    const rpc = /^\/rest\/v1\/rpc\/([a-z0-9_]+)$/.exec(url.pathname);
    let corpo = '';
    if (metodo === 'POST') {
      if (!rpc || !RPC_LETTURE_TELEFONO.test(rpc[1])) return null;
      corpo = typeof o.body === 'string' ? o.body : (o.body ? null : '');
      if (corpo === null) return null;
    } else if (metodo !== 'GET' && metodo !== 'HEAD') {
      return null;
    } else if (rpc && !RPC_LETTURE_TELEFONO.test(rpc[1])) {
      return null;
    }
    return {
      testo: [metodo, url.pathname + url.search, h.get('accept') || '', h.get('prefer') || '', h.get('range') || '', corpo].join('\n'),
      metodo: metodo
    };
  } catch (e) { return null; }
}

async function tieniLettura(info, risposta) {
  if (!lettureTelefonoPossibili()) return;
  const chiave = await chiaveLetture();
  if (!chiave) return;
  const corpo = info.metodo === 'HEAD' ? '' : await risposta.text();
  if (corpo.length > LETTURE_MAX_BYTE) return;
  const intest = {};
  ['content-type', 'content-range', 'preference-applied'].forEach(function(n) { const x = risposta.headers.get(n); if (x) intest[n] = x; });
  const u = utenteCoda();
  const k = await improntaLettura(u.id + '\n' + info.testo);
  const c = await cifraLettura(chiave, k, JSON.stringify({ status: risposta.status, intestazioni: intest, corpo: corpo }));
  await operazioneLetture('letture', 'readwrite', function(s) {
    return s.put({ k: k, utente_id: u.id, salvato_il: Date.now(), iv: c.iv, dati: c.dati });
  });
  if (++LETTURE.scritture % 60 === 0) potaArchivioLetture('letture', 'salvato_il', LETTURE_MASSIME);
}

// Risposta dal telefono (o null se non c'è, è di un'altra persona o è scaduta)
async function letturaDalTelefono(info) {
  if (!lettureTelefonoPossibili()) return null;
  try {
    const chiave = await chiaveLetture();
    if (!chiave) return null;
    const u = utenteCoda();
    const k = await improntaLettura(u.id + '\n' + info.testo);
    const rec = await operazioneLetture('letture', 'readonly', function(s) { return s.get(k); });
    if (!rec || rec.utente_id !== u.id) return null;
    if (Date.now() - rec.salvato_il > LETTURE_VALIDE_MS) {
      await operazioneLetture('letture', 'readwrite', function(s) { return s.delete(k); });
      return null;
    }
    const x = JSON.parse(TESTO_DECIFRA.decode(await decifraLettura(chiave, k, rec.iv, rec.dati)));
    const h = new Headers(x.intestazioni || {});
    h.set('x-toli-dal-telefono', new Date(rec.salvato_il).toISOString());
    LETTURE.ultimaDalTelefono = rec.salvato_il;
    return new Response(info.metodo === 'HEAD' ? null : x.corpo, { status: x.status || 200, headers: h });
  } catch (e) { return null; }
}

if (typeof fetchDatabase === 'function') {
  const fetchDatabaseInRete = fetchDatabase;
  // eslint-disable-next-line no-global-assign
  fetchDatabase = async function(risorsa, opzioni) {
    const info = lettureTelefonoPossibili() ? letturaDaTenere(risorsa, opzioni) : null;
    if (!info) return fetchDatabaseInRete(risorsa, opzioni);
    if (senzaRete()) {
      const x = await letturaDalTelefono(info);
      if (x) return x;
    }
    let r;
    try {
      r = await fetchDatabaseInRete(risorsa, opzioni);
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      const x = await letturaDalTelefono(info);
      if (x) { avvisaLetturaDalTelefono(); return x; }
      throw e;
    }
    if (r && (r.status === 200 || r.status === 206)) {
      try { tieniLettura(info, r.clone()).catch(function() { /* spazio pieno: niente */ }); } catch (e) { /* niente */ }
    }
    return r;
  };
}

// Rete "presente" ma che non risponde (campo debole): i dati arrivano dal
// telefono senza la barra "Senza rete", quindi lo si dice (una volta al minuto)
function avvisaLetturaDalTelefono() {
  if (senzaRete() || Date.now() - (LETTURE.avvisato || 0) < 60000) return;
  LETTURE.avvisato = Date.now();
  const quando = LETTURE.ultimaDalTelefono ? new Date(LETTURE.ultimaDalTelefono).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  setTimeout(function() {
    toast('📴 La rete non risponde: vedi i dati salvati sul telefono' + (quando ? ' (letti il ' + quando + ')' : '') + '. Non sono aggiornati.', 'warn');
  }, 300);
}

// Catalogo delle lavorazioni (js/55): senza rete e senza copia sul telefono
// non va segnato "non attivo" per sempre: si rilegge con la rete.
if (typeof caricaCatalogoLavorazioni === 'function') {
  const caricaCatalogoConRete = caricaCatalogoLavorazioni;
  // eslint-disable-next-line no-global-assign
  caricaCatalogoLavorazioni = async function() {
    const r = await caricaCatalogoConRete.apply(this, arguments);
    if (typeof CATALOGO_LAV !== 'undefined' && CATALOGO_LAV.disponibili === false && senzaRete()) {
      CATALOGO_LAV.disponibili = null;
      CATALOGO_LAV.letto = 0;
    }
    return r;
  };
}

// ── Attestati sul telefono ──────────────────────────────────────────
function nomeFileAttestato(percorso) {
  return String(percorso || '').split('/').pop().replace(/^[0-9a-f-]{8,}_/i, '') || 'attestato';
}
async function attestatoSulTelefono(percorso) {
  const u = utenteCoda();
  if (!u || !lettureTelefonoPossibili()) return null;
  const k = await improntaLettura(u.id + '\nattestato\n' + percorso);
  const rec = await operazioneLetture('attestati', 'readonly', function(s) { return s.get(k); });
  return rec && rec.utente_id === u.id ? rec : null;
}

// Scarica il file (link firmato) e lo tiene cifrato. Vero = tenuto.
async function tieniAttestatoSulTelefono(percorso, nome, urlFirmato) {
  if (!lettureTelefonoPossibili() || !percorso || senzaRete()) return false;
  try {
    const chiave = await chiaveLetture();
    if (!chiave) return false;
    let url = urlFirmato;
    if (!url) {
      const { data, error } = await db.storage.from(BUCKET_TEAM_SUBAPPALTI).createSignedUrl(percorso, 600);
      if (error || !data || !data.signedUrl) return false;
      url = data.signedUrl;
    }
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) return false;
    const tipo = r.headers.get('content-type') || 'application/octet-stream';
    const contenuto = await r.arrayBuffer();
    if (contenuto.byteLength > ATTESTATI_MAX_BYTE) return false;
    const u = utenteCoda();
    const k = await improntaLettura(u.id + '\nattestato\n' + percorso);
    const file = await cifraLettura(chiave, k, contenuto);
    const meta = await cifraLettura(chiave, k + '|meta', JSON.stringify({ nome: nome || nomeFileAttestato(percorso), tipo: tipo, byte: contenuto.byteLength }));
    await operazioneLetture('attestati', 'readwrite', function(s) {
      return s.put({ k: k, utente_id: u.id, salvato_il: Date.now(), iv: file.iv, dati: file.dati, meta_iv: meta.iv, meta: meta.dati });
    });
    potaArchivioLetture('attestati', 'salvato_il', ATTESTATI_MASSIMI);
    return true;
  } catch (e) { return false; }
}

async function metaAttestato(chiave, rec) {
  try { return JSON.parse(TESTO_DECIFRA.decode(await decifraLettura(chiave, rec.k + '|meta', rec.meta_iv, rec.meta))); } catch (e) { return null; }
}

// Registro delle aperture dal telefono (cifrato)
async function registraAperturaAttestato(nome, senzaRete) {
  try {
    const chiave = await chiaveLetture();
    const u = utenteCoda();
    if (!chiave || !u) return;
    const id = nuovoIdCoda();
    const chi = [u.nome, u.cognome].filter(Boolean).join(' ') || u.email || '';
    const c = await cifraLettura(chiave, 'apertura|' + id, JSON.stringify({ nome: nome, chi: chi, ruolo: u.ruolo || '', senza_rete: !!senzaRete }));
    await operazioneLetture('aperture', 'readwrite', function(s) { return s.put({ id: id, utente_id: u.id, quando: Date.now(), iv: c.iv, dati: c.dati }); });
    await potaArchivioLetture('aperture', 'quando', APERTURE_MASSIME);
  } catch (e) { /* niente */ }
}

// Apre la copia sul telefono. Esito: 'aperto' | 'scaduto' | 'manca'
async function apriAttestatoDalTelefono(percorso, conRete) {
  let rec = null;
  try { rec = await attestatoSulTelefono(percorso); } catch (e) { rec = null; }
  if (!rec) return 'manca';
  if (Date.now() - rec.salvato_il > LETTURE_VALIDE_MS) {
    try { await operazioneLetture('attestati', 'readwrite', function(s) { return s.delete(rec.k); }); } catch (e) { /* niente */ }
    return 'scaduto';
  }
  try {
    const chiave = await chiaveLetture();
    const meta = (await metaAttestato(chiave, rec)) || {};
    const contenuto = await decifraLettura(chiave, rec.k, rec.iv, rec.dati);
    const url = URL.createObjectURL(new Blob([contenuto], { type: meta.tipo || 'application/octet-stream' }));
    await registraAperturaAttestato(meta.nome || nomeFileAttestato(percorso), !conRete);
    window.open(url, '_blank', 'noopener');
    setTimeout(function() { URL.revokeObjectURL(url); }, 120000);
    return 'aperto';
  } catch (e) { return 'manca'; }
}

// Nome leggibile dell'attestato dal pulsante (riga dell'elenco di js/30)
function nomeAttestatoDaPulsante(percorso) {
  try {
    const b = Array.from(document.querySelectorAll('[data-path]')).find(function(x) { return x.dataset.path === percorso; });
    const riga = b && b.closest('div[style*="justify-content:space-between"]');
    const titolo = riga && riga.querySelector('div[style*="font-weight:700"]');
    let nome = titolo ? String(titolo.childNodes[0] && titolo.childNodes[0].textContent || titolo.textContent).trim() : '';
    const intest = ge('sdoc-titolo') && ge('pg-scheda-documenti') && ge('pg-scheda-documenti').classList.contains('on') ? ge('sdoc-titolo').textContent.replace(/^\S+\s/, '') : '';
    if (intest && nome) nome += ' – ' + intest;
    return nome || nomeFileAttestato(percorso);
  } catch (e) { return nomeFileAttestato(percorso); }
}

if (typeof apriFileDocumentoTS === 'function') {
  const apriAttestatoConRete = apriFileDocumentoTS;
  // eslint-disable-next-line no-global-assign
  apriFileDocumentoTS = async function(percorso) {
    const nome = nomeAttestatoDaPulsante(percorso);
    if (lettureTelefonoPossibili() && senzaRete()) {
      const esito = await apriAttestatoDalTelefono(percorso, false);
      if (esito === 'scaduto') toast('Questa copia sul telefono è di più di 7 giorni fa e non si apre più: aprilo con la rete', 'err');
      else if (esito === 'manca') toast('Senza rete: questo attestato non è sul telefono. Aprilo una volta con la rete (o usa 📥 Tieni sul telefono)', 'err');
      return;
    }
    if (!lettureTelefonoPossibili()) return apriAttestatoConRete.apply(this, arguments);
    const { data, error } = await db.storage.from(BUCKET_TEAM_SUBAPPALTI).createSignedUrl(percorso, 3600);
    if (error || !data || !data.signedUrl) {
      // La rete non risponde: la copia sul telefono
      if (error && erroreDiRete(error)) {
        const esito = await apriAttestatoDalTelefono(percorso, false);
        if (esito === 'aperto') return;
      }
      toast('Impossibile aprire il documento: ' + ((error && error.message) || 'file non disponibile'), 'err');
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener');
    // Copia per quando manca la rete (in sottofondo)
    tieniAttestatoSulTelefono(percorso, nome, data.signedUrl).then(function(ok) { if (ok) decoraAttestatiTelefono(); });
  };
}

// "📥 Tieni sul telefono": tutti gli attestati con file di un elenco
async function tieniAttestatiSulTelefono(idContenitore) {
  if (senzaRete()) { toast('Senza rete: si fa con la rete', 'warn'); return; }
  const box = ge(idContenitore);
  if (!box) return;
  const percorsi = Array.from(new Set(Array.from(box.querySelectorAll('[data-path]')).map(function(b) { return b.dataset.path; }).filter(Boolean)));
  if (!percorsi.length) { toast('Nessun attestato con il file', 'warn'); return; }
  const btn = box.querySelector('.att-telefono-btn');
  if (btn) btn.disabled = true;
  let tenuti = 0;
  for (const p of percorsi) { if (await tieniAttestatoSulTelefono(p, nomeAttestatoDaPulsante(p))) tenuti++; }
  if (btn) btn.disabled = false;
  toast(tenuti === percorsi.length
    ? '📥 ' + tenuti + (tenuti === 1 ? ' attestato sul telefono' : ' attestati sul telefono') + ': si aprono anche senza rete per 7 giorni'
    : '📥 ' + tenuti + ' di ' + percorsi.length + ' sul telefono (gli altri non si aprono per il tuo ruolo o sono troppo grandi)', tenuti === percorsi.length ? 'ok' : 'warn');
  decoraAttestatiTelefono();
}

// Riga "📥" in fondo agli elenchi degli attestati e ✓ sui pulsanti
async function decoraAttestatiTelefono() {
  if (!lettureTelefonoPossibili()) return;
  for (const id of ['tec-miei-documenti', 'sdoc-documenti']) {
    const box = ge(id);
    if (!box) continue;
    const pulsanti = Array.from(box.querySelectorAll('[data-path]'));
    if (!pulsanti.length) { const r = box.querySelector('.att-telefono'); if (r) r.remove(); continue; }
    let sul = 0, scadenza = null;
    for (const b of pulsanti) {
      let rec = null;
      try { rec = await attestatoSulTelefono(b.dataset.path); } catch (e) { rec = null; }
      const valido = rec && Date.now() - rec.salvato_il <= LETTURE_VALIDE_MS;
      b.querySelectorAll('.att-tel').forEach(function(x) { x.remove(); });
      if (valido) {
        sul++;
        const fine = rec.salvato_il + LETTURE_VALIDE_MS;
        if (!scadenza || fine < scadenza) scadenza = fine;
        b.insertAdjacentHTML('beforeend', ' <span class="att-tel" title="Sul telefono: si apre anche senza rete">📱</span>');
      }
    }
    let riga = box.querySelector('.att-telefono');
    if (!riga) {
      riga = document.createElement('div');
      riga.className = 'att-telefono';
      riga.style.cssText = 'font-size:12px;color:var(--m);margin-top:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap';
      const dentro = box.querySelector('.card') || box;
      dentro.appendChild(riga);
    }
    riga.innerHTML = '<span>📱 ' + (sul ? sul + ' di ' + pulsanti.length + ' sul telefono (cifrati): senza rete si aprono fino al ' +
      esc(new Date(scadenza).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })) : 'Nessun attestato sul telefono: senza rete non si aprono') + '.</span>' +
      (senzaRete() ? '' : '<button type="button" class="btn sm att-telefono-btn" onclick="tieniAttestatiSulTelefono(\'' + id + '\')">📥 Tieni sul telefono (7 giorni)</button>');
  }
}
['caricaMieiDocumentiTecnico', 'caricaSchedaDocumenti'].forEach(function(nome) {
  if (typeof window[nome] !== 'function') return;
  const originale = window[nome];
  window[nome] = async function() {
    const r = await originale.apply(this, arguments);
    decoraAttestatiTelefono().catch(function() { /* niente */ });
    return r;
  };
});

// ── Posizioni P-xx in coda (js/66) ──────────────────────────────────
function posizioniInCodaScheda(schedaId) {
  return (CODA.posizioni || []).filter(function(x) { return x.scheda_id === schedaId; });
}
async function posizioneDaCodaOffline(id, rigaDb) {
  if (!id) return null;
  let voce = null;
  try { voce = await codaPrendi('posizione:' + id); } catch (e) { voce = null; }
  const u = utenteCoda();
  if (!voce || !u || voce.utente_id !== u.id) return null;
  return rigaPosizioneDaVoce(voce, rigaDb);
}
function rigaPosizioneDaVoce(voce, rigaDb) {
  if (voce.nuova) {
    return Object.assign({ codice: '📤 Nuova (da inviare)', numero: null, foto: [], tolta: false }, voce.riga, { in_coda: true, in_coda_nuova: true });
  }
  return Object.assign({ id: voce.posizione_id, codice: voce.codice || 'P-?', foto: voce.foto || [], tolta: false }, rigaDb || {}, voce.riga,
    { codice: ((rigaDb && rigaDb.codice) || voce.codice || 'P-?') + ' 📤', in_coda: true });
}

async function mettiPosizioneInCoda(a, riga) {
  const u = utenteCoda();
  const nuova = !a.id || !!(a.riga && a.riga.in_coda_nuova);
  const id = a.id || nuovoIdCoda();
  const prima = a.id ? await codaPrendi('posizione:' + id).catch(function() { return null; }) : null;
  const voce = {
    id: 'posizione:' + id, tipo: 'posizione', utente_id: u.id, ordine: (prima && prima.ordine) || ordineCoda(),
    creato_il: new Date().toISOString(), stato: 'in_attesa', errore: '', tentativi: 0,
    progetto_id: a.ctx.progettoId, titolo_progetto: titoloProgettoCoda(a.ctx.progettoId) || ((prima && prima.titolo_progetto) || ''),
    scheda_id: a.ctx.schedaId, famiglia: a.ctx.famiglia, titolo_scheda: a.ctx.titolo || '', nuova: nuova, posizione_id: id,
    codice: (a.riga && !a.riga.in_coda_nuova && String(a.riga.codice || '').replace(/ 📤$/, '')) || '',
    foto: (a.riga && a.riga.foto) || [],
    riga: nuova
      ? Object.assign({ id: id, scheda_id: a.ctx.schedaId, progetto_tecnico_id: a.ctx.progettoId, numero: 1 }, riga)
      : Object.assign({}, riga)
  };
  try { await codaMetti(voce); } catch (e) { return { data: null, error: { message: 'non salvata sul telefono: ' + testoErroreCoda(e) } }; }
  await aggiornaBadgeCoda();
  if (!senzaRete()) setTimeout(function() { inviaCodaOffline(); }, 300);
  return { data: null, error: null, inCoda: true };
}

if (typeof scriviPosizione === 'function') {
  const scriviPosizioneConRete = scriviPosizione;
  // eslint-disable-next-line no-global-assign
  scriviPosizione = async function(a, riga) {
    if (!codaOfflineAmmessa() || !a || !a.ctx) return scriviPosizioneConRete.apply(this, arguments);
    // Una posizione già in coda resta in coda (si aggiorna la riga salvata)
    const inCoda = a.id && (CODA.posizioni || []).some(function(x) { return x.posizione_id === a.id; });
    if (!senzaRete() && !inCoda) {
      const r = await scriviPosizioneConRete.apply(this, arguments);
      if (!r || !r.error || !erroreDiRete(r.error)) return r;
    }
    return mettiPosizioneInCoda(a, riga);
  };
}

// Elenco delle posizioni: le righe lette + quelle in coda; senza rete le
// ultime righe lette per la scheda (ridisegno dopo un salvataggio)
if (typeof htmlElencoPosizioni === 'function') {
  const htmlElencoSenzaCoda = htmlElencoPosizioni;
  // eslint-disable-next-line no-global-assign
  htmlElencoPosizioni = function(ctx, righe, scrive) {
    const lette = (righe || []).filter(function(p) { return !p.in_coda; });
    if (ctx && ctx.schedaId) LETTURE.posizioniRighe[ctx.schedaId] = lette;
    const coda = ctx ? posizioniInCodaScheda(ctx.schedaId) : [];
    if (!coda.length) return htmlElencoSenzaCoda.call(this, ctx, lette, scrive);
    const tutte = lette.map(function(p) {
      const v = coda.find(function(x) { return !x.nuova && x.posizione_id === p.id; });
      return v ? rigaPosizioneDaVoce(v, p) : p;
    });
    coda.filter(function(x) { return x.nuova; }).forEach(function(x) { tutte.push(rigaPosizioneDaVoce(x, null)); });
    let html = htmlElencoSenzaCoda.call(this, ctx, tutte, scrive);
    // ⧉ Duplica solo per le posizioni già arrivate
    coda.filter(function(x) { return x.nuova; }).forEach(function(x) {
      html = html.replace(new RegExp('<button[^>]*id="pos-duplica-' + String(x.posizione_id).replace(/[^0-9a-f-]/gi, '') + '"[^>]*>[^<]*</button>'), '');
    });
    return html;
  };
}
if (typeof disegnaPosizioniScheda === 'function') {
  const disegnaPosizioniConRete = disegnaPosizioniScheda;
  // eslint-disable-next-line no-global-assign
  disegnaPosizioniScheda = async function(ctx, righe) {
    if (!righe && ctx && senzaRete() && LETTURE.posizioniRighe[ctx.schedaId]) {
      return disegnaPosizioniConRete.call(this, ctx, LETTURE.posizioniRighe[ctx.schedaId]);
    }
    return disegnaPosizioniConRete.apply(this, arguments);
  };
}

async function inviaPosizioneCoda(voce) {
  if (voce.nuova) {
    const ins = await db.from('progetti_tecnici_posizioni').insert(voce.riga).select('codice').single();
    if (!ins.error) { if (ins.data && ins.data.codice) voce.avviso = 'posizione arrivata come ' + ins.data.codice; return; }
    if (ins.error.code === '23505') {
      const { data } = await db.from('progetti_tecnici_posizioni').select('id').eq('id', voce.posizione_id).maybeSingle();
      if (data) return; // già arrivata (rimandata dopo un invio a metà)
    }
    throw ins.error;
  }
  const up = await db.from('progetti_tecnici_posizioni').update(voce.riga).eq('id', voce.posizione_id).select('id');
  if (up.error) throw up.error;
  if (!up.data || !up.data.length) throw { message: 'posizione non trovata o non più modificabile (progetto inviato o posizione tolta?)' };
}
registraTipoCodaOffline('posizione', {
  icona: function() { return '📍'; },
  titolo: function(v) {
    const r = v.riga || {};
    return 'Posizione ' + (v.nuova ? 'nuova' : (v.codice || '')) + (r.ubicazione ? ' · ' + r.ubicazione : '') +
      (v.titolo_scheda ? ' (' + v.titolo_scheda + ')' : '');
  },
  invia: inviaPosizioneCoda
});

// ── Finestra: riquadro "📱 Dati sul telefono" ───────────────────────
async function disegnaDatiTelefono() {
  const box = ge('cof-telefono');
  if (!box) return;
  if (!lettureTelefonoPossibili()) { box.innerHTML = ''; return; }
  let letture = 0, attestati = [], aperture = [];
  try {
    await potaLettureTelefono();
    const chiave = await chiaveLetture();
    const u = utenteCoda();
    letture = await operazioneLetture('letture', 'readonly', function(s) { return s.count(); });
    const recs = (await operazioneLetture('attestati', 'readonly', function(s) { return s.getAll(); })) || [];
    for (const r of recs) {
      if (r.utente_id !== u.id) continue;
      const m = chiave ? await metaAttestato(chiave, r) : null;
      attestati.push({ nome: (m && m.nome) || 'attestato', fine: r.salvato_il + LETTURE_VALIDE_MS });
    }
    const ap = ((await operazioneLetture('aperture', 'readonly', function(s) { return s.getAll(); })) || [])
      .filter(function(x) { return x.utente_id === u.id; }).sort(function(a, b) { return b.quando - a.quando; }).slice(0, 10);
    for (const x of ap) {
      try { aperture.push(Object.assign({ quando: x.quando }, JSON.parse(TESTO_DECIFRA.decode(await decifraLettura(chiave, 'apertura|' + x.id, x.iv, x.dati))))); } catch (e) { /* chiave di un'altra sessione */ }
    }
  } catch (e) { box.innerHTML = ''; return; }
  const quando = function(ms) { return new Date(ms).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };
  attestati.sort(function(a, b) { return a.fine - b.fine; });
  box.innerHTML = '<div style="font-weight:700;margin-bottom:4px">📱 Dati sul telefono (cifrati)</div>' +
    '<div style="font-size:12px;color:var(--m)">' + (letture
      ? letture + (letture === 1 ? ' lettura tenuta' : ' letture tenute') + ': le pagine aperte con la rete si vedono senza rete per 7 giorni dall’ultima apertura.'
      : 'Nessuna pagina tenuta sul telefono: aprile una volta con la rete.') + '</div>' +
    (attestati.length
      ? '<div style="font-size:12px;margin-top:6px"><b>Attestati</b> (si aprono senza rete fino a):<br>' +
        attestati.map(function(a) { return '🪪 ' + esc(a.nome) + ' · fino al ' + esc(quando(a.fine)); }).join('<br>') + '</div>'
      : '') +
    (aperture.length
      ? '<div style="font-size:12px;margin-top:6px"><b>Aperture registrate</b> (ultime ' + aperture.length + '):<br>' +
        aperture.map(function(a) { return esc(quando(a.quando)) + ' · ' + esc(a.chi) + ' · ' + esc(a.nome) + (a.senza_rete ? ' (senza rete)' : ''); }).join('<br>') + '</div>'
      : '') +
    ((letture || attestati.length)
      ? '<div style="margin-top:8px"><button type="button" class="btn sm" onclick="togliDatiDalTelefono()">🗑️ Togli i dati letti dal telefono</button></div>'
      : '');
}

async function togliDatiDalTelefono() {
  if (!confirm('Togliere dal telefono le pagine e gli attestati tenuti per quando manca la rete?\n\nLe cose ancora da inviare restano.')) return;
  await svuotaLettureOffline();
  toast('Dati letti tolti dal telefono', 'ok');
  disegnaDatiTelefono();
  decoraAttestatiTelefono();
}

{
  const disegnaCodaSenzaTelefono = disegnaCodaOffline;
  // eslint-disable-next-line no-global-assign
  disegnaCodaOffline = async function() {
    const r = await disegnaCodaSenzaTelefono.apply(this, arguments);
    if (ge('m-coda-offline') && ge('m-coda-offline').classList.contains('on')) await disegnaDatiTelefono();
    return r;
  };
}

// All'avvio: pulizia di quello che ha più di 7 giorni
{
  const avviaCodaSenzaLetture = avviaCodaOffline;
  // eslint-disable-next-line no-global-assign
  avviaCodaOffline = function() {
    const r = avviaCodaSenzaLetture.apply(this, arguments);
    if (lettureTelefonoPossibili() && !LETTURE.potate) {
      LETTURE.potate = true;
      setTimeout(function() { potaLettureTelefono(); }, 4000);
    }
    return r;
  };
}
