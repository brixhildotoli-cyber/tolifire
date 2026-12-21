// =====================================================================
// F21.9 — REVISIONI DEL DOCUMENTO FINALE (sql/356).
// Un documento finale già firmato (o in attesa del saldo, o consegnato al
// cliente) si corregge con una NUOVA REVISIONE (Rev. 1, 2, ...): motivo dalla
// lista e nota. La revisione di prima resta in archivio «sostituita» (PDF,
// firma, consegna com'erano); il documento riparte «in raccolta» e rifà il
// giro di F21.5 (js/172): la segreteria rigenera il PDF corretto (js/37 stampa
// «Rev. N, sostituisce la Rev. N-1» e il motivo) e lo manda al controllo, il
// capo tecnico controlla, l'ingegnere firma, la segreteria consegna con la
// regola del saldo di sempre (già soddisfatta se il cliente ha pagato tutto).
// Dove si vede:
//   - commessa, riquadro «📑 Documenti finali» (js/172): «Rev. N» con il
//     motivo, «🔁 Nuova revisione» (segreteria, titolare) sotto un documento
//     firmato o consegnato, avviso giallo se il PDF della cartella Chiusura è
//     ancora quello di prima (conferma su «📨 Manda al controllo», mai un
//     blocco), «Revisioni sostituite (N)» con i PDF dell'archivio;
//   - ingegnere, «✍️ Da firmare»: la riga dice che firma una revisione e
//     perché; tra i «Firmati negli ultimi 30 giorni» «🔁 Nuova revisione»
//     (avviso alla segreteria, che rigenera il PDF).
// Prima della firma non serve una revisione: «Torna in raccolta» e «Ritira
// dalla firma» di sempre.
// Senza sql/356 (revisioni_documento_finale_attiva assente, 404) tutto come
// prima: niente bottoni, niente righe, js/37 stampa la revisione di sempre.
// =====================================================================

const REV_DOCFIN = { attiva: null, inVerifica: null, inCorso: false, info: {} };
const RUOLI_REVISIONE_DOCFIN = ['titolare', 'segreteria', 'ingegnere'];
const MOTIVI_REVISIONE_DOCFIN = [
  ['matricola_errata', 'Matricola o lotto da correggere'],
  ['dati_cliente', 'Dati del cliente o della sede da correggere'],
  ['posizioni_prodotti', 'Posizioni o prodotti da correggere'],
  ['certificati', 'Certificato o scheda tecnica da aggiornare'],
  ['richiesta_cliente', 'Richiesta del cliente o dell\'ente'],
  ['altro', 'Altro (scrivi cosa si corregge)']
];
const TIPO_AVVISO_DOCFIN_REVISIONE = 'documento_finale_revisione';

async function verificaRevisioniDocFinDisponibili() {
  if (REV_DOCFIN.attiva !== null) return REV_DOCFIN.attiva;
  if (!REV_DOCFIN.inVerifica) REV_DOCFIN.inVerifica = verificaRevDocFinUnaVolta().finally(function() { REV_DOCFIN.inVerifica = null; });
  return REV_DOCFIN.inVerifica;
}

async function verificaRevDocFinUnaVolta() {
  try {
    if (typeof verificaDocumentiFinaliStatiDisponibili === 'function' && !(await verificaDocumentiFinaliStatiDisponibili())) { REV_DOCFIN.attiva = false; return false; }
    const { data, error } = await db.rpc('revisioni_documento_finale_attiva');
    if (!error) REV_DOCFIN.attiva = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883' || /revisioni_documento_finale_attiva/.test(error.message || '')) REV_DOCFIN.attiva = false;   // sql/356 non c'è
    else return false;
  } catch (e) { return false; }
  return REV_DOCFIN.attiva;
}

// ── Piccoli aiuti ───────────────────────────────────────────────────
function nomeMotivoRevisioneDocFin(m) {
  const x = MOTIVI_REVISIONE_DOCFIN.find(function(r) { return r[0] === m; });
  return x ? x[1].replace(/ \(scrivi cosa si corregge\)$/, '') : (m || '');
}
function testoMotivoRevisioneDocFin(r) {
  return (r.revisione_motivo === 'altro' ? '' : nomeMotivoRevisioneDocFin(r.revisione_motivo)) +
    (r.revisione_nota ? (r.revisione_motivo === 'altro' ? '' : ' · ') + r.revisione_nota : '');
}
function dataRevDocFin(t) { return t ? new Date(t).toLocaleDateString('it-IT') : ''; }

