// =====================================================================
// js/143-agenti-attribuzione.js — F16.42: agenti, attribuzione del cliente
// e sconti sotto il minimo (piano del titolare; decisioni di Toli E10 ed
// E12; vincoli di Erika del 07/12/2026; database:
// sql/120-agenti-attribuzione-cliente-sconti). Caricare dopo js/142 e prima
// di js/19.
//
// clienti.rappresentante_id resta il venditore attuale (chi vede il cliente
// non cambia). Qui:
// 1. Scheda del cliente (js/09, tab Info): riquadro «🤝 Venditore del
//    cliente» per titolare e rappresentante: periodi (dal, al), prima
//    fattura incassata e «protetto fino al» (24 mesi, regola
//    attribuzione_cliente_mesi), zona ed esclusiva. Il titolare corregge le
//    date del mandato («✏️ Date», finestra m-ag-date): le date NON cambiano
//    il venditore sul cliente.
// 2. Scheda del preventivo (js/18, riepilogo): riquadro «🤝 Venditore e
//    provvigione» con l'aliquota di ogni riga (E12: 10% manutenzione, 5%
//    straordinari e forniture), la provvigione e, per titolare e Acquisti,
//    il pavimento della riga. Solo da leggere: il blocco del 29% resta quello
//    di sempre (js/133).
// 3. Sconto del rappresentante (js/69): quando il database rifiuta lo sconto
//    perché porta il margine sotto il minimo (rifiuto di sempre, non
//    cambia), compare «🙋 Chiedi lo sconto al titolare» (finestra
//    m-ag-sconto) con la provvigione ricalcolata. Il titolare decide in
//    ⚖️ Decisioni (tipo decisione_sconto_venditore): approvata = sblocco del
//    margine di sempre; poi il rappresentante preme «🏷️ Applica lo sconto
//    approvato» (stessa RPC dello sconto, applica_sconto_preventivo_voci) e
//    il PDF si rifà come sempre. Nessun PDF nuovo bloccato: il blocco del
//    margine è quello di sql/92.
// 4. Esclusiva di zona (E10): fonte del titolare «🗺️ Zone in esclusiva
//    degli agenti» (pagina ⚖️ Decisioni e Cosa tocca a me): proposta dopo
//    12 mesi della zona col fatturato più alto, «✅ Concedi» / «✋ Non
//    ora» con il motivo, «Revoca»; clienti nuovi della zona: solo avviso
//    (con «👤 Assegna a …» di sql/58 se il cliente non ha venditore).
// 5. Fonte del rappresentante «🏷️ Sconti approvati da applicare».
// Senza sql/120 (regola attribuzione_cliente_mesi assente): nessun
// riquadro, nessun bottone, nessuna fonte, nessuna richiesta in più.
// Finestre (create qui): m-ag-date (agd-), m-ag-sconto (ags-),
// m-ag-zone (agz-), m-ag-richieste (agr-).
// =====================================================================

var AGENTI = { scheda: null, cliId: null, sconto: null, zone: null, richieste: null, decZona: null };

// sql/120 eseguito? Dalla regola attribuzione_cliente_mesi (regole lette al login)
function agentiPronti() {
  return !!(typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe.attribuzione_cliente_mesi);
}
function euroAG(n) {
  return n === null || n === undefined || n === '' ? '—' : euro(n);
}
function percAG(n) {
  return n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('it-IT', { maximumFractionDigits: 2 }) + '%';
}
function dataAG(iso) {
  return iso ? fd(String(iso).slice(0, 10)) : '—';
}

