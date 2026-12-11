// =====================================================================
// js/152-offerte-fornitori-rapide.js — F16.12: inserimento rapido
// dell'offerta del fornitore (griglia per posizione P-xx, incolla da Excel,
// libreria dei certificati). Database: le tabelle di sql/241 (F16.10),
// NESSUN SQL NUOVO. Caricare dopo js/148 (che avvolge
// renderFornitoriPreventivo e mette la riga «📋 Dettaglio per posizione»)
// e prima di js/19.
//
// Cosa fa:
// - nella riga «📋 Dettaglio per posizione» di ogni fornitore del preventivo
//   (scheda Fornitori) il bottone «📥 Inserisci offerta», che apre la
//   finestra m-offerta-fornitore (creata da js, campi ofv-...; il piano
//   diceva "ofr-", ma ofr- lo usano già le righe di js/148);
// - griglia con le posizioni P-xx della richiesta al fornitore (F16.9, js/73:
//   schede spuntate e loro posizioni), o le righe della revisione in vigore
//   se c'è già; per ogni posizione listino + sconto oppure netto, prodotto e
//   codice, quantità / unità / confezione, classe da menu (predefinito
//   «come richiesto»), documento (PDF dell'offerta, libreria dei certificati,
//   «Documento mancante»; «⤵ Stesso documento a...»), conforme sì/no con la
//   differenza, spunte dei componenti richiesti (uno non spuntato = conforme
//   no con la differenza scritta in automatico);
// - «Stesso sconto a tutte», «Conforme a tutte», «📋 Incolla da Excel»
//   (codice, descrizione, quantità, listino, sconto; numeri con la virgola;
//   prima colonna P-xx facoltativa);
// - libreria: «📚 In libreria» mette il documento della posizione nella
//   libreria del fornitore (fornitori_certificati) per quel codice; in
//   un'altra offerta dello stesso fornitore lo stesso codice lo ripropone.
// - PDF dell'offerta (anche caricato da qui, con il caricamento di js/18b) e
//   totale scritto nel PDF: oltre 1 € di differenza con il totale calcolato
//   non si salva senza correggere o scrivere il motivo (va nelle note
//   dell'offerta, riga «Differenza col PDF: ...»);
// - dopo il salvataggio «Risposta ricevuta» (spunta), con il controllo di
//   F16.11 (mancaPerRispostaRicevuta di js/18b; il database ricontrolla).
// REGOLA DI ERIKA: quello che il piano chiama obbligatorio (D2: prezzo,
// quantità/unità, classe, documento, consegna, validità, trasporto, PDF) è
// solo un AVVISO giallo; bloccano solo il «non conforme» senza differenza
// (vincolo del database) e il totale diverso dal PDF senza motivo.
// O1: classe e «conforme» scritti qui sono SOLO DATI letti dall'offerta: la
// conformità la decidono la libreria articoli e i controlli di F17.6-F17.10.
// «Documento mancante» si salva nelle note della riga («Documento
// mancante.» in testa): documento_tipo di sql/241 non ha quel valore.
// Solo Acquisti (commerciale) e titolare; senza sql/241 la riga di js/148 non
// c'è e quindi neanche il bottone (nessuna richiesta in più).
// =====================================================================

const OFV = { pf: null, allegati: [], certificati: [], offerta: null, righe: [], posizioni: {}, schede: [], testata: null, incollata: false, statoPf: null };
const OFV_CLASSI = ['EI 30', 'EI 60', 'EI 90', 'EI 120', 'EI 180', 'REI 30', 'REI 60', 'REI 90', 'REI 120', 'REI 180', 'E 30', 'E 60', 'E 120', 'EW 60'];
const OFV_COME_RICHIESTO = '__come__';
const OFV_NON_SERVE = 'non applicabile';
const OFV_DOC_MANCANTE = 'Documento mancante.';
const OFV_NOTA_PDF = 'Differenza col PDF: ';
// componenti che le schede di rilievo chiedono con un "sì" (oltre ai campi
// sì/no "per posizione" del catalogo lavorazioni)
const OFV_COMPONENTI_SCHEDA = { maniglione: 'Maniglione antipanico', chiudiporta: 'Chiudiporta', elettromagnete: 'Elettromagnete', selettore: 'Selettore di chiusura', oblo: 'Oblò', serratura: 'Serratura' };

// Bottone nella riga «📋 Dettaglio per posizione» (js/148) -----------------
if (typeof renderFornitoriPreventivo === 'function') {
  const renderFornitoriPreventivoSenzaInserimento = renderFornitoriPreventivo;
  // eslint-disable-next-line no-global-assign
  renderFornitoriPreventivo = async function() {
    const esito = await renderFornitoriPreventivoSenzaInserimento.apply(this, arguments);
    try {
      const box = ge('pvd-fornitori-content');
      if (!box || typeof puoOfferteStrutturate !== 'function' || !puoOfferteStrutturate()) return esito;
      box.querySelectorAll('[data-off-str]').forEach(function(riga) {
        const id = riga.getAttribute('data-off-str');
        if (riga.querySelector('[data-ofv]')) return;
        const bottone = riga.querySelector('button');
        if (!bottone) return;
        bottone.insertAdjacentHTML('afterend', '<button type="button" class="btn sm p" data-ofv="' + esc(id) + '" onclick="apriOffertaRapida(\'' + esc(id) + '\')">📥 Inserisci offerta</button>');
        bottone.parentNode.style.display = 'flex';
        bottone.parentNode.style.gap = '6px';
        bottone.parentNode.style.flexWrap = 'wrap';
      });
    } catch (e) { console.warn('Inserisci offerta:', e); }
    return esito;
  };
}

