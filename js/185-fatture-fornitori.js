// =====================================================================
// F23.2 — FATTURE DEI FORNITORI: PAGABILE O NO, ACCONTI, SAL PROPOSTO
// (con sql/373). Caricare dopo js/27 (ordini ai fornitori), js/44-45 e
// js/184 (pagina Fatture), js/111, js/129 e js/170 (SAL dei
// subappaltatori), js/46 (Cosa tocca a me) e prima di 19-init.js.
// Vincolo del 02/12 (Erika): le fatture dei fornitori arrivano SOLO
// dall'import di Aruba (Cassa, CA.7) e nessun ruolo legge le loro tabelle:
// qui si usa solo fatture_fornitori_pagabili() con i campi ammessi.
// Scadenziario (CA.17), pagamento (CA.12) e abbinamento fattura ↔ ordine
// (CA.26) NON sono qui. Regola di Erika: nessun blocco nuovo, solo avvisi.
//
// - Pagina Fatture, riquadro «🧾 Fatture dei fornitori: si possono
//   pagare?» (fat-fornitori-box, creato sotto fat-solleciti-box): titolare,
//   segreteria e Acquisti (commerciale). Per ogni fattura ancora da
//   pagare: Pagabile / Non pagabile con il motivo (DoP mancante, merce
//   non arrivata, omologazione diversa da vedere, SAL mancante,
//   dichiarazione del subappaltatore mancante) / Senza ordine (la
//   collegherà l'abbinamento). Titolare e segreteria vedono anche netto,
//   scadenza e, per i SAL, la proposta (netto − ritenuta di garanzia);
//   Acquisti no. «📁 Apri la commessa» per sistemare i documenti.
//   Sotto, gli acconti ai fornitori: da approvare (titolare: «✅ OK» e
//   «✖ No» con il motivo) e approvati.
// - Scheda della commessa, «🛒 Ordini ai fornitori» (js/27 mette
//   .acconto-ordine[data-ordine-id] e chiama caricaAccontiOrdini):
//   riga dell'acconto, «💶 Acconto al fornitore» (titolare, Acquisti;
//   chiesto dal titolare = già approvato), «✅ OK all'acconto» / «✖ No»
//   per il titolare. Il capo tecnico non lo vede (prezzi d'acquisto).
// - Finestra «+ SAL» degli ordini ai subappaltatori (js/111): riga
//   «📐 Avanzamento dalle posizioni posate» con «Usa N%» quando tutte le
//   righe dell'ordine hanno una lavorazione con posizioni da contare
//   (avanzamento_posa_fasi di sql/180, già in produzione). Solo una
//   proposta: la percentuale la scrive chi registra il SAL, come prima.
// - «Cosa tocca a me»: segreteria «Fatture dei fornitori non pagabili»,
//   Acquisti «Fatture dei fornitori ferme per i documenti», titolare
//   «Acconti ai fornitori da approvare».
// Senza sql/373 (fatture_fornitori_pagabili_attivo assente) riquadro,
// righe degli acconti e voci di Cosa tocca a me non compaiono; la
// proposta del SAL dipende solo da sql/180.
// F23.3 (sql/375, facoltativo): aumenti in fattura non presenti nell'ordine
// («Incremento materie prime», trasporto, imballo): sotto la tolleranza
// (regole offerte_tolleranza_aumenti_perc 1% e _euro 20 €, vale il minore)
// la fattura resta pagabile con la nota; sopra diventa «Non pagabile»
// finché il titolare non sceglie «✅ Accetta l'aumento» o «✖ Non dovuto»
// (con il motivo). Importi solo a titolare e segreteria. Voce di «Cosa
// tocca a me» del titolare «Aumenti in fattura da decidere». Senza
// sql/375 tutto come prima.
// =====================================================================

let fattureFornitoriPagabiliAttive = null;   // null = da verificare (sql/373)
let fattureFornitoriPagabiliRighe = [];      // ultime righe lette nel riquadro
let accontiOrdiniAperti = null;              // { commessa, acconti: {ordine_id: acconto} }

const RUOLI_FATTURE_FORNITORI = ['titolare', 'segreteria', 'commerciale'];
const RUOLI_CHIEDONO_ACCONTO = ['titolare', 'commerciale'];

const STATI_PAGABILITA = {
  non_pagabile: { badge: 'berr', testo: '⛔ Non pagabile' },
  pagabile: { badge: 'bok', testo: '✅ Pagabile' },
  senza_ordine: { badge: 'bgray', testo: 'Senza ordine collegato' }
};

const STATI_ACCONTO = {
  da_approvare: { badge: 'bwarn', testo: '⏳ Da approvare dal titolare' },
  approvato: { badge: 'bok', testo: '✅ Approvato' },
  non_approvato: { badge: 'bgray', testo: '✖ Non approvato' }
};

