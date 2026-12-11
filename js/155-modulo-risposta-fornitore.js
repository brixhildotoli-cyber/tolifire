// =====================================================================
// js/155-modulo-risposta-fornitore.js — F16.14: richiesta al fornitore con
// descrizione standard per posizione e modulo Excel di risposta.
// Database: sql/315 (SOLO per il testo standard: colonna
// lavorazioni.testo_standard_richiesta). Caricare dopo js/154 (avvolge anche
// lei renderFornitoriPreventivo e generaRichiestaQuotazionePDF) e prima di js/19.
//
// Cosa fa:
// 1. TESTO STANDARD (con sql/315): il testo modello della lavorazione (lo
//    scrivono l'ingegnere con «📝 Testi per i fornitori» in Verifiche
//    tecniche, finestra m-testi-fornitori creata qui, id tsr-, e il titolare
//    nel catalogo di js/55) con i segnaposto {campo} diventa la descrizione
//    di ogni P-xx: nel PDF della richiesta (tabella di js/73 con Pos.,
//    Descrizione, Q.tà, Unità, Classe, Componenti richiesti) e nel modulo
//    Excel. Lavorazione senza testo (o sql/315 non eseguito) = descrizione e
//    tabella di oggi.
// 2. NIENTE DATI DEL CLIENTE NEL PDF: i campi del luogo dei lavori e del
//    referente (indirizzo_lavori, referente_lavori, telefono_referente,
//    sede_id) non vanno più al fornitore (campoInternoRichiestaFornitore di
//    js/73 avvolta); al loro posto «Luogo dei lavori: Comune (PR)» (comune e
//    provincia della sede scelta nelle schede o letti dall'indirizzo dei
//    lavori). Nome e indirizzo del cliente non c'erano già.
// 3. MODULO DI RISPOSTA: accanto a «📄 Genera PDF richiesta» il bottone
//    «📊 Scarica modulo di risposta (Excel)» (SheetJS di js/00): fogli
//    «Posizioni» (colonne nostre bloccate, colonne gialle del fornitore),
//    «Voci in più» (stesse prime colonne di «📋 Incolla da Excel» di js/152),
//    «Condizioni» e «_id» nascosto (id della richiesta, revisione = numero
//    del PDF, elenco P-xx, codice di controllo). Righe intere del foglio
//    Posizioni incollate in «📋 Incolla da Excel» (js/152) si leggono
//    (analizzaIncollaExcel avvolta: codice produttore, descrizione, quantità
//    offerta, listino o netto, sconto).
// 4. «✉️ Copia testo della mail»: testo della mail di richiesta con
//    «Rispondete compilando il modulo allegato; le offerte nel modulo hanno
//    la precedenza».
// VINCOLO DEL 03/12: nessun obbligo, nessun blocco, i bottoni di prima non
// cambiano; le richieste vecchie si aprono, si salvano e si stampano come
// prima (cambia solo che i dati del luogo dei lavori e del referente non
// vanno più nel PDF). Il modulo non scrive niente nel database.
// Ruoli: modulo e mail per chi vede il riquadro del fornitore (Acquisti e
// titolare); testo standard: ingegnere e titolare.
// =====================================================================

const MODULO_RISPOSTA = { versione: 1 };

const CHIAVI_CLIENTE_RICHIESTA = ['indirizzo_lavori', 'referente_lavori', 'telefono_referente', 'sede_id'];
const FRASE_MODULO_RISPOSTA = 'Rispondete compilando il modulo allegato; le offerte nel modulo hanno la precedenza.';

const COLONNE_MODULO_NOSTRE = ['Posizione', 'Descrizione richiesta', 'Quantità richiesta', 'Unità', 'Classe richiesta', 'Componenti richiesti'];
const COLONNE_MODULO_FORNITORE = ['Quotata (S/N)', 'Marca', 'Codice produttore', 'Descrizione del fornitore', 'Quantità offerta', 'Unità offerta',
  'Confezione', 'Prezzo di listino (€)', 'Sconto (es. 50+10)', 'Prezzo netto (€)', 'Classe dichiarata', 'N. certificato / DoP',
  'Componenti compresi (S/N)', 'Consegna (settimane)', 'Note'];
// Le prime 5 come «📋 Incolla da Excel» di js/152: codice, descrizione, quantità, listino, sconto
const COLONNE_VOCI_IN_PIU = ['Codice produttore', 'Descrizione', 'Quantità', 'Prezzo di listino (€)', 'Sconto (es. 50+10)', 'Marca', 'Unità',
  'Confezione', 'Prezzo netto (€)', 'Classe dichiarata', 'N. certificato / DoP', 'Note'];
const VOCI_CONDIZIONI_MODULO = [
  ['Validità dell’offerta', 'giorni o data'],
  ['Consegna', 'settimane dall’ordine'],
  ['Trasporto', 'compreso / a parte (€) / franco partenza'],
  ['Imballo', 'compreso / a parte (€)'],
  ['Scarico con sponda idraulica', 'sì / no, costo (€)'],
  ['Minimo d’ordine', '€ o quantità'],
  ['Pagamento', 'es. bonifico 60 gg d.f.f.m.'],
  ['Aumenti di prezzo', 'clausola di aumento (sì/no, quanto)'],
  ['Totale dell’offerta', '€ IVA esclusa']
];
const RIGHE_VOCI_IN_PIU = 20;

