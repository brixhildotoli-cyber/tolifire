// =====================================================================
// F9.1 — DICHIARAZIONE DI CORRETTA MESSA IN OPERA (passo 12).
// La segreteria (o il titolare), con la commessa in "fine lavori",
// genera il PDF della dichiarazione dai dati già presenti nel
// gestionale, SENZA riscriverli: committente e sede (clienti,
// sedi_cliente), riferimenti della commessa (codice, preventivo,
// progetto), periodo dei lavori (inizio dal faldone, sql/33; fine dallo
// storico, sql/28), lavorazioni e prodotti dalle voci del preventivo
// accettato SENZA prezzi (scheda_cantiere_commessa, sql/34) e, se ci
// sono, dalle voci dei lavori extra accettati (sql/38) e dagli ordini ai
// fornitori (sql/30); certificati caricati sul preventivo
// (preventivi_certificati) e nella cartella "Certificati" della commessa
// (sql/29). Classi di resistenza al fuoco (REI, EI...), reazione al
// fuoco, classi degli estintori, norme UNI/EN e omologazioni si leggono
// dalle descrizioni delle voci, se scritte lì: nessun campo nuovo.
// Prima di generare si possono solo togliere voci, scrivere note,
// indicare il nome del responsabile tecnico e adattare testo e
// riferimenti normativi (predefiniti, da confermare da Toli).
// Il PDF si scarica e si salva nella cartella "Chiusura" della commessa
// (bucket commesse-documenti, registra_documento_commessa di sql/29),
// come il PDF dell'ordine di js/27.
// Box cmd-dichiarazione nella scheda della commessa (js/26), finestra
// m-dichiarazione-posa. Nessun SQL nuovo. Le fonti assenti si ignorano.
// F21.1 (js/169, con sql/345): il responsabile tecnico si propone dai
// firmatari abilitati (tipo dichiarazione_posa); abilitazione scaduta o
// nessuno registrato = campo vuoto e avviso giallo, il nome si scrive a mano.
// F21.2 (modelli PDF corretta posa e DiCo):
//   - la dichiarazione di corretta messa in opera riporta anche i DATI PER
//     POSIZIONE P-xx (F20.1, sql/171; F20.6, sql/174; differenze F20.8,
//     sql/176): ubicazione, lavorazione, misura (reale se il cantiere l'ha
//     segnalata), classe con la fonte, prodotto con matricola o lotto e DoP
//     (righe d'ordine collegate alla posizione, sql/145 e 171), checklist,
//     data e posatore, differenze; le FOTO della checklist in un allegato
//     fotografico; revisione e data di emissione stampate;
//   - SECONDO MODELLO: la DiCo D.M. 37/08 (dichiarazione di conformità), con
//     il motore unico dei PDF (js/00, modello 'dico_37_08'), gli allegati
//     obbligatori cercati nel fascicolo e la relazione dei materiali in
//     Allegato A; firmatario abilitato «dichiarazione_conformita» (sql/345);
//   - quello che manca è un avviso giallo o un «manca» nell'elenco, MAI un
//     blocco; per la SCIA ai VV.F. resta la modulistica ufficiale (nota);
//   - l'ingegnere (non apre le commesse) prepara e scarica i due PDF dalla
//     pagina «📜 Certificati» con sql/346 (dichiarazioni_dati_commessa);
//     senza sql/346 per lui non cambia niente.
//   Testi della DiCo e note: TUTTI in TESTI_DICO e TESTO_NOTA_SCIA qui
//   sotto, DA VERIFICARE con il consulente o con Toli (docs/commessa.md).
// F21.6 (con sql/351, js/173): DICHIARAZIONE PARZIALE della corretta posa.
//   Una posizione P-xx non spuntata è ESCLUSA: sotto compare il motivo da
//   una lista (proposto da quello che manca: porta senza DoP = «manca il
//   certificato») e una nota; il PDF diventa «DICHIARAZIONE PARZIALE» con la
//   tabella delle posizioni escluse e il motivo stampato. Senza motivo:
//   avviso giallo e conferma, mai blocco (nel PDF «motivo non indicato»).
//   Salvando nella cartella Chiusura l'elenco si registra sul documento
//   finale (registraEsclusioniDichiarazione di js/173). Senza sql/351 la
//   finestra e il PDF sono quelli di prima.
// F21.9 (con sql/356, js/175): REVISIONI del documento finale. Dopo una
//   «🔁 Nuova revisione» (documento già firmato) la finestra e il PDF usano il
//   numero stampato sempre più alto di quello del PDF sostituito e il PDF
//   stampa sotto il titolo quale revisione sostituisce e perché. Senza
//   sql/356 come prima.
// =====================================================================

// F21.6: motivi dell'esclusione di una posizione (stessa lista di sql/351)
const MOTIVI_ESCLUSIONE_POSIZIONE = [
  ['manca_certificato', 'Manca il certificato o la DoP del prodotto'],
  ['manca_matricola', 'Manca la matricola o il lotto'],
  ['posa_incompleta', 'Posa non completata (checklist incompleta)'],
  ['non_posata', 'Non ancora posata'],
  ['differenza_aperta', 'Differenza dal cantiere da decidere'],
  ['coperta_altra_dichiarazione', 'Coperta da altra dichiarazione (es. DiCo dell\'impianto)'],
  ['altro', 'Altro (scrivi il motivo)']
];
// Esclusa «coperta da altra dichiarazione» (commesse miste): nel PDF tra le
// escluse, ma NON resta aperta (niente promemoria, niente soglia del titolare)
const MOTIVO_ESCLUSIONE_COPERTA = 'coperta_altra_dichiarazione';
const TESTO_ESCLUSE_DICHIARAZIONE =
  'Le posizioni elencate sono escluse dalla presente dichiarazione per il motivo indicato e non sono oggetto delle dichiarazioni che precedono: ' +
  'saranno dichiarate con un documento successivo, quando il motivo sarà risolto.';

function nomeMotivoEsclusione(m) {
  const x = MOTIVI_ESCLUSIONE_POSIZIONE.find(function(r) { return r[0] === m; });
  return x ? x[1] : '';
}
// Motivo proposto da quello che manca nella posizione (si può cambiare);
// impianto con la DiCo (rilevazione, spegnimento) = coperta dalla DiCo
function motivoPropostoEsclusione(r) {
  const d = dichiarazionePosaAperta;
  if (r && d && (d.famiglieDico || []).includes(r.famiglia)) return MOTIVO_ESCLUSIONE_COPERTA;
  const m = (r && r.manca) || [];
  const ha = function(re) { return m.some(function(x) { return re.test(x); }); };
  if (ha(/^DoP$|prodotto collegato/)) return 'manca_certificato';
  if (ha(/matricola o lotto/)) return 'manca_matricola';
  if (ha(/^checklist incompleta/)) return 'posa_incompleta';
  if (ha(/^checklist di posa$/)) return 'non_posata';
  if (ha(/classe da ricontrollare/)) return 'differenza_aperta';
  return '';
}
function posizioniEscluseDichiarazione(d) {
  if (!d || !d.parzialeAttiva) return [];
  return (d.posizioni || []).filter(function(r) { return !r.incluso; });
}

// Quantità di una voce (lavorazioni, prodotti) nella dichiarazione PARZIALE:
// senza le posizioni escluse. Voce d'ordine collegata a una posizione
// esclusa = tolta. Voce del preventivo: se la quantità è il totale delle
// posizioni di una lavorazione (es. 3 pz = 3 porte del rilievo) si tolgono
// le escluse di quella lavorazione; con più lavorazioni dello stesso totale
// decide il nome (porte, rilevazione...). Le altre voci restano come sono.
// La dichiarazione completa non passa di qui.
function famigliaDiVoceParziale(r, totali) {
  const q = Number(r.quantitaNumero);
  if (!(q > 0)) return null;
  let cand = Object.keys(totali).filter(function(f) { return Math.abs(totali[f].totale - q) < 1e-9; });
  if (cand.length > 1) {
    const testo = String(r.descrizione || '').toLowerCase();
    cand = cand.filter(function(f) {
      return [f, totali[f].nome].some(function(n) {
        const radice = String(n || '').toLowerCase().split(/[^a-zà-ÿ]+/).filter(function(x) { return x.length >= 4; })[0];
        return radice && testo.indexOf(radice.slice(0, 4)) >= 0;
      });
    });
  }
  return cand.length === 1 ? cand[0] : null;
}
function righeVociParziale(righe, d) {
  const escluse = posizioniEscluseDichiarazione(d);
  if (!escluse.length) return righe;
  const codiciEsclusi = escluse.map(function(r) { return r.codice; });
  const totali = {};
  (d.posizioni || []).forEach(function(p) {
    const t = totali[p.famiglia] = totali[p.famiglia] || { totale: 0, escluse: 0, nome: p.lavorazione };
    const n = Number(p.quantita) > 0 ? Number(p.quantita) : 1;
    t.totale += n;
    if (!p.incluso) t.escluse += n;
  });
  const out = [];
  righe.forEach(function(r) {
    if (r.posizioneCodice) {
      if (codiciEsclusi.includes(r.posizioneCodice)) return;
      out.push(r);
      return;
    }
    const f = famigliaDiVoceParziale(r, totali);
    if (!f || !totali[f].escluse) { out.push(r); return; }
    const resto = Math.round((Number(r.quantitaNumero) - totali[f].escluse) * 1000) / 1000;
    if (resto <= 0) return;
    out.push(Object.assign({}, r, { quantita: quantitaDichiarazionePosa(resto) }));
  });
  return out;
}

// Chi genera la dichiarazione (passo 12). Capo tecnico: da decidere (Toli).
const RUOLI_DICHIARAZIONE_POSA = ['titolare', 'segreteria'];
const STATI_DICHIARAZIONE_POSA = ['fine_lavori', 'chiusa'];
const PREFISSO_FILE_DICHIARAZIONE_POSA = 'Dichiarazione_messa_in_opera_';

// Testi predefiniti, modificabili nella finestra prima di generare.
// DA CONFERMARE DA TOLI (testo e riferimenti normativi).
const TESTO_DICHIARAZIONE_POSA_PREDEFINITO =
  'La sottoscritta impresa TOLI FIRE, nella persona del responsabile tecnico sottoscritto, ' +
  'DICHIARA che, presso il luogo dei lavori sopra indicato e nell\'ambito della commessa indicata, ' +
  'le lavorazioni e i prodotti elencati nel presente documento sono stati posati in opera e installati ' +
  'a regola d\'arte, secondo le istruzioni del fabbricante e nel rispetto delle condizioni previste ' +
  'dalle relative certificazioni, rapporti di classificazione, omologazioni e schede tecniche, ' +
  'nonché della normativa di prevenzione incendi applicabile, di cui si richiamano i principali riferimenti.';

const NORMATIVA_DICHIARAZIONE_POSA_PREDEFINITA = [
  '- D.M. 3 agosto 2015 e s.m.i. – Norme tecniche di prevenzione incendi (Codice di prevenzione incendi);',
  '- D.M. 7 agosto 2012 – Documentazione tecnica allegata alle istanze di prevenzione incendi (certificazioni e dichiarazioni di corretta posa in opera);',
  '- D.M. 16 febbraio 2007 – Classificazione di resistenza al fuoco di prodotti ed elementi costruttivi;',
  '- D.M. 21 giugno 2004 – Porte ed altri elementi di chiusura resistenti al fuoco (ove applicabile);',
  '- Regolamento (UE) n. 305/2011 e Regolamento (UE) 2024/3110 – Prodotti da costruzione e marcatura CE (ove applicabile);',
  '- D.M. 1 settembre 2021 – Controllo e manutenzione di impianti, attrezzature e altri sistemi di sicurezza antincendio;',
  '- D.M. 2 settembre 2021 – Gestione della sicurezza antincendio in esercizio e in emergenza.'
].join('\n');

const TESTO_LIMITI_DICHIARAZIONE_POSA =
  'La presente dichiarazione riguarda esclusivamente le lavorazioni e i prodotti sopra elencati, ' +
  'forniti e/o posati in opera da TOLI FIRE nell\'ambito della commessa indicata. Non riguarda opere, ' +
  'prodotti o impianti preesistenti o di terzi, né eventuali manomissioni o modifiche successive alla posa.';

// ── F21.2: testi in un punto solo (DA VERIFICARE con il consulente o Toli) ──
// Nota sulla SCIA: UNA frase sola, stampata in fondo alla corretta posa e
// usata come testo 'nota_scia' della DiCo (TESTI_DICO.nota_scia qui sotto).
const TESTO_NOTA_SCIA =
  'Per la SCIA ai Vigili del Fuoco resta obbligatoria la modulistica ufficiale (es. DICH.PROD, PIN 2.3): ' +
  'questa dichiarazione dell\'impresa installatrice la accompagna, non la sostituisce.';