// ── Finestre ─────────────────────────────────────────────────────────
function preparaFinestreAgenti() {
  if (ge('m-ag-date')) return;
  document.body.insertAdjacentHTML('beforeend',
    '<div class="mbg" id="m-ag-date"><div class="modal" style="max-width:460px">' +
      '<button class="x" onclick="closeM(\'m-ag-date\')">×</button>' +
      '<h3>✏️ Date del venditore</h3>' +
      '<div id="agd-testo" class="al2 i" style="margin-bottom:10px;font-size:12px"></div>' +
      '<div class="fr"><div class="f"><label for="agd-dal">Cliente del venditore dal *</label><input type="date" id="agd-dal"></div>' +
      '<div class="f"><label for="agd-al">Fino al (fine del mandato)</label><input type="date" id="agd-al"></div></div>' +
      '<div class="f"><label for="agd-note">Nota</label><textarea id="agd-note" rows="2" maxlength="1000" placeholder="es. Mandato firmato il 01/03"></textarea></div>' +
      '<div class="ma"><button class="btn" onclick="closeM(\'m-ag-date\')">Annulla</button><button class="btn p" id="agd-salva" onclick="salvaDateAttribuzione()">💾 Salva</button></div>' +
    '</div></div>' +
    '<div class="mbg" id="m-ag-sconto"><div class="modal" style="max-width:500px">' +
      '<button class="x" onclick="closeM(\'m-ag-sconto\')">×</button>' +
      '<h3>🙋 Chiedi lo sconto al titolare</h3>' +
      '<div id="ags-testo" style="font-size:13px;margin-bottom:10px;overflow-wrap:anywhere"></div>' +
      '<div class="f"><label for="ags-motivo">Perché serve questo sconto *</label><textarea id="ags-motivo" rows="3" maxlength="1000" placeholder="es. Cliente conteso con un concorrente, porta altri lavori"></textarea></div>' +
      '<div class="ma"><button class="btn" onclick="closeM(\'m-ag-sconto\')">Annulla</button><button class="btn p" id="ags-manda" onclick="mandaRichiestaScontoVenditore()">🙋 Manda la richiesta al titolare</button></div>' +
    '</div></div>' +
    '<div class="mbg" id="m-ag-zone"><div class="modal" style="max-width:640px">' +
      '<button class="x" onclick="closeM(\'m-ag-zone\')">×</button>' +
      '<h3>🗺️ Zone in esclusiva degli agenti</h3>' +
      '<div class="al2 i" style="margin-bottom:8px;font-size:12px">Nessuna esclusiva all\'avvio: dopo un anno di mandato ti proponiamo la zona dove l\'agente ha fatturato di più. Decidi tu; nessun cliente si sposta da solo.</div>' +
      '<div id="agz-elenco"></div>' +
      '<div id="agz-decidi" style="display:none;margin-top:10px;border-top:1px solid var(--bo);padding-top:10px">' +
        '<div id="agz-decidi-testo" style="font-size:13px;margin-bottom:6px"></div>' +
        '<div class="f"><label for="agz-motivo">Motivo *</label><textarea id="agz-motivo" rows="2" maxlength="1000"></textarea></div>' +
        '<div class="ma"><button class="btn" onclick="annullaDecisioneZona()">Annulla</button><button class="btn p" id="agz-conferma" onclick="confermaDecisioneZona()">Conferma</button></div>' +
      '</div>' +
    '</div></div>' +
    '<div class="mbg" id="m-ag-richieste"><div class="modal" style="max-width:560px">' +
      '<button class="x" onclick="closeM(\'m-ag-richieste\')">×</button>' +
      '<h3>🏷️ Sconti chiesti al titolare</h3>' +
      '<div id="agr-elenco"></div>' +
    '</div></div>');
  ['m-ag-date', 'm-ag-sconto', 'm-ag-zone', 'm-ag-richieste'].forEach(function(id) {
    const m = ge(id);
    m.addEventListener('click', function(e) { if (e.target === m) m.classList.remove('on'); });
  });
}

// ── 1. Scheda del cliente (chiamate da openClienteDetail, js/09) ─────────
function htmlAttribuzioneClienteBox() {
  if (!agentiPronti() || !['titolare', 'rappresentante'].includes(ROLE)) return '';
  return '<div id="cd-attribuzione-box" style="margin-top:16px"></div>';
}

async function caricaAttribuzioneCliente(cliId) {
  const box = ge('cd-attribuzione-box');
  if (!box || !cliId || !agentiPronti()) return;
  box.innerHTML = '<div style="font-size:12px;color:var(--m)">⏳ Venditore del cliente…</div>';
  const { data, error } = await db.rpc('attribuzione_cliente_scheda', { p_cliente: cliId });
  if (!ge('cd-attribuzione-box')) return;
  if (error) {
    console.warn('Venditore del cliente:', error.message);
    box.innerHTML = '<div style="font-size:12px;color:var(--m)">🤝 Venditore del cliente non letto: riprova più tardi.</div>';
    return;
  }
  AGENTI.scheda = data || null;
  AGENTI.cliId = cliId;
  box.innerHTML = htmlAttribuzioneCliente(data);
}