// ── 1. Testo standard della lavorazione ────────────────────────────────
function testoStandardRichiestaScheda(scheda) {
  if (!scheda || typeof lavorazioneCatalogo !== 'function') return '';
  const l = lavorazioneCatalogo(scheda.famiglia);
  return l && l.testo_standard_richiesta ? String(l.testo_standard_richiesta).trim() : '';
}

function codicePosizioneRichiesta(pos) {
  return String(pos.codice || ('P-' + String(pos.numero).padStart(2, '0'))).toUpperCase();
}

function unitaPosizioneRichiesta(pos, scheda) {
  const d = (pos && pos.dati) || {};
  if (d.unita) return String(d.unita);
  const c = scheda && typeof campoCatalogoPdfSchede === 'function' ? campoCatalogoPdfSchede(scheda.famiglia, 'quantita') : null;
  return (c && c.unita) || 'pz';
}

function classePosizioneRichiesta(pos, scheda) {
  return typeof classeRichiestaOfv === 'function' ? classeRichiestaOfv(pos, scheda) : '';
}

function componentiPosizioneRichiesta(pos, scheda) {
  return typeof componentiRichiestiOfv === 'function' ? componentiRichiestiOfv(pos, scheda) : [];
}

function campoNonAlFornitore(scheda, chiave) {
  if (CHIAVI_CLIENTE_RICHIESTA.indexOf(chiave) >= 0) return true;
  return typeof campoInternoRichiestaFornitore === 'function' && campoInternoRichiestaFornitore(scheda, chiave);
}

// Valore di un segnaposto per una posizione ('' = vuoto o non va al fornitore)
function valoreSegnapostoRichiesta(chiave, pos, scheda) {
  const d = (pos && pos.dati) || {};
  const s = (scheda && scheda.dati) || {};
  const num = function(x) { return typeof testoNumeroPosizione === 'function' ? testoNumeroPosizione(x) : String(x ?? ''); };
  switch (chiave) {
    case 'ubicazione': return pos.ubicazione || '';
    case 'quantita': return pos.quantita === null || pos.quantita === undefined || pos.quantita === '' ? '' : num(pos.quantita);
    case 'unita': return unitaPosizioneRichiesta(pos, scheda);
    case 'misure': return typeof testoMisurePosizione === 'function' ? testoMisurePosizione(pos) : '';
    case 'larghezza': case 'altezza': return d[chiave] === null || d[chiave] === undefined || d[chiave] === '' ? '' : num(d[chiave]);
    case 'classe': return classePosizioneRichiesta(pos, scheda);
    case 'componenti': return componentiPosizioneRichiesta(pos, scheda).join(', ');
  }
  if (campoNonAlFornitore(scheda, chiave)) return '';
  const vuoto = function(x) { return x === null || x === undefined || x === '' || (Array.isArray(x) && !x.length); };
  const val = !vuoto(d[chiave]) ? d[chiave] : s[chiave];
  if (vuoto(val)) return '';
  const c = typeof campoCatalogoPdfSchede === 'function' ? campoCatalogoPdfSchede(scheda.famiglia, chiave) : null;
  if (c && c.tipo === 'foto') return '';
  if (c && typeof val !== 'object' && typeof testoCampoPosizionePdf === 'function') return testoCampoPosizionePdf(c, val);
  return typeof valoreSchedaTecnica === 'function' ? valoreSchedaTecnica(val, chiave, scheda.famiglia).replace(/\n/g, '; ') : String(val);
}

function descrizioneStandardPosizione(modello, pos, scheda) {
  return String(modello || '')
    .replace(/\{\s*([a-z0-9_]+)\s*\}/gi, function(m, k) { return valoreSegnapostoRichiesta(k.toLowerCase(), pos, scheda) || '—'; })
    .replace(/[ \t]+/g, ' ').replace(/ +([,.;:])/g, '$1').trim().slice(0, 2000);
}

// Descrizione di oggi (come js/152): scheda · ubicazione · misure
function descrizioneOggiPosizione(pos, scheda, schede) {
  const titolo = scheda && typeof titoloSchedaRilievo === 'function' ? titoloSchedaRilievo(scheda, schede || [scheda]) : (scheda ? scheda.famiglia : '');
  const misure = typeof testoMisurePosizione === 'function' ? testoMisurePosizione(pos) : '';
  return [titolo, pos.ubicazione, misure].filter(Boolean).join(' · ');
}

