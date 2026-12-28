// =====================================================================
// F24.7 — CASISTICA IN APP E PULSANTE «🙋 HO UN PROBLEMA» (sql/381).
// (caricato dopo js/193, prima di js/19-init)
// 1. PULSANTE «🙋 Ho un problema» in cima alla dashboard di ogni ruolo
//    (sopra «📌 Cosa tocca a me»; le altre schede lo montano nei loro
//    task con htmlBottoneHoUnProblema(contesto)). Apre la finestra con i
//    casi del MIO ruolo (tabella casistica: ognuno legge solo i suoi,
//    RLS) filtrati sulla pagina aperta (paginaApertaId di js/47 →
//    schede di contesto), poi «Tutti i tuoi casi» con la ricerca. Ogni
//    caso: cosa fare passo per passo, chi viene avvisato, entro quando, i
//    bottoni delle pagine collegate; se la funzione arriva con un
//    rilascio successivo il COMPORTAMENTO PROVVISORIO e la data prevista.
// 2. Ultima voce sempre «❓ Caso non previsto»: descrizione, foto, cantiere
//    fermo sì/no → segnala_caso_non_previsto = una DOMANDA (F14.15, js/62)
//    al responsabile del ruolo (tecnico → capo tecnico, altri → titolare):
//    4 ore lavorative e avviso URGENTE se il cantiere è fermo, altrimenti
//    1 giorno lavorativo; senza risposta sale al titolare (motore delle
//    scadenze). Foto = allegati della domanda (caricaAllegatiDomanda).
//    Il titolare non lo manda a nessuno: scrive una riga nuova.
// 3. Chiuso il caso (o con la risposta) il titolare lo trasforma in una
//    riga nuova della casistica con un tasto e la corregge.
// 4. INFO: casistica consultabile per ruolo con la ricerca (riquadro
//    .casistica-guida nella guida di ogni ruolo); il titolare la modifica.
// 5. REPORT DEL VENERDÌ (js/190): sezione «🙋 Casi non previsti» degli
//    ultimi 7 giorni. Cruscotto (js/193): il caso si apre da qui.
// Senza sql/381 (casistica_attiva non risponde) niente pulsante, niente
// riquadro in Info, nessun errore: il sito resta com'era.
// =====================================================================

const CASISTICA = { attiva: null, casi: null, letti: 0, contesto: null, ricerca: '', guida: {}, mieiCasi: null };
const CASISTICA_VALIDA_MS = 60000;
const RUOLI_CASISTICA = ['titolare', 'segreteria', 'capo_tecnico', 'commerciale', 'rappresentante', 'tecnico', 'ingegnere', 'contabile'];
// Schede di contesto della casistica (stesso elenco del vincolo di sql/381)
const NOMI_SCHEDA_CASISTICA = {
  dashboard: 'Dashboard', progetto: 'Progetto', preventivo: 'Preventivo', commessa: 'Commessa', cantiere: 'Scheda cantiere',
  buono: 'Buono di lavoro', cliente: 'Scheda cliente', fornitore: 'Scheda fornitore', fattura: 'Fattura', persona: 'Scheda persona',
  calendario: 'Calendario', decisioni: 'Decisioni', avviso: 'Avvisi 🔔', richieste: 'Richieste dei clienti', mezzo: 'Scheda mezzo',
  ricerca: 'Ricerca', catalogo: 'Catalogo', impostazioni: 'Impostazioni', info: 'Info', magazzino: 'Magazzino',
  documenti: 'Documenti', firme: 'Da firmare', ovunque: 'Qualunque scheda'
};
// Pagina del sito (js/47) → schede di contesto
const CONTESTI_PAGINA_CASISTICA = {
  'dashboard': ['dashboard'], 'dashboard-rapp': ['dashboard'],
  'progetti': ['progetto'], 'progetto-detail': ['progetto'], 'progetti-da-preventivare': ['progetto'],
  'verifiche-tecniche': ['progetto'], 'sopralluogo': ['progetto'],
  'preventivi': ['preventivo'], 'preventivi-titolare': ['preventivo'], 'preventivi-rapp': ['preventivo'],
  'preventivo-detail': ['preventivo'], 'preventivazione': ['preventivo'], 'gare': ['preventivo'], 'trattative': ['preventivo'],
  'commesse': ['commessa', 'cantiere'], 'commessa-detail': ['commessa', 'cantiere'], 'ore-cantiere': ['cantiere'],
  'richieste-acquisto': ['commessa'],
  'clienti': ['cliente'], 'cliente-detail': ['cliente'], 'presidi': ['cliente', 'buono'],
  'fornitori': ['fornitore'], 'fornitore-detail': ['fornitore'], 'fatture': ['fattura'],
  'scheda-documenti': ['persona'], 'team-subappalti': ['persona'],
  'tecnico': ['buono'], 'interventi': ['buono', 'calendario'], 'calendario-tec': ['calendario', 'buono'],
  'calendario': ['calendario'], 'calendario-team': ['calendario'], 'calendario-ingegnere': ['calendario'],
  'calendario-appuntamenti': ['calendario'], 'piano-mensile': ['calendario'],
  'decisioni': ['decisioni'], 'catalogo': ['catalogo'], 'impostazioni': ['impostazioni'], 'info': ['info'],
  'documenti': ['documenti'], 'certificati-ingegnere': ['firme', 'documenti']
};

// Pagina da aprire per una scheda di contesto (la prima che il ruolo apre)
function paginaSchedaCasistica(scheda) {
  const per = {
    dashboard: [typeof paginaDashboard === 'function' ? paginaDashboard() : 'dashboard'],
    progetto: ['progetti', 'progetti-da-preventivare', 'verifiche-tecniche'],
    preventivo: ['preventivi-rapp', 'preventivi-titolare', 'preventivi'],
    commessa: ['commesse'], cantiere: ['commesse'],
    buono: ['tecnico', 'interventi'], cliente: ['clienti'], fornitore: ['fornitori'], fattura: ['fatture'],
    persona: ['team-subappalti'], calendario: ['calendario-tec', 'calendario-ingegnere', 'calendario-appuntamenti', 'calendario'],
    decisioni: ['decisioni'], catalogo: ['catalogo'], impostazioni: ['impostazioni'], info: ['info'],
    documenti: ['documenti'], firme: ['certificati-ingegnere']
  }[scheda] || [];
  return per.find(function(p) { return ge('pg-' + p) && typeof canAccessPage === 'function' && canAccessPage(p); }) || null;
}

