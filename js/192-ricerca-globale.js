// ── F24.4 — RICERCA GLOBALE ──────────────────────────────────────────
// (caricato dopo js/191, prima di js/19-init; avviato da boot in js/01)
// Bottone «🔍 Cerca» nella barra in alto, su ogni pagina e anche da
// telefono (accanto alla campanella). Apre la finestra m-ricerca: si scrive
// (almeno 2 caratteri) e la RPC cerca(testo) di sql/378 risponde con fino a
// 8 risultati per tipo, raggruppati: clienti (anche da P.IVA e codice
// fiscale), sedi, presidi (matricola), preventivi (numero), progetti,
// commesse, fatture (numero), DDT (numero), fornitori, persone.
// Ogni risultato apre la sua scheda con l'indirizzo di F14.1 (apriRottaScheda
// di js/47: stessi controlli di accesso dei link); i presidi aprono la pagina
// Presidi cercata sulla matricola, i DDT la pagina Documenti sul DDT.
// PERMESSI: cerca è SECURITY INVOKER (valgono le RLS di chi cerca) e dà a
// ogni ruolo solo i tipi che si aprono in una pagina sua; il tecnico trova
// solo i presidi dei clienti dei suoi interventi. Nessun importo nei
// risultati. Qui in più si scartano i risultati di pagine non permesse
// (canAccessPage), per sicurezza.
// SENZA sql/378 (ricerca_globale_attiva non risponde) il bottone non
// compare: restano le ricerche delle singole pagine, come prima.

const RICERCA = { attiva: null, timer: null, giro: 0, risultati: [] };
const RICERCA_MIN_CARATTERI = 2;

// Tipi nell'ordine in cui si mostrano; pagina = dove si apre il risultato.
const RICERCA_TIPI = [
  { tipo: 'cliente', nome: 'Clienti', icona: '🧍‍♂️', pagina: 'cliente-detail' },
  { tipo: 'sede', nome: 'Sedi dei clienti', icona: '📍', pagina: 'cliente-detail' },
  { tipo: 'presidio', nome: 'Presidi (matricola)', icona: '🧯', pagina: 'presidi' },
  { tipo: 'preventivo', nome: 'Preventivi', icona: '🧾', pagina: function() { return ROLE === 'rappresentante' ? 'preventivi-rapp' : 'preventivo-detail'; } },
  { tipo: 'progetto', nome: 'Progetti tecnici', icona: '📐', pagina: 'progetto-detail' },
  { tipo: 'commessa', nome: 'Commesse', icona: '📁', pagina: 'commessa-detail' },
  { tipo: 'fattura', nome: 'Fatture', icona: '💰', pagina: 'fatture' },
  { tipo: 'ddt', nome: 'DDT', icona: '🚚', pagina: 'documenti' },
  { tipo: 'fornitore', nome: 'Fornitori', icona: '🏭', pagina: 'fornitore-detail' },
  { tipo: 'persona', nome: 'Persone', icona: '👷', pagina: 'scheda-documenti' }
];

function tipoRicerca(tipo) {
  return RICERCA_TIPI.find(function(t) { return t.tipo === tipo; }) || null;
}

function paginaTipoRicerca(t) {
  return typeof t.pagina === 'function' ? t.pagina() : t.pagina;
}

// ── Avvio (dal boot di js/01, anche con «Entra come») ──────────────────
async function avviaRicercaGlobale() {
  preparaBottoneRicerca();
  const b = ge('nav-cerca');
  if (b) b.style.display = 'none';
  RICERCA.attiva = await ricercaGlobaleDisponibile();
  if (b && RICERCA.attiva) b.style.display = '';
}

async function ricercaGlobaleDisponibile() {
  if (RICERCA.attiva !== null) return RICERCA.attiva;
  try {
    const { data, error } = await db.rpc('ricerca_globale_attiva');
    return !error && data === true;
  } catch (e) {
    return false;
  }
}