async function verificaFattureFornitoriPagabiliDisponibili() {
  if (fattureFornitoriPagabiliAttive !== null) return fattureFornitoriPagabiliAttive;
  try {
    const { data, error } = await db.rpc('fatture_fornitori_pagabili_attivo');
    if (!error) fattureFornitoriPagabiliAttive = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883' || /fatture_fornitori_pagabili_attivo/i.test(error.message || '')) fattureFornitoriPagabiliAttive = false;
    else return false; // errore momentaneo: si riprova la prossima volta
  } catch (e) {
    return false;
  }
  return fattureFornitoriPagabiliAttive;
}

function vedeFattureFornitori() {
  return RUOLI_FATTURE_FORNITORI.includes(ROLE);
}

function vedeImportiFattureFornitori() {
  return ROLE === 'titolare' || ROLE === 'segreteria';
}

async function leggiFattureFornitoriPagabili() {
  if (!vedeFattureFornitori() || !(await verificaFattureFornitoriPagabiliDisponibili())) return null;
  const { data, error } = await db.rpc('fatture_fornitori_pagabili');
  if (error) return { errore: error };
  const righe = Array.isArray(data) ? data : [];
  await unisciAumentiFattureFornitori(righe); // F23.3 (sql/375)
  return { righe: righe };
}

// ── F23.3: aumenti in fattura non presenti nell'ordine (sql/375) ────────
const ESITI_AUMENTO_FATTURA = {
  tolleranza: { classe: 'i', icona: 'ℹ️' },
  da_decidere: { classe: 'w', icona: '⛔' },
  accettato: { classe: 'i', icona: '✅' },
  non_dovuto: { classe: 'w', icona: '✖' }
};

async function leggiAumentiFattureFornitori() {
  if (!vedeFattureFornitori() || typeof verificaAumentiFattureFornitoriDisponibili !== 'function' ||
      !(await verificaAumentiFattureFornitoriDisponibili())) return null;
  const { data, error } = await db.rpc('fatture_fornitori_aumenti');
  if (error) { console.warn('Aumenti in fattura:', error.message); return null; }
  return Array.isArray(data) ? data : [];
}

// Aggiunge x.aumento alle fatture e rende «non pagabile» quella con un
// aumento sopra la tolleranza ancora da decidere dal titolare.
async function unisciAumentiFattureFornitori(righe) {
  if (!righe.length) return;
  let aumenti = null;
  try { aumenti = await leggiAumentiFattureFornitori(); } catch (e) { aumenti = null; }
  if (!aumenti || !aumenti.length) return;
  const perFattura = {};
  aumenti.forEach(function(a) { perFattura[a.fattura_id] = a; });
  righe.forEach(function(x) {
    const a = perFattura[x.fattura_id];
    if (!a) return;
    x.aumento = a;
    // il motivo lo spiega il riquadro dell'aumento (htmlAumentoFatturaFornitore)
    if (a.esito === 'da_decidere' && x.stato === 'pagabile') x.stato = 'non_pagabile';
  });
}

function testoRegolaTolleranzaAumenti(a) {
  const perc = a.perc !== null && a.perc !== undefined ? String(Number(a.perc)).replace('.', ',') + '%' : '1%';
  const eur = Number(a.euro) > 0 ? euro(a.euro) : '';
  return eur ? 'fino a ' + perc + ' della merce e ' + eur + ', vale il minore' : 'fino a ' + perc + ' della merce';
}

function htmlAumentoFatturaFornitore(x) {
  const a = x.aumento;
  if (!a || !ESITI_AUMENTO_FATTURA[a.esito]) return '';
  const e = ESITI_AUMENTO_FATTURA[a.esito];
  const importi = vedeImportiFattureFornitori();
  const righe = (Array.isArray(a.righe) ? a.righe : []).map(function(r) {
    return '«' + esc(r.descrizione || '') + '»' + (importi && r.importo !== null && r.importo !== undefined ? ' ' + esc(euro(r.importo)) : '');
  }).join(', ');
  const d = a.decisione || null;
  let testo = '';
  if (a.esito === 'tolleranza') {
    testo = 'Riga non prevista nell\'ordine, accettata con nota perché sotto la tolleranza (' + esc(testoRegolaTolleranzaAumenti(a)) + '): ' + righe +
      '. Segna la nota al pagamento.';
  } else if (a.esito === 'da_decidere') {
    testo = '<b>Aumento non previsto nell\'ordine</b>: ' + righe +
      (importi && a.totale !== null && a.totale !== undefined
        ? ((a.righe || []).length > 1 ? ' = <b>' + esc(euro(a.totale)) + '</b>' : '') + ', oltre la tolleranza di ' + esc(euro(a.tetto)) : '') +
      '. Non pagabile finché il titolare non decide.';
  } else if (a.esito === 'accettato') {
    testo = 'Aumento accettato dal titolare' + (d && d.deciso_da_nome ? ' (' + esc(d.deciso_da_nome) + (d.deciso_il ? ', ' + esc(fd(String(d.deciso_il).slice(0, 10))) : '') + ')' : '') +
      ': ' + righe + (d && d.motivo ? ' · ' + esc(d.motivo) : '') + '.';
  } else {
    testo = '<b>Aumento non dovuto</b>, deciso dal titolare' + (d && d.deciso_da_nome ? ' (' + esc(d.deciso_da_nome) + (d.deciso_il ? ', ' + esc(fd(String(d.deciso_il).slice(0, 10))) : '') + ')' : '') +
      ': ' + righe + (d && d.motivo ? ' · motivo: ' + esc(d.motivo) : '') +
      '. Si paga senza l\'aumento' + (importi && d && d.totale_aumenti !== null && d.totale_aumenti !== undefined ? ' (' + esc(euro(d.totale_aumenti)) + ' + IVA)' : '') +
      ' o si chiede la nota di credito al fornitore.';
  }
  return '<div class="al2 ' + e.classe + '" data-aumento-fattura="' + esc(a.esito) + '" style="margin:6px 0 0;font-size:12px">' + e.icona + ' ' + testo +
    (a.esito === 'da_decidere' && ROLE === 'titolare'
      ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
        '<button type="button" class="btn sm p" data-id="' + esc(x.fattura_id) + '" onclick="decidiAumentoFatturaFornitore(this.dataset.id, true)">✅ Accetta l\'aumento</button>' +
        '<button type="button" class="btn sm" style="color:var(--r)" data-id="' + esc(x.fattura_id) + '" onclick="decidiAumentoFatturaFornitore(this.dataset.id, false)">✖ Non dovuto</button></div>'
      : '') +
    '</div>';
}