function erroreCasisticaMancante(error) {
  if (!error) return false;
  return ['42P01', 'PGRST205', 'PGRST202', '42883'].includes(error.code) ||
    /(casistica|casi_non_previsti).*(does not exist|schema cache|not find)|could not find the function/i.test(String(error.message || ''));
}

async function casisticaDisponibile() {
  if (CASISTICA.attiva !== null) return CASISTICA.attiva;
  if (typeof db === 'undefined' || !db) return false;
  try {
    const { data, error } = await db.rpc('casistica_attiva');
    CASISTICA.attiva = !error && data === true;
  } catch (e) {
    return false;   // rete: si riprova alla prossima occasione
  }
  return CASISTICA.attiva;
}

// Tutti i casi che il database mi fa leggere (il mio ruolo; il titolare
// tutti, anche gli spenti). Memoria di 60 secondi.
async function leggiCasistica(forza) {
  if (!forza && CASISTICA.casi && Date.now() - CASISTICA.letti < CASISTICA_VALIDA_MS) return CASISTICA.casi;
  const { data, error } = await db.from('casistica').select('*').order('ordine', { ascending: true }).limit(2000);
  if (error) {
    if (erroreCasisticaMancante(error)) CASISTICA.attiva = false;
    console.warn('Casistica:', error.message);
    return null;
  }
  CASISTICA.casi = data || [];
  CASISTICA.letti = Date.now();
  return CASISTICA.casi;
}

function casiDelRuolo(elenco, ruolo, ancheSpenti) {
  return (elenco || []).filter(function(c) { return (ancheSpenti || c.attivo) && (c.ruoli || []).includes(ruolo); });
}

function testoRicercaCaso(c) {
  return [c.codice, c.caso, c.passi, c.provvisorio, c.dove, c.avvisati, c.entro, c.area, c.ruolo_piano].join(' ').toLowerCase();
}

function filtraCasiRicerca(elenco, testo) {
  const parole = String(testo || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!parole.length) return elenco;
  return elenco.filter(function(c) { const t = testoRicercaCaso(c); return parole.every(function(p) { return t.includes(p); }); });
}

function dataCasistica(iso) {
  if (!iso) return '';
  try { return typeof fd === 'function' ? fd(iso) : new Date(iso).toLocaleDateString('it-IT'); } catch (e) { return iso; }
}

function dataOraCasistica(iso) {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString('it-IT', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return iso; }
}

// Un caso: riga che si apre con cosa fare, provvisorio, avvisati, entro, pagine
function htmlCasoCasistica(c, opzioni) {
  opzioni = opzioni || {};
  const pagine = (c.schede || []).map(function(s) { return { s: s, p: paginaSchedaCasistica(s) }; })
    .filter(function(x) { return x.p && x.p !== (typeof paginaApertaId === 'function' ? paginaApertaId() : ''); })
    .filter(function(x, i, a) { return a.findIndex(function(y) { return y.p === x.p; }) === i; });
  const bottoni = opzioni.senzaPagine ? [] : pagine.map(function(x) {
    return '<button type="button" class="btn sm" onclick="vaiPaginaCasistica(\'' + esc(x.p) + '\')">Vai a ' + esc(NOMI_SCHEDA_CASISTICA[x.s] || x.s) + ' ›</button>';
  });
  if ((c.schede || []).includes('avviso') && typeof apriAvvisi === 'function' && !opzioni.senzaPagine) {
    bottoni.push('<button type="button" class="btn sm" onclick="closeM(\'m-hup\');apriAvvisi()">🔔 Avvisi ›</button>');
  }
  if (opzioni.modifica) bottoni.push('<button type="button" class="btn sm" onclick="apriEditorCasistica(' + Number(c.id) + ')">✏️ Modifica</button>');
  const provvisorio = c.disponibile_da
    ? '<div class="al2 w" style="margin:6px 0">⏳ <b>Dal ' + esc(c.disponibile_da) + '</b>' +
        (c.disponibile_il ? ' (data prevista ' + esc(dataCasistica(c.disponibile_il)) + ')' : '') +
        '. Fino ad allora: ' + esc(c.provvisorio || 'come oggi.') + '</div>'
    : '';
  return '<details class="hup-caso' + (c.attivo ? '' : ' spento') + '" data-caso="' + Number(c.id) + '">' +
    '<summary><span class="hup-codice">' + esc(c.codice) + '</span> ' + esc(c.caso) +
      (c.disponibile_da ? ' <span class="hup-etichetta">dal ' + esc(c.disponibile_da) + '</span>' : '') +
      (c.attivo ? '' : ' <span class="hup-etichetta">spento</span>') + '</summary>' +
    '<div class="hup-corpo">' +
      (opzioni.conRuolo ? '<div class="hup-meta">' + esc(c.ruolo_piano) + (c.area ? ' · Area ' + esc(c.area) : '') + '</div>' : '') +
      provvisorio +
      '<div class="hup-passi">' + (c.disponibile_da ? '<b>Poi:</b> ' : '') + esc(c.passi) + '</div>' +
      (c.avvisati ? '<div class="hup-meta">🔔 Chi viene avvisato: ' + esc(c.avvisati) + '</div>' : '') +
      (c.entro ? '<div class="hup-meta">⏱️ Entro: ' + esc(c.entro) + '</div>' : '') +
      (c.dove ? '<div class="hup-meta">📍 Dove: ' + esc(c.dove) + '</div>' : '') +
      (opzioni.modifica ? '<div class="hup-meta">Versione ' + Number(c.versione || 1) + (c.aggiornato_da_nome ? ' · ' + esc(c.aggiornato_da_nome) + ' ' + esc(dataCasistica(c.aggiornato_il)) : '') + '</div>' : '') +
      (bottoni.length ? '<div class="hup-azioni">' + bottoni.join('') + '</div>' : '') +
    '</div></details>';
}

function vaiPaginaCasistica(pagina) {
  closeM('m-hup');
  if (pagina && canAccessPage(pagina)) gotoPage(pagina);
}

// ── Pulsante ────────────────────────────────────────────────────────
// Per le altre schede (task successivi): '<div class="hup-barra">' + htmlBottoneHoUnProblema('commessa') + '</div>'
function htmlBottoneHoUnProblema(contesto) {
  return '<button type="button" class="btn sm hup-btn" onclick="apriHoUnProblema(' + (contesto ? '\'' + esc(contesto) + '\'' : '') + ')">🙋 Ho un problema</button>';
}

