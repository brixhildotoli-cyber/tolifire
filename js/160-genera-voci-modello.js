// ════════════════════════════════════════════════════════════════════
// 160 — F16.21 Generazione delle voci del preventivo dai modelli
// (database: sql/320, con sql/316 e sql/319)
// ════════════════════════════════════════════════════════════════════
// (Il piano diceva js/58 e js/59: numeri cambiati da Erika, piano F16 del
// 03/12; il primo libero era 160.)
// Nell'editor delle voci del preventivo per il cliente Acquisti (ruolo
// commerciale) e il titolare hanno il bottone FACOLTATIVO «🧮 Genera voci dal
// modello» (vincoli di Erika, piano F16 del 03/12: mai automatico, mai
// obbligatorio, nessun blocco):
// - per ogni scheda di rilievo del progetto tecnico del preventivo che ha
//   un MODELLO ATTIVO (modelli_preventivo di sql/319, la lavorazione è la
//   famiglia della scheda) e per ogni sua POSIZIONE P-xx (o per la scheda
//   intera se non ha posizioni) si calcolano le righe del modello con il
//   valutatore di js/159 (calcolaRigaModello: condizione, formula,
//   arrotondamento) sui dati della scheda + quelli della posizione
//   (quantità, misure, campi per posizione);
// - ogni posizione = un GRUPPO di voci (sql/316) «P-01 ubicazione»; il
//   componente senza sottocomponente è la voce principale, i sottocomponenti
//   sono i suoi componenti (voce sopra). Le voci nascono con origine
//   'modello', quantità calcolata, posizione, prodotto del catalogo
//   (componente_id) e COSTO dal catalogo se il prodotto c'è (stesso calcolo
//   di «📦 Dal catalogo», costoProdottoFasce); il PREZZO resta da scrivere (o
//   «📈 Applica prezzi a scaglioni»);
// - si apre SEMPRE la finestra delle differenze riga per riga, anche la prima
//   volta: ➕ nuova, ✏️ quantità calcolata cambiata, = uguale, ➖ non più nel
//   modello (non spuntata), ⚠️ non calcolata (manca un dato). Acquisti
//   sceglie cosa applicare; «✅ Applica» cambia SOLO l'editor (Annulla
//   funziona), poi 💾 Salva preventivo come sempre: totali e PDF non cambiano
//   finché non si applica e si salva.
// - CORREZIONI MANUALI: il costo non si tocca mai; la quantità cambiata a
//   mano (diversa dalla calcolata, con il motivo di js/156) RESTA: rigenerando
//   cambia solo la quantità calcolata e la riga dice «la riga del modello è
//   cambiata: la tua correzione resta, ricontrollala».
// - Le voci scritte a mano (origine diversa da modello e fornitore) non sono
//   mai cambiate né tolte: se coprono una riga del modello la riga è «già
//   nel preventivo».
// - «📦 Offerta a corpo comprensiva dei componenti» (per gruppo, non
//   spuntata, solo se il gruppo ha componenti del modello): i componenti
//   generati dal modello (origine 'modello') vanno a costo 0, e a prezzo 0 se
//   ne avevano uno, con la nota «(compreso nel prezzo a corpo)» nella
//   descrizione; le voci scritte a mano restano identiche.
// - Quantità ricalcolata a 0 di una voce generata: «➖ togli» non spuntata.
// - Il preventivo salva modello_versione (es. «porte_rei v2 · estintori v1»):
//   una nuova versione attivata dopo NON cambia i preventivi già fatti
//   (nessun ricalcolo da solo); rigenerando la finestra avvisa che il modello
//   attivo è diverso da quello usato.
// - Soluzioni alternative (js/150): si lavora sulla soluzione aperta (le voci
//   nuove nascono lì, il confronto guarda solo le sue voci).
// Riconoscimento delle voci già generate: stessa posizione (o stesso gruppo
// della scheda) e stesso prodotto del catalogo, oppure stessa descrizione
// (sottocomponente o componente del modello). Voce generata con la
// descrizione cambiata a mano: se nel gruppo è l'unica non riconosciuta e c'è
// una sola riga nuova dello stesso livello, si abbinano («stessa riga,
// descrizione cambiata», la descrizione scritta a mano resta); altrimenti le
// righe nuove di quel livello partono NON spuntate con «forse è già nel
// preventivo come “…”» e la voce compare «➖» non spuntata.
// modello_versione si scrive al salvataggio solo se le voci applicate ci sono
// ancora (dopo «Annulla» resta quella di prima).
// F16.32 (js/165, sql/341): CASI dell'offerta (materiale del cliente, solo
// fornitura, subappalto, maggiorazioni). Qui solo gli agganci, tutti con
// «typeof ... === 'function'»: righeCasoGenera (righe del modello per caso),
// luoghiCasoGenera (gruppo «Condizioni dell'offerta»), confrontaCasoGenera
// (voce già nel preventivo con il caso diverso: tipo «caso»),
// voceCasoGenera e applicaCasoVoceGenera (costo, prezzo, nota, segno
// fornito_dal_cliente), htmlCasiGenera (scelta del caso in testa alla
// finestra), casoApplicatoGenera. Senza js/165 o senza sql/341 tutto come
// prima. NOTE_TESTO_MODELLO: note aggiunte alla descrizione (js/165 ne
// aggiunge) che il riconoscimento delle voci ignora.
// Senza sql/316: nessuna richiesta in più. Senza sql/320 (RPC
// modelli_preventivo_generazione_attiva assente): nessun bottone, una sola
// richiesta per sapere che il file non c'è.
// Agganci (avvolte qui): renderCostiPreventivo, disegnaVociPreventivo
// (bottone sotto il riquadro di js/156), datiStrutturaPreventivo (js/156:
// modello_versione nel salvataggio). Finestra m-genera-voci-modello (id
// pgm-), creata qui.
// ════════════════════════════════════════════════════════════════════

const RUOLI_GENERA_MODELLO = ['commerciale', 'titolare'];
const NOTA_COMPRESO_MODELLO = ' (compreso nel prezzo a corpo)';
const ORIGINI_GENERATE_MODELLO = ['modello', 'fornitore'];
const MODELLO_VERSIONE_MAX = 40;
const NOTE_TESTO_MODELLO = [NOTA_COMPRESO_MODELLO];

