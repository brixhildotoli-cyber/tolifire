// =====================================================================
// js/148-offerte-strutturate.js — F16.10: offerta del fornitore per
// posizione (testata e righe). Database: sql/241-offerte-fornitori-
// strutturate. Caricare dopo js/147 (e dopo js/73, 78, 79, 138, che
// avvolgono anche loro renderFornitoriPreventivo) e prima di js/19.
//
// VINCOLO DI ERIKA (piano del 03/12, F16.10 fermata il 13/11): il modo di
// oggi resta IDENTICO. Prezzo offerto, stato, tempi, PDF e «Usa nel
// preventivo cliente» del riquadro del fornitore (js/18b) non cambiano. Il
// dettaglio per posizione è un'AGGIUNTA facoltativa:
// - nel riquadro di ogni fornitore del preventivo, sotto il prezzo, la riga
//   «📋 Dettaglio per posizione» (revisione in vigore, posizioni, totale) con
//   il bottone che apre la finestra m-offerta-strutturata;
// - finestra: testata (numero e data dell'offerta, validità, prezzi per
//   posizione o a corpo, valuta e cambio, IVA, consegna, trasporto, imballo,
//   sponda, scarico, altre spese, minimo d'ordine, pagamento, acconto,
//   aumenti, totale del PDF, PDF dell'offerta) e righe P-01, P-02...
//   (richiesto e offerto, listino e sconto «50+10», netto, conforme e
//   differenza, documento); «💾 Salva» = revisione in vigore, «📑 Salva come
//   nuova revisione» = il fornitore ha mandato un'offerta nuova (la
//   precedente resta in archivio, si apre in sola lettura dal menu);
// - salvando, il database allinea il «Prezzo offerto» al totale (se > 0):
//   costo completo in euro IVA esclusa. I prezzi al cliente non cambiano.
// - «📚 Certificati del fornitore»: libreria per codice articolo (classe,
//   norma, scadenza, PDF preso dalle offerte del fornitore).
// Nessun obbligo nuovo: le mancanze sono avvisi gialli. Solo la riga «non
// conforme» senza differenza la rifiuta il database (vincolo del piano).
// Solo Acquisti (ruolo commerciale) e titolare. Senza sql/241 niente riga
// né finestra e nessuna richiesta alle tabelle nuove (una chiamata RPC 404
// per Acquisti e titolare). Per le task dopo (F16.12, F17.4, F17.5): le
// decisioni O1-O6 di Toli sono annotate in sql/241.
// =====================================================================

const OFF_STR = { attive: null, pf: null, allegati: [], certificati: [], revisioni: [], offerta: null, righe: [], posizioni: null, progettoId: null };
const UNITA_OFFERTA = ['pz', 'kg', 'lt', 'm2', 'ml', 'corpo', 'confezione'];
const TRASPORTO_OFFERTA = { non_indicato: 'Non indicato', incluso: 'Incluso', a_parte: 'A parte', franco_partenza: 'Franco partenza (a carico nostro)' };
const AUMENTO_OFFERTA = { nessuno: 'Nessuno', fisso: 'Importo fisso', percentuale: 'Percentuale', clausola_aperta: 'Clausola aperta (non quantificata)' };
const DOCUMENTO_OFFERTA = { '': '—', scheda_tecnica: 'Scheda tecnica', certificato: 'Certificato', dop: 'DoP', rapporto_classificazione: 'Rapporto di classificazione', altro: 'Altro' };

const puoOfferteStrutturate = function() { return ROLE === 'commerciale' || ROLE === 'titolare'; };

async function verificaOfferteStrutturateDisponibili() {
  if (!puoOfferteStrutturate()) return false;
  if (OFF_STR.attive !== null) return OFF_STR.attive;
  try {
    const { data, error } = await db.rpc('offerte_fornitori_strutturate_attive');
    OFF_STR.attive = !error && data === true;
  } catch (e) { OFF_STR.attive = false; }
  return OFF_STR.attive;
}

// "1.234,50" / "1234.5" / "45" -> numero; vuoto -> null; non numero -> NaN
function numeroOfferta(x) {
  if (x === null || x === undefined) return null;
  let t = String(x).trim().replace(/\s/g, '').replace(/€/g, '');
  if (t === '') return null;
  if (t.indexOf(',') >= 0 && t.indexOf('.') >= 0) t = t.replace(/\./g, '');
  t = t.replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return NaN;
  return Number(t);
}
// Sconto in catena come nel database: '50+10' -> 0,45; non valido -> null
function fattoreScontoOfferta(testo) {
  const t = String(testo || '').replace(/[\s%]/g, '').replace(/,/g, '.');
  if (t === '') return 1;
  if (!/^\d+(\.\d+)?(\+\d+(\.\d+)?)*$/.test(t)) return null;
  let f = 1;
  for (const p of t.split('+')) { const s = Number(p); if (s > 100) return null; f *= (1 - s / 100); }
  return f;
}
function nettoRigaOfferta(r) {
  if (r.prezzo_listino !== null && r.prezzo_listino !== undefined && !Number.isNaN(r.prezzo_listino) && !r.netto_diretto) {
    const f = fattoreScontoOfferta(r.sconto_testo);
    return f === null ? null : Math.round(r.prezzo_listino * f * 10000) / 10000;
  }
  return (r.prezzo_netto === null || Number.isNaN(r.prezzo_netto)) ? null : r.prezzo_netto;
}
function euroOfferta(n) { return n === null || n === undefined || n === '' || Number.isNaN(n) ? '—' : euro(n); }
function numeroCampoOfferta(n, dec) {
  if (n === null || n === undefined || n === '' || Number.isNaN(Number(n))) return '';
  let t = Number(n).toFixed(dec === undefined ? 2 : dec);
  if (t.indexOf('.') >= 0) t = t.replace(/0+$/, '').replace(/\.$/, '');
  return t.replace('.', ',');
}