async function montaHoUnProblemaDashboard() {
  try {
    if (typeof BOX_TOCCA_A_ME === 'undefined' || typeof ROLE === 'undefined') return;
    const box = ge(BOX_TOCCA_A_ME[ROLE] || '');
    if (!box || ge('hup-barra-' + box.id)) return;
    if (!(await casisticaDisponibile())) return;
    if (ge('hup-barra-' + box.id)) return;
    box.insertAdjacentHTML('beforebegin', '<div class="hup-barra" id="hup-barra-' + esc(box.id) + '">' + htmlBottoneHoUnProblema('dashboard') + '</div>');
  } catch (e) { console.warn('Ho un problema:', e); }
}

if (typeof caricaToccaAMe === 'function') {
  const caricaToccaAMePrimaCasistica = caricaToccaAMe;
  // eslint-disable-next-line no-global-assign
  caricaToccaAMe = function() {
    montaHoUnProblemaDashboard();
    return caricaToccaAMePrimaCasistica.apply(this, arguments);
  };
}

// ── Finestre ────────────────────────────────────────────────────────
function preparaFinestreCasistica() {
  if (ge('m-hup')) return;
  document.body.insertAdjacentHTML('beforeend',
    '<div class="mbg" id="m-hup"><div class="modal" style="max-width:640px">' +
      '<div class="mh"><span>🙋 Ho un problema</span><button class="mx" onclick="closeM(\'m-hup\')">✕</button></div>' +
      '<div id="hup-contenuto"><div class="load">Caricamento...</div></div>' +
      '<div class="ma"><button class="btn" onclick="closeM(\'m-hup\')">Chiudi</button></div>' +
    '</div></div>' +
    '<div class="mbg" id="m-hup-nuovo"><div class="modal" style="max-width:560px">' +
      '<div class="mh"><span>❓ Caso non previsto</span><button class="mx" onclick="closeM(\'m-hup-nuovo\')">✕</button></div>' +
      '<input type="hidden" id="hupn-pagina">' +
      '<div class="al2 i" style="margin-bottom:10px" id="hupn-a-chi"></div>' +
      '<div class="f"><label>Cosa succede *</label><textarea id="hupn-testo" rows="4" maxlength="1900" placeholder="es. Manca il collare per la tubazione DN 50: la squadra non può andare avanti"></textarea></div>' +
      '<div class="f"><label>Riferimento (scheda, cliente, commessa)</label><input type="text" id="hupn-rif" maxlength="200"></div>' +
      '<div class="f"><label>Il cantiere è fermo? *</label>' +
        '<div class="hup-scelta"><label><input type="radio" name="hupn-fermo" value="si" onchange="aggiornaTempoCasoNonPrevisto()"> 🚧 Sì, il cantiere è fermo</label>' +
        '<label><input type="radio" name="hupn-fermo" value="no" onchange="aggiornaTempoCasoNonPrevisto()"> No</label></div></div>' +
      '<div id="hupn-tempo" style="font-size:12px;color:var(--m);margin:-4px 0 8px"></div>' +
      '<div class="f"><label>Foto (facoltative, max 20 MB l\'una)</label><input type="file" id="hupn-foto" accept="image/*" multiple></div>' +
      '<div class="ma"><button class="btn" onclick="closeM(\'m-hup-nuovo\')">Annulla</button>' +
      '<button class="btn p" id="hupn-invia" onclick="inviaCasoNonPrevisto()">📨 Invia</button></div>' +
    '</div></div>' +
    '<div class="mbg" id="m-hup-caso"><div class="modal" style="max-width:600px">' +
      '<div class="mh"><span>🙋 Caso non previsto</span><button class="mx" onclick="closeM(\'m-hup-caso\')">✕</button></div>' +
      '<div id="hupc-contenuto"></div>' +
      '<div class="ma"><button class="btn" onclick="closeM(\'m-hup-caso\')">Chiudi</button></div>' +
    '</div></div>' +
    '<div class="mbg" id="m-casistica-caso"><div class="modal" style="max-width:640px">' +
      '<div class="mh"><span id="csc-titolo">✏️ Caso della casistica</span><button class="mx" onclick="closeM(\'m-casistica-caso\')">✕</button></div>' +
      '<input type="hidden" id="csc-id">' +
      '<div class="fr"><div class="f"><label>Codice</label><input type="text" id="csc-codice" maxlength="8" placeholder="vuoto = N…"></div>' +
        '<div class="f"><label>Ruolo nel piano</label><input type="text" id="csc-ruolo-piano" maxlength="80" placeholder="es. Capo Operativo"></div></div>' +
      '<div class="f"><label>Ruoli del gestionale *</label><div class="hup-scelta" id="csc-ruoli"></div></div>' +
      '<div class="f"><label>Schede dove compare</label><div class="hup-scelta" id="csc-schede"></div></div>' +
      '<div class="f"><label>Caso *</label><input type="text" id="csc-caso" maxlength="500"></div>' +
      '<div class="f"><label>Cosa fare, passo per passo *</label><textarea id="csc-passi" rows="4" maxlength="3000"></textarea></div>' +
      '<div class="fr"><div class="f"><label>Disponibile da (rilascio; vuoto = già oggi)</label><input type="text" id="csc-disponibile" maxlength="80" placeholder="es. secondo rilascio"></div>' +
        '<div class="f"><label>Data prevista</label><input type="date" id="csc-disponibile-il"></div></div>' +
      '<div class="f"><label>Comportamento provvisorio (finché la funzione non c\'è)</label><textarea id="csc-provvisorio" rows="2" maxlength="2000"></textarea></div>' +
      '<div class="fr"><div class="f"><label>Chi viene avvisato</label><input type="text" id="csc-avvisati" maxlength="500"></div>' +
        '<div class="f"><label>Entro quando</label><input type="text" id="csc-entro" maxlength="200"></div></div>' +
      '<div class="f"><label>Dove nel gestionale</label><input type="text" id="csc-dove" maxlength="500"></div>' +
      '<div class="f"><label><input type="checkbox" id="csc-attivo"> Attivo (lo vedono i ruoli scelti)</label></div>' +
      '<div class="ma"><button class="btn" onclick="closeM(\'m-casistica-caso\')">Annulla</button>' +
      '<button class="btn p" id="csc-salva" onclick="salvaEditorCasistica()">💾 Salva</button></div>' +
    '</div></div>');
  ['m-hup', 'm-hup-nuovo', 'm-hup-caso', 'm-casistica-caso'].forEach(function(id) {
    const m = ge(id);
    m.addEventListener('click', function(e) { if (e.target === m) m.classList.remove('on'); });
  });
}

