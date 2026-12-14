// ════════════════════════════════════════════════════════════════════
// 163 — F16.24 Editor dei modelli di preventivo (sql/323 solo per Acquisti)
// ════════════════════════════════════════════════════════════════════
// (Il piano diceva js/58-59: numero cambiato da Erika, piano F16 del 03/12;
// il primo libero era 163.)
// La pagina dei modelli c'è già (js/159, F16.20: elenco per lavorazione,
// righe impianto → componente → sottocomponente, formula, condizione,
// versioni bozza/attivo/ritirato, «📄 Nuova versione» = copia, «🧪 Prova su
// una posizione»). Qui solo quello che mancava per scriverli senza la
// programmatrice:
//  1. 🌳 ALBERO delle righe (impianto → componente → sottocomponente, con
//     formula e condizione; un tocco porta alla riga);
//  2. CAMPI DELLA LAVORAZIONE che si toccano per scriverli nella formula o
//     nella condizione su cui si sta scrivendo;
//  3. ⧉ DUPLICA una riga; 📋 COPIA LE RIGHE da un altro modello (anche di
//     un'altra lavorazione: le formule con campi che non ci sono si vedono
//     subito in rosso sotto la riga);
//  4. 🔍 DIFFERENZE con un'altra versione (righe nuove, tolte, cambiate:
//     formula, condizione, prodotto, arrotondamento, obbligatoria), anche
//     prima di salvare: al titolare prima di ✅ Attiva;
//  5. 📂 ANTEPRIMA SU UN PROGETTO VERO: le schede di rilievo e le posizioni
//     di un progetto della lavorazione, con le quantità di questa versione e
//     di quella attiva (solo lettura: nulla cambia nel progetto né nei
//     preventivi);
//  6. avviso «modifiche non salvate» chiudendo la finestra;
//  7. ACQUISTI (commerciale) scrive i modelli SOLO con sql/323: bottone
//     «🧮 Modelli di preventivo» nella pagina Catalogo; crea modelli e nuove
//     versioni (in bozza), cambia le bozze, cancella le bozze sue; attivare e
//     ritirare restano SOLO del titolare (il database lo controlla).
// Nessun blocco nuovo, nessun campo obbligatorio: i flussi di Acquisti
// (preventivi, generazione delle voci) non cambiano.
// Senza sql/319: la finestra non si apre (come prima). Senza sql/323:
// Acquisti fa una sola richiesta (404 di modelli_preventivo_acquisti_attiva)
// aprendo il Catalogo, nessun bottone.
// Agganci (avvolte): verificaModelliPreventivoAttivi, disegnaModelliPreventivo,
// apriModelloPreventivo, disegnaCampiModelloPrev, disegnaRigheModelloPrev,
// campoRigaModelloPrev, salvaModelloPreventivo (js/159), loadPaginaCatalogo
// (js/14, già avvolta da js/157). Usa valoriPosizioneGenera e
// leggiSchedeModelloPreventivo di js/160 se ci sono.
// ════════════════════════════════════════════════════════════════════

const EDITOR_MODELLI = {
  acquisti: null,     // sql/323 eseguito? (solo per Acquisti)
  fuoco: null,        // ultimo campo formula/condizione toccato { i, k }
  progetti: null,     // { lavorazione, elenco } progetti con schede della lavorazione
  evidenzia: null     // timer dell'evidenza della riga
};

// ── Acquisti (sql/323) ──────────────────────────────────────────────────
async function verificaEditorModelliAcquisti() {
  if (EDITOR_MODELLI.acquisti !== null) return EDITOR_MODELLI.acquisti;
  if (typeof ROLE === 'undefined' || ROLE !== 'commerciale') return false;
  try {
    const { data, error } = await db.rpc('modelli_preventivo_acquisti_attiva');
    EDITOR_MODELLI.acquisti = !error && data === true;
  } catch (e) { EDITOR_MODELLI.acquisti = false; }
  if (EDITOR_MODELLI.acquisti && !RUOLI_MODELLI_PREV.includes('commerciale')) RUOLI_MODELLI_PREV.push('commerciale');
  return EDITOR_MODELLI.acquisti;
}

function acquistiNelleModelli() { return typeof ROLE !== 'undefined' && ROLE === 'commerciale'; }

if (typeof verificaModelliPreventivoAttivi === 'function') {
  const verificaModelliPreventivoAttiviSenzaAcquisti = verificaModelliPreventivoAttivi;
  // eslint-disable-next-line no-global-assign
  verificaModelliPreventivoAttivi = async function() {
    if (acquistiNelleModelli() && MODELLI_PREV.attivi === null) {
      MODELLI_PREV.attivi = await verificaEditorModelliAcquisti();
      return MODELLI_PREV.attivi;
    }
    return verificaModelliPreventivoAttiviSenzaAcquisti.apply(this, arguments);
  };
}