// Riga nel riquadro di ogni fornitore del preventivo -----------------------
function htmlRigaOffertaStrutturata(pfId, prezzo, off, nRighe) {
  let testo;
  if (!off) {
    testo = 'Facoltativo: posizione per posizione, con trasporto, imballo e minimi. Se non serve, basta il prezzo offerto qui sopra.';
  } else {
    testo = 'Revisione ' + off.revisione + ' in vigore · ' + nRighe + (nRighe === 1 ? ' posizione' : ' posizioni') +
      (off.totale !== null && off.totale !== undefined ? ' · totale ' + euroOfferta(off.totale) : ' · senza prezzi');
  }
  const diverso = off && Number(off.totale) > 0 && prezzo !== null && prezzo !== undefined && Math.abs(Number(prezzo) - Number(off.totale)) > 0.005;
  return `
    <div data-off-str="${esc(pfId)}" style="margin:0 0 10px;padding:10px 12px;border:1px solid var(--bo);border-radius:8px">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">
        <div style="min-width:0;flex:1 1 220px">
          <div style="font-size:13px;font-weight:700">📋 Dettaglio per posizione</div>
          <div style="font-size:12px;color:var(--m);margin-top:2px">${esc(testo)}</div>
          ${diverso ? '<div style="font-size:12px;color:var(--a);margin-top:4px">⚠️ Il prezzo offerto (' + esc(euroOfferta(prezzo)) + ') è diverso dal totale del dettaglio (' + esc(euroOfferta(off.totale)) + '): controlla quale è giusto.</div>' : ''}
        </div>
        <button type="button" class="btn sm" onclick="apriOffertaStrutturata('${esc(pfId)}')">📋 Dettaglio per posizione</button>
      </div>
    </div>`;
}

if (typeof renderFornitoriPreventivo === 'function') {
  const renderFornitoriPreventivoSenzaDettaglio = renderFornitoriPreventivo;
  // eslint-disable-next-line no-global-assign
  renderFornitoriPreventivo = async function() {
    const esito = await renderFornitoriPreventivoSenzaDettaglio.apply(this, arguments);
    try {
      const box = ge('pvd-fornitori-content');
      if (!box || !currentPreventivoId || !puoOfferteStrutturate()) return esito;
      const campi = Array.from(box.querySelectorAll('input[id^="pvf-prezzo-"]'));
      if (!campi.length || !(await verificaOfferteStrutturateDisponibili())) return esito;
      const ids = campi.map(function(c) { return c.id.slice('pvf-prezzo-'.length); });
      const { data: pfs } = await db.from('preventivi_fornitori').select('id,prezzo_offerto').in('id', ids);
      const { data: offerte, error } = await db.from('preventivi_fornitori_offerte')
        .select('id,preventivo_fornitore_id,revisione,totale').in('preventivo_fornitore_id', ids).eq('stato', 'in_vigore');
      if (error) return esito;
      const conteggi = {};
      const idsOff = (offerte || []).map(function(o) { return o.id; });
      if (idsOff.length) {
        const { data: righe } = await db.from('preventivi_fornitori_offerta_righe').select('offerta_id').in('offerta_id', idsOff);
        (righe || []).forEach(function(r) { conteggi[r.offerta_id] = (conteggi[r.offerta_id] || 0) + 1; });
      }
      campi.forEach(function(c) {
        const id = c.id.slice('pvf-prezzo-'.length);
        if (box.querySelector('[data-off-str="' + id + '"]')) return;
        const riga = c.closest('.fr');
        if (!riga) return;
        const off = (offerte || []).find(function(o) { return o.preventivo_fornitore_id === id; }) || null;
        const pf = (pfs || []).find(function(p) { return p.id === id; }) || {};
        riga.insertAdjacentHTML('afterend', htmlRigaOffertaStrutturata(id, pf.prezzo_offerto, off, off ? (conteggi[off.id] || 0) : 0));
      });
    } catch (e) { console.warn('Dettaglio per posizione:', e); }
    return esito;
  };
}

// Finestra -----------------------------------------------------------------
async function apriOffertaStrutturata(pfId, offertaId) {
  if (!(await verificaOfferteStrutturateDisponibili())) { toast('Il dettaglio per posizione non è ancora attivo', 'err'); return; }
  const { data: pf, error } = await db.from('preventivi_fornitori')
    .select('id,preventivo_id,fornitore_id,prezzo_offerto,tipologia,fornitori(ragione_sociale)').eq('id', pfId).maybeSingle();
  if (error || !pf) { toast('Fornitore del preventivo non trovato' + (error ? ': ' + error.message : ''), 'err'); return; }
  const [revisioni, allegati, certificati, prev] = await Promise.all([
    db.from('preventivi_fornitori_offerte').select('*').eq('preventivo_fornitore_id', pfId).order('revisione', { ascending: false }),
    db.from('preventivi_fornitori_allegati').select('id,nome_file,storage_path,caricato_il').eq('preventivo_fornitore_id', pfId).order('caricato_il', { ascending: false }),
    db.from('fornitori_certificati').select('*').eq('fornitore_id', pf.fornitore_id).order('codice_articolo'),
    db.from('preventivi').select('progetto_tecnico_id').eq('id', pf.preventivo_id).maybeSingle()
  ]);
  if (revisioni.error) { toast('Dettaglio non disponibile: ' + revisioni.error.message, 'err'); return; }
  OFF_STR.pf = pf;
  OFF_STR.revisioni = revisioni.data || [];
  OFF_STR.allegati = allegati.data || [];
  OFF_STR.certificati = certificati.data || [];
  OFF_STR.progettoId = prev.data ? prev.data.progetto_tecnico_id : null;
  OFF_STR.offerta = (offertaId && OFF_STR.revisioni.find(function(o) { return o.id === offertaId; })) ||
    OFF_STR.revisioni.find(function(o) { return o.stato === 'in_vigore'; }) || null;
  OFF_STR.righe = [];
  if (OFF_STR.offerta) {
    const { data: righe, error: e2 } = await db.from('preventivi_fornitori_offerta_righe').select('*')
      .eq('offerta_id', OFF_STR.offerta.id).order('ordine');
    if (e2) { toast('Righe non disponibili: ' + e2.message, 'err'); return; }
    OFF_STR.righe = righe || [];
  }
  disegnaOffertaStrutturata();
  openM('m-offerta-strutturata');
}

function solaLetturaOfferta() { return !!(OFF_STR.offerta && OFF_STR.offerta.stato === 'sostituita'); }