// Schede di contesto della pagina aperta (o del contesto dato dalla scheda)
function contestiCasistica(contesto) {
  const pagina = typeof paginaApertaId === 'function' ? paginaApertaId() : null;
  const da = contesto ? [contesto] : (CONTESTI_PAGINA_CASISTICA[pagina] || []);
  return da.concat(da.includes('commessa') ? ['cantiere'] : []).filter(function(x, i, a) { return a.indexOf(x) === i; });
}

async function apriHoUnProblema(contesto) {
  preparaFinestreCasistica();
  CASISTICA.contesto = contesto || null;
  CASISTICA.ricerca = '';
  ge('hup-contenuto').innerHTML = '<div class="load">Caricamento...</div>';
  openM('m-hup');
  await disegnaHoUnProblema();
}

async function disegnaHoUnProblema() {
  const box = ge('hup-contenuto');
  if (!box) return;
  const elenco = await leggiCasistica(false);
  if (!elenco) { box.innerHTML = '<div class="empty">La casistica non è leggibile ora: riprova tra poco.</div>'; return; }
  const miei = casiDelRuolo(elenco, ROLE, false);
  const contesti = contestiCasistica(CASISTICA.contesto);
  const qui = miei.filter(function(c) { return (c.schede || []).some(function(s) { return s === 'ovunque' || contesti.includes(s); }); });
  const nomePagina = contesti.length ? contesti.map(function(s) { return NOMI_SCHEDA_CASISTICA[s] || s; }).join(', ') : 'questa pagina';
  box.innerHTML =
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">I casi del tuo ruolo (' + esc(etichettaRuolo(ROLE)) + ') approvati dal titolare: tocca un caso per leggere cosa fare. Se il tuo caso non c\'è, l\'ultima voce è <b>❓ Caso non previsto</b>.</div>' +
    '<input type="search" id="hup-cerca" class="hup-cerca" placeholder="🔍 Cerca tra i tuoi ' + miei.length + ' casi (es. furto, assenza, ordine)" oninput="cercaHoUnProblema(this.value)">' +
    '<div id="hup-risultati"></div>' +
    '<div class="hup-sez-tit">❓ Caso non previsto</div>' +
    '<div class="hup-nonprev">' + htmlVoceCasoNonPrevisto() + '</div>' +
    '<div id="hup-miei-casi"></div>';
  disegnaRisultatiHoUnProblema(miei, qui, nomePagina);
  disegnaMieiCasiNonPrevisti();
}

function disegnaRisultatiHoUnProblema(miei, qui, nomePagina) {
  const box = ge('hup-risultati');
  if (!box) return;
  CASISTICA.ultimi = { miei: miei, qui: qui, nomePagina: nomePagina };
  if (CASISTICA.ricerca) {
    const trovati = filtraCasiRicerca(miei, CASISTICA.ricerca);
    box.innerHTML = '<div class="hup-sez-tit">🔍 Trovati: ' + trovati.length + '</div>' +
      (trovati.length ? trovati.map(function(c) { return htmlCasoCasistica(c); }).join('') : '<div class="empty" style="padding:10px">Nessun caso con queste parole: usa «❓ Caso non previsto» qui sotto.</div>');
    return;
  }
  const altri = miei.filter(function(c) { return !qui.includes(c); });
  box.innerHTML =
    '<div class="hup-sez-tit">📍 Su ' + esc(nomePagina) + ' (' + qui.length + ')</div>' +
    (qui.length ? qui.map(function(c) { return htmlCasoCasistica(c); }).join('') : '<div class="empty" style="padding:8px">Nessun caso per questa pagina: cerca qui sopra o apri tutti i tuoi casi.</div>') +
    (altri.length ? '<details class="hup-tutti"><summary>▾ Tutti i tuoi casi (' + miei.length + ')</summary>' + miei.map(function(c) { return htmlCasoCasistica(c); }).join('') + '</details>' : '');
}

function cercaHoUnProblema(testo) {
  CASISTICA.ricerca = String(testo || '').trim();
  const u = CASISTICA.ultimi;
  if (u) disegnaRisultatiHoUnProblema(u.miei, u.qui, u.nomePagina);
}

function htmlVoceCasoNonPrevisto() {
  if (ROLE === 'titolare') {
    return '<div style="font-size:12px;margin-bottom:6px">Sei il titolare: un caso nuovo lo scrivi direttamente come riga della casistica.</div>' +
      '<button type="button" class="btn sm p" onclick="apriEditorCasistica(null)">✏️ Scrivi un caso nuovo</button> ' +
      '<button type="button" class="btn sm" onclick="apriCasiNonPrevistiTitolare()">🙋 Casi non previsti dei dipendenti</button>';
  }
  return '<div style="font-size:12px;margin-bottom:6px">Descrivi cosa succede (con le foto): arriva come domanda al ' + esc(responsabileCasistica()) +
    ', con l\'avviso urgente se il cantiere è fermo.</div>' +
    '<button type="button" class="btn sm p" onclick="apriCasoNonPrevisto()">❓ Caso non previsto</button>';
}

function responsabileCasistica() {
  return ROLE === 'tecnico' ? 'capo tecnico' : 'titolare';
}

// ── Caso non previsto ───────────────────────────────────────────────
function riferimentoPaginaCasistica() {
  const pg = document.querySelector('.page.on');
  // titolo della scheda aperta (es. «📁 Commessa 2026-015»); in dashboard niente (c'è il saluto)
  if (!pg || /^pg-dashboard/.test(pg.id)) return '';
  const t = pg.querySelector('.st');
  const testo = t ? String(t.textContent || '').replace(/\s+/g, ' ').trim() : '';
  return testo.slice(0, 200);
}

function apriCasoNonPrevisto() {
  preparaFinestreCasistica();
  ge('hupn-pagina').value = (typeof paginaApertaId === 'function' ? paginaApertaId() : '') || '';
  ge('hupn-testo').value = '';
  ge('hupn-rif').value = riferimentoPaginaCasistica();
  ge('hupn-foto').value = '';
  document.querySelectorAll('input[name="hupn-fermo"]').forEach(function(r) { r.checked = false; });
  ge('hupn-a-chi').textContent = 'Arriva come domanda al ' + responsabileCasistica() + ': lo trova nella campanella 🔔 e in «Domande per me». Senza risposta in tempo arriva al titolare.';
  aggiornaTempoCasoNonPrevisto();
  ge('hupn-invia').disabled = false;
  openM('m-hup-nuovo');
  setTimeout(function() { ge('hupn-testo').focus(); }, 50);
}