// Pagina Catalogo: bottone dei modelli per Acquisti (solo con sql/323)
if (typeof loadPaginaCatalogo === 'function') {
  const loadPaginaCatalogoSenzaModelli = loadPaginaCatalogo;
  // eslint-disable-next-line no-global-assign
  loadPaginaCatalogo = async function() {
    const b = ge('btn-modelli-prev-catalogo');
    if (b) b.style.display = 'none';
    const risultato = await loadPaginaCatalogoSenzaModelli.apply(this, arguments);
    try {
      if (b && acquistiNelleModelli() && await verificaEditorModelliAcquisti()) b.style.display = '';
    } catch (e) { /* come prima */ }
    return risultato;
  };
}

// Acquisti cancella solo le bozze che ha creato lui (sql/323): gli altri
// bottoni «🗑️ Elimina la bozza» non si vedono
function nascondiCancellazioniNonSue() {
  if (!acquistiNelleModelli() || typeof ME === 'undefined' || !ME) return;
  document.querySelectorAll('#mmp-elenco button[onclick^="eliminaBozzaModelloPreventivo"]').forEach(function(b) {
    const m = (MODELLI_PREV.modelli || []).find(function(x) { return x.id === b.dataset.id; });
    if (!m || m.creato_da !== ME.id) b.style.display = 'none';
  });
}

if (typeof disegnaModelliPreventivo === 'function') {
  const disegnaModelliPreventivoSenzaEditor = disegnaModelliPreventivo;
  // eslint-disable-next-line no-global-assign
  disegnaModelliPreventivo = function() {
    const risultato = disegnaModelliPreventivoSenzaEditor.apply(this, arguments);
    try { nascondiCancellazioniNonSue(); } catch (e) { console.warn('Modelli:', e); }
    return risultato;
  };
}

// ── Testi comuni ────────────────────────────────────────────────────────
function testoPulitoEditorModelli(x) {
  return String(x === null || x === undefined ? '' : x).replace(/\s+/g, ' ').trim();
}

function nomeRigaEditorModelli(r) {
  return [r.impianto, r.componente, r.sottocomponente].map(testoPulitoEditorModelli).filter(Boolean).join(' → ') || '—';
}

// ── Modifiche non salvate ───────────────────────────────────────────────
function firmaModelloEditor(nome, nota, righe) {
  return JSON.stringify([testoPulitoEditorModelli(nome), testoPulitoEditorModelli(nota), (righe || []).map(function(r) {
    return [testoPulitoEditorModelli(r.impianto), testoPulitoEditorModelli(r.componente), testoPulitoEditorModelli(r.sottocomponente),
      r.componente_id || null, testoPulitoEditorModelli(pulisciTestoFormulaModello(r.formula)),
      testoPulitoEditorModelli(pulisciTestoFormulaModello(r.condizione)), r.arrotondamento || 'nessuno', !!r.obbligatoria];
  })]);
}

function modificheNonSalvateModelloPrev() {
  const m = MODELLI_PREV.aperto;
  if (!m || !ge('mmp1-nome')) return false;
  const salvato = (MODELLI_PREV.modelli || []).find(function(x) { return x.id === m.id; });
  if (!salvato) return false;
  return firmaModelloEditor(v('mmp1-nome'), v('mmp1-nota'), m.righe) !== firmaModelloEditor(salvato.nome, salvato.nota, salvato.righe);
}

function chiudiModelloPreventivo() {
  if (puoScrivereModelliPrev() && modificheNonSalvateModelloPrev() &&
      !confirm('Ci sono modifiche non salvate in questo modello.\nOK = chiudo e le perdo, Annulla = resto qui (poi «💾 Salva»).')) return;
  closeM('m-modello-preventivo');
}

// ── Apertura del modello: Acquisti, albero, versioni, anteprima ─────────
if (typeof apriModelloPreventivo === 'function') {
  const apriModelloPreventivoSenzaEditor = apriModelloPreventivo;
  // eslint-disable-next-line no-global-assign
  apriModelloPreventivo = async function(id) {
    EDITOR_MODELLI.fuoco = null;
    const risultato = await apriModelloPreventivoSenzaEditor.apply(this, arguments);
    try { preparaEditorModelloPrev(); } catch (e) { console.warn('Editor dei modelli:', e); }
    // Click sul fondo grigio: stessa domanda di × e Chiudi (il listener di
    // openM in js/01 chiuderebbe senza chiedere). In cattura, così parte prima.
    const fondo = ge('m-modello-preventivo');
    if (fondo && !fondo._fuoriEditorModelli) {
      fondo._fuoriEditorModelli = true;
      fondo.addEventListener('click', function(e) {
        if (e.target !== fondo) return;
        e.stopImmediatePropagation();
        chiudiModelloPreventivo();
      }, true);
    }
    return risultato;
  };
}