const GENERA_MODELLO = {
  attiva: null,         // null = non si sa ancora (sql/320 eseguito?)
  bottone: null,        // { preventivoId, schede: n } se il bottone si mostra
  dati: null,           // contesto completo letto al clic
  proposta: null,       // { righe: [], luoghi: [], versione: '' }
  versioneDaSalvare: null  // { preventivoId, testo } dopo «Applica»
};

async function verificaGeneraVociModelloAttiva() {
  if (GENERA_MODELLO.attiva !== null) return GENERA_MODELLO.attiva;
  if (typeof ROLE === 'undefined' || !RUOLI_GENERA_MODELLO.includes(ROLE)) return false;
  try {
    const { data, error } = await db.rpc('modelli_preventivo_generazione_attiva');
    GENERA_MODELLO.attiva = !error && data === true;
  } catch (e) { GENERA_MODELLO.attiva = false; }
  return GENERA_MODELLO.attiva;
}

function generaVociModelloPossibile() {
  return GENERA_MODELLO.attiva === true && RUOLI_GENERA_MODELLO.includes(ROLE) &&
    typeof vociStrutturateAttive === 'function' && vociStrutturateAttive() &&
    typeof calcolaRigaModello === 'function';
}

function testoNormaleModello(t) {
  let x = String(t == null ? '' : t);
  NOTE_TESTO_MODELLO.forEach(function(n) { x = x.replace(n, ''); });
  return x.replace(/\s+/g, ' ').trim().toLowerCase();
}

// ── Lettura: schede, posizioni, modelli attivi, catalogo ──────────────
async function leggiSchedeModelloPreventivo(progettoId) {
  const [sch, pos] = await Promise.all([
    db.from('progetti_tecnici_schede').select('*').eq('progetto_tecnico_id', progettoId),
    db.from('progetti_tecnici_posizioni').select('id, scheda_id, codice, numero, ubicazione, quantita, dati, tolta')
      .eq('progetto_tecnico_id', progettoId).order('numero')
  ]);
  const schede = (!sch.error && sch.data) || [];
  schede.sort(function(a, b) { return String(a.famiglia).localeCompare(String(b.famiglia)) || (Number(a.numero) || 1) - (Number(b.numero) || 1); });
  return { schede: schede, posizioni: (!pos.error && pos.data) || [] };
}

async function leggiModelliAttiviGenera() {
  const { data, error } = await db.from('modelli_preventivo').select('*').eq('stato', 'attivo');
  if (error) { console.warn('Modelli di preventivo:', error.message); return []; }
  return data || [];
}

function lavorazioneDiModelloGenera(modello) {
  return ((typeof CATALOGO_LAV !== 'undefined' && CATALOGO_LAV.lavorazioni) || [])
    .find(function(l) { return String(l.id) === String(modello.lavorazione_id); }) || null;
}

// Schede del progetto con un modello attivo: [{ scheda, modello, lavorazione }]
function schedeConModelloGenera(schede, modelli) {
  const out = [];
  (schede || []).forEach(function(s) {
    const m = (modelli || []).find(function(x) {
      const l = lavorazioneDiModelloGenera(x);
      return l && l.codice === s.famiglia;
    });
    if (m) out.push({ scheda: s, modello: m, lavorazione: lavorazioneDiModelloGenera(m) });
  });
  return out;
}

// Al caricamento dell'editor: si mostra il bottone solo se serve
async function preparaBottoneGeneraModello() {
  GENERA_MODELLO.bottone = null;
  const id = currentPreventivoId;
  if (!id || !RUOLI_GENERA_MODELLO.includes(ROLE)) return;
  // senza sql/316 (voci strutturate) nessuna richiesta
  if (typeof vociStrutturateAttive !== 'function' || !vociStrutturateAttive()) return;
  if (!(await verificaGeneraVociModelloAttiva())) return;
  if (!generaVociModelloPossibile()) return;
  if (GENERA_MODELLO.versioneDaSalvare && GENERA_MODELLO.versioneDaSalvare.preventivoId !== id) GENERA_MODELLO.versioneDaSalvare = null;
  const progettoId = STRUTTURA_PREV.progettoId;
  if (!progettoId) return;
  if (typeof caricaCatalogoLavorazioni === 'function') await caricaCatalogoLavorazioni(false);
  const [sch, modelli] = await Promise.all([
    db.from('progetti_tecnici_schede').select('id, famiglia').eq('progetto_tecnico_id', progettoId),
    leggiModelliAttiviGenera()
  ]);
  const schede = schedeConModelloGenera((!sch.error && sch.data) || [], modelli);
  if (currentPreventivoId !== id || !schede.length) return;
  GENERA_MODELLO.bottone = { preventivoId: id, schede: schede.length };
  mostraBottoneGeneraModello();
}

function mostraBottoneGeneraModello() {
  const vecchio = ge('pgm-bottone-box');
  if (vecchio) vecchio.remove();
  const b = GENERA_MODELLO.bottone;
  if (!b || b.preventivoId !== currentPreventivoId || !generaVociModelloPossibile()) return;
  if (typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate) return;
  const testa = ge('pvv-struttura-testa');
  if (!testa) return;
  const versione = STRUTTURA_PREV.modello_versione;
  testa.insertAdjacentHTML('beforeend',
    '<div id="pgm-bottone-box" style="margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">' +
      '<button type="button" class="btn sm" id="pgm-bottone" onclick="apriGeneraVociModello()">🧮 Genera voci dal modello</button>' +
      '<span class="pvv-nota-struttura">Facoltativo: propone le voci dalle schede di rilievo con il modello attivo' +
        (versione ? ' (voci già generate con ' + esc(versione) + ': vedrai le differenze)' : '') + '; scegli tu cosa aggiungere.</span>' +
    '</div>');
}

// ── Calcolo della proposta ─────────────────────────────────────────────
// Valori di una posizione: dati della scheda + dati della posizione +
// quantità della posizione (la quantità della posizione vince)
function valoriPosizioneGenera(scheda, posizione) {
  const valori = Object.assign({}, (scheda && scheda.dati) || {});
  if (posizione) {
    Object.assign(valori, posizione.dati || {});
    if (posizione.quantita !== null && posizione.quantita !== undefined) valori.quantita = posizione.quantita;
  }
  return valori;
}