function sceltaFermoCasistica() {
  const r = document.querySelector('input[name="hupn-fermo"]:checked');
  return r ? r.value : '';
}

function aggiornaTempoCasoNonPrevisto() {
  const el = ge('hupn-tempo');
  if (!el) return;
  const scelta = sceltaFermoCasistica();
  const regola = function(chiave, pred) {
    const v = typeof leggiRegolaSubito === 'function' ? Number(leggiRegolaSubito(chiave)) : NaN;
    return isFinite(v) && v > 0 ? v : pred;
  };
  if (scelta === 'si') {
    const ore = regola('caso_non_previsto_cantiere_ore', 4);
    el.innerHTML = '🚨 Avviso urgente (notifica sul telefono) al ' + esc(responsabileCasistica()) + '; risposta attesa entro <b>' + ore + ' ore lavorative</b>, poi al titolare.';
  } else if (scelta === 'no') {
    const gg = regola('caso_non_previsto_gg', 1);
    el.innerHTML = 'Risposta attesa entro <b>' + gg + ' giorn' + (gg === 1 ? 'o lavorativo' : 'i lavorativi') + '</b>, poi al titolare.';
  } else {
    el.textContent = '';
  }
}

async function inviaCasoNonPrevisto() {
  const testo = ge('hupn-testo').value.trim();
  const scelta = sceltaFermoCasistica();
  if (testo.length < 3) { toast('Scrivi cosa succede', 'err'); return; }
  if (!scelta) { toast('Dì se il cantiere è fermo (sì o no)', 'err'); return; }
  const foto = ge('hupn-foto');
  if (typeof fileTroppoGrandiDomanda === 'function') {
    const troppo = fileTroppoGrandiDomanda(foto);
    if (troppo) { toast(troppo, 'err'); return; }
  }
  const btn = ge('hupn-invia');
  btn.disabled = true;
  try {
    const { data, error } = await db.rpc('segnala_caso_non_previsto', {
      p_descrizione: testo, p_cantiere_fermo: scelta === 'si',
      p_pagina: ge('hupn-pagina').value || null, p_riferimento: ge('hupn-rif').value.trim() || null
    });
    if (error) throw error;
    let falliti = 0;
    if (foto && foto.files && foto.files.length && data && data.domanda_id && typeof caricaAllegatiDomanda === 'function') {
      falliti = await caricaAllegatiDomanda(data.domanda_id, foto);
    }
    closeM('m-hup-nuovo');
    toast('Inviato al ' + (data && data.a_ruolo === 'capo_tecnico' ? 'capo tecnico' : 'titolare') +
      (data && data.scadenza ? ': risposta attesa entro ' + dataOraCasistica(data.scadenza) : '') +
      (falliti ? '. ' + falliti + (falliti === 1 ? ' foto non caricata' : ' foto non caricate') : ''), falliti ? 'err' : 'ok');
    if (typeof DOMANDE !== 'undefined') DOMANDE.mie = null;
    CASISTICA.mieiCasi = null;
    disegnaMieiCasiNonPrevisti();
  } catch (e) {
    toast('Non inviato: ' + (e.message || e), 'err');
  } finally {
    btn.disabled = false;
  }
}

async function leggiCasiNonPrevisti(soloMiei, giorni) {
  let q = db.from('casi_non_previsti')
    .select('id, segnalato_da, segnalato_da_nome, segnalato_da_ruolo, a_ruolo, pagina, riferimento, descrizione, cantiere_fermo, domanda_id, casistica_id, trasformato_il, creato_il, domande(id, stato, scadenza, risposta, risposta_da_nome, risposta_il)')
    .order('creato_il', { ascending: false }).limit(200);
  if (soloMiei && typeof ME !== 'undefined' && ME && ME.id) q = q.eq('segnalato_da', ME.id);
  if (giorni) q = q.gte('creato_il', aggiungiGiorniISO(dataLocaleISO(), -giorni) + 'T00:00:00');
  const { data, error } = await q;
  if (error) { console.warn('Casi non previsti:', error.message); return null; }
  return data || [];
}

function statoCasoNonPrevisto(k) {
  const d = k.domande || {};
  if (k.casistica_id) return { testo: '📚 Nella casistica', colore: '#16a34a' };
  if (d.stato === 'chiusa') return { testo: '✅ Chiuso', colore: '#16a34a' };
  if (d.stato === 'risposta') return { testo: '💬 Risposta arrivata', colore: '#2563eb' };
  if (d.scadenza && new Date(d.scadenza).getTime() < Date.now()) return { testo: '⏰ Senza risposta, scaduto: al titolare', colore: '#dc2626' };
  return { testo: '⏳ In attesa di risposta' + (d.scadenza ? ' entro ' + dataOraCasistica(d.scadenza) : ''), colore: '#d97706' };
}

function htmlCasoNonPrevisto(k, conTitolare, senzaApri) {
  const st = statoCasoNonPrevisto(k);
  const d = k.domande || {};
  const azioni = senzaApri ? [] : ['<button type="button" class="btn sm" onclick="apriSchedaCasoNonPrevisto(\'' + esc(k.id) + '\')">Apri</button>'];
  if (conTitolare && ROLE === 'titolare' && !k.casistica_id && d.stato && d.stato !== 'aperta') {
    azioni.push('<button type="button" class="btn sm p" onclick="trasformaCasoInCasistica(\'' + esc(k.id) + '\')">📚 Nuova riga della casistica</button>');
  }
  return '<div class="hup-nonprev-riga" style="border-left-color:' + st.colore + '">' +
    '<div class="hup-meta">' + (conTitolare ? '<b>' + esc(k.segnalato_da_nome || '—') + '</b> (' + esc(etichettaRuolo(k.segnalato_da_ruolo)) + ') · ' : '') +
      esc(dataOraCasistica(k.creato_il)) + (k.cantiere_fermo ? ' · <b style="color:var(--r)">🚧 cantiere fermo</b>' : '') + (k.riferimento ? ' · ' + esc(k.riferimento) : '') + '</div>' +
    '<div style="white-space:pre-wrap;margin:4px 0">' + esc(k.descrizione) + '</div>' +
    (d.risposta ? '<div class="al2 i" style="white-space:pre-wrap;margin:4px 0"><b>💬 ' + esc(d.risposta_da_nome || '') + '</b>: ' + esc(d.risposta) + '</div>' : '') +
    '<div class="hup-meta">' + esc(st.testo) + '</div>' +
    (azioni.length ? '<div class="hup-azioni">' + azioni.join('') + '</div>' : '') +
  '</div>';
}