// Richiesta al fornitore: posizioni, classe e componenti richiesti ----------
function testoClasseRichiestaOfv(x) {
  if (x === null || x === undefined || x === '') return '';
  const t = String(x).trim();
  if (t === 'classe_superiore') return 'Classe superiore / da definire';
  if (/^[a-z]+_\d+$/i.test(t)) return t.replace('_', ' ').toUpperCase();
  return t;
}
function classeRichiestaOfv(pos, scheda) {
  const d = (pos && pos.dati) || {};
  const s = (scheda && scheda.dati) || {};
  return testoClasseRichiestaOfv(d.classe || d.rei || d.classe_resistenza || s.classe || s.rei || s.classe_resistenza || '');
}
function componentiRichiestiOfv(pos, scheda) {
  const d = (pos && pos.dati) || {};
  const s = (scheda && scheda.dati) || {};
  const out = [];
  const si = function(x) { return x === true || x === 'si'; };
  if (scheda && typeof campiCatalogoPosizione === 'function') {
    campiCatalogoPosizione(scheda.famiglia).forEach(function(c) { if (c.tipo === 'si_no' && si(d[c.codice])) out.push(c.etichetta || c.codice); });
  }
  Object.keys(OFV_COMPONENTI_SCHEDA).forEach(function(k) {
    const nome = OFV_COMPONENTI_SCHEDA[k];
    if ((si(d[k]) || si(s[k])) && out.indexOf(nome) < 0) out.push(nome);
  });
  return out;
}
function rigaDaPosizioneOfv(pos, scheda, schede) {
  const titolo = scheda && typeof titoloSchedaRilievo === 'function' ? titoloSchedaRilievo(scheda, schede) : (scheda ? scheda.famiglia : '');
  const misure = typeof testoMisurePosizione === 'function' ? testoMisurePosizione(pos) : '';
  const desc = [titolo, pos.ubicazione, misure].filter(Boolean).join(' · ').slice(0, 500);
  const q = Number(pos.quantita);
  return {
    codice_posizione: String(pos.codice || ('P-' + String(pos.numero).padStart(2, '0'))).toUpperCase(),
    posizione_id: pos.id, richiesta_descrizione: desc || null,
    richiesta_quantita: Number.isFinite(q) ? q : null, richiesta_unita: 'pz',
    richiesta_classe: classeRichiestaOfv(pos, scheda) || null,
    quantita: Number.isFinite(q) ? q : null, unita: 'pz', quotata: true, fasce: []
  };
}
async function leggiRichiestaOfv(pfId) {
  OFV.posizioni = {};
  OFV.schede = [];
  if (typeof RQ_SEZIONI === 'undefined' || typeof posizioniRichiestaFornitore !== 'function') return [];
  if (typeof leggiSchedeRichiestaFornitore === 'function') await leggiSchedeRichiestaFornitore(); // schede del preventivo aperto
  const tutte = RQ_SEZIONI.schede || [];
  if (!tutte.length) return [];
  OFV.schede = tutte;
  const posizioni = await posizioniRichiestaFornitore(RQ_SEZIONI.progetto, tutte);
  posizioni.forEach(function(p) { OFV.posizioni[p.id] = { pos: p, scheda: tutte.find(function(s) { return s.id === p.scheda_id; }) || null }; });
  const spuntate = typeof schedeRichiestaFornitore === 'function' ? schedeRichiestaFornitore(pfId, tutte) : tutte;
  const ids = spuntate.map(function(s) { return s.id; });
  return posizioni.filter(function(p) { return ids.indexOf(p.scheda_id) >= 0; })
    .map(function(p) { return rigaDaPosizioneOfv(p, OFV.posizioni[p.id].scheda, tutte); });
}
function componentiRigaOfv(r) {
  const x = r && r.posizione_id ? OFV.posizioni[r.posizione_id] : null;
  return x ? componentiRichiestiOfv(x.pos, x.scheda) : [];
}

// Finestra -----------------------------------------------------------------
async function apriOffertaRapida(pfId) {
  if (typeof verificaOfferteStrutturateDisponibili !== 'function' || !(await verificaOfferteStrutturateDisponibili())) { toast('L\'inserimento dell\'offerta non è ancora attivo', 'err'); return; }
  const { data: pf, error } = await db.from('preventivi_fornitori')
    .select('id,preventivo_id,fornitore_id,stato,prezzo_offerto,tipologia,fornitori(ragione_sociale)').eq('id', pfId).maybeSingle();
  if (error || !pf) { toast('Fornitore del preventivo non trovato' + (error ? ': ' + error.message : ''), 'err'); return; }
  const [off, allegati, certificati] = await Promise.all([
    db.from('preventivi_fornitori_offerte').select('*').eq('preventivo_fornitore_id', pfId).eq('stato', 'in_vigore').maybeSingle(),
    db.from('preventivi_fornitori_allegati').select('id,nome_file,storage_path,caricato_il').eq('preventivo_fornitore_id', pfId).order('caricato_il', { ascending: false }),
    db.from('fornitori_certificati').select('*').eq('fornitore_id', pf.fornitore_id).order('caricato_il', { ascending: false })
  ]);
  if (off.error) { toast('Offerta non disponibile: ' + off.error.message, 'err'); return; }
  OFV.pf = pf;
  OFV.statoPf = pf.stato;
  OFV.allegati = allegati.data || [];
  OFV.certificati = certificati.data || [];
  OFV.offerta = off.data || null;
  OFV.testata = null;
  OFV.incollata = false;
  let righe = [];
  if (OFV.offerta) {
    const { data, error: e2 } = await db.from('preventivi_fornitori_offerta_righe').select('*').eq('offerta_id', OFV.offerta.id).order('ordine');
    if (e2) { toast('Righe non disponibili: ' + e2.message, 'err'); return; }
    righe = data || [];
  }
  const daRichiesta = await leggiRichiestaOfv(pfId);
  if (!righe.length) righe = daRichiesta;
  if (!righe.length) righe = [{ codice_posizione: 'P-01', quotata: true, unita: 'pz', fasce: [] }];
  OFV.righe = righe;
  OFV.righe.forEach(function(r) { proponiDaLibreriaOfv(r); });
  disegnaOffertaRapida();
  openM('m-offerta-fornitore');
}

function testataInizialeOfv() {
  const o = OFV.offerta || {};
  const note = String(o.note || '');
  const righe = note.split('\n');
  const nota = righe.find(function(x) { return x.indexOf(OFV_NOTA_PDF) === 0; });
  return Object.assign({}, o, {
    note_libere: righe.filter(function(x) { return x.indexOf(OFV_NOTA_PDF) !== 0; }).join('\n').trim(),
    nota_pdf: nota ? nota.slice(OFV_NOTA_PDF.length) : ''
  });
}