function htmlAttribuzioneCliente(d) {
  if (!d) return '';
  const righe = d.righe || [];
  let h = '<div style="background:var(--bg);border-radius:var(--rs);padding:10px;overflow-wrap:anywhere">' +
    '<div style="font-weight:600;margin-bottom:4px">🤝 Venditore del cliente</div>' +
    '<div style="font-size:12px;margin-bottom:6px">Venditore sul cliente: <b>' + esc(d.venditore_attuale_nome || 'nessuno') + '</b>' +
    (d.zona ? ' · zona <b>' + esc(d.zona) + '</b>' : '') +
    (d.esclusiva ? ' (in esclusiva a ' + esc(d.esclusiva.venditore_nome || 'un agente') + ' dal ' + esc(dataAG(d.esclusiva.dal)) + ')' : '') + '</div>';
  if (!righe.length) {
    h += '<div style="font-size:12px;color:var(--m)">Nessun periodo da mostrare.</div>';
  }
  h += righe.map(function(r) {
    const pf = r.prima_fattura;
    return '<div class="ag-periodo" style="border-top:0.5px solid var(--bo);padding:6px 0;font-size:12px">' +
      '<div><b>' + esc(r.venditore_nome || '—') + '</b> dal <b>' + esc(dataAG(r.dal)) + '</b>' +
        (r.al ? ' al <b>' + esc(dataAG(r.al)) + '</b>' : '') +
        (r.in_corso ? ' <span class="bx bok" style="font-size:10px">in corso</span>' : '') +
        (r.mandato_chiuso ? ' <span class="bx" style="font-size:10px">mandato chiuso</span>' : '') +
        (r.origine === 'esistente' ? ' <span style="color:var(--m)">(dalla creazione del cliente)</span>' : '') + '</div>' +
      '<div style="color:var(--m)">' + (pf && pf.incassata_il
        ? 'Prima fattura incassata ' + esc(pf.numero ? 'n. ' + pf.numero + ' ' : '') + 'il ' + esc(dataAG(pf.incassata_il)) +
          ' · resta del venditore fino al <b>' + esc(dataAG(r.protetto_fino_al)) + '</b> (' + esc(String(d.mesi)) + ' mesi), anche se ordina all\'ufficio'
        : 'Nessuna fattura incassata nel periodo: i ' + esc(String(d.mesi)) + ' mesi partono dalla prima fattura pagata') + '</div>' +
      (r.mandato_chiuso ? '<div style="color:var(--m)">Provvigione solo sugli incassi delle fatture emesse fino al ' + esc(dataAG(r.al)) + '.</div>' : '') +
      (r.note ? '<div style="color:var(--m)">Nota: ' + esc(r.note) + '</div>' : '') +
      (r.modificato_da_nome ? '<div style="color:var(--m)">Ultima modifica: ' + esc(r.modificato_da_nome) + (r.modificato_il ? ', ' + esc(dataAG(r.modificato_il)) : '') + '</div>' : '') +
      (d.puo_modificare ? '<div style="margin-top:4px"><button class="btn sm" type="button" data-id="' + esc(r.id) + '" onclick="apriDateAttribuzione(this.dataset.id)">✏️ Date</button></div>' : '') +
    '</div>';
  }).join('');
  (d.avvisi || []).forEach(function(a) {
    h += '<div class="al2 w" style="margin-top:6px;font-size:12px">⚠️ ' + esc(a) + '</div>';
  });
  return h + '</div>';
}

function apriDateAttribuzione(id) {
  const d = AGENTI.scheda;
  const r = d && (d.righe || []).find(function(x) { return x.id === id; });
  if (!r || ROLE !== 'titolare') return;
  preparaFinestreAgenti();
  AGENTI.periodo = r;
  ge('agd-testo').innerHTML = '<b>' + esc(r.venditore_nome || '—') + '</b>. Le date dicono da quando a quando il cliente è suo (provvigioni e 24 mesi). ' +
    'Il venditore sul cliente e chi lo vede <b>non cambiano</b>: per cambiarlo usa la scheda del cliente.' +
    (d.protetto_fino_al && r.in_corso ? '<br>⚠️ Cliente protetto fino al <b>' + esc(dataAG(d.protetto_fino_al)) + '</b> (prima fattura incassata + ' + esc(String(d.mesi)) + ' mesi).' : '');
  ge('agd-dal').value = r.dal || '';
  ge('agd-al').value = r.al || '';
  ge('agd-note').value = r.note || '';
  openM('m-ag-date');
}

async function salvaDateAttribuzione() {
  const r = AGENTI.periodo;
  if (!r) return;
  if (!ge('agd-dal').value) { toast('Scrivi da quando il cliente è del venditore', 'err'); return; }
  const btn = ge('agd-salva');
  btn.disabled = true;
  try {
    const { data, error } = await db.rpc('imposta_attribuzione_cliente', {
      p_id: r.id, p_dal: ge('agd-dal').value, p_al: ge('agd-al').value || null, p_note: String(ge('agd-note').value || '').trim() || null
    });
    if (error) { toast('Non salvato: ' + error.message, 'err'); return; }
    closeM('m-ag-date');
    AGENTI.scheda = data || AGENTI.scheda;
    const box = ge('cd-attribuzione-box');
    if (box) box.innerHTML = htmlAttribuzioneCliente(AGENTI.scheda);
    toast('Date del venditore salvate ✓', 'ok');
  } finally {
    btn.disabled = false;
  }
}

