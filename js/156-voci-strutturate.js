// ════════════════════════════════════════════════════════════════════
// 156 — F16.15 Voci del preventivo strutturate (database: sql/316)
// ════════════════════════════════════════════════════════════════════
// Nell'editor delle voci del preventivo per il cliente (Acquisti e
// titolare) le voci si possono, SE SI VUOLE, mettere in GRUPPI (una
// lavorazione o una posizione: «P-01 Porta REI 120», «Verniciatura»), una
// voce può stare SOTTO un'altra come componente (maniglione sotto la
// porta), può avere la POSIZIONE del rilievo, il COMPONENTE del catalogo,
// l'ORIGINE (modello, fornitore, manuale...) e la QUANTITÀ CALCOLATA con il
// motivo se la quantità è diversa. Sul preventivo: tipo di contratto (a
// corpo / a misura) e versione del modello.
// Vincoli di Erika (13/11 e piano F16 del 03/12): tutto facoltativo, nessun
// passaggio nuovo obbligatorio, "obbligatorio" = solo avviso giallo (la
// quantità cambiata senza motivo NON ferma il salvataggio). L'editor di
// oggi resta uguale (+ Aggiungi voce, catalogo, computo, Annulla, ▲▼,
// soluzioni alternative di js/150); i prezzi e i totali non cambiano.
// - Ogni voce ha in fondo «🧩 Gruppo, posizione, componente» (chiuso):
//   dentro gruppo, voce sopra, posizione, quantità del rilievo, codice del
//   componente, origine. Le voci di un gruppo restano una dopo l'altra, con
//   un'intestazione «📂 nome · N voci · totale» (✏️ Rinomina, + Voce nel
//   gruppo); i componenti sono rientrati sotto la loro voce.
// - Quantità diversa da quella calcolata: avviso giallo sulla voce con il
//   menu «Perché?» (motivo da elenco).
// - «Usa nel preventivo cliente» (js/18b): se l'offerta ha il dettaglio per
//   posizione (sql/241) e il preventivo ha voci con le stesse posizioni, si
//   chiede se scrivere il costo su quelle voci; «Annulla» = voce «a corpo»
//   come sempre.
// - PDF del cliente: invariato (le voci di un gruppo sono già vicine).
// Senza sql/316 (colonna preventivi_voci.gruppo) nulla cambia: nessun
// riquadro, nessuna richiesta alle colonne nuove (la presenza si vede da
// righe lette con select *).
// Agganci: renderCostiPreventivo e salvataggio (js/18e), disegno, campi,
// fotografie e Annulla (js/18c); qui si avvolgono disegnaVociPreventivo e
// usaQuotazioneFornitoreNelPreventivo.
// ════════════════════════════════════════════════════════════════════

const GRUPPO_VOCE_MAX = 80;
const ORIGINI_VOCE_PREVENTIVO = {
  modello: 'Dal modello',
  fornitore: 'Dall\'offerta del fornitore',
  manuale_senza_modello: 'Manuale (nessun modello)',
  fuori_modello: 'Fuori modello (aggiunta)',
  obbligatoria: 'Obbligatoria'
};
const MOTIVI_QUANTITA_VOCE = {
  misura_ricontrollata: 'Misura ricontrollata (rilievo o disegno)',
  sfrido_posa: 'Sfrido o scarto di posa',
  confezioni_minimo_ordine: 'Confezioni intere o minimo d\'ordine',
  richiesta_cliente: 'Richiesta del cliente',
  indicazione_tecnica: 'Indicazione dell\'ingegnere o del tecnico',
  calcolo_da_correggere: 'La quantità calcolata era sbagliata',
  altro: 'Altro'
};
const TIPI_CONTRATTO_PREVENTIVO = { a_corpo: 'A corpo', a_misura: 'A misura' };
const CAMPI_STRUTTURA_VOCE = ['gruppo', 'padre_voce_id', 'posizione_id', 'componente_id', 'origine', 'quantita_calcolata', 'quantita_motivo'];

let vociStrutturateDisponibile = null;   // null = non si sa ancora
const STRUTTURA_PREV = { id: null, tipo_contratto: null, modello_versione: null, progettoId: null, posizioni: [], prodotti: {} };

// "Annulla" rimette anche questi campi della voce (js/18c)
if (typeof CAMPI_EDITOR_VOCE_PREVENTIVO !== 'undefined') {
  CAMPI_STRUTTURA_VOCE.concat(['_padre_chiave']).forEach(function(c) {
    if (CAMPI_EDITOR_VOCE_PREVENTIVO.indexOf(c) < 0) CAMPI_EDITOR_VOCE_PREVENTIVO.push(c);
  });
}

function vociStrutturateAttive() {
  return vociStrutturateDisponibile === true && ['commerciale', 'titolare'].includes(ROLE);
}

function testoGruppoVoce(t) {
  return String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, GRUPPO_VOCE_MAX);
}

function chiaveVocePreventivo(voce) {
  return voce ? (voce.id || voce._chiave || '') : '';
}