async function disegnaMieiCasiNonPrevisti() {
  const box = ge('hup-miei-casi');
  if (!box || ROLE === 'titolare') { if (box) box.innerHTML = ''; return; }
  const elenco = await leggiCasiNonPrevisti(true, 60);
  if (!elenco || !elenco.length) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="hup-sez-tit">🗂 I tuoi casi non previsti (ultimi 60 giorni)</div>' +
    (typeof listaCorta === 'function' ? listaCorta(elenco.map(function(k) { return htmlCasoNonPrevisto(k, false); }), 5) : elenco.map(function(k) { return htmlCasoNonPrevisto(k, false); }).join(''));
}

// Il caso con la sua domanda (Rispondi / Chiudi di js/62)
async function apriSchedaCasoNonPrevisto(id) {
  preparaFinestreCasistica();
  const box = ge('hupc-contenuto');
  box.innerHTML = '<div class="load">Caricamento...</div>';
  openM('m-hup-caso');
  const { data, error } = await db.from('casi_non_previsti')
    .select('id, segnalato_da, segnalato_da_nome, segnalato_da_ruolo, a_ruolo, pagina, riferimento, descrizione, cantiere_fermo, domanda_id, casistica_id, trasformato_il, creato_il, domande(id, stato, scadenza, risposta, risposta_da_nome, risposta_il)')
    .eq('id', id).maybeSingle();
  if (error || !data) { box.innerHTML = '<div class="empty">Caso non leggibile: non è tuo o del tuo ruolo, oppure non esiste più.</div>'; return; }
  let domanda = '';
  if (data.domanda_id && typeof leggiDomanda === 'function' && typeof htmlDomanda === 'function') {
    const d = await leggiDomanda(data.domanda_id);
    if (d) domanda = '<div class="hup-sez-tit">❓ La domanda</div>' + htmlDomanda(d, '', false);
    // «💬 Rispondi» e «✓ Chiudi» di js/62 si aprono sopra questa finestra
    if (typeof preparaFinestreDomande === 'function') {
      preparaFinestreDomande();
      ['m-domanda-risposta', 'm-domanda'].forEach(function(idm) { const m = ge(idm); if (m) document.body.appendChild(m); });
    }
  }
  box.innerHTML = htmlCasoNonPrevisto(data, true, true) + domanda;
}

async function apriCasiNonPrevistiTitolare() {
  preparaFinestreCasistica();
  const box = ge('hupc-contenuto');
  box.innerHTML = '<div class="load">Caricamento...</div>';
  openM('m-hup-caso');
  const elenco = await leggiCasiNonPrevisti(false, 90);
  if (!elenco) { box.innerHTML = '<div class="empty">I casi non previsti non sono leggibili ora.</div>'; return; }
  if (!elenco.length) { box.innerHTML = '<div class="empty">Nessun caso non previsto negli ultimi 90 giorni. 🎉</div>'; return; }
  const aperti = elenco.filter(function(k) { return !k.casistica_id && (!k.domande || k.domande.stato === 'aperta'); });
  const daTrasformare = elenco.filter(function(k) { return !k.casistica_id && k.domande && k.domande.stato !== 'aperta'; });
  const fatti = elenco.filter(function(k) { return k.casistica_id; });
  const gruppo = function(titolo, righe) {
    return righe.length ? '<div class="hup-sez-tit">' + titolo + ' (' + righe.length + ')</div>' +
      listaCorta(righe.map(function(k) { return htmlCasoNonPrevisto(k, true); }), 5) : '';
  };
  box.innerHTML = '<div style="font-size:12px;color:var(--m)">Casi non previsti degli ultimi 90 giorni. Chiuso il caso (o con la risposta), «📚 Nuova riga della casistica» lo aggiunge ai casi del ruolo: poi lo correggi.</div>' +
    gruppo('⏳ In attesa di risposta', aperti) + gruppo('📚 Da mettere nella casistica', daTrasformare) + gruppo('✅ Già nella casistica', fatti);
}

async function trasformaCasoInCasistica(id) {
  if (!confirm('Aggiungo il caso alla casistica del ruolo di chi l\'ha scritto? Dopo lo puoi correggere.')) return;
  const { data, error } = await db.rpc('casistica_da_caso_non_previsto', { p_caso: id });
  if (error) { toast('Non aggiunto: ' + error.message, 'err'); return; }
  toast('Caso aggiunto alla casistica: correggilo se serve', 'ok');
  CASISTICA.casi = null;
  closeM('m-hup-caso');
  await apriEditorCasistica(Number(data));
}

// ── Editor della casistica (titolare) ───────────────────────────────
async function apriEditorCasistica(id) {
  if (ROLE !== 'titolare') return;
  preparaFinestreCasistica();
  let c = null;
  if (id) {
    const elenco = await leggiCasistica(true);
    c = (elenco || []).find(function(x) { return Number(x.id) === Number(id); }) || null;
    if (!c) { toast('Caso non trovato', 'err'); return; }
  }
  ge('csc-id').value = c ? String(c.id) : '';
  ge('csc-titolo').textContent = c ? '✏️ Caso ' + c.codice + ' (versione ' + (c.versione || 1) + ')' : '✏️ Caso nuovo della casistica';
  ge('csc-codice').value = c ? c.codice : '';
  ge('csc-ruolo-piano').value = c ? c.ruolo_piano || '' : '';
  ge('csc-ruoli').innerHTML = RUOLI_CASISTICA.map(function(r) {
    return '<label><input type="checkbox" value="' + r + '"' + (c && (c.ruoli || []).includes(r) ? ' checked' : '') + '> ' + esc(etichettaRuolo(r)) + '</label>';
  }).join('');
  ge('csc-schede').innerHTML = Object.keys(NOMI_SCHEDA_CASISTICA).map(function(s) {
    return '<label><input type="checkbox" value="' + s + '"' + (c && (c.schede || []).includes(s) ? ' checked' : '') + '> ' + esc(NOMI_SCHEDA_CASISTICA[s]) + '</label>';
  }).join('');
  ge('csc-caso').value = c ? c.caso : '';
  ge('csc-passi').value = c ? c.passi : '';
  ge('csc-disponibile').value = c ? c.disponibile_da || '' : '';
  ge('csc-disponibile-il').value = c && c.disponibile_il ? c.disponibile_il : '';
  ge('csc-provvisorio').value = c ? c.provvisorio || '' : '';
  ge('csc-avvisati').value = c ? c.avvisati || '' : '';
  ge('csc-entro').value = c ? c.entro || '' : '';
  ge('csc-dove').value = c ? c.dove || '' : '';
  ge('csc-attivo').checked = c ? !!c.attivo : true;
  ge('csc-salva').disabled = false;
  closeM('m-hup');
  openM('m-casistica-caso');
}