function rigaRichiestaPosizione(pos, scheda, schede) {
  const modello = testoStandardRichiestaScheda(scheda);
  const q = Number(pos.quantita);
  return {
    codice: codicePosizioneRichiesta(pos),
    descrizione: modello ? descrizioneStandardPosizione(modello, pos, scheda) : descrizioneOggiPosizione(pos, scheda, schede),
    standard: !!modello,
    quantita: pos.quantita === null || pos.quantita === undefined || pos.quantita === '' || !Number.isFinite(q) ? null : q,
    unita: unitaPosizioneRichiesta(pos, scheda),
    classe: classePosizioneRichiesta(pos, scheda),
    componenti: componentiPosizioneRichiesta(pos, scheda)
  };
}

// Tabella del PDF (chiamata da tabellaPosizioniRichiestaFornitore di js/73
// solo se la lavorazione ha il testo standard); restituisce la nuova y
function tabellaPosizioniStandardRichiesta(doc, y, margine, scheda, sue) {
  const schede = (typeof RQ_SEZIONI !== 'undefined' && RQ_SEZIONI.schede && RQ_SEZIONI.schede.length) ? RQ_SEZIONI.schede : [scheda];
  if (y > 262) { doc.addPage(); y = 18; }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 30, 30);
  doc.text('Posizioni (' + sue.length + ')', margine, y);
  doc.autoTable({
    startY: y + 2,
    margin: { top: 18, right: margine, bottom: 18, left: margine },
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 1.6, overflow: 'linebreak', valign: 'top' },
    headStyles: { fillColor: [230, 240, 237], textColor: 20 },
    columnStyles: { 0: { cellWidth: 15, fontStyle: 'bold' }, 2: { cellWidth: 13, halign: 'right' }, 3: { cellWidth: 12 }, 4: { cellWidth: 20 }, 5: { cellWidth: 34 } },
    head: [['Pos.', 'Descrizione', 'Q.tà', 'Unità', 'Classe', 'Componenti richiesti']],
    body: sue.map(function(p) {
      const r = rigaRichiestaPosizione(p, scheda, schede);
      return [
        r.codice,
        r.descrizione || '—',
        typeof testoQuantitaPosizionePdf === 'function' ? testoQuantitaPosizionePdf(p.quantita) : String(p.quantita ?? '—'),
        r.unita || '—',
        r.classe || '—',
        r.componenti.length ? r.componenti.join(', ') : '—'
      ];
    })
  });
  return doc.lastAutoTable.finalY + 6;
}

// ── 2. Niente dati del cliente nel PDF della richiesta ───────────────────
if (typeof campoInternoRichiestaFornitore === 'function') {
  const campoInternoRichiestaFornitoreSenzaCliente = campoInternoRichiestaFornitore;
  // eslint-disable-next-line no-global-assign
  campoInternoRichiestaFornitore = function(scheda, chiave) {
    if (CHIAVI_CLIENTE_RICHIESTA.indexOf(chiave) >= 0) return true;
    return campoInternoRichiestaFornitoreSenzaCliente.apply(this, arguments);
  };
}

function comuneProvinciaRichiesta(citta, provincia) {
  const c = String(citta || '').trim();
  if (!c) return '';
  const p = String(provincia || '').trim().toUpperCase();
  return c + (p ? ' (' + p + ')' : '');
}