// Revisione del documento attivo di una commessa (per il PDF di js/37):
// null senza sql/356 o con la revisione 0.
// Il NUMERO STAMPATO non è la revisione interna del database: prima di F21.9
// il PDF stampava «file salvati + 1» (una dichiarazione rigenerata porta già
// «Rev. 2»). Quindi:
//   - numero stampato sul documento sostituito = posizione del suo PDF tra i
//     file salvati con lo stesso prefisso (ordine di caricamento), data =
//     giorno in cui è stato salvato (la data di emissione stampata);
//   - numero della correzione = max(file salvati + 1, sostituito + 1): sempre
//     più alto di quello che il cliente ha già in mano.
// documenti = file della commessa, prefisso = prefisso dei file generati,
// numeroFile = file salvati + 1 (il numero di sempre di js/37).
async function leggiRevisioneDocumentoFinale(commessaId, tipo, documenti, prefisso, numeroFile) {
  if (!commessaId || !(await verificaRevisioniDocFinDisponibili())) return null;
  const { data, error } = await db.from('documenti_finali')
    .select('id, revisione, revisione_motivo, revisione_nota, sostituito_da, documento_id, firmato_il, inviato_il')
    .eq('commessa_id', commessaId).eq('tipo', tipo);
  if (error) { console.warn('Revisione del documento finale:', error.message); return null; }
  const righe = data || [];
  const attivo = righe.find(function(r) { return !r.sostituito_da; });
  if (!attivo || !(Number(attivo.revisione) > 0)) return null;
  const prima = righe.find(function(r) { return r.sostituito_da && Number(r.revisione) === Number(attivo.revisione) - 1; }) || null;
  const salvati = (documenti || []).filter(function(x) {
    return x.cartella === 'chiusura' && prefisso && String(x.nome_file || '').indexOf(prefisso) === 0;
  }).sort(function(a, b) { return String(a.caricato_il || '').localeCompare(String(b.caricato_il || '')) || String(a.id).localeCompare(String(b.id)); });
  const pos = prima && prima.documento_id ? salvati.findIndex(function(x) { return x.id === prima.documento_id; }) : -1;
  const stampataNumero = pos >= 0 ? pos + 1 : null;
  const stampataIl = pos >= 0 ? salvati[pos].caricato_il : null;
  const base = Number(numeroFile) || salvati.length + 1;
  return {
    revisione: Number(attivo.revisione), motivo: attivo.revisione_motivo, nota: attivo.revisione_nota || '',
    numero: stampataNumero ? Math.max(base, stampataNumero + 1) : base,
    sostituitaNumero: stampataNumero, sostituitaIl: stampataIl,
    sostituitaConsegnataIl: prima ? prima.inviato_il : null,
    sostituitaFirmataIl: prima ? prima.firmato_il : null
  };
}

// Riga stampata nel PDF della dichiarazione (js/37): numero e data COME
// STAMPATI sul documento sostituito (senza il suo PDF: «la versione precedente»)
function testoRevisioneDocFinPdf(rev) {
  if (!rev) return '';
  const quale = rev.sostituitaNumero ? 'la Rev. ' + rev.sostituitaNumero + (rev.sostituitaIl ? ' del ' + dataRevDocFin(rev.sostituitaIl) : '')
    : 'la versione precedente';
  const quando = rev.sostituitaConsegnataIl ? ', consegnata il ' + dataRevDocFin(rev.sostituitaConsegnataIl)
    : (rev.sostituitaFirmataIl ? ', firmata il ' + dataRevDocFin(rev.sostituitaFirmataIl) : '');
  const motivo = testoMotivoRevisioneDocFin({ revisione_motivo: rev.motivo, revisione_nota: rev.nota });
  return 'REVISIONE ' + rev.numero + ': sostituisce ' + quale + quando + ', che non è più valida.' +
    (motivo ? ' Motivo: ' + motivo + '.' : '');
}

// ── Commessa: riquadro «📑 Documenti finali» ─────────────────────────
function pdfVecchioDopoRevisioneDocFin(r, documenti) {
  if (!r || !(Number(r.revisione) > 0) || r.stato !== 'in_raccolta' || typeof pdfDocumentoFinale !== 'function') return false;
  const pdf = pdfDocumentoFinale(r.tipo, documenti);
  return !!(pdf && r.revisione_il && String(pdf.caricato_il || '') < String(r.revisione_il));
}