function descrizioneRigaGenera(r, senzaPadre) {
  const comp = String(r.componente || '').trim();
  const sotto = String(r.sottocomponente || '').trim();
  if (!sotto) return comp;
  return senzaPadre ? comp + ' – ' + sotto : sotto;
}

function categoriaRigaGenera(r) {
  const t = (String(r.componente || '') + ' ' + String(r.sottocomponente || '')).toLowerCase();
  if (/\bnolo\b|noleggio/.test(t)) return 'nolo';
  if (/trasport/.test(t)) return 'trasporto';
  if (/smaltiment|ritiro/.test(t)) return 'servizio';
  if (/posa|montaggio|smontaggio|installazion|manodopera|messa in opera/.test(t)) return 'manodopera';
  return 'materiale';
}

function chiaveRigaPadreGenera(r) {
  return testoNormaleModello(r.impianto) + '|' + testoNormaleModello(r.componente);
}

// Voce che corrisponde a una riga del modello tra le candidate ancora libere
function voceDellaRigaGenera(r, candidate, usate) {
  const desc = testoNormaleModello(descrizioneRigaGenera(r, false));
  const descSenzaPadre = testoNormaleModello(descrizioneRigaGenera(r, true));
  const libere = candidate.filter(function(v) { return usate.indexOf(v) < 0; });
  const conProdotto = r.componente_id ? libere.filter(function(v) { return v.componente_id === r.componente_id; }) : [];
  const perDescrizione = function(v) {
    const d = testoNormaleModello(v.descrizione);
    return d === desc || d === descSenzaPadre;
  };
  const pref = function(elenco) {
    return elenco.find(function(v) { return v.origine === 'modello'; }) ||
      elenco.find(function(v) { return ORIGINI_GENERATE_MODELLO.indexOf(v.origine) >= 0; }) || elenco[0] || null;
  };
  return pref(conProdotto.filter(perDescrizione)) || pref(conProdotto) || pref(libere.filter(perDescrizione));
}

// Luoghi: una posizione (anche tolta: le sue voci generate si propongono
// da togliere) o la scheda intera se non ha posizioni
function luoghiGenera(dati) {
  const luoghi = [];
  dati.schede.forEach(function(x) {
    const s = x.scheda;
    const pos = dati.posizioni.filter(function(p) { return p.scheda_id === s.id; });
    const titoloScheda = typeof titoloSchedaRilievo === 'function' ? titoloSchedaRilievo(s, dati.tutteLeSchede)
      : (typeof etichettaFamigliaTecnica === 'function' ? etichettaFamigliaTecnica(s.famiglia) : s.famiglia);
    if (pos.some(function(p) { return !p.tolta; })) {
      pos.forEach(function(p) {
        luoghi.push({
          chiave: 'pos:' + p.id, posizioneId: p.id, tolta: !!p.tolta, scheda: s, modello: x.modello, lavorazione: x.lavorazione,
          gruppo: testoGruppoVoce(p.codice + (p.ubicazione ? ' ' + p.ubicazione : '')),
          nome: p.codice + (p.ubicazione ? ' ' + p.ubicazione : '') + ' · ' + titoloScheda,
          valori: valoriPosizioneGenera(s, p)
        });
      });
    } else {
      luoghi.push({
        chiave: 'sch:' + s.id, posizioneId: null, tolta: false, scheda: s, modello: x.modello, lavorazione: x.lavorazione,
        gruppo: testoGruppoVoce(titoloScheda), nome: titoloScheda, valori: valoriPosizioneGenera(s, null)
      });
    }
  });
  // F16.32 (js/165): gruppo delle voci del caso scelto
  if (typeof luoghiCasoGenera === 'function') luoghiCasoGenera(dati).forEach(function(l) { luoghi.push(l); });
  return luoghi;
}

// Voci del preventivo (soluzione aperta) che appartengono a un luogo
function vociDelLuogoGenera(luogo) {
  return vociPreventivoDati.filter(function(v) {
    if (luogo.posizioneId) return v.posizione_id === luogo.posizioneId;
    if (v.posizione_id) return false;
    const p = typeof padreVocePreventivo === 'function' ? padreVocePreventivo(v) : null;
    return testoGruppoVoce((p || v).gruppo) === luogo.gruppo;
  });
}