// Testi fissi della DiCo: uguali a quelli che sql/346 mette in modelli_pdf
// (lì il titolare li cambia da Impostazioni > 🧾 Modelli dei PDF). Ogni frase
// con valore legale stampata nella DiCo sta qui (leggiDati usa solo questi).
const TESTI_DICO = {
  impresa_settore: { etichetta: 'Settore in cui opera l\'impresa', testo: 'impianti di protezione antincendio' },
  impresa_registro: { etichetta: 'Iscrizione nel registro delle imprese (Camera di commercio di ..., n. ...)', testo: '' },
  impresa_albo: { etichetta: 'Iscrizione all\'albo delle imprese artigiane (se c\'è)', testo: '' },
  dichiarante_qualita: { etichetta: 'Il dichiarante firma in qualità di', testo: 'titolare o legale rappresentante' },
  dichiara: { etichetta: 'Dichiara', testo:
    'DICHIARA, sotto la propria personale responsabilità, che l\'impianto è stato realizzato in modo conforme alla regola dell\'arte, ' +
    'secondo quanto previsto dal D.M. 22 gennaio 2008, n. 37, tenuto conto delle condizioni di esercizio e degli usi a cui è destinato l\'edificio, avendo in particolare:\n' +
    '- rispettato il progetto indicato qui sotto (ove previsto);\n' +
    '- seguito la norma tecnica applicabile all\'impiego indicata qui sotto;\n' +
    '- installato componenti e materiali costruiti a regola d\'arte e adatti al luogo di installazione (Allegato A);\n' +
    '- controllato l\'impianto ai fini della sicurezza e della funzionalità con esito positivo, avendo eseguito le verifiche richieste dalle norme e dalle disposizioni di legge.' },
  componenti: { etichetta: 'In particolare: componenti e materiali', testo: 'vedi Allegato A (relazione con le tipologie dei materiali utilizzati)' },
  controllo: { etichetta: 'In particolare: controllo dell\'impianto', testo: 'verifiche di sicurezza e funzionalità eseguite con esito positivo' },
  declina: { etichetta: 'Declina', testo:
    'DECLINA ogni responsabilità per sinistri a persone o a cose derivanti da manomissione dell\'impianto da parte di terzi ovvero da carenze di manutenzione o riparazione.' },
  nota_scia: { etichetta: 'Nota', testo: TESTO_NOTA_SCIA }
};
const TIPI_INTERVENTO_DICO = [['nuovo', 'nuovo impianto'], ['trasformazione', 'trasformazione'], ['ampliamento', 'ampliamento'],
  ['manutenzione_straordinaria', 'manutenzione straordinaria'], ['altro', 'altro']];
const USI_EDIFICIO_DICO = [['industriale', 'industriale'], ['civile', 'civile'], ['commercio', 'commercio'], ['altri_usi', 'altri usi']];
// Lavorazioni del catalogo con la DiCo (documento_finale dico_37_08, sql/75)
const IMPIANTI_DICO = {
  rilevazione_incendi: 'impianto di rilevazione e segnalazione incendi',
  impianti_spegnimento: 'impianto di spegnimento incendi'
};
// Allegati obbligatori della DiCo: chiave, testo, nomi di file che lo fanno trovare
const ALLEGATI_DICO = [
  { chiave: 'progetto', testo: 'Progetto (ove previsto)', cerca: /progett|elaborat|tavol|relazione[\s_-]?tecnica/i },
  { chiave: 'relazione', testo: 'Relazione con le tipologie dei materiali utilizzati' },
  { chiave: 'schema', testo: 'Schema dell\'impianto realizzato', cerca: /schema|unifilar|planimetr|as[\s_-]?built|layout/i },
  { chiave: 'precedenti', testo: 'Riferimento a dichiarazioni di conformità precedenti o parziali, già esistenti' },
  { chiave: 'requisiti', testo: 'Copia del certificato di riconoscimento dei requisiti tecnico-professionali' }
];
const PREFISSO_FILE_DICO = 'DiCo_37-08_';
// Luogo stampato accanto alla firma: la città della sede dell'impresa (da confermare con Erika)
const LUOGO_FIRMA_DICHIARAZIONI = String(TOLI_PDF_AZIENDA.indirizzo || '').trim().split(' ').pop() || '';

let commessaDichiarazionePosa = null;  // commessa del box
let dichiarazionePosaAperta = null;    // dati della finestra

// ── Chi e quando ────────────────────────────────────────────────────
function puoGenerareDichiarazionePosa(commessa) {
  return !!commessa && RUOLI_DICHIARAZIONE_POSA.includes(ROLE) &&
    statiCommessaDisponibili === true && STATI_DICHIARAZIONE_POSA.includes(commessa.stato);
}

// Salvataggio nella cartella: stesse regole di registra_documento_commessa.
function puoSalvareDichiarazionePosa(commessa) {
  if (typeof documentiCommessaDisponibili === 'undefined' || documentiCommessaDisponibili !== true) return false;
  return typeof puoCaricareDocumentiCommessa === 'function' && puoCaricareDocumentiCommessa(commessa);
}

function dichiarazioniPosaSalvate(commessa, prefisso, documenti) {
  if (!documenti && (typeof documentiCommessaAperta === 'undefined' || !commessa)) return [];
  return (documenti || documentiCommessaAperta || []).filter(function(d) {
    return d.cartella === 'chiusura' && String(d.nome_file || '').indexOf(prefisso || PREFISSO_FILE_DICHIARAZIONE_POSA) === 0;
  });
}

// ── Box nella scheda della commessa (chiamata da js/26) ─────────────
async function caricaDichiarazioneCommessa(commessa) {
  const box = ge('cmd-dichiarazione');
  if (!box) return;
  box.innerHTML = '';
  commessaDichiarazionePosa = null;
  if (!puoGenerareDichiarazionePosa(commessa)) return;
  commessaDichiarazionePosa = commessa;

  const salvate = dichiarazioniPosaSalvate(commessa);
  const saleDico = dichiarazioniPosaSalvate(commessa, PREFISSO_FILE_DICO);
  const salva = puoSalvareDichiarazionePosa(commessa);

  box.innerHTML = `
    <div class="card">
      <div style="font-size:14px;font-weight:700">📄 Dichiarazione di corretta messa in opera</div>
      <div style="font-size:12px;color:var(--m);margin-top:2px">
        PDF precompilato con committente, sede, lavorazioni, prodotti e certificati della commessa (senza prezzi).
        Prima di generarlo puoi solo togliere voci e aggiungere note.
      </div>
      ${salvate.length ? `
        <div style="font-size:13px;margin-top:8px">✅ ${salvate.length === 1 ? 'Una dichiarazione salvata' : salvate.length + ' dichiarazioni salvate'} nella cartella Chiusura
          (ultima: ${esc(new Date(salvate[0].caricato_il).toLocaleDateString('it-IT'))}${salvate[0].caricato_da_nome ? ', ' + esc(salvate[0].caricato_da_nome) : ''}).</div>
        ${typeof arricchisciFirme === 'function' ? salvate.map(function(d) {
          // F19.13 (sql/164, js/117): approvazione del titolare e PDF firmato
          return '<div style="font-size:12px;padding:6px 0;border-top:0.5px solid var(--bo)">📄 ' + esc(d.nome_file) + ' · ' + esc(new Date(d.caricato_il).toLocaleDateString('it-IT')) +
            '<div data-firma-doc="' + esc(d.id) + '" data-firma-tipo="dichiarazione_posa" data-firma-path="' + esc(d.storage_path) + '" data-firma-cartella="chiusura" data-firma-commessa="' + esc(commessa.id) + '"></div></div>';
        }).join('') : ''}
      ` : `
        <div style="font-size:13px;margin-top:8px;color:var(--a)">⚠️ Nessuna dichiarazione ancora salvata nella cartella Chiusura.</div>
      `}
      ${!salva && typeof documentiCommessaDisponibili !== 'undefined' && documentiCommessaDisponibili !== true
        ? '<div style="font-size:11px;color:var(--m);margin-top:4px">La cartella documenti non è attiva: il PDF si può solo scaricare.</div>' : ''}
      ${!salva && commessa.stato === 'chiusa' && ROLE !== 'titolare'
        ? '<div style="font-size:11px;color:var(--m);margin-top:4px">Commessa chiusa: il PDF si può scaricare; salvarlo nella cartella lo può fare solo il titolare.</div>' : ''}
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
        <button class="btn sm p" id="cmd-dichiarazione-apri" onclick="apriDichiarazionePosa()">📄 ${salvate.length ? 'Genera di nuovo la dichiarazione' : 'Prepara la dichiarazione'}</button>
      </div>
    </div>
    <div class="card" style="margin-top:8px">
      <div style="font-size:14px;font-weight:700">⚡ Dichiarazione di conformità (D.M. 37/08)</div>
      <div style="font-size:12px;color:var(--m);margin-top:2px">
        Per gli impianti (rilevazione e segnalazione incendi, spegnimento): PDF precompilato con impresa, committente, impianto,
        allegati obbligatori trovati nel fascicolo e relazione dei materiali posati. Quello che manca compare in giallo.
      </div>
      ${saleDico.length ? `<div style="font-size:13px;margin-top:8px">✅ ${saleDico.length === 1 ? 'Una DiCo salvata' : saleDico.length + ' DiCo salvate'} nella cartella Chiusura
        (ultima: ${esc(new Date(saleDico[0].caricato_il).toLocaleDateString('it-IT'))}).</div>` : ''}
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
        <button class="btn sm" id="cmd-dico-apri" onclick="apriDiCoCommessa()">⚡ ${saleDico.length ? 'Genera di nuovo la DiCo' : 'Prepara la DiCo'}</button>
      </div>
    </div>
  `;  if (typeof arricchisciFirme === 'function') arricchisciFirme(box).catch(function(e) { console.warn('Firme della dichiarazione:', e); });
}

// ── Classificazioni lette dalle descrizioni ─────────────────────────
// Solo ciò che è già scritto nella voce: nessun dato inventato.
function classificazioniDaDescrizione(testo) {
  const t = String(testo || '');
  const trovate = [];
  function aggiungi(x) {
    const pulito = String(x).replace(/\s+/g, ' ').trim();
    if (pulito && !trovate.some(function(y) { return y.toUpperCase() === pulito.toUpperCase(); })) trovate.push(pulito);
  }
  // Resistenza al fuoco (D.M. 16/02/2007): REI 60, EI 120, EI2 60-C, E 30-Sa.
  // Sigle solo in maiuscolo ("e 30" nel testo non è una classe).
  const resistenza = /\b(REI|REW|EI[12]?|EW|RE|R|E)\s?-?\s?(15|20|30|45|60|90|120|180|240)((?:\s?-\s?(?:Sa|S200|S|C[0-5]?|M))*)(?![0-9A-Za-z])/g;
  let m;
  while ((m = resistenza.exec(t)) !== null) {
    aggiungi(m[1] + ' ' + m[2] + m[3].replace(/\s/g, ''));
  }
  // Reazione al fuoco (euroclassi): A2-s1,d0, Bfl-s1,d0...
  (t.match(/\b(A1|A2|B|C|D|E)(fl|ca)?\s?-\s?s[123]\s?,\s?d[012]\b/g) || []).forEach(function(x) { aggiungi('reazione al fuoco ' + x.replace(/\s/g, '')); });
  (t.match(/\bclasse\s+(A1|A2|0|1|2)\b/gi) || []).forEach(function(x) { aggiungi(x.toLowerCase()); });
  // Capacità di estinzione degli estintori: 34A 233B C
  (t.match(/\b\d{1,2}\s?A\s?\d{2,3}\s?B(\s?C)?\b/g) || []).forEach(function(x) { aggiungi('estinzione ' + x); });
  // Norme: UNI EN 1634-1, EN 3-7, UNI 10779, UNI EN 12845...
  (t.match(/\b(UNI\s?)?EN\s?(ISO\s?)?\d{1,5}(-\d+)*(:\d{4})?\b/g) || []).forEach(function(x) { aggiungi(x); });
  (t.match(/\bUNI\s?(ISO\s?)?\d{3,5}(-\d+)*(:\d{4})?\b/g) || []).forEach(function(x) { aggiungi(x); });
  if (/omologa/i.test(t)) aggiungi('omologato');
  if (/\bmarcatur[ae]\s+CE\b|\bmarcat[oaie]\s+CE\b|\bCE\b/.test(t)) aggiungi('marcatura CE');
  if (/\bDoP\b|dichiarazione di prestazione/i.test(t)) aggiungi('DoP');
  return trovate;
}

function quantitaDichiarazionePosa(q) {
  if (q === null || q === undefined || q === '') return '';
  const n = Number(q);
  if (!isFinite(n)) return String(q);
  return n.toLocaleString('it-IT', { maximumFractionDigits: 3 });
}

// Una voce del preventivo (o del lavoro extra) va tra i prodotti o tra
// le lavorazioni; noli, trasporti e la stessa dichiarazione non spuntati.
function rigaVoceDichiarazionePosa(voce, origine) {
  const descrizione = String(voce.descrizione || '').trim();
  const categoria = voce.categoria || 'altro';
  const prodotto = categoria === 'materiale';
  const accessoria = ['nolo', 'trasporto'].includes(categoria) ||
    /dichiarazion|certificazion|pratica|sopralluogo|progettazion/i.test(descrizione);
  return {
    gruppo: prodotto ? 'prodotti' : 'lavorazioni',
    descrizione: descrizione,
    quantita: quantitaDichiarazionePosa(voce.quantita),
    quantitaNumero: Number(voce.quantita),
    unita: voce.unita_misura || '',
    categoria: categoria,
    origine: origine,
    fornitore: '',
    classi: classificazioniDaDescrizione(descrizione),
    incluso: !accessoria
  };
}

// ── Finestra ────────────────────────────────────────────────────────
// Stessa finestra (m-dichiarazione-posa) per i due documenti: tipo 'posa'
// (dichiarazione di corretta messa in opera, come prima) o 'dico' (F21.2).
async function apriDichiarazionePosa() { return apriDichiarazioneCommessa('posa'); }
async function apriDiCoCommessa() { return apriDichiarazioneCommessa('dico'); }