async function decidiAumentoFatturaFornitore(fatturaId, accettato) {
  let motivo = null;
  if (!accettato) {
    motivo = prompt('Perché l\'aumento non è dovuto? (obbligatorio, es. «offerta a prezzi bloccati»)', '');
    if (motivo === null) return;
    if (motivo.trim().length < 3) { toast('Scrivi il motivo', 'err'); return; }
  } else if (!confirm('Accetti l\'aumento? La fattura torna pagabile (se non mancano altri documenti).')) return;
  const { error } = await db.rpc('decidi_aumento_fattura_fornitore', { p_fattura_id: fatturaId, p_accettato: accettato, p_motivo: motivo });
  if (error) { toast('Non salvato: ' + error.message, 'err'); return; }
  toast(accettato ? 'Aumento accettato ✓' : 'Aumento segnato come non dovuto ✓', 'ok');
  if (ge('fat-fornitori-box') && ge('fat-fornitori-box').style.display !== 'none') await caricaFattureFornitori();
}

async function leggiAccontiFornitori(soloDaApprovare) {
  if (!vedeFattureFornitori() || !(await verificaFattureFornitoriPagabiliDisponibili())) return null;
  let q = db.from('ordini_fornitori_acconti')
    .select('id, ordine_id, percentuale, importo, nota, stato, richiesto_da_nome, richiesto_il, deciso_da_nome, deciso_il, motivo_decisione, ordini_fornitori(codice, fornitore_ragione_sociale, stato, commessa_id, commesse(codice))');
  if (soloDaApprovare) q = q.eq('stato', 'da_approvare');
  else q = q.in('stato', ['da_approvare', 'approvato']).gte('richiesto_il', aggiungiGiorniISO(dataLocaleISO(), -90));
  const { data, error } = await q.order('richiesto_il', { ascending: false }).limit(200);
  if (error) return { errore: error };
  return { righe: data || [] };
}

// ── Pagina Fatture: riquadro «Fatture dei fornitori» ────────────────────
function boxFattureFornitori() {
  let box = ge('fat-fornitori-box');
  if (box) return box;
  // dopo «Insoluti e solleciti» (resta visibile anche con la pagina a gruppi di js/176,
  // che sposta fat-body dentro «Tutte le fatture con i filtri»)
  const sopra = ge('fat-solleciti-box');
  const sotto = ge('fat-body');
  if (!(sopra && sopra.parentNode) && !(sotto && sotto.parentNode)) return null;
  box = document.createElement('div');
  box.id = 'fat-fornitori-box';
  box.className = 'card';
  box.style.cssText = 'display:none;margin-bottom:14px';
  if (sopra && sopra.parentNode) sopra.parentNode.insertBefore(box, sopra.nextSibling);
  else sotto.parentNode.insertBefore(box, sotto);
  return box;
}

if (typeof loadFatture === 'function') {
  const loadFatturePrimaFattureFornitori = loadFatture;
  // eslint-disable-next-line no-global-assign
  loadFatture = async function() {
    const r = await loadFatturePrimaFattureFornitori.apply(this, arguments);
    try {
      const attivo = document.activeElement && document.activeElement.id === 'fat-fil-search';
      if (!attivo) await caricaFattureFornitori();
    } catch (e) { console.warn('Fatture dei fornitori:', e); }
    return r;
  };
}

