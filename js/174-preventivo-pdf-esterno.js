// =====================================================================
// js/174 — Preventivo fatto FUORI dal gestionale (richiesta di Erika del
// 18/12, sql/355). Nell'editor delle voci («💶 Preventivo Cliente»), accanto
// a «📥 Importa computo del cliente», il bottone «📄 Importa preventivo PDF»
// (solo Acquisti e titolare). Si sceglie il PDF (e si controlla il totale,
// vedi sotto). Il PDF va in preventivi-documenti/<id>/pdf-esterno/ e diventa il
// PDF del preventivo (colonne pdf_esterno_titolare_* del «📎 PDF esterno»
// del titolare: il rappresentante lo apre già con js/13). Poi «📤 Salva
// preventivo e invia a titolare e rappresentante»: al rappresentante da far
// firmare (stesso stato di oggi), al titolare un avviso senza approvare.
// Con il PDF importato (solo file in */pdf-esterno/*, come js/13 e js/46: il
// «📎 PDF esterno» del titolare in titolare/ resta com'è) «📄 Genera PDF
// cliente» e il vecchio «📤 Invia» non si vedono. Il PDF si toglie o si
// sostituisce fino all'invio.
// TOTALE DAL PDF (aggiunta di Erika del 18/12): scelto il file si apre una
// finestra con «Totale imponibile del preventivo (€)» precompilato con il
// numero letto dal PDF (pdf.js di js/00, funzione pura
// trovaTotaleImponibileNelTesto: «Totale imponibile», «Imponibile», «Totale
// IVA esclusa» o «Totale 7.500,00 + IVA», «Totale netto», poi «Totale»
// senza IVA, ma non quello dopo la riga dell'IVA né gli oneri della
// sicurezza; formato 1.234,56 o 12 345,67).
// Chi importa lo controlla e lo corregge; NON è obbligatorio. Si scrive con
// la RPC imposta_totale_pdf_esterno (sql/355) in preventivi.totale_imponibile:
// anticipo, provvigione e commessa funzionano come per gli altri preventivi.
// Il sito mostra il totale RESTITUITO dalla RPC: con lo sconto sul
// preventivo il database lo ricalcola (toast giallo se è diverso).
// «✏️ Correggi il totale» nel riquadro finché il preventivo è in bozza; il
// «💾 Salva» delle voci (senza voci con prezzo) non lo rimette a 0.
// Totale vuoto (prezzo solo nel PDF): l'anticipo si scrive in euro senza il
// limite del totale (esito del rappresentante js/18h, segreteria js/18h e
// js/44); è sempre un avviso, mai un blocco nuovo.
// Senza sql/355 (RPC preventivo_pdf_esterno_attiva assente) non cambia niente.
// =====================================================================

const PDF_ESTERNO = { attivo: null, preventivo: null, esitoSenzaTotale: false, emissioneSenzaTotale: null,
                      fileInAttesa: null, modoTotale: null, letturaTotale: 0 };
const RUOLI_PDF_ESTERNO = ['commerciale', 'titolare'];
const PDF_ESTERNO_MAX_MB = 15;
const TOTALE_LIBERO_PDF_ESTERNO = 1e12; // «nessun limite»: il totale vero è nel PDF

async function verificaPdfEsternoDisponibile() {
  if (PDF_ESTERNO.attivo !== null) return PDF_ESTERNO.attivo;
  try {
    const { data, error } = await db.rpc('preventivo_pdf_esterno_attiva');
    if (!error) PDF_ESTERNO.attivo = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883' || /preventivo_pdf_esterno_attiva/i.test(error.message || '')) PDF_ESTERNO.attivo = false;
    else return false; // errore passeggero: si riprova
  } catch (e) { return false; }
  return PDF_ESTERNO.attivo;
}

function puoImportarePdfEsterno() {
  return RUOLI_PDF_ESTERNO.includes(ROLE);
}

// PDF importato con «📄 Importa preventivo PDF» (cartella <id>/pdf-esterno/,
// come i filtri di js/13 e js/46): il «📎 PDF esterno» del titolare (cartella
// titolare/) usa le stesse colonne ma resta nel suo riquadro di js/18.
function pdfImportatoEsterno(p) {
  return !!(p && p.pdf_esterno_titolare_path && String(p.pdf_esterno_titolare_path).indexOf('/pdf-esterno/') >= 0);
}

// Regola unica del sito (come totale_solo_nel_pdf_esterno di sql/355)
function totaleSoloNelPdfEsterno(p) {
  return !!(p && p.pdf_esterno_titolare_path && !(numeroPreventivo(p.totale_imponibile) > 0));
}

function dataPdfEsterno(iso) {
  return iso ? fd(String(iso).slice(0, 10)) : '—';
}