function campoOff(id, etichetta, valore, attr) {
  return '<div class="f"><label for="' + id + '">' + etichetta + '</label><input id="' + id + '" value="' + esc(valore === null || valore === undefined ? '' : valore) + '" ' +
    (attr || 'type="text" inputmode="decimal"') + (solaLetturaOfferta() ? ' disabled' : '') + ' oninput="aggiornaTotaleOfferta()"></div>';
}
function menuOff(id, etichetta, valore, opzioni, attr) {
  return '<div class="f"><label for="' + id + '">' + etichetta + '</label><select id="' + id + '"' + (solaLetturaOfferta() ? ' disabled' : '') +
    ' onchange="aggiornaTotaleOfferta()" ' + (attr || '') + '>' + Object.keys(opzioni).map(function(k) {
      return '<option value="' + esc(k) + '"' + (String(valore === null || valore === undefined ? '' : valore) === k ? ' selected' : '') + '>' + esc(opzioni[k]) + '</option>';
    }).join('') + '</select></div>';
}
function siNoOff(v) { return v === true ? 'si' : (v === false ? 'no' : ''); }
function daSiNoOff(s) { return s === 'si' ? true : (s === 'no' ? false : null); }

function disegnaOffertaStrutturata() {
  let el = ge('m-offerta-strutturata');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-offerta-strutturata';
    document.body.appendChild(el);
  }
  const o = OFF_STR.offerta || {};
  const ro = solaLetturaOfferta();
  const nomeForn = (OFF_STR.pf.fornitori && OFF_STR.pf.fornitori.ragione_sociale) || 'Fornitore';
  const opzRev = OFF_STR.revisioni.map(function(r) {
    return '<option value="' + esc(r.id) + '"' + (r.id === o.id ? ' selected' : '') + '>Revisione ' + r.revisione +
      (r.stato === 'in_vigore' ? ' (in vigore)' : ' (archivio)') + (r.numero_offerta ? ' · ' + esc(r.numero_offerta) : '') + '</option>';
  }).join('');
  const opzAllegati = { '': '—' };
  OFF_STR.allegati.forEach(function(a) { opzAllegati[a.id] = a.nome_file; });
  el.innerHTML = '<div class="modal" style="max-width:920px">' +
    '<button class="x" onclick="closeM(\'m-offerta-strutturata\')">×</button>' +
    '<h3>📋 Dettaglio per posizione</h3>' +
    '<div style="font-size:13px;margin-bottom:8px"><b>' + esc(nomeForn) + '</b>' + (OFF_STR.pf.tipologia ? ' · ' + esc(OFF_STR.pf.tipologia) : '') +
      ' · prezzo offerto di oggi ' + esc(euroOfferta(OFF_STR.pf.prezzo_offerto)) + '</div>' +
    (OFF_STR.revisioni.length ? '<div class="f" style="max-width:360px"><label for="oft-revisione">Revisione</label><select id="oft-revisione" onchange="apriOffertaStrutturata(\'' + esc(OFF_STR.pf.id) + '\', this.value)">' + opzRev + '</select></div>' :
      '<div class="al2 i" style="font-size:12px">Facoltativo. Scrivi l\'offerta del fornitore posizione per posizione: salvando, il <b>Prezzo offerto</b> del riquadro diventa il totale qui sotto (merce + spese, IVA esclusa). Il prezzo al cliente non cambia.</div>') +
    (ro ? '<div class="al2 w" style="font-size:12px">Revisione ' + o.revisione + ' in <b>archivio</b>: sostituita' +
      (o.sostituita_il ? ' il ' + esc(new Date(o.sostituita_il).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })) : '') +
      (o.sostituita_da_nome ? ' da ' + esc(o.sostituita_da_nome) : '') + '. Si legge soltanto.</div>' : '') +
    (o.inserita_da_nome ? '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Inserita da ' + esc(o.inserita_da_nome) + ' il ' + esc(new Date(o.inserita_il).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })) + '</div>' : '') +

    '<div style="font-size:14px;font-weight:700;margin:10px 0 4px">🧾 Offerta</div>' +
    '<div class="fr fr3">' +
      campoOff('oft-numero', 'Numero offerta', o.numero_offerta, 'type="text" maxlength="100"') +
      campoOff('oft-data', 'Data offerta', o.data_offerta, 'type="date"') +
      campoOff('oft-validita', 'Valida fino al', o.validita_fino, 'type="date"') +
    '</div>' +
    '<label style="display:flex;gap:8px;align-items:center;font-size:12px;margin-bottom:8px"><input type="checkbox" id="oft-validita-presunta"' + (o.validita_presunta ? ' checked' : '') + (ro ? ' disabled' : '') + '> Validità presunta (il fornitore non la scrive)</label>' +
    '<div class="fr fr3">' +
      menuOff('oft-tipo-prezzo', 'Prezzi', o.tipo_prezzo || 'per_posizione', { per_posizione: 'Per posizione', a_corpo: 'A corpo (un solo importo)' }) +
      campoOff('oft-a-corpo', 'Importo a corpo', numeroCampoOfferta(o.importo_a_corpo)) +
      campoOff('oft-pdf-totale', 'Totale scritto nel PDF', numeroCampoOfferta(o.totale_dichiarato_pdf)) +
    '</div>' +
    '<div class="fr fr3">' +
      campoOff('oft-valuta', 'Valuta', o.valuta || 'EUR', 'type="text" maxlength="3" style="text-transform:uppercase"') +
      campoOff('oft-cambio', 'Cambio (€ per 1 unità)', numeroCampoOfferta(o.cambio, 6)) +
      campoOff('oft-cambio-data', 'Data del cambio', o.cambio_data, 'type="date"') +
    '</div>' +
    '<div class="fr fr3">' +
      menuOff('oft-iva', 'Prezzi', o.prezzi_iva ? 'si' : 'no', { no: 'IVA esclusa', si: 'IVA inclusa' }) +
      campoOff('oft-aliquota', 'Aliquota IVA %', numeroCampoOfferta(o.aliquota_iva)) +
      campoOff('oft-consegna', 'Consegna (settimane)', numeroCampoOfferta(o.consegna_settimane, 1)) +
    '</div>' +
    '<div class="fr fr3">' +
      menuOff('oft-agosto', 'Chiusura di agosto', siNoOff(o.chiusura_agosto), { '': 'Non indicata', si: 'Sì', no: 'No' }) +
      menuOff('oft-trasporto', 'Trasporto', o.trasporto_tipo || 'non_indicato', TRASPORTO_OFFERTA) +
      campoOff('oft-trasporto-importo', 'Trasporto (€)', numeroCampoOfferta(o.trasporto_importo)) +
    '</div>' +
    '<div class="fr fr3">' +
      campoOff('oft-imballo', 'Imballo (€)', numeroCampoOfferta(o.imballo_importo)) +
      campoOff('oft-sponda', 'Sponda idraulica (€)', numeroCampoOfferta(o.sponda_importo)) +
      menuOff('oft-scarico', 'Scarico', siNoOff(o.scarico_incluso), { '': 'Non indicato', si: 'Incluso', no: 'A parte' }) +
    '</div>' +
    '<div class="fr fr3">' +
      campoOff('oft-scarico-importo', 'Scarico (€)', numeroCampoOfferta(o.scarico_importo)) +
      campoOff('oft-altre', 'Altre spese (€)', numeroCampoOfferta(o.altre_spese_importo)) +
      campoOff('oft-altre-desc', 'Quali altre spese', o.altre_spese_descrizione, 'type="text" maxlength="300"') +
    '</div>' +
    '<div class="fr fr3">' +
      campoOff('oft-minimo', 'Minimo d\'ordine (€)', numeroCampoOfferta(o.minimo_ordine_importo)) +
      campoOff('oft-pagamento', 'Pagamento', o.pagamento, 'type="text" maxlength="300" placeholder="Es. bonifico 60 gg d.f."') +
      campoOff('oft-acconto', 'Acconto %', numeroCampoOfferta(o.acconto_percentuale)) +
    '</div>' +
    '<div class="fr fr3">' +
      menuOff('oft-aumento', 'Aumenti di prezzo', o.aumento_tipo || 'nessuno', AUMENTO_OFFERTA) +
      campoOff('oft-aumento-valore', 'Aumento (€ o %)', numeroCampoOfferta(o.aumento_valore, 4)) +
      menuOff('oft-allegato', 'PDF dell\'offerta', o.allegato_id || '', opzAllegati) +
    '</div>' +
    campoOff('oft-note', 'Note', o.note, 'type="text" maxlength="2000"') +

    '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;margin:14px 0 4px">' +
      '<div style="font-size:14px;font-weight:700">📍 Posizioni</div>' +
      (ro ? '' : '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
        (OFF_STR.progettoId ? '<button type="button" class="btn sm" onclick="prendiPosizioniProgettoOfferta()">📍 Posizioni del progetto</button>' : '') +
        '<button type="button" class="btn sm" onclick="aggiungiRigaOfferta()">➕ Aggiungi posizione</button></div>') +
    '</div>' +
    '<div id="ofs-righe"></div>' +
    '<div id="ofs-totale" style="margin-top:10px"></div>' +
    '<div id="ofs-avvisi"></div>' +
    '<div id="ofs-certificati">' + htmlCertificatiFornitore() + '</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:12px">' +
      '<button class="btn" onclick="closeM(\'m-offerta-strutturata\')">' + (ro ? 'Chiudi' : 'Annulla') + '</button>' +
      (ro ? '' : (OFF_STR.offerta ? '<button class="btn" id="ofs-nuova" onclick="salvaOffertaStrutturata(true)">📑 Salva come nuova revisione</button>' : '') +
        '<button class="btn p" id="ofs-salva" onclick="salvaOffertaStrutturata(false)">💾 Salva</button>') +
    '</div></div>';
  disegnaRigheOfferta();
}