function testoCollegamentoFornitore(c) {
  if (c.tipo === 'subappalto') {
    let t = 'Ordine al subappaltatore ' + (c.codice || '');
    if (c.sal_numero) {
      t += ' · SAL ' + c.sal_numero + ' al ' + String(Number(c.sal_percentuale || 0)).replace('.', ',') + '%';
      if (vedeImportiFattureFornitori() && c.sal_lordo !== null && c.sal_lordo !== undefined) {
        t += ': lordo ' + euro(c.sal_lordo) + ' − ritenuta ' + euro(c.sal_ritenuta) + ' = netto ' + euro(c.sal_netto);
      }
    }
    return t;
  }
  return 'Ordine ' + (c.codice || '') + (c.stato ? ' (' + String(c.stato).replace('_', ' ') + ')' : '') +
    (c.acconto !== null && c.acconto !== undefined ? ' · acconto approvato ' + euro(c.acconto) : '');
}

function htmlFatturaFornitore(x) {
  const s = STATI_PAGABILITA[x.stato] || STATI_PAGABILITA.senza_ordine;
  const oggi = dataLocaleISO();
  const scaduta = x.prima_scadenza && x.prima_scadenza < oggi;
  const coll = Array.isArray(x.collegamenti) ? x.collegamenti : [];
  const commesse = {};
  coll.forEach(function(c) { if (c.commessa_id) commesse[c.commessa_id] = c.commessa || 'commessa'; });
  const motivi = (x.motivi || []);
  return '<div data-fattura-fornitore="' + esc(x.fattura_id) + '" style="padding:8px 0;border-top:0.5px solid var(--bo)' + (x.stato === 'non_pagabile' ? ';border-left:3px solid var(--r);padding-left:8px' : '') + '">' +
    '<div style="font-size:13px;font-weight:600;overflow-wrap:anywhere">' + esc(x.fornitore || '—') + ' <span class="bx ' + s.badge + '">' + esc(s.testo) + '</span></div>' +
    '<div style="font-size:12px;color:var(--m)">Fattura n. <span style="font-family:monospace">' + esc(x.numero || '') + '</span> del ' + esc(fd(x.data)) + '</div>' +
    (vedeImportiFattureFornitori() ? '<div style="font-size:12px">' +
      (x.da_pagare !== null && x.da_pagare !== undefined ? 'Netto da pagare <b>' + esc(euro(x.da_pagare)) + '</b>' : 'Netto da pagare non indicato') +
      (x.prima_scadenza ? ' · scade il ' + esc(fd(x.prima_scadenza)) + (scaduta ? ' <span class="bx berr">Scaduta</span>' : '') : '') + '</div>' : '') +
    (vedeImportiFattureFornitori() && x.proposta !== null && x.proposta !== undefined
      ? '<div style="font-size:12px">💡 Proposta: <b>' + esc(euro(x.proposta)) + '</b> (netto meno la ritenuta di garanzia del SAL)</div>' : '') +
    (motivi.length && x.stato !== 'pagabile' ? '<div class="al2 ' + (x.stato === 'non_pagabile' ? 'w' : 'i') + '" style="margin:6px 0 0;font-size:12px">' +
      motivi.map(function(m) { return '<div>• ' + esc(m) + '</div>'; }).join('') + '</div>' : '') +
    htmlAumentoFatturaFornitore(x) +
    (coll.length ? '<div style="font-size:12px;color:var(--m);margin-top:4px">' + coll.map(function(c) { return '<div>🔗 ' + esc(testoCollegamentoFornitore(c)) + '</div>'; }).join('') + '</div>' : '') +
    (x.stato === 'senza_ordine' && (x.rif_ordini || x.rif_ddt) ? '<div style="font-size:12px;color:var(--m);margin-top:4px">Nel file della fattura: ' +
      (x.rif_ordini ? 'ordine ' + esc(x.rif_ordini) : '') + (x.rif_ordini && x.rif_ddt ? ' · ' : '') + (x.rif_ddt ? 'DDT ' + esc(x.rif_ddt) : '') + '</div>' : '') +
    (Object.keys(commesse).length && canAccessPage('commessa-detail') ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
      Object.keys(commesse).map(function(id) {
        return '<button type="button" class="btn sm" data-id="' + esc(id) + '" onclick="openCommessaDetail(this.dataset.id)">📁 Apri la commessa ' + esc(commesse[id]) + '</button>';
      }).join('') + '</div>' : '') +
    '</div>';
}