function htmlRevisioneDocFin(r, documenti) {
  const righe = [];
  if (Number(r.revisione) > 0) {
    righe.push('<div style="font-size:12px;margin-top:4px" data-docfin-rev-info="' + esc(r.tipo) + '">🔁 <b>Rev. ' + esc(r.revisione) + '</b>' +
      ' (sostituisce la Rev. ' + esc(Number(r.revisione) - 1) + '): ' + esc(testoMotivoRevisioneDocFin(r) || 'motivo non indicato') +
      (r.revisione_da_nome ? ' <span style="color:var(--m)">(' + esc(r.revisione_da_nome) + ', ' + esc(dataRevDocFin(r.revisione_il)) + ')</span>' : '') + '</div>');
  }
  if (pdfVecchioDopoRevisioneDocFin(r, documenti)) {
    righe.push('<div class="al2 w" style="font-size:12px;margin:6px 0 0" data-docfin-rev-pdf-vecchio="' + esc(r.tipo) + '">⚠️ Il PDF nella cartella Chiusura è ancora quello della Rev. ' +
      esc(Number(r.revisione) - 1) + ': ' + (r.tipo === 'dico_37_08' ? 'carica la DiCo corretta' : 'rigenera la dichiarazione con le correzioni (riquadro della dichiarazione qui sotto)') +
      ' prima di mandarla al controllo.</div>');
  }
  if (['firmato', 'da_consegnare', 'inviato'].includes(r.stato) && ['titolare', 'segreteria'].includes(ROLE)) {
    righe.push('<div style="margin-top:6px"><button type="button" class="btn sm" id="docfin-revisione-' + esc(r.tipo) + '" data-id="' + esc(r.id) + '" onclick="apriNuovaRevisioneDocFin(this.dataset.id)">🔁 Nuova revisione</button>' +
      ' <span style="font-size:11px;color:var(--m)">per correggere un documento già firmato (es. una matricola)</span></div>');
  }
  return righe.join('');
}

function htmlArchivioRevisioniDocFin(tipo, revisioni) {
  const mie = (revisioni || []).filter(function(r) { return r.tipo === tipo; });
  if (!mie.length) return '';
  return '<details style="margin-top:6px;font-size:12px" data-docfin-revisioni="' + esc(tipo) + '"><summary style="cursor:pointer;color:var(--m)">🗄 Revisioni sostituite (' + mie.length + ')</summary>' +
    mie.map(function(r) {
      const f = r.firmato || {};
      const inv = r.inviato || {};
      const bottoni = [];
      if (f.storage_path) bottoni.push('<button type="button" class="btn sm" data-path="' + esc(f.storage_path) + '" onclick="scaricaDocumentoCommessa(this.dataset.path)">📄 Firmato</button>');
      else if (r.documento && r.documento.storage_path) bottoni.push('<button type="button" class="btn sm" data-path="' + esc(r.documento.storage_path) + '" onclick="scaricaDocumentoCommessa(this.dataset.path)">📄 PDF</button>');
      return '<div style="padding:4px 0;border-top:0.5px solid var(--bo)" data-docfin-revisione-archivio="' + esc(r.id) + '">' +
        '<b>Rev. ' + esc(r.revisione) + '</b> <span class="bx bgray">Sostituita</span> il ' + esc(dataRevDocFin(r.sostituito_il)) +
        (Number(r.revisione) > 0 && r.revisione_motivo ? ' · era per: ' + esc(testoMotivoRevisioneDocFin(r)) : '') +
        (r.firmato ? '<div style="color:var(--m)">Firmata da ' + esc(f.da_nome || '') + ' il ' + esc(dataRevDocFin(f.il)) + '</div>' : '') +
        (r.inviato ? '<div style="color:var(--m)">Consegnata il ' + esc(dataRevDocFin(inv.il)) + ' via ' + esc((typeof CANALI_DOCFIN !== 'undefined' && CANALI_DOCFIN[inv.canale]) || inv.canale || '') +
          (inv.canale !== 'portale' && inv.destinatario ? ' a ' + esc(inv.destinatario) : '') + '</div>' : '') +
        (bottoni.length ? '<div style="margin-top:2px">' + bottoni.join(' ') + '</div>' : '') + '</div>';
    }).join('') + '</details>';
}