async function salvaEditorCasistica() {
  const id = ge('csc-id').value ? Number(ge('csc-id').value) : null;
  const spuntati = function(box) { return Array.from(ge(box).querySelectorAll('input:checked')).map(function(i) { return i.value; }); };
  const dati = {
    codice: ge('csc-codice').value.trim(), ruolo_piano: ge('csc-ruolo-piano').value.trim(),
    ruoli: spuntati('csc-ruoli'), schede: spuntati('csc-schede'),
    caso: ge('csc-caso').value.trim(), passi: ge('csc-passi').value.trim(),
    disponibile_da: ge('csc-disponibile').value.trim(), disponibile_il: ge('csc-disponibile-il').value || '',
    provvisorio: ge('csc-provvisorio').value.trim(), avvisati: ge('csc-avvisati').value.trim(),
    entro: ge('csc-entro').value.trim(), dove: ge('csc-dove').value.trim(), attivo: ge('csc-attivo').checked
  };
  if (!dati.ruoli.length) { toast('Scegli almeno un ruolo', 'err'); return; }
  if (dati.caso.length < 3 || dati.passi.length < 3) { toast('Scrivi il caso e cosa fare', 'err'); return; }
  if (!dati.ruolo_piano) dati.ruolo_piano = dati.ruoli.map(etichettaRuolo).join(', ').slice(0, 80);
  if (id && !dati.codice) delete dati.codice;
  const btn = ge('csc-salva');
  btn.disabled = true;
  try {
    const { error } = await db.rpc('salva_caso_casistica', { p_id: id, p_dati: dati });
    if (error) throw error;
    toast(id ? 'Caso aggiornato' : 'Caso aggiunto alla casistica', 'ok');
    closeM('m-casistica-caso');
    CASISTICA.casi = null;
    document.querySelectorAll('.casistica-guida').forEach(function(b) { if (b.offsetParent !== null) disegnaCasisticaGuida(b); });
  } catch (e) {
    toast('Non salvato: ' + (e.message || e), 'err');
  } finally {
    btn.disabled = false;
  }
}

// ── Info: casistica per ruolo con la ricerca ─────────────────────────
async function riempiCasisticaGuida(guida) {
  const box = guida && guida.querySelector('.casistica-guida');
  if (!box) return;
  if (!(await casisticaDisponibile())) {
    box.innerHTML = '<div class="al2 w">La casistica compare con l\'aggiornamento del database: fino ad allora chiedi al tuo responsabile, come oggi.</div>';
    return;
  }
  await disegnaCasisticaGuida(box);
}

async function disegnaCasisticaGuida(box) {
  const ruolo = box.getAttribute('data-ruolo') || ROLE;
  const titolare = ROLE === 'titolare';
  box.innerHTML = '<div class="load">Caricamento della casistica...</div>';
  const elenco = await leggiCasistica(false);
  if (!elenco) { box.innerHTML = '<div class="al2 w">La casistica non è leggibile ora: riprova più tardi.</div>'; return; }
  const ricerca = CASISTICA.guida[ruolo] || '';
  box.innerHTML =
    '<div class="hup-guida-testa">' +
      '<input type="search" class="hup-cerca" placeholder="🔍 Cerca nella casistica" value="' + esc(ricerca) + '" oninput="cercaCasisticaGuida(this)">' +
      (titolare ? '<label class="hup-meta"><input type="checkbox" class="csg-spenti"' + (CASISTICA.guidaSpenti ? ' checked' : '') + ' onchange="CASISTICA.guidaSpenti=this.checked;disegnaElencoCasisticaGuida(this.closest(\'.casistica-guida\'))"> anche i casi spenti</label>' +
        ' <button type="button" class="btn sm" onclick="apriEditorCasistica(null)">✏️ Caso nuovo</button>' +
        ' <button type="button" class="btn sm" onclick="apriCasiNonPrevistiTitolare()">🙋 Casi non previsti</button>' : '') +
    '</div><div class="csg-elenco"></div>';
  disegnaElencoCasisticaGuida(box);
}

function disegnaElencoCasisticaGuida(box) {
  if (!box) return;
  const ruolo = box.getAttribute('data-ruolo') || ROLE;
  const titolare = ROLE === 'titolare';
  const tutti = casiDelRuolo(CASISTICA.casi || [], ruolo, titolare && CASISTICA.guidaSpenti);
  const trovati = filtraCasiRicerca(tutti, CASISTICA.guida[ruolo] || '');
  const el = box.querySelector('.csg-elenco');
  el.innerHTML = '<div class="hup-meta" style="margin:6px 0">' + (trovati.length === tutti.length ? tutti.length + ' casi' : trovati.length + ' casi su ' + tutti.length) + '</div>' +
    (trovati.length ? trovati.map(function(c) { return htmlCasoCasistica(c, { senzaPagine: true, conRuolo: true, modifica: titolare }); }).join('')
      : '<div class="empty" style="padding:8px">Nessun caso con queste parole.</div>');
}

function cercaCasisticaGuida(input) {
  const box = input.closest('.casistica-guida');
  CASISTICA.guida[box.getAttribute('data-ruolo') || ROLE] = input.value.trim();
  disegnaElencoCasisticaGuida(box);
}

if (typeof loadInfo === 'function') {
  const loadInfoPrimaCasistica = loadInfo;
  // eslint-disable-next-line no-global-assign
  loadInfo = function(ruoloGuida) {
    const r = loadInfoPrimaCasistica.apply(this, arguments);
    try {
      const guida = Array.from(document.querySelectorAll('.guida-ruolo')).find(function(g) { return g.style.display === 'block'; });
      if (guida) riempiCasisticaGuida(guida);
    } catch (e) { console.warn('Casistica in Info:', e); }
    return r;
  };
}