async function apriDichiarazioneCommessa(tipo) {
  const commessa = commessaDichiarazionePosa;
  if (!commessa || !puoGenerareDichiarazionePosa(commessa)) return;

  const bottone = ge(tipo === 'dico' ? 'cmd-dico-apri' : 'cmd-dichiarazione-apri');
  if (bottone) bottone.disabled = true;

  const [cantiereOk, faldoneOk, extraOk, ordiniOk, firmatario, posizioniOk, posaOk, differenzeOk] = await Promise.all([
    typeof verificaDatiCantiereDisponibili === 'function' ? verificaDatiCantiereDisponibili() : false,
    typeof verificaFaldoneDisponibile === 'function' ? verificaFaldoneDisponibile() : false,
    typeof verificaLavoriExtraDisponibili === 'function' ? verificaLavoriExtraDisponibili() : false,
    typeof verificaOrdiniFornitoriDisponibili === 'function' ? verificaOrdiniFornitoriDisponibili() : false,
    typeof firmatarioPerDocumento === 'function'
      ? firmatarioPerDocumento(tipo === 'dico' ? 'dichiarazione_conformita' : 'dichiarazione_posa').catch(function(e) { return { attivo: true, nome: '', avvisi: ['Firmatari abilitati non letti: ' + e.message + '. Scrivi il nome a mano.'] }; })
      : { attivo: false },
    typeof verificaPosizioniCantiereDisponibili === 'function' ? verificaPosizioniCantiereDisponibili() : false,
    typeof verificaChecklistPosaDisponibile === 'function' ? verificaChecklistPosaDisponibile() : false,
    typeof verificaDifferenzeDisponibili === 'function' ? verificaDifferenzeDisponibili() : false
  ]);

  const colonne = [faldoneOk ? 'data_inizio' : '', cantiereOk ? 'cantiere_piano_zona' : ''].filter(Boolean).join(', ');

  const [rCliente, rSede, rScheda, rDati, rFine, rExtra, rOrdini, rPosizioni, rPosa, rLotti, rDifferenze, rImpresa, rImpostazioni] = await Promise.all([
    commessa.cliente_id
      ? db.from('clienti').select('ragione_sociale, piva, codice_fiscale, indirizzo, cap, citta, provincia').eq('id', commessa.cliente_id).maybeSingle()
      : null,
    commessa.sede_id
      ? db.from('sedi_cliente').select('nome, tipo, via, civico, cap, citta, provincia').eq('id', commessa.sede_id).maybeSingle()
      : null,
    cantiereOk
      ? db.rpc('scheda_cantiere_commessa', { p_commessa_id: commessa.id })
      : (commessa.preventivo_id
          ? db.from('preventivi_voci').select('categoria, descrizione, unita_misura, quantita').eq('preventivo_id', commessa.preventivo_id).order('ordinamento', { ascending: true }).order('creato_il', { ascending: true })
          : null),
    colonne ? db.from('commesse').select(colonne).eq('id', commessa.id).maybeSingle() : null,
    db.from('commesse_storico').select('cambiato_il').eq('commessa_id', commessa.id).eq('a_stato', 'fine_lavori')
      .order('cambiato_il', { ascending: false }).limit(1),
    extraOk ? db.rpc('voci_lavori_extra_commessa', { p_commessa_id: commessa.id }) : null,
    ordiniOk
      ? db.from('ordini_fornitori')
        .select('codice, numero, stato, fornitore_ragione_sociale, ordini_fornitori_voci(posizione, descrizione, unita_misura, quantita' + (posizioniOk ? ', posizione_codice' : '') + ')')
        .eq('commessa_id', commessa.id)
        .order('numero', { ascending: true })
      : null,
    // F21.2: dati per posizione (sql/171, 174, 176) e righe d'ordine con lotto e DoP (sql/145, 171)
    posizioniOk ? db.rpc('posizioni_cantiere_commessa', { p_commessa_id: commessa.id }) : null,
    posaOk ? db.rpc('checklist_posa_commessa', { p_commessa_id: commessa.id }) : null,
    posizioniOk && ordiniOk
      ? db.from('ordini_fornitori')
        .select('codice, numero, stato, fornitore_ragione_sociale, ordini_fornitori_voci(posizione, descrizione, lotto, posizione_codice, dop_documento_id)')
        .eq('commessa_id', commessa.id)
      : null,
    differenzeOk
      ? db.from('differenze_cantiere')
        .select('posizione_codice, tipo, stato, causale, misura_prevista, larghezza_reale, altezza_reale, scarto_cm, quantita_prevista, quantita_reale, scarto_perc, cambia_classe, descrizione_extra, decisione')
        .eq('commessa_id', commessa.id).order('numero', { ascending: true })
      : null,
    // DiCo: certificato dei requisiti (documenti dell'impresa, sql/159) e dati dell'impresa
    tipo === 'dico'
      ? db.from('documenti_team_subappalti').select('tipo, nome_file, data_rilascio, data_scadenza, caricato_il')
        .eq('impresa', true).is('sostituito_da', null).in('tipo', ['abilitazione_dm37', 'visura_camerale']).order('caricato_il', { ascending: false })
      : null,
    tipo === 'dico' ? db.from('impostazioni').select('*').eq('id', 1).maybeSingle() : null
  ]);

  if (bottone) bottone.disabled = false;
  if (commessaApertaId && commessaApertaId !== commessa.id) return;

  const avvisi = [];
  if (rCliente?.error) avvisi.push('cliente: ' + rCliente.error.message);
  if (rSede?.error) avvisi.push('sede: ' + rSede.error.message);
  if (rScheda?.error) avvisi.push('voci del preventivo: ' + rScheda.error.message);
  if (rDati?.error) avvisi.push('date dei lavori: ' + rDati.error.message);
  if (rExtra?.error) avvisi.push('lavori extra: ' + rExtra.error.message);
  if (rOrdini?.error) avvisi.push('ordini ai fornitori: ' + rOrdini.error.message);
  if (rPosizioni?.error) avvisi.push('posizioni: ' + rPosizioni.error.message);
  if (rPosa?.error) avvisi.push('checklist di posa: ' + rPosa.error.message);
  if (rLotti?.error) avvisi.push('lotti e DoP delle righe d\'ordine: ' + rLotti.error.message);
  if (rDifferenze?.error) avvisi.push('differenze dal cantiere: ' + rDifferenze.error.message);

  const scheda = rScheda && !rScheda.error ? rScheda.data : null;
  const vociPreventivo = cantiereOk ? ((scheda && scheda.lavorazioni) || []) : (scheda || []);
  const documenti = (typeof documentiCommessaAperta !== 'undefined' && documentiCommessaAperta) || [];
  const dati = (rDati && !rDati.error && rDati.data) || {};
  const fine = rFine && !rFine.error && rFine.data && rFine.data[0] ? rFine.data[0].cambiato_il : null;

  apriFinestraDichiarazione(tipo, {
    commessa: commessa,
    cliente: (rCliente && !rCliente.error && rCliente.data) || { ragione_sociale: commessa.clienti?.ragione_sociale },
    sede: (rSede && !rSede.error && rSede.data) || null,
    progetto: (scheda && cantiereOk && scheda.progetto) || null,
    dataInizio: dati.data_inizio || '',
    fine: fine,
    pianoZona: dati.cantiere_piano_zona || '',
    voci: vociPreventivo,
    vociLeggibili: cantiereOk || !!(scheda && scheda.length),
    extra: (rExtra && !rExtra.error && rExtra.data) || [],
    ordini: (rOrdini && !rOrdini.error && rOrdini.data) || [],
    certificatiPreventivo: (scheda && cantiereOk && scheda.certificati) || [],
    allegatiProgetto: (scheda && cantiereOk && scheda.allegati) || [],
    schedeRilievo: (scheda && cantiereOk && scheda.schede_rilievo) || [],
    documenti: documenti,
    posizioni: posizioniOk && rPosizioni && !rPosizioni.error ? rPosizioni.data : null,
    posa: posaOk && rPosa && !rPosa.error ? rPosa.data : null,
    lotti: (rLotti && !rLotti.error && rLotti.data) || [],
    differenze: (rDifferenze && !rDifferenze.error && rDifferenze.data) || [],
    documentiImpresa: (rImpresa && !rImpresa.error && rImpresa.data) || [],
    impostazioni: (rImpostazioni && !rImpostazioni.error && rImpostazioni.data) || {},
    firmatario: firmatario && firmatario.attivo ? firmatario : null,
    avvisi: avvisi,
    soloScarica: false
  });
}

// Dati comuni → finestra. f = fonti lette (dalla commessa o, per
// l'ingegnere, dalla RPC dichiarazioni_dati_commessa di sql/346).
async function apriFinestraDichiarazione(tipo, f) {
  const commessa = f.commessa;
  const righe = [];
  (f.voci || []).forEach(function(voce) {
    if (String(voce.descrizione || '').trim()) righe.push(rigaVoceDichiarazionePosa(voce, 'preventivo'));
  });
  (f.extra || []).forEach(function(x) {
    (x.voci || []).forEach(function(voce) {
      if (!String(voce.descrizione || '').trim()) return;
      const r = rigaVoceDichiarazionePosa(voce, 'extra');
      r.descrizione = r.descrizione + ' (lavoro extra n. ' + x.numero + ')';
      righe.push(r);
    });
  });
  // Voci degli ordini ai fornitori: spesso ripetono i materiali del
  // preventivo, quindi non spuntate (servono per indicare il fornitore).
  (f.ordini || []).forEach(function(o) {
    if (o.stato === 'annullato') return;
    (o.ordini_fornitori_voci || []).slice().sort(function(a, b) { return a.posizione - b.posizione; }).forEach(function(voce) {
      const descrizione = String(voce.descrizione || '').trim();
      if (!descrizione) return;
      righe.push({
        gruppo: 'prodotti',
        descrizione: descrizione,
        quantita: quantitaDichiarazionePosa(voce.quantita),
        unita: voce.unita_misura || '',
        categoria: 'materiale',
        origine: 'ordine',
        fornitore: o.fornitore_ragione_sociale || '',
        riferimento: 'ordine ' + o.codice,
        quantitaNumero: Number(voce.quantita),
        posizioneCodice: voce.posizione_codice || '',
        classi: classificazioniDaDescrizione(descrizione),
        incluso: false
      });
    });
  });

  // Certificati: del preventivo (sql/34) e della cartella della commessa.
  const certificati = [];
  (f.certificatiPreventivo || []).forEach(function(c) {
    certificati.push({ nome: c.nome_file, dettaglio: 'caricato sul preventivo', incluso: true });
  });
  (f.documenti || [])
    .filter(function(d) { return d.cartella === 'certificati'; })
    .forEach(function(d) {
      if (certificati.some(function(c) { return c.nome === d.nome_file; })) return;
      certificati.push({ nome: d.nome_file, dettaglio: d.nota || 'cartella Certificati della commessa', incluso: true });
    });

  const fine = f.fine;
  const prefisso = tipo === 'dico' ? PREFISSO_FILE_DICO : PREFISSO_FILE_DICHIARAZIONE_POSA;
  dichiarazionePosaAperta = {
    tipo: tipo,
    commessa: commessa,
    cliente: f.cliente || {},
    sede: f.sede || null,
    progetto: f.progetto || null,
    dataInizio: f.dataInizio || '',
    dataFine: fine ? new Date(fine).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }) : '',
    pianoZona: f.pianoZona || '',
    righe: righe,
    certificati: certificati,
    vociLeggibili: f.vociLeggibili,
    avvisi: f.avvisi || [],
    firmatario: f.firmatario || null,
    documenti: f.documenti || [],
    // F21.2: posizioni P-xx con i dati di posa
    posizioni: costruisciPosizioniDichiarazione({
      posizioni: f.posizioni, posa: f.posa, ordini: f.lotti, differenze: f.differenze,
      documenti: f.documenti, schede: f.schedeRilievo
    }),
    posizioniAttive: !!f.posizioni,
    posaAttiva: !!f.posa,
    fotoLeggibili: !f.soloScarica,
    revisione: dichiarazioniPosaSalvate(commessa, prefisso, f.documenti).length + 1,
    soloScarica: !!f.soloScarica,
    dico: tipo === 'dico' ? await preparaDatiDiCo(f, righe, certificati) : null,
    // F21.6: dichiarazione parziale (solo corretta posa, con sql/351)
    parzialeAttiva: tipo === 'posa' && !!f.posizioni && typeof verificaDichiarazioneParzialeDisponibile === 'function'
      ? (await verificaDichiarazioneParzialeDisponibile().catch(function() { return false; })) === true : false
  };
  const d = dichiarazionePosaAperta;
  // F21.9 (js/175, con sql/356): nuova revisione del documento finale già
  // firmato: il numero stampato resta quello di sempre (file salvati + 1) ma
  // sempre più alto di quello stampato sul PDF sostituito; il PDF dice quale
  // revisione sostituisce (numero e data come stampati) e perché. Senza
  // sql/356 come prima.
  if (typeof leggiRevisioneDocumentoFinale === 'function') {
    const rev = await leggiRevisioneDocumentoFinale(commessa.id, tipo === 'dico' ? 'dico_37_08' : 'corretta_posa', f.documenti, prefisso, d.revisione)
      .catch(function() { return null; });
    if (rev) { d.revisioneDocumento = rev; d.revisione = Math.max(Number(d.revisione) || 1, rev.numero); }
  }
  // Lavorazioni con la DiCo (rilevazione, spegnimento + schede con la DiCo)
  const famiglieDico = Object.keys(IMPIANTI_DICO);
  (f.schedeRilievo || []).forEach(function(s) { if (s.documento_finale === 'dico_37_08' && !famiglieDico.includes(s.famiglia)) famiglieDico.push(s.famiglia); });
  d.famiglieDico = famiglieDico;
  // DiCo: spuntate solo le posizioni delle lavorazioni con la DiCo (rilevazione,
  // spegnimento); le altre (es. porte) restano nell'elenco da spuntare a mano
  if (tipo === 'dico') {
    d.posizioni.forEach(function(r) { r.incluso = famiglieDico.includes(r.famiglia); });
  }

  ge('dmo-titolo').textContent = tipo === 'dico' ? '⚡ Dichiarazione di conformità (D.M. 37/08)' : '📄 Dichiarazione di corretta messa in opera';
  ge('dmo-sottotitolo').textContent = 'Commessa ' + commessa.codice +
    (commessa.clienti?.ragione_sociale ? ' · ' + commessa.clienti.ragione_sociale : '') +
    (commessa.titolo ? ' · ' + commessa.titolo : '') + ' · revisione ' + d.revisione;
  ge('dmo-testi-posa').style.display = tipo === 'dico' ? 'none' : '';
  ge('dmo-dico').style.display = tipo === 'dico' ? '' : 'none';
  ge('dmo-testo').value = TESTO_DICHIARAZIONE_POSA_PREDEFINITO;
  ge('dmo-normativa').value = NORMATIVA_DICHIARAZIONE_POSA_PREDEFINITA;
  ge('dmo-note').value = '';
  ge('dmo-responsabile').value = d.firmatario ? d.firmatario.nome : '';
  const notaFirmatario = ge('dmo-responsabile-nota');
  if (notaFirmatario) {
    const fi = d.firmatario;
    notaFirmatario.textContent = fi && fi.nome ? 'Proposto dai firmatari abilitati: ' + fi.nome + (fi.abilitazione ? ' (' + fi.abilitazione + ')' : '') + '. Puoi cambiarlo.' : '';
    notaFirmatario.style.display = fi && fi.nome ? '' : 'none';
  }
  if (tipo === 'dico') riempiCampiDiCo(d.dico);
  const salva = !d.soloScarica && puoSalvareDichiarazionePosa(commessa);
  ge('dmo-salva').style.display = salva ? '' : 'none';
  ge('dmo-salva').disabled = false;
  ge('dmo-scarica').disabled = false;
  ge('dmo-scarica').classList.toggle('p', !salva);
  disegnaDichiarazionePosa();
  openM('m-dichiarazione-posa');
}