function preparaBottoneRicerca() {
  const nr = document.querySelector('#nav .nr');
  if (!nr || ge('nav-cerca')) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.id = 'nav-cerca';
  b.className = 'nav-avvisi nav-cerca';
  b.style.display = 'none';
  b.setAttribute('aria-label', 'Cerca in tutto il gestionale');
  b.title = 'Cerca: cliente, P.IVA, matricola, numero di preventivo, fattura, DDT…';
  b.innerHTML = '🔍<span class="nav-cerca-testo"> Cerca</span>';
  b.onclick = function() { apriRicercaGlobale(); };
  nr.insertBefore(b, nr.firstChild);
}

// ── Finestra ─────────────────────────────────────────────────────────
function apriRicercaGlobale() {
  if (!RICERCA.attiva) return;
  const campo = ge('ricerca-testo');
  openM('m-ricerca');
  if (campo) {
    // subito, non dopo un attimo: chi scrive veloce non perde le prime lettere
    campo.focus();
    campo.select();
    if (campo.value.trim().length >= RICERCA_MIN_CARATTERI) cercaGlobale();
    else mostraSuggerimentoRicerca();
  }
}

function mostraSuggerimentoRicerca() {
  const box = ge('ricerca-risultati');
  if (box) box.innerHTML = '<div class="ricerca-vuota">Scrivi almeno ' + RICERCA_MIN_CARATTERI + ' caratteri: nome del cliente, 3 cifre della P.IVA, matricola del presidio, numero di preventivo, fattura o DDT.</div>';
}

// Scrivendo: aspetta 300 ms dall'ultimo tasto
function ricercaDigitata() {
  clearTimeout(RICERCA.timer);
  RICERCA.timer = setTimeout(cercaGlobale, 300);
}

function ricercaTasto(ev) {
  if (ev.key === 'Enter') {
    ev.preventDefault();
    clearTimeout(RICERCA.timer);
    const primo = document.querySelector('#ricerca-risultati .ricerca-riga');
    if (primo && RICERCA.risultati.length) primo.click();
    else cercaGlobale();
  } else if (ev.key === 'Escape') {
    closeM('m-ricerca');
  }
}

async function cercaGlobale() {
  const box = ge('ricerca-risultati');
  const testo = (v('ricerca-testo') || '').trim();
  const giro = ++RICERCA.giro;
  RICERCA.risultati = [];
  if (!box) return;
  if (testo.length < RICERCA_MIN_CARATTERI) { mostraSuggerimentoRicerca(); return; }
  box.innerHTML = '<div class="load">Ricerca...</div>';
  let ris;
  try {
    ris = await db.rpc('cerca', { p_testo: testo });
  } catch (e) {
    ris = { error: e };
  }
  if (giro !== RICERCA.giro) return; // è arrivata una ricerca più nuova
  if (ris.error) {
    box.innerHTML = '<div class="al2 w">Ricerca non riuscita: controlla la connessione e riprova.</div>';
    box.dataset.testo = testo;
    return;
  }
  const righe = (ris.data || []).filter(function(r) {
    const t = tipoRicerca(r.tipo);
    return t && canAccessPage(paginaTipoRicerca(t));
  });
  RICERCA.risultati = righe;
  disegnaRisultatiRicerca(righe, testo);
}

function disegnaRisultatiRicerca(righe, testo) {
  const box = ge('ricerca-risultati');
  if (!box) return;
  box.dataset.testo = testo; // il testo di cui si vedono i risultati
  if (!righe.length) {
    box.innerHTML = '<div class="ricerca-vuota">Nessun risultato per «' + esc(testo) + '» tra le cose che puoi aprire.</div>';
    return;
  }
  box.innerHTML = RICERCA_TIPI.map(function(t) {
    const delTipo = righe.filter(function(r) { return r.tipo === t.tipo; });
    if (!delTipo.length) return '';
    return '<div class="ricerca-gruppo" data-tipo="' + esc(t.tipo) + '">' +
      '<div class="ricerca-gruppo-tit">' + t.icona + ' ' + esc(t.nome) + ' <span>' + delTipo.length + (delTipo.length >= 8 ? '+' : '') + '</span></div>' +
      delTipo.map(function(r) {
        const i = righe.indexOf(r);
        return '<button type="button" class="ricerca-riga" data-ricerca-indice="' + i + '" onclick="apriRisultatoRicerca(' + i + ')">' +
          '<b>' + esc(r.titolo || '—') + '</b>' +
          (r.dettaglio ? '<small>' + esc(r.dettaglio) + '</small>' : '') +
          '</button>';
      }).join('') +
      '</div>';
  }).join('') +
  (righe.some(function(r, i, tutte) { return tutte.filter(function(x) { return x.tipo === r.tipo; }).length >= 8; })
    ? '<div class="ricerca-vuota">Al massimo 8 risultati per tipo: scrivi qualche lettera in più per restringere.</div>' : '');
}