// ── Caricamento (renderCostiPreventivo, js/18e) ──────────────────────
// Le voci sono lette con select *: se la colonna gruppo c'è si vede lì; senza
// voci si guarda il preventivo (select *, nessuna colonna nominata).
async function caricaStrutturaPreventivo(voci) {
  STRUTTURA_PREV.id = currentPreventivoId;
  STRUTTURA_PREV.tipo_contratto = null;
  STRUTTURA_PREV.modello_versione = null;
  STRUTTURA_PREV.progettoId = null;
  STRUTTURA_PREV.posizioni = [];
  if (vociStrutturateDisponibile === false) return;
  if (!['commerciale', 'titolare'].includes(ROLE)) return;
  const riga = (voci || [])[0];
  if (riga) vociStrutturateDisponibile = Object.prototype.hasOwnProperty.call(riga, 'gruppo');
  if (vociStrutturateDisponibile === false) return;
  let prev = null;
  try {
    const r = await db.from('preventivi').select('*').eq('id', currentPreventivoId).maybeSingle();
    prev = r.data || null;
  } catch (e) { prev = null; }
  if (!prev) return;
  if (vociStrutturateDisponibile === null) vociStrutturateDisponibile = Object.prototype.hasOwnProperty.call(prev, 'tipo_contratto');
  if (!vociStrutturateDisponibile) return;
  STRUTTURA_PREV.tipo_contratto = prev.tipo_contratto || null;
  STRUTTURA_PREV.modello_versione = prev.modello_versione || null;
  STRUTTURA_PREV.progettoId = prev.progetto_tecnico_id || null;
  if (STRUTTURA_PREV.progettoId && typeof verificaPosizioniDisponibili === 'function') {
    try {
      if (await verificaPosizioniDisponibili()) {
        const { data } = await db.from('progetti_tecnici_posizioni')
          .select('id, codice, ubicazione, quantita, tolta')
          .eq('progetto_tecnico_id', STRUTTURA_PREV.progettoId).order('numero');
        STRUTTURA_PREV.posizioni = data || [];
      }
    } catch (e) { STRUTTURA_PREV.posizioni = []; }
  }
  const ids = Array.from(new Set((voci || []).map(function(x) { return x.componente_id; }).filter(Boolean)))
    .filter(function(id) { return !STRUTTURA_PREV.prodotti[id]; });
  if (ids.length) {
    try {
      const { data } = await db.from('prodotti_catalogo').select('id, codice, articolo').in('id', ids);
      (data || []).forEach(function(p) { STRUTTURA_PREV.prodotti[p.id] = p; });
    } catch (e) { /* solo l'etichetta */ }
  }
  if (typeof compattaGruppiVociPreventivo === 'function') compattaGruppiVociPreventivo(voci);
}

// ── Ordine: gruppi uno dopo l'altro, componenti sotto la loro voce ────
// Si usa SOLO se almeno una voce ha un gruppo o una voce sopra (i preventivi
// di prima restano nel loro ordine). Ordine stabile: ogni gruppo nel punto
// della sua prima voce.
function compattaGruppiVociPreventivo(voci) {
  const elenco = voci || vociPreventivoDati;
  if (!elenco.some(function(v) { return v.gruppo || v.padre_voce_id || v._padre_chiave; })) return;
  const perChiave = {};
  elenco.forEach(function(v) { const k = chiaveVocePreventivo(v); if (k) perChiave[k] = v; });
  const padreDi = function(v) {
    const p = perChiave[v.padre_voce_id || v._padre_chiave || ''];
    return p && p !== v && !(p.padre_voce_id || p._padre_chiave) ? p : null;
  };
  const principali = elenco.filter(function(v) { return !padreDi(v); });
  const ordineGruppi = [];
  principali.forEach(function(v) { const g = testoGruppoVoce(v.gruppo); if (ordineGruppi.indexOf(g) < 0) ordineGruppi.push(g); });
  const nuovo = [];
  ordineGruppi.forEach(function(g) {
    principali.filter(function(v) { return testoGruppoVoce(v.gruppo) === g; }).forEach(function(v) {
      nuovo.push(v);
      elenco.forEach(function(c) { if (c !== v && padreDi(c) === v) nuovo.push(c); });
    });
  });
  if (nuovo.length !== elenco.length) return; // sicurezza: nessuna voce persa
  elenco.splice.apply(elenco, [0, elenco.length].concat(nuovo));
}

function padreVocePreventivo(voce, voci) {
  if (!voce || !(voce.padre_voce_id || voce._padre_chiave)) return null;
  const elenco = voci || vociPreventivoDati;
  const p = elenco.find(function(x) {
    return x !== voce && ((voce.padre_voce_id && x.id === voce.padre_voce_id) || (voce._padre_chiave && x._chiave === voce._padre_chiave));
  });
  if (!p || p.padre_voce_id || p._padre_chiave) return null;
  if (typeof soluzioneVocePreventivo === 'function' && typeof soluzioniAttiveEditor === 'function' && soluzioniAttiveEditor() &&
      soluzioneVocePreventivo(p) !== soluzioneVocePreventivo(voce)) return null;
  return p;
}

function componentiVocePreventivo(voce) {
  return vociPreventivoDati.filter(function(x) { return x !== voce && padreVocePreventivo(x) === voce; });
}

function quantitaDiversaVoce(voce) {
  if (!voce || voce.quantita_calcolata === null || voce.quantita_calcolata === undefined || voce.quantita_calcolata === '') return false;
  return Math.abs(numeroPreventivo(voce.quantita) - Number(voce.quantita_calcolata)) > 0.0005;
}

function numeroQuantitaTesto(n) {
  return typeof campoNumeroVocePreventivo === 'function' ? campoNumeroVocePreventivo(n) : String(n);
}

// ── Pezzi dell'editor (agganci in js/18c) ───────────────────────────
// Intestazione del gruppo prima della prima voce di ogni gruppo
function htmlGruppoVocePreventivo(indice) {
  if (!vociStrutturateAttive()) return '';
  const voci = vociPreventivoDati;
  if (!voci.some(function(v) { return testoGruppoVoce(v.gruppo); })) return '';
  const voce = voci[indice];
  if (padreVocePreventivo(voce)) return '';
  const g = testoGruppoVoce(voce.gruppo);
  // il gruppo della voce principale precedente
  let prima = null;
  for (let i = indice - 1; i >= 0; i--) { if (!padreVocePreventivo(voci[i])) { prima = testoGruppoVoce(voci[i].gruppo); break; } }
  if (prima !== null && prima === g) return '';
  const delGruppo = voci.filter(function(v) {
    const p = padreVocePreventivo(v);
    return testoGruppoVoce((p || v).gruppo) === g;
  });
  const totale = delGruppo.reduce(function(t, v) { return t + totaleVocePreventivo(v, 'vendita'); }, 0);
  const bloccate = typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate;
  return '<div class="pvv-gruppo-testa" data-indice="' + indice + '" data-gruppo="' + esc(g) + '">' +
    '<div style="min-width:0"><b>' + (g ? '📂 ' + esc(g) : '📄 Voci senza gruppo') + '</b>' +
    '<span class="pvv-gruppo-info"> · ' + delGruppo.length + (delGruppo.length === 1 ? ' voce' : ' voci') + ' · ' + euroPreventivo(totale) + '</span></div>' +
    (bloccate ? '' : '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
      (g ? '<button type="button" class="btn sm" data-g="' + esc(g) + '" onclick="rinominaGruppoVociPreventivo(this.dataset.g)">✏️ Rinomina</button>' : '') +
      '<button type="button" class="btn sm" data-g="' + esc(g) + '" onclick="aggiungiVoceNelGruppoPreventivo(this.dataset.g)">+ Voce ' + (g ? 'nel gruppo' : 'senza gruppo') + '</button></div>') +
    '</div>';
}