// ── F21.2: dati per posizione P-xx ──────────────────────────────────
// Classi scritte nei campi del rilievo (es. rei = "rei_60" → REI 60).
function classiDaDatiRilievo(dati) {
  const out = [];
  Object.keys(dati || {}).forEach(function(k) {
    if (!/rei|classe|resisten|reazion/i.test(k)) return;
    const val = dati[k];
    if (val === null || val === undefined || val === '' || typeof val === 'object') return;
    classificazioniDaDescrizione(String(val).replace(/_/g, ' ').toUpperCase()).forEach(function(c) { if (!out.includes(c)) out.push(c); });
  });
  return out;
}

function misuraRilievo(dati) {
  dati = dati || {};
  const n = function(x) { return Number(x).toLocaleString('it-IT', { maximumFractionDigits: 1 }); };
  if (dati.larghezza && dati.altezza) return n(dati.larghezza) + ' × ' + n(dati.altezza) + ' cm';
  if (dati.larghezza) return 'larghezza ' + n(dati.larghezza) + ' cm';
  if (dati.altezza) return 'altezza ' + n(dati.altezza) + ' cm';
  return '';
}

function testoDifferenzaDichiarazione(x) {
  const t = typeof testoDifferenza === 'function' ? testoDifferenza(x) : (x.descrizione_extra || x.tipo || '');
  const stato = typeof STATI_DIFFERENZA !== 'undefined' && STATI_DIFFERENZA[x.stato] ? STATI_DIFFERENZA[x.stato].testo.replace(/^[^A-Za-zÀ-ÿ]+/, '') : (x.stato || '');
  return [t, stato ? stato.toLowerCase() : ''].filter(Boolean).join(' — ');
}

// f = { posizioni (posizioni_cantiere_dati), posa (posa_dati), ordini (con
// righe: lotto, posizione_codice, dop_documento_id), differenze, documenti,
// schede (schede_rilievo con i dati) }. Una riga per posizione non tolta.
function costruisciPosizioniDichiarazione(f) {
  const schede = (f.posizioni && f.posizioni.schede) || [];
  const posaPer = {};
  ((f.posa && f.posa.posizioni) || []).forEach(function(p) { posaPer[p.codice] = p; });
  const nomiDocumenti = {};
  (f.documenti || []).forEach(function(x) { nomiDocumenti[x.id] = x.nome_file; });
  const prodottiPer = {};
  (f.ordini || []).forEach(function(o) {
    if (o.stato === 'annullato') return;
    (o.ordini_fornitori_voci || []).forEach(function(r) {
      if (!r.posizione_codice) return;
      (prodottiPer[r.posizione_codice] = prodottiPer[r.posizione_codice] || []).push({
        descrizione: String(r.descrizione || '').trim(), lotto: String(r.lotto || '').trim(),
        dop: r.dop_documento_id ? (nomiDocumenti[r.dop_documento_id] || 'DoP registrata') : '',
        fornitore: o.fornitore_ragione_sociale || '', ordine: o.codice || o.numero || ''
      });
    });
  });
  const differenzePer = {};
  (f.differenze || []).forEach(function(x) {
    if (!x.posizione_codice || x.stato === 'annullata') return;
    (differenzePer[x.posizione_codice] = differenzePer[x.posizione_codice] || []).push(x);
  });
  const datiScheda = {};
  (f.schede || []).forEach(function(s) { datiScheda[s.famiglia + '|' + s.numero] = s.dati || {}; });

  const righe = [];
  schede.forEach(function(s) {
    (s.posizioni || []).forEach(function(p) {
      if (p.tolta) return;
      const manca = [];
      const prodotti = prodottiPer[p.codice] || [];
      const differenze = differenzePer[p.codice] || [];
      // Misura: reale (differenza dal cantiere) o del rilievo
      const misuraRil = misuraRilievo(p.dati);
      const reale = differenze.filter(function(x) { return x.tipo === 'misura' && (x.larghezza_reale || x.altezza_reale); }).pop();
      let misura = misuraRil ? misuraRil + ' (rilievo)' : '';
      if (reale) {
        const n = function(x) { return x === null || x === undefined ? '?' : Number(x).toLocaleString('it-IT', { maximumFractionDigits: 1 }); };
        misura = n(reale.larghezza_reale) + ' × ' + n(reale.altezza_reale) + ' cm (misura reale dal cantiere' + (misuraRil ? '; rilievo ' + misuraRil : '') + ')';
      }
      if (!misura) manca.push('misura');
      // Classe con la fonte: rilievo della posizione → scheda di rilievo → prodotto ordinato
      let classi = classiDaDatiRilievo(p.dati), fonte = classi.length ? 'rilievo ' + p.codice : '';
      if (!classi.length) {
        classi = classiDaDatiRilievo(datiScheda[s.famiglia + '|' + s.numero]);
        if (classi.length) fonte = 'scheda di rilievo';
      }
      if (!classi.length) {
        prodotti.forEach(function(x) { classificazioniDaDescrizione(x.descrizione).forEach(function(c) { if (!classi.includes(c)) classi.push(c); }); });
        if (classi.length) fonte = 'prodotto ordinato';
      }
      if (!classi.length) manca.push('classe');
      if (differenze.some(function(x) { return x.cambia_classe; })) manca.push('classe da ricontrollare (il cantiere ha segnalato un cambio)');
      // Prodotto, matricola o lotto, DoP
      if (!prodotti.length) manca.push('prodotto collegato alla posizione (riga d\'ordine)');
      else {
        if (prodotti.some(function(x) { return !x.lotto; })) manca.push('matricola o lotto');
        if (prodotti.some(function(x) { return !x.dop; })) manca.push('DoP');
      }
      // Posa: checklist, data, posatore, foto
      const posa = posaPer[p.codice] || null;
      const punti = (posa && posa.punti) || [];
      const segnati = punti.filter(function(u) { return u.esito && u.esito !== 'da_fare'; });
      const posatori = [];
      segnati.forEach(function(u) { if (u.segnato_da_nome && !posatori.includes(u.segnato_da_nome)) posatori.push(u.segnato_da_nome); });
      const dataPosa = posa && posa.ultimo_il ? new Date(posa.ultimo_il).toLocaleDateString('it-IT') : '';
      const foto = punti.filter(function(u) { return u.foto_path; }).map(function(u) {
        return { path: u.foto_path, nome: u.nome_file || '', didascalia: p.codice + (p.ubicazione ? ' · ' + p.ubicazione : '') + ' · ' + u.punto + (u.segnato_il ? ' · ' + new Date(u.segnato_il).toLocaleDateString('it-IT') : '') };
      });
      const nonFotografabili = punti.filter(function(u) { return u.esito === 'non_fotografabile'; }).map(function(u) { return u.punto + ': non fotografabile (' + (u.motivo || 'motivo non scritto') + ')'; });
      if (!posa) manca.push('checklist di posa');
      else if (!posa.posata) manca.push('checklist incompleta (' + posa.fatti + ' su ' + posa.totale + ')');
      if (posa && !posatori.length) manca.push('posatore');
      righe.push({
        codice: p.codice, ubicazione: p.ubicazione || '', lavorazione: s.nome_lavorazione || s.famiglia || '', famiglia: s.famiglia,
        quantita: p.quantita, misura: misura, classi: classi, fonteClasse: fonte, prodotti: prodotti,
        checklist: posa ? (posa.posata ? 'completa' : 'incompleta') + ' (' + posa.fatti + '/' + posa.totale + ')' : '',
        posatori: posatori, dataPosa: dataPosa, foto: foto, nonFotografabili: nonFotografabili,
        differenze: differenze.map(testoDifferenzaDichiarazione), manca: manca, incluso: true
      });
    });
  });
  return righe;
}

function testoProdottiPosizione(r) {
  if (!r.prodotti.length) return '';
  return r.prodotti.map(function(x) {
    return [x.descrizione, x.lotto ? 'matricola/lotto ' + x.lotto : '', x.dop ? 'DoP: ' + x.dop : '', x.fornitore ? 'fornitore ' + x.fornitore : ''].filter(Boolean).join(' — ');
  }).join('\n');
}
function testoPosaPosizione(r) {
  return [r.dataPosa ? 'posata il ' + r.dataPosa : '', r.posatori.length ? 'da ' + r.posatori.join(', ') : '',
    r.checklist ? 'checklist ' + r.checklist : '', r.foto.length ? r.foto.length + (r.foto.length === 1 ? ' foto' : ' foto') : ''].filter(Boolean).join('\n');
}
// Riga della tabella "Posizioni" del PDF (con "manca: ..." in fondo)
function rigaPdfPosizione(r) {
  const note = r.differenze.concat(r.nonFotografabili);
  if (r.manca.length) note.push('manca: ' + r.manca.join(', '));
  return [
    r.codice + (r.ubicazione ? '\n' + r.ubicazione : ''),
    r.lavorazione,
    r.misura || '—',
    r.classi.length ? r.classi.join(', ') + (r.fonteClasse ? '\n(fonte: ' + r.fonteClasse + ')' : '') : '—',
    testoProdottiPosizione(r) || '—',
    testoPosaPosizione(r) || '—',
    note.join('\n')
  ];
}

// ── F21.2: dati della DiCo ──────────────────────────────────────────
async function preparaDatiDiCo(f, righe, certificati) {
  let modello = null;
  try {
    const riga = typeof leggiModelloPdf === 'function' ? await leggiModelloPdf('dico_37_08') : null;
    modello = unisciModelloPdf(MODELLI_PDF_SITO.dico_37_08, riga);
  } catch (e) { modello = unisciModelloPdf(MODELLI_PDF_SITO.dico_37_08, null); }
  const imp = f.impostazioni || {};
  // Impianto: dalle lavorazioni del rilievo con la DiCo, poi dal lavoro
  const impianti = [];
  (f.schedeRilievo || []).forEach(function(s) {
    const nome = IMPIANTI_DICO[s.famiglia] || (s.documento_finale === 'dico_37_08' ? String(s.famiglia).replace(/_/g, ' ') : '');
    if (nome && !impianti.includes(nome)) impianti.push(nome);
  });
  const lavoro = f.commessa.titolo || f.commessa.progetti_tecnici?.titolo || (f.progetto && f.progetto.titolo) || '';
  // Norme tecniche lette dalle descrizioni (UNI, EN)
  const norme = [];
  righe.forEach(function(r) { r.classi.forEach(function(c) { if (/^(UNI|EN)\b/.test(c) && !norme.includes(c)) norme.push(c); }); });
  // Allegati obbligatori trovati nel fascicolo (solo nomi di file)
  const fascicolo = (f.allegatiProgetto || []).map(function(a) { return a.nome_file; })
    .concat((f.documenti || []).filter(function(x) { return x.cartella !== 'cantiere'; }).map(function(x) { return x.nome_file; }));
  const requisiti = (f.documentiImpresa || []).slice().sort(function(a, b) { return (a.tipo === 'abilitazione_dm37' ? 0 : 1) - (b.tipo === 'abilitazione_dm37' ? 0 : 1); })[0] || null;
  const allegati = ALLEGATI_DICO.map(function(a) {
    let file = '';
    if (a.cerca) file = fascicolo.filter(function(n) { return a.cerca.test(String(n || '')); }).slice(0, 3).join(', ');
    if (a.chiave === 'relazione') file = 'Allegato A di questa dichiarazione';
    if (a.chiave === 'requisiti' && requisiti) file = requisiti.nome_file + (requisiti.data_scadenza ? ' (scadenza ' + fd(requisiti.data_scadenza) + ')' : '');
    return { chiave: a.chiave, testo: a.testo, file: file, incluso: a.chiave === 'precedenti' ? true : !!file };
  });
  return {
    modello: modello,
    impresa: {
      ragione_sociale: imp.ragione_sociale || TOLI_PDF_AZIENDA.nome,
      sede: [imp.indirizzo, [imp.cap, imp.citta].filter(Boolean).join(' ')].filter(Boolean).join(', ') || TOLI_PDF_AZIENDA.indirizzo,
      piva: imp.piva || (TOLI_PDF_AZIENDA.fiscale.match(/\d{11}/) || [''])[0],
      telefono: imp.telefono || ''
    },
    dichiarante: imp.sicurezza_datore_lavoro || '',
    impianto: impianti.length ? impianti.join(' e ') + (lavoro ? ' — ' + lavoro : '') : lavoro,
    norme: norme.join(', '),
    requisiti: requisiti,
    allegati: allegati
  };
}