function disegnaOffertaRapida() {
  let el = ge('m-offerta-fornitore');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-offerta-fornitore';
    document.body.appendChild(el);
  }
  const t = OFV.testata || testataInizialeOfv();
  const nomeForn = (OFV.pf.fornitori && OFV.pf.fornitori.ragione_sociale) || 'Fornitore';
  const opz = function(valori, scelto) {
    return Object.keys(valori).map(function(k) { return '<option value="' + esc(k) + '"' + (String(scelto === null || scelto === undefined ? '' : scelto) === k ? ' selected' : '') + '>' + esc(valori[k]) + '</option>'; }).join('');
  };
  const pdf = { '': '— scegli il PDF —' };
  OFV.allegati.forEach(function(a) { pdf[a.id] = a.nome_file; });
  const campo = function(id, etichetta, valore, attr) {
    return '<div class="f"><label for="' + id + '">' + etichetta + '</label><input id="' + id + '" value="' + esc(valore === null || valore === undefined ? '' : valore) + '" ' + (attr || 'type="text" inputmode="decimal"') + ' oninput="aggiornaOffertaRapida()"></div>';
  };
  const statoAperto = ['da_contattare', 'richiesta_inviata'].indexOf(OFV.statoPf) >= 0;
  el.innerHTML = '<div class="modal ofv-modal">' +
    '<button class="x" onclick="closeM(\'m-offerta-fornitore\')">×</button>' +
    '<h3>📥 Inserisci offerta</h3>' +
    '<div style="font-size:13px;margin-bottom:6px"><b>' + esc(nomeForn) + '</b>' + (OFV.pf.tipologia ? ' · ' + esc(OFV.pf.tipologia) : '') +
      (OFV.offerta ? ' · revisione ' + OFV.offerta.revisione + ' in vigore' : ' · prima offerta') + '</div>' +
    '<div class="al2 i" style="font-size:12px">Scrivi i numeri come sono nell\'offerta del fornitore. Classe e «conforme» sono quello che dichiara il fornitore: la scelta la fanno poi i controlli del gestionale. Gli avvisi gialli non bloccano.</div>' +
    '<div style="font-size:14px;font-weight:700;margin:10px 0 4px">🧾 Offerta</div>' +
    '<div class="fr fr3">' +
      campo('ofv-numero', 'Numero offerta', t.numero_offerta, 'type="text" maxlength="100"') +
      campo('ofv-data', 'Data offerta', t.data_offerta, 'type="date"') +
      campo('ofv-validita', 'Valida fino al', t.validita_fino, 'type="date"') +
    '</div>' +
    '<label style="display:flex;gap:8px;align-items:center;font-size:12px;margin-bottom:8px"><input type="checkbox" style="width:auto" id="ofv-validita-presunta"' + (t.validita_presunta ? ' checked' : '') + ' onchange="aggiornaOffertaRapida()"> Validità presunta (il fornitore non la scrive)</label>' +
    '<div class="fr fr3">' +
      campo('ofv-consegna', 'Consegna (settimane)', numeroCampoOfferta(t.consegna_settimane, 1)) +
      '<div class="f"><label for="ofv-trasporto">Trasporto</label><select id="ofv-trasporto" onchange="aggiornaOffertaRapida()">' + opz(TRASPORTO_OFFERTA, t.trasporto_tipo || 'non_indicato') + '</select></div>' +
      campo('ofv-trasporto-importo', 'Trasporto (€)', numeroCampoOfferta(t.trasporto_importo)) +
    '</div>' +
    '<div class="fr fr3">' +
      '<div class="f"><label for="ofv-pdf">PDF dell\'offerta</label><select id="ofv-pdf" onchange="aggiornaOffertaRapida()">' + opz(pdf, t.allegato_id || (OFV.allegati[0] ? OFV.allegati[0].id : '')) + '</select></div>' +
      '<div class="f"><label for="ofv-pdf-file">Carica il PDF</label><input type="file" id="ofv-pdf-file" accept="application/pdf,.pdf" onchange="caricaPdfOffertaRapida()"></div>' +
      campo('ofv-pdf-totale', 'Totale scritto nel PDF (€)', numeroCampoOfferta(t.totale_dichiarato_pdf)) +
    '</div>' +
    '<div class="f" id="ofv-nota-pdf-box"><label for="ofv-nota-pdf">Perché il totale è diverso dal PDF</label><input id="ofv-nota-pdf" type="text" maxlength="500" value="' + esc(t.nota_pdf || '') + '" placeholder="Es. nel PDF c\'è anche il trasporto con IVA" oninput="aggiornaOffertaRapida()"></div>' +
    campo('ofv-note', 'Note', t.note_libere, 'type="text" maxlength="1400"') +
    (OFV.offerta && (OFV.offerta.prezzi_iva || OFV.offerta.valuta !== 'EUR' || OFV.offerta.imballo_importo || OFV.offerta.tipo_prezzo === 'a_corpo') ?
      '<div style="font-size:12px;color:var(--m);margin-bottom:6px">IVA, valuta, imballo, sponda, scarico e prezzo a corpo restano come scritti in <b>📋 Dettaglio per posizione</b>.</div>' : '') +

    '<div class="ofv-barra">' +
      '<div style="font-size:14px;font-weight:700">📍 Posizioni</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<button type="button" class="btn sm" onclick="apriIncollaOffertaRapida()">📋 Incolla da Excel</button>' +
        '<button type="button" class="btn sm" onclick="stessoScontoOffertaRapida()">Stesso sconto a tutte</button>' +
        '<button type="button" class="btn sm" onclick="conformeATutteOffertaRapida()">Conforme a tutte</button>' +
        '<button type="button" class="btn sm" onclick="aggiungiRigaOffertaRapida()">➕ Posizione</button>' +
      '</div>' +
    '</div>' +
    '<div id="ofv-incolla" style="display:none;margin:6px 0 10px">' +
      '<div style="font-size:12px;color:var(--m);margin-bottom:4px">Copia da Excel le colonne <b>codice, descrizione, quantità, listino, sconto</b> (in quest\'ordine; prima colonna P-01... facoltativa) e incolla qui. Numeri con la virgola, sconto anche «70%» o «50+10».' + (typeof rigaModuloPerIncolla === 'function' ? ' Dal <b>modulo di risposta</b> compilato dal fornitore copia le righe intere del foglio «Posizioni» (anche la colonna P-xx) o del foglio «Voci in più».' : '') + '</div>' +
      '<textarea id="ofv-incolla-testo" rows="5" style="width:100%;font-family:monospace;font-size:12px"></textarea>' +
      '<div style="display:flex;gap:6px;margin-top:6px"><button type="button" class="btn sm p" onclick="incollaExcelOffertaRapida()">Inserisci nella griglia</button><button type="button" class="btn sm" onclick="apriIncollaOffertaRapida(false)">Chiudi</button></div>' +
    '</div>' +
    '<div id="ofv-griglia"></div>' +
    '<div id="ofv-totale" style="margin-top:10px"></div>' +
    '<div id="ofv-avvisi"></div>' +
    (statoAperto ? '<label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-top:8px"><input type="checkbox" style="width:auto" id="ofv-risposta" checked> Dopo il salvataggio segna «Risposta ricevuta»</label>' : '') +
    '<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:12px">' +
      '<button class="btn" onclick="closeM(\'m-offerta-fornitore\')">Annulla</button>' +
      (OFV.offerta ? '<button class="btn" id="ofv-nuova" onclick="salvaOffertaRapida(true)">📑 Salva come nuova revisione</button>' : '') +
      '<button class="btn p" id="ofv-salva" onclick="salvaOffertaRapida(false)">💾 Salva offerta</button>' +
    '</div></div>';
  disegnaGrigliaOffertaRapida();
}

function docValoreOfv(r) {
  if (r._doc_mancante) return 'mancante';
  if (r.documento_allegato_id) return 'a:' + r.documento_allegato_id;
  if (r.documento_certificato_id) return 'c:' + r.documento_certificato_id;
  return '';
}
function classeValoreOfv(r) {
  const c = r.classe_dichiarata;
  if (c === null || c === undefined || c === '') return OFV_COME_RICHIESTO;
  if (r.richiesta_classe && c === r.richiesta_classe) return OFV_COME_RICHIESTO;
  if (c === OFV_NON_SERVE) return OFV_NON_SERVE;
  return OFV_CLASSI.indexOf(c) >= 0 ? c : 'altra';
}
function preparaRigaOfv(r) {
  // «Documento mancante» sta in testa alle note della riga
  if (r._preparata) return r;
  const note = String(r.note || '');
  if (note.indexOf(OFV_DOC_MANCANTE) === 0) { r._doc_mancante = true; r.note = note.slice(OFV_DOC_MANCANTE.length).trim() || null; }
  r._preparata = true;
  return r;
}