async function aggiungiRevisioniDocFin(commessa) {
  if (!commessa || typeof DOCFIN === 'undefined' || !DOCFIN.dati || DOCFIN.commessaId !== commessa.id) return;
  if (!(await verificaRevisioniDocFinDisponibili())) return;
  const box = ge('cmd-documenti-finali');
  if (!box) return;
  box.querySelectorAll('[data-docfin-rev-info], [data-docfin-rev-pdf-vecchio], [data-docfin-revisioni], [data-docfin-rev-bottoni], [data-docfin-rev-bollino]').forEach(function(el) { el.remove(); });
  const documenti = (typeof documentiCommessaAperta !== 'undefined' && documentiCommessaAperta) || [];
  (DOCFIN.dati.righe || []).forEach(function(r) {
    const sez = box.querySelector('[data-docfin-sezione="' + r.tipo + '"]');
    if (!sez) return;
    const div = document.createElement('div');
    div.setAttribute('data-docfin-rev-bottoni', r.tipo);
    div.innerHTML = htmlRevisioneDocFin(r, documenti) + htmlArchivioRevisioniDocFin(r.tipo, DOCFIN.dati.revisioni);
    if (!div.innerHTML) return;
    // prima dello storico (details) del documento, se c'è
    const storico = Array.from(sez.children).find(function(el) { return el.tagName === 'DETAILS' && !el.hasAttribute('data-docfin-revisioni'); });
    sez.insertBefore(div, storico || null);
    // «Rev. N» accanto al bollino dello stato
    const posto = box.querySelector('[data-documento-finale="' + r.tipo + '"]');
    const bollino = posto && posto.querySelector('[data-docfin-stato]');
    if (bollino && Number(r.revisione) > 0) {
      bollino.insertAdjacentHTML('afterend', ' <span class="bx bblue" data-docfin-rev-bollino="1">Rev. ' + esc(r.revisione) + '</span>');
    }
  });
}

if (typeof disegnaStatiDocumentiFinali === 'function') {
  const disegnaStatiDocumentiFinaliSenzaRevisioni = disegnaStatiDocumentiFinali;
  // eslint-disable-next-line no-global-assign
  disegnaStatiDocumentiFinali = function(commessa) {
    const esito = disegnaStatiDocumentiFinaliSenzaRevisioni.apply(this, arguments);
    aggiungiRevisioniDocFin(commessa).catch(function(e) { console.warn('Revisioni dei documenti finali:', e); });
    return esito;
  };
}

// «📨 Manda al controllo» con il PDF di prima: avviso e conferma (nessun blocco)
if (typeof mandaAlControlloDocFin === 'function') {
  const mandaAlControlloDocFinSenzaRevisioni = mandaAlControlloDocFin;
  // eslint-disable-next-line no-global-assign
  mandaAlControlloDocFin = async function(tipo) {
    const r = typeof rigaDocFin === 'function' ? rigaDocFin(tipo) : null;
    const documenti = (typeof documentiCommessaAperta !== 'undefined' && documentiCommessaAperta) || [];
    if (REV_DOCFIN.attiva && pdfVecchioDopoRevisioneDocFin(r, documenti) &&
        !confirm('⚠️ Il PDF nella cartella Chiusura è ancora quello della Rev. ' + (Number(r.revisione) - 1) + ', prima della correzione.\n\nMandarlo lo stesso al controllo per la Rev. ' + r.revisione + '?')) return false;
    return mandaAlControlloDocFinSenzaRevisioni.apply(this, arguments);
  };
}

// ── Finestra «🔁 Nuova revisione» ───────────────────────────────────
function rigaPerRevisioneDocFin(id) {
  const daCommessa = typeof DOCFIN !== 'undefined' && DOCFIN.dati ? (DOCFIN.dati.righe || []).find(function(r) { return r.id === id; }) : null;
  if (daCommessa) return Object.assign({ codice: DOCFIN.dati.commessa && DOCFIN.dati.commessa.codice }, daCommessa);
  const daFirmare = typeof DOCFIN !== 'undefined' ? (DOCFIN.daFirmare || []).find(function(r) { return r.id === id; }) : null;
  if (!daFirmare) return null;
  const info = REV_DOCFIN.info[id] || {};
  return Object.assign({ revisione: info.revisione || 0 }, daFirmare);
}