function riempiCampiDiCo(x) {
  ge('dmo-dico-impianto').value = x.impianto || '';
  ge('dmo-dico-intervento').value = 'nuovo';
  ge('dmo-dico-uso').value = '';
  ge('dmo-dico-norme').value = x.norme || '';
  ge('dmo-dico-progettista').value = '';
  ge('dmo-dico-precedenti').value = 'Nessuna';
  ge('dmo-dico-dichiarante').value = x.dichiarante || '';
  const nota = ge('dmo-dico-dichiarante-nota');
  if (nota) {
    nota.textContent = x.dichiarante ? 'Proposto dal datore di lavoro di Impostazioni > Figure della sicurezza: cambialo se il legale rappresentante è un altro.' : '';
    nota.style.display = x.dichiarante ? '' : 'none';
  }
}

function spuntaAllegatoDiCo(indice, valore) {
  const a = dichiarazionePosaAperta?.dico?.allegati[indice];
  if (a) a.incluso = !!valore;
  disegnaAvvisiDichiarazione();
}

function spuntaPosizioneDichiarazione(indice, valore) {
  const r = dichiarazionePosaAperta?.posizioni[indice];
  if (r) r.incluso = !!valore;
  // F21.6: posizione tolta = esclusa, con il motivo proposto
  if (r && dichiarazionePosaAperta.parzialeAttiva) {
    if (!r.incluso && r.motivoEsclusione === undefined) r.motivoEsclusione = motivoPropostoEsclusione(r);
    const box = document.querySelector('#dmo-posizioni [data-dmo-esclusione="' + indice + '"]');
    if (box) box.innerHTML = htmlEsclusionePosizione(r, indice);
  }
  disegnaAvvisiDichiarazione();
}

// F21.6: motivo e nota sotto una posizione esclusa (solo con sql/351)
function htmlEsclusionePosizione(r, i) {
  const d = dichiarazionePosaAperta;
  if (!d || !d.parzialeAttiva || r.incluso) return '';
  const motivo = r.motivoEsclusione || '';
  return '<div style="margin:4px 0 2px 26px;padding:6px 8px;border-radius:6px;background:var(--bg2, #f8fafc)">' +
    '<div style="font-size:11px;font-weight:700;color:var(--a)">🚫 Esclusa dalla dichiarazione (parziale): motivo stampato nel PDF</div>' +
    '<select style="width:100%;margin-top:4px;font-size:12px" data-dmo-motivo="' + i + '" onchange="scegliMotivoEsclusione(' + i + ', this.value)">' +
      '<option value="">— scegli il motivo —</option>' +
      MOTIVI_ESCLUSIONE_POSIZIONE.map(function(m) { return '<option value="' + m[0] + '"' + (m[0] === motivo ? ' selected' : '') + '>' + esc(m[1]) + '</option>'; }).join('') +
    '</select>' +
    '<input type="text" style="width:100%;margin-top:4px;font-size:12px" maxlength="300" data-dmo-nota-esclusione="' + i + '" placeholder="Nota (es. certificato EI 60 non ancora arrivato)" value="' + esc(r.notaEsclusione || '') + '" oninput="scriviNotaEsclusione(' + i + ', this.value)">' +
    '</div>';
}
function scegliMotivoEsclusione(indice, valore) {
  const r = dichiarazionePosaAperta?.posizioni[indice];
  if (r) r.motivoEsclusione = valore || '';
  disegnaAvvisiDichiarazione();
}
function scriviNotaEsclusione(indice, valore) {
  const r = dichiarazionePosaAperta?.posizioni[indice];
  if (r) r.notaEsclusione = String(valore || '').slice(0, 300);
}
// Escluse senza motivo (o «altro» senza nota): solo avviso e conferma
function escluseSenzaMotivo(d) {
  return posizioniEscluseDichiarazione(d).filter(function(r) {
    return !r.motivoEsclusione || (r.motivoEsclusione === 'altro' && !String(r.notaEsclusione || '').trim());
  });
}
function testoMotivoEsclusione(r) {
  const nome = nomeMotivoEsclusione(r.motivoEsclusione);
  const nota = String(r.notaEsclusione || '').trim();
  if (r.motivoEsclusione === 'altro') return nota || 'motivo non indicato';
  return [nome || 'motivo non indicato', nota].filter(Boolean).join(': ');
}
function esclusioniPerRegistro(d) {
  return posizioniEscluseDichiarazione(d).map(function(r) {
    return { posizione: r.codice, motivo: r.motivoEsclusione || null, nota: String(r.notaEsclusione || '').trim() || null,
             ubicazione: r.ubicazione || null, lavorazione: r.lavorazione || null };
  });
}

function testoPeriodoLavoriPosa(d) {
  if (d.dataInizio && d.dataFine) return 'dal ' + fd(d.dataInizio) + ' al ' + fd(d.dataFine);
  if (d.dataFine) return 'ultimati il ' + fd(d.dataFine);
  if (d.dataInizio) return 'iniziati il ' + fd(d.dataInizio);
  return '';
}