function preparaEditorModelloPrev() {
  const m = MODELLI_PREV.aperto;
  if (!m || !ge('mmp1-editor')) return;
  // Acquisti: un modello attivo o ritirato non lo cambia (nemmeno la nota)
  if (acquistiNelleModelli() && m.stato !== 'bozza') {
    ge('mmp1-nota').disabled = true;
    ge('mmp1-salva').style.display = 'none';
  } else ge('mmp1-salva').style.display = '';
  const mod = modelloApertoModificabile();
  ge('mmp1-copia-box').style.display = mod ? 'inline-flex' : 'none';
  ge('mmp1-copia-da').innerHTML = '<option value="">— Copia le righe da un altro modello —</option>' +
    (MODELLI_PREV.modelli || []).filter(function(x) { return x.id !== m.id && Array.isArray(x.righe) && x.righe.length; })
      .sort(function(a, b) {
        return (String(b.lavorazione_id) === String(m.lavorazione_id)) - (String(a.lavorazione_id) === String(m.lavorazione_id)) ||
          nomeLavorazioneModelloPrev(a.lavorazione_id).localeCompare(nomeLavorazioneModelloPrev(b.lavorazione_id)) || b.versione - a.versione;
      }).map(function(x) {
        return '<option value="' + esc(x.id) + '">' + esc(nomeLavorazioneModelloPrev(x.lavorazione_id) + ' — versione ' + x.versione +
          ' (' + (STATI_MODELLO_PREV[x.stato] || x.stato) + ', ' + x.righe.length + (x.righe.length === 1 ? ' riga)' : ' righe)')) + '</option>';
      }).join('');
  // versioni della stessa lavorazione da confrontare: di partenza quella attiva
  // (o, se questa è l'attiva, la versione più recente prima di lei)
  const altre = (MODELLI_PREV.modelli || []).filter(function(x) { return x.id !== m.id && String(x.lavorazione_id) === String(m.lavorazione_id); })
    .sort(function(a, b) { return b.versione - a.versione; });
  const attiva = altre.find(function(x) { return x.stato === 'attivo'; });
  const prima = altre.find(function(x) { return x.versione < m.versione; });
  const scelta = attiva || prima || altre[0];
  ge('mmp1-confronto-box').style.display = altre.length ? '' : 'none';
  ge('mmp1-confronto').innerHTML = altre.map(function(x) {
    return '<option value="' + esc(x.id) + '"' + (scelta && scelta.id === x.id ? ' selected' : '') + '>Versione ' + esc(x.versione) +
      ' (' + esc(STATI_MODELLO_PREV[x.stato] || x.stato) + ')' + '</option>';
  }).join('');
  ge('mmp1-differenze').innerHTML = '';
  ge('mmp1-anteprima').innerHTML = '';
  ge('mmp1-progetto').innerHTML = '<option value="">— Scegli il progetto —</option>';
  ge('mmp1-anteprima-box').open = false;
  ge('mmp1-confronto-box').open = false;
  disegnaAlberoModelloPrev();
}

