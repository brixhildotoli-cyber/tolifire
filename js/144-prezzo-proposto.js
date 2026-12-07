// =====================================================================
// js/144-prezzo-proposto.js — F16.43: fasce e grandi quantità nel
// preventivo (piano del titolare; decisione di Toli T3; vincoli di Erika
// del 03-07/12/2026; database: sql/121-fasce-grandi-quantita-nel-preventivo).
// Caricare dopo js/143, prima di js/19.
//
// NESSUN PREZZO CAMBIA DA SOLO: il gestionale mostra una PROPOSTA accanto
// alla riga, con un bottone per usarla se chi scrive vuole. Tutto il resto è
// SOLO AVVISO (il rifiuto sotto il minimo di sql/92 resta com'è).
// - Editor delle voci del preventivo (titolare e Acquisti): sotto le voci
//   prese con «📦 Dal catalogo» di un prodotto con la fascia e di sola
//   fornitura (categoria Materiale), riga «🏷️ Prezzo proposto» (fascia del
//   cliente, provvigione del venditore, grandi quantità della stessa famiglia
//   nel preventivo, SENZA SCALINI) con «Usa il prezzo proposto»; se il
//   prezzo al cliente è sotto la proposta, avviso giallo «si può alzare, non
//   abbassare» (anche quando la quantità scende sotto la soglia delle grandi
//   quantità: ricalcolo proposto). Voci di lavoro, manutenzione e del
//   contratto: una riga grigia «resta al prezzo del preventivo/contratto».
// - Sconto del rappresentante (finestra di js/69): se con lo sconto una
//   voce di fornitura scende sotto la proposta, avviso giallo (lo sconto si
//   salva come sempre).
// - Nota di credito parziale (js/52): dopo l'emissione, ricontrollo delle
//   grandi quantità sul fatturato: se il reso porta la quantità sotto la
//   soglia, il database manda l'avviso al venditore con il ricalcolo
//   proposto (nessun importo cambia).
// - PDF per il cliente (js/18e): avviso prima di generarlo se oggetto, nota,
//   note, modalità di pagamento o voci contengono parole interne
//   (pavimento, fascia, quota di giro, integrazione); il PDF si genera lo
//   stesso. Nei testi fissi del PDF "fascia premium" diventa "gamma superiore".
// - DDT: in js/42 (proposta con «Usa»; il prezzo del DDT resta quello di oggi).
// Senza sql/121 (regola proposta_prezzo_fornitura assente) niente di tutto
// questo: nessun riquadro, nessuna richiesta, PDF identico.
// =====================================================================

const RUOLI_PROPOSTA_EDITOR = ['titolare', 'commerciale'];
const RUOLI_PROPOSTA_SCONTO = ['titolare', 'commerciale', 'rappresentante'];
const RUOLI_RICONTROLLO_GQ = ['titolare', 'segreteria', 'commerciale'];