// ---- Totale letto dal PDF (funzioni pure: testo → numero o null) --------
// Importo italiano 1.234,56 o 12 345,67 (anche «€ 1.234,56», «1234,56 €»);
// niente percentuali («22,00 %»). Niente lookbehind (il «guarda indietro»): Safari lo
// legge solo da iOS 16.4 e sugli iPhone più vecchi tutto il file non si
// caricherebbe. Il carattere prima del numero lo prende il gruppo 1.
const RE_IMPORTO_PDF_ESTERNO = /(^|[^\d.,])(\d{1,3}(?:\.\d{3})+|\d{1,3}(?: \d{3})+|\d+),(\d{2})(?![\d,])(?!\s*%)/g;
// «IVA esclusa» prima o dopo il numero («Totale 7.500,00 + IVA»)
const RE_IVA_ESCLUSA_PDF = /iva esclus[ao]|esclus[ao] (l'\s?)?iva|oltre (l'\s?)?iva|\+ ?iva|al netto (di |dell'\s?)?iva|senza iva/;
// righe che non sono il totale del preventivo anche se dicono «Totale»
const RE_NON_TOTALE_PDF = /oneri|costi (della|per la) sicurezza|acconto|anticipo|ritenuta/;

function importiNelTestoPdf(testo) {
  const out = [];
  const re = new RegExp(RE_IMPORTO_PDF_ESTERNO.source, 'g');
  let m;
  while ((m = re.exec(String(testo || ''))) !== null) {
    out.push({ valore: Number(m[2].replace(/[. ]/g, '') + '.' + m[3]), pos: m.index + m[1].length });
  }
  return out;
}

function normaRigaPdf(riga) {
  return String(riga || '').toLowerCase().replace(/\s+/g, ' ');
}

// Quanto è «sicura» una riga come totale imponibile (0 = non è un totale).
// Restituisce { punti, pos, generico, rigaIva }: pos = dove finisce
// l'etichetta; generico = solo «Totale»/«Tot.»; rigaIva = riga dell'IVA
// (es. «IVA 22% 1.650,00»): un «Totale» generico che viene DOPO è quello
// con l'IVA.
function etichettaTotalePdf(riga) {
  const r = normaRigaPdf(riga);
  const dopo = function(re) { const m = re.exec(r); return m ? m.index + m[0].length : -1; };
  const conIva = /\biva\b/.test(r);
  const ivaEsclusa = RE_IVA_ESCLUSA_PDF.test(r);
  const ivaInclusa = /a pagare|\bivat|iva inclus|compres[ao] (l'\s?)?iva/.test(r);
  const no = { punti: 0, pos: -1, generico: false, rigaIva: conIva && !ivaEsclusa && !ivaInclusa };
  const si = function(punti, pos, generico) { return { punti: punti, pos: pos, generico: !!generico, rigaIva: false }; };
  if (/non imponibil/.test(r)) return no;
  let p = dopo(/totale imponibile|imponibile totale/);
  if (p >= 0) return si(100, p);
  if (RE_NON_TOTALE_PDF.test(r)) return no; // «Totale oneri della sicurezza», acconti
  p = dopo(/imponibile/);
  if (p >= 0) return si(90, p);
  if (ivaEsclusa) {
    // l'importo è il primo dopo «Totale», prima o dopo «IVA esclusa»
    p = dopo(/totale/);
    if (p >= 0) return si(85, p);
  }
  if (ivaInclusa) return no;
  p = dopo(/totale netto|netto totale|importo netto/);
  if (p >= 0) return si(70, p);
  if (conIva || /document|fattur|lord|sub ?-?totale|parzial|sconto/.test(r)) return no;
  p = dopo(/(^|[^a-z])tot(ale|\.)(?![a-z])/);
  if (p >= 0) return si(50, p, true);
  return no;
}

// importo da solo su una riga (tabelle con il numero a capo)
function importoDaSoloPdf(riga) {
  return /^\s*(€|eur|euro)?\s*\d[\d. ]*,\d{2}\s*(€|eur|euro)?\s*$/i.test(String(riga || ''));
}

// Testo del PDF (una riga per riga di testo) → { valore, riga } o null.
// A parità di etichetta vale l'ULTIMA (il totale finale sta in fondo), ma
// un «Totale» generico dopo la riga dell'IVA è quello con l'IVA: non vale.
function trovaTotaleImponibileNelTesto(testo) {
  const righe = String(testo || '').replace(/\u00a0/g, ' ').split(/\r?\n/);
  let migliore = null;
  let dopoRigaIva = false;
  righe.forEach(function(riga, i) {
    const e = etichettaTotalePdf(riga);
    const sotto = i + 1 < righe.length && importoDaSoloPdf(righe[i + 1]) ? righe[i + 1] : '';
    if (e.rigaIva && (importiNelTestoPdf(normaRigaPdf(riga)).some(function(x) { return x.valore > 0; }) || sotto)) {
      dopoRigaIva = true;
      return;
    }
    if (!e.punti) return;
    if (e.generico && dopoRigaIva) return;
    let importo = importiNelTestoPdf(normaRigaPdf(riga).slice(e.pos))[0];
    let testoRiga = riga.trim();
    if (!importo && sotto) {
      importo = importiNelTestoPdf(normaRigaPdf(sotto))[0];
      testoRiga += ' ' + sotto.trim();
    }
    if (!importo || !(importo.valore > 0)) return;
    if (!migliore || e.punti >= migliore.punti) migliore = { punti: e.punti, valore: importo.valore, riga: testoRiga.slice(0, 160) };
  });
  return migliore ? { valore: migliore.valore, riga: migliore.riga } : null;
}

function leggiTotaleImponibileDaTesto(testo) {
  const t = trovaTotaleImponibileNelTesto(testo);
  return t ? t.valore : null;
}

// Testo di tutte le pagine con pdf.js (js/00): i pezzi alla stessa altezza
// formano una riga, da sinistra a destra.
async function testoDelPdfEsterno(file) {
  await caricaLibreriaPdfJs();
  const byte = new Uint8Array(await file.arrayBuffer());
  const pdf = await window.pdfjsLib.getDocument({ data: byte }).promise;
  const righe = [];
  try {
    for (let n = 1; n <= Math.min(pdf.numPages, 40); n++) {
      const pagina = await pdf.getPage(n);
      const contenuto = await pagina.getTextContent();
      const gruppi = [];
      contenuto.items.forEach(function(it) {
        if (!it || typeof it.str !== 'string' || !it.str.trim()) return;
        const x = it.transform[4], y = it.transform[5];
        let g = gruppi.find(function(gg) { return Math.abs(gg.y - y) < 3; });
        if (!g) { g = { y: y, pezzi: [] }; gruppi.push(g); }
        g.pezzi.push({ x: x, fine: x + (Number(it.width) || 0), s: it.str });
      });
      gruppi.sort(function(a, b) { return b.y - a.y; }).forEach(function(g) {
        g.pezzi.sort(function(a, b) { return a.x - b.x; });
        let riga = '';
        g.pezzi.forEach(function(pz, i) {
          // pezzi attaccati («1.234» + «,56»): niente spazio in mezzo
          riga += (i && pz.x - g.pezzi[i - 1].fine > 1 ? ' ' : '') + pz.s;
        });
        righe.push(riga);
      });
    }
  } finally {
    try { pdf.destroy(); } catch (e) { /* già chiuso */ }
  }
  return righe.join('\n');
}

async function caricaPdfEsternoPreventivo(id) {
  const { data, error } = await db.from('preventivi')
    .select('id,numero,stato,sostituito_da,totale_imponibile,pdf_esterno_titolare_path,pdf_esterno_titolare_nome,' +
            'pdf_esterno_titolare_caricato_il,pdf_esterno_caricato_da_nome,inviato_a_rappresentante_il')
    .eq('id', id).maybeSingle();
  if (error || !data) return null;
  return data;
}

async function apriPdfEsternoPreventivo(percorso) {
  if (!percorso) return;
  const { data, error } = await firmaFile('preventivi-documenti', percorso, 3600);
  if (error || !data?.signedUrl) { toast('PDF non aperto: ' + (error?.message || 'file non trovato'), 'err'); return; }
  if (typeof apriPdfStessaScheda === 'function') apriPdfStessaScheda(data.signedUrl);
  else window.open(data.signedUrl, '_blank');
}

function pdfEsternoInBozza(p) {
  return !!p && (p.stato || 'bozza') === 'bozza' && !p.sostituito_da;
}

function htmlAvvisoTotalePdfEsterno(p) {
  return totaleSoloNelPdfEsterno(p) ? `
    <div class="al2 w" style="font-size:12px;margin-top:8px">
      Il prezzo è solo nel PDF: nel gestionale il totale resta 0 €. L'anticipo
      si scrive in euro; la commessa nasce senza importo e senza posizioni.
    </div>` : '';
}

function htmlTotalePdfEsterno(p) {
  const totale = numeroPreventivo(p && p.totale_imponibile);
  return totale > 0
    ? 'Totale imponibile: <b>' + esc(euroPreventivo(totale)) + '</b>'
    : 'Totale imponibile: <b>non scritto</b> (solo nel PDF)';
}

// ---- Riquadro nel riepilogo del preventivo ------------------------------
function disegnaRiepilogoPdfEsterno() {
  const box = ge('pvd-riepilogo-content');
  if (!box) return;
  const vecchio = ge('pdfest-riepilogo');
  if (vecchio) vecchio.remove();
  const p = PDF_ESTERNO.preventivo;
  if (!p || p.id !== currentPreventivoId || !pdfImportatoEsterno(p)) return;
  box.insertAdjacentHTML('beforeend', `
    <div id="pdfest-riepilogo" class="al2 i" style="margin-top:12px;font-size:13px">
      📄 <b>Preventivo fatto fuori dal gestionale</b>: ${esc(p.pdf_esterno_titolare_nome || 'PDF')}
      · importato ${p.pdf_esterno_caricato_da_nome ? 'da ' + esc(p.pdf_esterno_caricato_da_nome) + ' ' : ''}il ${esc(dataPdfEsterno(p.pdf_esterno_titolare_caricato_il))}
      · ${htmlTotalePdfEsterno(p)}
      <button class="btn sm" style="margin-left:8px" onclick="apriPdfEsternoPreventivo(PDF_ESTERNO.preventivo && PDF_ESTERNO.preventivo.pdf_esterno_titolare_path)">👁️ Apri il PDF</button>
      ${htmlAvvisoTotalePdfEsterno(p)}
    </div>`);
}

// ---- Editor delle voci ---------------------------------------------------
function htmlCardPdfEsterno(p) {
  const inBozza = pdfEsternoInBozza(p);
  return `
    <div class="card pdfest-ui" id="pdfest-card" style="margin-bottom:14px;border-left:4px solid var(--g)">
      <div style="font-size:14px;font-weight:700">📄 Preventivo importato (fatto fuori dal gestionale)</div>
      <div style="font-size:13px;margin:6px 0">
        <b>${esc(p.pdf_esterno_titolare_nome || 'PDF')}</b>
        · importato ${p.pdf_esterno_caricato_da_nome ? 'da ' + esc(p.pdf_esterno_caricato_da_nome) + ' ' : ''}il ${esc(dataPdfEsterno(p.pdf_esterno_titolare_caricato_il))}
      </div>
      <div style="font-size:12px;color:var(--m)">
        Il cliente riceve questo PDF: le voci qui sotto non servono e «📄 Genera PDF cliente» non si usa.
      </div>
      <div id="pdfest-totale" style="font-size:13px;margin-top:8px">
        ${htmlTotalePdfEsterno(p)}
        ${inBozza ? '<button class="btn sm" style="margin-left:8px" onclick="apriTotalePdfEsterno()">✏️ Correggi il totale</button>' : ''}
      </div>
      ${htmlAvvisoTotalePdfEsterno(p)}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
        <button class="btn sm" onclick="apriPdfEsternoPreventivo(PDF_ESTERNO.preventivo && PDF_ESTERNO.preventivo.pdf_esterno_titolare_path)">👁️ Apri il PDF</button>
        ${inBozza ? `
          <button class="btn sm" onclick="sceglierePdfEsterno()">🔁 Sostituisci</button>
          <button class="btn sm" style="color:var(--r)" onclick="togliPdfEsterno()">🗑️ Togli il PDF</button>` : ''}
      </div>
      ${inBozza ? `
        <button class="btn warn" id="pdfest-invia" style="margin-top:12px" onclick="inviaPreventivoPdfEsterno()">
          📤 Salva preventivo e invia a titolare e rappresentante
        </button>` : `
        <div class="al2 ok" style="margin-top:10px;font-size:12px">
          Inviato al rappresentante${p.inviato_a_rappresentante_il ? ' il ' + esc(dataPdfEsterno(p.inviato_a_rappresentante_il)) : ''}.
        </div>`}
    </div>`;
}

function aggiungiPdfEsternoEditor() {
  const box = ge('pvd-costi-content');
  if (!box) return;
  box.querySelectorAll('.pdfest-ui').forEach(function(n) { n.remove(); });
  const p = PDF_ESTERNO.preventivo;
  if (PDF_ESTERNO.attivo !== true || !p || p.id !== currentPreventivoId || !puoImportarePdfEsterno()) return;

  if (pdfEsternoInBozza(p)) {
    const bottone = `
      <button class="btn sm pdfest-ui" id="pdfest-importa" onclick="sceglierePdfEsterno()"
        title="Preventivo fatto fuori dal gestionale: scegli il PDF e basta, il cliente riceve quello">
        📄 Importa preventivo PDF
      </button>
      <input type="file" id="pdfest-file" class="pdfest-ui" accept="application/pdf,.pdf" style="display:none" onchange="importaPdfEsternoScelto(this)">`;
    const computo = box.querySelector('button[onclick^="apriImportComputoCliente"]');
    if (computo) computo.insertAdjacentHTML('afterend', bottone);
    else box.insertAdjacentHTML('afterbegin', '<div class="pdfest-ui" style="margin-bottom:10px">' + bottone + '</div>');
  }

  if (pdfImportatoEsterno(p)) {
    box.insertAdjacentHTML('afterbegin', htmlCardPdfEsterno(p));
    box.querySelectorAll('button[onclick^="generaPreventivoClientePDF"],button[onclick^="inviaPdfClienteATitolareERappresentante"]')
      .forEach(function(b) { b.style.display = 'none'; });
  }
}

function sceglierePdfEsterno() {
  const input = ge('pdfest-file');
  if (input) input.click();
}

async function aggiornaDopoPdfEsterno(id) {
  if (typeof openPreventivoDetail === 'function') await openPreventivoDetail(id);
}

// Scelta del file: controlli, poi la finestra del totale (il caricamento
// parte solo con «📄 Importa il PDF»).
async function importaPdfEsternoScelto(input) {
  const file = input && input.files && input.files[0];
  if (input) input.value = '';
  const p = PDF_ESTERNO.preventivo;
  if (!file || !p) return;
  if (!puoImportarePdfEsterno()) { toast('Il PDF lo importano Acquisti o il titolare', 'err'); return; }
  if (!(file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) {
    toast('Scegli un file PDF', 'err');
    return;
  }
  if (file.size > PDF_ESTERNO_MAX_MB * 1024 * 1024) {
    toast('Il PDF è troppo grande (al massimo ' + PDF_ESTERNO_MAX_MB + ' MB)', 'err');
    return;
  }
  if (p.pdf_esterno_titolare_path && !confirm(
    'Sostituire il PDF importato «' + (p.pdf_esterno_titolare_nome || 'PDF') + '» con «' + file.name + '»?'
  )) return;
  PDF_ESTERNO.fileInAttesa = file;
  apriFinestraTotalePdfEsterno('importa', file);
}

// ---- Finestra «Totale imponibile del preventivo (€)» --------------------
function preparaFinestraTotalePdfEsterno() {
  if (ge('m-pdfest-totale')) return;
  document.body.insertAdjacentHTML('beforeend',
    '<div class="mbg" id="m-pdfest-totale"><div class="modal" style="max-width:520px">' +
      '<button class="x" onclick="chiudiTotalePdfEsterno()">×</button>' +
      '<h3 id="mpt-titolo">📄 Importa preventivo PDF</h3>' +
      '<div id="mpt-file" style="font-size:13px;margin-bottom:10px"></div>' +
      '<div class="fg"><label for="mpt-totale">Totale imponibile del preventivo (€)</label>' +
        '<input id="mpt-totale" type="text" inputmode="decimal" autocomplete="off" placeholder="es. 12.345,67"' +
        ' oninput="this.dataset.toccato=\'1\';virgolaCampoImportoPreventivo(this)" onpaste="this.dataset.toccato=\'1\';incollaImportoPreventivo(event,this)"' +
        ' onkeydown="if(event.key===\'Enter\'){event.preventDefault();confermaTotalePdfEsterno();}"></div>' +
      '<div id="mpt-stato" style="font-size:12px;margin-top:6px"></div>' +
      '<div style="font-size:12px;color:var(--m);margin-top:8px">Senza IVA. Si può lasciare vuoto: il prezzo resta solo nel PDF ' +
        '(anticipo in euro, commessa senza importo). Scritto, anticipo, provvigione e commessa lo usano come per gli altri preventivi.</div>' +
      '<div class="ma"><button class="btn" type="button" onclick="chiudiTotalePdfEsterno()">Annulla</button>' +
        '<button class="btn p" type="button" id="mpt-ok" onclick="confermaTotalePdfEsterno()">📄 Importa il PDF</button></div>' +
    '</div></div>');
  const m = ge('m-pdfest-totale');
  m.addEventListener('click', function(e) { if (e.target === m) chiudiTotalePdfEsterno(); });
}

function statoTotalePdfEsterno(html, classe) {
  const box = ge('mpt-stato');
  if (box) box.innerHTML = html ? '<div class="al2 ' + (classe || 'i') + '" style="margin:0">' + html + '</div>' : '';
}

function scriviCampoTotalePdfEsterno(valore) {
  const campo = ge('mpt-totale');
  if (!campo) return;
  campo.value = valore > 0 ? importoConVirgolaPreventivo(valore, 2) : '';
}

function apriFinestraTotalePdfEsterno(modo, file) {
  const p = PDF_ESTERNO.preventivo;
  if (!p) return;
  preparaFinestraTotalePdfEsterno();
  PDF_ESTERNO.modoTotale = modo;
  const lettura = ++PDF_ESTERNO.letturaTotale;
  const campo = ge('mpt-totale');
  campo.dataset.toccato = '';
  campo.disabled = false;
  ge('mpt-ok').disabled = false;
  const totaleOra = numeroPreventivo(p.totale_imponibile);
  if (modo === 'importa') {
    ge('mpt-titolo').textContent = '📄 Importa preventivo PDF';
    ge('mpt-ok').textContent = '📄 Importa il PDF';
    ge('mpt-file').innerHTML = 'File: <b>' + esc(file.name) + '</b>';
    scriviCampoTotalePdfEsterno(0);
    statoTotalePdfEsterno('⏳ Leggo il totale dal PDF…');
  } else {
    ge('mpt-titolo').textContent = '✏️ Totale del preventivo importato';
    ge('mpt-ok').textContent = '💾 Salva il totale';
    ge('mpt-file').innerHTML = 'PDF: <b>' + esc(p.pdf_esterno_titolare_nome || 'PDF') + '</b>';
    scriviCampoTotalePdfEsterno(totaleOra);
    statoTotalePdfEsterno(totaleOra > 0 ? '' : 'Non scritto: il prezzo è solo nel PDF. Scrivilo tu, se vuoi.', 'w');
  }
  openM('m-pdfest-totale');
  setTimeout(function() { try { campo.focus(); } catch (e) { /* finestra chiusa */ } }, 50);
  if (modo !== 'importa') return;

  testoDelPdfEsterno(file).then(function(testo) {
    return trovaTotaleImponibileNelTesto(testo);
  }).catch(function(e) {
    console.warn('Totale non letto dal PDF:', e);
    return null;
  }).then(function(trovato) {
    if (lettura !== PDF_ESTERNO.letturaTotale || PDF_ESTERNO.modoTotale !== 'importa') return;
    const toccato = campo.dataset.toccato === '1';
    if (trovato) {
      if (!toccato) scriviCampoTotalePdfEsterno(trovato.valore);
      statoTotalePdfEsterno('Letto dal PDF: controlla che sia giusto.<br><span style="color:var(--m)">Riga: «' +
        esc(trovato.riga) + '»</span>', 'ok');
    } else if (totaleOra > 0) {
      if (!toccato) scriviCampoTotalePdfEsterno(totaleOra);
      statoTotalePdfEsterno('Non trovato nel PDF: è il totale che c\'è già nel gestionale (' + esc(euroPreventivo(totaleOra)) +
        '). Controllalo o scrivilo tu.', 'w');
    } else {
      statoTotalePdfEsterno('Non trovato nel PDF: scrivilo tu.', 'w');
    }
  });
}

function apriTotalePdfEsterno() {
  const p = PDF_ESTERNO.preventivo;
  if (!pdfImportatoEsterno(p) || !pdfEsternoInBozza(p) || !puoImportarePdfEsterno()) return;
  PDF_ESTERNO.fileInAttesa = null;
  apriFinestraTotalePdfEsterno('correggi');
}

function chiudiTotalePdfEsterno() {
  PDF_ESTERNO.fileInAttesa = null;
  PDF_ESTERNO.modoTotale = null;
  PDF_ESTERNO.letturaTotale++;
  closeM('m-pdfest-totale');
}

// Valore del campo: null = vuoto; NaN = scritto male
function valoreCampoTotalePdfEsterno() {
  const testo = String(v('mpt-totale') || '').trim();
  if (!testo) return null;
  if (!/\d/.test(testo) || /-/.test(testo)) return NaN;
  const n = Math.round(leggiImportoPreventivo(testo) * 100) / 100;
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

// Scrive il totale solo se è cambiato (vuoto = 0, solo nel PDF).
// Restituisce null (non salvato) o il totale SALVATO, quello che restituisce
// la RPC: con lo sconto sul preventivo trg_preventivi_00_sconto lo ricalcola
// e può essere diverso da quello scritto.
async function scriviTotalePdfEsterno(id, totale, totalePrima) {
  const prima = Math.round(numeroPreventivo(totalePrima) * 100) / 100;
  if ((totale || 0) === prima) return prima;
  const { data, error } = await db.rpc('imposta_totale_pdf_esterno', { p_preventivo: id, p_totale: totale });
  if (error) { toast('Totale non salvato: ' + error.message, 'err'); return null; }
  const salvato = data && data.totale_imponibile !== undefined && data.totale_imponibile !== null
    ? Math.round(numeroPreventivo(data.totale_imponibile) * 100) / 100 : (totale || 0);
  return salvato;
}

// Totale salvato diverso da quello scritto: lo ha ricalcolato il database
// (voci scontate, trg_preventivi_00_sconto). Avviso giallo.
function totaleRicalcolatoPdfEsterno(scritto, salvato) {
  return salvato !== null && Math.abs((scritto || 0) - salvato) >= 0.005;
}
function avvisoTotaleRicalcolatoPdfEsterno(prefisso, scritto, salvato) {
  toast((prefisso ? prefisso + ', ma il' : 'Il') + ' totale è stato ricalcolato dalle voci scontate: salvato ' +
    euroPreventivo(salvato) + ' invece di ' + euroPreventivo(scritto || 0), 'warn');
}

async function confermaTotalePdfEsterno() {
  const p = PDF_ESTERNO.preventivo;
  const modo = PDF_ESTERNO.modoTotale;
  if (!p || !modo) return;
  const totale = valoreCampoTotalePdfEsterno();
  if (Number.isNaN(totale)) { toast('Scrivi il totale come 12.345,67 (oppure lascia vuoto)', 'err'); return; }
  const bottone = ge('mpt-ok');
  if (bottone) bottone.disabled = true;
  try {
    if (modo === 'correggi') {
      const salvato = await scriviTotalePdfEsterno(p.id, totale, p.totale_imponibile);
      if (salvato !== null) {
        chiudiTotalePdfEsterno();
        if (totaleRicalcolatoPdfEsterno(totale, salvato)) avvisoTotaleRicalcolatoPdfEsterno('', totale, salvato);
        else toast(salvato > 0 ? 'Totale salvato: ' + euroPreventivo(salvato) : 'Totale tolto: il prezzo è solo nel PDF', 'ok');
        await aggiornaDopoPdfEsterno(p.id);
      }
      return;
    }
    const file = PDF_ESTERNO.fileInAttesa;
    if (!file) return;
    const ok = await caricaPdfEsternoConTotale(p, file, totale);
    if (ok) {
      chiudiTotalePdfEsterno();
      await aggiornaDopoPdfEsterno(p.id);
    }
  } finally {
    if (bottone) bottone.disabled = false;
  }
}

async function caricaPdfEsternoConTotale(p, file, totale) {
  let nomeSicuro = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!/\.pdf$/i.test(nomeSicuro)) nomeSicuro += '.pdf';
  const percorso = p.id + '/pdf-esterno/' + Date.now() + '_' + nomeSicuro;

  const { error: erroreUpload } = await db.storage.from('preventivi-documenti')
    .upload(percorso, file, { contentType: 'application/pdf', upsert: false });
  if (erroreUpload) { toast('PDF non caricato: ' + erroreUpload.message, 'err'); return false; }

  const { data, error } = await db.rpc('imposta_pdf_esterno_preventivo', {
    p_preventivo: p.id, p_path: percorso, p_nome: file.name
  });
  if (error) {
    await db.storage.from('preventivi-documenti').remove([percorso]);
    toast('PDF non collegato al preventivo: ' + error.message, 'err');
    return false;
  }
  if (data && data.vecchio_path) {
    const { error: erroreVecchio } = await db.storage.from('preventivi-documenti').remove([data.vecchio_path]);
    if (erroreVecchio) console.warn('PDF di prima rimasto nel bucket:', erroreVecchio.message);
  }
  // il PDF è collegato: se il totale non si salva lo si corregge dal riquadro
  const salvato = await scriviTotalePdfEsterno(p.id, totale, p.totale_imponibile);
  if (salvato === null) toast('PDF importato, ma il totale no: correggilo con «✏️ Correggi il totale»', 'err');
  else if (totaleRicalcolatoPdfEsterno(totale, salvato)) avvisoTotaleRicalcolatoPdfEsterno('PDF importato', totale, salvato);
  else toast('PDF importato' + (salvato > 0 ? ' con il totale di ' + euroPreventivo(salvato) : '') + ': ora puoi inviarlo a titolare e rappresentante', 'ok');
  return true;
}

async function togliPdfEsterno() {
  const p = PDF_ESTERNO.preventivo;
  if (!pdfImportatoEsterno(p)) return;
  if (!confirm('Togliere il PDF importato «' + (p.pdf_esterno_titolare_nome || 'PDF') + '»? Il preventivo resta in bozza.')) return;
  const { data, error } = await db.rpc('togli_pdf_esterno_preventivo', { p_preventivo: p.id });
  if (error) { toast('PDF non tolto: ' + error.message, 'err'); return; }
  if (data && data.vecchio_path) {
    const { error: erroreFile } = await db.storage.from('preventivi-documenti').remove([data.vecchio_path]);
    if (erroreFile) console.warn('PDF tolto dal preventivo ma rimasto nel bucket:', erroreFile.message);
  }
  toast('PDF tolto dal preventivo', 'ok');
  await aggiornaDopoPdfEsterno(p.id);
}

async function inviaPreventivoPdfEsterno() {
  const p = PDF_ESTERNO.preventivo;
  if (!pdfImportatoEsterno(p)) { toast('Importa prima il PDF del preventivo', 'err'); return; }
  const totale = numeroPreventivo(p.totale_imponibile);
  let testo = 'Inviare il preventivo n. ' + (p.numero || '—') + ' al rappresentante, da far firmare al cliente, ' +
    'e al titolare (solo un avviso: non deve approvarlo)?\n\n' +
    'Il cliente riceve il PDF importato «' + (p.pdf_esterno_titolare_nome || 'PDF') + '».\n' +
    'Per questo preventivo non si fanno i controlli delle voci (margine, voci obbligatorie, km): il prezzo è nel PDF.';
  if (totale > 0) {
    testo += '\n\nTotale imponibile nel gestionale: ' + euroPreventivo(totale) +
      '. Anticipo, provvigione e commessa usano questo: controlla che sia lo stesso del PDF.';
  } else {
    testo += '\n\nTotale imponibile non scritto: il prezzo resta solo nel PDF (anticipo in euro, commessa senza importo).';
  }
  if (!confirm(testo)) return;
  const bottone = ge('pdfest-invia');
  if (bottone) bottone.disabled = true;
  const { error } = await db.rpc('invia_preventivo_pdf_esterno', { p_preventivo: p.id });
  if (error) {
    if (bottone) bottone.disabled = false;
    toast('Invio non riuscito: ' + error.message, 'err');
    return;
  }
  toast('Preventivo inviato: il rappresentante lo fa firmare, il titolare ha l\'avviso', 'ok');
  await aggiornaDopoPdfEsterno(p.id);
}

// ---- Aggancio a dettaglio ed editor -------------------------------------
async function mostraPdfEsternoDettaglio(id) {
  if (!(await verificaPdfEsternoDisponibile())) return;
  if (id !== currentPreventivoId) return;
  const p = await caricaPdfEsternoPreventivo(id);
  if (id !== currentPreventivoId) return;
  PDF_ESTERNO.preventivo = p;
  disegnaRiepilogoPdfEsterno();
  aggiungiPdfEsternoEditor();
}

if (typeof openPreventivoDetail === 'function') {
  const apriDettaglioSenzaPdfEsterno = openPreventivoDetail;
  openPreventivoDetail = async function(id) {
    const risultato = await apriDettaglioSenzaPdfEsterno.apply(this, arguments);
    try { await mostraPdfEsternoDettaglio(id); } catch (e) { console.warn('PDF importato non mostrato:', e); }
    return risultato;
  };
}

if (typeof disegnaVociPreventivo === 'function') {
  const disegnaVociSenzaPdfEsterno = disegnaVociPreventivo;
  disegnaVociPreventivo = function() {
    const risultato = disegnaVociSenzaPdfEsterno.apply(this, arguments);
    try { aggiungiPdfEsternoEditor(); } catch (e) { console.warn(e); }
    return risultato;
  };
}

// «💾 Salva» delle voci (js/18e): senza voci con prezzo scriverebbe il
// totale 0 sopra quello letto dal PDF. Finché il preventivo ha il PDF
// importato, è in bozza e le voci valgono 0 resta il totale scritto.
if (typeof datiStrutturaPreventivo === 'function') {
  const datiStrutturaSenzaPdfEsterno = datiStrutturaPreventivo;
  datiStrutturaPreventivo = function() {
    const dati = datiStrutturaSenzaPdfEsterno.apply(this, arguments) || {};
    try {
      const p = PDF_ESTERNO.preventivo;
      if (PDF_ESTERNO.attivo === true && p && p.id === currentPreventivoId && pdfImportatoEsterno(p) &&
          pdfEsternoInBozza(p) && numeroPreventivo(p.totale_imponibile) > 0) {
        const voci = typeof tutteLeVociPreventivo === 'function' ? tutteLeVociPreventivo() : vociPreventivoDati.slice();
        if (!(numeroPreventivo(totaleVociClientePreventivo(voci)) > 0)) {
          return Object.assign({}, dati, { totale_imponibile: numeroPreventivo(p.totale_imponibile) });
        }
      }
    } catch (e) { console.warn(e); }
    return dati;
  };
}

// ---- Anticipo con il totale nel PDF (avviso, mai blocco) ------------------
// Esito del rappresentante (finestra «Accettato», js/18h)
if (typeof preparaAnticipoEsitoPreventivo === 'function') {
  const preparaAnticipoSenzaPdfEsterno = preparaAnticipoEsitoPreventivo;
  preparaAnticipoEsitoPreventivo = async function(preventivoId, accetta) {
    PDF_ESTERNO.esitoSenzaTotale = false;
    const risultato = await preparaAnticipoSenzaPdfEsterno.apply(this, arguments);
    try {
      if (accetta && anticipoEsitoAttivo && (await verificaPdfEsternoDisponibile())) {
        const p = await caricaPdfEsternoPreventivo(preventivoId);
        if (totaleSoloNelPdfEsterno(p)) {
          PDF_ESTERNO.esitoSenzaTotale = true;
          const riga = ge('mep-anticipo-totale');
          if (riga) riga.textContent = 'Il prezzo è nel PDF importato (nel gestionale il totale è 0 €): scrivi l\'anticipo in euro.';
          aggiornaAnticipoEsitoPreventivo();
        }
      }
    } catch (e) { console.warn(e); }
    return risultato;
  };
}

if (typeof datiAnticipoEsitoPreventivo === 'function') {
  const datiEsitoSenzaPdfEsterno = datiAnticipoEsitoPreventivo;
  datiAnticipoEsitoPreventivo = function() {
    if (PDF_ESTERNO.esitoSenzaTotale && anticipoEsitoAttivo && !anticipoEsitoNonCaricato) {
      return datiAnticipoValidi(sceltaAnticipoEsito(), v('mep-anticipo-tipo'), v('mep-anticipo-valore'), TOTALE_LIBERO_PDF_ESTERNO, false);
    }
    return datiEsitoSenzaPdfEsterno.apply(this, arguments);
  };
}

// Editor del preventivo (anticipo indicato da Acquisti, js/18e: unica
// chiamata con consentiNonIndicato = true)
if (typeof datiAnticipoValidi === 'function') {
  const datiAnticipoSenzaPdfEsterno = datiAnticipoValidi;
  datiAnticipoValidi = function(richiesto, tipo, valore, totale, consentiNonIndicato) {
    const p = PDF_ESTERNO.preventivo;
    if (consentiNonIndicato === true && PDF_ESTERNO.attivo === true && p && p.id === currentPreventivoId &&
        p.pdf_esterno_titolare_path && !(numeroPreventivo(totale) > 0)) {
      // totale scritto dal PDF: quello; altrimenti nessun limite
      totale = numeroPreventivo(p.totale_imponibile) > 0 ? numeroPreventivo(p.totale_imponibile) : TOTALE_LIBERO_PDF_ESTERNO;
    }
    return datiAnticipoSenzaPdfEsterno.call(this, richiesto, tipo, valore, totale, consentiNonIndicato);
  };
}

// Segreteria: fattura d'anticipo registrata a mano (js/18h)
if (typeof apriAnticipoSegreteria === 'function') {
  const apriAnticipoSegreteriaSenzaPdfEsterno = apriAnticipoSegreteria;
  apriAnticipoSegreteria = async function(preventivoId, modo) {
    const risultato = await apriAnticipoSegreteriaSenzaPdfEsterno.apply(this, arguments);
    try {
      if (modo === 'fattura' && ge('mas-preventivo-id')?.value === preventivoId && (await verificaPdfEsternoDisponibile())) {
        const p = await caricaPdfEsternoPreventivo(preventivoId);
        if (totaleSoloNelPdfEsterno(p)) {
          anticipoSegreteriaTotale = TOTALE_LIBERO_PDF_ESTERNO;
          const riepilogo = ge('mas-riepilogo');
          if (riepilogo) {
            riepilogo.insertAdjacentHTML('beforeend', `
              <div class="al2 w" style="margin-top:8px;font-size:12px">
                📄 Preventivo fatto fuori dal gestionale: il prezzo è nel PDF (nel gestionale il totale è 0 €).
                Scrivi tu l'importo della fattura d'anticipo.
                <button class="btn sm" style="margin-left:6px" onclick="apriPdfEsternoPreventivo('${esc(p.pdf_esterno_titolare_path)}')">👁️ Apri il PDF</button>
              </div>`);
          }
          aggiornaBottoneAnticipoSegreteria();
        }
      }
    } catch (e) { console.warn(e); }
    return risultato;
  };
}

// Segreteria: fattura d'anticipo emessa dal gestionale (js/44)
if (typeof apriEmissioneAnticipo === 'function' && typeof apriEmissione === 'function') {
  const apriEmissioneAnticipoSenzaPdfEsterno = apriEmissioneAnticipo;
  apriEmissioneAnticipo = async function(preventivoId) {
    PDF_ESTERNO.emissioneSenzaTotale = null;
    try {
      if (await verificaPdfEsternoDisponibile()) {
        const p = await caricaPdfEsternoPreventivo(preventivoId);
        if (totaleSoloNelPdfEsterno(p)) PDF_ESTERNO.emissioneSenzaTotale = preventivoId;
      }
    } catch (e) { console.warn(e); }
    try { return await apriEmissioneAnticipoSenzaPdfEsterno.apply(this, arguments); }
    finally { PDF_ESTERNO.emissioneSenzaTotale = null; }
  };
  const apriEmissioneSenzaPdfEsterno = apriEmissione;
  apriEmissione = function(conf) {
    if (conf && conf.modo === 'anticipo' && PDF_ESTERNO.emissioneSenzaTotale && conf.preventivoId === PDF_ESTERNO.emissioneSenzaTotale) {
      conf.massimo = TOTALE_LIBERO_PDF_ESTERNO;
      setTimeout(function() { toast('Preventivo fatto fuori dal gestionale: il prezzo è nel PDF, scrivi tu l\'importo dell\'anticipo', 'ok'); }, 0);
    }
    return apriEmissioneSenzaPdfEsterno.apply(this, arguments);
  };
}

if (typeof TIPI_AVVISO !== 'undefined' && TIPI_AVVISO && !TIPI_AVVISO.preventivo_pdf_esterno) {
  TIPI_AVVISO.preventivo_pdf_esterno = { icona: '📄', nome: 'Preventivo importato da PDF inviato al rappresentante' };
}