// La proposta: un elenco di righe { luogo, tipo, ... }. tipo:
// nuova | quantita | quantita_corretta | uguale | a_mano | togli | errore | zero
function calcolaPropostaGenera(dati) {
  const righe = [];
  const luoghi = luoghiGenera(dati);
  // tipo della riga quando c'è già una voce (riconosciuta o abbinata)
  const conVoce = function(base, q, voce) {
    if (ORIGINI_GENERATE_MODELLO.indexOf(voce.origine) < 0) return Object.assign(base, { tipo: 'a_mano', quantita: q });
    if (!(q > 0) && voce.origine === 'modello') return Object.assign(base, { tipo: 'togli', perche: 'la quantità calcolata ora è 0' });
    const qc = voce.quantita_calcolata;
    const haCalcolata = qc !== null && qc !== undefined && qc !== '';
    if (haCalcolata && Math.abs(Number(qc) - q) < 0.0005) return Object.assign(base, { tipo: 'uguale', quantita: q });
    const corretta = haCalcolata && typeof quantitaDiversaVoce === 'function' && quantitaDiversaVoce(voce);
    return Object.assign(base, { tipo: corretta ? 'quantita_corretta' : 'quantita', quantita: q, calcolataPrima: haCalcolata ? Number(qc) : null });
  };
  const eFiglioRiga = function(r) { return !!String((r && r.sottocomponente) || '').trim(); };
  const eFiglioVoce = function(v) { return !!(v.padre_voce_id || v._padre_chiave); };
  luoghi.forEach(function(luogo) {
    const candidate = vociDelLuogoGenera(luogo);
    const usate = [];
    const delLuogo = [];
    const campi = campiFormulaLavorazione(luogo.lavorazione);
    let righeModello = luogo.tolta ? [] : (Array.isArray(luogo.modello.righe) ? luogo.modello.righe : []);
    if (!luogo.tolta && !luogo.caso && typeof righeCasoGenera === 'function') righeModello = righeCasoGenera(luogo, righeModello);
    righeModello.forEach(function(r, i) {
      const calc = calcolaRigaModello(r, luogo.valori, campi);
      const voce = voceDellaRigaGenera(r, candidate, usate);
      if (voce) usate.push(voce);
      const base = { luogo: luogo, riga: r, indiceRiga: i, voce: voce || null };
      // F16.32: riga del caso non calcolabile (es. maggiorazione vuota nelle Regole)
      if (r._errore) { delLuogo.push(Object.assign(base, { tipo: 'errore', errore: r._errore })); return; }
      if (calc.errore) { delLuogo.push(Object.assign(base, { tipo: 'errore', errore: calc.errore })); return; }
      // F16.32: riga che il caso scelto toglie (es. posa nella solo fornitura)
      if (r._escludi) {
        if (voce && voce.origine === 'modello') delLuogo.push(Object.assign(base, { tipo: 'togli', perche: r._escludi, casoTogli: true }));
        return;
      }
      if (!calc.includi) {
        if (voce && voce.origine === 'modello') delLuogo.push(Object.assign(base, { tipo: 'togli', perche: 'la condizione del modello non vale più' }));
        return;
      }
      const q = calc.quantita;
      if (!voce) {
        const n = Object.assign(base, { tipo: q > 0 ? 'nuova' : 'zero', quantita: q });
        if (typeof confrontaCasoGenera === 'function') confrontaCasoGenera(n);
        delLuogo.push(n);
        return;
      }
      const y = conVoce(base, q, voce);
      if (typeof confrontaCasoGenera === 'function') confrontaCasoGenera(y);
      delLuogo.push(y);
    });
    delLuogo.forEach(function(x) { x.scelta = x.tipo === 'nuova' || x.tipo === 'quantita' || x.tipo === 'quantita_corretta' || x.tipo === 'caso'; });
    // voci generate dal modello che nessuna riga riconosce più (es. descrizione
    // cambiata a mano): con UNA sola voce e UNA sola riga nuova dello stesso
    // livello (componente o sottocomponente) si abbinano («stessa riga,
    // descrizione cambiata»: la descrizione scritta a mano resta); con più
    // voci e righe la riga nuova parte NON spuntata con «forse è già...».
    const orfane = luogo.tolta ? [] : candidate.filter(function(v) { return usate.indexOf(v) < 0 && v.origine === 'modello'; });
    [false, true].forEach(function(figlio) {
      const vo = orfane.filter(function(v) { return eFiglioVoce(v) === figlio; });
      // le righe aggiunte dal caso (F16.32) non sono mai «la stessa riga rinominata»
      const nu = delLuogo.filter(function(x) { return (x.tipo === 'nuova' || x.tipo === 'zero') && !x.riga._caso && eFiglioRiga(x.riga) === figlio; });
      if (!vo.length || !nu.length) return;
      if (vo.length === 1 && nu.length === 1) {
        const x = nu[0], v = vo[0];
        const k = delLuogo.indexOf(x);
        const y = conVoce({ luogo: luogo, riga: x.riga, indiceRiga: x.indiceRiga, voce: v, rinominata: true }, x.quantita, v);
        if (typeof confrontaCasoGenera === 'function') confrontaCasoGenera(y);
        y.scelta = y.tipo === 'quantita' || y.tipo === 'quantita_corretta' || y.tipo === 'caso';
        delLuogo[k] = y;
        usate.push(v);
        orfane.splice(orfane.indexOf(v), 1);
      } else {
        nu.forEach(function(x) { x.scelta = false; x.forse = vo.map(function(v) { return String(v.descrizione || '').slice(0, 60); }); });
      }
    });
    orfane.forEach(function(v) {
      delLuogo.push(luogo.caso
        ? { luogo: luogo, riga: null, voce: v, tipo: 'togli', scelta: true, casoTogli: true, perche: 'non serve nel caso scelto' }
        : { luogo: luogo, riga: null, voce: v, tipo: 'togli', scelta: false, perche: 'la riga non c\'è più nel modello' });
    });
    if (luogo.tolta) {
      candidate.forEach(function(v) {
        if (v.origine === 'modello') delLuogo.push({ luogo: luogo, riga: null, voce: v, tipo: 'togli', scelta: false, perche: 'la posizione è stata tolta dal rilievo' });
      });
    }
    // ➖ togli: non spuntata, salvo quando lo chiede il caso scelto (F16.32)
    delLuogo.forEach(function(x) { if (x.tipo === 'togli') x.scelta = !!x.casoTogli; righe.push(x); });
  });
  return { righe: righe, luoghi: luoghi };
}

function testoVersioneModelliGenera(modelli) {
  const elenco = (modelli || []).slice().sort(function(a, b) { return Number(a.lavorazione_id) - Number(b.lavorazione_id); });
  const leggibile = elenco.map(function(m) {
    const l = lavorazioneDiModelloGenera(m);
    return (l ? l.codice : '#' + m.lavorazione_id) + ' v' + m.versione;
  }).join(' · ');
  if (leggibile.length <= MODELLO_VERSIONE_MAX) return leggibile;
  const corto = elenco.map(function(m) { return '#' + m.lavorazione_id + ' v' + m.versione; }).join(' ');
  return corto.slice(0, MODELLO_VERSIONE_MAX);
}

// ── Finestra delle differenze ──────────────────────────────────────────
function preparaFinestraGeneraModello() {
  if (ge('m-genera-voci-modello')) return;
  document.body.insertAdjacentHTML('beforeend',
    '<div class="mbg" id="m-genera-voci-modello"><div class="modal" style="max-width:720px">' +
      '<button class="x" onclick="closeM(\'m-genera-voci-modello\')">×</button>' +
      '<h3>🧮 Genera voci dal modello</h3>' +
      '<div id="pgm-testa"></div>' +
      '<div id="pgm-elenco"><div class="load">Caricamento...</div></div>' +
      '<div class="ma"><button class="btn" type="button" onclick="closeM(\'m-genera-voci-modello\')">Chiudi</button>' +
      '<button class="btn p" type="button" id="pgm-applica" onclick="applicaGeneraVociModello()">✅ Applica le righe scelte</button></div>' +
    '</div></div>');
  const m = ge('m-genera-voci-modello');
  m.addEventListener('click', function(e) { if (e.target === m) m.classList.remove('on'); });
}