function euroPP(n) {
  return (Number(n) || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}
function numeroPP(n) {
  return String(Math.round((Number(n) || 0) * 100) / 100).replace('.', ',');
}
// Unità del catalogo (NR, N.) come nelle voci: pz
function umPP(um) {
  const t = String(um || '').trim();
  return !t || /^(nr|n|n\.|num|numero)$/i.test(t) ? 'pz' : t;
}
function propostePronteSito() {
  return typeof propostePrezzoPronte === 'function' && propostePrezzoPronte();
}

// ── Editor delle voci del preventivo ────────────────────────────────────
const PROPOSTE_EDITOR = { firma: '', righe: {}, costi: false, timer: null };

function puoProposteEditor() {
  return propostePronteSito() && RUOLI_PROPOSTA_EDITOR.includes(ROLE) &&
    typeof vociPreventivoDati !== 'undefined' && !!currentPreventivoId;
}

// Prezzo al cliente della voce (dopo lo sconto di Acquisti e quello sulla voce)
function prezzoNettoVocePP(voce) {
  let p = typeof prezzoClienteVoce === 'function' ? prezzoClienteVoce(voce) : (Number(voce && voce.prezzo_unitario) || 0);
  const s = typeof scontoVocePreventivo === 'function' ? scontoVocePreventivo(voce) : 0;
  if (s) p = typeof importoScontatoPreventivo === 'function' ? importoScontatoPreventivo(p, s) : Math.round(p * (100 - s)) / 100;
  return p;
}

function righeProposteEditor() {
  return (vociPreventivoDati || []).map(function(voce, i) {
    if (!voce || !voce.prodotto_id) return null;
    return { chiave: i, prodotto_id: voce.prodotto_id, quantita: Number(voce.quantita) || 0, categoria: voce.categoria || null };
  }).filter(Boolean);
}

function firmaProposteEditor(righe) {
  return currentPreventivoId + '|' + JSON.stringify(righe.map(function(x) { return [x.chiave, x.prodotto_id, x.quantita, x.categoria]; }));
}

function chiediProposteEditor() {
  if (!puoProposteEditor()) return;
  const righe = righeProposteEditor();
  if (!righe.length) { PROPOSTE_EDITOR.firma = ''; PROPOSTE_EDITOR.righe = {}; decoraProposteEditor(); return; }
  const firma = firmaProposteEditor(righe);
  if (firma === PROPOSTE_EDITOR.firma) { decoraProposteEditor(); return; }
  clearTimeout(PROPOSTE_EDITOR.timer);
  const preventivo = currentPreventivoId;
  PROPOSTE_EDITOR.timer = setTimeout(async function() {
    const { data, error } = await db.rpc('prezzi_proposti_righe', {
      p_preventivo_id: preventivo, p_cliente_id: null, p_righe: righe, p_data: null
    });
    if (error) { console.warn('Prezzo proposto delle voci:', error.message); return; }
    if (preventivo !== currentPreventivoId || firmaProposteEditor(righeProposteEditor()) !== firma) return;
    PROPOSTE_EDITOR.firma = firma;
    PROPOSTE_EDITOR.costi = !!(data && data.costi);
    PROPOSTE_EDITOR.righe = {};
    ((data && data.righe) || []).forEach(function(x) { PROPOSTE_EDITOR.righe[x.chiave] = x; });
    decoraProposteEditor();
  }, 400);
}

function testoRegolaPP(x, umVoce) {
  const um = umVoce || umPP(x.unita);
  if (x.regola === 'grandi_quantita') {
    return 'grandi quantità (' + numeroPP(x.quantita_famiglia) + ' ' + um + ' nel preventivo, soglia ' + numeroPP(x.soglia) + ')';
  }
  if (x.regola === 'senza_scalini') {
    return numeroPP(x.quantita_famiglia) + ' ' + um + ': non più del totale di ' + numeroPP(x.soglia) + ' in grandi quantità (senza scalini)';
  }
  return 'fascia ' + (x.fascia_etichetta || x.fascia) +
    (x.mancano_per_soglia ? ' · grandi quantità da ' + numeroPP(x.soglia) + ' ' + um : '');
}

function htmlPropostaVoce(voce, i) {
  const x = PROPOSTE_EDITOR.righe[i];
  if (!voce || !voce.prodotto_id || !x || String(x.prodotto_id) !== String(voce.prodotto_id)) return '';
  if (!x.applicabile) {
    if (!['lavoro', 'manutenzione', 'contratto'].includes(x.tipo)) return '';
    return '<div style="font-size:11px;color:var(--m);margin-top:6px">🔧 ' + esc(x.motivo || '') + '</div>';
  }
  const prop = Number(x.prezzo_proposto);
  const netto = prezzoNettoVocePP(voce);
  const diverso = Math.abs(netto - prop) >= 0.005;
  let h = '<div style="font-size:12px;margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
    '<span class="bx bblue" style="font-size:10px">🏷️ Prezzo proposto</span> <b>' + esc(euroPP(prop)) + '</b>' +
    '<span style="color:var(--m)">' + esc(testoRegolaPP(x, voce.unita_misura)) + '</span>';
  if (PROPOSTE_EDITOR.costi && x.pavimento !== undefined && x.pavimento !== null) {
    h += '<span style="color:var(--m)">· minimo ' + esc(euroPP(x.pavimento)) +
      (Number(x.provvigione_perc) > 0 ? ' con la provvigione del venditore (' + numeroPP(x.provvigione_perc) + '%)' : ' (nessun venditore)') + '</span>';
  }
  if (diverso && !vociPreventivoBloccate) {
    h += '<button class="btn sm" type="button" onclick="usaPropostaVocePreventivo(' + i + ')">Usa il prezzo proposto</button>';
  }
  h += '</div>';
  if (netto < prop - 0.005) {
    const gqPerso = x.regola !== 'grandi_quantita' && Math.abs(netto - Number(x.prezzo_grandi_quantita)) < 0.005;
    h += '<div class="al2 w" style="font-size:12px;margin-top:6px">⚠️ Prezzo al cliente ' + esc(euroPP(netto)) + ' sotto il proposto ' + esc(euroPP(prop)) +
      ': si può alzare, non abbassare.' +
      (gqPerso ? ' La quantità è scesa a ' + esc(numeroPP(x.quantita_famiglia)) + ' (soglia ' + esc(numeroPP(x.soglia)) +
        '): il prezzo delle grandi quantità non vale più. Ricalcolo proposto: ' + esc(euroPP(prop)) + ' (totale ' + esc(euroPP(x.totale_proposto)) + ').' : '') +
      ' È solo un avviso: decidi tu.</div>';
  }
  return h;
}

function decoraProposteEditor(soloIndice) {
  if (typeof vociPreventivoDati === 'undefined') return;
  const attivo = puoProposteEditor();
  (vociPreventivoDati || []).forEach(function(voce, i) {
    if (soloIndice !== undefined && soloIndice !== i) return;
    const sotto = ge('pvv-avviso-riga-' + i);
    let el = ge('pvv-proposta-' + i);
    const html = attivo ? htmlPropostaVoce(voce, i) : '';
    if (!html) { if (el) el.remove(); return; }
    if (!sotto) return;
    if (!el) {
      el = document.createElement('div');
      el.id = 'pvv-proposta-' + i;
      el.className = 'pvv-proposta';
      sotto.insertAdjacentElement('afterend', el);
    }
    el.innerHTML = html;
  });
  aggiornaAvvisoParoleEditor();
}

function usaPropostaVocePreventivo(i) {
  const voce = vociPreventivoDati[i];
  const x = PROPOSTE_EDITOR.righe[i];
  if (!voce || !x || !x.applicabile || vociPreventivoBloccate) return;
  const prop = Number(x.prezzo_proposto) || 0;
  // con lo sconto di Acquisti sulla voce il prezzo si alza perché al cliente arrivi la proposta
  const sAcq = typeof scontoAcquistiVocePreventivo === 'function' ? scontoAcquistiVocePreventivo(voce) : 0;
  const sVoce = typeof scontoVocePreventivo === 'function' ? scontoVocePreventivo(voce) : 0;
  let prezzo = prop;
  if (sAcq || sVoce) prezzo = Math.ceil(prop * 100 / ((1 - sAcq / 100) * (1 - sVoce / 100)) - 1e-6) / 100;
  aggiornaCampoVocePreventivo(i, 'prezzo_unitario', prezzo);
  const sotto = ge('pvv-avviso-riga-' + i);
  const card = sotto ? sotto.closest('.card') : null;
  const campo = card ? card.querySelector('.pvv-prezzo') : null;
  if (campo) campo.value = typeof campoNumeroVocePreventivo === 'function' ? campoNumeroVocePreventivo(prezzo, 2) : String(prezzo).replace('.', ',');
  decoraProposteEditor(i);
  toast('Prezzo proposto messo nella voce: premi 💾 Salva per tenerlo', 'ok');
}

if (typeof disegnaVociPreventivo === 'function') {
  const disegnaVociPreventivoPrimaProposte = disegnaVociPreventivo;
  // eslint-disable-next-line no-global-assign
  disegnaVociPreventivo = function() {
    const esito = disegnaVociPreventivoPrimaProposte.apply(this, arguments);
    try {
      if (puoProposteEditor()) { decoraProposteEditor(); chiediProposteEditor(); }
      else aggiornaAvvisoParoleEditor();
    } catch (e) { console.warn('Prezzo proposto delle voci:', e); }
    return esito;
  };
}

// Preventivo (ri)aperto: le proposte si rileggono (regole o costi cambiati)
if (typeof renderCostiPreventivo === 'function') {
  const renderCostiPreventivoPrimaProposte = renderCostiPreventivo;
  // eslint-disable-next-line no-global-assign
  renderCostiPreventivo = async function() {
    PROPOSTE_EDITOR.firma = '';
    PROPOSTE_EDITOR.righe = {};
    return renderCostiPreventivoPrimaProposte.apply(this, arguments);
  };
}

if (typeof aggiornaCampoVocePreventivo === 'function') {
  const aggiornaCampoVocePrimaProposte = aggiornaCampoVocePreventivo;
  // eslint-disable-next-line no-global-assign
  aggiornaCampoVocePreventivo = function(indice, campo) {
    const esito = aggiornaCampoVocePrimaProposte.apply(this, arguments);
    try {
      if (puoProposteEditor()) {
        if (campo === 'quantita' || campo === 'categoria') { decoraProposteEditor(indice); chiediProposteEditor(); }
        else if (campo === 'prezzo_unitario' || campo === 'sconto_acquisti_perc' || campo === 'sconto_perc') decoraProposteEditor(indice);
      }
      if (campo === 'descrizione') aggiornaAvvisoParoleEditor();
    } catch (e) { console.warn('Prezzo proposto delle voci:', e); }
    return esito;
  };
}

// ── Sconto del rappresentante (js/69): il venditore alza, non abbassa ──────
const PROPOSTE_SCONTO = { firma: '', timer: null };

function boxProposteSconto() {
  let box = ge('scr-proposte');
  const ant = ge('scr-anteprima');
  if (!box && ant) {
    box = document.createElement('div');
    box.id = 'scr-proposte';
    ant.insertAdjacentElement('afterend', box);
  }
  return box;
}

function aggiornaProposteSconto() {
  const box = boxProposteSconto();
  if (!box) return;
  if (!propostePronteSito() || !RUOLI_PROPOSTA_SCONTO.includes(ROLE)) { box.innerHTML = ''; return; }
  const id = ge('scr-preventivo-id') ? ge('scr-preventivo-id').value : '';
  const p = typeof SCONTI_PREVENTIVI !== 'undefined' ? SCONTI_PREVENTIVI[id] : null;
  if (!p) { box.innerHTML = ''; return; }
  const s = numeroScontoDaTesto(ge('scr-perc').value);
  const vociFin = p.voci_sconto ? scontiVociFinestraRappresentante(p) : [];
  if (Number.isNaN(s) || s >= 100 || vociFin.some(function(x) { return Number.isNaN(x.sconto) || x.sconto >= 100; })) { box.innerHTML = ''; return; }
  const scontiVoci = p.voci_sconto ? vociFin.map(function(x) { return { id: x.voce.id, sconto: x.sconto || 0 }; }) : null;
  const firma = id + '|' + JSON.stringify([s || 0, scontiVoci]);
  if (firma === PROPOSTE_SCONTO.firma) return;
  clearTimeout(PROPOSTE_SCONTO.timer);
  PROPOSTE_SCONTO.timer = setTimeout(async function() {
    const { data, error } = await db.rpc('prezzi_proposti_preventivo', { p_preventivo: id, p_sconto: s || 0, p_sconti_voci: scontiVoci });
    if (error) { console.warn('Prezzo proposto con lo sconto:', error.message); return; }
    if (ge('scr-preventivo-id').value !== id) return;
    PROPOSTE_SCONTO.firma = firma;
    const sotto = ((data && data.righe) || []).filter(function(x) { return x.sotto_proposto; });
    if (!sotto.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="al2 w" style="margin-top:8px;font-size:13px">⚠️ Con questo sconto ' +
      (sotto.length === 1 ? 'una voce di fornitura scende' : sotto.length + ' voci di fornitura scendono') + ' sotto il prezzo proposto:<ul style="margin:4px 0 4px 18px;padding:0">' +
      sotto.map(function(x) {
        return '<li>' + esc(x.descrizione || x.codice || 'voce') + ': ' + esc(euroPP(x.prezzo)) + ' ' + esc('al ' + umPP(x.unita)) +
          ' invece di ' + esc(euroPP(x.prezzo_proposto)) + '</li>';
      }).join('') + '</ul>Il venditore può alzare il prezzo, non abbassarlo. È solo un avviso: lo sconto si salva come sempre.</div>';
  }, 400);
}

if (typeof aggiornaAnteprimaScontoRappresentante === 'function') {
  const aggiornaAnteprimaScontoPrimaProposte = aggiornaAnteprimaScontoRappresentante;
  // eslint-disable-next-line no-global-assign
  aggiornaAnteprimaScontoRappresentante = function() {
    const esito = aggiornaAnteprimaScontoPrimaProposte.apply(this, arguments);
    try { aggiornaProposteSconto(); } catch (e) { console.warn('Prezzo proposto con lo sconto:', e); }
    return esito;
  };
}
if (typeof apriScontoRappresentante === 'function') {
  const apriScontoPrimaProposte = apriScontoRappresentante;
  // eslint-disable-next-line no-global-assign
  apriScontoRappresentante = async function() {
    PROPOSTE_SCONTO.firma = '';
    const b = ge('scr-proposte');
    if (b) b.innerHTML = '';
    return apriScontoPrimaProposte.apply(this, arguments);
  };
}

// ── Nota di credito parziale (js/52): ricontrollo sul fatturato ───────────
async function ricontrolloGrandiQuantitaDopoReso(fatturaId) {
  const { data, error } = await db.rpc('ricontrollo_grandi_quantita_fattura', { p_fattura_id: fatturaId, p_avvisa: true });
  if (error) { console.warn('Ricontrollo delle grandi quantità:', error.message); return null; }
  const righe = (data && data.righe) || [];
  if (!righe.length) return data;
  const r = righe[0];
  toast('📦 Con il reso la fattura n. ' + (data.numero || '') + ' scende sotto le grandi quantità (' + numeroPP(r.famiglia_fatturata) + ' → ' +
    numeroPP(r.famiglia_dopo) + ', soglia ' + numeroPP(r.soglia) + '): ricalcolo proposto +' + euroPP(data.differenza_totale) +
    '. Avviso mandato ' + (data.al_venditore ? 'al venditore' : 'al titolare') + '. Nessun importo è cambiato.', 'err');
  return data;
}

if (typeof salvaNotaCredito === 'function') {
  const salvaNotaCreditoPrimaGQ = salvaNotaCredito;
  // eslint-disable-next-line no-global-assign
  salvaNotaCredito = async function() {
    const s = typeof statoNotaCredito !== 'undefined' ? statoNotaCredito : null;
    const parziale = !!(s && s.tipo === 'parziale' && s.f && s.f.id);
    const fatturaId = parziale ? s.f.id : null;
    const esito = await salvaNotaCreditoPrimaGQ.apply(this, arguments);
    // emessa = la finestra si è chiusa e lo stato è stato azzerato (js/52)
    if (parziale && statoNotaCredito === null && propostePronteSito() && RUOLI_RICONTROLLO_GQ.includes(ROLE)) {
      try { await ricontrolloGrandiQuantitaDopoReso(fatturaId); } catch (e) { console.warn('Ricontrollo delle grandi quantità:', e); }
    }
    return esito;
  };
}

if (typeof TIPI_AVVISO !== 'undefined') {
  TIPI_AVVISO.grandi_quantita_reso = { icona: '📦', nome: 'Reso sotto le grandi quantità: ricalcolo proposto' };
}

// ── PDF per il cliente: niente parole interne ─────────────────────────────
// Diciture per il cliente (piano del titolare): «Diritto di uscita (viaggio e
// mezzo)», «Visita minima», «Visita programmata di zona (viaggio compreso)»,
// «Annullamento con meno di 24 h o assenza: addebito della visita».
const PAROLE_INTERNE_PDF = [
  { parola: 'pavimento', re: /\bpaviment[oi]\b/i },
  { parola: 'fascia', re: /\bfasc(?:ia|ie|e)\b/i },
  { parola: 'quota di giro', re: /\bquot[ae]\s+di\s+giro\b/i },
  { parola: 'integrazione', re: /\bintegrazion[ei]\b/i }
];

function paroleInterneTesti(testi) {
  const trovate = [];
  (testi || []).forEach(function(t) {
    const testo = String(t.testo || '');
    if (!testo) return;
    PAROLE_INTERNE_PDF.forEach(function(p) {
      if (p.re.test(testo)) trovate.push({ parola: p.parola, dove: t.dove });
    });
  });
  return trovate;
}

function testoParoleInterne(trovate) {
  return trovate.slice(0, 6).map(function(x) { return '«' + x.parola + '» (' + x.dove + ')'; }).join(', ') +
    (trovate.length > 6 ? ' e altre ' + (trovate.length - 6) : '');
}

// Prima di generare il PDF (js/18e generaPreventivoClientePDF): solo avviso
function avvisaParoleInternePdfCliente(preventivo, voci) {
  if (typeof proposteFasceInstallate !== 'function' || !proposteFasceInstallate()) return [];
  const p = preventivo || {};
  const testi = [
    { dove: 'oggetto', testo: p.oggetto },
    { dove: 'nota introduttiva', testo: p.nota_introduttiva },
    { dove: 'note', testo: p.note },
    { dove: 'modalità di pagamento', testo: p.condizioni_pagamento }
  ].concat((voci || []).map(function(v, i) { return { dove: 'voce ' + (i + 1), testo: v && v.descrizione }; }));
  const trovate = paroleInterneTesti(testi);
  if (trovate.length) {
    toast('⚠️ Nel PDF per il cliente ci sono parole interne: ' + testoParoleInterne(trovate) +
      '. Il PDF si genera lo stesso: se non è il significato vero (es. "a pavimento") cambiale e rifallo.', 'err');
  }
  return trovate;
}

// Testi fissi del PDF (condizioni generali): mai parole interne
function testoPdfSenzaParoleInterne(testo) {
  if (typeof proposteFasceInstallate !== 'function' || !proposteFasceInstallate()) return testo;
  return String(testo || '').replace(/prodotti di fascia premium/g, 'prodotti di gamma superiore');
}

// Avviso fisso nell'editor (titolare e Acquisti), prima del PDF
function aggiornaAvvisoParoleEditor() {
  const box = ge('pvd-costi-content');
  if (!box) return;
  let el = ge('pvv-parole-interne');
  const attivo = typeof proposteFasceInstallate === 'function' && proposteFasceInstallate() &&
    RUOLI_PROPOSTA_EDITOR.includes(ROLE) && typeof vociPreventivoDati !== 'undefined';
  const trovate = attivo ? paroleInterneTesti([
    { dove: 'oggetto', testo: typeof oggettoPreventivoEditor !== 'undefined' ? oggettoPreventivoEditor : '' },
    { dove: 'nota introduttiva', testo: typeof notaIntroPreventivoEditor !== 'undefined' ? notaIntroPreventivoEditor : '' },
    { dove: 'note', testo: typeof notePreventivoCliente !== 'undefined' ? notePreventivoCliente : '' },
    { dove: 'modalità di pagamento', testo: typeof condizioniPagamentoPreventivo !== 'undefined' ? condizioniPagamentoPreventivo : '' }
  ].concat((vociPreventivoDati || []).map(function(v, i) { return { dove: 'voce ' + (i + 1), testo: v && v.descrizione }; }))) : [];
  if (!trovate.length) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'pvv-parole-interne';
    el.className = 'al2 w';
    el.style.marginBottom = '14px';
    box.insertAdjacentElement('afterbegin', el);
  }
  el.textContent = '⚠️ Parole interne che finirebbero nel PDF per il cliente: ' + testoParoleInterne(trovate) +
    '. Il cliente non deve leggerle (se è il significato vero, es. "a pavimento", lasciala). Solo avviso: il PDF si genera lo stesso.';
}