// Totali dei gruppi mentre si scrive (aggiornaCampoVocePreventivo, js/18c)
function aggiornaTestateGruppiVociPreventivo() {
  if (!vociStrutturateAttive()) return;
  document.querySelectorAll('#pvd-costi-content .pvv-gruppo-testa').forEach(function(el) {
    const i = Number(el.getAttribute('data-indice'));
    const html = htmlGruppoVocePreventivo(i);
    if (html) el.outerHTML = html;
  });
}

function riassuntoStrutturaVoce(voce) {
  const pezzi = [];
  const g = testoGruppoVoce(voce.gruppo);
  if (g) pezzi.push('📂 ' + esc(g));
  const p = padreVocePreventivo(voce);
  if (p) pezzi.push('↳ sotto «' + esc(String(p.descrizione || 'voce').slice(0, 30)) + '»');
  const pos = STRUTTURA_PREV.posizioni.find(function(x) { return x.id === voce.posizione_id; });
  if (pos) pezzi.push('📍 ' + esc(pos.codice));
  const prod = voce.componente_id && STRUTTURA_PREV.prodotti[voce.componente_id];
  if (prod) pezzi.push('🔩 ' + esc(prod.codice));
  if (voce.origine && ORIGINI_VOCE_PREVENTIVO[voce.origine]) pezzi.push(esc(ORIGINI_VOCE_PREVENTIVO[voce.origine]));
  return pezzi.length ? pezzi.join(' · ') : 'facoltativo';
}

function htmlAvvisoQuantitaVoce(voce, indice) {
  if (!vociStrutturateAttive() || !quantitaDiversaVoce(voce)) return '';
  const bloccate = typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate;
  const opzioni = '<option value="">Perché? (scegli)</option>' + Object.keys(MOTIVI_QUANTITA_VOCE).map(function(k) {
    return '<option value="' + k + '"' + (voce.quantita_motivo === k ? ' selected' : '') + '>' + esc(MOTIVI_QUANTITA_VOCE[k]) + '</option>';
  }).join('');
  return '<div class="al2 ' + (voce.quantita_motivo ? 'i' : 'w') + ' pvv-avviso-quantita" style="margin:0 0 10px">' +
    (voce.quantita_motivo
      ? 'Quantità cambiata rispetto a quella calcolata (<b>' + esc(numeroQuantitaTesto(voce.quantita_calcolata)) + '</b>).'
      : '⚠️ La quantità è diversa da quella calcolata (<b>' + esc(numeroQuantitaTesto(voce.quantita_calcolata)) + '</b>): scegli il motivo (non blocca il salvataggio).') +
    '<select class="pvv-motivo-quantita" style="margin-top:6px;width:100%"' + (bloccate ? ' disabled' : '') +
    ' onchange="scriviMotivoQuantitaVoce(' + indice + ', this.value)">' + opzioni + '</select></div>';
}

function aggiornaAvvisoQuantitaVoce(indice) {
  const box = ge('pvv-avviso-q-' + indice);
  if (box) box.innerHTML = htmlAvvisoQuantitaVoce(vociPreventivoDati[indice], indice);
}