function htmlRigaOffertaRapida(r, i) {
  preparaRigaOfv(r);
  const ins = function(campo, valore, attr, etichetta) {
    return '<input id="ofv-' + campo + '-' + i + '" aria-label="' + esc(etichetta) + '" value="' + esc(valore === null || valore === undefined ? '' : valore) + '" ' + (attr || 'type="text" inputmode="decimal"') + ' oninput="aggiornaOffertaRapida()">';
  };
  const unita = { '': '—' }; UNITA_OFFERTA.forEach(function(u) { unita[u] = u; });
  const opz = function(valori, scelto) {
    return Object.keys(valori).map(function(k) { return '<option value="' + esc(k) + '"' + (String(scelto === null || scelto === undefined ? '' : scelto) === k ? ' selected' : '') + '>' + esc(valori[k]) + '</option>'; }).join('');
  };
  const classi = {}; classi[OFV_COME_RICHIESTO] = 'Come richiesto' + (r.richiesta_classe ? ' (' + r.richiesta_classe + ')' : '');
  OFV_CLASSI.forEach(function(c) { classi[c] = c; });
  classi[OFV_NON_SERVE] = 'Non serve (senza classe)';
  classi.altra = 'Altra…';
  const cv = classeValoreOfv(r);
  const doc = { '': '— scegli —', mancante: '⚠️ Documento mancante' };
  OFV.allegati.forEach(function(a) { doc['a:' + a.id] = '📄 ' + a.nome_file; });
  OFV.certificati.forEach(function(c) { doc['c:' + c.id] = '📚 ' + c.codice_articolo + (c.classe ? ' · ' + c.classe : '') + (c.nome_file ? ' · ' + c.nome_file : ''); });
  const dv = docValoreOfv(r);
  const tipoDoc = Object.assign({}, DOCUMENTO_OFFERTA); tipoDoc[''] = 'Tipo —';
  const comp = componentiRigaOfv(r);
  const compresi = String(r.componenti_compresi || '').split(';').map(function(x) { return x.trim(); }).filter(Boolean);
  const listinoVuoto = r.prezzo_listino === null || r.prezzo_listino === undefined || r.netto_diretto;
  return '<tr data-ofv-riga="' + i + '">' +
    '<td data-l="Posizione"><b>' + esc(r.codice_posizione || '') + '</b>' +
      '<input type="hidden" id="ofv-codice-' + i + '" value="' + esc(r.codice_posizione || '') + '"></td>' +
    '<td data-l="Richiesto" class="ofv-richiesto">' + esc(r.richiesta_descrizione || '—') +
      (r.richiesta_quantita !== null && r.richiesta_quantita !== undefined ? '<br><span style="color:var(--m)">' + esc(numeroCampoOfferta(r.richiesta_quantita, 3)) + ' ' + esc(r.richiesta_unita || '') + '</span>' : '') +
      (r.richiesta_classe ? '<br><span style="color:var(--m)">' + esc(r.richiesta_classe) + '</span>' : '') + '</td>' +
    '<td data-l="Prodotto e codice">' + ins('prodotto', r.prodotto, 'type="text" maxlength="500" placeholder="Prodotto"', 'Prodotto') +
      '<input id="ofv-codart-' + i + '" aria-label="Codice articolo" value="' + esc(r.codice_articolo || '') + '" type="text" maxlength="100" placeholder="Codice" onchange="codiceCambiatoOffertaRapida(' + i + ')" oninput="aggiornaOffertaRapida()"></td>' +
    '<td data-l="Quantità e unità" class="ofv-classe"><div class="ofv-due">' + ins('q', numeroCampoOfferta(r.quantita, 3), null, 'Quantità') +
      '<select id="ofv-unita-' + i + '" aria-label="Unità" onchange="aggiornaOffertaRapida()">' + opz(unita, r.unita || '') + '</select></div>' +
      ins('confezione', r.confezione, 'type="text" maxlength="100" placeholder="Confezione"', 'Confezione') + '</td>' +
    '<td data-l="Listino e sconto"><div class="ofv-due">' + ins('listino', numeroCampoOfferta(r.prezzo_listino, 4), 'type="text" inputmode="decimal" placeholder="Listino"', 'Listino') +
      ins('sconto', r.sconto_testo, 'type="text" maxlength="50" placeholder="Sconto"', 'Sconto') + '</div></td>' +
    '<td data-l="Netto">' + ins('netto', numeroCampoOfferta(listinoVuoto ? r.prezzo_netto : nettoRigaOfferta(r), 4), 'type="text" inputmode="decimal" placeholder="Netto"', 'Netto unitario') +
      '<div id="ofv-importo-' + i + '" class="ofv-importo"></div></td>' +
    '<td data-l="Classe" class="ofv-classe"><select id="ofv-classe-' + i + '" aria-label="Classe" onchange="classeCambiataOffertaRapida(' + i + ')">' + opz(classi, cv) + '</select>' +
      '<input id="ofv-classe-altra-' + i + '" aria-label="Altra classe" type="text" maxlength="100" placeholder="Es. EI 45" value="' + esc(cv === 'altra' ? r.classe_dichiarata : '') + '"' + (cv === 'altra' ? '' : ' style="display:none"') + ' oninput="aggiornaOffertaRapida()"></td>' +
    '<td data-l="Documento" class="ofv-documento"><select id="ofv-doc-' + i + '" aria-label="Documento" onchange="documentoCambiatoOffertaRapida(' + i + ')">' + opz(doc, dv) + '</select>' +
      '<div class="ofv-due"><select id="ofv-doc-tipo-' + i + '" aria-label="Tipo di documento" onchange="aggiornaOffertaRapida()">' + opz(tipoDoc, r.documento_tipo || '') + '</select>' +
      '<button type="button" class="btn sm" title="Stesso documento ad altre posizioni" onclick="stessoDocumentoOffertaRapida(' + i + ')">⤵</button>' +
      '<button type="button" class="btn sm" title="Metti nella libreria del fornitore" onclick="mettiInLibreriaOffertaRapida(' + i + ')">📚</button></div>' +
      '<div id="ofv-doc-nota-' + i + '" class="ofv-importo">' + (r._da_libreria ? '📚 dalla libreria (stesso codice)' : '') + '</div></td>' +
    '<td data-l="Conforme" class="ofv-classe"><select id="ofv-conforme-' + i + '" aria-label="Conforme" onchange="aggiornaOffertaRapida()">' + opz({ '': 'Da verificare', si: 'Sì', no: 'No' }, siNoOff(r.conforme)) + '</select>' +
      '<input id="ofv-differenza-' + i + '" aria-label="Differenza" type="text" maxlength="1000" placeholder="Differenza (se No)" value="' + esc(r.differenza || '') + '" oninput="aggiornaOffertaRapida()"></td>' +
    '<td data-l="Componenti">' + (comp.length ? comp.map(function(c, k) {
      return '<label class="ofv-comp"><input type="checkbox" style="width:auto" id="ofv-comp-' + i + '-' + k + '" data-nome="' + esc(c) + '"' + (compresi.indexOf(c) >= 0 ? ' checked' : '') + ' onchange="componenteCambiatoOffertaRapida(' + i + ')"> ' + esc(c) + '</label>';
    }).join('') : '<span style="color:var(--m)">—</span>') + '</td>' +
    '<td data-l=""><button type="button" class="btn sm" style="color:var(--r)" title="Togli la posizione" onclick="togliRigaOffertaRapida(' + i + ')">🗑</button></td>' +
  '</tr>';
}

function disegnaGrigliaOffertaRapida() {
  const box = ge('ofv-griglia');
  if (!box) return;
  box.innerHTML = '<div class="ofv-scorri"><table class="ofv-griglia"><thead><tr>' +
    ['Pos.', 'Richiesto', 'Prodotto e codice', 'Q.tà e unità', 'Listino e sconto', 'Netto', 'Classe', 'Documento', 'Conforme', 'Componenti', ''].map(function(x) { return '<th>' + esc(x) + '</th>'; }).join('') +
    '</tr></thead><tbody>' + OFV.righe.map(htmlRigaOffertaRapida).join('') + '</tbody></table></div>';
  aggiornaOffertaRapida();
}