async function apriGeneraVociModello() {
  if (!generaVociModelloPossibile()) { toast('La generazione delle voci dai modelli non è ancora attiva', 'err'); return; }
  if (typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate) { toast('Il cliente ha già dato l\'esito: le voci non si cambiano più', 'err'); return; }
  const id = currentPreventivoId;
  const progettoId = STRUTTURA_PREV.progettoId;
  if (!id || !progettoId) return;
  preparaFinestraGeneraModello();
  ge('pgm-testa').innerHTML = '';
  ge('pgm-elenco').innerHTML = '<div class="load">Lettura delle schede e dei modelli...</div>';
  ge('pgm-applica').disabled = true;
  openM('m-genera-voci-modello');
  // dati sempre freschi (la scheda può essere cambiata nel frattempo)
  if (typeof caricaCatalogoLavorazioni === 'function') await caricaCatalogoLavorazioni(true);
  const [letti, modelli] = await Promise.all([leggiSchedeModelloPreventivo(progettoId), leggiModelliAttiviGenera()]);
  if (currentPreventivoId !== id) return;
  const schede = schedeConModelloGenera(letti.schede, modelli);
  if (!schede.length) {
    ge('pgm-elenco').innerHTML = '<div class="empty">Nessuna scheda di rilievo del progetto ha un modello attivo.</div>';
    return;
  }
  const usati = [];
  schede.forEach(function(x) { if (usati.indexOf(x.modello) < 0) usati.push(x.modello); });
  const dati = { schede: schede, tutteLeSchede: letti.schede, posizioni: letti.posizioni, modelli: usati, prodotti: {} };
  // prodotti del catalogo delle righe (costo come «📦 Dal catalogo»)
  const ids = [];
  usati.forEach(function(m) { (m.righe || []).forEach(function(r) { if (r.componente_id && ids.indexOf(r.componente_id) < 0) ids.push(r.componente_id); }); });
  if (ids.length) {
    const { data } = await db.from('prodotti_catalogo').select('*').in('id', ids);
    (data || []).forEach(function(p) { dati.prodotti[p.id] = p; STRUTTURA_PREV.prodotti[p.id] = { id: p.id, codice: p.codice, articolo: p.articolo }; });
  }
  GENERA_MODELLO.dati = dati;
  GENERA_MODELLO.proposta = calcolaPropostaGenera(dati);
  GENERA_MODELLO.proposta.versione = testoVersioneModelliGenera(usati);
  GENERA_MODELLO.proposta.compresi = {};
  disegnaGeneraVociModello();
}

function nomeModelloGenera(m) {
  const l = lavorazioneDiModelloGenera(m);
  return (l ? l.nome : 'Lavorazione ' + m.lavorazione_id) + ' versione ' + m.versione;
}

function quantitaTestoGenera(n) {
  return typeof testoNumeroModello === 'function' ? testoNumeroModello(n) : String(n);
}

function htmlRigaGenera(x, k) {
  const r = x.riga;
  const sotto = r && String(r.sottocomponente || '').trim();
  const nome = r ? (sotto ? '↳ ' + sotto : String(r.componente || '')) : String((x.voce && x.voce.descrizione) || 'voce');
  const casella = function(testo) {
    return '<label style="display:flex;gap:8px;align-items:flex-start;font-weight:400;cursor:pointer">' +
      '<input type="checkbox" class="pgm-scelta" data-k="' + k + '"' + (x.scelta ? ' checked' : '') + ' onchange="sceltaRigaGenera(this)" style="width:auto;margin-top:3px">' +
      '<span style="min-width:0;overflow-wrap:anywhere">' + testo + '</span></label>';
  };
  const fisso = function(testo) { return '<div style="padding-left:24px;overflow-wrap:anywhere">' + testo + '</div>'; };
  const q = x.quantita !== undefined && x.quantita !== null ? '<b>' + esc(quantitaTestoGenera(x.quantita)) + '</b>' : '';
  const mot = x.voce && x.voce.quantita_motivo && typeof MOTIVI_QUANTITA_VOCE !== 'undefined' ? MOTIVI_QUANTITA_VOCE[x.voce.quantita_motivo] : '';
  let html;
  switch (x.tipo) {
    case 'nuova':
      html = casella('➕ <b>' + esc(nome) + '</b> · quantità ' + q + ' <span class="bx bgray">nuova</span>' +
        (x.forse && x.forse.length ? '<br><span style="color:var(--m);font-size:12px">non spuntata: forse è già nel preventivo come ' +
          x.forse.map(function(d) { return '“' + esc(d) + '”'; }).join(' o ') + '</span>' : '')); break;
    case 'zero':
      html = casella('➕ ' + esc(nome) + ' · quantità ' + q + ' <span style="color:var(--m)">(calcolata 0: di solito non serve)</span>'); break;
    case 'quantita':
      html = casella('✏️ <b>' + esc(nome) + '</b> · quantità calcolata ' + esc(x.calcolataPrima === null ? '—' : quantitaTestoGenera(x.calcolataPrima)) + ' → ' + q +
        ' <span style="color:var(--m)">(quantità della voce ' + esc(quantitaTestoGenera(numeroPreventivo(x.voce.quantita))) + ' → ' + esc(quantitaTestoGenera(x.quantita)) + '; costo e prezzo restano)</span>'); break;
    case 'quantita_corretta':
      html = casella('✏️ <b>' + esc(nome) + '</b> · quantità calcolata ' + esc(quantitaTestoGenera(x.calcolataPrima)) + ' → ' + q +
        '<br><span class="al2 w" style="display:block;margin:4px 0 0;font-size:12px">⚠️ La riga del modello è cambiata: la tua correzione <b>' +
        esc(quantitaTestoGenera(numeroPreventivo(x.voce.quantita))) + '</b>' + (mot ? ' (' + esc(mot) + ')' : ' (senza motivo)') +
        ' RESTA; si aggiorna solo la quantità calcolata. Ricontrollala.</span>'); break;
    case 'uguale':
      html = fisso('<span style="color:var(--m)">= ' + esc(nome) + ' · ' + q + ' (uguale)' +
        (typeof quantitaDiversaVoce === 'function' && quantitaDiversaVoce(x.voce) ? ' · la tua correzione ' + esc(quantitaTestoGenera(numeroPreventivo(x.voce.quantita))) + (mot ? ' (' + esc(mot) + ')' : '') + ' resta' : '') + '</span>'); break;
    case 'a_mano':
      html = fisso('<span style="color:var(--m)">✍️ ' + esc(nome) + ' · già nel preventivo con una voce scritta a mano («' + esc(String(x.voce.descrizione || '').slice(0, 50)) + '»): resta com\'è</span>'); break;
    case 'caso':
      html = casella('🔁 <b>' + esc(nome) + '</b> · ' + q + ' <span style="color:var(--m)">(' + esc(x.testoCaso || 'cambia per il caso scelto') + ')</span>'); break;
    case 'togli':
      html = casella('➖ ' + esc(String((x.voce && x.voce.descrizione) || nome)) + ' · <span style="color:var(--m)">' + esc(x.perche) + ': spunta per togliere la voce</span>'); break;
    default:
      html = fisso('<span style="color:var(--r,#c0392b)">⚠️ ' + esc(nome) + ': non calcolata (' + esc(x.errore) + ').' + (r && r._caso ? '' : ' Completa la scheda o scrivi la voce a mano.') + '</span>');
  }
  if (x.testoCaso && x.tipo !== 'caso') html += '<div style="padding-left:24px;font-size:12px;color:var(--m)">🔁 ' + esc(x.testoCaso) + '</div>';
  if (x.rinominata && x.voce) html += '<div style="padding-left:24px;font-size:12px;color:var(--m)">stessa riga del modello, descrizione cambiata a mano: «' + esc(String(x.voce.descrizione || '').slice(0, 60)) + '» (resta)</div>';
  return '<div class="pgm-riga" data-tipo="' + esc(x.tipo) + '" style="padding:6px 0;border-bottom:0.5px solid var(--bo);font-size:13px">' + html + '</div>';
}