function htmlAccontoFornitoreElenco(a) {
  const o = a.ordini_fornitori || {};
  const s = STATI_ACCONTO[a.stato] || STATI_ACCONTO.da_approvare;
  return '<div style="padding:8px 0;border-top:0.5px solid var(--bo)">' +
    '<div style="font-size:13px;font-weight:600">' + esc(o.fornitore_ragione_sociale || '') + ' · ' + esc(o.codice || '') + ' <span class="bx ' + s.badge + '">' + esc(s.testo) + '</span></div>' +
    '<div style="font-size:12px">Acconto ' + esc(String(Number(a.percentuale)).replace('.', ',')) + '% = <b>' + esc(euro(a.importo)) + '</b> IVA esclusa' +
      (o.commesse && o.commesse.codice ? ' · commessa ' + esc(o.commesse.codice) : '') + '</div>' +
    '<div style="font-size:12px;color:var(--m)">Chiesto da ' + esc(a.richiesto_da_nome || '—') + ' il ' + esc(fd(String(a.richiesto_il || '').slice(0, 10))) +
      (a.nota ? ': ' + esc(a.nota) : '') + (a.deciso_il && a.stato === 'approvato' ? ' · approvato da ' + esc(a.deciso_da_nome || '') + ' il ' + esc(fd(String(a.deciso_il).slice(0, 10))) : '') + '</div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
      (a.stato === 'da_approvare' && ROLE === 'titolare' ? '<button type="button" class="btn sm p" data-id="' + esc(a.id) + '" onclick="decidiAccontoFornitore(this.dataset.id, true)">✅ OK all\'acconto</button>' +
        '<button type="button" class="btn sm" style="color:var(--r)" data-id="' + esc(a.id) + '" onclick="decidiAccontoFornitore(this.dataset.id, false)">✖ No</button>' : '') +
      (o.commessa_id && canAccessPage('commessa-detail') ? '<button type="button" class="btn sm" data-id="' + esc(o.commessa_id) + '" onclick="openCommessaDetail(this.dataset.id)">📁 Apri la commessa</button>' : '') +
    '</div></div>';
}

async function caricaFattureFornitori() {
  const box = boxFattureFornitori();
  if (!box) return;
  if (!vedeFattureFornitori() || !(await verificaFattureFornitoriPagabiliDisponibili())) { box.style.display = 'none'; return; }
  const [r, acc] = await Promise.all([leggiFattureFornitoriPagabili(), leggiAccontiFornitori(false)]);
  if (!r) { box.style.display = 'none'; return; }
  if (r.errore) {
    box.innerHTML = '<div class="al2 e">Fatture dei fornitori non leggibili: ' + esc(r.errore.message || 'errore') + '</div>';
    box.style.display = 'block';
    return;
  }
  fattureFornitoriPagabiliRighe = r.righe;
  const acconti = acc && !acc.errore ? acc.righe : [];
  if (!r.righe.length && !acconti.length) { box.innerHTML = ''; box.style.display = 'none'; return; }
  const filtroPrima = ge('fat-forn-filtro') ? ge('fat-forn-filtro').value : '';
  const conta = { non_pagabile: 0, pagabile: 0, senza_ordine: 0 };
  r.righe.forEach(function(x) { if (conta[x.stato] !== undefined) conta[x.stato]++; });
  const filtro = filtroPrima || (conta.non_pagabile ? 'non_pagabile' : 'tutte');
  const righe = r.righe.filter(function(x) { return filtro === 'tutte' || x.stato === filtro; });
  const aperto = box.querySelector('details') ? box.querySelector('details').open : true;
  let html = '<details' + (aperto ? ' open' : '') + '><summary style="cursor:pointer;font-size:14px;font-weight:600">🧾 Fatture dei fornitori: si possono pagare?</summary>' +
    '<div style="font-size:12px;color:var(--m);margin:6px 0">Arrivano da Aruba. «Non pagabile» = mancano documenti o passaggi dell\'ordine (sistemali dalla commessa) o c\'è un aumento non previsto nell\'ordine che decide il titolare. ' +
      'È un avviso: il pagamento non si registra da qui.</div>' +
    (r.righe.length ? '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0">' +
      '<select id="fat-forn-filtro" onchange="caricaFattureFornitori()" style="width:auto;max-width:100%">' +
        [['non_pagabile', 'Non pagabili (' + conta.non_pagabile + ')'], ['pagabile', 'Pagabili (' + conta.pagabile + ')'], ['senza_ordine', 'Senza ordine (' + conta.senza_ordine + ')'], ['tutte', 'Tutte (' + r.righe.length + ')']]
          .map(function(f) { return '<option value="' + f[0] + '"' + (f[0] === filtro ? ' selected' : '') + '>' + esc(f[1]) + '</option>'; }).join('') +
      '</select></div>' : '');
  const totale = r.righe.length ? Number(r.righe[0].totale_righe || 0) : 0;
  if (totale > r.righe.length) {
    html += '<div class="al2 w" style="font-size:12px">⚠️ Mostrate le prime ' + r.righe.length + ' fatture su ' + totale + ': prima le non pagabili e le scadenze più vicine.</div>';
  }
  if (r.righe.length) {
    html += righe.length ? listaCorta(righe.map(htmlFatturaFornitore), 5)
      : '<div class="empty" style="padding:10px">Nessuna fattura in questo elenco</div>';
  }
  if (acconti.length) {
    html += '<div style="font-size:13px;font-weight:700;margin:12px 0 4px">💶 Acconti ai fornitori</div>' +
      listaCorta(acconti.map(htmlAccontoFornitoreElenco), 5);
  }
  html += '</details>';
  box.innerHTML = html;
  box.style.display = 'block';
}