// ── Avvisi e domande: il caso si apre da qui ─────────────────────────
if (typeof registraAzioneRapidaAvviso === 'function') {
  ['domanda', 'scadenza', 'scadenza_risalita'].forEach(function(tipo) {
    registraAzioneRapidaAvviso(tipo, {
      etichetta: '🙋 Apri il caso',
      puo: function(a) { return a.rif_tabella === 'casi_non_previsti' && !!a.rif_id; },
      fai: function(a) { closeM('m-avvisi'); return apriSchedaCasoNonPrevisto(a.rif_id); }
    });
  });
}
if (typeof htmlDomanda === 'function') {
  const htmlDomandaPrimaCasistica = htmlDomanda;
  // eslint-disable-next-line no-global-assign
  htmlDomanda = function(d, contenitoreId, conRecord) {
    const html = htmlDomandaPrimaCasistica.apply(this, arguments);
    if (!d || d.rif_tabella !== 'casi_non_previsti' || !conRecord) return html;
    return html.replace(/<\/div>$/, '<div style="margin-top:6px"><button type="button" class="btn sm" onclick="closeM(\'m-domande-elenco\');apriSchedaCasoNonPrevisto(\'' + esc(d.rif_id) + '\')">🙋 Apri il caso</button></div></div>');
  };
}

// Cruscotto del titolare (js/193): «Caso non previsto» del motore = elenco dei casi
if (typeof apriCasoCruscotto === 'function') {
  const apriCasoCruscottoPrimaCasistica = apriCasoCruscotto;
  // eslint-disable-next-line no-global-assign
  apriCasoCruscotto = function(i) {
    const c = typeof CRUSCOTTO !== 'undefined' && CRUSCOTTO.dati && (CRUSCOTTO.dati.casi || [])[i];
    if (c && c.tipo === 'caso_non_previsto' && /^s/.test(String(c.rif_id)) && CASISTICA.attiva) return apriCasiNonPrevistiTitolare();
    return apriCasoCruscottoPrimaCasistica.apply(this, arguments);
  };
}

// ── Report del venerdì (js/190): casi non previsti degli ultimi 7 giorni ──
if (typeof loadReportVenerdi === 'function') {
  const reportPrimaCasistica = loadReportVenerdi;
  // eslint-disable-next-line no-global-assign
  loadReportVenerdi = async function() {
    const r = await reportPrimaCasistica.apply(this, arguments);
    try {
      if (ROLE !== 'titolare' || !(await casisticaDisponibile())) return r;
      const mio = REPORT_VENERDI.caricamento;
      const righe = await leggiCasiNonPrevisti(false, 7);
      if (mio !== REPORT_VENERDI.caricamento) return r;
      const box = ge('rv-contenuto');
      if (!box || ge('rv-casi-non-previsti')) return r;
      const testo = ['', '6. CASI NON PREVISTI (ultimi 7 giorni)'];
      let corpo;
      if (righe === null) { corpo = vuotoReport('Casi non leggibili ora: riprova con ↻ Aggiorna.'); testo.push('non disponibili'); }
      else if (!righe.length) { corpo = vuotoReport('✅ Nessun caso non previsto negli ultimi 7 giorni.'); testo.push('nessuno'); }
      else {
        const fermi = righe.filter(function(k) { return k.cantiere_fermo; }).length;
        const senza = righe.filter(function(k) { return !k.domande || k.domande.stato === 'aperta'; }).length;
        const scaduti = righe.filter(function(k) { return statoCasoNonPrevisto(k).colore === '#dc2626'; }).length;
        const nella = righe.filter(function(k) { return k.casistica_id; }).length;
        const per = {};
        righe.forEach(function(k) {
          const chiave = (k.segnalato_da_nome || '—') + '|' + k.segnalato_da_ruolo;
          if (!per[chiave]) per[chiave] = { nome: k.segnalato_da_nome || '—', ruolo: k.segnalato_da_ruolo, n: 0, fermi: 0, senza: 0 };
          per[chiave].n++;
          if (k.cantiere_fermo) per[chiave].fermi++;
          if (!k.domande || k.domande.stato === 'aperta') per[chiave].senza++;
        });
        const gruppi = Object.values(per).sort(function(a, b) { return b.n - a.n; });
        corpo = '<div class="rv-sotto2"><b>' + righe.length + '</b> cas' + (righe.length === 1 ? 'o' : 'i') + ' non previst' + (righe.length === 1 ? 'o' : 'i') +
            ' · 🚧 ' + fermi + ' con il cantiere fermo · ⏳ ' + senza + ' senza risposta' + (scaduti ? ' (' + scaduti + ' scadut' + (scaduti === 1 ? 'o' : 'i') + ')' : '') +
            ' · 📚 ' + nella + ' già nella casistica</div>' +
          '<div class="tw"><table><thead><tr><th>Persona</th><th>Ruolo</th><th>Casi</th><th>Cantiere fermo</th><th>Senza risposta</th></tr></thead><tbody>' +
          gruppi.map(function(g) {
            return '<tr><td>' + esc(g.nome) + '</td><td>' + esc(etichettaRuolo(g.ruolo)) + '</td><td>' + g.n + '</td><td>' + g.fermi + '</td><td>' +
              (g.senza ? '<span class="bx berr">' + g.senza + '</span>' : '0') + '</td></tr>';
          }).join('') + '</tbody></table></div>' +
          '<div class="avv-azioni"><button type="button" class="btn sm" onclick="apriCasiNonPrevistiTitolare()">🙋 Apri i casi non previsti ›</button></div>';
        testo.push('Totale ' + righe.length + ': ' + fermi + ' con il cantiere fermo, ' + senza + ' senza risposta' + (scaduti ? ' (' + scaduti + ' scaduti)' : '') + ', ' + nella + ' già nella casistica');
        gruppi.forEach(function(g) { testo.push('- ' + g.nome + ' (' + etichettaRuolo(g.ruolo) + '): ' + g.n + (g.fermi ? ', ' + g.fermi + ' con il cantiere fermo' : '') + (g.senza ? ', ' + g.senza + ' senza risposta' : '')); });
      }
      box.insertAdjacentHTML('beforeend', sezioneReport('rv-casi-non-previsti', '🙋 Casi non previsti', 'Scritti con «Ho un problema» negli ultimi 7 giorni: candidati a diventare righe della casistica.', corpo));
      REPORT_VENERDI.testo += '\n' + testo.join('\n');
      const area = ge('rv-testo');
      if (area) area.value = REPORT_VENERDI.testo;
    } catch (e) { console.warn('Report del venerdì (casi non previsti):', e); }
    return r;
  };
}