// ── 2. Scheda del preventivo (chiamata da openPreventivoDetail, js/18) ────
async function caricaProvvigioneVenditorePreventivo(preventivo, contenitoreId) {
  const box = ge(contenitoreId);
  if (!box) return;
  box.innerHTML = '';
  if (!preventivo || !agentiPronti() || !['titolare', 'commerciale', 'rappresentante'].includes(ROLE)) return;
  const { data, error } = await db.rpc('provvigione_venditore_preventivo', { p_preventivo: preventivo.id });
  if (!ge(contenitoreId)) return;
  if (error) { console.warn('Provvigione del venditore:', error.message); return; }
  box.innerHTML = htmlProvvigioneVenditore(data);
}

function htmlProvvigioneVenditore(d) {
  if (!d || !(d.voci || []).length) return '';
  const nomiTipo = { manutenzione: 'manutenzione', fornitura: 'straordinario / fornitura', non_provvigionabile: 'senza provvigione', nessun_venditore: 'nessun venditore' };
  let h = '<div class="card" style="margin-top:16px;overflow-wrap:anywhere">' +
    '<div style="font-size:14px;font-weight:700">🤝 Venditore e provvigione <span style="font-weight:400;color:var(--m);font-size:12px">(interno: il cliente non la vede)</span></div>';
  if (!d.venditore_id) {
    h += '<div style="font-size:12px;color:var(--m);margin-top:6px">Il cliente non ha un venditore alla data del preventivo (' + esc(dataAG(d.data_riferimento)) + '): nessuna provvigione.</div>';
  } else {
    h += '<div style="font-size:12px;margin-top:6px">Venditore: <b>' + esc(d.venditore_nome || '—') + '</b>, cliente suo dal ' + esc(dataAG(d.attribuito_dal)) +
      (d.attribuito_al ? ' al ' + esc(dataAG(d.attribuito_al)) : '') +
      (d.protetto_fino_al ? ' · protetto fino al ' + esc(dataAG(d.protetto_fino_al)) : '') + '</div>';
    if (d.ordinato_ufficio) h += '<div style="font-size:12px;color:var(--m)">Preventivo fatto dall\'ufficio: la provvigione resta del venditore del cliente.</div>';
    if (d.mandato_chiuso) h += '<div class="al2 w" style="margin-top:6px;font-size:12px">Mandato chiuso il ' + esc(dataAG(d.attribuito_al)) + ': provvigione solo sugli incassi delle fatture già emesse.</div>';
  }
  h += '<div style="margin-top:6px">' + (d.voci || []).map(function(v) {
    return '<div style="border-top:0.5px solid var(--bo);padding:5px 0;font-size:12px">' +
      '<div>' + esc(v.descrizione || '—') + (v.prodotto ? ' <span style="color:var(--m)">(' + esc(v.prodotto) + ')</span>' : '') + '</div>' +
      '<div style="color:var(--m)">' + esc(nomiTipo[v.tipo] || v.tipo) + ' · <b>' + esc(percAG(v.aliquota)) + '</b> di ' + esc(euroAG(v.imponibile)) + ' = <b>' + esc(euroAG(v.provvigione)) + '</b>' +
        (d.costi && v.pavimento !== null && v.pavimento !== undefined ? ' · pavimento della riga ' + esc(euroAG(v.pavimento)) : '') + '</div>' +
      (d.costi && v.sotto_pavimento ? '<div style="color:#854F0B">⚠️ Riga sotto il pavimento (solo un avviso: conta il margine del totale).</div>' : '') +
    '</div>';
  }).join('') + '</div>';
  h += '<div style="font-size:13px;margin-top:6px">Provvigione stimata: <b>' + esc(euroAG(d.provvigione)) + '</b> su ' + esc(euroAG(d.imponibile)) + '</div>' +
    '<div style="font-size:11px;color:var(--m);margin-top:4px">Aliquote nelle Regole: ' + esc(percAG(d.aliquota_manutenzione)) + ' manutenzione ordinaria, ' +
    esc(percAG(d.aliquota_forniture)) + ' straordinari e forniture (uguali per venditore interno ed esterno). Il margine del ' + esc(percAG(d.margine_minimo)) + ' resta dopo la provvigione.' +
    (d.costi && d.aliquota_blocco !== null && d.aliquota_blocco !== undefined ? ' Il controllo del margine del preventivo usa il ' + esc(percAG(d.aliquota_blocco)) + ' sul totale (come sempre).' : '') + '</div>';
  return h + '</div>';
}