function htmlRigaOfferta(r, i) {
  const ro = solaLetturaOfferta();
  const dis = ro ? ' disabled' : '';
  const ins = function(campo, etichetta, valore, attr) {
    return '<div class="f" style="margin-bottom:6px"><label for="ofr-' + campo + '-' + i + '">' + etichetta + '</label><input id="ofr-' + campo + '-' + i + '" value="' +
      esc(valore === null || valore === undefined ? '' : valore) + '" ' + (attr || 'type="text" inputmode="decimal"') + dis + ' oninput="aggiornaTotaleOfferta()"></div>';
  };
  const sel = function(campo, etichetta, valore, opzioni) {
    return '<div class="f" style="margin-bottom:6px"><label for="ofr-' + campo + '-' + i + '">' + etichetta + '</label><select id="ofr-' + campo + '-' + i + '"' + dis + ' onchange="aggiornaTotaleOfferta()">' +
      Object.keys(opzioni).map(function(k) { return '<option value="' + esc(k) + '"' + (String(valore === null || valore === undefined ? '' : valore) === k ? ' selected' : '') + '>' + esc(opzioni[k]) + '</option>'; }).join('') + '</select></div>';
  };
  const unita = { '': '—' }; UNITA_OFFERTA.forEach(function(u) { unita[u] = u; });
  const documenti = { '': '—' };
  OFF_STR.allegati.forEach(function(a) { documenti['a:' + a.id] = '📄 ' + a.nome_file; });
  OFF_STR.certificati.forEach(function(c) { documenti['c:' + c.id] = '📚 ' + c.codice_articolo + (c.classe ? ' · ' + c.classe : ''); });
  const docVal = r.documento_allegato_id ? 'a:' + r.documento_allegato_id : (r.documento_certificato_id ? 'c:' + r.documento_certificato_id : '');
  const nettoDiretto = r.prezzo_listino === null || r.prezzo_listino === undefined || r.netto_diretto;
  return '<div class="card" data-riga-offerta="' + i + '" style="margin-top:8px;padding:10px 12px">' +
    '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:6px">' +
      '<b>' + esc(r.codice_posizione || 'Posizione') + '</b>' +
      (ro ? '' : '<button type="button" class="btn sm" style="color:var(--r)" onclick="togliRigaOfferta(' + i + ')">🗑 Togli</button>') +
    '</div>' +
    '<div class="fr fr3">' +
      ins('codice', 'Posizione *', r.codice_posizione, 'type="text" maxlength="20" placeholder="P-01"') +
      ins('rich-desc', 'Richiesto', r.richiesta_descrizione, 'type="text" maxlength="500"') +
      ins('rich-q', 'Q.tà richiesta', numeroCampoOfferta(r.richiesta_quantita, 3)) +
    '</div>' +
    '<div class="fr fr3">' +
      ins('prodotto', 'Prodotto offerto', r.prodotto, 'type="text" maxlength="500"') +
      ins('codart', 'Codice articolo', r.codice_articolo, 'type="text" maxlength="100"') +
      ins('q', 'Quantità offerta', numeroCampoOfferta(r.quantita, 3)) +
    '</div>' +
    '<div class="fr fr3">' +
      sel('unita', 'Unità', r.unita || '', unita) +
      ins('listino', 'Prezzo di listino', numeroCampoOfferta(r.prezzo_listino, 4)) +
      ins('sconto', 'Sconto', r.sconto_testo, 'type="text" maxlength="50" placeholder="50+10"') +
    '</div>' +
    '<div class="fr fr3">' +
      ins('netto', 'Netto unitario' + (nettoDiretto ? '' : ' (calcolato)'), numeroCampoOfferta(nettoDiretto ? r.prezzo_netto : nettoRigaOfferta(r), 4)) +
      sel('conforme', 'Conforme', siNoOff(r.conforme), { '': 'Da verificare', si: 'Sì', no: 'No' }) +
      ins('differenza', 'Differenza (se non conforme)', r.differenza, 'type="text" maxlength="1000"') +
    '</div>' +
    '<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px;margin-bottom:4px">' +
      '<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="ofr-quotata-' + i + '"' + (r.quotata === false ? '' : ' checked') + dis + ' onchange="aggiornaTotaleOfferta()"> Quotata</label>' +
      '<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="ofr-inpiu-' + i + '"' + (r.in_piu ? ' checked' : '') + dis + '> In più (non richiesto)</label>' +
      '<span id="ofr-importo-' + i + '" style="color:var(--m)"></span>' +
    '</div>' +
    '<details style="margin-top:4px"><summary style="font-size:12px;cursor:pointer">Altri dati della posizione</summary>' +
      '<div class="fr fr3" style="margin-top:6px">' +
        ins('rich-unita', 'Unità richiesta', r.richiesta_unita, 'type="text" maxlength="20"') +
        ins('rich-classe', 'Classe richiesta', r.richiesta_classe, 'type="text" maxlength="100" placeholder="Es. EI 120"') +
        ins('classe', 'Classe dichiarata', r.classe_dichiarata, 'type="text" maxlength="100"') +
      '</div>' +
      '<div class="fr fr3">' +
        ins('confezione', 'Confezione', r.confezione, 'type="text" maxlength="100" placeholder="Es. scatola da 12"') +
        ins('fattore', 'Pezzi per confezione', numeroCampoOfferta(r.fattore_conversione, 4)) +
        ins('consegna', 'Consegna (settimane)', numeroCampoOfferta(r.consegna_settimane, 1)) +
      '</div>' +
      '<div class="fr fr3">' +
        sel('posa', 'Posa compresa', siNoOff(r.posa_coperta), { '': 'Non indicato', si: 'Sì', no: 'No' }) +
        sel('doc-tipo', 'Documento', r.documento_tipo || '', DOCUMENTO_OFFERTA) +
        sel('doc', 'File del documento', docVal, documenti) +
      '</div>' +
      ins('componenti', 'Componenti compresi', r.componenti_compresi, 'type="text" maxlength="1000"') +
      ins('note', 'Note', r.note, 'type="text" maxlength="1000"') +
    '</details>' +
  '</div>';
}