function indirizzoSedeLegaleCliente(c) {
  if (!c) return '';
  return [c.indirizzo, [c.cap, c.citta, c.provincia ? '(' + c.provincia + ')' : ''].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

// Avvisi gialli (mai blocchi): dati mancanti, posizioni con «manca», allegati della DiCo
function disegnaAvvisiDichiarazione() {
  const d = dichiarazionePosaAperta;
  if (!d) return;
  const c = d.commessa;
  const avvisi = [];
  if (!c.sede_id) avvisi.push('La sede del cantiere non è indicata: nel PDF il luogo dei lavori resta vuoto. Indicala nella scheda della commessa.');
  if (!d.vociLeggibili) avvisi.push('Le voci del preventivo non sono disponibili: lavorazioni e prodotti restano vuoti.');
  if (d.avvisi.length) avvisi.push('Errore caricamento: ' + d.avvisi.join(' · '));
  if (d.firmatario) (d.firmatario.avvisi || []).forEach(function(a) { avvisi.push('✍️ ' + a); });
  // F21.2: posizioni
  const conManca = d.posizioni.filter(function(r) { return r.incluso && r.manca.length; });
  if (conManca.length) {
    avvisi.push('📍 ' + (conManca.length === 1 ? 'Una posizione ha' : conManca.length + ' posizioni hanno') + ' dati mancanti (nel PDF restano scritti come «manca»): ' +
      conManca.slice(0, 6).map(function(r) { return r.codice + ' ' + r.manca.join(', '); }).join(' · ') + (conManca.length > 6 ? ' · …' : ''));
  }
  // F21.6: dichiarazione parziale
  const escluse = posizioniEscluseDichiarazione(d);
  if (escluse.length) {
    avvisi.push('🚫 Dichiarazione PARZIALE: ' + (escluse.length === 1 ? 'una posizione esclusa' : escluse.length + ' posizioni escluse') + ' (' +
      escluse.slice(0, 8).map(function(r) { return r.codice; }).join(', ') + (escluse.length > 8 ? ', …' : '') +
      '). Nel PDF sono elencate con il motivo e le quantità di lavorazioni e prodotti sono senza le escluse; restano aperte (promemoria ogni mese) finché una dichiarazione successiva non le comprende' +
      (escluse.some(function(r) { return r.motivoEsclusione === MOTIVO_ESCLUSIONE_COPERTA; }) ? ', tranne quelle «coperte da altra dichiarazione» (es. DiCo dell\'impianto)' : '') + '.');
    const senza = escluseSenzaMotivo(d);
    if (senza.length) avvisi.push('✍️ Scegli il motivo dell\'esclusione per ' + senza.map(function(r) { return r.codice; }).slice(0, 8).join(', ') + ': altrimenti nel PDF resta «motivo non indicato».');
  }
  if (d.tipo === 'posa' && d.posizioniAttive && !d.posizioni.length) avvisi.push('📍 Nessuna posizione P-xx nel rilievo di questa commessa: il PDF riporta solo lavorazioni e prodotti.');
  if (d.tipo === 'posa' && !d.fotoLeggibili && d.posizioni.some(function(r) { return r.foto.length; })) avvisi.push('📷 Le foto della checklist le apre l\'ufficio: nel tuo PDF compare l\'elenco delle foto, non le immagini.');
  // F21.2: DiCo
  if (d.tipo === 'dico' && d.dico) {
    const x = d.dico;
    const t = x.modello.testi;
    if (!String((t.impresa_registro || {}).testo || '').trim()) avvisi.push('🏢 Manca l\'iscrizione al registro delle imprese (Camera di commercio e numero): la scrive il titolare in Impostazioni > 🧾 Modelli dei PDF > Dichiarazione di conformità. Nel PDF resta «manca».');
    if (!x.dichiarante) avvisi.push('✍️ Manca il dichiarante (titolare o legale rappresentante): scrivilo qui sotto o in Impostazioni > Figure della sicurezza (datore di lavoro). Nel PDF resta «manca».');
    if (!v('dmo-dico-uso')) avvisi.push('🏢 Uso dell\'edificio non scelto (industriale, civile, commercio, altri usi): sceglilo qui sotto. Nel PDF resta «manca».');
    if (!x.impianto) avvisi.push('⚡ Nessuna lavorazione con la DiCo nel rilievo (rilevazione, spegnimento): descrivi l\'impianto qui sotto.');
    x.allegati.forEach(function(a) {
      if (!a.incluso && a.chiave !== 'precedenti') avvisi.push('📎 Allegato obbligatorio non trovato nel fascicolo: ' + a.testo + (a.chiave === 'requisiti' ? ' (Team e subappalti > 🏢 Documenti di TOLI Fire)' : '') + '. Nel PDF resta «manca».');
    });
    if (x.requisiti && x.requisiti.data_scadenza && x.requisiti.data_scadenza < dataLocaleISO()) avvisi.push('📎 Il certificato dei requisiti (' + x.requisiti.nome_file + ') è scaduto il ' + fd(x.requisiti.data_scadenza) + '.');
  }
  ge('dmo-avvisi').innerHTML = avvisi.map(function(a) { return '<div class="al2 w" style="margin:0 0 8px">' + esc(a) + '</div>'; }).join('');
}

function disegnaDichiarazionePosa() {
  const d = dichiarazionePosaAperta;
  if (!d) return;
  const c = d.commessa;
  const sede = d.sede;
  const indirizzoSede = typeof indirizzoCompletoSede === 'function' ? indirizzoCompletoSede(sede) : '';
  const periodo = testoPeriodoLavoriPosa(d);

  disegnaAvvisiDichiarazione();

  ge('dmo-dati').innerHTML = `
    <div class="dmo-dato"><span>Committente</span><b>${esc(d.cliente?.ragione_sociale || '—')}</b>${d.cliente?.piva || d.cliente?.codice_fiscale ? ' · ' + esc([d.cliente.piva ? 'P.IVA ' + d.cliente.piva : '', d.cliente.codice_fiscale && d.cliente.codice_fiscale !== d.cliente.piva ? 'C.F. ' + d.cliente.codice_fiscale : ''].filter(Boolean).join(' · ')) : ''}</div>
    <div class="dmo-dato"><span>Luogo dei lavori</span>${sede ? '<b>' + esc(sede.nome || sede.tipo || 'Sede') + '</b>' + (indirizzoSede ? ' · ' + esc(indirizzoSede) : '') : '<b style="color:var(--a)">da indicare</b>'}${d.pianoZona ? ' · ' + esc(d.pianoZona) : ''}</div>
    <div class="dmo-dato"><span>Riferimenti</span>Commessa <b>${esc(c.codice)}</b>${c.preventivi?.numero ? ' · preventivo n. ' + esc(c.preventivi.numero) : ''}${c.titolo || c.progetti_tecnici?.titolo ? ' · ' + esc(c.titolo || c.progetti_tecnici.titolo) : ''}</div>
    <div class="dmo-dato"><span>Periodo dei lavori</span>${periodo ? esc(periodo) : '<span style="color:var(--m)">non indicato</span>'}</div>
  `;

  function elenco(gruppo, vuoto) {
    const indici = [];
    d.righe.forEach(function(r, i) { if (r.gruppo === gruppo) indici.push(i); });
    if (!indici.length) return '<div class="empty" style="padding:8px">' + esc(vuoto) + '</div>';
    return indici.map(function(i) {
      const r = d.righe[i];
      const dettagli = [
        r.origine === 'ordine' ? 'dall\'ordine ai fornitori' + (r.fornitore ? ' · ' + r.fornitore : '') : '',
        r.categoria && !['materiale', 'manodopera'].includes(r.categoria) && typeof ETICHETTE_CATEGORIA_LAVORAZIONE !== 'undefined' ? (ETICHETTE_CATEGORIA_LAVORAZIONE[r.categoria] || r.categoria) : '',
        r.classi.length ? r.classi.join(', ') : ''
      ].filter(Boolean).join(' · ');
      return `
        <label class="dmo-riga">
          <input type="checkbox" ${r.incluso ? 'checked' : ''} onchange="spuntaVoceDichiarazionePosa(${i}, this.checked)">
          <span style="flex:1;min-width:0">
            <span style="display:block;font-size:13px">${esc(r.descrizione)}</span>
            ${dettagli ? `<span style="display:block;font-size:11px;color:var(--m)">${esc(dettagli)}</span>` : ''}
          </span>
          <span class="dmo-quantita">${esc((r.quantita + ' ' + r.unita).trim())}</span>
        </label>
      `;
    }).join('');
  }

  ge('dmo-lavorazioni').innerHTML = elenco('lavorazioni', 'Nessuna lavorazione nelle voci del preventivo.');
  ge('dmo-prodotti').innerHTML = elenco('prodotti', 'Nessun prodotto o materiale nelle voci del preventivo.');
  ge('dmo-certificati').innerHTML = d.certificati.length
    ? d.certificati.map(function(cf, i) {
        return `
          <label class="dmo-riga">
            <input type="checkbox" ${cf.incluso ? 'checked' : ''} onchange="spuntaCertificatoDichiarazionePosa(${i}, this.checked)">
            <span style="flex:1;min-width:0">
              <span style="display:block;font-size:13px">🏅 ${esc(cf.nome)}</span>
              <span style="display:block;font-size:11px;color:var(--m)">${esc(cf.dettaglio)}</span>
            </span>
          </label>
        `;
      }).join('')
    : '<div class="empty" style="padding:8px">Nessun certificato caricato sul preventivo o nella cartella Certificati della commessa.</div>';

  // F21.2: posizioni P-xx con i dati di posa
  ge('dmo-posizioni-box').style.display = d.posizioniAttive ? '' : 'none';
  ge('dmo-posizioni').innerHTML = d.posizioni.length
    ? d.posizioni.map(function(r, i) {
        const dettagli = [r.lavorazione, r.misura, r.classi.length ? r.classi.join(', ') + ' (fonte: ' + r.fonteClasse + ')' : '',
          testoProdottiPosizione(r).replace(/\n/g, ' · '), testoPosaPosizione(r).replace(/\n/g, ' · ')].filter(Boolean).join(' · ');
        return `
          <label class="dmo-riga" data-dmo-posizione="${esc(r.codice)}">
            <input type="checkbox" ${r.incluso ? 'checked' : ''} onchange="spuntaPosizioneDichiarazione(${i}, this.checked)">
            <span style="flex:1;min-width:0">
              <span style="display:block;font-size:13px"><b>${esc(r.codice)}</b>${r.ubicazione ? ' · ' + esc(r.ubicazione) : ''}</span>
              <span style="display:block;font-size:11px;color:var(--m)">${esc(dettagli)}</span>
              ${r.differenze.length ? `<span style="display:block;font-size:11px">📐 ${esc(r.differenze.join(' · '))}</span>` : ''}
              ${r.manca.length ? `<span style="display:block;font-size:11px;color:var(--a)">⚠️ manca: ${esc(r.manca.join(', '))}</span>` : ''}
            </span>
          </label>
          <div data-dmo-esclusione="${i}">${htmlEsclusionePosizione(r, i)}</div>
        `;
      }).join('')
    : '<div class="empty" style="padding:8px">Nessuna posizione P-xx nel rilievo di questa commessa.</div>';
  // F21.6: come si fa una dichiarazione parziale
  if (d.parzialeAttiva && d.posizioni.length) {
    ge('dmo-posizioni').insertAdjacentHTML('afterbegin', '<div style="font-size:11px;color:var(--m);margin:0 0 4px" data-dmo-parziale-aiuto="1">' +
      'Per una <b>dichiarazione parziale</b> togli la spunta alla posizione (es. porta senza certificato) e scegli il motivo: nel PDF resta l\'elenco delle escluse con il motivo.</div>');
  }

  // F21.2: allegati obbligatori della DiCo
  if (d.tipo === 'dico' && d.dico) {
    ge('dmo-dico-allegati').innerHTML = d.dico.allegati.map(function(a, i) {
      if (a.chiave === 'precedenti') return '';
      return `
        <label class="dmo-riga" data-dmo-allegato="${esc(a.chiave)}">
          <input type="checkbox" ${a.incluso ? 'checked' : ''} onchange="spuntaAllegatoDiCo(${i}, this.checked)">
          <span style="flex:1;min-width:0">
            <span style="display:block;font-size:13px">📎 ${esc(a.testo)}</span>
            <span style="display:block;font-size:11px;color:${a.file ? 'var(--m)' : 'var(--a)'}">${a.file ? esc(a.file) : '⚠️ manca nel fascicolo della commessa'}</span>
          </span>
        </label>
      `;
    }).join('');
  }
}

function spuntaVoceDichiarazionePosa(indice, valore) {
  const r = dichiarazionePosaAperta?.righe[indice];
  if (r) r.incluso = !!valore;
}

function spuntaCertificatoDichiarazionePosa(indice, valore) {
  const c = dichiarazionePosaAperta?.certificati[indice];
  if (c) c.incluso = !!valore;
}

function ripristinaTestiDichiarazionePosa() {
  ge('dmo-testo').value = TESTO_DICHIARAZIONE_POSA_PREDEFINITO;
  ge('dmo-normativa').value = NORMATIVA_DICHIARAZIONE_POSA_PREDEFINITA;
  toast('Testo e riferimenti normativi predefiniti ripristinati', 'ok');
}

// ── PDF ─────────────────────────────────────────────────────────────
async function creaPdfDichiarazionePosa() {
  const d = dichiarazionePosaAperta;
  if (!d) return null;
  if (d.tipo === 'dico') return creaPdfDiCo();
  const testo = (v('dmo-testo') || '').trim();
  if (!testo) {
    toast('Il testo della dichiarazione non può essere vuoto (usa "Ripristina i testi predefiniti")', 'err');
    return null;
  }
  // F21.6: nella parziale le quantità sono senza le posizioni escluse
  const righeDichiarate = righeVociParziale(d.righe.filter(function(r) { return r.incluso; }), d);
  const lavorazioni = righeDichiarate.filter(function(r) { return r.gruppo === 'lavorazioni'; });
  const prodotti = righeDichiarate.filter(function(r) { return r.gruppo === 'prodotti'; });
  const posizioni = (d.posizioni || []).filter(function(r) { return r.incluso; });
  if (!lavorazioni.length && !prodotti.length && !posizioni.length) {
    toast('Spunta almeno una lavorazione, un prodotto o una posizione', 'err');
    return null;
  }
  // F21.6: posizioni escluse (dichiarazione parziale, con sql/351). Senza
  // motivo: conferma, nessun blocco.
  const escluse = posizioniEscluseDichiarazione(d);
  const parziale = escluse.length > 0;
  const senzaMotivo = escluseSenzaMotivo(d);
  if (senzaMotivo.length && !confirm('⚠️ ' + (senzaMotivo.length === 1 ? 'Una posizione esclusa è' : senzaMotivo.length + ' posizioni escluse sono') + ' senza motivo: ' +
      senzaMotivo.map(function(r) { return r.codice; }).join(', ') + '.\nNel PDF resta «motivo non indicato».\n\nCreare lo stesso la dichiarazione parziale?')) return null;
  if (!(await preparaPDF())) return null;
  // F21.2: foto della checklist di posa (ridotte), lette prima di disegnare
  const fotoDaCaricare = [];
  posizioni.forEach(function(r) { r.foto.forEach(function(x) { fotoDaCaricare.push(x); }); });
  const foto = d.fotoLeggibili ? await caricaFotoPerPdf(fotoDaCaricare) : { foto: [], errori: 0 };
  const emissione = new Date().toLocaleDateString('it-IT');

  const c = d.commessa;
  const normativa = (v('dmo-normativa') || '').trim();
  const note = (v('dmo-note') || '').trim();
  const responsabile = (v('dmo-responsabile') || '').trim();
  const certificati = d.certificati.filter(function(x) { return x.incluso; });

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const margine = 16;
  const larghezza = 210;
  const destra = larghezza - margine;
  const utile = destra - margine;
  const verde = [8, 80, 65];

  // Intestazione (come ordine, richiesta di quotazione e preventivo)
  doc.setFillColor(verde[0], verde[1], verde[2]);
  doc.rect(0, 0, larghezza, 34, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(255, 255, 255);
  doc.text('TOLI FIRE', margine, 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Via Bellatalla 62, Ospedaletto — 56121 Pisa', margine, 23);
  doc.text('P.IVA: 02490980501 — amministrazione@toli-fire.com', margine, 28);
  doc.setFontSize(10);
  doc.text(parziale ? 'Dichiarazione PARZIALE di corretta messa in opera' : 'Dichiarazione di corretta messa in opera', destra, 16, { align: 'right' });
  doc.text('Commessa ' + c.codice, destra, 22, { align: 'right' });
  doc.setFontSize(8.5);
  doc.text('Rev. ' + d.revisione + ' del ' + emissione, destra, 28, { align: 'right' });

  let y = 46;
  doc.setTextColor(25, 25, 25);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(parziale ? 'DICHIARAZIONE PARZIALE DI CORRETTA MESSA IN OPERA' : 'DICHIARAZIONE DI CORRETTA MESSA IN OPERA', larghezza / 2, y, { align: 'center' });
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('posa in opera di prodotti e sistemi per la protezione antincendio', larghezza / 2, y, { align: 'center' });
  y += 9;
  // F21.9: revisione che sostituisce quella già firmata (js/175, sql/356)
  if (d.revisioneDocumento && typeof testoRevisioneDocFinPdf === 'function') {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(150, 80, 0);
    const righeRevisione = doc.splitTextToSize(testoRevisioneDocFinPdf(d.revisioneDocumento), utile);
    doc.text(righeRevisione, larghezza / 2, y - 3, { align: 'center' });
    y += righeRevisione.length * 4 + 1;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(25, 25, 25);
  }

  function spazio(altezza) {
    if (y + altezza > 272) { doc.addPage(); y = 20; }
  }
  function titolo(t) {
    spazio(12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(verde[0], verde[1], verde[2]);
    doc.text(t, margine, y);
    doc.setDrawColor(verde[0], verde[1], verde[2]);
    doc.line(margine, y + 1.5, destra, y + 1.5);
    doc.setTextColor(25, 25, 25);
    y += 6;
  }
  function paragrafo(t, dimensione) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(dimensione || 9);
    const pezzi = doc.splitTextToSize(t, utile);
    pezzi.forEach(function(riga) {
      spazio(5);
      doc.text(riga, margine, y);
      y += 4.4;
    });
    y += 2;
  }

  // Dati: committente, luogo, riferimenti
  const cli = d.cliente || {};
  const sede = d.sede;
  const indirizzoSede = typeof indirizzoCompletoSede === 'function' ? indirizzoCompletoSede(sede) : '';
  const fiscali = [cli.piva ? 'P.IVA ' + cli.piva : '', cli.codice_fiscale && cli.codice_fiscale !== cli.piva ? 'C.F. ' + cli.codice_fiscale : ''].filter(Boolean).join(' — ');
  const periodo = testoPeriodoLavoriPosa(d);
  const lavoro = c.titolo || c.progetti_tecnici?.titolo || d.progetto?.titolo || '';
  const tipologia = d.progetto?.tipologia ? (typeof tipologiaLeggibileOrdine === 'function' ? tipologiaLeggibileOrdine(d.progetto.tipologia) : d.progetto.tipologia) : '';

  doc.autoTable({
    startY: y,
    margin: { top: 18, right: margine, bottom: 24, left: margine },
    body: [
      ['Committente', [cli.ragione_sociale || '', fiscali, indirizzoSedeLegaleCliente(cli)].filter(Boolean).join('\n')],
      ['Luogo dei lavori', sede
        ? [sede.nome || sede.tipo || '', indirizzoSede, d.pianoZona ? 'Piano e zona: ' + d.pianoZona : ''].filter(Boolean).join('\n')
        : ''],
      ['Commessa', c.codice + (c.preventivi?.numero ? ' — preventivo n. ' + c.preventivi.numero : '')],
      ['Lavoro', [lavoro, tipologia && tipologia.toLowerCase() !== String(lavoro).toLowerCase() ? '(' + tipologia + ')' : ''].filter(Boolean).join(' ')],
      ['Periodo dei lavori', periodo]
    ],
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 2.5, valign: 'top' },
    columnStyles: { 0: { cellWidth: 38, fontStyle: 'bold', fillColor: [240, 245, 243] }, 1: { cellWidth: utile - 38 } }
  });
  y = doc.lastAutoTable.finalY + 8;

  // Dichiarazione e riferimenti normativi
  titolo('DICHIARAZIONE');
  paragrafo(testo);
  if (normativa) {
    titolo('RIFERIMENTI NORMATIVI');
    paragrafo(normativa, 8.5);
  }

  function tabella(intestazione, righe, conClassi) {
    titolo(intestazione);
    doc.autoTable({
      startY: y,
      margin: { top: 18, right: margine, bottom: 24, left: margine },
      head: [conClassi
        ? ['Descrizione', 'Q.tà', 'U.M.', 'Classificazione, certificazione, fornitore']
        : ['Descrizione', 'Q.tà', 'U.M.']],
      body: righe.map(function(r) {
        const base = [r.descrizione, r.quantita, r.unita];
        if (conClassi) {
          base.push([r.classi.join(', '), r.origine === 'ordine' && r.fornitore ? 'Fornitore: ' + r.fornitore : ''].filter(Boolean).join('\n') || '—');
        }
        return base;
      }),
      theme: 'grid',
      headStyles: { fillColor: verde, textColor: [255, 255, 255], fontStyle: 'bold' },
      styles: { fontSize: 8, cellPadding: 2.5, valign: 'top' },
      columnStyles: conClassi
        ? { 0: { cellWidth: 84 }, 1: { halign: 'right', cellWidth: 16 }, 2: { cellWidth: 14 }, 3: { cellWidth: utile - 114 } }
        : { 0: { cellWidth: utile - 34 }, 1: { halign: 'right', cellWidth: 18 }, 2: { cellWidth: 16 } }
    });
    y = doc.lastAutoTable.finalY + 8;
  }

  if (lavorazioni.length) tabella('LAVORAZIONI ESEGUITE', lavorazioni, lavorazioni.some(function(r) { return r.classi.length; }));
  if (prodotti.length) tabella('PRODOTTI E MATERIALI POSATI IN OPERA', prodotti, true);

  // F21.2: dati per posizione P-xx
  if (posizioni.length) {
    titolo('POSIZIONI POSATE IN OPERA (dati per posizione)');
    doc.autoTable({
      startY: y,
      margin: { top: 18, right: margine, bottom: 24, left: margine },
      head: [['Pos. e ubicazione', 'Lavorazione', 'Misura', 'Classe (fonte)', 'Prodotto, matricola/lotto, DoP', 'Posa', 'Differenze e note']],
      body: posizioni.map(rigaPdfPosizione),
      theme: 'grid',
      headStyles: { fillColor: verde, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7 },
      styles: { fontSize: 7, cellPadding: 1.6, valign: 'top' },
      columnStyles: { 0: { cellWidth: 24 }, 1: { cellWidth: 20 }, 2: { cellWidth: 22 }, 3: { cellWidth: 22 }, 4: { cellWidth: 38 }, 5: { cellWidth: 25 }, 6: { cellWidth: utile - 151 } }
    });
    y = doc.lastAutoTable.finalY + 8;
  }

  // F21.6: posizioni escluse con il motivo
  if (parziale) {
    titolo('POSIZIONI ESCLUSE DALLA PRESENTE DICHIARAZIONE (dichiarazione parziale)');
    paragrafo(TESTO_ESCLUSE_DICHIARAZIONE, 8.5);
    doc.autoTable({
      startY: y,
      margin: { top: 18, right: margine, bottom: 24, left: margine },
      head: [['Pos. e ubicazione', 'Lavorazione', 'Motivo dell\'esclusione']],
      body: escluse.map(function(r) { return [r.codice + (r.ubicazione ? '\n' + r.ubicazione : ''), r.lavorazione || '—', testoMotivoEsclusione(r)]; }),
      theme: 'grid',
      headStyles: { fillColor: [180, 83, 9], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 2, valign: 'top' },
      columnStyles: { 0: { cellWidth: 40 }, 1: { cellWidth: 40 }, 2: { cellWidth: utile - 80 } }
    });
    y = doc.lastAutoTable.finalY + 8;
  }

  if (certificati.length) {
    titolo('DOCUMENTAZIONE DEI PRODOTTI (certificazioni, rapporti di classificazione, schede tecniche)');
    paragrafo('Documenti conservati nel fascicolo della commessa ' + c.codice + ', disponibili su richiesta:', 8.5);
    certificati.forEach(function(cf) {
      paragrafo('- ' + cf.nome, 8.5);
      y -= 1.5;
    });
    y += 2;
  }

  if (note) {
    titolo('NOTE');
    paragrafo(note);
  }

  paragrafo(TESTO_LIMITI_DICHIARAZIONE_POSA, 8);
  paragrafo(TESTO_NOTA_SCIA, 8);

  // Luogo, data, timbro e firma: tutto nella stessa pagina.
  spazio(46);
  y += 4;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Luogo', margine, y);
  doc.line(margine + 12, y + 0.8, margine + 70, y + 0.8);
  doc.text('Data', margine, y + 10);
  doc.line(margine + 12, y + 10.8, margine + 70, y + 10.8);
  // F21.2: luogo (sede dell'impresa) e data di emissione già scritti
  doc.text(LUOGO_FIRMA_DICHIARAZIONI, margine + 14, y);
  doc.text(emissione, margine + 14, y + 10);

  const xFirma = 112;
  doc.setFont('helvetica', 'bold');
  doc.text('Il responsabile tecnico', xFirma, y);
  doc.setFont('helvetica', 'normal');
  doc.text(responsabile ? responsabile : 'Nome e cognome', xFirma, y + 6);
  if (!responsabile) doc.line(xFirma + 26, y + 6.8, destra, y + 6.8);
  doc.setDrawColor(150, 150, 150);
  doc.rect(xFirma, y + 10, destra - xFirma, 26);
  doc.setFontSize(8);
  doc.setTextColor(120, 120, 120);
  doc.text('Timbro e firma', xFirma + 2, y + 14);
  doc.setTextColor(25, 25, 25);

  // F21.2: allegato fotografico (foto della checklist di posa)
  if (fotoDaCaricare.length) {
    doc.addPage();
    y = 20;
    titolo('ALLEGATO FOTOGRAFICO — foto della checklist di posa');
    if (foto.foto.length) y = disegnaGrigliaFotoPdf(doc, y, foto.foto, { margine: margine, fondo: 272 });
    if (!d.fotoLeggibili) {
      paragrafo('Foto conservate nel fascicolo della commessa ' + c.codice + ' (cartella Cantiere):', 8.5);
      fotoDaCaricare.forEach(function(x) { paragrafo('- ' + x.didascalia + (x.nome ? ' (' + x.nome + ')' : ''), 8); y -= 1.5; });
    } else if (foto.errori) {
      paragrafo(foto.errori + (foto.errori === 1 ? ' foto non leggibile' : ' foto non leggibili') + ': restano nel fascicolo della commessa (cartella Cantiere).', 8.5);
    }
  }

  const pagine = doc.getNumberOfPages();
  for (let p = 1; p <= pagine; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(120, 120, 120);
    doc.text((parziale ? 'Dichiarazione parziale' : 'Dichiarazione') + ' di corretta messa in opera — Commessa ' + c.codice + ' — rev. ' + d.revisione + ' del ' + emissione + ' — pagina ' + p + ' di ' + pagine, destra, 290, { align: 'right' });
  }

  const nomeFile = PREFISSO_FILE_DICHIARAZIONE_POSA + (parziale ? 'PARZIALE_' : '') + String(c.codice).replace(/[^0-9A-Za-z]+/g, '-') + '_' +
    nomeFileSicuroCommessa(cli.ragione_sociale || 'cliente').slice(0, 40) + '.pdf';
  return { doc: doc, nomeFile: nomeFile, esclusioni: d.parzialeAttiva ? esclusioniPerRegistro(d) : null };
}

async function scaricaDichiarazionePosa() {
  const bottone = ge('dmo-scarica');
  if (bottone) bottone.disabled = true;
  const pdf = await creaPdfDichiarazionePosa();
  if (bottone) bottone.disabled = false;
  if (pdf && pdf.doc) pdf.doc.save(pdf.nomeFile);
  else if (pdf && pdf.blob) scaricaBlobPdf(pdf.blob, pdf.nomeFile);
}

// Scarica il PDF e lo salva nella cartella "Chiusura" (sql/29).
async function salvaDichiarazionePosa() {
  const d = dichiarazionePosaAperta;
  if (!d || d.soloScarica || !puoSalvareDichiarazionePosa(d.commessa)) return;
  const commessa = d.commessa;
  const bottone = ge('dmo-salva');
  if (bottone) bottone.disabled = true;

  const pdf = await creaPdfDichiarazionePosa();
  if (!pdf) { if (bottone) bottone.disabled = false; return; }

  const dico = d.tipo === 'dico';
  const blob = pdf.blob || pdf.doc.output('blob');
  const path = commessa.id + '/chiusura/' + Date.now() + '_' + pdf.nomeFile;
  const caricamento = await db.storage
    .from('commesse-documenti')
    .upload(path, blob, { upsert: false, contentType: 'application/pdf' });

  if (caricamento.error) {
    if (bottone) bottone.disabled = false;
    toast('Dichiarazione non salvata nella cartella: ' + caricamento.error.message, 'err');
    return;
  }

  const { data: documentoId, error } = await db.rpc('registra_documento_commessa', {
    p_commessa_id: commessa.id,
    p_cartella: 'chiusura',
    p_storage_path: path,
    p_nome_file: pdf.nomeFile,
    p_nota: dico ? 'Dichiarazione di conformità D.M. 37/08 (generata dal gestionale' + (pdf.revisioneModello ? ', modello rev. ' + pdf.revisioneModello : '') + ')'
      : 'Dichiarazione di corretta messa in opera (generata dal gestionale)'
  });

  if (error) {
    await db.storage.from('commesse-documenti').remove([path]);
    if (bottone) bottone.disabled = false;
    toast('Dichiarazione non salvata nella cartella: ' + error.message, 'err');
    return;
  }

  if (pdf.doc) pdf.doc.save(pdf.nomeFile); else scaricaBlobPdf(blob, pdf.nomeFile);
  if (bottone) bottone.disabled = false;
  closeM('m-dichiarazione-posa');
  // F21.6: elenco delle posizioni escluse sul documento finale (sql/351):
  // vuoto = dichiarazione completa, le escluse aperte si chiudono
  let esitoParziale = null;
  if (!dico && pdf.esclusioni && documentoId && typeof registraEsclusioniDichiarazione === 'function') {
    esitoParziale = await registraEsclusioniDichiarazione(commessa.id, 'corretta_posa', documentoId, pdf.esclusioni);
  }
  if (esitoParziale && esitoParziale.errore) toast('Dichiarazione salvata, ma l\'elenco delle posizioni escluse non è registrato: ' + esitoParziale.errore, 'err');
  else if (esitoParziale && !esitoParziale.parziale && Number(esitoParziale.escluse) > 0) toast('Dichiarazione PARZIALE salvata nella cartella Chiusura: le posizioni escluse sono coperte da un\'altra dichiarazione, non restano aperte', 'ok');
  else if (esitoParziale && esitoParziale.parziale) toast('Dichiarazione PARZIALE salvata nella cartella Chiusura: ' + esitoParziale.aperte + (esitoParziale.aperte === 1 ? ' posizione esclusa resta aperta' : ' posizioni escluse restano aperte'), 'ok');
  else toast((dico ? 'DiCo salvata' : 'Dichiarazione salvata') + ' nella cartella Chiusura della commessa' +
    (esitoParziale && esitoParziale.chiuse_ora && esitoParziale.chiuse_ora.length ? ': chiuse le escluse ' + esitoParziale.chiuse_ora.join(', ') : ''), 'ok');
  if (commessaApertaId === commessa.id) await caricaSchedaCommessa(commessa.id);
}

// ── F21.2: foto della checklist di posa per il PDF ──────────────────
// foto = [{ path (bucket commesse-documenti), didascalia }] → immagini
// ridotte (lato massimo 900 px, JPEG) per jsPDF. Una foto che non si legge
// non ferma il PDF: si conta e si scrive.
async function immagineRidottaPdf(url, lato) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('foto non disponibile (' + r.status + ')');
  const bmp = await createImageBitmap(await r.blob());
  const k = Math.min(1, (lato || 900) / Math.max(bmp.width, bmp.height));
  const tela = document.createElement('canvas');
  tela.width = Math.max(1, Math.round(bmp.width * k));
  tela.height = Math.max(1, Math.round(bmp.height * k));
  const ctx = tela.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, tela.width, tela.height);
  ctx.drawImage(bmp, 0, 0, tela.width, tela.height);
  return { dataUrl: tela.toDataURL('image/jpeg', 0.72), larghezza: tela.width, altezza: tela.height };
}

async function caricaFotoPerPdf(foto) {
  if (!foto || !foto.length) return { foto: [], errori: 0 };
  let firmati = [];
  try {
    const { data, error } = await db.storage.from('commesse-documenti').createSignedUrls(foto.map(function(x) { return x.path; }), 600);
    if (error) throw error;
    firmati = data || [];
  } catch (e) {
    console.warn('Foto della checklist per il PDF:', e.message || e);
    return { foto: [], errori: foto.length };
  }
  const out = [];
  let errori = 0;
  for (let i = 0; i < foto.length; i++) {
    const url = firmati[i] && (firmati[i].signedUrl || firmati[i].signedURL);
    if (!url) { errori++; continue; }
    try {
      out.push(Object.assign({ didascalia: foto[i].didascalia }, await immagineRidottaPdf(url, 900)));
    } catch (e) { errori++; }
  }
  return { foto: out, errori: errori };
}

// ── F21.2: DiCo D.M. 37/08 con il motore unico dei PDF (js/00) ──────
function caselleDiCo(scelte, valore) {
  return scelte.map(function(x) { return (x[0] === valore ? '[X] ' : '[  ] ') + x[1]; }).join('   ');
}

// Dati grezzi della finestra (il modello li impagina in leggiDati)
function datiFinestraDiCo() {
  const d = dichiarazionePosaAperta;
  const x = d.dico;
  const c = d.commessa;
  const cli = d.cliente || {};
  const sede = d.sede;
  const indirizzoSede = typeof indirizzoCompletoSede === 'function' ? indirizzoCompletoSede(sede) : '';
  const fiscali = [cli.piva ? 'P.IVA ' + cli.piva : '', cli.codice_fiscale && cli.codice_fiscale !== cli.piva ? 'C.F. ' + cli.codice_fiscale : ''].filter(Boolean).join(' — ');
  const precedenti = (v('dmo-dico-precedenti') || '').trim();
  const prodotti = d.righe.filter(function(r) { return r.incluso && r.gruppo === 'prodotti'; });
  const materiali = (prodotti.length ? prodotti : d.righe.filter(function(r) { return r.incluso; })).map(function(r) {
    return [r.descrizione, r.quantita, r.unita, r.classi.join(', ') || '—', r.origine === 'ordine' && r.fornitore ? r.fornitore : ''];
  });
  return {
    codice: c.codice,
    revisione: 'Documento rev. ' + d.revisione + ' del ' + new Date().toLocaleDateString('it-IT'),
    impresa: x.impresa,
    responsabile: (v('dmo-responsabile') || '').trim(),
    dichiarante: (v('dmo-dico-dichiarante') || '').trim(),
    impianto: (v('dmo-dico-impianto') || '').trim(),
    intervento: v('dmo-dico-intervento'),
    uso: v('dmo-dico-uso'),
    committente: [cli.ragione_sociale || '', fiscali, indirizzoSedeLegaleCliente(cli)].filter(Boolean).join('\n'),
    proprieta: cli.ragione_sociale || '',
    luogo: sede ? [sede.nome || sede.tipo || '', indirizzoSede, d.pianoZona ? 'Piano e zona: ' + d.pianoZona : ''].filter(Boolean).join('\n') : '',
    riferimenti: c.codice + (c.preventivi?.numero ? ' — preventivo n. ' + c.preventivi.numero : ''),
    periodo: testoPeriodoLavoriPosa(d),
    progettista: (v('dmo-dico-progettista') || '').trim(),
    norme: (v('dmo-dico-norme') || '').trim(),
    allegati: x.allegati.map(function(a) {
      if (a.chiave === 'precedenti') return { testo: a.testo, file: precedenti || 'nessuna', incluso: true };
      return { testo: a.testo, file: a.file, incluso: a.incluso };
    }),
    facoltativi: d.certificati.filter(function(cf) { return cf.incluso; }).map(function(cf) { return cf.nome; }),
    note: (v('dmo-note') || '').trim(),
    materiali: materiali,
    posizioni: (d.posizioni || []).filter(function(r) { return r.incluso; }).map(rigaPdfPosizione),
    cliente: cli.ragione_sociale || 'cliente'
  };
}

if (typeof registraModelloPdf === 'function') {
  registraModelloPdf('dico_37_08', {
    nome: 'Dichiarazione di conformità (D.M. 37/08)',
    titolo: 'DICHIARAZIONE DI CONFORMITÀ DELL\'IMPIANTO ALLA REGOLA DELL\'ARTE',
    testi: TESTI_DICO,
    // in testa «Modello rev. N» (testi del modello), nel riquadro Impianto
    // «Documento rev. M» (dichiarazioni già salvate in Chiusura + 1)
    etichettaRevisione: 'Modello rev. ',
    sezioni: [
      { tipo: 'campi', titolo: 'Impresa installatrice', da: 'impresa' },
      { tipo: 'campi', titolo: 'Impianto', da: 'impianto' },
      { tipo: 'testo', chiave: 'dichiara', titolo: '' },
      { tipo: 'campi', titolo: 'In particolare', da: 'particolare' },
      { tipo: 'allegati', titolo: 'Allegati obbligatori', da: 'allegati' },
      { tipo: 'allegati', titolo: 'Allegati facoltativi (certificazioni, DoP, schede tecniche dei prodotti)', da: 'facoltativi' },
      { tipo: 'testo', chiave: 'declina', titolo: '' },
      { tipo: 'testo', chiave: 'nota_scia', titolo: '' },
      { tipo: 'campi', titolo: 'Note', da: 'note' },
      { tipo: 'campi', titolo: '', da: 'luogoData' },
      { tipo: 'firme', da: 'firme', etichette: ['Il responsabile tecnico', 'Il dichiarante'] },
      { tipo: 'tabella', titolo: 'Allegato A — Relazione con le tipologie dei materiali utilizzati', colonne: ['Materiale o componente', 'Q.tà', 'U.M.', 'Classi, norme, marcature', 'Fornitore'], da: 'materiali', vuota: 'Nessun materiale spuntato.' },
      { tipo: 'tabella', titolo: 'Allegato A (segue) — Posizioni dell\'impianto', colonne: ['Pos. e ubicazione', 'Lavorazione', 'Misura', 'Classe (fonte)', 'Prodotto, matricola/lotto, DoP', 'Posa', 'Differenze e note'], da: 'posizioni', vuota: 'Nessuna posizione P-xx dell\'impianto spuntata.' }
    ],
    // contesto.dico = datiFinestraDiCo(); senza (PDF di prova di Impostazioni) un esempio
    leggiDati: async function(contesto, modello) {
      const g = (contesto && contesto.dico) || {
        codice: 'ESEMPIO', revisione: 'Documento rev. 1 (esempio)', impresa: { ragione_sociale: TOLI_PDF_AZIENDA.nome, sede: TOLI_PDF_AZIENDA.indirizzo, piva: '', telefono: '' },
        responsabile: 'Nome del responsabile tecnico', dichiarante: 'Nome del legale rappresentante', impianto: 'impianto di rilevazione e segnalazione incendi',
        intervento: 'nuovo', uso: 'commercio', committente: 'Cliente di esempio', proprieta: 'Cliente di esempio', luogo: 'Via di esempio 1, Pisa',
        riferimenti: 'ESEMPIO', periodo: '', progettista: '', norme: 'UNI 9795', allegati: ALLEGATI_DICO.map(function(a) { return { testo: a.testo, file: '', incluso: false }; }),
        facoltativi: [], note: '', materiali: [], posizioni: [], cliente: 'esempio'
      };
      const t = function(k) { return String((modello.testi[k] || {}).testo || '').trim(); };
      const manca = 'manca';
      const imp = g.impresa || {};
      return {
        impresa: [
          ['Il sottoscritto', g.dichiarante || manca],
          ['in qualità di', t('dichiarante_qualita') || manca],
          ['dell\'impresa', imp.ragione_sociale || TOLI_PDF_AZIENDA.nome],
          ['operante nel settore', t('impresa_settore') || manca],
          ['con sede in', imp.sede || manca],
          ['P.IVA e telefono', [imp.piva ? 'P.IVA ' + imp.piva : '', imp.telefono ? 'tel. ' + imp.telefono : ''].filter(Boolean).join(' — ') || manca],
          ['Registro delle imprese', t('impresa_registro') || manca],
          ['Albo imprese artigiane', t('impresa_albo') || 'non indicata'],
          ['Responsabile tecnico', g.responsabile || manca]
        ],
        impianto: [
          ['Esecutrice dell\'impianto', g.impianto || manca],
          ['inteso come', caselleDiCo(TIPI_INTERVENTO_DICO, g.intervento)],
          ['commissionato da', g.committente || manca],
          ['installato nei locali', g.luogo || manca],
          ['di proprietà di', g.proprieta || manca],
          ['edificio adibito a uso', g.uso ? caselleDiCo(USI_EDIFICIO_DICO, g.uso) : manca],
          ['Commessa', g.riferimenti],
          ['Periodo dei lavori', g.periodo || '—'],
          ['Revisione del documento', g.revisione]
        ],
        particolare: [
          ['Progetto redatto da', g.progettista || (g.allegati.some(function(a) { return /^Progetto/.test(a.testo) && a.incluso; }) ? manca : 'progetto non allegato')],
          ['Norma tecnica applicata', g.norme || manca],
          ['Componenti e materiali', t('componenti') || manca],
          ['Controllo dell\'impianto', t('controllo') || manca]
        ],
        allegati: g.allegati.map(function(a) { return (a.incluso ? '[X] ' : '[  ] ') + a.testo + ': ' + (a.incluso ? (a.file || 'allegato') : manca); }),
        facoltativi: g.facoltativi,
        note: g.note ? [['Note', g.note]] : [],
        luogoData: [['Luogo e data', [LUOGO_FIRMA_DICHIARAZIONI, new Date().toLocaleDateString('it-IT')].filter(Boolean).join(', ')]],
        firme: ['Il responsabile tecnico (timbro e firma)\n' + (g.responsabile || ''), 'Il dichiarante (timbro e firma)\n' + (g.dichiarante || '')],
        materiali: g.materiali,
        posizioni: g.posizioni,
        codice: g.codice, cliente: g.cliente
      };
    },
    nomeFile: function(dati) {
      return PREFISSO_FILE_DICO + String(dati.codice || '').replace(/[^0-9A-Za-z]+/g, '-') + '_' +
        (typeof nomeFileSicuroCommessa === 'function' ? nomeFileSicuroCommessa(dati.cliente || 'cliente') : String(dati.cliente || 'cliente')).slice(0, 40);
    }
  });
}

async function creaPdfDiCo() {
  const d = dichiarazionePosaAperta;
  if (!d || !d.dico) return null;
  try {
    const esito = await generaPdfDaModello('dico_37_08', { dico: datiFinestraDiCo() }, {});
    return { blob: esito.blob, nomeFile: esito.nomeFile, revisioneModello: esito.revisione, impronta: esito.impronta };
  } catch (e) {
    toast('DiCo non generata: ' + e.message, 'err');
    return null;
  }
}

// ── F21.2: ingegnere, pagina «📜 Certificati» (con sql/346) ─────────
// L'ingegnere non apre le commesse: legge i dati dei due PDF con la RPC
// dichiarazioni_dati_commessa (senza prezzi) e li scarica (non li salva).
const DICHIARAZIONI_ING = { attiva: null, elenco: [] };

async function verificaDichiarazioniIngegnereDisponibili() {
  if (DICHIARAZIONI_ING.attiva !== null) return DICHIARAZIONI_ING.attiva;
  try {
    const { data, error } = await db.rpc('dichiarazioni_ingegnere_attive');
    if (!error) DICHIARAZIONI_ING.attiva = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883' || /dichiarazioni_ingegnere_attive/.test(error.message || '')) DICHIARAZIONI_ING.attiva = false;   // sql/346 non c'è
    else return false;
  } catch (e) { return false; }
  return DICHIARAZIONI_ING.attiva;
}

async function caricaDichiarazioniIngegnere() {
  const box = ge('ing-dichiarazioni');
  if (!box) return;
  box.innerHTML = '';
  if (ROLE !== 'ingegnere' || !(await verificaDichiarazioniIngegnereDisponibili())) return;
  const { data, error } = await db.rpc('dichiarazioni_commesse_elenco');
  if (error) { box.innerHTML = '<div class="al2 e" style="margin-bottom:12px">Dichiarazioni di fine lavori non caricate: ' + esc(error.message) + '</div>'; return; }
  DICHIARAZIONI_ING.elenco = data || [];
  const righe = DICHIARAZIONI_ING.elenco.map(function(c) {
    const servono = c.documenti_finali || [];
    const fine = c.fine_lavori_il ? 'fine lavori il ' + new Date(c.fine_lavori_il).toLocaleDateString('it-IT') : (c.stato === 'chiusa' ? 'chiusa' : 'fine lavori');
    return '<div style="padding:8px 0;border-top:0.5px solid var(--bo)" data-ing-dichiarazione="' + esc(c.id) + '">' +
      '<div style="font-size:13px"><b>' + esc(c.codice) + '</b>' + (c.cliente ? ' · ' + esc(c.cliente) : '') + (c.titolo ? ' · ' + esc(c.titolo) : '') + '</div>' +
      '<div style="font-size:11px;color:var(--m)">' + esc(fine) + (servono.length ? ' · servono: ' + esc(servono.map(function(x) { return x === 'dico_37_08' ? 'DiCo' : 'corretta posa'; }).join(', ')) : '') + '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
        '<button class="btn sm' + (servono.includes('corretta_posa') ? ' p' : '') + '" onclick="apriDichiarazioneIngegnere(\'' + esc(c.id) + '\', \'posa\')">📄 Corretta posa</button>' +
        '<button class="btn sm' + (servono.includes('dico_37_08') ? ' p' : '') + '" onclick="apriDichiarazioneIngegnere(\'' + esc(c.id) + '\', \'dico\')">⚡ DiCo</button>' +
      '</div></div>';
  });
  box.innerHTML = '<div class="card" style="margin-bottom:14px"><div style="font-size:14px;font-weight:700">📄 Dichiarazioni di fine lavori</div>' +
    '<div style="font-size:12px;color:var(--m);margin-top:2px">Commesse in fine lavori o chiuse: prepari e scarichi la dichiarazione di corretta messa in opera e la DiCo (D.M. 37/08). Le salva nella commessa la segreteria.</div>' +
    (righe.length ? (typeof listaCorta === 'function' ? listaCorta(righe, 5) : righe.join('')) : '<div style="font-size:13px;margin-top:8px">✅ Nessuna commessa in fine lavori.</div>') + '</div>';
}

async function apriDichiarazioneIngegnere(commessaId, tipo) {
  const { data, error } = await db.rpc('dichiarazioni_dati_commessa', { p_commessa_id: commessaId });
  if (error || !data) { toast('Dati della commessa non letti: ' + (error ? error.message : 'nessun dato'), 'err'); return; }
  const c = data.commessa || {};
  const commessa = {
    id: c.id, codice: c.codice, titolo: c.titolo, stato: c.stato, cliente_id: c.cliente_id, sede_id: c.sede_id, preventivo_id: c.preventivo_id,
    clienti: { ragione_sociale: c.cliente_ragione_sociale }, preventivi: c.preventivo_numero ? { numero: c.preventivo_numero } : null,
    progetti_tecnici: data.progetto ? { titolo: data.progetto.titolo } : null
  };
  let firmatario = null;
  if (Array.isArray(data.firmatari) && typeof propostaFirmatarioDaRighe === 'function') {
    firmatario = propostaFirmatarioDaRighe(tipo === 'dico' ? 'dichiarazione_conformita' : 'dichiarazione_posa', data.firmatari, '');
  }
  let impostazioni = {};
  if (tipo === 'dico') {
    const r = await db.from('impostazioni').select('*').eq('id', 1).maybeSingle();
    impostazioni = (r && !r.error && r.data) || {};
  }
  commessaDichiarazionePosa = commessa;
  await apriFinestraDichiarazione(tipo, {
    commessa: commessa, cliente: data.cliente || {}, sede: data.sede || null, progetto: data.progetto || null,
    dataInizio: c.data_inizio || '', fine: data.fine_lavori_il, pianoZona: c.cantiere_piano_zona || '',
    voci: data.voci || [], vociLeggibili: true, extra: [], ordini: data.ordini || [],
    certificatiPreventivo: data.certificati_preventivo || [], allegatiProgetto: data.allegati_progetto || [],
    schedeRilievo: data.schede_rilievo || [], documenti: data.documenti || [],
    posizioni: data.posizioni || null, posa: data.posa || null, lotti: data.ordini || [], differenze: data.differenze || [],
    documentiImpresa: data.documenti_impresa || [], impostazioni: impostazioni,
    firmatario: firmatario, avvisi: [], soloScarica: true
  });
}

if (typeof loadCertificatiIngegnere === 'function') {
  const loadCertificatiIngegnereSenzaDichiarazioni = loadCertificatiIngegnere;
  // eslint-disable-next-line no-global-assign
  loadCertificatiIngegnere = async function() {
    const esito = await loadCertificatiIngegnereSenzaDichiarazioni.apply(this, arguments);
    caricaDichiarazioniIngegnere().catch(function(e) { console.warn('Dichiarazioni di fine lavori:', e); });
    return esito;
  };
}