// "Magazzino – Via Roma 1, 00100 Roma (RM)" -> "Roma (RM)"
function comuneDaIndirizzoRichiesta(testo) {
  const t = String(testo || '').trim();
  if (!t) return '';
  const m = /(?:^|,)\s*(?:\d{5}\s+)?([A-Za-zÀ-ÿ'’.\- ]{2,60}?)\s*\(([A-Za-z]{2})\)\s*$/.exec(t);
  return m ? comuneProvinciaRichiesta(m[1], m[2]) : '';
}

// Comune e provincia dei lavori (da sede scelta o indirizzo dei lavori delle
// schede del progetto, blocco comune compreso); '' se non si sa
async function luogoLavoriRichiestaFornitore(progettoId) {
  if (!progettoId) return '';
  try {
    const { data, error } = await db.from('progetti_tecnici_schede').select('famiglia, dati').eq('progetto_tecnico_id', progettoId);
    if (error) return '';
    const dati = (data || []).map(function(s) { return s.dati || {}; });
    const conSede = dati.find(function(d) { return d.sede_id; });
    if (conSede) {
      const { data: sede } = await db.from('sedi_cliente').select('citta, provincia').eq('id', conSede.sede_id).maybeSingle();
      const t = sede ? comuneProvinciaRichiesta(sede.citta, sede.provincia) : '';
      if (t) return t;
    }
    for (const d of dati) {
      const t = comuneDaIndirizzoRichiesta(d.indirizzo_lavori);
      if (t) return t;
    }
  } catch (e) {
    console.warn('Luogo dei lavori della richiesta:', e);
  }
  return '';
}

// Il PDF legge il catalogo (testo standard) senza aspettare: prima lo carica
if (typeof generaRichiestaQuotazionePDF === 'function') {
  const generaRichiestaQuotazionePDFSenzaCatalogo = generaRichiestaQuotazionePDF;
  // eslint-disable-next-line no-global-assign
  generaRichiestaQuotazionePDF = async function() {
    try { if (typeof caricaCatalogoLavorazioni === 'function') await caricaCatalogoLavorazioni(); } catch (e) { /* PDF come prima */ }
    return generaRichiestaQuotazionePDFSenzaCatalogo.apply(this, arguments);
  };
}

// ── 3. Bottoni accanto a «📄 Genera PDF richiesta» ─────────────────────
if (typeof renderFornitoriPreventivo === 'function') {
  const renderFornitoriPreventivoSenzaModulo = renderFornitoriPreventivo;
  // eslint-disable-next-line no-global-assign
  renderFornitoriPreventivo = async function() {
    const esito = await renderFornitoriPreventivoSenzaModulo.apply(this, arguments);
    try {
      const box = ge('pvd-fornitori-content');
      if (!box) return esito;
      box.querySelectorAll('button[onclick^="generaRichiestaQuotazionePDF("]').forEach(function(b) {
        const m = /generaRichiestaQuotazionePDF\('([^']+)'\)/.exec(b.getAttribute('onclick') || '');
        if (!m || box.querySelector('[data-modulo-risposta="' + m[1] + '"]')) return;
        const id = esc(m[1]);
        b.insertAdjacentHTML('afterend',
          ' <button type="button" class="btn sm info" data-modulo-risposta="' + id + '" onclick="scaricaModuloRispostaFornitore(\'' + id + '\')">📊 Scarica modulo di risposta (Excel)</button>' +
          ' <button type="button" class="btn sm" data-mail-richiesta="' + id + '" onclick="copiaTestoMailRichiesta(\'' + id + '\')">✉️ Copia testo della mail</button>');
        const padre = b.parentNode;
        if (padre && !padre.hasAttribute('data-bottoni-richiesta')) {
          padre.setAttribute('data-bottoni-richiesta', '1');
          // a 390 px i bottoni vanno a capo invece di uscire dallo schermo
          Array.from(padre.querySelectorAll('button')).forEach(function(x) { x.style.marginTop = x.style.marginTop || '6px'; x.style.maxWidth = '100%'; x.style.whiteSpace = 'normal'; });
        }
      });
    } catch (e) { console.warn('Modulo di risposta del fornitore:', e); }
    return esito;
  };
}

// Dati della richiesta per modulo e mail
async function datiModuloRisposta(selezioneId) {
  const { data: pf, error } = await db.from('preventivi_fornitori')
    .select('id, preventivo_id, richiesta_versione, tipologia, fornitori(ragione_sociale, email)')
    .eq('id', selezioneId).maybeSingle();
  if (error || !pf) { toast('Richiesta al fornitore non trovata' + (error ? ': ' + error.message : ''), 'err'); return null; }
  const { data: prev, error: e2 } = await db.from('preventivi').select('id, numero, progetto_tecnico_id').eq('id', pf.preventivo_id).maybeSingle();
  if (e2 || !prev) { toast('Preventivo non trovato' + (e2 ? ': ' + e2.message : ''), 'err'); return null; }
  const revisione = Math.max(Number(pf.richiesta_versione || 0), 1);
  return {
    pf: pf, preventivo: prev, revisione: revisione,
    riferimento: 'RQ-' + prev.numero + '-V' + revisione,
    fornitore: (pf.fornitori && pf.fornitori.ragione_sociale) || 'Fornitore',
    email: (pf.fornitori && pf.fornitori.email) || ''
  };
}

async function righeModuloRisposta(selezioneId) {
  try { if (typeof caricaCatalogoLavorazioni === 'function') await caricaCatalogoLavorazioni(); } catch (e) { /* descrizione di oggi */ }
  if (typeof leggiSchedeRichiestaFornitore !== 'function' || typeof posizioniRichiestaFornitore !== 'function') return [];
  await leggiSchedeRichiestaFornitore();
  const tutte = RQ_SEZIONI.schede || [];
  if (!tutte.length) return [];
  const scelte = typeof schedeRichiestaFornitore === 'function' ? schedeRichiestaFornitore(selezioneId, tutte) : tutte;
  const ordinate = typeof ordinaSchedeRilievo === 'function' ? ordinaSchedeRilievo(scelte) : scelte;
  const posizioni = await posizioniRichiestaFornitore(RQ_SEZIONI.progetto, ordinate);
  const out = [];
  ordinate.forEach(function(s) {
    posizioni.filter(function(p) { return p.scheda_id === s.id; }).forEach(function(p) { out.push(rigaRichiestaPosizione(p, s, tutte)); });
  });
  return out;
}

// Codice di controllo del modulo: cyrb53 (53 bit, esadecimale) di
// "id richiesta|revisione|P-01,P-02,...". Non è una firma: serve a capire,
// rileggendo il modulo (F17.7), se è proprio questa richiesta e revisione.
function codiceControlloModulo(idRichiesta, revisione, codici) {
  const testo = [idRichiesta, revisione, (codici || []).join(',')].join('|');
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < testo.length; i++) {
    const ch = testo.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const n = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return 'MR-' + n.toString(16).toUpperCase().padStart(14, '0');
}

function lettereColonna(i) {
  let s = '';
  i += 1;
  while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); }
  return s;
}