// ── 3. Sconto sotto il minimo (chiamata da salvaScontoRappresentante, js/69) ─
// Solo quando il database ha rifiutato lo sconto per il margine: nessun
// cambio a cosa succede oggi, si aggiunge solo la strada della richiesta.
async function offriRichiestaScontoVenditore(preventivoId, sconto, vociFin, motivo, errore) {
  if (!agentiPronti() || ROLE !== 'rappresentante' || !preventivoId) return;
  if (!errore || !/sblocco del titolare/i.test(String(errore.message || ''))) return;
  const sv = vociFin ? vociFin.map(function(x) { return { id: x.voce.id, sconto: x.sconto }; }) : null;
  const { data, error } = await db.rpc('anteprima_sconto_venditore', { p_preventivo: preventivoId, p_sconto: sconto, p_sconti_voci: sv });
  if (error || !data || !data.serve_approvazione) { if (error) console.warn('Anteprima dello sconto:', error.message); return; }
  preparaFinestreAgenti();
  AGENTI.sconto = { preventivoId: preventivoId, sconto: sconto, sconti_voci: sv, anteprima: data };
  ge('ags-testo').innerHTML =
    '<div class="al2 w" style="font-size:12px;margin-bottom:8px">Questo sconto porta il margine sotto il minimo: senza l\'approvazione del titolare non si può applicare (e il PDF resta quello di adesso).</div>' +
    'Imponibile: ' + esc(euroAG(data.imponibile_prima)) + ' → <b>' + esc(euroAG(data.imponibile_dopo)) + '</b> (− ' + esc(euroAG(data.sconto_importo)) + ')<br>' +
    'La tua provvigione, riga per riga come nel riquadro «🤝 Venditore e provvigione»: ' + esc(euroAG(data.provvigione_prima)) + ' oggi, ' + esc(euroAG(data.provvigione_dopo)) + ' con lo sconto<br>' +
    '<b>Con lo sconto sotto il minimo la provvigione cala ancora: decide il titolare.</b> Se approva, la provvigione che ti resta la vedi sul preventivo, in «I miei preventivi».';
  ge('ags-motivo').value = motivo || '';
  closeM('m-sconto-rappresentante');
  openM('m-ag-sconto');
}

async function mandaRichiestaScontoVenditore() {
  const s = AGENTI.sconto;
  if (!s) return;
  const motivo = String(ge('ags-motivo').value || '').trim();
  if (motivo.length < 3) { toast('Scrivi perché serve lo sconto', 'err'); ge('ags-motivo').focus(); return; }
  const btn = ge('ags-manda');
  btn.disabled = true;
  try {
    const { error } = await db.rpc('chiedi_sconto_venditore', { p_preventivo: s.preventivoId, p_sconto: s.sconto, p_sconti_voci: s.sconti_voci, p_motivo: motivo });
    if (error) { toast('Richiesta non mandata: ' + error.message, 'err'); return; }
    closeM('m-ag-sconto');
    AGENTI.sconto = null;
    toast('Richiesta mandata al titolare: quando approva trovi «🏷️ Applica lo sconto approvato» sul preventivo', 'ok');
    if (typeof aggiornaDopoScontoPreventivo === 'function') await aggiornaDopoScontoPreventivo(s.preventivoId);
  } finally {
    btn.disabled = false;
  }
}

async function leggiRichiesteScontoVenditore(preventivoId) {
  if (!agentiPronti() || !['titolare', 'rappresentante'].includes(ROLE)) return null;
  const { data, error } = await db.rpc('richieste_sconto_venditore_elenco', { p_preventivo: preventivoId || null });
  if (error) { console.warn('Richieste di sconto:', error.message); return null; }
  return data || [];
}

function testoStatoRichiestaSconto(r) {
  if (r.stato === 'in_attesa') return '⏳ Sconto chiesto al titolare il ' + dataAG(r.creato_il) + ': in attesa';
  if (r.stato === 'approvata') return '✅ Sconto approvato dal titolare il ' + dataAG(r.deciso_il) + (r.esito_motivo ? ' («' + r.esito_motivo + '»)' : '') +
    (r.provvigione_scalata !== null && r.provvigione_scalata !== undefined ? ' · la tua provvigione ' + euroAG(r.provvigione_scalata) : '');
  if (r.stato === 'rifiutata') return '❌ Sconto non approvato il ' + dataAG(r.deciso_il) + (r.esito_motivo ? ': ' + r.esito_motivo : '');
  return '';
}

// Schede di «I miei preventivi» (js/13 → caricaScontiRappresentante di js/69)
async function aggiungiRichiesteScontoVenditore(posti) {
  if (!agentiPronti() || ROLE !== 'rappresentante' || !posti || !posti.length) return;
  const elenco = await leggiRichiesteScontoVenditore(null);
  if (!elenco || !elenco.length) return;
  AGENTI.richieste = elenco;
  posti.forEach(function(el) {
    const r = elenco.find(function(x) { return x.preventivo_id === el.dataset.preventivo && x.stato !== 'annullata'; });
    if (!r || (r.stato === 'approvata' && !r.da_applicare)) return;
    const vecchio = el.querySelector('.ag-richiesta');
    if (vecchio) vecchio.remove();
    el.insertAdjacentHTML('beforeend', '<div class="ag-richiesta al2 ' + (r.stato === 'rifiutata' ? 'w' : 'i') + '" style="margin-top:8px;font-size:12px">' +
      esc(testoStatoRichiestaSconto(r)) +
      (r.da_applicare ? '<div style="margin-top:6px"><button class="btn sm p" type="button" data-id="' + esc(r.id) + '" onclick="applicaScontoApprovato(this.dataset.id)">🏷️ Applica lo sconto approvato</button></div>' : '') +
      '</div>');
  });
}