function disegnaGeneraVociModello() {
  const p = GENERA_MODELLO.proposta;
  const d = GENERA_MODELLO.dati;
  if (!p || !d) return;
  const versioneSalvata = STRUTTURA_PREV.modello_versione;
  const soluzione = typeof piuSoluzioniPreventivo === 'function' && piuSoluzioniPreventivo() && typeof nomeSoluzionePreventivo === 'function'
    ? nomeSoluzionePreventivo(soluzioneAttivaPreventivo, titoliSoluzioniPreventivo[String(soluzioneAttivaPreventivo)]) : '';
  ge('pgm-testa').innerHTML = (typeof htmlCasiGenera === 'function' ? htmlCasiGenera() : '') +
    '<div class="al2 i" style="margin-bottom:8px;font-size:13px">Modell' + (d.modelli.length === 1 ? 'o attivo: ' : 'i attivi: ') +
      d.modelli.map(function(m) { return '<b>' + esc(nomeModelloGenera(m)) + '</b>'; }).join(', ') +
      (soluzione ? '<br>Le voci vanno nella soluzione aperta: <b>' + esc(soluzione) + '</b>.' : '') +
      '<br>Le voci nuove nascono con il costo del catalogo (se il modello ha il prodotto) e il <b>prezzo da scrivere</b> (o «📈 Applica prezzi a scaglioni»). Nulla cambia finché non premi «✅ Applica» e poi <b>💾 Salva preventivo</b>.</div>' +
    (versioneSalvata && versioneSalvata !== p.versione
      ? '<div class="al2 w" style="margin-bottom:8px;font-size:13px">Questo preventivo è stato fatto con <b>' + esc(versioneSalvata) + '</b>; oggi il modello attivo è <b>' + esc(p.versione) +
        '</b>. Le voci di oggi restano come sono: qui sotto vedi solo le differenze, decidi tu.</div>' : '');
  const perLuogo = {};
  p.righe.forEach(function(x, k) { (perLuogo[x.luogo.chiave] = perLuogo[x.luogo.chiave] || []).push({ x: x, k: k }); });
  const blocchi = p.luoghi.filter(function(l) { return perLuogo[l.chiave]; }).map(function(l) {
    const elenco = perLuogo[l.chiave];
    const haFigli = elenco.some(function(e) {
      if (!e.x.riga || !String(e.x.riga.sottocomponente || '').trim()) return false;
      if (e.x.tipo === 'nuova' || e.x.tipo === 'zero') return true;
      return !!e.x.voce && e.x.voce.origine === 'modello' && ['uguale', 'quantita', 'quantita_corretta'].indexOf(e.x.tipo) >= 0;
    });
    return '<div class="card pgm-luogo" data-luogo="' + esc(l.chiave) + '" style="margin-bottom:10px;padding:10px">' +
      '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">' +
        '<div style="font-weight:700;overflow-wrap:anywhere">📂 ' + esc(l.gruppo || l.nome) + (l.tolta ? ' <span class="bx bgray">posizione tolta</span>' : '') + '</div>' +
        (haFigli ? '<label style="display:flex;gap:6px;align-items:center;font-size:12px;font-weight:400"><input type="checkbox" class="pgm-compreso" data-luogo="' + esc(l.chiave) + '"' +
          (p.compresi[l.chiave] ? ' checked' : '') + ' onchange="sceltaCompresoGenera(this)" style="width:auto"> 📦 Offerta a corpo comprensiva dei componenti (costo 0 con nota)</label>' : '') +
      '</div>' +
      '<div style="font-size:12px;color:var(--m);margin-bottom:4px;overflow-wrap:anywhere">' + esc(l.nome) + '</div>' +
      elenco.map(function(e) { return htmlRigaGenera(e.x, e.k); }).join('') +
    '</div>';
  });
  const differenze = p.righe.filter(function(x) { return x.tipo !== 'uguale' && x.tipo !== 'a_mano'; }).length;
  ge('pgm-elenco').innerHTML = (differenze ? '' : '<div class="al2 i" style="margin-bottom:8px">Nessuna differenza: le voci del preventivo corrispondono già al modello e alle schede di rilievo.</div>') +
    (blocchi.length ? blocchi.join('') : '<div class="empty">Il modello non propone voci per queste schede.</div>');
  aggiornaBottoneApplicaGenera();
}