function htmlStrutturaVocePreventivo(voce, indice) {
  if (!vociStrutturateAttive()) return '';
  const voci = vociPreventivoDati;
  const g = testoGruppoVoce(voce.gruppo);
  const padre = padreVocePreventivo(voce);
  const haComponenti = componentiVocePreventivo(voce).length > 0;
  // voce sopra: voci principali dello stesso gruppo (non sé stessa)
  const candidati = haComponenti ? [] : voci.map(function(v, i) { return { v: v, i: i }; }).filter(function(x) {
    return x.v !== voce && !padreVocePreventivo(x.v) && testoGruppoVoce(x.v.gruppo) === g;
  });
  const opzPadre = '<option value="">— nessuna (voce principale) —</option>' + candidati.map(function(x) {
    return '<option value="' + esc(chiaveVocePreventivo(x.v)) + '"' + (padre === x.v ? ' selected' : '') + '>Voce ' + (x.i + 1) + ' · ' + esc(String(x.v.descrizione || '').slice(0, 50)) + '</option>';
  }).join('');
  const posizioni = STRUTTURA_PREV.posizioni.filter(function(p) { return !p.tolta || p.id === voce.posizione_id; });
  const opzPos = '<option value="">— nessuna —</option>' + posizioni.map(function(p) {
    return '<option value="' + esc(p.id) + '"' + (voce.posizione_id === p.id ? ' selected' : '') + '>' + esc(p.codice) +
      (p.ubicazione ? ' · ' + esc(String(p.ubicazione).slice(0, 40)) : '') + ' (' + esc(numeroQuantitaTesto(p.quantita)) + ')</option>';
  }).join('');
  const pos = posizioni.find(function(p) { return p.id === voce.posizione_id; });
  const opzOrigine = '<option value="">Non indicata</option>' + Object.keys(ORIGINI_VOCE_PREVENTIVO).map(function(k) {
    return '<option value="' + k + '"' + (voce.origine === k ? ' selected' : '') + '>' + esc(ORIGINI_VOCE_PREVENTIVO[k]) + '</option>';
  }).join('');
  const prod = voce.componente_id && STRUTTURA_PREV.prodotti[voce.componente_id];
  const aperta = !!voce._strutturaAperta;
  return '<details class="pvv-struttura" data-indice="' + indice + '"' + (aperta ? ' open' : '') +
    ' ontoggle="segnaStrutturaApertaVoce(' + indice + ', this.open)">' +
    '<summary><span>🧩 Gruppo, posizione, componente</span> <span class="pvv-struttura-riassunto">' + riassuntoStrutturaVoce(voce) + '</span></summary>' +
    '<div class="pvv-struttura-corpo">' +
      '<div class="fr">' +
        '<div class="f"><label>Gruppo (lavorazione o posizione)</label>' +
          '<input type="text" class="pvv-gruppo" maxlength="' + GRUPPO_VOCE_MAX + '" autocomplete="off" list="pvv-gruppi-elenco" value="' + esc(g) + '"' +
          (padre ? ' disabled title="Il componente sta nel gruppo della sua voce"' : '') +
          ' placeholder="Es. P-01 Porta REI 120" onchange="scriviGruppoVocePreventivo(' + indice + ', this.value)"></div>' +
        '<div class="f"><label>Sotto la voce (componente)</label>' +
          '<select class="pvv-padre"' + (haComponenti ? ' disabled title="Questa voce ha già dei componenti"' : '') +
          ' onchange="scegliPadreVocePreventivo(' + indice + ', this.value)">' + opzPadre + '</select></div>' +
      '</div>' +
      '<div class="fr">' +
        (STRUTTURA_PREV.posizioni.length
          ? '<div class="f"><label>Posizione del rilievo</label><select class="pvv-posizione" onchange="scegliPosizioneVocePreventivo(' + indice + ', this.value)">' + opzPos + '</select>' +
            (pos && Math.abs(numeroPreventivo(voce.quantita) - Number(pos.quantita)) > 0.0005
              ? '<button type="button" class="btn sm" style="margin-top:6px" onclick="usaQuantitaPosizioneVoce(' + indice + ')">📐 Usa la quantità del rilievo (' + esc(numeroQuantitaTesto(pos.quantita)) + ')</button>' : '') +
            '</div>'
          : '<div class="f"><label>Posizione del rilievo</label><div class="pvv-nota-struttura">' +
            (STRUTTURA_PREV.progettoId ? 'Il progetto non ha posizioni.' : 'Preventivo senza progetto tecnico.') + '</div></div>') +
        '<div class="f"><label>Origine della voce</label><select class="pvv-origine" onchange="scriviCampoStrutturaVoce(' + indice + ', \'origine\', this.value || null)">' + opzOrigine + '</select></div>' +
      '</div>' +
      '<div class="fr">' +
        '<div class="f"><label>Codice del componente (catalogo)</label>' +
          '<input type="text" class="pvv-componente-codice" autocomplete="off" value="' + esc(prod ? prod.codice : '') + '" placeholder="Es. codice del maniglione" onchange="cercaComponenteVocePreventivo(' + indice + ', this.value)">' +
          '<div class="pvv-nota-struttura">' + (prod ? esc(prod.articolo || '') : (voce.componente_id ? 'Prodotto del catalogo collegato' : 'Facoltativo')) + '</div></div>' +
        '<div class="f"><label>Quantità calcolata</label><div class="pvv-nota-struttura" style="padding-top:8px">' +
          (voce.quantita_calcolata !== null && voce.quantita_calcolata !== undefined && voce.quantita_calcolata !== ''
            ? '<b>' + esc(numeroQuantitaTesto(voce.quantita_calcolata)) + '</b> (proposta da rilievo, offerta o modello)'
            : 'Nessuna: la quantità è scritta a mano') + '</div></div>' +
      '</div>' +
    '</div></details>';
}

function htmlTestaStrutturaPreventivo() {
  if (!vociStrutturateAttive()) return '';
  const bloccate = typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate;
  const gruppi = [];
  vociPreventivoDati.forEach(function(v) { const x = testoGruppoVoce(v.gruppo); if (x && gruppi.indexOf(x) < 0) gruppi.push(x); });
  const senzaMotivo = vociPreventivoDati.filter(function(v) { return quantitaDiversaVoce(v) && !v.quantita_motivo; }).length;
  const opz = '<option value="">Non indicato</option>' + Object.keys(TIPI_CONTRATTO_PREVENTIVO).map(function(k) {
    return '<option value="' + k + '"' + (STRUTTURA_PREV.tipo_contratto === k ? ' selected' : '') + '>' + TIPI_CONTRATTO_PREVENTIVO[k] + '</option>';
  }).join('');
  return '<div class="card pvv-struttura-testa" id="pvv-struttura-testa">' +
    '<datalist id="pvv-gruppi-elenco">' + gruppi.map(function(x) { return '<option value="' + esc(x) + '"></option>'; }).join('') + '</datalist>' +
    '<div class="fr">' +
      '<div class="f"><label>Tipo di contratto</label><select id="pvv-tipo-contratto"' + (bloccate ? ' disabled' : '') +
        ' onchange="scriviTipoContrattoPreventivo(this.value)">' + opz + '</select></div>' +
      '<div class="f"><label>Gruppi di voci</label><div class="pvv-nota-struttura" style="padding-top:8px">' +
        (gruppi.length ? gruppi.length + (gruppi.length === 1 ? ' gruppo' : ' gruppi') + ': ' + gruppi.map(esc).join(', ')
          : 'Nessuno. Facoltativi: da «🧩 Gruppo, posizione, componente» in ogni voce.') +
        (STRUTTURA_PREV.modello_versione ? '<br>Modello: <b>' + esc(STRUTTURA_PREV.modello_versione) + '</b>' : '') +
      '</div></div>' +
    '</div>' +
    (senzaMotivo ? '<div class="al2 w" id="pvv-quantita-senza-motivo" style="margin:8px 0 0">⚠️ ' + senzaMotivo +
      (senzaMotivo === 1 ? ' voce ha' : ' voci hanno') + ' la quantità diversa da quella calcolata senza il motivo: sceglilo sulla voce (si salva lo stesso).</div>' : '') +
    '</div>';
}

// Dopo il disegno: riquadro in testa, componenti rientrati, gruppi aggiornati
if (typeof disegnaVociPreventivo === 'function') {
  const disegnaVociPreventivoSenzaStruttura = disegnaVociPreventivo;
  // eslint-disable-next-line no-global-assign
  disegnaVociPreventivo = function() {
    if (vociStrutturateAttive()) compattaGruppiVociPreventivo();
    const risultato = disegnaVociPreventivoSenzaStruttura.apply(this, arguments);
    try { completaDisegnoStrutturaVoci(); } catch (e) { console.warn('Voci strutturate:', e); }
    return risultato;
  };
}