// Lettura della finestra (nomi delle colonne di sql/241) -------------------
function leggiRigaOffertaRapida(i) {
  const val = function(c) { const x = ge('ofv-' + c + '-' + i); return x ? x.value.trim() : ''; };
  const prima = OFV.righe[i] || {};
  const listino = numeroOfferta(val('listino'));
  const doc = val('doc');
  const cv = val('classe');
  let classe;
  if (cv === OFV_COME_RICHIESTO) classe = prima.richiesta_classe || null;
  else if (cv === 'altra') classe = val('classe-altra') || null;
  else classe = cv || null;
  const comp = componentiRigaOfv(prima);
  const spuntati = comp.filter(function(c, k) { const x = ge('ofv-comp-' + i + '-' + k); return x && x.checked; });
  const altri = String(prima.componenti_compresi || '').split(';').map(function(x) { return x.trim(); }).filter(function(x) { return x && comp.indexOf(x) < 0; });
  const compresi = spuntati.concat(altri);
  return Object.assign({}, prima, {
    codice_posizione: val('codice').toUpperCase() || prima.codice_posizione,
    prodotto: val('prodotto') || null,
    codice_articolo: val('codart') || null,
    quantita: numeroOfferta(val('q')),
    unita: val('unita') || null,
    confezione: val('confezione') || null,
    prezzo_listino: listino,
    sconto_testo: val('sconto') ? val('sconto').replace(/%/g, '').replace(/\s/g, '') : null,
    netto_diretto: listino === null,
    prezzo_netto: listino === null ? numeroOfferta(val('netto')) : null,
    classe_dichiarata: classe,
    _doc_mancante: doc === 'mancante',
    documento_allegato_id: doc.indexOf('a:') === 0 ? doc.slice(2) : null,
    documento_certificato_id: doc.indexOf('c:') === 0 ? doc.slice(2) : null,
    documento_tipo: doc && doc !== 'mancante' ? (val('doc-tipo') || null) : null,
    conforme: daSiNoOff(val('conforme')),
    differenza: val('differenza') || null,
    componenti_compresi: compresi.length ? compresi.join('; ') : null,
    _preparata: true
  });
}
function leggiRigheOffertaRapida() {
  if (!ge('ofv-griglia')) return OFV.righe;
  return OFV.righe.map(function(_, i) { return leggiRigaOffertaRapida(i); });
}
function leggiTestataOffertaRapida() {
  const val = function(id) { const x = ge(id); return x ? x.value.trim() : ''; };
  return {
    numero_offerta: val('ofv-numero') || null,
    data_offerta: val('ofv-data') || null,
    validita_fino: val('ofv-validita') || null,
    validita_presunta: !!(ge('ofv-validita-presunta') && ge('ofv-validita-presunta').checked),
    consegna_settimane: numeroOfferta(val('ofv-consegna')),
    trasporto_tipo: val('ofv-trasporto') || 'non_indicato',
    trasporto_importo: numeroOfferta(val('ofv-trasporto-importo')),
    allegato_id: val('ofv-pdf') || null,
    totale_dichiarato_pdf: numeroOfferta(val('ofv-pdf-totale')),
    nota_pdf: val('ofv-nota-pdf'),
    note_libere: val('ofv-note')
  };
}
// testata completa per la RPC: quella in vigore + i campi di questa finestra
function testataPerSalvareOfv(t) {
  const base = Object.assign({ tipo_prezzo: 'per_posizione', valuta: 'EUR', prezzi_iva: false, aumento_tipo: 'nessuno' }, OFV.offerta || {});
  const note = [t.note_libere, t.nota_pdf ? OFV_NOTA_PDF + t.nota_pdf : ''].filter(Boolean).join('\n') || null;
  const metodo = OFV.incollata ? 'incollata' : (base.metodo || 'manuale');
  const out = Object.assign({}, base, {
    numero_offerta: t.numero_offerta, data_offerta: t.data_offerta, validita_fino: t.validita_fino, validita_presunta: t.validita_presunta,
    consegna_settimane: t.consegna_settimane, trasporto_tipo: t.trasporto_tipo, trasporto_importo: t.trasporto_importo,
    allegato_id: t.allegato_id, totale_dichiarato_pdf: t.totale_dichiarato_pdf, note: note, metodo: metodo
  });
  ['id', 'preventivo_fornitore_id', 'revisione', 'stato', 'totale', 'totale_merce', 'totale_spese', 'inserita_da', 'inserita_da_nome', 'inserita_il',
    'sostituita_da', 'sostituita_da_nome', 'sostituita_il', 'aggiornata_il'].forEach(function(k) { delete out[k]; });
  return out;
}
function rigaPerSalvareOfv(r, nuovaRevisione) {
  const x = Object.assign({}, r);
  if (x._doc_mancante) x.note = OFV_DOC_MANCANTE + (x.note ? ' ' + x.note : '');
  Object.keys(x).forEach(function(k) { if (k.charAt(0) === '_') delete x[k]; });
  ['offerta_id', 'ordine', 'importo_riga', 'creata_il', 'aggiornata_il'].forEach(function(k) { delete x[k]; });
  if (nuovaRevisione) delete x.id;
  if (!Array.isArray(x.fasce)) x.fasce = [];
  if (x.quotata === undefined || x.quotata === null) x.quotata = true;
  return x;
}