// ── 1. Albero delle righe ───────────────────────────────────────────────
function disegnaAlberoModelloPrev() {
  const box = ge('mmp1-albero');
  const m = MODELLI_PREV.aperto;
  if (!box) return;
  if (!m || !m.righe.length) { box.innerHTML = ''; return; }
  const impianti = [];
  const perImpianto = {};
  m.righe.forEach(function(r, i) {
    const imp = testoPulitoEditorModelli(r.impianto);
    const ki = imp.toLowerCase();
    if (!perImpianto[ki]) { perImpianto[ki] = { nome: imp, componenti: [], perComp: {} }; impianti.push(perImpianto[ki]); }
    const g = perImpianto[ki];
    const comp = testoPulitoEditorModelli(r.componente);
    const kc = comp.toLowerCase();
    if (!g.perComp[kc]) { g.perComp[kc] = { nome: comp, righe: [], sotto: [] }; g.componenti.push(g.perComp[kc]); }
    if (testoPulitoEditorModelli(r.sottocomponente)) g.perComp[kc].sotto.push(i);
    else g.perComp[kc].righe.push(i);
  });
  const riga = function(i, nome, rientro) {
    const r = m.righe[i];
    const errori = controllaRigheModello([r], campiModelloAperto());
    const dettagli = [];
    if (testoPulitoEditorModelli(r.formula)) dettagli.push('<code>' + esc(testoPulitoEditorModelli(r.formula)) + '</code>');
    if (testoPulitoEditorModelli(r.condizione)) dettagli.push('solo se <code>' + esc(testoPulitoEditorModelli(r.condizione)) + '</code>');
    return '<div class="mmp1-albero-riga" data-i="' + i + '" onclick="vaiARigaModelloPrev(+this.dataset.i)" title="Vai alla riga ' + (i + 1) + '" ' +
      'style="cursor:pointer;padding:2px 0 2px ' + (rientro * 18) + 'px;overflow-wrap:anywhere">' +
      (rientro ? '└ ' : '') + '<b>' + (i + 1) + '.</b> ' + esc(nome || '(scrivi il componente)') +
      (r.obbligatoria ? ' <span class="bx bgray">obbligatoria</span>' : '') +
      (r.componente_id ? ' <span title="Prodotto del catalogo collegato">📦</span>' : '') +
      (errori.length ? ' <span style="color:var(--r)" title="' + esc(errori.map(function(e) { return e.errore; }).join(' · ')) + '">⚠️</span>' : '') +
      (dettagli.length ? ' <span style="color:var(--m);font-size:12px">· ' + dettagli.join(' · ') + '</span>' : '') +
    '</div>';
  };
  box.innerHTML = '<details open><summary style="cursor:pointer;font-weight:600">🌳 Albero delle righe (' + m.righe.length + ')</summary>' +
    '<div style="font-size:13px;margin-top:6px">' + impianti.map(function(g) {
      return '<div style="margin-bottom:6px"><div style="font-weight:700">' + esc(g.nome || 'Senza impianto') + '</div>' +
        g.componenti.map(function(c) {
          let out = c.righe.map(function(i) { return riga(i, c.nome, 1); }).join('');
          if (!c.righe.length) out += '<div style="padding:2px 0 2px 18px;color:var(--m)">└ ' + esc(c.nome || '(senza componente)') + ' <i>(solo sottocomponenti)</i></div>';
          return out + c.sotto.map(function(i) { return riga(i, testoPulitoEditorModelli(m.righe[i].sottocomponente), 2); }).join('');
        }).join('') + '</div>';
    }).join('') + '</div></details>';
}