// ▲▼ (js/18c): con i gruppi una voce si sposta dentro il suo gruppo
if (typeof spostaVocePreventivo === 'function') {
  const spostaVocePreventivoSenzaGruppi = spostaVocePreventivo;
  // eslint-disable-next-line no-global-assign
  spostaVocePreventivo = function(indice, direzione) {
    if (vociStrutturateAttive() && vociPreventivoDati.some(function(v) { return padreVocePreventivo(v); })) {
      return spostaBloccoVocePreventivo(indice, direzione);
    }
    if (vociStrutturateAttive()) {
      const a = vociPreventivoDati[indice];
      const b = vociPreventivoDati[indice + direzione];
      if (a && b) {
        const ga = testoGruppoVoce((padreVocePreventivo(a) || a).gruppo);
        const gb = testoGruppoVoce((padreVocePreventivo(b) || b).gruppo);
        if (ga !== gb) {
          toast('La voce si sposta dentro il suo gruppo: per portarla in un altro gruppo cambialo da «🧩 Gruppo, posizione, componente»', 'err');
          return;
        }
      }
    }
    return spostaVocePreventivoSenzaGruppi.apply(this, arguments);
  };
}

// Con i componenti: una voce principale si sposta insieme ai suoi componenti
// (scambio con la voce principale vicina dello stesso gruppo); un componente
// si sposta solo tra i componenti della stessa voce.
function spostaBloccoVocePreventivo(indice, direzione) {
  if (typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate) return;
  const voci = vociPreventivoDati;
  const voce = voci[indice];
  if (!voce) return;
  const padre = padreVocePreventivo(voce);
  let nuovo = null;
  if (padre) {
    const fratelli = componentiVocePreventivo(padre);
    const altro = fratelli[fratelli.indexOf(voce) + direzione];
    if (!altro) {
      toast('Il componente si sposta solo tra i componenti della stessa voce', 'err');
      return;
    }
    nuovo = voci.slice();
    const j = nuovo.indexOf(altro);
    nuovo[indice] = altro;
    nuovo[j] = voce;
  } else {
    // voce principale vicina, saltando i componenti
    let vicina = null;
    for (let i = indice + direzione; i >= 0 && i < voci.length; i += direzione) {
      if (!padreVocePreventivo(voci[i])) { vicina = voci[i]; break; }
    }
    if (!vicina) return;
    if (testoGruppoVoce(vicina.gruppo) !== testoGruppoVoce(voce.gruppo)) {
      toast('La voce si sposta dentro il suo gruppo: per portarla in un altro gruppo cambialo da «🧩 Gruppo, posizione, componente»', 'err');
      return;
    }
    const blocco = function(v) { return [v].concat(componentiVocePreventivo(v)); };
    const prima = direzione < 0 ? blocco(vicina) : blocco(voce);
    const dopo = direzione < 0 ? blocco(voce) : blocco(vicina);
    const inizio = voci.indexOf(prima[0]);
    const tratto = prima.concat(dopo);
    // sicurezza: i due blocchi devono essere uno dopo l'altro
    const contigui = tratto.every(function(v, k) { return voci[inizio + k] === v; });
    if (!contigui) return;
    nuovo = voci.slice();
    nuovo.splice.apply(nuovo, [inizio, tratto.length].concat(dopo, prima));
  }
  registraStatoUndoPreventivo('sposta-' + Date.now());
  voci.splice.apply(voci, [0, voci.length].concat(nuovo));
  disegnaVociPreventivo();
  if (typeof aggiornaAvvisiModificheVociPreventivo === 'function') aggiornaAvvisiModificheVociPreventivo();
  const card = ge('pvv-voce-' + voci.indexOf(voce));
  if (card && card.scrollIntoView) card.scrollIntoView({ block: 'nearest' });
}

function completaDisegnoStrutturaVoci() {
  const box = ge('pvd-costi-content');
  if (!box || !vociStrutturateAttive()) return;
  const avvisi = box.querySelector('.pvv-avvisi-modifiche');
  if (avvisi) avvisi.insertAdjacentHTML('afterend', htmlTestaStrutturaPreventivo());
  vociPreventivoDati.forEach(function(voce, i) {
    const card = ge('pvv-voce-' + i);
    if (!card) return;
    const p = padreVocePreventivo(voce);
    card.classList.toggle('pvv-componente', !!p);
    if (p) {
      // sotto la riga «Voce N ▲▼ … Elimina»
      const riga = card.firstElementChild;
      const n = vociPreventivoDati.indexOf(p) + 1;
      if (riga && !card.querySelector('.pvv-componente-di')) {
        riga.insertAdjacentHTML('afterend', '<div class="pvv-componente-di">↳ componente della voce ' + n + ' «' + esc(String(p.descrizione || '').slice(0, 40)) + '»</div>');
      }
    }
  });
  if (vociPreventivoBloccate) {
    box.querySelectorAll('.pvv-struttura input, .pvv-struttura select, .pvv-struttura-testa select, .pvv-avviso-quantita select').forEach(function(c) { c.disabled = true; });
  }
}

function aggiornaTestaStrutturaPreventivo() {
  const vecchio = ge('pvv-struttura-testa');
  if (!vecchio) return;
  vecchio.insertAdjacentHTML('afterend', htmlTestaStrutturaPreventivo());
  vecchio.remove();
}

function segnaStrutturaApertaVoce(indice, aperta) {
  const voce = vociPreventivoDati[indice];
  if (!voce) return;
  if (aperta) Object.defineProperty(voce, '_strutturaAperta', { value: true, writable: true, configurable: true, enumerable: false });
  else if (voce._strutturaAperta) voce._strutturaAperta = false;
}

function strutturaModificabile() {
  if (typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate) {
    toast('Il cliente ha già dato l\'esito: le voci non si cambiano più', 'err');
    return false;
  }
  return vociStrutturateAttive();
}