// Totale e avvisi ------------------------------------------------------------
function differenzaPdfOfv(t, calc) {
  if (t.totale_dichiarato_pdf === null || Number.isNaN(t.totale_dichiarato_pdf) || calc.merce === null) return null;
  const candidati = [calc.merce + calc.spese, calc.merce];
  if (calc.totale !== null) candidati.push(calc.totale);
  return Math.min.apply(null, candidati.map(function(x) { return Math.abs(x - t.totale_dichiarato_pdf); }));
}
function avvisiOffertaRapida(t, righe, calc) {
  const a = [];
  if (!t.allegato_id) a.push('PDF dell\'offerta non scelto: caricalo o sceglilo qui sopra.');
  if (t.consegna_settimane === null) a.push('Consegna (settimane) non scritta.');
  if (!t.validita_fino && !t.validita_presunta) a.push('Validità dell\'offerta non scritta (o spunta «presunta»).');
  if (t.trasporto_tipo === 'non_indicato') a.push('Trasporto non indicato: chiedi al fornitore se è incluso.');
  if ((t.trasporto_tipo === 'a_parte' || t.trasporto_tipo === 'franco_partenza') && t.trasporto_importo === null) a.push('Trasporto a parte senza importo: il totale non lo comprende.');
  if (t.totale_dichiarato_pdf === null) a.push('Totale scritto nel PDF non inserito: serve per controllare i numeri.');
  const prezzoACorpo = OFV.offerta && OFV.offerta.tipo_prezzo === 'a_corpo';
  const senzaPrezzo = [], senzaQ = [], senzaDoc = [], senzaClasse = [];
  righe.forEach(function(r) {
    const cod = r.codice_posizione || '?';
    if (r.quotata === false) return;
    if (!prezzoACorpo && nettoRigaOfferta(r) === null) senzaPrezzo.push(cod);
    if (r.quantita === null || !r.unita) senzaQ.push(cod);
    if (!r.documento_allegato_id && !r.documento_certificato_id && !r._doc_mancante) senzaDoc.push(cod);
    if (!r.classe_dichiarata && r.richiesta_classe) senzaClasse.push(cod);
    if (r.sconto_testo && fattoreScontoOfferta(r.sconto_testo) === null) a.push(cod + ': sconto «' + r.sconto_testo + '» non valido (es. 70 o 50+10).');
  });
  if (senzaPrezzo.length) a.push('Senza prezzo: ' + senzaPrezzo.join(', ') + '.');
  if (senzaQ.length) a.push('Senza quantità o unità: ' + senzaQ.join(', ') + '.');
  if (senzaClasse.length) a.push('Senza classe: ' + senzaClasse.join(', ') + '.');
  if (senzaDoc.length) a.push('Senza documento (scegli il file o «Documento mancante»): ' + senzaDoc.join(', ') + '.');
  return a;
}
function aggiornaOffertaRapida() {
  if (!ge('ofv-totale')) return;
  const t = leggiTestataOffertaRapida();
  const righe = leggiRigheOffertaRapida();
  righe.forEach(function(r, i) {
    const n = nettoRigaOfferta(r);
    const campoNetto = ge('ofv-netto-' + i);
    if (campoNetto) {
      const calcolato = r.prezzo_listino !== null && !Number.isNaN(r.prezzo_listino);
      campoNetto.readOnly = calcolato;
      if (calcolato && document.activeElement !== campoNetto) campoNetto.value = n === null ? '' : numeroCampoOfferta(n, 4);
    }
    const span = ge('ofv-importo-' + i);
    if (span) span.textContent = n !== null && r.quantita !== null && !Number.isNaN(r.quantita) ? '= ' + euroOfferta(Math.round(n * r.quantita * 100) / 100) : '';
    // componente richiesto non spuntato = conforme «No» in automatico
    const conf = ge('ofv-conforme-' + i);
    const diff = ge('ofv-differenza-' + i);
    if (conf && diff && conf.value === 'si') {
      const manca = mancantiComponentiOfv(i, r);
      if (manca.length) { conf.value = 'no'; if (!diff.value) diff.value = 'Manca: ' + manca.join(', '); r.conforme = false; r.differenza = diff.value; }
    }
    if (diff) diff.style.display = r.conforme === false ? '' : 'none';
  });
  const tCalc = Object.assign({}, testataPerSalvareOfv(t));
  const calc = calcolaTotaleOfferta(tCalc, righe);
  const diffPdf = differenzaPdfOfv(t, calc);
  const notaBox = ge('ofv-nota-pdf-box');
  if (notaBox) notaBox.style.display = (diffPdf !== null && diffPdf > 1) || t.nota_pdf ? '' : 'none';
  ge('ofv-totale').innerHTML = '<div class="al2 ' + (diffPdf !== null && diffPdf > 1 ? 'e' : 'i') + '" style="font-size:13px;margin-bottom:8px">Merce ' + esc(euroOfferta(calc.merce)) + ' + spese ' + esc(euroOfferta(calc.spese)) +
    ' = <b>Totale ' + esc(euroOfferta(calc.totale)) + '</b>' +
    (t.totale_dichiarato_pdf !== null && !Number.isNaN(t.totale_dichiarato_pdf) ? ' · nel PDF ' + esc(euroOfferta(t.totale_dichiarato_pdf)) +
      (diffPdf !== null && diffPdf > 1 ? '<div style="font-size:12px;margin-top:2px">⛔ Differenza di ' + esc(euroOfferta(diffPdf)) + ' col PDF: correggi i numeri o scrivi il perché, se no non si salva.</div>' : ' ✅') : '') +
    '</div>';
  const av = avvisiOffertaRapida(t, righe, calc);
  ge('ofv-avvisi').innerHTML = av.length ? '<div class="al2 w" style="font-size:12px">Da controllare (non blocca il salvataggio):<ul style="margin:4px 0 0 18px;padding:0">' +
    av.map(function(x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '';
}

// Azioni sulla griglia -------------------------------------------------------
function ridisegnaConOfv(fn) {
  OFV.righe = leggiRigheOffertaRapida();
  OFV.testata = Object.assign(testataInizialeOfv(), leggiTestataOffertaRapida());
  if (fn) fn();
  const aperti = ge('ofv-incolla') && ge('ofv-incolla').style.display !== 'none';
  const testoIncolla = ge('ofv-incolla-testo') ? ge('ofv-incolla-testo').value : '';
  disegnaGrigliaOffertaRapida();
  if (aperti) { ge('ofv-incolla').style.display = ''; ge('ofv-incolla-testo').value = testoIncolla; }
}
function prossimoCodiceOfv() {
  let max = 0;
  OFV.righe.forEach(function(r) { const m = /^P-(\d+)$/.exec(r.codice_posizione || ''); if (m) max = Math.max(max, Number(m[1])); });
  return 'P-' + String(max + 1).padStart(2, '0');
}
function aggiungiRigaOffertaRapida() {
  ridisegnaConOfv(function() { OFV.righe.push({ codice_posizione: prossimoCodiceOfv(), quotata: true, unita: 'pz', fasce: [], _preparata: true }); });
  const c = ge('ofv-prodotto-' + (OFV.righe.length - 1)); if (c) c.focus();
}
function togliRigaOffertaRapida(i) {
  const r = leggiRigaOffertaRapida(i);
  if ((r.prodotto || r.prezzo_listino !== null || r.prezzo_netto !== null) && !confirm('Togliere la posizione ' + (r.codice_posizione || '') + '?')) return;
  ridisegnaConOfv(function() { OFV.righe.splice(i, 1); });
}
function stessoScontoOffertaRapida() {
  const righe = leggiRigheOffertaRapida();
  const primo = (righe.find(function(r) { return r.sconto_testo; }) || {}).sconto_testo || '';
  const s = prompt('Sconto da dare a tutte le posizioni (es. 70 oppure 50+10):', primo);
  if (s === null) return;
  const t = String(s).replace(/[%\s]/g, '');
  if (t && fattoreScontoOfferta(t) === null) { toast('Sconto non valido (es. 70 oppure 50+10)', 'err'); return; }
  OFV.righe.forEach(function(_, i) { const c = ge('ofv-sconto-' + i); if (c) c.value = t; });
  aggiornaOffertaRapida();
  toast('Sconto ' + (t || 'tolto') + ' su ' + OFV.righe.length + ' posizioni', 'ok');
}
function conformeATutteOffertaRapida() {
  let si = 0, no = 0;
  OFV.righe.forEach(function(_, i) {
    const r = leggiRigaOffertaRapida(i);
    const c = ge('ofv-conforme-' + i);
    if (!c) return;
    const manca = mancantiComponentiOfv(i, r);
    if (manca.length) {
      c.value = 'no';
      const d = ge('ofv-differenza-' + i);
      if (d && !d.value) d.value = 'Manca: ' + manca.join(', ');
      no++; return;
    }
    c.value = 'si'; si++;
  });
  aggiornaOffertaRapida();
  toast('Conforme: ' + si + ' posizioni' + (no ? ' (' + no + ' restano «No»: manca un componente richiesto)' : ''), 'ok');
}
function mancantiComponentiOfv(i, r) {
  return componentiRigaOfv(r || OFV.righe[i]).filter(function(c, k) { const x = ge('ofv-comp-' + i + '-' + k); return x && !x.checked; });
}
function componenteCambiatoOffertaRapida(i) {
  const manca = mancantiComponentiOfv(i);
  const conf = ge('ofv-conforme-' + i), diff = ge('ofv-differenza-' + i);
  if (!conf || !diff) return;
  const auto = /^Manca: /.test(diff.value);
  if (manca.length) {
    conf.value = 'no';
    if (!diff.value || auto) diff.value = 'Manca: ' + manca.join(', ');
  } else if (auto) {
    diff.value = '';
    conf.value = '';
  }
  aggiornaOffertaRapida();
}
function classeCambiataOffertaRapida(i) {
  const altra = ge('ofv-classe-altra-' + i);
  if (altra) altra.style.display = v('ofv-classe-' + i) === 'altra' ? '' : 'none';
  aggiornaOffertaRapida();
}
function documentoCambiatoOffertaRapida(i) {
  const d = v('ofv-doc-' + i);
  const tipo = ge('ofv-doc-tipo-' + i);
  if (tipo && !tipo.value && d && d !== 'mancante') tipo.value = d.indexOf('c:') === 0 ? 'certificato' : 'scheda_tecnica';
  const nota = ge('ofv-doc-nota-' + i); if (nota) nota.textContent = '';
  aggiornaOffertaRapida();
}

// Libreria dei certificati: stesso fornitore e stesso codice -----------------
function certificatoPerCodiceOfv(codice) {
  const c = String(codice || '').trim().toLowerCase();
  if (!c) return null;
  const oggi = dataLocaleISO();
  const uguali = OFV.certificati.filter(function(x) { return String(x.codice_articolo || '').trim().toLowerCase() === c; });
  return uguali.find(function(x) { return !x.scadenza || x.scadenza >= oggi; }) || uguali[0] || null;
}
function proponiDaLibreriaOfv(r) {
  preparaRigaOfv(r);
  if (r.documento_allegato_id || r.documento_certificato_id || r._doc_mancante) return false;
  const cert = certificatoPerCodiceOfv(r.codice_articolo);
  if (!cert) return false;
  r.documento_certificato_id = cert.id;
  r.documento_tipo = r.documento_tipo || 'certificato';
  r._da_libreria = true;
  return true;
}
function codiceCambiatoOffertaRapida(i) {
  if (v('ofv-doc-' + i)) { aggiornaOffertaRapida(); return; }
  const cert = certificatoPerCodiceOfv(v('ofv-codart-' + i));
  if (!cert) { aggiornaOffertaRapida(); return; }
  ge('ofv-doc-' + i).value = 'c:' + cert.id;
  if (!v('ofv-doc-tipo-' + i)) ge('ofv-doc-tipo-' + i).value = 'certificato';
  const nota = ge('ofv-doc-nota-' + i); if (nota) nota.textContent = '📚 dalla libreria (stesso codice)';
  aggiornaOffertaRapida();
}
function stessoDocumentoOffertaRapida(i) {
  const d = v('ofv-doc-' + i);
  if (!d) { toast('Prima scegli il documento di questa posizione', 'err'); return; }
  const righe = leggiRigheOffertaRapida();
  const senza = righe.filter(function(r, k) { return k !== i && !r.documento_allegato_id && !r.documento_certificato_id && !r._doc_mancante; })
    .map(function(r) { return r.codice_posizione; });
  const risposta = prompt('Stesso documento di ' + righe[i].codice_posizione + ' a quali posizioni? (es. P-02, P-05 oppure «tutte»)', senza.join(', '));
  if (risposta === null) return;
  const tutte = /^\s*tutte\s*$/i.test(risposta);
  const codici = String(risposta).toUpperCase().split(/[\s,;]+/).filter(Boolean);
  const tipo = v('ofv-doc-tipo-' + i);
  let n = 0;
  righe.forEach(function(r, k) {
    if (k === i || (!tutte && codici.indexOf(r.codice_posizione) < 0)) return;
    ge('ofv-doc-' + k).value = d;
    ge('ofv-doc-tipo-' + k).value = tipo;
    n++;
  });
  aggiornaOffertaRapida();
  toast(n ? 'Documento dato a ' + n + ' posizioni' : 'Nessuna posizione trovata', n ? 'ok' : 'err');
}
async function mettiInLibreriaOffertaRapida(i) {
  const r = leggiRigaOffertaRapida(i);
  if (!r.codice_articolo) { toast('Scrivi il codice articolo della posizione', 'err'); const c = ge('ofv-codart-' + i); if (c) c.focus(); return; }
  if (r.documento_certificato_id) { toast('Questo documento è già nella libreria', 'ok'); return; }
  const pdf = OFV.allegati.find(function(a) { return a.id === r.documento_allegato_id; });
  if (!pdf) { toast('Scegli prima un PDF dell\'offerta come documento della posizione', 'err'); return; }
  const { data, error } = await db.from('fornitori_certificati').insert({
    fornitore_id: OFV.pf.fornitore_id, codice_articolo: r.codice_articolo, descrizione: r.prodotto,
    classe: r.classe_dichiarata && r.classe_dichiarata !== OFV_NON_SERVE ? r.classe_dichiarata : null,
    nome_file: pdf.nome_file, storage_path: pdf.storage_path
  }).select('*').single();
  if (error) { toast('Non messo in libreria: ' + error.message, 'err'); return; }
  OFV.certificati.unshift(data);
  ridisegnaConOfv(function() {
    OFV.righe[i].documento_allegato_id = null;
    OFV.righe[i].documento_certificato_id = data.id;
    OFV.righe[i].documento_tipo = OFV.righe[i].documento_tipo || 'certificato';
  });
  toast('Nella libreria del fornitore: con il codice ' + r.codice_articolo + ' si ripropone nelle prossime offerte', 'ok');
}

// Incolla da Excel -------------------------------------------------------------
function apriIncollaOffertaRapida(apri) {
  const box = ge('ofv-incolla');
  if (!box) return;
  box.style.display = apri === false ? 'none' : '';
  if (apri !== false) { const t = ge('ofv-incolla-testo'); if (t) t.focus(); }
}
// Numero incollato da Excel italiano: "1.250" o "12.500" (punto delle migliaia
// senza decimali, formato #.##0) vale 1250 / 12500, non 1,25; il resto come
// numeroOfferta di js/148
function numeroIncollaExcel(x) {
  const t = String(x === null || x === undefined ? '' : x).trim().replace(/\s/g, '').replace(/€/g, '');
  if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, ''));
  return numeroOfferta(x);
}
// testo copiato da Excel → [{posizione, codice, descrizione, quantita, listino, sconto}]
function analizzaIncollaExcel(testo) {
  const out = [];
  String(testo || '').split(/\r?\n/).forEach(function(riga) {
    if (!riga.trim()) return;
    let celle = riga.indexOf('\t') >= 0 ? riga.split('\t') : riga.split(';');
    celle = celle.map(function(c) { return c.trim().replace(/^"|"$/g, ''); });
    let posizione = null;
    if (/^P-?\d+$/i.test(celle[0] || '')) {
      const n = Number(celle[0].replace(/\D/g, ''));
      posizione = 'P-' + String(n).padStart(2, '0');
      celle = celle.slice(1);
    }
    const q = numeroIncollaExcel(celle[2]);
    const listino = numeroIncollaExcel(celle[3]);
    if ((q === null || Number.isNaN(q)) && (listino === null || Number.isNaN(listino))) return; // intestazione
    out.push({ posizione: posizione, codice: celle[0] || '', descrizione: celle[1] || '', quantita: q, listino: listino, sconto: String(celle[4] || '').replace(/[%\s]/g, '') });
  });
  return out;
}
function incollaExcelOffertaRapida() {
  const righeExcel = analizzaIncollaExcel(v('ofv-incolla-testo'));
  if (!righeExcel.length) { toast('Nessuna riga con quantità o listino: copia da Excel codice, descrizione, quantità, listino, sconto', 'err'); return; }
  let nuove = 0, riempite = 0;
  const errati = [];
  ridisegnaConOfv(function() {
    const vuota = function(r) { return !r.prodotto && !r.codice_articolo && (r.prezzo_listino === null || r.prezzo_listino === undefined) && (r.prezzo_netto === null || r.prezzo_netto === undefined); };
    const usate = [];
    righeExcel.forEach(function(x) {
      let r = null;
      if (x.posizione) r = OFV.righe.find(function(y) { return y.codice_posizione === x.posizione; });
      if (!r) r = OFV.righe.find(function(y) { return usate.indexOf(y) < 0 && vuota(y) && !x.posizione; });
      if (!r) { r = { codice_posizione: x.posizione || prossimoCodiceOfv(), quotata: true, unita: 'pz', fasce: [], _preparata: true }; OFV.righe.push(r); nuove++; } else riempite++;
      usate.push(r);
      if (Number.isNaN(x.quantita) || Number.isNaN(x.listino)) errati.push(r.codice_posizione);
      r.codice_articolo = x.codice || r.codice_articolo || null;
      r.prodotto = x.descrizione || r.prodotto || null;
      if (x.quantita !== null && !Number.isNaN(x.quantita)) r.quantita = x.quantita;
      if (!r.unita) r.unita = r.richiesta_unita && UNITA_OFFERTA.indexOf(r.richiesta_unita) >= 0 ? r.richiesta_unita : 'pz';
      if (x.listino !== null && !Number.isNaN(x.listino)) { r.prezzo_listino = x.listino; r.netto_diretto = false; r.prezzo_netto = null; }
      if (x.sconto) r.sconto_testo = x.sconto;
      proponiDaLibreriaOfv(r);
    });
  });
  OFV.incollata = true;
  ge('ofv-incolla-testo').value = '';
  apriIncollaOffertaRapida(false);
  toast('Incollate ' + righeExcel.length + ' righe (' + riempite + ' posizioni riempite, ' + nuove + ' nuove)' + (errati.length ? '; numeri non validi in ' + errati.join(', ') : ''), errati.length ? 'err' : 'ok');
}