function vaiARigaModelloPrev(i) {
  const el = ge('mmp1-riga-' + i);
  if (!el) return;
  if (el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.style.outline = '2px solid var(--b, #378ADD)';
  clearTimeout(EDITOR_MODELLI.evidenzia);
  EDITOR_MODELLI.evidenzia = setTimeout(function() { el.style.outline = ''; }, 1500);
}

// ── 2. Campi della lavorazione da toccare ───────────────────────────────
if (typeof disegnaCampiModelloPrev === 'function') {
  const disegnaCampiModelloPrevSenzaTocco = disegnaCampiModelloPrev;
  // eslint-disable-next-line no-global-assign
  disegnaCampiModelloPrev = function() {
    const risultato = disegnaCampiModelloPrevSenzaTocco.apply(this, arguments);
    try {
      const box = ge('mmp1-campi');
      const campi = campiModelloAperto();
      if (box && campi.length && modelloApertoModificabile()) {
        box.querySelectorAll(':scope > div').forEach(function(d, i) {
          if (!campi[i]) return;
          d.dataset.codice = campi[i].codice;
          d.style.cursor = 'pointer';
          d.title = 'Scrivi «' + campi[i].codice + '» nella formula o nella condizione su cui stai scrivendo';
          d.setAttribute('onclick', 'inserisciCampoModelloPrev(this.dataset.codice)');
        });
        box.insertAdjacentHTML('afterbegin', '<div class="mmp1-campi-aiuto" style="color:var(--m);margin-bottom:4px">Tocca un campo per scriverlo nella formula o nella condizione su cui stai scrivendo.</div>');
      }
    } catch (e) { console.warn('Editor dei modelli:', e); }
    return risultato;
  };
}

document.addEventListener('focusin', function(e) {
  const el = e.target;
  if (!el || !el.closest || !el.closest('#mmp1-righe')) return;
  if (el.dataset && (el.dataset.k === 'formula' || el.dataset.k === 'condizione')) EDITOR_MODELLI.fuoco = { i: Number(el.dataset.i), k: el.dataset.k };
});

function inserisciCampoModelloPrev(codice) {
  if (!modelloApertoModificabile() || !codice) return;
  const f = EDITOR_MODELLI.fuoco;
  const el = f ? document.querySelector('#mmp1-riga-' + f.i + ' input[data-k="' + f.k + '"]') : null;
  if (!el) { toast('Tocca prima la formula o la condizione di una riga, poi il campo', 'err'); return; }
  const testo = el.value;
  const inizio = typeof el.selectionStart === 'number' ? el.selectionStart : testo.length;
  const fine = typeof el.selectionEnd === 'number' ? el.selectionEnd : inizio;
  const prima = testo.slice(0, inizio), dopo = testo.slice(fine);
  const pezzo = (prima && !/[\s(]$/.test(prima) ? ' ' : '') + codice + (dopo && !/^[\s),]/.test(dopo) ? ' ' : '');
  if ((prima + pezzo + dopo).length > LUNGHEZZA_FORMULA_MODELLO) { toast('Formula troppo lunga', 'err'); return; }
  el.value = prima + pezzo + dopo;
  el.focus();
  const pos = (prima + pezzo).length;
  try { el.setSelectionRange(pos, pos); } catch (e) { /* campo senza selezione */ }
  campoRigaModelloPrev(el);
}

// ── 3. Duplica una riga, copia le righe da un altro modello ────────────
if (typeof disegnaRigheModelloPrev === 'function') {
  const disegnaRigheModelloPrevSenzaDuplica = disegnaRigheModelloPrev;
  // eslint-disable-next-line no-global-assign
  disegnaRigheModelloPrev = function() {
    const risultato = disegnaRigheModelloPrevSenzaDuplica.apply(this, arguments);
    try {
      if (modelloApertoModificabile()) {
        (MODELLI_PREV.aperto.righe || []).forEach(function(r, i) {
          const togli = document.querySelector('#mmp1-riga-' + i + ' button[onclick^="togliRigaModelloPrev"]');
          if (togli) togli.insertAdjacentHTML('beforebegin', '<button class="btn sm" type="button" title="Duplica la riga (la copia va subito sotto)" data-i="' + i + '" onclick="duplicaRigaModelloPrev(+this.dataset.i)">⧉</button>');
        });
      }
      disegnaAlberoModelloPrev();
    } catch (e) { console.warn('Editor dei modelli:', e); }
    return risultato;
  };
}

function duplicaRigaModelloPrev(i) {
  const m = MODELLI_PREV.aperto;
  if (!m || !modelloApertoModificabile() || !m.righe[i]) return;
  if (m.righe.length >= 300) { toast('Al massimo 300 righe per modello', 'err'); return; }
  m.righe.splice(i + 1, 0, Object.assign({}, m.righe[i]));
  disegnaRigheModelloPrev();
  vaiARigaModelloPrev(i + 1);
  toast('Riga ' + (i + 1) + ' duplicata: cambia quello che serve nella riga ' + (i + 2), 'ok');
}

function copiaRigheModelloPrev() {
  const m = MODELLI_PREV.aperto;
  if (!m || !modelloApertoModificabile()) return;
  const da = (MODELLI_PREV.modelli || []).find(function(x) { return x.id === v('mmp1-copia-da'); });
  if (!da) { toast('Scegli il modello da cui copiare le righe', 'err'); return; }
  const righe = (Array.isArray(da.righe) ? da.righe : []).map(function(r) { return Object.assign({}, r); });
  if (m.righe.length + righe.length > 300) { toast('Al massimo 300 righe per modello', 'err'); return; }
  const prima = m.righe.length;
  m.righe = m.righe.concat(righe);
  disegnaRigheModelloPrev();
  const errori = controllaRigheModello(m.righe, campiModelloAperto()).filter(function(e) { return e.indice >= prima; });
  ge('mmp1-copia-da').value = '';
  vaiARigaModelloPrev(prima);
  toast(righe.length + (righe.length === 1 ? ' riga copiata' : ' righe copiate') + ' in fondo' +
    (errori.length ? ': ' + errori.length + ' da correggere (in rosso sotto la riga)' : '') + '. Poi «💾 Salva la bozza»', errori.length ? 'err' : 'ok');
}

// albero aggiornato mentre si scrive
if (typeof campoRigaModelloPrev === 'function') {
  const campoRigaModelloPrevSenzaAlbero = campoRigaModelloPrev;
  // eslint-disable-next-line no-global-assign
  campoRigaModelloPrev = function() {
    const risultato = campoRigaModelloPrevSenzaAlbero.apply(this, arguments);
    try { disegnaAlberoModelloPrev(); } catch (e) { console.warn('Editor dei modelli:', e); }
    return risultato;
  };
}

// dopo il salvataggio l'albero torna con le righe del database
if (typeof salvaModelloPreventivo === 'function') {
  const salvaModelloPreventivoSenzaAlbero = salvaModelloPreventivo;
  // eslint-disable-next-line no-global-assign
  salvaModelloPreventivo = async function() {
    const risultato = await salvaModelloPreventivoSenzaAlbero.apply(this, arguments);
    try { disegnaAlberoModelloPrev(); } catch (e) { console.warn('Editor dei modelli:', e); }
    return risultato;
  };
}

// ── 4. Differenze con un'altra versione ────────────────────────────────
function chiaveRigaConfrontoModello(r) {
  return [r.impianto, r.componente, r.sottocomponente].map(function(x) { return testoPulitoEditorModelli(x).toLowerCase(); }).join(' | ');
}

const CAMPI_CONFRONTO_MODELLO = [
  { k: 'formula', nome: 'formula' },
  { k: 'condizione', nome: 'condizione' },
  { k: 'componente_id', nome: 'prodotto' },
  { k: 'arrotondamento', nome: 'arrotondamento' },
  { k: 'obbligatoria', nome: 'obbligatoria' }
];

function valoreConfrontoModello(r, k) {
  if (k === 'obbligatoria') return r.obbligatoria ? 'sì' : 'no';
  if (k === 'arrotondamento') return ARROTONDAMENTI_MODELLO[r.arrotondamento || 'nessuno'] || r.arrotondamento;
  if (k === 'componente_id') { const p = prodottoModelloPrev(r.componente_id); return r.componente_id ? (testoProdottoModelloPrev(p) || 'prodotto ' + r.componente_id) : ''; }
  return testoPulitoEditorModelli(pulisciTestoFormulaModello(r[k]));
}

// { nuove: [i], tolte: [riga], cambiate: [{ i, campi: [{ nome, prima, dopo }] }], uguali, ordine }
function differenzeRigheModello(prima, dopo) {
  const restanti = {};
  (prima || []).forEach(function(r) { const k = chiaveRigaConfrontoModello(r); (restanti[k] = restanti[k] || []).push(r); });
  const out = { nuove: [], tolte: [], cambiate: [], uguali: 0, ordine: false };
  const abbinate = [];
  (dopo || []).forEach(function(r, i) {
    const k = chiaveRigaConfrontoModello(r);
    const vecchia = restanti[k] && restanti[k].length ? restanti[k].shift() : null;
    if (!vecchia) { out.nuove.push(i); return; }
    abbinate.push((prima || []).indexOf(vecchia));
    const campi = CAMPI_CONFRONTO_MODELLO.map(function(c) {
      const a = valoreConfrontoModello(vecchia, c.k), b = valoreConfrontoModello(r, c.k);
      return a === b ? null : { nome: c.nome, prima: a, dopo: b };
    }).filter(Boolean);
    if (campi.length) out.cambiate.push({ i: i, campi: campi });
    else out.uguali++;
  });
  Object.keys(restanti).forEach(function(k) { restanti[k].forEach(function(r) { out.tolte.push(r); }); });
  out.ordine = abbinate.some(function(x, j) { return j > 0 && x < abbinate[j - 1]; });
  return out;
}

function confrontaModelloPrev() {
  const m = MODELLI_PREV.aperto;
  const box = ge('mmp1-differenze');
  if (!m || !box) return;
  const altra = (MODELLI_PREV.modelli || []).find(function(x) { return x.id === v('mmp1-confronto'); });
  if (!altra) { box.innerHTML = ''; return; }
  const d = differenzeRigheModello(altra.righe || [], m.righe);
  const vuoto = function(x) { return x === '' ? '<i>(vuoto)</i>' : '<code>' + esc(x) + '</code>'; };
  const sezioni = [];
  if (d.nuove.length) sezioni.push('<div style="margin-top:6px"><b>➕ Righe nuove (' + d.nuove.length + ')</b>' + d.nuove.map(function(i) {
    const r = m.righe[i];
    return '<div style="padding-left:12px;overflow-wrap:anywhere">' + (i + 1) + '. ' + esc(nomeRigaEditorModelli(r)) +
      (testoPulitoEditorModelli(r.formula) ? ' · <code>' + esc(testoPulitoEditorModelli(r.formula)) + '</code>' : '') + '</div>';
  }).join('') + '</div>');
  if (d.tolte.length) sezioni.push('<div style="margin-top:6px"><b>➖ Righe tolte (' + d.tolte.length + ')</b>' + d.tolte.map(function(r) {
    return '<div style="padding-left:12px;overflow-wrap:anywhere">' + esc(nomeRigaEditorModelli(r)) +
      (testoPulitoEditorModelli(r.formula) ? ' · <code>' + esc(testoPulitoEditorModelli(r.formula)) + '</code>' : '') + '</div>';
  }).join('') + '</div>');
  if (d.cambiate.length) sezioni.push('<div style="margin-top:6px"><b>✏️ Righe cambiate (' + d.cambiate.length + ')</b>' + d.cambiate.map(function(c) {
    return '<div style="padding-left:12px;overflow-wrap:anywhere">' + (c.i + 1) + '. ' + esc(nomeRigaEditorModelli(m.righe[c.i])) +
      c.campi.map(function(x) { return '<div style="padding-left:14px;font-size:12px">' + esc(x.nome) + ': ' + vuoto(x.prima) + ' → ' + vuoto(x.dopo) + '</div>'; }).join('') + '</div>';
  }).join('') + '</div>');
  const riassunto = 'Rispetto alla versione ' + esc(altra.versione) + ' (' + esc(STATI_MODELLO_PREV[altra.stato] || altra.stato) + '): ' +
    [d.nuove.length + (d.nuove.length === 1 ? ' riga nuova' : ' righe nuove'), d.tolte.length + (d.tolte.length === 1 ? ' tolta' : ' tolte'),
     d.cambiate.length + (d.cambiate.length === 1 ? ' cambiata' : ' cambiate'), d.uguali + (d.uguali === 1 ? ' uguale' : ' uguali')].join(', ') +
    (d.ordine ? '; ordine delle righe cambiato' : '') + '.';
  box.innerHTML = '<div class="al2 ' + (sezioni.length || d.ordine ? 'i' : 'ok') + '" style="margin:8px 0 0">' +
    (sezioni.length || d.ordine ? riassunto : 'Nessuna differenza nelle righe rispetto alla versione ' + esc(altra.versione) + '.') +
    (modificheNonSalvateModelloPrev() ? '<div style="font-size:12px;margin-top:4px">Comprende le modifiche non ancora salvate.</div>' : '') + '</div>' +
    sezioni.join('');
}

// ── 5. Anteprima su un progetto vero ───────────────────────────────────
function lavorazioneApertaEditorModelli() {
  return MODELLI_PREV.aperto ? lavorazioneModelloPrev(MODELLI_PREV.aperto.lavorazione_id) : null;
}

async function preparaAnteprimaProgettoModelloPrev() {
  const lav = lavorazioneApertaEditorModelli();
  const sel = ge('mmp1-progetto');
  if (!lav || !sel) return;
  if (EDITOR_MODELLI.progetti && EDITOR_MODELLI.progetti.lavorazione === lav.id) { disegnaProgettiAnteprimaModelloPrev(); return; }
  sel.innerHTML = '<option value="">Caricamento...</option>';
  const sch = await db.from('progetti_tecnici_schede').select('progetto_tecnico_id').eq('famiglia', lav.codice).limit(1000);
  const ids = Array.from(new Set(((!sch.error && sch.data) || []).map(function(s) { return s.progetto_tecnico_id; }).filter(Boolean)));
  let elenco = [];
  if (ids.length) {
    const pr = await db.from('progetti_tecnici').select('id, titolo, stato, creato_il').in('id', ids.slice(0, 300));
    elenco = ((!pr.error && pr.data) || []).sort(function(a, b) { return String(b.creato_il || '').localeCompare(String(a.creato_il || '')); });
  }
  EDITOR_MODELLI.progetti = { lavorazione: lav.id, elenco: elenco };
  disegnaProgettiAnteprimaModelloPrev();
}

function disegnaProgettiAnteprimaModelloPrev() {
  const sel = ge('mmp1-progetto');
  const p = EDITOR_MODELLI.progetti;
  if (!sel || !p) return;
  sel.innerHTML = p.elenco.length
    ? '<option value="">— Scegli il progetto —</option>' + p.elenco.map(function(x) {
        return '<option value="' + esc(x.id) + '">' + esc(x.titolo || 'Progetto') + (x.creato_il ? ' (' + fd(String(x.creato_il).slice(0, 10)) + ')' : '') + '</option>';
      }).join('')
    : '<option value="">Nessun progetto con una scheda di questa lavorazione</option>';
}

function valoriLuogoEditorModelli(scheda, posizione) {
  if (typeof valoriPosizioneGenera === 'function') return valoriPosizioneGenera(scheda, posizione);
  const valori = Object.assign({}, (scheda && scheda.dati) || {});
  if (posizione) {
    Object.assign(valori, posizione.dati || {});
    if (posizione.quantita !== null && posizione.quantita !== undefined) valori.quantita = posizione.quantita;
  }
  return valori;
}

function quantitaAnteprimaModelloPrev(x) {
  if (!x) return '';
  if (x.errore) return '⚠️ ' + x.errore;
  if (!x.includi) return 'non vale';
  return testoNumeroModello(x.quantita);
}

async function anteprimaProgettoModelloPrev() {
  const m = MODELLI_PREV.aperto;
  const lav = lavorazioneApertaEditorModelli();
  const box = ge('mmp1-anteprima');
  const progettoId = v('mmp1-progetto');
  if (!m || !lav || !box) return;
  if (!progettoId) { toast('Scegli il progetto', 'err'); return; }
  if (!m.righe.length) { box.innerHTML = '<div class="empty">Nessuna riga da provare.</div>'; return; }
  box.innerHTML = '<div class="load">Caricamento...</div>';
  let dati;
  if (typeof leggiSchedeModelloPreventivo === 'function') dati = await leggiSchedeModelloPreventivo(progettoId);
  else {
    const [sch, pos] = await Promise.all([
      db.from('progetti_tecnici_schede').select('*').eq('progetto_tecnico_id', progettoId),
      db.from('progetti_tecnici_posizioni').select('id, scheda_id, codice, numero, ubicazione, quantita, dati, tolta').eq('progetto_tecnico_id', progettoId).order('numero')
    ]);
    dati = { schede: (!sch.error && sch.data) || [], posizioni: (!pos.error && pos.data) || [] };
  }
  if (MODELLI_PREV.aperto !== m) return;
  const schede = dati.schede.filter(function(s) { return s.famiglia === lav.codice; });
  if (!schede.length) { box.innerHTML = '<div class="empty">Il progetto non ha schede di rilievo di questa lavorazione.</div>'; return; }
  const campi = campiModelloAperto();
  const attivo = (MODELLI_PREV.modelli || []).find(function(x) { return String(x.lavorazione_id) === String(m.lavorazione_id) && x.stato === 'attivo' && x.id !== m.id; });
  const luoghi = [];
  schede.forEach(function(s) {
    const titolo = typeof titoloSchedaRilievo === 'function' ? titoloSchedaRilievo(s, dati.schede) : lav.nome;
    const pos = dati.posizioni.filter(function(p) { return p.scheda_id === s.id && !p.tolta; });
    if (pos.length) pos.forEach(function(p) { luoghi.push({ nome: p.codice + (p.ubicazione ? ' ' + p.ubicazione : '') + ' · ' + titolo, valori: valoriLuogoEditorModelli(s, p) }); });
    else luoghi.push({ nome: titolo, valori: valoriLuogoEditorModelli(s, null) });
  });
  let diverse = 0;
  const tabelle = luoghi.map(function(l) {
    const questa = m.righe.map(function(r) { return { r: r, x: calcolaRigaModello(r, l.valori, campi) }; });
    const altre = attivo ? (attivo.righe || []).map(function(r) { return { r: r, x: calcolaRigaModello(r, l.valori, campi) }; }) : [];
    const restanti = {};
    altre.forEach(function(a) { const k = chiaveRigaConfrontoModello(a.r); (restanti[k] = restanti[k] || []).push(a); });
    const righeHtml = questa.map(function(q) {
      const k = chiaveRigaConfrontoModello(q.r);
      const a = attivo ? (restanti[k] && restanti[k].length ? restanti[k].shift() : null) : undefined;
      const tq = quantitaAnteprimaModelloPrev(q.x), ta = a === undefined ? null : (a ? quantitaAnteprimaModelloPrev(a.x) : '—');
      const cambia = ta !== null && ta !== tq;
      if (cambia) diverse++;
      return '<tr' + (cambia ? ' style="background:var(--al)"' : '') + '><td style="min-width:120px">' + esc(nomeRigaEditorModelli(q.r)) + '</td>' +
        '<td style="text-align:right">' + (q.x.errore ? '<span style="color:var(--r)">' + esc(tq) + '</span>' : (!q.x.includi ? '<span style="color:var(--m)">' + esc(tq) + '</span>' : '<b>' + esc(tq) + '</b>')) + '</td>' +
        (ta !== null ? '<td style="text-align:right;color:var(--m)">' + esc(ta) + '</td>' : '') + '</tr>';
    });
    Object.keys(restanti).forEach(function(k) {
      restanti[k].forEach(function(a) {
        diverse++;
        righeHtml.push('<tr style="background:var(--al)"><td style="min-width:120px">' + esc(nomeRigaEditorModelli(a.r)) + ' <i>(non c\'è più)</i></td><td style="text-align:right">—</td>' +
          '<td style="text-align:right;color:var(--m)">' + esc(quantitaAnteprimaModelloPrev(a.x)) + '</td></tr>');
      });
    });
    return '<div style="font-weight:600;margin:10px 0 4px;overflow-wrap:anywhere">' + esc(l.nome) + '</div>' +
      '<div class="tw"><table style="width:100%;font-size:13px"><thead><tr><th>Riga</th><th style="text-align:right;word-break:normal" title="Quantità con questa versione">Questa</th>' +
      (attivo ? '<th style="text-align:right;word-break:normal" title="Quantità con la versione attiva oggi">Attiva v' + esc(attivo.versione) + '</th>' : '') + '</tr></thead><tbody>' + righeHtml.join('') + '</tbody></table></div>';
  });
  box.innerHTML = '<div class="al2 i" style="margin:8px 0 0">Solo anteprima: ' + luoghi.length + (luoghi.length === 1 ? ' posizione' : ' posizioni') +
    ' del progetto con le righe di questa versione' + (modificheNonSalvateModelloPrev() ? ' (anche quelle non ancora salvate)' : '') +
    '. Nulla cambia nel progetto né nei preventivi.' +
    (attivo ? ' Quantità diverse dalla versione ' + esc(attivo.versione) + ' attiva (in giallo): ' + diverse + '.' : '') + '</div>' + tabelle.join('');
}