// Libro Excel (SheetJS) del modulo: restituisce i byte del file .xlsx
function creaModuloRispostaXlsx(m, righe) {
  const nNostre = COLONNE_MODULO_NOSTRE.length;
  const nForn = COLONNE_MODULO_FORNITORE.length;
  const vuote = function(n) { return Array.from({ length: n }, function() { return ''; }); };
  const codici = righe.map(function(r) { return r.codice; });

  // Posizioni: le colonne del fornitore ci sono già (vuote) per prenderne il colore e lo sblocco
  const aoaPos = [COLONNE_MODULO_NOSTRE.concat(COLONNE_MODULO_FORNITORE)].concat(righe.map(function(r) {
    return [r.codice, r.descrizione || '', r.quantita === null ? '' : r.quantita, r.unita || '', r.classe || '', r.componenti.join(', ')].concat(vuote(nForn));
  }));
  const wsPos = XLSX.utils.aoa_to_sheet(aoaPos);
  wsPos['!cols'] = [{ wch: 10 }, { wch: 48 }, { wch: 10 }, { wch: 7 }, { wch: 12 }, { wch: 28 },
    { wch: 9 }, { wch: 14 }, { wch: 16 }, { wch: 32 }, { wch: 10 }, { wch: 9 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 },
    { wch: 12 }, { wch: 18 }, { wch: 12 }, { wch: 11 }, { wch: 30 }];
  wsPos['!protect'] = { formatColumns: false, formatRows: false };

  const aoaVoci = [COLONNE_VOCI_IN_PIU].concat(Array.from({ length: RIGHE_VOCI_IN_PIU }, function() { return vuote(COLONNE_VOCI_IN_PIU.length); }));
  const wsVoci = XLSX.utils.aoa_to_sheet(aoaVoci);
  wsVoci['!cols'] = [{ wch: 16 }, { wch: 40 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 18 }, { wch: 30 }];

  const aoaCond = [
    ['Modulo di risposta alla richiesta ' + m.riferimento + ' — Toli Fire', '', ''],
    ['Compilate le celle gialle. ' + FRASE_MODULO_RISPOSTA + ' Prezzi IVA esclusa.', '', ''],
    ['', '', ''],
    ['Voce', 'Risposta del fornitore', 'Come scriverla']
  ].concat(VOCI_CONDIZIONI_MODULO.map(function(x) { return [x[0], '', x[1]]; }));
  const wsCond = XLSX.utils.aoa_to_sheet(aoaCond);
  wsCond['!cols'] = [{ wch: 30 }, { wch: 36 }, { wch: 36 }];
  wsCond['!protect'] = { formatColumns: false, formatRows: false };

  const aoaId = [
    ['Campo', 'Valore'],
    ['id_richiesta', m.pf.id],
    ['revisione', m.revisione],
    ['riferimento', m.riferimento],
    ['posizioni', codici.join(',')],
    ['codice_controllo', codiceControlloModulo(m.pf.id, m.revisione, codici)],
    ['versione_modulo', MODULO_RISPOSTA.versione],
    ['generato_il', new Date().toISOString()]
  ];
  const wsId = XLSX.utils.aoa_to_sheet(aoaId);
  wsId['!protect'] = {};

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsPos, 'Posizioni');
  XLSX.utils.book_append_sheet(wb, wsVoci, 'Voci in più');
  XLSX.utils.book_append_sheet(wb, wsCond, 'Condizioni');
  XLSX.utils.book_append_sheet(wb, wsId, '_id');
  wb.Workbook = { Sheets: [{}, {}, {}, { Hidden: 1 }] };
  wb.Props = { Title: 'Modulo di risposta ' + m.riferimento, Author: 'Toli Fire' };

  const byte = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
  const ultimaPos = righe.length + 1;
  return rifinisciModuloXlsx(byte, [
    // Posizioni: intestazione + colonne nostre bloccate (verdi), del fornitore sbloccate (gialle)
    { foglio: 1, intestazione: 1, primaDati: 2, ultimaDati: ultimaPos, daSbloccare: nNostre, congela: 'B2', xSplit: 1, ySplit: 1,
      sn: righe.length ? [lettereColonna(nNostre) + '2:' + lettereColonna(nNostre) + ultimaPos, lettereColonna(nNostre + 12) + '2:' + lettereColonna(nNostre + 12) + ultimaPos] : [] },
    // Voci in più: tutto del fornitore (anche le righe sotto)
    { foglio: 2, intestazione: 1, primaDati: 2, ultimaDati: RIGHE_VOCI_IN_PIU + 1, daSbloccare: 0, congela: 'A2', xSplit: 0, ySplit: 1, tuttoSbloccato: true },
    // Condizioni: colonna B (risposta) del fornitore, A e C nostre
    { foglio: 3, titolo: 1, intestazione: 4, primaDati: 5, ultimaDati: 4 + VOCI_CONDIZIONI_MODULO.length, soloColonna: 1 },
    { foglio: 4, intestazione: 1 }
  ]);
}