// PDF dell'offerta: stesso caricamento del riquadro del fornitore (js/18b) ----
async function caricaPdfOffertaRapida() {
  const file = ge('ofv-pdf-file') && ge('ofv-pdf-file').files[0];
  if (!file) return;
  const input = ge('pvf-file-ricevuto-' + OFV.pf.id);
  if (!input || typeof caricaPreventivoRicevutoFornitore !== 'function' || typeof DataTransfer === 'undefined') {
    toast('Carica il PDF con «📎 Carica PDF ricevuto» nel riquadro del fornitore, poi riapri', 'err'); return;
  }
  const dt = new DataTransfer();
  dt.items.add(file);
  input.files = dt.files;
  OFV.righe = leggiRigheOffertaRapida();
  OFV.testata = Object.assign(testataInizialeOfv(), leggiTestataOffertaRapida());
  const prima = OFV.allegati.map(function(a) { return a.id; });
  await caricaPreventivoRicevutoFornitore(OFV.pf.id);
  const { data } = await db.from('preventivi_fornitori_allegati').select('id,nome_file,storage_path,caricato_il').eq('preventivo_fornitore_id', OFV.pf.id).order('caricato_il', { ascending: false });
  OFV.allegati = data || [];
  const nuovo = OFV.allegati.find(function(a) { return prima.indexOf(a.id) < 0; });
  if (nuovo) OFV.testata.allegato_id = nuovo.id;
  const { data: pf } = await db.from('preventivi_fornitori').select('stato').eq('id', OFV.pf.id).maybeSingle();
  if (pf) OFV.statoPf = pf.stato;
  disegnaOffertaRapida();
}