async function applicaScontoApprovato(id) {
  let r = (AGENTI.richieste || []).find(function(x) { return x.id === id; });
  if (!r) {
    const elenco = await leggiRichiesteScontoVenditore(null);
    AGENTI.richieste = elenco || [];
    r = AGENTI.richieste.find(function(x) { return x.id === id; });
  }
  if (!r || !r.da_applicare) { toast('Sconto non più da applicare', 'err'); return; }
  const voci = Array.isArray(r.sconti_voci) && r.sconti_voci.length ? r.sconti_voci : null;
  const { data, error } = voci
    ? await db.rpc('applica_sconto_preventivo_voci', { p_preventivo: r.preventivo_id, p_sconto: Number(r.sconto_perc || 0), p_sconti_voci: voci, p_motivazione: r.motivo })
    : await db.rpc('applica_sconto_preventivo', { p_preventivo: r.preventivo_id, p_sconto: Number(r.sconto_perc || 0), p_motivazione: r.motivo });
  if (error) { toast('Sconto non applicato: ' + error.message, 'err'); return; }
  toast('Sconto approvato applicato: totale ' + euro(data && data.totale_imponibile) + ' + IVA. Rifaccio il PDF...', 'ok');
  closeM('m-ag-richieste');
  if (typeof rifaiPdfScontoPreventivo === 'function') await rifaiPdfScontoPreventivo(r.preventivo_id, true);
  if (typeof aggiornaDopoScontoPreventivo === 'function') await aggiornaDopoScontoPreventivo(r.preventivo_id);
}

async function apriRichiesteScontoVenditore() {
  preparaFinestreAgenti();
  ge('agr-elenco').innerHTML = '<div class="avv-vuoto">⏳ Richieste…</div>';
  openM('m-ag-richieste');
  const elenco = (await leggiRichiesteScontoVenditore(null)) || [];
  AGENTI.richieste = elenco;
  const vis = elenco.filter(function(r) { return r.stato !== 'annullata'; });
  ge('agr-elenco').innerHTML = !vis.length ? '<div class="avv-vuoto">Nessuno sconto chiesto al titolare 🎉</div>' : vis.map(function(r) {
    return '<div class="avv-card' + (r.da_applicare ? ' urgente' : '') + '">' +
      '<div class="avv-testo"><b>Preventivo n. ' + esc(String(r.numero ?? '—')) + '</b> · ' + esc(r.cliente || 'Cliente') + '</div>' +
      '<div class="avv-meta">' + esc(testoStatoRichiestaSconto(r)) + '<br>Imponibile ' + esc(euroAG(r.imponibile_prima)) + ' → ' + esc(euroAG(r.imponibile_dopo)) + '</div>' +
      (r.da_applicare ? '<div class="avv-azioni"><button class="btn sm p" type="button" data-id="' + esc(r.id) + '" onclick="applicaScontoApprovato(this.dataset.id)">🏷️ Applica lo sconto approvato</button></div>' : '') +
    '</div>';
  }).join('');
}

// ── 4. Esclusiva di zona (fonte del titolare) ─────────────────────────────
async function leggiZoneEsclusive() {
  if (ROLE !== 'titolare' || !agentiPronti()) return null;
  const { data, error } = await db.rpc('proposte_esclusiva_zona');
  if (error) { console.warn('Zone in esclusiva:', error.message); return null; }
  AGENTI.zone = data || null;
  return AGENTI.zone;
}

async function apriZoneEsclusive() {
  preparaFinestreAgenti();
  ge('agz-elenco').innerHTML = '<div class="avv-vuoto">⏳ Controllo i fatturati degli agenti…</div>';
  ge('agz-decidi').style.display = 'none';
  openM('m-ag-zone');
  const z = await leggiZoneEsclusive();
  if (!z) { ge('agz-elenco').innerHTML = '<div class="avv-vuoto">Controllo non riuscito: riprova più tardi.</div>'; return; }
  disegnaZoneEsclusive();
}