function apriNuovaRevisioneDocFin(id) {
  if (!RUOLI_REVISIONE_DOCFIN.includes(ROLE)) return;
  const r = rigaPerRevisioneDocFin(id);
  if (!r) { toast('Documento non trovato: ricarica la pagina', 'err'); return; }
  const attuale = Number(r.revisione) || 0;
  let el = ge('m-docfin-revisione');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-docfin-revisione';
    document.body.appendChild(el);
  }
  const consegnato = r.stato === 'inviato';
  el.innerHTML = '<div class="modal" style="max-width:520px"><button class="x" onclick="closeM(\'m-docfin-revisione\')">×</button>' +
    '<h3>🔁 Nuova revisione del documento</h3>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">' + esc(r.codice || '') + ' · ' + esc(typeof nomeTipoDocFin === 'function' ? nomeTipoDocFin(r.tipo) : r.tipo) +
      ' · oggi è la <b>Rev. ' + esc(attuale) + '</b>, diventa la <b>Rev. ' + esc(attuale + 1) + '</b>.</div>' +
    '<div class="al2 i" style="font-size:12px">La Rev. ' + esc(attuale) + ' resta in archivio come «sostituita» (PDF, firma e consegna come sono). Il documento riparte <b>in raccolta</b> e rifà il giro: ' +
      'la segreteria rigenera il PDF corretto e lo manda al controllo, il capo tecnico controlla, l\'ingegnere firma, la segreteria consegna (se il cliente ha già pagato tutto, senza domande sul saldo).' +
      (ROLE === 'ingegnere' ? ' La segreteria riceve un avviso.' : '') + '</div>' +
    (consegnato ? '<div class="al2 w" style="font-size:12px">Il cliente ha già la Rev. ' + esc(attuale) + ': quando consegni la Rev. ' + esc(attuale + 1) + ' scrivigli che sostituisce la precedente.</div>' : '') +
    '<input type="hidden" id="dfv-id" value="' + esc(r.id) + '">' +
    '<div class="fg"><label>Motivo</label><select id="dfv-motivo"><option value="">Scegli…</option>' +
      MOTIVI_REVISIONE_DOCFIN.map(function(m) { return '<option value="' + m[0] + '">' + esc(m[1]) + '</option>'; }).join('') + '</select></div>' +
    '<div class="fg"><label>Nota (obbligatoria con «Altro»)</label><input type="text" id="dfv-nota" maxlength="500" placeholder="es. matricola della porta P-03: 12345 invece di 12354"></div>' +
    '<div style="display:flex;gap:6px;justify-content:flex-end"><button class="btn" onclick="closeM(\'m-docfin-revisione\')">Annulla</button>' +
      '<button class="btn p" id="dfv-salva" onclick="salvaNuovaRevisioneDocFin()">🔁 Crea la Rev. ' + esc(attuale + 1) + '</button></div></div>';
  openM('m-docfin-revisione');
}

async function salvaNuovaRevisioneDocFin() {
  const id = v('dfv-id');
  const motivo = v('dfv-motivo');
  const nota = (v('dfv-nota') || '').trim();
  if (!id || REV_DOCFIN.inCorso) return;
  if (!motivo) { toast('Scegli il motivo della revisione', 'err'); return; }
  if (motivo === 'altro' && nota.length < 5) { toast('Con «Altro» scrivi cosa si corregge', 'err'); return; }
  REV_DOCFIN.inCorso = true;
  const bottone = ge('dfv-salva');
  if (bottone) bottone.disabled = true;
  let esito = null;
  try {
    const { data, error } = await db.rpc('nuova_revisione_documento_finale', { p_id: id, p_motivo: motivo, p_nota: nota || null });
    if (error) { toast('Revisione non creata: ' + error.message, 'err'); return; }
    esito = data || {};
  } finally {
    REV_DOCFIN.inCorso = false;
    if (bottone) bottone.disabled = false;
  }
  closeM('m-docfin-revisione');
  toast('Rev. ' + (esito.revisione || '') + ' creata: la Rev. ' + (esito.revisione_sostituita !== undefined ? esito.revisione_sostituita : '') +
    ' è in archivio. ' + (ROLE === 'ingegnere' ? 'La segreteria rigenera il PDF corretto.' : 'Rigenera il PDF corretto e mandalo al controllo.'), 'ok');
  if (typeof DOCFIN !== 'undefined' && DOCFIN.commessaId && typeof caricaStatiDocumentiFinali === 'function' && typeof commessaDocFin === 'function' &&
      ge('cmd-documenti-finali')) {
    await caricaStatiDocumentiFinali(commessaDocFin(), true);
  }
  if (ROLE === 'ingegnere' || ge('ing-da-firmare')) { if (typeof caricaDaFirmareIngegnere === 'function') await caricaDaFirmareIngegnere(); }
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}