function ridisegnaVoceAperta(voce) {
  if (voce) segnaStrutturaApertaVoce(vociPreventivoDati.indexOf(voce), true);
  disegnaVociPreventivo();
  if (typeof aggiornaAvvisiModificheVociPreventivo === 'function') aggiornaAvvisiModificheVociPreventivo();
  const i = vociPreventivoDati.indexOf(voce);
  const card = i >= 0 ? ge('pvv-voce-' + i) : null;
  if (card && card.scrollIntoView) card.scrollIntoView({ block: 'nearest' });
}

// ── Azioni ───────────────────────────────────────────────────────────
function scriviGruppoVocePreventivo(indice, valore) {
  const voce = vociPreventivoDati[indice];
  if (!voce || !strutturaModificabile()) return;
  const nuovo = testoGruppoVoce(valore);
  if (nuovo === testoGruppoVoce(voce.gruppo)) return;
  registraStatoUndoPreventivo('gruppo-' + Date.now());
  const componenti = componentiVocePreventivo(voce);
  // la voce (con i suoi componenti) va in fondo al gruppo scelto
  const blocco = [voce].concat(componenti);
  blocco.forEach(function(v) { v.gruppo = nuovo || null; });
  if (nuovo) {
    const resto = vociPreventivoDati.filter(function(v) { return blocco.indexOf(v) < 0; });
    let ultimo = -1;
    resto.forEach(function(v, i) { if (testoGruppoVoce(v.gruppo) === nuovo) ultimo = i; });
    if (ultimo >= 0) {
      resto.splice.apply(resto, [ultimo + 1, 0].concat(blocco));
      vociPreventivoDati.splice.apply(vociPreventivoDati, [0, vociPreventivoDati.length].concat(resto));
    }
  }
  ridisegnaVoceAperta(voce);
  toast(nuovo ? 'Voce nel gruppo «' + nuovo + '». Premi 💾 Salva preventivo' : 'Voce tolta dal gruppo. Premi 💾 Salva preventivo', 'ok');
}

function scegliPadreVocePreventivo(indice, chiave) {
  const voce = vociPreventivoDati[indice];
  if (!voce || !strutturaModificabile()) return;
  registraStatoUndoPreventivo('padre-' + Date.now());
  if (!chiave) {
    voce.padre_voce_id = null;
    delete voce._padre_chiave;
    ridisegnaVoceAperta(voce);
    return;
  }
  const p = vociPreventivoDati.find(function(x) { return chiaveVocePreventivo(x) === chiave; });
  if (!p || p === voce || padreVocePreventivo(p) || componentiVocePreventivo(voce).length) {
    toast('Un componente sta sotto una voce principale (un solo livello)', 'err');
    return;
  }
  if (p.id) { voce.padre_voce_id = p.id; delete voce._padre_chiave; }
  else { voce.padre_voce_id = null; voce._padre_chiave = p._chiave; }
  voce.gruppo = p.gruppo || null;
  // subito sotto la voce scelta (dopo gli altri suoi componenti)
  vociPreventivoDati.splice(vociPreventivoDati.indexOf(voce), 1);
  let dopo = vociPreventivoDati.indexOf(p);
  while (dopo + 1 < vociPreventivoDati.length && padreVocePreventivo(vociPreventivoDati[dopo + 1]) === p) dopo++;
  vociPreventivoDati.splice(dopo + 1, 0, voce);
  ridisegnaVoceAperta(voce);
  toast('Voce messa sotto «' + String(p.descrizione || '').slice(0, 40) + '». Premi 💾 Salva preventivo', 'ok');
}

function scegliPosizioneVocePreventivo(indice, posizioneId) {
  const voce = vociPreventivoDati[indice];
  if (!voce || !strutturaModificabile()) return;
  registraStatoUndoPreventivo('posizione-' + Date.now());
  voce.posizione_id = posizioneId || null;
  const pos = STRUTTURA_PREV.posizioni.find(function(p) { return p.id === posizioneId; });
  // senza gruppo, la voce principale prende il gruppo della posizione
  if (pos && !testoGruppoVoce(voce.gruppo) && !padreVocePreventivo(voce)) {
    voce.gruppo = testoGruppoVoce(pos.codice + (pos.ubicazione ? ' ' + pos.ubicazione : ''));
  }
  ridisegnaVoceAperta(voce);
}

function usaQuantitaPosizioneVoce(indice) {
  const voce = vociPreventivoDati[indice];
  if (!voce || !strutturaModificabile()) return;
  const pos = STRUTTURA_PREV.posizioni.find(function(p) { return p.id === voce.posizione_id; });
  if (!pos) return;
  registraStatoUndoPreventivo('quantita-rilievo-' + Date.now());
  voce.quantita = Number(pos.quantita) || 0;
  voce.quantita_calcolata = Number(pos.quantita) || 0;
  voce.quantita_motivo = null;
  ridisegnaVoceAperta(voce);
  toast('Quantità del rilievo: ' + numeroQuantitaTesto(pos.quantita) + '. Se la cambi, scegli il motivo', 'ok');
}

function scriviCampoStrutturaVoce(indice, campo, valore) {
  const voce = vociPreventivoDati[indice];
  if (!voce || !strutturaModificabile() || CAMPI_STRUTTURA_VOCE.indexOf(campo) < 0) return;
  registraStatoUndoPreventivo('struttura-' + indice + '-' + campo);
  voce[campo] = valore === '' ? null : valore;
  const det = document.querySelector('.pvv-struttura[data-indice="' + indice + '"] .pvv-struttura-riassunto');
  if (det) det.innerHTML = riassuntoStrutturaVoce(voce);
  if (typeof aggiornaAvvisiModificheVociPreventivo === 'function') aggiornaAvvisiModificheVociPreventivo();
}

function scriviMotivoQuantitaVoce(indice, valore) {
  const voce = vociPreventivoDati[indice];
  if (!voce || !strutturaModificabile()) return;
  registraStatoUndoPreventivo('motivo-' + indice);
  voce.quantita_motivo = MOTIVI_QUANTITA_VOCE[valore] ? valore : null;
  aggiornaAvvisoQuantitaVoce(indice);
  aggiornaTestaStrutturaPreventivo();
  if (typeof aggiornaAvvisiModificheVociPreventivo === 'function') aggiornaAvvisiModificheVociPreventivo();
}