function aggiornaBottoneApplicaGenera() {
  const p = GENERA_MODELLO.proposta;
  const b = ge('pgm-applica');
  if (!p || !b) return;
  const scelte = p.righe.filter(function(r) { return r.scelta; }).length;
  b.textContent = '✅ Applica le righe scelte (' + scelte + ')';
  b.disabled = !scelte && !Object.keys(p.compresi).some(function(c) { return p.compresi[c]; });
}

function sceltaRigaGenera(el) {
  const p = GENERA_MODELLO.proposta;
  const x = p && p.righe[Number(el.dataset.k)];
  if (!x) return;
  x.scelta = !!el.checked;
  aggiornaBottoneApplicaGenera();
}

function sceltaCompresoGenera(el) {
  const p = GENERA_MODELLO.proposta;
  if (!p) return;
  p.compresi[el.dataset.luogo] = !!el.checked;
  aggiornaBottoneApplicaGenera();
}

// ── Applica: solo l'editor (Annulla funziona), poi 💾 Salva ────────────
function nuovaVoceDaRigaGenera(x, padre) {
  const r = x.riga;
  const prod = r.componente_id ? GENERA_MODELLO.dati.prodotti[r.componente_id] : null;
  const c = prod && typeof costoProdottoFasce === 'function' ? costoProdottoFasce(prod) : { costo: 0 };
  const unita = prod ? (typeof unitaVoceDaCatalogo === 'function' ? unitaVoceDaCatalogo(prod.unita_prezzo || prod.um) : 'pz') : 'pz';
  const voce = {
    id: null,
    _chiave: 'nuova-' + Date.now() + '-' + Math.random().toString(36).slice(2),
    categoria: categoriaRigaGenera(r),
    descrizione: descrizioneRigaGenera(r, !padre && !!String(r.sottocomponente || '').trim()),
    unita_misura: unita,
    quantita: x.quantita,
    quantita_um: '',
    costo_unitario: Math.round((Number(c.costo) || 0) * 100) / 100,
    prezzo_unitario: 0,
    gruppo: x.luogo.gruppo || null,
    posizione_id: x.luogo.posizioneId || null,
    componente_id: r.componente_id || null,
    origine: 'modello',
    quantita_calcolata: x.quantita,
    quantita_motivo: null
  };
  if (typeof scontoAcquistiEditorDisponibile !== 'undefined' && scontoAcquistiEditorDisponibile) voce.sconto_acquisti_perc = 0;
  if (padre) {
    if (padre.id) voce.padre_voce_id = padre.id;
    else voce._padre_chiave = padre._chiave;
  }
  if (typeof voceCasoGenera === 'function') voceCasoGenera(voce, x);
  return voce;
}

function applicaGeneraVociModello() {
  const p = GENERA_MODELLO.proposta;
  if (!p || !generaVociModelloPossibile()) return;
  if (typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate) { toast('Il cliente ha già dato l\'esito: le voci non si cambiano più', 'err'); return; }
  registraStatoUndoPreventivo('genera-modello-' + Date.now());
  let nuove = 0, aggiornate = 0, tolte = 0, compresi = 0, prezziAzzerati = 0, casi = 0;
  const applicate = [];
  p.luoghi.forEach(function(luogo) {
    const righe = p.righe.filter(function(x) { return x.luogo === luogo; });
    // voce principale di ogni componente (esistente o appena creata)
    const principali = {};
    righe.forEach(function(x) {
      if (!x.riga || String(x.riga.sottocomponente || '').trim()) return;
      if (x.voce && x.tipo !== 'togli') principali[chiaveRigaPadreGenera(x.riga)] = x.voce;
    });
    righe.forEach(function(x) {
      if (!x.riga || String(x.riga.sottocomponente || '').trim() || !x.scelta) return;
      if (x.tipo === 'nuova' || x.tipo === 'zero') {
        const v = nuovaVoceDaRigaGenera(x, null);
        vociPreventivoDati.push(v);
        x.voce = v;
        principali[chiaveRigaPadreGenera(x.riga)] = v;
        applicate.push(v);
        nuove++;
      }
    });
    righe.forEach(function(x) {
      if (!x.scelta) return;
      const figlio = x.riga && String(x.riga.sottocomponente || '').trim();
      if ((x.tipo === 'nuova' || x.tipo === 'zero') && figlio) {
        const padre = principali[chiaveRigaPadreGenera(x.riga)] || null;
        const v = nuovaVoceDaRigaGenera(x, padre && !padre.padre_voce_id && !padre._padre_chiave ? padre : null);
        vociPreventivoDati.push(v);
        x.voce = v;
        applicate.push(v);
        nuove++;
      } else if (x.tipo === 'quantita') {
        x.voce.quantita = x.quantita;
        x.voce.quantita_calcolata = x.quantita;
        x.voce.quantita_motivo = null;
        applicate.push(x.voce);
        aggiornate++;
      } else if (x.tipo === 'quantita_corretta') {
        // la correzione manuale (quantità e motivo) resta
        x.voce.quantita_calcolata = x.quantita;
        applicate.push(x.voce);
        aggiornate++;
      } else if (x.tipo === 'togli' && x.voce) {
        const i = vociPreventivoDati.indexOf(x.voce);
        if (i >= 0) {
          vociPreventivoDati.splice(i, 1);
          if (x.voce.id && vociEliminatePreventivo.indexOf(x.voce.id) < 0) vociEliminatePreventivo.push(x.voce.id);
          tolte++;
        }
      }
      // F16.32: voce già nel preventivo da cambiare per il caso scelto
      if (x.voce && (x.tipo === 'caso' || x.tipo === 'quantita' || x.tipo === 'quantita_corretta') &&
          (x.cambiaCaso || x.nuovoCosto !== undefined) && typeof applicaCasoVoceGenera === 'function') {
        applicaCasoVoceGenera(x.voce, x);
        casi++;
      }
    });
    // offerta a corpo comprensiva: SOLO i componenti generati dal modello
    // (origine 'modello') a costo 0 con nota; con un prezzo già scritto anche
    // il prezzo va a 0 (il PDF dice «compreso»: la voce non si fa pagare).
    // Le voci scritte a mano restano identiche.
    if (p.compresi[luogo.chiave]) {
      vociDelLuogoGenera(luogo).forEach(function(v) {
        if (v.origine !== 'modello') return;
        if (!(typeof padreVocePreventivo === 'function' && padreVocePreventivo(v))) return;
        v.costo_unitario = 0;
        if (numeroPreventivo(v.prezzo_unitario) > 0) { v.prezzo_unitario = 0; prezziAzzerati++; }
        if (String(v.descrizione || '').indexOf(NOTA_COMPRESO_MODELLO.trim()) < 0) v.descrizione = String(v.descrizione || '').trim() + NOTA_COMPRESO_MODELLO;
        compresi++;
      });
    }
  });
  if (nuove || aggiornate) {
    // voci applicate (chiave e quantità calcolata): dopo «Annulla» non ci sono
    // più e la versione del modello non si scrive (resta quella di prima)
    const prima = GENERA_MODELLO.versioneDaSalvare && GENERA_MODELLO.versioneDaSalvare.preventivoId === currentPreventivoId
      ? GENERA_MODELLO.versioneDaSalvare : null;
    GENERA_MODELLO.versioneDaSalvare = {
      preventivoId: currentPreventivoId, testo: p.versione,
      prima: prima ? prima.prima : (STRUTTURA_PREV.modello_versione || null),
      voci: (prima ? prima.voci : []).concat(applicate.map(function(v) { return { chiave: v._chiave || null, id: v.id || null, qc: v.quantita_calcolata }; }))
    };
    STRUTTURA_PREV.modello_versione = p.versione || STRUTTURA_PREV.modello_versione;
  }
  if (typeof casoApplicatoGenera === 'function') casoApplicatoGenera();
  closeM('m-genera-voci-modello');
  GENERA_MODELLO.proposta = null;
  disegnaVociPreventivo();
  if (typeof aggiornaAvvisiModificheVociPreventivo === 'function') aggiornaAvvisiModificheVociPreventivo();
  const pezzi = [];
  if (nuove) pezzi.push(nuove + (nuove === 1 ? ' voce nuova' : ' voci nuove'));
  if (aggiornate) pezzi.push(aggiornate + (aggiornate === 1 ? ' quantità aggiornata' : ' quantità aggiornate'));
  if (tolte) pezzi.push(tolte + (tolte === 1 ? ' voce tolta' : ' voci tolte'));
  if (casi) pezzi.push(casi + (casi === 1 ? ' voce cambiata per il caso scelto' : ' voci cambiate per il caso scelto'));
  if (compresi) pezzi.push(compresi + (compresi === 1 ? ' componente del modello compreso' : ' componenti del modello compresi') + ' a costo 0' +
    (prezziAzzerati ? ' (' + prezziAzzerati + (prezziAzzerati === 1 ? ' aveva un prezzo, messo a 0' : ' avevano un prezzo, messo a 0') + ')' : ''));
  toast((pezzi.join(', ') || 'Nessuna modifica') + ': controlla costi e prezzi, poi premi 💾 Salva preventivo', 'ok');
}