function disegnaRigheOfferta() {
  const box = ge('ofs-righe');
  if (!box) return;
  box.innerHTML = OFF_STR.righe.length ? OFF_STR.righe.map(htmlRigaOfferta).join('') :
    '<div class="empty" style="font-size:12px">Nessuna posizione. ' + (solaLetturaOfferta() ? '' : 'Premi <b>➕ Aggiungi posizione</b>' + (OFF_STR.progettoId ? ' o <b>📍 Posizioni del progetto</b>' : '') + '.') + '</div>';
  aggiornaTotaleOfferta();
}

// legge dalla finestra una riga (stessi nomi delle colonne di sql/241)
function leggiRigaOfferta(i) {
  const val = function(c) { const x = ge('ofr-' + c + '-' + i); return x ? x.value.trim() : ''; };
  const prima = OFF_STR.righe[i] || {};
  const listino = numeroOfferta(val('listino'));
  const doc = val('doc');
  const r = {
    id: prima.id || null,
    posizione_id: prima.posizione_id || null,
    codice_posizione: val('codice').toUpperCase(),
    richiesta_descrizione: val('rich-desc') || null,
    richiesta_quantita: numeroOfferta(val('rich-q')),
    richiesta_unita: val('rich-unita') || null,
    richiesta_classe: val('rich-classe') || null,
    quotata: !!(ge('ofr-quotata-' + i) && ge('ofr-quotata-' + i).checked),
    prodotto: val('prodotto') || null,
    codice_articolo: val('codart') || null,
    quantita: numeroOfferta(val('q')),
    unita: val('unita') || null,
    confezione: val('confezione') || null,
    fattore_conversione: numeroOfferta(val('fattore')),
    prezzo_listino: listino,
    sconto_testo: val('sconto') || null,
    netto_diretto: listino === null,
    prezzo_netto: listino === null ? numeroOfferta(val('netto')) : null,
    classe_dichiarata: val('classe') || null,
    documento_tipo: val('doc-tipo') || null,
    documento_allegato_id: doc.indexOf('a:') === 0 ? doc.slice(2) : null,
    documento_certificato_id: doc.indexOf('c:') === 0 ? doc.slice(2) : null,
    posa_coperta: daSiNoOff(val('posa')),
    conforme: daSiNoOff(val('conforme')),
    differenza: val('differenza') || null,
    componenti_compresi: val('componenti') || null,
    consegna_settimane: numeroOfferta(val('consegna')),
    in_piu: !!(ge('ofr-inpiu-' + i) && ge('ofr-inpiu-' + i).checked),
    note: val('note') || null,
    fasce: Array.isArray(prima.fasce) ? prima.fasce : []
  };
  return r;
}
function leggiRigheOfferta() {
  if (!ge('ofs-righe')) return OFF_STR.righe;
  return OFF_STR.righe.map(function(_, i) { return leggiRigaOfferta(i); });
}
function leggiTestataOfferta() {
  const val = function(id) { const x = ge(id); return x ? x.value.trim() : ''; };
  return {
    numero_offerta: val('oft-numero') || null,
    data_offerta: val('oft-data') || null,
    validita_fino: val('oft-validita') || null,
    validita_presunta: !!(ge('oft-validita-presunta') && ge('oft-validita-presunta').checked),
    tipo_prezzo: val('oft-tipo-prezzo') || 'per_posizione',
    importo_a_corpo: numeroOfferta(val('oft-a-corpo')),
    totale_dichiarato_pdf: numeroOfferta(val('oft-pdf-totale')),
    valuta: (val('oft-valuta') || 'EUR').toUpperCase(),
    cambio: numeroOfferta(val('oft-cambio')),
    cambio_data: val('oft-cambio-data') || null,
    prezzi_iva: val('oft-iva') === 'si',
    aliquota_iva: numeroOfferta(val('oft-aliquota')),
    consegna_settimane: numeroOfferta(val('oft-consegna')),
    chiusura_agosto: daSiNoOff(val('oft-agosto')),
    trasporto_tipo: val('oft-trasporto') || 'non_indicato',
    trasporto_importo: numeroOfferta(val('oft-trasporto-importo')),
    imballo_importo: numeroOfferta(val('oft-imballo')),
    sponda_importo: numeroOfferta(val('oft-sponda')),
    scarico_incluso: daSiNoOff(val('oft-scarico')),
    scarico_importo: numeroOfferta(val('oft-scarico-importo')),
    altre_spese_importo: numeroOfferta(val('oft-altre')),
    altre_spese_descrizione: val('oft-altre-desc') || null,
    minimo_ordine_importo: numeroOfferta(val('oft-minimo')),
    pagamento: val('oft-pagamento') || null,
    acconto_percentuale: numeroOfferta(val('oft-acconto')),
    aumento_tipo: val('oft-aumento') || 'nessuno',
    aumento_valore: numeroOfferta(val('oft-aumento-valore')),
    allegato_id: val('oft-allegato') || null,
    metodo: 'manuale',
    note: val('oft-note') || null
  };
}