function vaiAFattureFornitori() {
  if (!canAccessPage('fatture')) return;
  gotoPage('fatture');
  setTimeout(function() { const b = ge('fat-fornitori-box'); if (b) b.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 700);
}

// ── Scheda della commessa: acconto sull'ordine ──────────────────────────
async function caricaAccontiOrdini(commessa) {
  const posti = Array.from(document.querySelectorAll('.acconto-ordine[data-ordine-id]'));
  if (!posti.length || !commessa || !vedeFattureFornitori() || !(await verificaFattureFornitoriPagabiliDisponibili())) return;
  const ids = posti.map(function(p) { return p.dataset.ordineId; });
  const { data, error } = await db.from('ordini_fornitori_acconti')
    .select('id, ordine_id, percentuale, importo, nota, stato, richiesto_da_nome, richiesto_il, deciso_da_nome, deciso_il, motivo_decisione')
    .in('ordine_id', ids).order('richiesto_il', { ascending: false });
  if (error) { console.warn('Acconti ai fornitori:', error.message); return; }
  accontiOrdiniAperti = { commessa: commessa, acconti: {} };
  (data || []).forEach(function(a) {
    // per ordine: quello aperto o approvato, altrimenti l'ultimo non approvato
    const prima = accontiOrdiniAperti.acconti[a.ordine_id];
    if (!prima || (prima.stato === 'non_approvato' && a.stato !== 'non_approvato')) accontiOrdiniAperti.acconti[a.ordine_id] = a;
  });
  const chiede = RUOLI_CHIEDONO_ACCONTO.includes(ROLE) && !['chiusa', 'annullata'].includes(commessa.stato);
  posti.forEach(function(p) {
    const a = accontiOrdiniAperti.acconti[p.dataset.ordineId];
    const ordinabile = ['ordinato', 'confermato', 'arrivato'].includes(p.dataset.stato);
    const puoChiedere = chiede && ordinabile && (!a || a.stato === 'non_approvato');
    if (!a && !puoChiedere) { p.innerHTML = ''; return; }
    let html = '<div style="margin-top:6px;padding:6px 8px;background:var(--bg);border-radius:var(--rs);font-size:12px">';
    if (a) {
      const s = STATI_ACCONTO[a.stato] || STATI_ACCONTO.da_approvare;
      html += '<div>💶 Acconto ' + esc(String(Number(a.percentuale)).replace('.', ',')) + '% = <b>' + esc(euro(a.importo)) + '</b> <span class="bx ' + s.badge + '">' + esc(s.testo) + '</span></div>' +
        '<div style="color:var(--m)">Chiesto da ' + esc(a.richiesto_da_nome || '—') + (a.nota ? ': ' + esc(a.nota) : '') +
          (a.deciso_il ? ' · deciso da ' + esc(a.deciso_da_nome || '') + ' il ' + esc(fd(String(a.deciso_il).slice(0, 10))) : '') +
          (a.stato === 'non_approvato' && a.motivo_decisione ? ' · motivo: ' + esc(a.motivo_decisione) : '') + '</div>';
      if (a.stato === 'da_approvare' && ROLE === 'titolare') {
        html += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px"><button type="button" class="btn sm p" data-id="' + esc(a.id) + '" onclick="decidiAccontoFornitore(this.dataset.id, true)">✅ OK all\'acconto</button>' +
          '<button type="button" class="btn sm" style="color:var(--r)" data-id="' + esc(a.id) + '" onclick="decidiAccontoFornitore(this.dataset.id, false)">✖ No</button></div>';
      }
    }
    if (puoChiedere) {
      html += '<button type="button" class="btn sm" style="margin-top:4px" data-id="' + esc(p.dataset.ordineId) + '" onclick="apriAccontoOrdine(this.dataset.id)">💶 Acconto al fornitore</button>';
    }
    html += '</div>';
    p.innerHTML = html;
  });
}

function ordineApertoPerAcconto(id) {
  return (typeof ordiniCommessaAperta !== 'undefined' && Array.isArray(ordiniCommessaAperta))
    ? ordiniCommessaAperta.find(function(o) { return o.id === id; }) : null;
}

function apriAccontoOrdine(ordineId) {
  const o = ordineApertoPerAcconto(ordineId);
  if (!o) return;
  let el = ge('m-acconto-ordine');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-acconto-ordine';
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:460px"><button class="x" onclick="closeM(\'m-acconto-ordine\')">×</button>' +
    '<h3>💶 Acconto al fornitore · ' + esc(o.codice) + '</h3>' +
    '<div style="font-size:13px;margin-bottom:8px">' + esc(o.fornitore_ragione_sociale || '') + ' · ordine di ' + esc(euro(o.importo)) + ' IVA esclusa</div>' +
    (ROLE === 'titolare' ? '' : '<div class="al2 i" style="font-size:12px">L\'acconto lo approva il titolare: gli arriva in «Cosa tocca a me».</div>') +
    '<div class="f"><label>Percentuale dell\'acconto *</label><input type="text" id="macc-perc" inputmode="decimal" placeholder="Es. 30" oninput="anteprimaAccontoOrdine()"></div>' +
    '<div id="macc-anteprima" class="al2 i" style="font-size:13px" data-importo="' + esc(String(Number(o.importo) || 0)) + '">Scrivi la percentuale per vedere l\'importo.</div>' +
    '<div class="f"><label>Nota</label><textarea id="macc-nota" rows="2" maxlength="1000" placeholder="Es. offerta con acconto 30% all\'ordine"></textarea></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeM(\'m-acconto-ordine\')">Annulla</button>' +
    '<button class="btn p" id="macc-salva" data-id="' + esc(ordineId) + '" onclick="salvaAccontoOrdine(this.dataset.id)">' + (ROLE === 'titolare' ? 'Registra l\'acconto' : 'Chiedi l\'OK al titolare') + '</button></div></div>';
  openM('m-acconto-ordine');
}

function percentualeAccontoScritta() {
  const n = Number(String(v('macc-perc') || '').replace('%', '').replace(',', '.').trim());
  return isFinite(n) ? n : NaN;
}

function anteprimaAccontoOrdine() {
  const box = ge('macc-anteprima');
  if (!box) return;
  const p = percentualeAccontoScritta();
  if (!(p > 0 && p <= 100)) { box.className = 'al2 w'; box.textContent = 'La percentuale va da 0 a 100.'; return; }
  box.className = 'al2 i';
  box.innerHTML = 'Acconto <b>' + esc(euro(Math.round(Number(box.dataset.importo) * p) / 100)) + '</b> IVA esclusa';
}

async function salvaAccontoOrdine(ordineId) {
  const p = percentualeAccontoScritta();
  if (!(p > 0 && p <= 100)) { toast('Percentuale non valida', 'err'); return; }
  const btn = ge('macc-salva');
  if (btn) btn.disabled = true;
  const { error } = await db.rpc('richiedi_acconto_ordine', { p_ordine_id: ordineId, p_percentuale: p, p_nota: v('macc-nota').trim() || null });
  if (btn) btn.disabled = false;
  if (error) { toast('Acconto non registrato: ' + error.message, 'err'); return; }
  closeM('m-acconto-ordine');
  toast(ROLE === 'titolare' ? 'Acconto registrato ✓' : 'Acconto chiesto al titolare ✓', 'ok');
  if (accontiOrdiniAperti) await caricaAccontiOrdini(accontiOrdiniAperti.commessa);
}

async function decidiAccontoFornitore(id, approvato) {
  let motivo = null;
  if (!approvato) {
    motivo = prompt('Perché l\'acconto non va? (obbligatorio)', '');
    if (motivo === null) return;
    if (motivo.trim().length < 3) { toast('Scrivi il motivo', 'err'); return; }
  } else if (!confirm('Dai l\'OK all\'acconto?')) return;
  const { error } = await db.rpc('decidi_acconto_ordine', { p_acconto_id: id, p_approvato: approvato, p_motivo: motivo });
  if (error) { toast('Non salvato: ' + error.message, 'err'); return; }
  toast(approvato ? 'Acconto approvato ✓' : 'Acconto non approvato', 'ok');
  if (accontiOrdiniAperti) await caricaAccontiOrdini(accontiOrdiniAperti.commessa);
  if (ge('fat-fornitori-box') && ge('fat-fornitori-box').style.display !== 'none') await caricaFattureFornitori();
  if (ge('m-acconti-da-approvare') && ge('m-acconti-da-approvare').classList.contains('on')) await apriAccontiDaApprovare();
}

async function apriAccontiDaApprovare() {
  const r = await leggiAccontiFornitori(true);
  if (!r || r.errore) { toast('Acconti non letti', 'err'); return; }
  let el = ge('m-acconti-da-approvare');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-acconti-da-approvare';
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:560px"><button class="x" onclick="closeM(\'m-acconti-da-approvare\')">×</button>' +
    '<h3>💶 Acconti ai fornitori da approvare</h3>' +
    (r.righe.length ? r.righe.map(htmlAccontoFornitoreElenco).join('') : '<div class="empty" style="font-size:12px">✅ Nessun acconto da approvare.</div>') + '</div>';
  openM('m-acconti-da-approvare');
}

// ── Finestra «+ SAL»: percentuale proposta dall'avanzamento (sql/180) ───
async function propostaSalDaAvanzamento(o) {
  const righe = Array.isArray(o && o.righe) ? o.righe : [];
  if (!righe.length || !ordiniSubappaltoCommessa || !ordiniSubappaltoCommessa.commessa) return null;
  const { data, error } = await db.rpc('avanzamento_posa_fasi', { p_commessa_id: ordiniSubappaltoCommessa.commessa.id });
  if (error || !Array.isArray(data)) return null;
  // più fasi con la stessa lavorazione: media pesata sulle posizioni previste (semplice se mancano)
  const acc = {};
  data.forEach(function(f) {
    if (!f.lavorazione_id || f.percentuale === null || f.percentuale === undefined) return;
    const peso = Number(f.previste) > 0 ? Number(f.previste) : 1;
    const a = acc[f.lavorazione_id] || (acc[f.lavorazione_id] = { somma: 0, peso: 0 });
    a.somma += Number(f.percentuale) * peso;
    a.peso += peso;
  });
  const perLav = {};
  Object.keys(acc).forEach(function(k) { perLav[k] = acc[k].somma / acc[k].peso; });
  let totale = 0, coperto = 0, somma = 0;
  righe.forEach(function(r) {
    const imp = Number(r.importo) || 0;
    totale += imp;
    if (r.lavorazione_id && perLav[r.lavorazione_id] !== undefined) { coperto += imp; somma += imp * perLav[r.lavorazione_id]; }
  });
  if (!coperto) return null;
  return { percentuale: Math.round(somma / coperto * 100) / 100, tutte: Math.abs(coperto - totale) < 0.01 };
}

if (typeof apriSalSubappalto === 'function') {
  const apriSalSubappaltoPrimaAvanzamento = apriSalSubappalto;
  // eslint-disable-next-line no-global-assign
  apriSalSubappalto = function(id) {
    const esito = apriSalSubappaltoPrimaAvanzamento.apply(this, arguments);
    const o = typeof ordineSubappaltoAperto === 'function' ? ordineSubappaltoAperto(id) : null;
    if (o && ge('msal-perc')) {
      propostaSalDaAvanzamento(o).then(function(p) {
        const campo = ge('msal-perc');
        if (!p || !campo || ge('msal-avanzamento')) return;
        const prima = Number(o.percentuale_sal || 0);
        const div = document.createElement('div');
        div.id = 'msal-avanzamento';
        div.className = 'al2 i';
        div.style.cssText = 'font-size:12px;margin:6px 0';
        const testo = String(p.percentuale).replace('.', ',') + '%';
        div.innerHTML = '📐 Avanzamento dalle posizioni posate: <b>' + esc(testo) + '</b>' +
          (p.tutte ? '' : ' (solo le righe con una lavorazione collegata alle posizioni)') +
          (p.tutte && p.percentuale > prima ? ' <button type="button" class="btn sm" style="margin-left:6px" onclick="usaPropostaSal(' + p.percentuale + ')">Usa ' + esc(testo) + '</button>' : '');
        const f = campo.closest('.fr') || campo.parentNode;
        f.parentNode.insertBefore(div, f.nextSibling);
      }).catch(function(e) { console.warn('SAL proposto:', e); });
    }
    return esito;
  };
}

function usaPropostaSal(p) {
  const campo = ge('msal-perc');
  if (!campo) return;
  campo.value = String(p).replace('.', ',');
  if (typeof anteprimaSalSubappalto === 'function') anteprimaSalSubappalto();
}

// ── Fonti di «Cosa tocca a me» ───────────────────────────────────────────
if (typeof registraFonteToccaAMe === 'function') {
  const contaNonPagabili = async function(giro) {
    if (!(await verificaFattureFornitoriPagabiliDisponibili())) return null;
    const r = giro && giro.memo ? await giro.memo('fatture-fornitori-pagabili', leggiFattureFornitoriPagabili) : await leggiFattureFornitoriPagabili();
    if (!r || r.errore) return null;
    return r.righe.filter(function(x) { return x.stato === 'non_pagabile'; }).length;
  };
  registraFonteToccaAMe({
    id: 'fatture-fornitori-non-pagabili', ruoli: ['segreteria'], icona: '🧾', priorita: 45,
    titolo: 'Fatture dei fornitori non pagabili',
    vai: function() { vaiAFattureFornitori(); },
    conta: contaNonPagabili
  });
  registraFonteToccaAMe({
    id: 'fatture-fornitori-documenti', ruoli: ['commerciale'], icona: '🧾', priorita: 45,
    titolo: 'Fatture dei fornitori ferme per i documenti',
    vai: function() { vaiAFattureFornitori(); },
    conta: contaNonPagabili
  });
  // F23.3 (sql/375): aumenti sopra la tolleranza da decidere
  registraFonteToccaAMe({
    id: 'aumenti-fatture-fornitori-da-decidere', ruoli: ['titolare'], icona: '🧾', priorita: 40,
    titolo: 'Aumenti in fattura da decidere (non previsti nell\'ordine)',
    vai: function() { vaiAFattureFornitori(); },
    conta: async function(giro) {
      if (!(await verificaFattureFornitoriPagabiliDisponibili())) return null;
      if (typeof verificaAumentiFattureFornitoriDisponibili !== 'function' || !(await verificaAumentiFattureFornitoriDisponibili())) return null;
      const r = giro && giro.memo ? await giro.memo('fatture-fornitori-pagabili', leggiFattureFornitoriPagabili) : await leggiFattureFornitoriPagabili();
      if (!r || r.errore) return null;
      return r.righe.filter(function(x) { return x.aumento && x.aumento.esito === 'da_decidere'; }).length;
    }
  });
  registraFonteToccaAMe({
    id: 'acconti-fornitori-da-approvare', ruoli: ['titolare'], icona: '💶', priorita: 40,
    titolo: 'Acconti ai fornitori da approvare',
    vai: function() { apriAccontiDaApprovare(); },
    conta: async function() {
      if (!(await verificaFattureFornitoriPagabiliDisponibili())) return null;
      const r = await leggiAccontiFornitori(true);
      if (!r || r.errore) return null;
      return r.righe.length;
    }
  });
}