async function cercaComponenteVocePreventivo(indice, codice) {
  const voce = vociPreventivoDati[indice];
  if (!voce || !strutturaModificabile()) return;
  const c = String(codice || '').trim();
  if (!c) {
    registraStatoUndoPreventivo('componente-' + Date.now());
    voce.componente_id = null;
    ridisegnaVoceAperta(voce);
    return;
  }
  const { data, error } = await db.from('prodotti_catalogo').select('id, codice, articolo').ilike('codice', c.replace(/[%_\\]/g, '\\$&')).limit(2);
  if (error) { toast('Catalogo non disponibile: ' + error.message, 'err'); return; }
  if (!data || !data.length) { toast('Nessun prodotto del catalogo con il codice «' + c + '»', 'err'); return; }
  const p = data[0];
  STRUTTURA_PREV.prodotti[p.id] = p;
  registraStatoUndoPreventivo('componente-' + Date.now());
  voce.componente_id = p.id;
  ridisegnaVoceAperta(voce);
  toast('Componente collegato: ' + p.codice + ' ' + (p.articolo || ''), 'ok');
}

function rinominaGruppoVociPreventivo(nome) {
  if (!strutturaModificabile()) return;
  const vecchio = testoGruppoVoce(nome);
  if (!vecchio) return;
  const nuovo = prompt('Nuovo nome del gruppo (vuoto = togliere il gruppo alle sue voci)', vecchio);
  if (nuovo === null) return;
  const pulito = testoGruppoVoce(nuovo);
  if (pulito === vecchio) return;
  registraStatoUndoPreventivo('rinomina-gruppo-' + Date.now());
  vociPreventivoDati.forEach(function(v) { if (testoGruppoVoce(v.gruppo) === vecchio) v.gruppo = pulito || null; });
  disegnaVociPreventivo();
  if (typeof aggiornaAvvisiModificheVociPreventivo === 'function') aggiornaAvvisiModificheVociPreventivo();
  toast(pulito ? 'Gruppo rinominato in «' + pulito + '». Premi 💾 Salva preventivo' : 'Gruppo tolto. Premi 💾 Salva preventivo', 'ok');
}

function aggiungiVoceNelGruppoPreventivo(nome) {
  if (!strutturaModificabile()) return;
  aggiungiVocePreventivo();
  const voce = vociPreventivoDati[vociPreventivoDati.length - 1];
  const g = testoGruppoVoce(nome);
  if (!voce) return;
  voce.gruppo = g || null;
  ridisegnaVoceAperta(voce);
  const i = vociPreventivoDati.indexOf(voce);
  const campo = document.querySelector('#pvv-voce-' + i + ' input[placeholder^="Es. Fornitura"]');
  if (campo) campo.focus();
}

function scriviTipoContrattoPreventivo(valore) {
  if (!strutturaModificabile()) return;
  STRUTTURA_PREV.tipo_contratto = TIPI_CONTRATTO_PREVENTIVO[valore] ? valore : null;
}

// ── Salvataggio (agganci in js/18e) ──────────────────────────────────
// Campi nuovi della voce da scrivere ({} senza sql/316). La voce sopra
// ancora senza id (nuova anche lei) si scrive dopo l'inserimento.
function datiStrutturaVocePreventivo(voce, voci) {
  if (!vociStrutturateAttive()) return {};
  const p = padreVocePreventivo(voce, voci);
  const qc = voce.quantita_calcolata;
  const out = {
    gruppo: testoGruppoVoce((p || voce).gruppo) || null,
    posizione_id: voce.posizione_id || null,
    componente_id: voce.componente_id || (voce.prodotto_id && !voce.id ? voce.prodotto_id : null),
    origine: ORIGINI_VOCE_PREVENTIVO[voce.origine] ? voce.origine : (voce.id ? null : 'manuale_senza_modello'),
    quantita_calcolata: qc === null || qc === undefined || qc === '' || !(Number(qc) >= 0) ? null : Number(qc),
    quantita_motivo: MOTIVI_QUANTITA_VOCE[voce.quantita_motivo] ? voce.quantita_motivo : null
  };
  delete voce._padreDaCompletare;
  if (!p) out.padre_voce_id = null;
  else if (p.id) out.padre_voce_id = p.id;
  else voce._padreDaCompletare = true;
  return out;
}

// Dopo l'inserimento delle voci nuove: le voci sopra hanno l'id
async function completaPadriVociPreventivo(voci) {
  if (!vociStrutturateAttive()) return true;
  for (const voce of voci) {
    if (!voce._padreDaCompletare || !voce.id) continue;
    const p = padreVocePreventivo(voce, voci);
    delete voce._padreDaCompletare;
    if (!p || !p.id) continue;
    const { error } = await db.from('preventivi_voci').update({ padre_voce_id: p.id })
      .eq('id', voce.id).eq('preventivo_id', currentPreventivoId);
    if (error) { toast('Errore salvataggio della voce sopra: ' + error.message, 'err'); return false; }
    voce.padre_voce_id = p.id;
    delete voce._padre_chiave;
  }
  return true;
}

function datiStrutturaPreventivo() {
  if (!vociStrutturateAttive() || STRUTTURA_PREV.id !== currentPreventivoId) return {};
  return { tipo_contratto: STRUTTURA_PREV.tipo_contratto || null };
}

// Fotografia delle voci (js/18c): anche i campi nuovi, per "Modifiche non
// salvate" e "Annulla"
function fotografiaStrutturaVoce(voce) {
  if (!vociStrutturateAttive()) return [];
  const p = padreVocePreventivo(voce, typeof vociTuttePreventivo === 'function' ? vociTuttePreventivo() : vociPreventivoDati);
  return [testoGruppoVoce(voce.gruppo), p ? chiaveVocePreventivo(p) : '', voce.posizione_id || '', voce.componente_id || '',
    voce.origine || '', voce.quantita_calcolata == null ? '' : Number(voce.quantita_calcolata), voce.quantita_motivo || ''];
}