// Totale come lo calcola il database (sql/241) + avvisi (mai blocchi)
function calcolaTotaleOfferta(t, righe) {
  let merce = null;
  if (t.tipo_prezzo === 'a_corpo') merce = t.importo_a_corpo;
  else righe.forEach(function(r) {
    const n = nettoRigaOfferta(r);
    if (r.quotata && n !== null && r.quantita !== null && !Number.isNaN(r.quantita)) merce = (merce || 0) + Math.round(n * r.quantita * 100) / 100;
  });
  const num = function(x) { return x === null || x === undefined || Number.isNaN(x) ? 0 : x; };
  const spese = (t.trasporto_tipo === 'a_parte' || t.trasporto_tipo === 'franco_partenza' ? num(t.trasporto_importo) : 0) +
    num(t.imballo_importo) + num(t.sponda_importo) + (t.scarico_incluso !== true ? num(t.scarico_importo) : 0) + num(t.altre_spese_importo);
  if (merce === null && spese === 0) return { merce: null, spese: 0, totale: null };
  let tot = num(merce) + spese;
  if (t.prezzi_iva && t.aliquota_iva) tot = tot / (1 + t.aliquota_iva / 100);
  if (t.valuta !== 'EUR') tot = t.cambio ? tot * t.cambio : null;
  return { merce: merce, spese: spese, totale: tot === null ? null : Math.round(tot * 100) / 100 };
}

function avvisiOfferta(t, righe, calc) {
  const a = [];
  if (!t.validita_fino && !t.validita_presunta) a.push('Validità dell\'offerta non scritta.');
  if (t.trasporto_tipo === 'non_indicato') a.push('Trasporto non indicato: chiedi al fornitore se è incluso.');
  if ((t.trasporto_tipo === 'a_parte' || t.trasporto_tipo === 'franco_partenza') && t.trasporto_importo === null) a.push('Trasporto a parte senza importo: il totale non lo comprende.');
  if (t.scarico_incluso === false && t.scarico_importo === null) a.push('Scarico a parte senza importo.');
  if (t.valuta !== 'EUR' && !t.cambio) a.push('Valuta ' + t.valuta + ': scrivi il cambio, se no l\'offerta non si salva.');
  if (t.prezzi_iva && t.aliquota_iva === null) a.push('Prezzi IVA inclusa: scrivi l\'aliquota, se no l\'offerta non si salva.');
  if (t.tipo_prezzo === 'a_corpo' && t.importo_a_corpo === null) a.push('Prezzo a corpo senza importo.');
  if (t.aumento_tipo === 'clausola_aperta') a.push('Clausola di aumento aperta: il prezzo può cambiare.');
  if (t.minimo_ordine_importo !== null && calc.merce !== null && calc.merce < t.minimo_ordine_importo) a.push('Sotto il minimo d\'ordine (' + euroOfferta(t.minimo_ordine_importo) + ').');
  if (t.totale_dichiarato_pdf !== null && calc.merce !== null) {
    const lordo = calc.merce + calc.spese;
    if (Math.abs(lordo - t.totale_dichiarato_pdf) > 0.01 && Math.abs(calc.merce - t.totale_dichiarato_pdf) > 0.01) {
      a.push('Il totale scritto nel PDF (' + euroOfferta(t.totale_dichiarato_pdf) + ') non torna con le righe (' + euroOfferta(calc.merce) + ' + spese ' + euroOfferta(calc.spese) + '): ricontrolla i numeri.');
    }
  }
  const nonValidi = [];
  righe.forEach(function(r) {
    const cod = r.codice_posizione || 'senza codice';
    ['quantita', 'prezzo_listino', 'prezzo_netto', 'richiesta_quantita', 'fattore_conversione', 'consegna_settimane'].forEach(function(c) { if (Number.isNaN(r[c])) nonValidi.push(cod); });
    if (r.sconto_testo && fattoreScontoOfferta(r.sconto_testo) === null) a.push(cod + ': sconto «' + r.sconto_testo + '» non valido (es. 50+10).');
    if (r.quotata && t.tipo_prezzo !== 'a_corpo' && nettoRigaOfferta(r) === null) a.push(cod + ': senza prezzo.');
    if (r.quotata && r.quantita === null) a.push(cod + ': quantità offerta non scritta.');
    if (r.richiesta_quantita !== null && r.quantita !== null && r.unita && r.richiesta_unita && r.unita !== r.richiesta_unita) a.push(cod + ': unità diversa dalla richiesta (' + r.richiesta_unita + ' / ' + r.unita + ').');
  });
  if (nonValidi.length) a.push('Numeri non validi in: ' + Array.from(new Set(nonValidi)).join(', ') + '.');
  const codici = righe.map(function(r) { return r.codice_posizione; }).filter(Boolean);
  const doppi = codici.filter(function(c, i) { return codici.indexOf(c) !== i; });
  if (doppi.length) a.push('Posizioni scritte due volte: ' + Array.from(new Set(doppi)).join(', ') + ' (va bene se sono pezzi diversi della stessa posizione).');
  return a;
}