// Stili, sblocco delle celle del fornitore, menu S/N e riquadri bloccati:
// SheetJS (edizione libera) non scrive gli stili, si ritocca l'XML del file.
function rifinisciModuloXlsx(byte, regole) {
  const CFB = XLSX.CFB;
  const zip = CFB.read(byte, { type: 'array' });
  const leggi = function(nome) {
    const i = zip.FullPaths.findIndex(function(p) { return p.slice(-nome.length) === nome; });
    return i < 0 ? null : { i: i, xml: new TextDecoder('utf-8').decode(zip.FileIndex[i].content) };
  };
  const scrivi = function(f, xml) { zip.FileIndex[f.i].content = new TextEncoder().encode(xml); zip.FileIndex[f.i].size = zip.FileIndex[f.i].content.length; };

  // styles.xml: un carattere grassetto, due riempimenti, sei formati
  const st = leggi('xl/styles.xml');
  if (!st) return byte;
  let xml = st.xml;
  const conta = function(tag) { const m = new RegExp('<' + tag + ' count="(\\d+)"').exec(xml); return m ? Number(m[1]) : 0; };
  const nFont = conta('fonts'), nFill = conta('fills'), nXf = conta('cellXfs');
  if (!nFont || !nFill || !nXf) return byte;
  const GR = nFont, VERDE = nFill, GIALLO = nFill + 1;
  const xf = function(font, fill, sbloccata) {
    return '<xf numFmtId="0" fontId="' + font + '" fillId="' + fill + '" borderId="0" xfId="0"' + (font ? ' applyFont="1"' : '') + (fill ? ' applyFill="1"' : '') +
      ' applyAlignment="1" applyProtection="1"><alignment vertical="top" wrapText="1"/><protection locked="' + (sbloccata ? 0 : 1) + '"/></xf>';
  };
  const S = { intNostra: nXf, nostra: nXf + 1, forn: nXf + 2, intForn: nXf + 3, libera: nXf + 4, titolo: nXf + 5 };
  xml = xml.replace(/<fonts count="\d+">([\s\S]*?)<\/fonts>/, function(m, dentro) {
    return '<fonts count="' + (nFont + 1) + '">' + dentro + '<font><b/><sz val="12"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font></fonts>';
  });
  xml = xml.replace(/<fills count="\d+">([\s\S]*?)<\/fills>/, function(m, dentro) {
    return '<fills count="' + (nFill + 2) + '">' + dentro +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFE6F0ED"/><bgColor indexed="64"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF3C4"/><bgColor indexed="64"/></patternFill></fill></fills>';
  });
  xml = xml.replace(/<cellXfs count="\d+">([\s\S]*?)<\/cellXfs>/, function(m, dentro) {
    return '<cellXfs count="' + (nXf + 6) + '">' + dentro + xf(GR, VERDE, false) + xf(0, VERDE, false) + xf(0, GIALLO, true) + xf(GR, GIALLO, false) +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyProtection="1"><protection locked="0"/></xf>' + xf(GR, 0, false) + '</cellXfs>';
  });
  scrivi(st, xml);

  regole.forEach(function(r) {
    const f = leggi('xl/worksheets/sheet' + r.foglio + '.xml');
    if (!f) return;
    let x = f.xml;
    // stile di ogni cella scritta
    x = x.replace(/<c r="([A-Z]+)(\d+)"((?:(?! s=")[^>])*?)(\/?)>/g, function(tutto, col, riga, resto, chiusa) {
      const n = Number(riga);
      let ci = 0;
      for (let k = 0; k < col.length; k++) ci = ci * 26 + (col.charCodeAt(k) - 64);
      ci -= 1;
      let s = null;
      const delFornitore = r.tuttoSbloccato || (r.soloColonna !== undefined ? ci === r.soloColonna : (r.daSbloccare !== undefined && ci >= r.daSbloccare));
      if (r.titolo && n === r.titolo) s = S.titolo;
      else if (r.intestazione && n === r.intestazione) s = r.primaDati ? (delFornitore ? S.intForn : S.intNostra) : S.intNostra;
      else if (r.primaDati && n >= r.primaDati && n <= r.ultimaDati) s = delFornitore ? S.forn : S.nostra;
      return s === null ? tutto : '<c r="' + col + riga + '"' + resto + ' s="' + s + '"' + chiusa + '>';
    });
    // colonne del fornitore sbloccate anche nelle celle vuote
    if (r.primaDati) {
      x = x.replace(/<col min="(\d+)" max="(\d+)"([^>]*?)\/>/g, function(tutto, min, max, resto) {
        const ci = Number(min) - 1;
        const delFornitore = r.tuttoSbloccato || (r.soloColonna !== undefined ? ci === r.soloColonna : ci >= r.daSbloccare);
        return delFornitore && min === max ? '<col min="' + min + '" max="' + max + '"' + resto + ' style="' + S.libera + '"/>' : tutto;
      });
    }
    // riquadri bloccati (intestazione e prima colonna sempre visibili)
    if (r.congela) {
      const pane = '<pane' + (r.xSplit ? ' xSplit="' + r.xSplit + '"' : '') + (r.ySplit ? ' ySplit="' + r.ySplit + '"' : '') +
        ' topLeftCell="' + r.congela + '" activePane="' + (r.xSplit ? 'bottomRight' : 'bottomLeft') + '" state="frozen"/>';
      x = x.replace(/<sheetView workbookViewId="0"\/>/, '<sheetView workbookViewId="0">' + pane + '</sheetView>');
    }
    // menu S/N
    if (r.sn && r.sn.length) {
      const dv = '<dataValidations count="1"><dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="S o N" error="Scrivere S (sì) o N (no)" sqref="' +
        r.sn.join(' ') + '"><formula1>"S,N"</formula1></dataValidation></dataValidations>';
      x = x.indexOf('<ignoredErrors') >= 0 ? x.replace('<ignoredErrors', dv + '<ignoredErrors') : x.replace('</worksheet>', dv + '</worksheet>');
    }
    scrivi(f, x);
  });
  return new Uint8Array(CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }));
}