// Le voci applicate da «Applica» sono ancora nell'editor (con la quantità
// calcolata data dal modello)? false dopo «Annulla».
function vociModelloApplicateGenera() {
  const v = GENERA_MODELLO.versioneDaSalvare;
  if (!v || v.preventivoId !== currentPreventivoId) return false;
  const voci = typeof vociTuttePreventivo === 'function' ? vociTuttePreventivo() : vociPreventivoDati;
  return (v.voci || []).some(function(a) {
    return voci.some(function(x) {
      return x.origine === 'modello' && ((a.chiave && x._chiave === a.chiave) || (a.id && x.id === a.id)) &&
        Math.abs(Number(x.quantita_calcolata) - Number(a.qc)) < 0.0005;
    });
  });
}

// ── Agganci ─────────────────────────────────────────────────────────────
// modello_versione nel salvataggio del preventivo (solo dopo «Applica»)
if (typeof datiStrutturaPreventivo === 'function') {
  const datiStrutturaPreventivoSenzaModello = datiStrutturaPreventivo;
  // eslint-disable-next-line no-global-assign
  datiStrutturaPreventivo = function() {
    const out = datiStrutturaPreventivoSenzaModello.apply(this, arguments) || {};
    const v = GENERA_MODELLO.versioneDaSalvare;
    if (v && v.preventivoId === currentPreventivoId && Object.prototype.hasOwnProperty.call(out, 'tipo_contratto') && v.testo && vociModelloApplicateGenera()) {
      out.modello_versione = String(v.testo).slice(0, MODELLO_VERSIONE_MAX);
    }
    return out;
  };
}

if (typeof renderCostiPreventivo === 'function') {
  const renderCostiPreventivoSenzaModello = renderCostiPreventivo;
  // eslint-disable-next-line no-global-assign
  renderCostiPreventivo = async function() {
    // le voci si rileggono dal database: la versione da scrivere (se c'era) è
    // già salvata o persa con le modifiche
    GENERA_MODELLO.versioneDaSalvare = null;
    const risultato = await renderCostiPreventivoSenzaModello.apply(this, arguments);
    try { await preparaBottoneGeneraModello(); } catch (e) { console.warn('Genera voci dal modello:', e); }
    return risultato;
  };
}

if (typeof disegnaVociPreventivo === 'function') {
  const disegnaVociPreventivoSenzaModello = disegnaVociPreventivo;
  // eslint-disable-next-line no-global-assign
  disegnaVociPreventivo = function() {
    // dopo «Annulla» di «Applica»: nel riquadro torna la versione di prima
    const v = GENERA_MODELLO.versioneDaSalvare;
    if (v && v.preventivoId === currentPreventivoId && !vociModelloApplicateGenera()) STRUTTURA_PREV.modello_versione = v.prima;
    else if (v && v.preventivoId === currentPreventivoId) STRUTTURA_PREV.modello_versione = v.testo;
    const risultato = disegnaVociPreventivoSenzaModello.apply(this, arguments);
    try { if (GENERA_MODELLO.bottone) mostraBottoneGeneraModello(); } catch (e) { console.warn('Genera voci dal modello:', e); }
    return risultato;
  };
}