function aggiornaTotaleOfferta() {
  if (!ge('ofs-totale')) return;
  const t = leggiTestataOfferta();
  const righe = leggiRigheOfferta();
  righe.forEach(function(r, i) {
    const n = nettoRigaOfferta(r);
    const span = ge('ofr-importo-' + i);
    const campoNetto = ge('ofr-netto-' + i);
    if (campoNetto) {
      const calcolato = r.prezzo_listino !== null && !Number.isNaN(r.prezzo_listino);
      campoNetto.readOnly = calcolato;
      if (calcolato && document.activeElement !== campoNetto) campoNetto.value = n === null ? '' : numeroCampoOfferta(n, 4);
    }
    if (span) span.textContent = r.quotata && n !== null && r.quantita !== null && !Number.isNaN(r.quantita)
      ? 'Importo: ' + euroOfferta(Math.round(n * r.quantita * 100) / 100) : (r.quotata ? '' : 'Non quotata');
  });
  const calc = calcolaTotaleOfferta(t, righe);
  ge('ofs-totale').innerHTML = '<div class="al2 i" style="font-size:13px;margin-bottom:8px">Merce ' + esc(euroOfferta(calc.merce)) + ' + spese ' + esc(euroOfferta(calc.spese)) +
    (t.prezzi_iva ? ', senza IVA' : '') + (t.valuta !== 'EUR' ? ', in euro' : '') + ' = <b>Totale ' + esc(euroOfferta(calc.totale)) + '</b>' +
    (calc.totale ? '<div style="font-size:12px;margin-top:2px">Salvando, il prezzo offerto del fornitore diventa ' + esc(euroOfferta(calc.totale)) + '.</div>' : '') + '</div>';
  const av = solaLetturaOfferta() ? [] : avvisiOfferta(t, righe, calc);
  ge('ofs-avvisi').innerHTML = av.length ? '<div class="al2 w" style="font-size:12px">Da controllare (non blocca il salvataggio):<ul style="margin:4px 0 0 18px;padding:0">' +
    av.map(function(x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '';
}

function prossimoCodiceOfferta() {
  let max = 0;
  leggiRigheOfferta().forEach(function(r) { const m = /^P-(\d+)$/.exec(r.codice_posizione || ''); if (m) max = Math.max(max, Number(m[1])); });
  const n = max + 1;
  return 'P-' + (n < 10 ? '0' + n : n);
}
function aggiungiRigaOfferta() {
  const codice = prossimoCodiceOfferta();
  OFF_STR.righe = leggiRigheOfferta();
  OFF_STR.righe.push({ codice_posizione: codice, quotata: true, fasce: [] });
  disegnaRigheOfferta();
  const campo = ge('ofr-rich-desc-' + (OFF_STR.righe.length - 1));
  if (campo) campo.focus();
}
function togliRigaOfferta(i) {
  OFF_STR.righe = leggiRigheOfferta();
  const r = OFF_STR.righe[i];
  if (r && (r.prodotto || r.prezzo_listino !== null || r.prezzo_netto !== null) && !confirm('Togliere la posizione ' + (r.codice_posizione || '') + '?')) return;
  OFF_STR.righe.splice(i, 1);
  disegnaRigheOfferta();
}
async function prendiPosizioniProgettoOfferta() {
  if (!OFF_STR.progettoId) return;
  const { data, error } = await db.from('progetti_tecnici_posizioni').select('id,codice,ubicazione,quantita,tolta')
    .eq('progetto_tecnico_id', OFF_STR.progettoId).order('numero');
  if (error) { toast('Posizioni del progetto non disponibili: ' + error.message, 'err'); return; }
  OFF_STR.righe = leggiRigheOfferta();
  const presenti = OFF_STR.righe.map(function(r) { return r.codice_posizione; });
  let n = 0;
  (data || []).filter(function(p) { return !p.tolta && presenti.indexOf(p.codice) < 0; }).forEach(function(p) {
    OFF_STR.righe.push({ codice_posizione: p.codice, posizione_id: p.id, richiesta_descrizione: p.ubicazione || null, richiesta_quantita: p.quantita, quotata: true, fasce: [] });
    n++;
  });
  disegnaRigheOfferta();
  toast(n ? n + ' posizioni aggiunte: togli quelle che il fornitore non quota' : 'Nessuna posizione nuova nel progetto', 'ok');
}

async function salvaOffertaStrutturata(nuovaRevisione) {
  if (solaLetturaOfferta()) return;
  const t = leggiTestataOfferta();
  const righe = leggiRigheOfferta();
  for (let i = 0; i < righe.length; i++) {
    const r = righe[i];
    if (!r.codice_posizione) { toast('Riga ' + (i + 1) + ': scrivi il codice della posizione (es. P-01)', 'err'); const c = ge('ofr-codice-' + i); if (c) c.focus(); return; }
    if (r.conforme === false && !r.differenza) { toast(r.codice_posizione + ': non conforme, scrivi qual è la differenza', 'err'); const c = ge('ofr-differenza-' + i); if (c) c.focus(); return; }
    if (r.sconto_testo && fattoreScontoOfferta(r.sconto_testo) === null) { toast(r.codice_posizione + ': sconto non valido (es. 50+10)', 'err'); return; }
    for (const c of ['quantita', 'prezzo_listino', 'prezzo_netto', 'richiesta_quantita', 'fattore_conversione', 'consegna_settimane']) {
      if (Number.isNaN(r[c])) { toast(r.codice_posizione + ': c\'è un numero non valido', 'err'); return; }
    }
  }
  for (const k of Object.keys(t)) { if (Number.isNaN(t[k])) { toast('Offerta: c\'è un numero non valido', 'err'); return; } }
  if (nuovaRevisione && !confirm('Salvare come NUOVA revisione? La revisione ' + (OFF_STR.offerta ? OFF_STR.offerta.revisione : '') + ' passa in archivio (si legge ancora, non si modifica più).')) return;
  const bottoni = ['ofs-salva', 'ofs-nuova'].map(ge).filter(Boolean);
  bottoni.forEach(function(b) { b.disabled = true; });
  const invio = righe.map(function(r) { const x = Object.assign({}, r); if (nuovaRevisione) delete x.id; return x; });
  const { data: id, error } = await db.rpc('salva_offerta_fornitore', {
    p_preventivo_fornitore: OFF_STR.pf.id, p_nuova_revisione: !!nuovaRevisione, p_testata: t, p_righe: invio
  });
  bottoni.forEach(function(b) { b.disabled = false; });
  if (error) { toast('Dettaglio non salvato: ' + error.message, 'err'); return; }
  const pfId = OFF_STR.pf.id;
  await apriOffertaStrutturata(pfId, id);
  const o = OFF_STR.offerta || {};
  toast('Dettaglio salvato (revisione ' + (o.revisione || '') + ')' + (Number(o.totale) > 0 ? ': prezzo offerto ' + euroOfferta(o.totale) : ''), 'ok');
  if (typeof renderFornitoriPreventivo === 'function' && ge('pvd-fornitori-content')) renderFornitoriPreventivo();
}

// Libreria dei certificati del fornitore -----------------------------------
function htmlCertificatiFornitore() {
  const oggi = typeof dataLocaleISO === 'function' ? dataLocaleISO() : new Date().toISOString().slice(0, 10);
  const pdf = OFF_STR.allegati.map(function(a) { return '<option value="' + esc(a.id) + '">' + esc(a.nome_file) + '</option>'; }).join('');
  return '<details style="margin-top:12px"><summary style="font-size:14px;font-weight:700;cursor:pointer">📚 Certificati del fornitore (' + OFF_STR.certificati.length + ')</summary>' +
    '<div style="font-size:12px;color:var(--m);margin:4px 0 6px">Libreria per codice articolo: si sceglie nelle posizioni come «File del documento».</div>' +
    (OFF_STR.certificati.length ? OFF_STR.certificati.map(function(c) {
      const scaduto = c.scadenza && c.scadenza < oggi;
      return '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;font-size:12px;padding:5px 0;border-bottom:1px solid var(--bo)">' +
        '<span style="overflow-wrap:anywhere"><b>' + esc(c.codice_articolo) + '</b>' + (c.classe ? ' · ' + esc(c.classe) : '') + (c.norma ? ' · ' + esc(c.norma) : '') +
        (c.scadenza ? ' · <span style="color:' + (scaduto ? 'var(--r)' : 'inherit') + '">scade il ' + esc(fd(c.scadenza)) + (scaduto ? ' (scaduto)' : '') + '</span>' : '') + '</span>' +
        '<span style="display:flex;gap:6px">' + (c.storage_path ? '<button type="button" class="btn sm" onclick="apriAllegatoPreventivoFornitore(\'' + esc(c.storage_path) + '\')">Apri</button>' : '') +
        '<button type="button" class="btn sm" style="color:var(--r)" onclick="togliCertificatoFornitore(\'' + esc(c.id) + '\')">🗑</button></span></div>';
    }).join('') : '<div style="font-size:12px;color:var(--m)">Nessun certificato.</div>') +
    '<div class="fr fr3" style="margin-top:8px">' +
      '<div class="f"><label for="ofc-codice">Codice articolo</label><input id="ofc-codice" type="text" maxlength="100"></div>' +
      '<div class="f"><label for="ofc-classe">Classe</label><input id="ofc-classe" type="text" maxlength="100" placeholder="Es. EI 120"></div>' +
      '<div class="f"><label for="ofc-norma">Norma</label><input id="ofc-norma" type="text" maxlength="200" placeholder="Es. EN 1634-1"></div>' +
    '</div>' +
    '<div class="fr">' +
      '<div class="f"><label for="ofc-scadenza">Scadenza</label><input id="ofc-scadenza" type="date"></div>' +
      '<div class="f"><label for="ofc-pdf">PDF (dalle offerte di questo fornitore)</label><select id="ofc-pdf"><option value="">—</option>' + pdf + '</select></div>' +
    '</div>' +
    '<button type="button" class="btn sm" onclick="aggiungiCertificatoFornitore()">➕ Aggiungi alla libreria</button>' +
  '</details>';
}
async function aggiungiCertificatoFornitore() {
  const codice = (v('ofc-codice') || '').trim();
  if (!codice) { toast('Scrivi il codice articolo', 'err'); return; }
  const pdf = OFF_STR.allegati.find(function(a) { return a.id === v('ofc-pdf'); });
  const { error } = await db.from('fornitori_certificati').insert({
    fornitore_id: OFF_STR.pf.fornitore_id, codice_articolo: codice,
    classe: (v('ofc-classe') || '').trim() || null, norma: (v('ofc-norma') || '').trim() || null,
    scadenza: v('ofc-scadenza') || null, nome_file: pdf ? pdf.nome_file : null, storage_path: pdf ? pdf.storage_path : null
  });
  if (error) { toast('Certificato non salvato: ' + error.message, 'err'); return; }
  toast('Certificato aggiunto alla libreria', 'ok');
  await ricaricaCertificatiOfferta();
}
async function togliCertificatoFornitore(id) {
  if (!confirm('Togliere questo certificato dalla libreria del fornitore?')) return;
  const { error } = await db.from('fornitori_certificati').delete().eq('id', id);
  if (error) { toast('Certificato non tolto: ' + error.message, 'err'); return; }
  await ricaricaCertificatiOfferta();
}
async function ricaricaCertificatiOfferta() {
  OFF_STR.righe = leggiRigheOfferta();
  const { data } = await db.from('fornitori_certificati').select('*').eq('fornitore_id', OFF_STR.pf.fornitore_id).order('codice_articolo');
  OFF_STR.certificati = data || [];
  const box = ge('ofs-certificati');
  if (box) { box.innerHTML = htmlCertificatiFornitore(); const det = box.querySelector('details'); if (det) det.open = true; }
  disegnaRigheOfferta();
}