// ── Ingegnere: «✍️ Da firmare» ──────────────────────────────────────
// Le righe da firmare dicono se è una revisione e perché; tra i firmati degli
// ultimi 30 giorni «🔁 Nuova revisione» (ingegnere e titolare).
if (typeof caricaDaFirmareIngegnere === 'function') {
  const caricaDaFirmareIngegnereSenzaRevisioni = caricaDaFirmareIngegnere;
  // eslint-disable-next-line no-global-assign
  caricaDaFirmareIngegnere = async function() {
    const esito = await caricaDaFirmareIngegnereSenzaRevisioni.apply(this, arguments);
    try {
      const box = ge('ing-da-firmare');
      const elenco = (typeof DOCFIN !== 'undefined' && DOCFIN.daFirmare) || [];
      if (!box || !elenco.length || !(await verificaRevisioniDocFinDisponibili())) return esito;
      const { data, error } = await db.from('documenti_finali').select('id, revisione, revisione_motivo, revisione_nota')
        .in('id', elenco.map(function(r) { return r.id; }));
      if (error) { console.warn('Revisioni (da firmare):', error.message); return esito; }
      REV_DOCFIN.info = {};
      (data || []).forEach(function(x) { REV_DOCFIN.info[x.id] = x; });
      elenco.forEach(function(r) {
        const info = REV_DOCFIN.info[r.id] || {};
        if (r.stato === 'da_firmare') {
          const riga = box.querySelector('[data-da-firmare="' + r.id + '"]');
          if (!riga || !(Number(info.revisione) > 0) || riga.querySelector('[data-docfin-rev-info]')) return;
          const div = document.createElement('div');
          div.setAttribute('data-docfin-rev-info', r.tipo);
          div.style.cssText = 'font-size:11px;margin-top:2px;color:var(--a)';
          div.textContent = '🔁 Rev. ' + info.revisione + ': sostituisce la Rev. ' + (Number(info.revisione) - 1) + ' già firmata. Motivo: ' + (testoMotivoRevisioneDocFin(info) || 'non indicato') + '.';
          const azioni = riga.querySelector('div[style*="flex"]');
          riga.insertBefore(div, azioni || null);
          return;
        }
        const fatto = box.querySelector('[data-docfin-firmato="' + r.id + '"]');
        if (!fatto || fatto.querySelector('[data-docfin-revisione-btn]')) return;
        if (Number(info.revisione) > 0) fatto.insertAdjacentHTML('beforeend', ' <span class="bx bblue">Rev. ' + esc(info.revisione) + '</span>');
        if (['ingegnere', 'titolare'].includes(ROLE)) {
          fatto.insertAdjacentHTML('beforeend', ' <button type="button" class="btn sm" data-docfin-revisione-btn="1" data-id="' + esc(r.id) +
            '" onclick="apriNuovaRevisioneDocFin(this.dataset.id)">🔁 Nuova revisione</button>');
        }
      });
    } catch (e) { console.warn('Revisioni (da firmare):', e); }
    return esito;
  };
}

// ── Stato «sostituito» e avviso alla segreteria ──────────────────────
if (typeof STATI_DOCFIN !== 'undefined' && STATI_DOCFIN && !STATI_DOCFIN.sostituito) {
  STATI_DOCFIN.sostituito = { nome: 'Sostituito da una revisione', classe: 'bgray' };
}
if (typeof TIPI_AVVISO !== 'undefined' && TIPI_AVVISO && !TIPI_AVVISO[TIPO_AVVISO_DOCFIN_REVISIONE]) {
  TIPI_AVVISO[TIPO_AVVISO_DOCFIN_REVISIONE] = { icona: '🔁', nome: 'Nuova revisione di un documento finale' };
}