function disegnaZoneEsclusive() {
  const z = AGENTI.zone || {};
  const box = ge('agz-elenco');
  if (!box) return;
  let h = '';
  (z.proposte || []).forEach(function(p, i) {
    h += '<div class="avv-card dec-card">' +
      '<div class="avv-testo"><b>' + esc(p.venditore_nome || 'Agente') + '</b>: proposta l\'esclusiva della zona <b>' + esc(p.zona) + '</b></div>' +
      '<div class="avv-meta">Mandato dal ' + esc(dataAG(p.inizio)) + ' · fatturato negli ultimi 12 mesi nella zona ' + esc(euroAG(p.fatturato)) + ' (' + esc(String(p.clienti)) + (Number(p.clienti) === 1 ? ' cliente' : ' clienti') + ')' +
        (p.occupata_da ? '<br>⚠️ Zona già in esclusiva a ' + esc(p.occupata_da) + ': per darla prima va revocata.' : '') + '</div>' +
      '<div class="avv-azioni dec-azioni">' +
        (p.occupata_da ? '' : '<button type="button" class="btn sm p" onclick="apriDecisioneZona(' + i + ', true)">✅ Concedi l\'esclusiva</button>') +
        '<button type="button" class="btn sm" onclick="apriDecisioneZona(' + i + ', false)">✋ Non ora</button></div>' +
    '</div>';
  });
  (z.clienti_nuovi || []).forEach(function(c, i) {
    h += '<div class="avv-card">' +
      '<div class="avv-testo"><b>' + esc(c.ragione_sociale || 'Cliente') + '</b>: cliente nuovo della zona ' + esc(c.zona) + ', in esclusiva a ' + esc(c.venditore_zona_nome || 'un agente') + '</div>' +
      '<div class="avv-meta">Creato il ' + esc(dataAG(c.creato_il)) + ' · venditore sul cliente: ' + esc(c.rappresentante_nome || 'nessuno') + '. Decidi tu: nessun cliente si sposta da solo.</div>' +
      '<div class="avv-azioni">' +
        (!c.rappresentante_id ? '<button type="button" class="btn sm p" onclick="assegnaClienteZona(' + i + ')">👤 Assegna a ' + esc(c.venditore_zona_nome || 'l\'agente') + '</button>' : '') +
        (typeof openClienteDetail === 'function' ? '<button type="button" class="btn sm" data-cli="' + esc(c.cliente_id) + '" onclick="closeM(\'m-ag-zone\');openClienteDetail(this.dataset.cli)">Apri il cliente</button>' : '') +
      '</div></div>';
  });
  if ((z.zone || []).length) {
    h += '<div style="font-size:13px;font-weight:600;margin:10px 0 4px">Zone in esclusiva</div>' + (z.zone || []).map(function(e) {
      return '<div style="border-top:0.5px solid var(--bo);padding:6px 0;font-size:12px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
        '<span><b>' + esc(e.zona) + '</b> · ' + esc(e.venditore_nome || '—') + ' dal ' + esc(dataAG(e.dal)) + (e.deciso_da_nome ? ' (' + esc(e.deciso_da_nome) + ')' : '') + '</span>' +
        '<button type="button" class="btn sm" data-id="' + esc(e.id) + '" onclick="apriRevocaZona(this.dataset.id)">Revoca</button></div>';
    }).join('');
  }
  box.innerHTML = h || '<div class="avv-vuoto">Nessuna zona da decidere 🎉</div>';
}

function apriDecisioneZona(i, concedi) {
  const p = ((AGENTI.zone && AGENTI.zone.proposte) || [])[i];
  if (!p) return;
  AGENTI.decZona = { tipo: concedi ? 'concedi' : 'no', proposta: p };
  ge('agz-decidi-testo').innerHTML = (concedi ? '✅ Concedi a <b>' : '✋ Non concedere ora a <b>') + esc(p.venditore_nome || '') + '</b> la zona <b>' + esc(p.zona) + '</b>' +
    (concedi ? ' da oggi. I clienti nuovi della zona ti verranno segnalati.' : ': la proposta torna fra 12 mesi.');
  ge('agz-motivo').value = '';
  ge('agz-decidi').style.display = '';
  ge('agz-motivo').focus();
}

function apriRevocaZona(id) {
  const e = ((AGENTI.zone && AGENTI.zone.zone) || []).find(function(x) { return x.id === id; });
  if (!e) return;
  AGENTI.decZona = { tipo: 'revoca', zona: e };
  ge('agz-decidi-testo').innerHTML = 'Revoca l\'esclusiva della zona <b>' + esc(e.zona) + '</b> a <b>' + esc(e.venditore_nome || '') + '</b> da oggi.';
  ge('agz-motivo').value = '';
  ge('agz-decidi').style.display = '';
}

function annullaDecisioneZona() {
  AGENTI.decZona = null;
  ge('agz-decidi').style.display = 'none';
}