// ── «Usa nel preventivo cliente» (js/18b) con l'offerta per posizione ─
// true = fatto qui (costo scritto sulle voci delle posizioni); false = si
// prosegue con la voce «a corpo» di sempre.
async function verificaVociStrutturateDisponibili() {
  if (vociStrutturateDisponibile !== null || !['commerciale', 'titolare'].includes(ROLE) || !currentPreventivoId) return vociStrutturateDisponibile === true;
  try {
    const { data } = await db.from('preventivi').select('*').eq('id', currentPreventivoId).maybeSingle();
    if (data) vociStrutturateDisponibile = Object.prototype.hasOwnProperty.call(data, 'tipo_contratto');
  } catch (e) { /* non si sa: come senza sql/316 */ }
  return vociStrutturateDisponibile === true;
}

async function usaQuotazioneSulleVociDellePosizioni(selezioneId) {
  if (!(await verificaVociStrutturateDisponibili()) || !vociStrutturateAttive() || vociPreventivoBloccate) return false;
  if (typeof verificaOfferteStrutturateDisponibili !== 'function' || !(await verificaOfferteStrutturateDisponibili())) return false;
  const { data: offerta } = await db.from('preventivi_fornitori_offerte').select('id, revisione')
    .eq('preventivo_fornitore_id', selezioneId).eq('stato', 'in_vigore').maybeSingle();
  if (!offerta) return false;
  const { data: righe } = await db.from('preventivi_fornitori_offerta_righe')
    .select('id, codice_posizione, posizione_id, quotata, prezzo_netto, quantita, richiesta_quantita, in_piu')
    .eq('offerta_id', offerta.id);
  const { data: voci } = await db.from('preventivi_voci')
    .select('id, descrizione, quantita, costo_unitario, prezzo_unitario, posizione_id, padre_voce_id, quantita_calcolata')
    .eq('preventivo_id', currentPreventivoId).not('posizione_id', 'is', null).is('padre_voce_id', null)
    .order('ordinamento');
  const abbinate = [];
  (righe || []).filter(function(r) { return r.quotata && r.posizione_id && Number(r.prezzo_netto) > 0 && !r.in_piu; }).forEach(function(r) {
    const voce = (voci || []).find(function(v) { return v.posizione_id === r.posizione_id && !abbinate.some(function(a) { return a.voce === v; }); });
    if (voce) abbinate.push({ riga: r, voce: voce });
  });
  if (!abbinate.length) return false;
  const elenco = abbinate.map(function(a) { return a.riga.codice_posizione; }).join(', ');
  if (!confirm('L\'offerta ha il dettaglio per posizione e ' + abbinate.length + (abbinate.length === 1 ? ' voce del preventivo ha' : ' voci del preventivo hanno') +
      ' le stesse posizioni (' + elenco + ').\n\nOK = scrivo il costo del fornitore su queste voci (niente voce «a corpo»).\nAnnulla = voce «a corpo» come sempre.')) return false;

  const procediScelta = await confermaOffertaSceltaUnicaPerTipologia(selezioneId);
  if (!procediScelta) return true;
  if (modificheVociNonSalvatePreventivo()) {
    const salvato = await salvaVociPreventivo();
    if (!salvato) { toast('Salva prima le voci del preventivo (tab Costi), poi usa la quotazione', 'err'); return true; }
  }
  let prezziMessi = 0;
  for (const a of abbinate) {
    const costo = Math.round(Number(a.riga.prezzo_netto) * 100) / 100;
    const dati = {
      costo_unitario: costo,
      preventivo_fornitore_id: selezioneId,
      origine: 'fornitore',
      aggiornato_il: new Date().toISOString()
    };
    const qRichiesta = a.riga.richiesta_quantita !== null && a.riga.richiesta_quantita !== undefined ? Number(a.riga.richiesta_quantita)
      : (a.riga.quantita !== null && a.riga.quantita !== undefined ? Number(a.riga.quantita) : null);
    if ((a.voce.quantita_calcolata === null || a.voce.quantita_calcolata === undefined) && qRichiesta !== null && qRichiesta >= 0) {
      dati.quantita_calcolata = qRichiesta;
      if (!(Number(a.voce.quantita) > 0)) dati.quantita = qRichiesta;
    }
    // prezzo al cliente solo se la voce non ne ha uno (come la voce «a corpo»)
    if (!(Number(a.voce.prezzo_unitario) > 0)) {
      const scaglioni = typeof prezzoVoceScaglioni === 'function' ? prezzoVoceScaglioni(costo) : null;
      dati.prezzo_unitario = scaglioni !== null ? scaglioni : Math.round(costo * (1 + ricaricoFornituraDaCosto(costo) / 100) * 100) / 100;
      prezziMessi++;
    }
    const { error } = await db.from('preventivi_voci').update(dati).eq('id', a.voce.id).eq('preventivo_id', currentPreventivoId);
    if (error) { toast('Errore nel costo della voce ' + a.riga.codice_posizione + ': ' + error.message, 'err'); return true; }
  }
  await db.from('preventivi_fornitori').update({ stato: 'selezionato', aggiornato_il: new Date().toISOString() }).eq('id', selezioneId);
  toast('Costo del fornitore scritto su ' + abbinate.length + (abbinate.length === 1 ? ' voce' : ' voci') + ' (' + elenco + ')' +
    (prezziMessi < abbinate.length ? ': i prezzi al cliente già scritti restano, ricontrollali o premi «📈 Applica prezzi a scaglioni»' : ''), 'ok');
  await renderCostiPreventivo();
  const tab = document.querySelector('.tab[onclick*="pvd-costi"]');
  if (tab) stab(tab, 'pvd-costi');
  return true;
}

if (typeof usaQuotazioneFornitoreNelPreventivo === 'function') {
  const usaQuotazioneFornitoreSenzaPosizioni = usaQuotazioneFornitoreNelPreventivo;
  // eslint-disable-next-line no-global-assign
  usaQuotazioneFornitoreNelPreventivo = async function(selezioneId) {
    if (vociStrutturateDisponibile !== false && ['commerciale', 'titolare'].includes(ROLE) && !vociPreventivoBloccate) {
      let fatto = false;
      try { fatto = await usaQuotazioneSulleVociDellePosizioni(selezioneId); } catch (e) { console.warn('Voci delle posizioni:', e); fatto = false; }
      if (fatto) return;
    }
    return usaQuotazioneFornitoreSenzaPosizioni.apply(this, arguments);
  };
}