function nomeFileModuloRisposta(m) {
  const forn = String(m.fornitore || 'fornitore').replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '');
  return 'Modulo_risposta_' + m.riferimento + '_' + forn + '.xlsx';
}

async function scaricaModuloRispostaFornitore(selezioneId) {
  try { await caricaLibreriaExcel(); } catch (e) { toast('Libreria Excel non disponibile: ' + e.message, 'err'); return; }
  const m = await datiModuloRisposta(selezioneId);
  if (!m) return;
  const righe = await righeModuloRisposta(selezioneId);
  let byte;
  try { byte = creaModuloRispostaXlsx(m, righe); } catch (e) { toast('Modulo non creato: ' + e.message, 'err'); return; }
  const blob = new Blob([byte], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  if (typeof scaricaBlobRichiesta === 'function') scaricaBlobRichiesta(blob, nomeFileModuloRisposta(m));
  else XLSX.writeFile(XLSX.read(byte, { type: 'array' }), nomeFileModuloRisposta(m));
  if (!righe.length) toast('Modulo scaricato senza posizioni P-xx: il fornitore scrive tutto in «Voci in più»', 'warn');
  else toast('Modulo di risposta ' + m.riferimento + ' scaricato (' + righe.length + ' posizioni): allegalo alla mail con il PDF', 'ok');
}

// ── 4. Testo della mail di richiesta ───────────────────────────────────
function testoMailRichiesta(m, entro) {
  return [
    'Oggetto: Richiesta di quotazione ' + m.riferimento + ' – Toli Fire',
    '',
    'Buongiorno,',
    'in allegato la nostra richiesta di quotazione ' + m.riferimento + ' (PDF) e il modulo di risposta (Excel).',
    FRASE_MODULO_RISPOSTA,
    entro ? 'Vi chiediamo di rispondere entro il ' + entro + '.' : '',
    '',
    'Cordiali saluti',
    'Toli Fire'
  ].filter(function(r, i, tutte) { return r !== '' || (tutte[i - 1] !== '' && i > 0); }).join('\n');
}

async function copiaTestoMailRichiesta(selezioneId) {
  const m = await datiModuloRisposta(selezioneId);
  if (!m) return;
  const entro = typeof entroRichiestaFornitore === 'function' ? entroRichiestaFornitore(selezioneId) : '';
  const testo = testoMailRichiesta(m, entro);
  try {
    await navigator.clipboard.writeText(testo);
    toast('Testo della mail copiato: incollalo nella mail al fornitore', 'ok');
  } catch (e) {
    window.prompt('Copia il testo della mail (Ctrl+C):', testo);
  }
}

// ── «📋 Incolla da Excel» di js/152: righe intere del foglio Posizioni ──
// Una riga del modulo (P-xx + 6 colonne nostre + 15 del fornitore) diventa
// P-xx, codice produttore, descrizione del fornitore, quantità offerta,
// listino (o netto se manca il listino), sconto. Le righe di «Voci in più»
// hanno già l'ordine di js/152.
function rigaModuloPerIncolla(riga) {
  if (riga.indexOf('\t') < 0) return riga;
  const c = riga.split('\t');
  if (c.length < COLONNE_MODULO_NOSTRE.length + 10 || !/^P-?\d+$/i.test(String(c[0]).trim())) return riga;
  const n = COLONNE_MODULO_NOSTRE.length;
  const listino = String(c[n + 7] || '').trim();
  const netto = String(c[n + 9] || '').trim();
  return [c[0], c[n + 2] || '', c[n + 3] || '', c[n + 4] || '', listino || netto, listino ? (c[n + 8] || '') : ''].join('\t');
}
if (typeof analizzaIncollaExcel === 'function') {
  const analizzaIncollaExcelSenzaModulo = analizzaIncollaExcel;
  // eslint-disable-next-line no-global-assign
  analizzaIncollaExcel = function(testo) {
    const convertito = String(testo || '').split(/\r?\n/).map(rigaModuloPerIncolla).join('\n');
    return analizzaIncollaExcelSenzaModulo.call(this, convertito);
  };
}

// ── Finestra dell'ingegnere: «📝 Testi per i fornitori» (sql/315) ───────
// Nella pagina Verifiche tecniche, solo all'ingegnere (il titolare li scrive
// nel catalogo) e solo con sql/315. Scrive SOLO il testo standard della
// lavorazione (update diretto, regole di sql/75: titolare e ingegnere).
const TESTI_FORNITORI = { aperta: '' };

function testiFornitoriDisponibili() {
  return typeof CATALOGO_LAV !== 'undefined' && CATALOGO_LAV.disponibili === true &&
    (CATALOGO_LAV.lavorazioni || []).some(function(l) { return typeof colonnaTestoStandardLav === 'function' && colonnaTestoStandardLav(l); });
}

async function mostraBottoneTestiFornitori() {
  const btn = ge('vt-testi-fornitori-btn');
  if (!btn) return;
  btn.style.display = 'none';
  if (typeof ROLE === 'undefined' || ROLE !== 'ingegnere' || typeof caricaCatalogoLavorazioni !== 'function') return;
  await caricaCatalogoLavorazioni();
  if (testiFornitoriDisponibili()) btn.style.display = '';
}

if (typeof loadVerificheTecniche === 'function') {
  const loadVerificheTecnicheSenzaTesti = loadVerificheTecniche;
  // eslint-disable-next-line no-global-assign
  loadVerificheTecniche = async function() {
    mostraBottoneTestiFornitori().catch(function() {});
    return loadVerificheTecnicheSenzaTesti.apply(this, arguments);
  };
}

function lavorazioneTestiFornitori() {
  return typeof lavorazioneCatalogo === 'function' ? lavorazioneCatalogo(TESTI_FORNITORI.aperta) : null;
}

async function apriTestiStandardRichiesta(codice) {
  if (ROLE !== 'ingegnere' && ROLE !== 'titolare') { toast('I testi per i fornitori li scrivono ingegnere e titolare', 'err'); return; }
  await caricaCatalogoLavorazioni(true);
  if (!testiFornitoriDisponibili()) { toast('I testi per i fornitori non sono ancora attivi', 'err'); return; }
  if (codice) TESTI_FORNITORI.aperta = codice;
  if (!lavorazioneTestiFornitori()) TESTI_FORNITORI.aperta = (CATALOGO_LAV.lavorazioni[0] || {}).codice || '';
  disegnaTestiStandardRichiesta();
  openM('m-testi-fornitori');
}

function disegnaTestiStandardRichiesta() {
  let el = ge('m-testi-fornitori');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-testi-fornitori';
    document.body.appendChild(el);
  }
  const l = lavorazioneTestiFornitori();
  const scritte = (CATALOGO_LAV.lavorazioni || []).filter(function(x) { return x.testo_standard_richiesta; }).length;
  el.innerHTML = '<div class="modal" style="max-width:640px">' +
    '<div class="mh"><span>📝 Testi per i fornitori</span><button type="button" class="mx" onclick="closeM(\'m-testi-fornitori\')">×</button></div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:10px">Per ogni lavorazione il testo che descrive ogni posizione P-xx nella richiesta al fornitore (PDF e modulo Excel). Tra graffe i campi della scheda: si riempiono da soli. Lavorazioni con il testo: ' + scritte + ' di ' + CATALOGO_LAV.lavorazioni.length + '.</div>' +
    '<div class="f" style="margin:0 0 8px"><label for="tsr-scelta">Lavorazione</label><select id="tsr-scelta" onchange="TESTI_FORNITORI.aperta = this.value; disegnaTestiStandardRichiesta()">' +
      CATALOGO_LAV.lavorazioni.map(function(x) {
        return '<option value="' + esc(x.codice) + '"' + (l && x.codice === l.codice ? ' selected' : '') + '>' + esc(x.nome) + (x.testo_standard_richiesta ? ' ✓' : '') + (x.attiva ? '' : ' (spenta)') + '</option>';
      }).join('') +
    '</select></div>' +
    (l ? htmlTestoStandardLav(l, 'tsr') : '<div class="empty">Nessuna lavorazione nel catalogo.</div>') +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">' +
      (l ? '<button type="button" class="btn p" onclick="salvaTestoStandardRichiesta()">💾 Salva testo</button>' : '') +
      '<button type="button" class="btn" onclick="closeM(\'m-testi-fornitori\')">Chiudi</button>' +
    '</div></div>';
}

async function salvaTestoStandardRichiesta() {
  const l = lavorazioneTestiFornitori();
  if (!l || !ge('tsr-testo-standard')) return;
  const err = await aggiornaRigaLav('lavorazioni', l.id, { testo_standard_richiesta: v('tsr-testo-standard').trim() || null });
  if (err) { toast('Testo non salvato: ' + erroreCatalogoLav(err), 'err'); return; }
  await caricaCatalogoLavorazioni(true);
  disegnaTestiStandardRichiesta();
  toast('Testo salvato: vale per le prossime richieste ai fornitori', 'ok');
}