async function confermaDecisioneZona() {
  const d = AGENTI.decZona;
  if (!d) return;
  const motivo = String(ge('agz-motivo').value || '').trim();
  if (motivo.length < 3) { toast('Scrivi il motivo (almeno 3 caratteri)', 'err'); ge('agz-motivo').focus(); return; }
  const btn = ge('agz-conferma');
  btn.disabled = true;
  try {
    const { data, error } = d.tipo === 'revoca'
      ? await db.rpc('revoca_esclusiva_zona', { p_id: d.zona.id, p_motivo: motivo })
      : await db.rpc('decidi_esclusiva_zona', { p_venditore: d.proposta.venditore_id, p_zona: d.proposta.zona, p_concedi: d.tipo === 'concedi',
          p_dal: null, p_motivo: motivo, p_fatturato: d.proposta.fatturato });
    if (error) { toast('Non salvato: ' + error.message, 'err'); return; }
    AGENTI.zone = data || AGENTI.zone;
    annullaDecisioneZona();
    disegnaZoneEsclusive();
    toast(d.tipo === 'concedi' ? 'Esclusiva concessa ✓' : (d.tipo === 'revoca' ? 'Esclusiva revocata' : 'Proposta messa da parte per 12 mesi'), 'ok');
    const pg = ge('pg-decisioni');
    if (pg && pg.classList.contains('on') && typeof loadDecisioni === 'function') loadDecisioni();
  } finally {
    btn.disabled = false;
  }
}

async function assegnaClienteZona(i) {
  const c = ((AGENTI.zone && AGENTI.zone.clienti_nuovi) || [])[i];
  if (!c || c.rappresentante_id) return;
  if (!confirm('Assegnare ' + (c.ragione_sociale || 'il cliente') + ' a ' + (c.venditore_zona_nome || 'l\'agente') + '? Da ora lo vede e lo segue lui.')) return;
  const { error } = await db.rpc('assegna_rappresentante_cliente', { p_cliente_id: c.cliente_id, p_rappresentante_id: c.venditore_zona_id });
  if (error) { toast('Non assegnato: ' + error.message, 'err'); return; }
  toast('Cliente assegnato a ' + (c.venditore_zona_nome || 'l\'agente') + ' ✓', 'ok');
  await leggiZoneEsclusive();
  disegnaZoneEsclusive();
}

// ── Avvisi, decisioni e fonti ────────────────────────────────────────────
if (typeof TIPI_AVVISO !== 'undefined') {
  TIPI_AVVISO.esito_sconto_venditore = { icona: '🏷️', nome: 'Esito dello sconto chiesto al titolare' };
}
if (typeof registraAzioneRapidaAvviso === 'function') {
  registraAzioneRapidaAvviso('esito_sconto_venditore', {
    etichetta: '🏷️ Sconti chiesti al titolare',
    puo: function() { return agentiPronti() && ROLE === 'rappresentante'; },
    fai: function() { closeM('m-avvisi'); return apriRichiesteScontoVenditore(); }
  });
}
if (typeof registraTipoDecisione === 'function') {
  registraTipoDecisione('decisione_sconto_venditore', {
    icona: '🏷️', nome: 'Sconto sotto il minimo chiesto dal venditore',
    approva: function(a, motivo) { return db.rpc('decidi_sconto_venditore', { p_id: a.rif_id, p_approva: true, p_motivo: motivo }); },
    rifiuta: function(a, motivo) { return db.rpc('decidi_sconto_venditore', { p_id: a.rif_id, p_approva: false, p_motivo: motivo }); },
    azioni: [{
      etichetta: '📄 Apri il preventivo',
      puo: function(a) { return a.rif_tabella === 'richieste_sconto_venditore' && !!a.rif_id && typeof openPreventivoDetail === 'function'; },
      fai: async function(a) {
        const elenco = await leggiRichiesteScontoVenditore(null);
        const r = (elenco || []).find(function(x) { return x.id === a.rif_id; });
        if (!r) { toast('Richiesta non trovata', 'err'); return; }
        return openPreventivoDetail(r.preventivo_id);
      }
    }]
  });
}
if (typeof registraFonteToccaAMe === 'function') {
  registraFonteToccaAMe({
    id: 'esclusiva-zona', ruoli: ['titolare'], icona: '🗺️', priorita: 40,
    titolo: 'Zone in esclusiva degli agenti da decidere e clienti nuovi delle zone',
    vai: function() { apriZoneEsclusive(); },
    conta: async function() {
      if (!agentiPronti()) return null;
      const z = await leggiZoneEsclusive();
      if (!z) return null;
      return (z.proposte || []).length + (z.clienti_nuovi || []).length;
    }
  });
  registraFonteToccaAMe({
    id: 'sconti-approvati', ruoli: ['rappresentante'], icona: '🏷️', priorita: 20,
    titolo: 'Sconti approvati dal titolare da applicare',
    vai: function() { apriRichiesteScontoVenditore(); },
    conta: async function() {
      if (!agentiPronti()) return null;
      const elenco = await leggiRichiesteScontoVenditore(null);
      if (!elenco) return null;
      return elenco.filter(function(r) { return r.da_applicare; }).length;
    }
  });
}