// ── Apertura di un risultato ───────────────────────────────────────────
async function apriRisultatoRicerca(indice) {
  const r = RICERCA.risultati[indice];
  if (!r) return;
  closeM('m-ricerca');
  if (r.tipo === 'presidio') return apriPresidioDaRicerca(r);
  if (r.tipo === 'ddt') return apriDdtDaRicerca(r);
  const oggetto = r.tipo === 'sede' ? 'cliente' : r.tipo;
  const id = String(r.tipo === 'sede' ? r.apri_id : r.id);
  if (typeof apriRottaScheda !== 'function') { toast('Apertura non disponibile', 'err'); return; }
  await apriRottaScheda({ tipo: 'rotta', oggetto: oggetto, id: id, rotta: '/' + oggetto + '/' + id });
}

// Aspetta una condizione (pagine che caricano i dati da sole), max ms.
function aspettaRicerca(condizione, ms) {
  return new Promise(function(fatto) {
    const fine = Date.now() + (ms || 10000);
    (function prova() {
      let ok = false;
      try { ok = !!condizione(); } catch (e) { ok = false; }
      if (ok || Date.now() > fine) return fatto(ok);
      setTimeout(prova, 120);
    })();
  });
}

// Presidio: pagina Presidi, vista tabella, cercata sulla matricola.
async function apriPresidioDaRicerca(r) {
  const matricola = String(r.titolo || '').replace(/^Matricola\s+/, '');
  const prima = typeof PA !== 'undefined' ? PA : null;
  gotoPage('presidi');
  if (!ge('pg-presidi') || !ge('pg-presidi').classList.contains('on')) return;
  await aspettaRicerca(function() { return typeof PA !== 'undefined' && PA !== prima; }, 15000);
  ['ptipo', 'pstato', 'pcli'].forEach(function(id) { const el = ge(id); if (el) el.value = ''; });
  const campo = ge('psearch');
  if (campo) campo.value = matricola;
  if (typeof filterP === 'function') filterP();
  const tab = document.querySelector('#pg-presidi .tab[onclick*="tc-pt"]');
  if (tab) stab(tab, 'tc-pt');
  toast('Presidio con matricola ' + matricola + ': lo trovi qui sotto', 'ok');
}

// DDT: pagina Documenti, scheda DDT, riga evidenziata.
async function apriDdtDaRicerca(r) {
  gotoPage('documenti');
  if (!ge('pg-documenti') || !ge('pg-documenti').classList.contains('on')) return;
  const tab = document.querySelector('#pg-documenti .tab[onclick*="tc-dd"]');
  if (tab) stab(tab, 'tc-dd');
  const sel = 'tr[data-ddt-id="' + String(r.id).replace(/[^A-Za-z0-9-]/g, '') + '"]';
  const trovata = await aspettaRicerca(function() { return document.querySelector('#dtbody ' + sel); }, 15000);
  const riga = document.querySelector('#dtbody ' + sel);
  if (!trovata || !riga) { toast((r.titolo || 'DDT') + ': non si trova nell\'elenco dei DDT', 'err'); return; }
  riga.classList.add('ricerca-evidenzia');
  riga.scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(function() { riga.classList.remove('ricerca-evidenzia'); }, 4000);
}