// Salvataggio ------------------------------------------------------------------
async function salvaOffertaRapida(nuovaRevisione) {
  const t = leggiTestataOffertaRapida();
  const righe = leggiRigheOffertaRapida();
  for (let i = 0; i < righe.length; i++) {
    const r = righe[i];
    if (!r.codice_posizione) { toast('Riga ' + (i + 1) + ': manca il codice della posizione', 'err'); return; }
    if (r.conforme === false && !r.differenza) { toast(r.codice_posizione + ': non conforme, scrivi qual è la differenza', 'err'); const c = ge('ofv-differenza-' + i); if (c) c.focus(); return; }
    if (r.sconto_testo && fattoreScontoOfferta(r.sconto_testo) === null) { toast(r.codice_posizione + ': sconto non valido (es. 70 oppure 50+10)', 'err'); const c = ge('ofv-sconto-' + i); if (c) c.focus(); return; }
    for (const c of ['quantita', 'prezzo_listino', 'prezzo_netto']) {
      if (Number.isNaN(r[c])) { toast(r.codice_posizione + ': c\'è un numero non valido', 'err'); return; }
    }
  }
  for (const k of ['consegna_settimane', 'trasporto_importo', 'totale_dichiarato_pdf']) { if (Number.isNaN(t[k])) { toast('Offerta: c\'è un numero non valido', 'err'); return; } }
  const testata = testataPerSalvareOfv(t);
  const calc = calcolaTotaleOfferta(testata, righe);
  const diffPdf = differenzaPdfOfv(t, calc);
  if (diffPdf !== null && diffPdf > 1 && !t.nota_pdf) {
    toast('Il totale (' + euroOfferta(calc.totale) + ') è diverso dal PDF (' + euroOfferta(t.totale_dichiarato_pdf) + '): correggi i numeri o scrivi il perché', 'err');
    const box = ge('ofv-nota-pdf-box'); if (box) box.style.display = '';
    const c = ge('ofv-nota-pdf'); if (c) c.focus();
    return;
  }
  if (nuovaRevisione && !confirm('Salvare come NUOVA revisione? La revisione ' + (OFV.offerta ? OFV.offerta.revisione : '') + ' passa in archivio (si legge ancora, non si modifica più).')) return;
  const segnaRisposta = !!(ge('ofv-risposta') && ge('ofv-risposta').checked);
  const bottoni = ['ofv-salva', 'ofv-nuova'].map(ge).filter(Boolean);
  bottoni.forEach(function(b) { b.disabled = true; });
  const { data: id, error } = await db.rpc('salva_offerta_fornitore', {
    p_preventivo_fornitore: OFV.pf.id, p_nuova_revisione: !!nuovaRevisione, p_testata: testata,
    p_righe: righe.map(function(r) { return rigaPerSalvareOfv(r, nuovaRevisione); })
  });
  bottoni.forEach(function(b) { b.disabled = false; });
  if (error) { toast('Offerta non salvata: ' + error.message, 'err'); return; }
  let messaggio = 'Offerta salvata';
  const { data: pf } = await db.from('preventivi_fornitori').select('stato,prezzo_offerto').eq('id', OFV.pf.id).maybeSingle();
  const { data: off } = await db.from('preventivi_fornitori_offerte').select('revisione,totale').eq('id', id).maybeSingle();
  if (off) messaggio += ' (revisione ' + off.revisione + (Number(off.totale) > 0 ? ', prezzo offerto ' + euroOfferta(off.totale) : '') + ')';
  let tipo = 'ok';
  if (segnaRisposta && pf && pf.stato !== 'risposta_ricevuta') {
    const manca = typeof mancaPerRispostaRicevuta === 'function' ? await mancaPerRispostaRicevuta(OFV.pf.id, pf.prezzo_offerto) : '';
    if (manca) { messaggio += '. ' + manca; tipo = 'err'; } else {
      const { error: e2 } = await db.from('preventivi_fornitori').update({ stato: 'risposta_ricevuta', aggiornato_il: new Date().toISOString() })
        .eq('id', OFV.pf.id).eq('preventivo_id', OFV.pf.preventivo_id);
      if (e2) { messaggio += '. «Risposta ricevuta» non segnata: ' + e2.message; tipo = 'err'; } else messaggio += ' · Risposta ricevuta';
    }
  }
  closeM('m-offerta-fornitore');
  toast(messaggio, tipo);
  if (typeof renderFornitoriPreventivo === 'function' && ge('pvd-fornitori-content')) renderFornitoriPreventivo();
}
