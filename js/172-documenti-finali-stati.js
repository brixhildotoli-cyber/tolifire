// =====================================================================
// F21.5 — DOCUMENTI FINALI: CONTROLLO, FIRMA E CONSEGNA DOPO IL SALDO (sql/350).
// Ogni documento finale della commessa (corretta posa, DiCo) ha uno stato:
//   in raccolta → da controllare (capo tecnico) → da firmare (ingegnere)
//   → firmato → (da consegnare: in attesa del saldo) → inviato (segreteria);
//   «respinto» dall'ingegnere con un motivo dalla lista torna al capo tecnico.
// Dove si vede:
//   - commessa, riquadro «📑 Documenti finali» di F18.16 (js/89): sotto ogni
//     documento lo stato, il bottone del passo di chi guarda, lo storico;
//     in cima saldo e «accordo diverso» del titolare. Titolare, segreteria,
//     capo tecnico (Acquisti vede la barra di F18.16 come prima);
//   - ingegnere, pagina «📜 Certificati», riquadro «✍️ Da firmare»
//     (#ing-da-firmare, RPC documenti_da_firmare: l'ingegnere non legge le
//     commesse): apre il PDF controllato, carica il firmato (PDF firmato o
//     .p7m: stesso controllo dell'impronta di F19.13, js/117), oppure respinge;
//   - Cosa tocca a me (js/46): capo tecnico «Documenti finali da controllare»,
//     ingegnere «Documenti finali da firmare», segreteria «Documenti finali
//     da consegnare al cliente».
// Regola del saldo (decisione E1 di Toli, regola di Erika del 17/12): NESSUN
// blocco. Saldo non incassato = avviso giallo «In attesa del saldo: € X» e
// «Consegnare lo stesso?»: OK = inviato (si registra senza saldo), Annulla =
// resta «da consegnare». Con l'accordo diverso del titolare niente avviso.
// Portale del cliente = fascicolo della sede di F21.4 (js/171): il PDF
// firmato pubblicato lì diventa «inviato» (trigger del database). Qui si
// avvolgono caricaFascicoloSedeCommessa (saldo di tutte le fatture, accordo,
// versione non firmata senza spunta) e pubblicaFascicoloSede (ricarica).
// Senza sql/350 (documenti_finali_attiva assente, 404) tutto come prima.
// =====================================================================

const DOCFIN = { attiva: null, inVerifica: null, dati: null, commessaId: null, daFirmare: [], inCorso: false, blocco: null };
const RUOLI_DOCFIN_COMMESSA = ['titolare', 'segreteria', 'capo_tecnico'];
const STATI_DOCFIN = {
  in_raccolta: { nome: 'In raccolta', classe: 'bgray' },
  da_controllare: { nome: 'Da controllare (capo tecnico)', classe: 'bwarn' },
  da_firmare: { nome: 'Da firmare (ingegnere)', classe: 'bblue' },
  respinto: { nome: 'Respinto dall\'ingegnere', classe: 'berr' },
  firmato: { nome: 'Firmato: da consegnare', classe: 'bpur' },
  da_consegnare: { nome: 'In attesa del saldo', classe: 'bwarn' },
  inviato: { nome: 'Consegnato al cliente', classe: 'bok' }
};
const MOTIVI_RESPINTO_DOCFIN = [
  ['documento_incompleto', 'Documento incompleto'],
  ['dati_errati', 'Dati sbagliati (cliente, sede, posizioni, prodotti)'],
  ['manca_certificato', 'Manca un certificato o una scheda tecnica'],
  ['foto_insufficienti', 'Foto mancanti o non chiare'],
  ['non_conforme', 'Lavoro non conforme alla norma o al progetto'],
  ['altro', 'Altro (scrivi il motivo)']
];
const CANALI_DOCFIN = { pec: 'PEC', email: 'email', portale: 'portale del cliente' };
const TIPO_AVVISO_DOCFIN_RESPINTO = 'documento_finale_respinto';

async function verificaDocumentiFinaliStatiDisponibili() {
  if (DOCFIN.attiva !== null) return DOCFIN.attiva;
  if (!DOCFIN.inVerifica) DOCFIN.inVerifica = verificaDocFinUnaVolta().finally(function() { DOCFIN.inVerifica = null; });
  return DOCFIN.inVerifica;
}

async function verificaDocFinUnaVolta() {
  try {
    const { data, error } = await db.rpc('documenti_finali_attiva');
    if (!error) DOCFIN.attiva = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883' || /documenti_finali_attiva/.test(error.message || '')) DOCFIN.attiva = false;   // sql/350 non c'è
    else return false;
  } catch (e) { return false; }
  return DOCFIN.attiva;
}

// ── Piccoli aiuti ───────────────────────────────────────────────────
function dataDocFin(t) { return t ? new Date(t).toLocaleDateString('it-IT') : ''; }
function nomeTipoDocFin(tipo) {
  if (typeof DOCUMENTI_FINALI_GESTITI !== 'undefined' && DOCUMENTI_FINALI_GESTITI[tipo]) return DOCUMENTI_FINALI_GESTITI[tipo].nome;
  return tipo === 'dico_37_08' ? 'Dichiarazione di conformità (D.M. 37/08)' : 'Dichiarazione di corretta posa in opera';
}
function nomeBreveTipoDocFin(tipo) { return tipo === 'dico_37_08' ? 'DiCo' : 'corretta posa'; }
function badgeStatoDocFin(stato) {
  const s = STATI_DOCFIN[stato] || { nome: stato, classe: 'bgray' };
  return '<span class="bx ' + s.classe + '" data-docfin-stato="' + esc(stato) + '">' + esc(s.nome) + '</span>';
}
function nomeMotivoDocFin(m) { const x = MOTIVI_RESPINTO_DOCFIN.find(function(r) { return r[0] === m; }); return x ? x[1] : (m || ''); }
function testoEntroDocFin(r) {
  if (!r || !r.entro_il) return '';
  const scaduto = new Date(r.entro_il) < new Date();
  return ' · <span style="color:' + (scaduto ? 'var(--r)' : 'var(--m)') + '">' + (scaduto ? '⏰ in ritardo, era entro il ' : 'entro il ') + esc(dataDocFin(r.entro_il)) + '</span>';
}
function inRitardoDocFin(r) { return !!(r && r.entro_il && new Date(r.entro_il) < new Date()); }

// Testo del saldo per avviso e conferma ('' = si consegna senza conferma)
function testoSaldoDocFin(s) {
  if (!s || s.pagato || s.accordo) return '';
  if (s.stato === 'senza_fattura_finale') {
    return 'Manca ancora la fattura finale della commessa' + (Number(s.da_incassare) > 0 ? ' (e restano da incassare ' + euro(s.da_incassare) + ')' : '');
  }
  return 'In attesa del saldo: ' + euro(s.da_incassare);
}

// PDF del tipo nella cartella Chiusura (il più recente, mai il FIRMATO_)
function pdfDocumentoFinale(tipo, documenti) {
  return (documenti || []).filter(function(d) {
    const n = String(d.nome_file || '');
    if (d.cartella !== 'chiusura' || n.indexOf('FIRMATO_') === 0) return false;
    if (tipo === 'corretta_posa') return n.indexOf(typeof PREFISSO_FILE_DICHIARAZIONE_POSA !== 'undefined' ? PREFISSO_FILE_DICHIARAZIONE_POSA : 'Dichiarazione_messa_in_opera_') === 0;
    return typeof eFileDiCo === 'function' ? eFileDiCo(n) : /dico|37[\s._-]?08/i.test(n);
  }).sort(function(a, b) { return String(b.caricato_il || '').localeCompare(String(a.caricato_il || '')); })[0] || null;
}

function mancanzeDocumentoFinale(tipo) {
  if (typeof vociDocumentoFinale !== 'function') return [];
  const x = { documenti: (typeof documentiCommessaAperta !== 'undefined' && documentiCommessaAperta) || [],
              certificati: (typeof DOC_FINALI !== 'undefined' && DOC_FINALI.scheda && DOC_FINALI.scheda.certificati) || [] };
  try { return vociDocumentoFinale(tipo, x).filter(function(v) { return !v.ok; }); } catch (e) { return []; }
}

// ── Commessa: stato sotto ogni documento del riquadro di F18.16 ──────
async function caricaStatiDocumentiFinali(commessa, forza) {
  const box = ge('cmd-documenti-finali');
  if (!box || !commessa || !RUOLI_DOCFIN_COMMESSA.includes(ROLE)) return;
  if (!(await verificaDocumentiFinaliStatiDisponibili())) return;
  if (forza || DOCFIN.commessaId !== commessa.id || !DOCFIN.dati) {
    const { data, error } = await db.rpc('documenti_finali_commessa', { p_commessa_id: commessa.id });
    if (typeof commessaApertaId !== 'undefined' && commessaApertaId && commessaApertaId !== commessa.id) return;
    if (error) { console.warn('Stato dei documenti finali:', error.message); return; }
    DOCFIN.dati = data || {};
    DOCFIN.commessaId = commessa.id;
  }
  disegnaStatiDocumentiFinali(commessa);
}

function disegnaStatiDocumentiFinali(commessa) {
  const box = ge('cmd-documenti-finali');
  const card = box && box.querySelector('.card');
  if (!card || DOCFIN.commessaId !== commessa.id || !DOCFIN.dati) return;
  card.querySelectorAll('[data-docfin-sezione], [data-docfin-extra]').forEach(function(el) { el.remove(); });
  const righe = DOCFIN.dati.righe || [];
  const documenti = (typeof documentiCommessaAperta !== 'undefined' && documentiCommessaAperta) || [];
  const tipi = [];
  card.querySelectorAll('[data-documento-finale]').forEach(function(el) { tipi.push(el.dataset.documentoFinale); });
  ['corretta_posa', 'dico_37_08'].forEach(function(t) {
    if (!tipi.includes(t) && (righe.some(function(r) { return r.tipo === t; }) || pdfDocumentoFinale(t, documenti))) tipi.push(t);
  });
  if (!tipi.length) return;
  const testa = document.createElement('div');
  testa.setAttribute('data-docfin-extra', '1');
  testa.innerHTML = htmlSaldoAccordoDocFin(DOCFIN.dati.saldo || {});
  card.insertBefore(testa, card.children[2] || null);
  tipi.forEach(function(tipo) {
    let posto = card.querySelector('[data-documento-finale="' + tipo + '"]');
    if (!posto) {
      posto = document.createElement('div');
      posto.setAttribute('data-documento-finale', tipo);
      posto.setAttribute('data-docfin-extra', '1');
      posto.style.cssText = 'margin-top:10px;padding-top:8px;border-top:1px solid var(--b2, #e5e7eb)';
      posto.innerHTML = '<div style="font-size:13px;font-weight:700">' + (tipo === 'dico_37_08' ? '⚡ ' : '📄 ') + esc(nomeTipoDocFin(tipo)) + ' <span class="bx bgray">In raccolta</span></div>';
      card.appendChild(posto);
    }
    const r = righe.find(function(x) { return x.tipo === tipo; }) || null;
    const vecchio = posto.querySelector('.bx');
    if (vecchio && r) vecchio.outerHTML = badgeStatoDocFin(r.stato);
    const sez = document.createElement('div');
    sez.setAttribute('data-docfin-sezione', tipo);
    sez.style.cssText = 'margin-top:6px;padding:6px 8px;border-radius:6px;background:var(--bg2, #f8fafc)';
    sez.innerHTML = htmlStatoDocFin(tipo, r, commessa, documenti);
    posto.appendChild(sez);
  });
}

function htmlSaldoAccordoDocFin(s) {
  const righe = [];
  if (s.accordo) {
    righe.push('<div class="al2 i" style="font-size:12px;margin:8px 0 0">🤝 <b>Accordo diverso del titolare</b>: i documenti si consegnano anche prima del saldo. ' +
      esc(s.accordo_nota || '') + (s.accordo_da_nome ? ' <span style="color:var(--m)">(' + esc(s.accordo_da_nome) + ', ' + esc(dataDocFin(s.accordo_il)) + ')</span>' : '') + '</div>');
  } else if (s.pagato) {
    righe.push('<div style="font-size:12px;margin-top:8px;color:var(--g)">💶 Saldo incassato: tutte le fatture della commessa sono pagate.</div>');
  } else {
    righe.push('<div class="al2 w" style="font-size:12px;margin:8px 0 0">💶 ' + esc(testoSaldoDocFin(s)) + '. I documenti firmati si consegnano al cliente dopo il saldo, salvo accordo diverso del titolare.</div>');
  }
  if (ROLE === 'titolare') {
    righe.push('<div style="margin-top:4px"><button type="button" class="btn sm" id="docfin-accordo" onclick="impostaAccordoConsegnaDocFin(' + (s.accordo ? 'false' : 'true') + ')">' +
      (s.accordo ? '✖ Togli l\'accordo diverso' : '🤝 Accordo diverso sulla consegna') + '</button></div>');
  }
  return righe.join('');
}

function htmlStatoDocFin(tipo, r, commessa, documenti) {
  const stato = r ? r.stato : 'in_raccolta';
  const pdf = pdfDocumentoFinale(tipo, documenti);
  const riga = [];
  const bottoni = [];
  const b = function(id, testo, azione, primario) {
    return '<button type="button" class="btn sm' + (primario ? ' p' : '') + '" id="' + id + '-' + tipo + '" data-tipo="' + tipo + '" onclick="' + azione + '(this.dataset.tipo)">' + testo + '</button>';
  };
  // lo stato è il bollino nel titolo del documento (al posto di «In raccolta / Completo» di F18.16)
  if (r && r.entro_il && stato !== 'inviato') riga.push('<div style="font-size:12px">Prossimo passo' + testoEntroDocFin(r) + '</div>');
  if (stato === 'in_raccolta') {
    riga.push('<div style="font-size:12px;color:var(--m);margin-top:2px">' + (pdf
      ? 'PDF pronto: ' + esc(pdf.nome_file) + '. Quando è completo si manda al controllo del capo tecnico.'
      : 'Manca il PDF nella cartella Chiusura: si prepara dal riquadro della dichiarazione qui sotto (o si carica la DiCo firmata).') + '</div>');
    if (pdf && ['titolare', 'segreteria', 'capo_tecnico'].includes(ROLE)) bottoni.push(b('docfin-controllo', '📨 Manda al controllo', 'mandaAlControlloDocFin', true));
  } else if (stato === 'da_controllare' || stato === 'respinto') {
    if (stato === 'respinto') {
      riga.push('<div style="font-size:12px;color:var(--r);margin-top:2px">↩️ Respinto da ' + esc(r.respinto_da_nome || 'ingegnere') + ' il ' + esc(dataDocFin(r.respinto_il)) + ': <b>' +
        esc(nomeMotivoDocFin(r.respinto_motivo)) + '</b>' + (r.respinto_nota ? ' · ' + esc(r.respinto_nota) : '') + '</div>');
    }
    const manc = mancanzeDocumentoFinale(tipo);
    riga.push('<div style="font-size:12px;color:var(--m);margin-top:2px">' + (r.documento ? 'PDF: ' + esc(r.documento.nome_file) + '. ' : '') +
      (manc.length ? '<span style="color:var(--a)">⚠️ ' + manc.length + (manc.length === 1 ? ' mancanza aperta' : ' mancanze aperte') + ' (vedi sopra).</span> ' : '') +
      'Tocca al <b>capo tecnico</b>: controlla e manda alla firma dell\'ingegnere.</div>');
    if (['titolare', 'capo_tecnico'].includes(ROLE)) {
      if (pdf) bottoni.push(b('docfin-firma', '✓ Controllato: manda alla firma', 'mandaAllaFirmaDocFin', true));
      bottoni.push(b('docfin-raccolta', '↩️ Torna in raccolta', 'tornaInRaccoltaDocFin', false));
    }
  } else if (stato === 'da_firmare') {
    riga.push('<div style="font-size:12px;color:var(--m);margin-top:2px">Controllato da ' + esc(r.controllato_da_nome || '') + ' il ' + esc(dataDocFin(r.controllato_il)) +
      (Number(r.mancanze_al_controllo) ? ' <span style="color:var(--a)">con ' + esc(r.mancanze_al_controllo) + ' mancanze aperte</span>' : '') +
      '. Tocca all\'<b>ingegnere</b>: lo firma digitalmente dalla sua pagina (anche prima della fattura finale).</div>');
    if (['titolare', 'capo_tecnico'].includes(ROLE)) bottoni.push(b('docfin-ritira', '↩️ Ritira dalla firma', 'ritiraDallaFirmaDocFin', false));
  } else if (stato === 'firmato' || stato === 'da_consegnare') {
    riga.push(htmlFirmatoDocFin(r));
    if (stato === 'da_consegnare') riga.push('<div style="font-size:12px;color:var(--a);margin-top:2px">⏳ ' + esc(testoSaldoDocFin(DOCFIN.dati.saldo) || 'In attesa del saldo') + '</div>');
    riga.push('<div style="font-size:12px;color:var(--m);margin-top:2px">Tocca alla <b>segreteria</b>: consegna al cliente (PEC, email o portale).</div>');
    if (['titolare', 'segreteria'].includes(ROLE)) bottoni.push(b('docfin-consegna', '📤 Consegna al cliente', 'apriConsegnaDocFin', true));
  } else if (stato === 'inviato') {
    riga.push(htmlFirmatoDocFin(r));
    const inv = r.inviato || {};
    riga.push('<div style="font-size:12px;margin-top:2px;color:var(--g)">📬 Consegnato il ' + esc(dataDocFin(inv.il)) + ' via ' + esc(CANALI_DOCFIN[inv.canale] || inv.canale || '') +
      (inv.canale !== 'portale' ? ' a ' + esc(inv.destinatario || '') : '') + (inv.da_nome ? ' da ' + esc(inv.da_nome) : '') +
      (inv.ricevuta && inv.ricevuta.storage_path ? ' <button type="button" class="btn sm" data-path="' + esc(inv.ricevuta.storage_path) + '" onclick="scaricaDocumentoCommessa(this.dataset.path)">🧾 Ricevuta</button>' : '') + '</div>');
    if (inv.senza_saldo) riga.push('<div style="font-size:12px;color:var(--a)">⚠️ Consegnato senza saldo (confermato): restavano da incassare ' + esc(euro(r.saldo_da_incassare)) + '.</div>');
  }
  const storico = (r && r.storico) || [];
  return riga.join('') +
    (bottoni.length ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' + bottoni.join('') + '</div>' : '') +
    (storico.length ? '<details style="margin-top:4px;font-size:11px"><summary style="cursor:pointer;color:var(--m)">Storico (' + storico.length + ')</summary>' +
      storico.map(function(s) {
        return '<div style="padding:2px 0">' + esc(dataDocFin(s.il)) + ' · ' + esc((STATI_DOCFIN[s.a_stato] || { nome: s.a_stato }).nome) + ' · ' + esc(s.da_nome || '') +
          (s.motivo ? ' · ' + esc(nomeMotivoDocFin(s.motivo)) : '') + (s.nota ? ' · ' + esc(s.nota) : '') + '</div>';
      }).join('') + '</details>' : '');
}

function htmlFirmatoDocFin(r) {
  const f = r && r.firmato;
  if (!f) return '';
  return '<div style="font-size:12px;margin-top:2px">🖊 Firmato da ' + esc(f.da_nome || '') + ' il ' + esc(dataDocFin(f.il)) + ' (' + (f.formato === 'cades' ? '.p7m' : 'PDF firmato') + ')' +
    (f.senza_abilitazione ? ' <span style="color:var(--a)">· senza abilitazione registrata</span>' : (f.abilitazione ? ' · ' + esc(f.abilitazione) : '')) +
    (f.storage_path ? ' <button type="button" class="btn sm" data-path="' + esc(f.storage_path) + '" onclick="scaricaDocumentoCommessa(this.dataset.path)">📄 Firmato</button>' : '') + '</div>';
}

function rigaDocFin(tipo) { return ((DOCFIN.dati && DOCFIN.dati.righe) || []).find(function(r) { return r.tipo === tipo; }) || null; }
function commessaDocFin() { return { id: DOCFIN.commessaId, stato: DOCFIN.dati && DOCFIN.dati.commessa ? DOCFIN.dati.commessa.stato : null }; }

async function cambiaStatoDocFin(tipo, stato, extra, messaggio) {
  if (DOCFIN.inCorso) return false;
  DOCFIN.inCorso = true;
  try {
    const { error } = await db.rpc('cambia_stato_documento_finale', Object.assign({ p_commessa_id: DOCFIN.commessaId, p_tipo: tipo, p_stato: stato }, extra || {}));
    if (error) { toast('Non fatto: ' + error.message, 'err'); return false; }
    toast(messaggio, 'ok');
  } finally { DOCFIN.inCorso = false; }
  await caricaStatiDocumentiFinali(commessaDocFin(), true);
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
  return true;
}

async function mandaAlControlloDocFin(tipo) {
  const pdf = pdfDocumentoFinale(tipo, (typeof documentiCommessaAperta !== 'undefined' && documentiCommessaAperta) || []);
  if (!pdf) { toast('Prepara prima il PDF nella cartella Chiusura', 'err'); return; }
  if (!confirm('Mandare «' + pdf.nome_file + '» al controllo del capo tecnico?')) return;
  await cambiaStatoDocFin(tipo, 'da_controllare', { p_documento_id: pdf.id }, 'Mandato al controllo del capo tecnico ✓');
}

async function mandaAllaFirmaDocFin(tipo) {
  const pdf = pdfDocumentoFinale(tipo, (typeof documentiCommessaAperta !== 'undefined' && documentiCommessaAperta) || []);
  if (!pdf) { toast('Manca il PDF nella cartella Chiusura', 'err'); return; }
  const manc = mancanzeDocumentoFinale(tipo);
  if (manc.length) {
    if (!confirm('⚠️ ' + (manc.length === 1 ? 'C\'è ancora una mancanza aperta' : 'Ci sono ancora ' + manc.length + ' mancanze aperte') + ':\n- ' +
        manc.map(function(v) { return v.testo; }).join('\n- ') + '\n\nMandare lo stesso alla firma dell\'ingegnere? (resta scritto nello storico)')) return;
  } else if (!confirm('Il documento è completo: mandarlo alla firma dell\'ingegnere?\nSi registra l\'impronta del PDF «' + pdf.nome_file + '»: l\'ingegnere dovrà firmare proprio questo.')) return;
  if (typeof bytesDocumentoCommessa !== 'function' || typeof sha256Bytes !== 'function') { toast('Funzione della firma non caricata', 'err'); return; }
  let bytes;
  try { bytes = await bytesDocumentoCommessa(pdf.storage_path); } catch (e) { toast('PDF non letto: ' + e.message, 'err'); return; }
  await cambiaStatoDocFin(tipo, 'da_firmare', { p_documento_id: pdf.id, p_impronta: await sha256Bytes(bytes), p_dimensione: bytes.length, p_mancanze: manc.length },
    'Mandato alla firma dell\'ingegnere ✓');
}

async function tornaInRaccoltaDocFin(tipo) {
  const nota = prompt('Cosa manca? (lo legge chi prepara il documento)');
  if (nota === null) return;
  if (!nota.trim()) { toast('Scrivi cosa manca', 'err'); return; }
  await cambiaStatoDocFin(tipo, 'in_raccolta', { p_nota: nota.trim() }, 'Tornato in raccolta');
}

async function ritiraDallaFirmaDocFin(tipo) {
  const nota = prompt('Perché lo ritiri dalla firma dell\'ingegnere?');
  if (nota === null) return;
  if (!nota.trim()) { toast('Scrivi il motivo', 'err'); return; }
  await cambiaStatoDocFin(tipo, 'da_controllare', { p_nota: nota.trim() }, 'Ritirato dalla firma: di nuovo da controllare');
}

async function impostaAccordoConsegnaDocFin(attivo) {
  if (ROLE !== 'titolare' || !DOCFIN.commessaId) return;
  let nota = null;
  if (attivo) {
    nota = prompt('Accordo diverso con il cliente: i documenti finali si consegnano anche prima del saldo.\nScrivi l\'accordo (es. «paga a 60 giorni, consegna subito»):');
    if (nota === null) return;
  } else if (!confirm('Togliere l\'accordo diverso? I documenti finali torneranno a consegnarsi dopo il saldo.')) return;
  const { error } = await db.rpc('imposta_accordo_consegna', { p_commessa_id: DOCFIN.commessaId, p_attivo: !!attivo, p_nota: nota });
  if (error) { toast('Accordo non salvato: ' + error.message, 'err'); return; }
  toast(attivo ? 'Accordo diverso salvato ✓' : 'Accordo diverso tolto', 'ok');
  await caricaStatiDocumentiFinali(commessaDocFin(), true);
}

// ── Consegna al cliente (segreteria) ─────────────────────────────────
function apriConsegnaDocFin(tipo) {
  const r = rigaDocFin(tipo);
  if (!r) return;
  const s = (DOCFIN.dati && DOCFIN.dati.saldo) || {};
  const saldo = testoSaldoDocFin(s);
  const chiusa = DOCFIN.dati && DOCFIN.dati.commessa && DOCFIN.dati.commessa.stato === 'chiusa';
  const documenti = ((typeof documentiCommessaAperta !== 'undefined' && documentiCommessaAperta) || []).filter(function(d) { return d.cartella === 'chiusura'; });
  let el = ge('m-docfin-consegna');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-docfin-consegna';
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:520px"><button class="x" onclick="closeM(\'m-docfin-consegna\')">×</button>' +
    '<h3>📤 Consegna al cliente</h3>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">' + esc(nomeTipoDocFin(tipo)) + (r.firmato ? ' · firmato da ' + esc(r.firmato.da_nome || '') : '') + '</div>' +
    (saldo ? '<div class="al2 w" style="font-size:12px;margin:0 0 8px">⚠️ ' + esc(saldo) + '. I documenti finali si consegnano dopo il saldo, salvo accordo diverso del titolare.</div>' : '') +
    '<input type="hidden" id="dfc-tipo" value="' + esc(tipo) + '">' +
    '<div class="fg"><label>Come</label><select id="dfc-canale" onchange="cambiaCanaleDocFin()">' +
      '<option value="pec">PEC (con la ricevuta di consegna)</option><option value="email">Email</option>' +
      (chiusa ? '<option value="portale">Portale del cliente (fascicolo della sede)</option>' : '') + '</select></div>' +
    (chiusa ? '' : '<div style="font-size:11px;color:var(--m);margin:-4px 0 8px">Il portale del cliente si usa a commessa chiusa (fascicolo della sede).</div>') +
    '<div id="dfc-campi">' +
      '<div class="fg"><label>Destinatario (indirizzo PEC o email)</label><input type="text" id="dfc-destinatario" maxlength="300" placeholder="es. amministrazione@pec.cliente.it"></div>' +
      '<div class="fg"><label>Data di invio</label><input type="date" id="dfc-data" value="' + esc(dataLocaleISO()) + '" max="' + esc(dataLocaleISO()) + '"></div>' +
      '<div class="fg"><label>Ricevuta (file della cartella Chiusura, facoltativa)</label><select id="dfc-ricevuta"><option value="">Nessuna</option>' +
        documenti.map(function(d) { return '<option value="' + esc(d.id) + '">' + esc(d.nome_file) + '</option>'; }).join('') + '</select>' +
        '<div style="font-size:11px;color:var(--m)">Carica prima la ricevuta della PEC nella cartella Chiusura, poi sceglila qui.</div></div>' +
      '<div class="fg"><label>Nota (facoltativa)</label><input type="text" id="dfc-nota" maxlength="500"></div>' +
    '</div>' +
    '<div id="dfc-portale" style="display:none;font-size:12px;margin-bottom:8px">Il PDF firmato si pubblica nel fascicolo della sede: il cliente lo vede nel portale e non si potrà più cancellare. La consegna si registra da sola.</div>' +
    '<div style="display:flex;gap:6px;justify-content:flex-end"><button class="btn" onclick="closeM(\'m-docfin-consegna\')">Annulla</button>' +
      '<button class="btn p" id="dfc-salva" onclick="salvaConsegnaDocFin()">📤 Registra la consegna</button></div></div>';
  openM('m-docfin-consegna');
}

function cambiaCanaleDocFin() {
  const portale = v('dfc-canale') === 'portale';
  if (ge('dfc-campi')) ge('dfc-campi').style.display = portale ? 'none' : '';
  if (ge('dfc-portale')) ge('dfc-portale').style.display = portale ? '' : 'none';
}

async function salvaConsegnaDocFin() {
  const tipo = v('dfc-tipo');
  const r = rigaDocFin(tipo);
  if (!r || DOCFIN.inCorso) return;
  const canale = v('dfc-canale');
  const s = (DOCFIN.dati && DOCFIN.dati.saldo) || {};
  const saldo = testoSaldoDocFin(s);
  if (canale !== 'portale') {
    const dest = (v('dfc-destinatario') || '').trim();
    if (dest.length < 3) { toast('Scrivi il destinatario', 'err'); return; }
    if (!v('dfc-data')) { toast('Scegli la data di invio', 'err'); return; }
  }
  // Regola del saldo: avviso e conferma, nessun blocco
  const conferma = !saldo || confirm(saldo + '.\nI documenti finali si consegnano al cliente dopo il saldo, salvo accordo diverso del titolare.\n\nConsegnare lo stesso?\n(Annulla = resta «da consegnare», in attesa del saldo)');
  const bottone = ge('dfc-salva');
  if (bottone) bottone.disabled = true;
  DOCFIN.inCorso = true;
  try {
    if (canale === 'portale') {
      if (!conferma) {
        if (r.stato === 'firmato') await db.rpc('cambia_stato_documento_finale', { p_commessa_id: DOCFIN.commessaId, p_tipo: tipo, p_stato: 'da_consegnare' });
        toast('Resta da consegnare: in attesa del saldo', 'ok');
      } else {
        const esito = await pubblicaFirmatoNelFascicoloDocFin(r);
        if (esito) { toast('⚠️ ' + esito, 'err'); return; }
        toast('✅ Pubblicato nel fascicolo della sede: consegnato al cliente', 'ok');
      }
    } else {
      const { data, error } = await db.rpc('registra_invio_documento_finale', {
        p_id: r.id, p_canale: canale, p_destinatario: v('dfc-destinatario').trim(), p_inviato_il: v('dfc-data'),
        p_ricevuta_documento_id: v('dfc-ricevuta') || null, p_nota: (v('dfc-nota') || '').trim() || null, p_conferma_saldo: !!conferma
      });
      if (error) { toast('Consegna non registrata: ' + error.message, 'err'); return; }
      toast(data && data.in_attesa_saldo ? 'Resta da consegnare: ' + (testoSaldoDocFin(data.saldo) || 'in attesa del saldo') : '✅ Consegna registrata', 'ok');
    }
    closeM('m-docfin-consegna');
  } finally {
    DOCFIN.inCorso = false;
    if (bottone) bottone.disabled = false;
  }
  await caricaStatiDocumentiFinali(commessaDocFin(), true);
  if (typeof caricaFascicoloSedeCommessa === 'function' && canale === 'portale' && DOCFIN.dati && DOCFIN.dati.commessa) await caricaFascicoloSedeCommessa(DOCFIN.dati.commessa);
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}

// Portale = stessa strada del fascicolo della sede (js/171, sql/348)
async function pubblicaFirmatoNelFascicoloDocFin(r) {
  if (typeof copiaFileNelFascicolo !== 'function' || typeof verificaFascicoloSedeDisponibile !== 'function' || !(await verificaFascicoloSedeDisponibile())) {
    return 'il fascicolo della sede non è attivo: usa PEC o email';
  }
  const { data, error } = await db.rpc('fascicolo_sede_commessa', { p_commessa_id: DOCFIN.commessaId });
  if (error) return 'fascicolo non letto (' + error.message + ')';
  const x = ((data && data.documenti) || []).find(function(d) { return r.firmato && d.id === r.firmato.documento_id; });
  if (!x) return 'PDF firmato non trovato nella cartella Chiusura';
  if (x.pubblicato) return null;
  const copia = await copiaFileNelFascicolo(x);
  if (copia) return copia;
  const p = await db.rpc('pubblica_documento_finale', { p_commessa_id: DOCFIN.commessaId, p_documento_id: x.id });
  return p.error ? p.error.message : null;
}

// ── Ingegnere: «✍️ Da firmare» (pagina Certificati) ────────────────────
async function leggiDocumentiDaFirmare() {
  if (!(await verificaDocumentiFinaliStatiDisponibili())) return null;
  const { data, error } = await db.rpc('documenti_da_firmare');
  if (error) { console.warn('Documenti da firmare:', error.message); return null; }
  return data || [];
}

async function caricaDaFirmareIngegnere() {
  const box = ge('ing-da-firmare');
  if (!box) return;
  if (!['ingegnere', 'titolare'].includes(ROLE) || !(await verificaDocumentiFinaliStatiDisponibili())) { box.innerHTML = ''; return; }
  const elenco = await leggiDocumentiDaFirmare();
  if (!elenco) { box.innerHTML = ''; return; }
  DOCFIN.daFirmare = elenco;
  const daFirmare = elenco.filter(function(r) { return r.stato === 'da_firmare'; });
  const firmati = elenco.filter(function(r) { return r.stato !== 'da_firmare'; });
  DOCFIN.blocco = await leggiDatiFirmaInBloccoDocFin(daFirmare);
  const pronti = daFirmare.filter(function(r) { return !motiviNoBloccoDocFin(r).length; });
  const righe = daFirmare.map(function(r) {
    const f = r.firmatario;
    const avvisoFirmatario = r.firmatari_attivi && (!f || !f.valido)
      ? '<div style="font-size:11px;color:var(--a)">⚠️ ' + (f ? 'La tua abilitazione per questo documento è scaduta il ' + esc(dataDocFin(f.scadenza)) : 'Non sei registrato come firmatario abilitato per la ' + esc(nomeBreveTipoDocFin(r.tipo))) +
        ' (Impostazioni > Team, lo registra il titolare): puoi firmare lo stesso confermando.</div>' : '';
    // F21.8: spunta per la firma in blocco solo sui documenti pronti; sugli altri il perché
    const motivi = motiviNoBloccoDocFin(r);
    const spunta = !motivi.length && pronti.length
      ? '<input type="checkbox" class="docfin-blocco-scelta" data-id="' + esc(r.id) + '" onchange="aggiornaSceltaBloccoDocFin()" style="margin:0 6px 0 0;vertical-align:middle" title="Firma in blocco"> ' : '';
    const noBlocco = motivi.length && pronti.length
      ? '<div style="font-size:11px;color:var(--m)" data-docfin-no-blocco="1">Non si firma in blocco: ' + esc(motivi.join('; ')) + '. Firmalo da solo qui sotto.</div>' : '';
    return '<div style="padding:8px 0;border-top:0.5px solid var(--bo)" data-da-firmare="' + esc(r.id) + '">' +
      '<div style="font-size:13px">' + spunta + '<b>' + esc(r.codice || '') + '</b>' + (r.cliente ? ' · ' + esc(r.cliente) : '') + (r.titolo ? ' · ' + esc(r.titolo) : '') + '</div>' +
      '<div style="font-size:12px">' + (r.tipo === 'dico_37_08' ? '⚡ ' : '📄 ') + esc(nomeTipoDocFin(r.tipo)) + testoEntroDocFin(r) + '</div>' +
      '<div style="font-size:11px;color:var(--m)">Controllato da ' + esc(r.controllato_da_nome || '') + ' il ' + esc(dataDocFin(r.controllato_il)) +
        (Number(r.mancanze_al_controllo) ? ' <span style="color:var(--a)">con ' + esc(r.mancanze_al_controllo) + ' mancanze aperte</span>' : '') +
        (r.documento ? ' · ' + esc(r.documento.nome_file) : '') + '</div>' + avvisoFirmatario + noBlocco +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
        (r.documento ? '<button type="button" class="btn sm" data-path="' + esc(r.documento.storage_path) + '" onclick="scaricaDocumentoCommessa(this.dataset.path)">📄 Apri il PDF</button>' : '') +
        '<label class="btn sm p" style="cursor:pointer">🖊 Carica il firmato<input type="file" accept=".pdf,.p7m,application/pdf,application/pkcs7-mime" style="display:none" data-id="' + esc(r.id) + '" onchange="caricaFirmatoDocFin(this)"></label>' +
        '<button type="button" class="btn sm" data-id="' + esc(r.id) + '" onclick="apriRespingiDocFin(this.dataset.id)">↩️ Respingi</button>' +
      '</div></div>';
  });
  const fatti = firmati.map(function(r) {
    return '<div style="font-size:12px;padding:4px 0;border-top:0.5px solid var(--bo)" data-docfin-firmato="' + esc(r.id) + '">✅ ' + esc(r.codice || '') + ' · ' + esc(nomeBreveTipoDocFin(r.tipo)) +
      (r.cliente ? ' · ' + esc(r.cliente) : '') + ' · firmato il ' + esc(dataDocFin(r.firmato_il)) + '</div>';
  });
  box.innerHTML = '<div class="card" style="margin-bottom:14px"><div style="font-size:14px;font-weight:700">✍️ Documenti finali da firmare</div>' +
    '<div style="font-size:12px;color:var(--m);margin-top:2px">Controllati dal capo tecnico. <b>📄 Apri il PDF</b>, firmalo digitalmente (FEA, PDF firmato o .p7m) e premi <b>🖊 Carica il firmato</b>: deve essere proprio quel PDF. Se non va, <b>↩️ Respingi</b> con il motivo: torna al capo tecnico. Si firma anche prima della fattura finale.</div>' +
    htmlFirmaInBloccoDocFin(pronti) +
    (righe.length ? (typeof listaCorta === 'function' ? listaCorta(righe, 5) : righe.join('')) : '<div style="font-size:13px;margin-top:8px">✅ Nessun documento da firmare.</div>') +
    (fatti.length ? '<details style="margin-top:8px"><summary style="cursor:pointer;font-size:12px;color:var(--m)">Firmati negli ultimi 30 giorni (' + fatti.length + ')</summary>' + fatti.join('') + '</details>' : '') +
    '</div>';
}

async function caricaFirmatoDocFin(input) {
  const file = input.files && input.files[0];
  const id = input.dataset.id;
  input.value = '';
  const r = (DOCFIN.daFirmare || []).find(function(x) { return x.id === id; });
  if (!file || !r || DOCFIN.inCorso) return;
  if (typeof sha256Bytes !== 'function' || typeof posizioneBytes !== 'function' || typeof bytesDocumentoCommessa !== 'function') { toast('Funzione della firma non caricata', 'err'); return; }
  const f = r.firmatario;
  let conferma = false;
  if (r.firmatari_attivi && (!f || !f.valido)) {
    if (!confirm('Non risulti firmatario abilitato per la ' + nomeBreveTipoDocFin(r.tipo) + (f ? ' (abilitazione scaduta)' : '') + '.\nFirmare lo stesso? Resta scritto «senza abilitazione registrata».')) return;
    conferma = true;
  }
  const cades = /\.p7m$/i.test(file.name);
  const firmato = new Uint8Array(await file.arrayBuffer());
  let impronta = '';
  if (cades) {
    try {
      const orig = await bytesDocumentoCommessa(r.documento.storage_path);
      impronta = posizioneBytes(firmato, orig) >= 0 ? await sha256Bytes(orig) : '';
    } catch (e) { toast('PDF controllato non letto: ' + e.message, 'err'); return; }
  } else if (firmato.length >= Number(r.dimensione)) {
    impronta = await sha256Bytes(firmato.slice(0, Number(r.dimensione)));
  }
  if (impronta !== r.impronta_sha256) {
    toast(cades ? 'Il .p7m non contiene il PDF controllato dal capo tecnico: è di un\'altra versione' : 'Il PDF firmato non è quello controllato dal capo tecnico (altra versione o rigenerato)', 'err');
    return;
  }
  DOCFIN.inCorso = true;
  try {
    const errore = await registraFirmatoDocFin(r, file, firmato, cades, impronta, conferma);
    if (errore) { toast(errore, 'err'); return; }
    toast('Documento firmato ✓', 'ok');
  } finally { DOCFIN.inCorso = false; }
  await caricaDaFirmareIngegnere();
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}

// Carica il firmato nella cartella Chiusura e registra la firma (stessa RPC
// per la firma singola e per quella in blocco). '' = fatto, altrimenti l'errore.
async function registraFirmatoDocFin(r, file, firmato, cades, impronta, conferma) {
  const nome = 'FIRMATO_' + String(file.name).replace(/[^\w.-]+/g, '_').slice(0, 120);
  const path = r.commessa_id + '/chiusura/' + Date.now() + '_' + nome;
  const up = await db.storage.from('commesse-documenti').upload(path, file, { upsert: false, contentType: cades ? 'application/pkcs7-mime' : 'application/pdf' });
  if (up.error) return 'Firmato non caricato: ' + up.error.message;
  const { error } = await db.rpc('firma_documento_finale', { p_id: r.id, p_storage_path: path, p_nome_file: nome, p_formato: cades ? 'cades' : 'pades',
    p_impronta_firmato: await sha256Bytes(firmato), p_impronta_originale: impronta, p_conferma: conferma });
  return error ? 'Firma non registrata: ' + error.message : '';
}

// ── F21.8 Firma in blocco (decisione E1) ─────────────────────────────
// Più documenti finali con una sola azione, solo per le commesse standard:
// barra al 100% (nessuna mancanza aperta quando il capo tecnico l'ha
// controllato: mancanze_al_controllo = 0), nessuna differenza dal cantiere
// aperta (differenze_cantiere da decidere o in variante, sql/176) e non una
// dichiarazione parziale (sql/351). Gli altri restano nell'elenco senza
// spunta, con il perché, e si firmano uno per uno come prima.
// La firma digitale vera resta UNA PER FILE: l'ingegnere scarica i
// selezionati, li firma insieme con il suo programma (firma multipla) e li
// carica tutti insieme; ogni file va al suo documento con lo stesso
// controllo dell'impronta della firma singola e la STESSA RPC
// firma_documento_finale per ciascuno (storico, firmatario, chi e quando).
// Nessun SQL nuovo: l'ingegnere legge già differenze_cantiere e
// documenti_finali (policy di sql/176 e 350).
async function leggiDatiFirmaInBloccoDocFin(daFirmare) {
  const dati = { differenze: {}, parziali: {}, differenzeLette: true };
  if (!daFirmare.length) return dati;
  const commesse = Array.from(new Set(daFirmare.map(function(r) { return r.commessa_id; })));
  const [diffOk, parzOk] = await Promise.all([
    typeof verificaDifferenzeDisponibili === 'function' ? verificaDifferenzeDisponibili() : false,
    typeof verificaDichiarazioneParzialeDisponibile === 'function' ? verificaDichiarazioneParzialeDisponibile() : false
  ]);
  const [rDiff, rParz] = await Promise.all([
    diffOk ? db.from('differenze_cantiere').select('commessa_id').in('commessa_id', commesse).in('stato', ['da_decidere', 'in_variante']) : null,
    parzOk ? db.from('documenti_finali').select('id, parziale').in('id', daFirmare.map(function(r) { return r.id; })) : null
  ]);
  if (rDiff && rDiff.error) { console.warn('Firma in blocco, differenze:', rDiff.error.message); dati.differenzeLette = false; }
  ((rDiff && !rDiff.error && rDiff.data) || []).forEach(function(x) { dati.differenze[x.commessa_id] = (dati.differenze[x.commessa_id] || 0) + 1; });
  if (rParz && rParz.error) { console.warn('Firma in blocco, parziali:', rParz.error.message); dati.parzialiLette = false; }
  ((rParz && !rParz.error && rParz.data) || []).forEach(function(x) { if (x.parziale) dati.parziali[x.id] = true; });
  return dati;
}

// Perché un documento da firmare NON entra nella firma in blocco ([] = entra)
function motiviNoBloccoDocFin(r) {
  const b = DOCFIN.blocco || { differenze: {}, parziali: {}, differenzeLette: false };
  const motivi = [];
  if (!r.documento || !r.impronta_sha256) motivi.push('manca il PDF controllato');
  if (r.mancanze_al_controllo === null || r.mancanze_al_controllo === undefined) motivi.push('completezza non registrata al controllo');
  else if (Number(r.mancanze_al_controllo) > 0) motivi.push('barra non al 100% (' + r.mancanze_al_controllo + (Number(r.mancanze_al_controllo) === 1 ? ' mancanza aperta' : ' mancanze aperte') + ' al controllo)');
  const nd = b.differenze[r.commessa_id] || 0;
  if (!b.differenzeLette) motivi.push('differenze dal cantiere non verificate');
  else if (nd) motivi.push(nd + (nd === 1 ? ' differenza dal cantiere aperta' : ' differenze dal cantiere aperte'));
  if (b.parzialiLette === false) motivi.push('dichiarazione parziale non verificata');
  else if (b.parziali[r.id]) motivi.push('dichiarazione parziale');
  return motivi;
}

function htmlFirmaInBloccoDocFin(pronti) {
  if (!pronti.length) return '';
  return '<div id="docfin-blocco" style="margin-top:8px;padding:8px;border-radius:6px;background:var(--bg2, #f8fafc)">' +
    '<div style="font-size:13px;font-weight:700">🖊 Firma in blocco</div>' +
    '<div style="font-size:12px;color:var(--m);margin-top:2px">Per i documenti completi (barra al 100%, nessuna differenza dal cantiere aperta, non parziali). ' +
      'Spunta i documenti, <b>📥 Scarica i selezionati</b>, firmali tutti insieme con il tuo programma di firma (ogni file ha la sua firma) e premi <b>🖊 Carica i firmati</b> scegliendo tutti i file: ognuno va al suo documento.</div>' +
    '<div style="margin-top:6px;font-size:12px"><label style="cursor:pointer"><input type="checkbox" id="docfin-blocco-tutti" onchange="selezionaTuttiBloccoDocFin(this.checked)" style="vertical-align:middle"> Seleziona tutti i pronti (' + pronti.length + ')</label>' +
      ' · <span id="docfin-blocco-conta">0 selezionati</span></div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
      '<button type="button" class="btn sm" id="docfin-blocco-scarica" onclick="scaricaSelezionatiBloccoDocFin()" disabled>📥 Scarica i selezionati</button>' +
      '<label class="btn sm p" id="docfin-blocco-carica" style="cursor:pointer;opacity:.5">🖊 Carica i firmati<input type="file" multiple accept=".pdf,.p7m,application/pdf,application/pkcs7-mime" style="display:none" id="docfin-blocco-file" onchange="caricaFirmatiInBloccoDocFin(this)" disabled></label>' +
    '</div></div>';
}

function sceltiBloccoDocFin() {
  const box = ge('ing-da-firmare');
  if (!box) return [];
  const ids = Array.from(box.querySelectorAll('.docfin-blocco-scelta:checked')).map(function(x) { return x.dataset.id; });
  return (DOCFIN.daFirmare || []).filter(function(r) { return ids.includes(r.id) && r.stato === 'da_firmare' && !motiviNoBloccoDocFin(r).length; });
}

function aggiornaSceltaBloccoDocFin() {
  const box = ge('ing-da-firmare');
  if (!box) return;
  const n = sceltiBloccoDocFin().length;
  const tutte = box.querySelectorAll('.docfin-blocco-scelta').length;
  if (ge('docfin-blocco-conta')) ge('docfin-blocco-conta').textContent = n + (n === 1 ? ' selezionato' : ' selezionati');
  if (ge('docfin-blocco-tutti')) ge('docfin-blocco-tutti').checked = n > 0 && n === tutte;
  if (ge('docfin-blocco-scarica')) ge('docfin-blocco-scarica').disabled = !n;
  if (ge('docfin-blocco-file')) ge('docfin-blocco-file').disabled = !n;
  if (ge('docfin-blocco-carica')) ge('docfin-blocco-carica').style.opacity = n ? '' : '.5';
}

function selezionaTuttiBloccoDocFin(si) {
  const box = ge('ing-da-firmare');
  if (!box) return;
  box.querySelectorAll('.docfin-blocco-scelta').forEach(function(x) { x.checked = !!si; });
  aggiornaSceltaBloccoDocFin();
}

// Scarica i PDF controllati dei selezionati (uno dopo l'altro, senza finestre nuove)
async function scaricaSelezionatiBloccoDocFin() {
  const scelti = sceltiBloccoDocFin();
  if (!scelti.length) { toast('Spunta i documenti da firmare in blocco', 'err'); return; }
  if (typeof bytesDocumentoCommessa !== 'function') { toast('Funzione della firma non caricata', 'err'); return; }
  const btn = ge('docfin-blocco-scarica');
  if (btn) btn.disabled = true;
  const errori = [];
  try {
    for (const r of scelti) {
      try {
        const bytes = await bytesDocumentoCommessa(r.documento.storage_path);
        scaricaBlobPdf(new Blob([bytes], { type: 'application/pdf' }), r.documento.nome_file || (r.codice + '_' + r.tipo + '.pdf'));
        await new Promise(function(ok) { setTimeout(ok, 400); });
      } catch (e) { errori.push((r.codice || '') + ' ' + nomeBreveTipoDocFin(r.tipo) + ': ' + e.message); }
    }
  } finally { if (btn) btn.disabled = false; }
  if (errori.length) toast('Non scaricati: ' + errori.join(' · '), 'err');
  else toast(scelti.length + (scelti.length === 1 ? ' PDF scaricato' : ' PDF scaricati') + ': firmali e premi «🖊 Carica i firmati»', 'ok');
}

// Ogni file firmato va al documento selezionato di cui contiene il PDF
// controllato (stesso controllo dell'impronta della firma singola).
async function documentoDelFirmatoBloccoDocFin(firmato, cades, candidati, originali) {
  for (const r of candidati) {
    if (cades) {
      if (!originali[r.id]) originali[r.id] = bytesDocumentoCommessa(r.documento.storage_path).then(async function(orig) { return { bytes: orig, impronta: await sha256Bytes(orig) }; });
      const o = await originali[r.id];
      if (o.impronta === r.impronta_sha256 && posizioneBytes(firmato, o.bytes) >= 0) return { r: r, impronta: o.impronta };
    } else if (firmato.length >= Number(r.dimensione)) {
      const impronta = await sha256Bytes(firmato.slice(0, Number(r.dimensione)));
      if (impronta === r.impronta_sha256) return { r: r, impronta: impronta };
    }
  }
  return null;
}

async function caricaFirmatiInBloccoDocFin(input) {
  const files = Array.from(input.files || []);
  input.value = '';
  if (!files.length || DOCFIN.inCorso) return;
  const scelti = sceltiBloccoDocFin();
  if (!scelti.length) { toast('Spunta prima i documenti da firmare in blocco', 'err'); return; }
  if (typeof sha256Bytes !== 'function' || typeof posizioneBytes !== 'function' || typeof bytesDocumentoCommessa !== 'function') { toast('Funzione della firma non caricata', 'err'); return; }
  DOCFIN.inCorso = true;
  const abbinati = [], estranei = [];
  try {
    const originali = {};
    let liberi = scelti.slice();
    for (const file of files) {
      const cades = /\.p7m$/i.test(file.name);
      const firmato = new Uint8Array(await file.arrayBuffer());
      let trovato = null;
      try { trovato = await documentoDelFirmatoBloccoDocFin(firmato, cades, liberi, originali); }
      catch (e) { toast('PDF controllato non letto: ' + e.message, 'err'); return; }
      if (!trovato) { estranei.push(file.name); continue; }
      liberi = liberi.filter(function(r) { return r.id !== trovato.r.id; });
      abbinati.push({ r: trovato.r, file: file, firmato: firmato, cades: cades, impronta: trovato.impronta });
    }
    if (!abbinati.length) {
      toast('Nessun file contiene un PDF selezionato (altra versione o documento non spuntato): niente firmato', 'err');
      return;
    }
    const senzaAbilitazione = abbinati.filter(function(a) { const f = a.r.firmatario; return a.r.firmatari_attivi && (!f || !f.valido); });
    const testo = 'Firmare in blocco ' + abbinati.length + (abbinati.length === 1 ? ' documento?' : ' documenti?') + '\n' +
      abbinati.map(function(a) { return '- ' + (a.r.codice || '') + ' · ' + nomeBreveTipoDocFin(a.r.tipo) + (a.r.cliente ? ' · ' + a.r.cliente : '') + ' ← ' + a.file.name; }).join('\n') +
      (estranei.length ? '\n\nFile non riconosciuti (non si caricano): ' + estranei.join(', ') : '') +
      (liberi.length ? '\n\nSelezionati senza file firmato (restano da firmare): ' + liberi.map(function(r) { return (r.codice || '') + ' ' + nomeBreveTipoDocFin(r.tipo); }).join(', ') : '') +
      (senzaAbilitazione.length ? '\n\n⚠️ Per ' + senzaAbilitazione.length + ' di questi non risulti firmatario abilitato (o l\'abilitazione è scaduta): resta scritto «senza abilitazione registrata».' : '');
    if (!confirm(testo)) return;
    const errori = [];
    let fatti = 0;
    for (const a of abbinati) {
      const conferma = senzaAbilitazione.includes(a);
      const errore = await registraFirmatoDocFin(a.r, a.file, a.firmato, a.cades, a.impronta, conferma);
      if (errore) errori.push((a.r.codice || '') + ' ' + nomeBreveTipoDocFin(a.r.tipo) + ': ' + errore);
      else fatti++;
    }
    const resto = [];
    if (estranei.length) resto.push(estranei.length + (estranei.length === 1 ? ' file non riconosciuto' : ' file non riconosciuti'));
    if (errori.length) resto.push('non firmati: ' + errori.join(' · '));
    toast((fatti ? fatti + (fatti === 1 ? ' documento firmato ✓' : ' documenti firmati ✓') : 'Nessun documento firmato') + (resto.length ? ' · ' + resto.join(' · ') : ''),
      errori.length || estranei.length || !fatti ? 'err' : 'ok');
  } finally { DOCFIN.inCorso = false; }
  await caricaDaFirmareIngegnere();
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}

function apriRespingiDocFin(id) {
  const r = (DOCFIN.daFirmare || []).find(function(x) { return x.id === id; });
  if (!r) return;
  let el = ge('m-docfin-respingi');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-docfin-respingi';
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:480px"><button class="x" onclick="closeM(\'m-docfin-respingi\')">×</button>' +
    '<h3>↩️ Respingi il documento</h3>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">' + esc(r.codice || '') + ' · ' + esc(nomeTipoDocFin(r.tipo)) + '. Torna al capo tecnico con il motivo.</div>' +
    '<input type="hidden" id="dfr-id" value="' + esc(r.id) + '">' +
    '<div class="fg"><label>Motivo</label><select id="dfr-motivo"><option value="">Scegli…</option>' +
      MOTIVI_RESPINTO_DOCFIN.map(function(m) { return '<option value="' + m[0] + '">' + esc(m[1]) + '</option>'; }).join('') + '</select></div>' +
    '<div class="fg"><label>Nota (obbligatoria con «Altro»)</label><input type="text" id="dfr-nota" maxlength="500" placeholder="es. manca la classe REI della P-03"></div>' +
    '<div style="display:flex;gap:6px;justify-content:flex-end"><button class="btn" onclick="closeM(\'m-docfin-respingi\')">Annulla</button>' +
      '<button class="btn p" id="dfr-salva" onclick="salvaRespingiDocFin()">↩️ Respingi</button></div></div>';
  openM('m-docfin-respingi');
}

async function salvaRespingiDocFin() {
  const r = (DOCFIN.daFirmare || []).find(function(x) { return x.id === v('dfr-id'); });
  const motivo = v('dfr-motivo');
  const nota = (v('dfr-nota') || '').trim();
  if (!r) return;
  if (!motivo) { toast('Scegli il motivo', 'err'); return; }
  if (motivo === 'altro' && nota.length < 5) { toast('Con «Altro» scrivi cosa non va', 'err'); return; }
  const { error } = await db.rpc('cambia_stato_documento_finale', { p_commessa_id: r.commessa_id, p_tipo: r.tipo, p_stato: 'respinto', p_motivo: motivo, p_nota: nota || null });
  if (error) { toast('Non respinto: ' + error.message, 'err'); return; }
  closeM('m-docfin-respingi');
  toast('Respinto: torna al capo tecnico', 'ok');
  await caricaDaFirmareIngegnere();
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}

if (typeof loadCertificatiIngegnere === 'function') {
  const loadCertificatiIngegnereSenzaDaFirmare = loadCertificatiIngegnere;
  // eslint-disable-next-line no-global-assign
  loadCertificatiIngegnere = async function() {
    const esito = await loadCertificatiIngegnereSenzaDaFirmare.apply(this, arguments);
    caricaDaFirmareIngegnere().catch(function(e) { console.warn('Documenti da firmare:', e); });
    return esito;
  };
}

// ── Elenco per capo tecnico e segreteria (da Cosa tocca a me) ─────────
async function leggiDocumentiFinaliDaFare() {
  if (!RUOLI_DOCFIN_COMMESSA.includes(ROLE) || !(await verificaDocumentiFinaliStatiDisponibili())) return null;
  const { data, error } = await db.rpc('documenti_finali_da_fare');
  if (error) { console.warn('Documenti finali da fare:', error.message); return null; }
  return data || [];
}

async function apriElencoDocumentiFinali() {
  const elenco = await leggiDocumentiFinaliDaFare();
  if (!elenco) { toast('Elenco non letto', 'err'); return; }
  let el = ge('m-docfin-elenco');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-docfin-elenco';
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:560px"><button class="x" onclick="closeM(\'m-docfin-elenco\')">×</button>' +
    '<h3>📑 Documenti finali</h3>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">' + (ROLE === 'capo_tecnico' ? 'Da controllare (o respinti dall\'ingegnere): apri la commessa, riquadro «📑 Documenti finali».'
      : ROLE === 'segreteria' ? 'Firmati dall\'ingegnere: apri la commessa e premi «📤 Consegna al cliente».' : 'Documenti finali non ancora consegnati.') + '</div>' +
    (elenco.length ? elenco.map(function(r) {
      const saldo = r.saldo ? testoSaldoDocFin(r.saldo) : '';
      return '<div style="padding:8px 0;border-top:0.5px solid var(--bo);font-size:13px"><b>' + esc(r.codice || '') + '</b>' + (r.cliente ? ' · ' + esc(r.cliente) : '') +
        '<div style="font-size:12px">' + esc(nomeTipoDocFin(r.tipo)) + ' · ' + badgeStatoDocFin(r.stato) + testoEntroDocFin(r) + '</div>' +
        (r.stato === 'respinto' ? '<div style="font-size:12px;color:var(--r)">↩️ ' + esc(nomeMotivoDocFin(r.respinto_motivo)) + (r.respinto_nota ? ' · ' + esc(r.respinto_nota) : '') + '</div>' : '') +
        (saldo ? '<div style="font-size:12px;color:var(--a)">⏳ ' + esc(saldo) + '</div>' : '') +
        '<button type="button" class="btn sm" style="margin-top:4px" data-id="' + esc(r.commessa_id) + '" onclick="closeM(\'m-docfin-elenco\');openCommessaDetail(this.dataset.id)">📁 Apri la commessa</button></div>';
    }).join('') : '<div class="empty" style="font-size:12px">✅ Niente da fare.</div>') + '</div>';
  openM('m-docfin-elenco');
}

// ── Aggancio al riquadro di F18.16 (js/89) ───────────────────────────
if (typeof disegnaDocumentiFinali === 'function') {
  const disegnaDocumentiFinaliSenzaStati = disegnaDocumentiFinali;
  // eslint-disable-next-line no-global-assign
  disegnaDocumentiFinali = function(commessa) {
    const esito = disegnaDocumentiFinaliSenzaStati.apply(this, arguments);
    caricaStatiDocumentiFinali(commessa).catch(function(e) { console.warn('Stato dei documenti finali:', e); });
    return esito;
  };
}
if (typeof caricaSchedaCommessa === 'function') {
  const caricaSchedaCommessaSenzaStatiDocFin = caricaSchedaCommessa;
  // eslint-disable-next-line no-global-assign
  caricaSchedaCommessa = async function() {
    DOCFIN.dati = null;
    DOCFIN.commessaId = null;
    return caricaSchedaCommessaSenzaStatiDocFin.apply(this, arguments);
  };
}

// ── Allineamento con il fascicolo della sede (js/171, F21.4) ──────────
// Con sql/350: saldo di TUTTE le fatture (non solo la finale), niente avviso
// con l'accordo diverso del titolare; il PDF non firmato di un documento
// già firmato parte senza spunta (si pubblica la versione firmata).
if (typeof testoSaldoFascicolo === 'function') {
  const testoSaldoFascicoloSenzaDocFin = testoSaldoFascicolo;
  // eslint-disable-next-line no-global-assign
  testoSaldoFascicolo = function(saldo) {
    if (typeof FASCICOLO !== 'undefined' && FASCICOLO.dati && FASCICOLO.dati.saldo_docfin) {
      const t = testoSaldoDocFin(FASCICOLO.dati.saldo_docfin);
      return saldo === 'incassato' && !t ? '' : (t || testoSaldoFascicoloSenzaDocFin.apply(this, arguments));
    }
    return testoSaldoFascicoloSenzaDocFin.apply(this, arguments);
  };
}
if (typeof caricaFascicoloSedeCommessa === 'function') {
  const caricaFascicoloSedeSenzaDocFin = caricaFascicoloSedeCommessa;
  // eslint-disable-next-line no-global-assign
  caricaFascicoloSedeCommessa = async function(commessa) {
    const esito = await caricaFascicoloSedeSenzaDocFin.apply(this, arguments);
    try {
      const box = ge('cmd-fascicolo');
      if (!box || !FASCICOLO.dati || FASCICOLO.commessaId !== (commessa && commessa.id) || !(await verificaDocumentiFinaliStatiDisponibili())) return esito;
      const { data, error } = await db.rpc('documenti_finali_commessa', { p_commessa_id: commessa.id });
      if (error || !data || FASCICOLO.commessaId !== commessa.id) return esito;
      FASCICOLO.dati.saldo_docfin = data.saldo || null;
      if (data.saldo && (data.saldo.pagato || data.saldo.accordo)) FASCICOLO.dati.saldo = 'incassato';
      else if (data.saldo && data.saldo.stato !== 'senza_fattura_finale') FASCICOLO.dati.saldo = 'da_incassare';
      box.innerHTML = htmlFascicoloSede(FASCICOLO.dati);
      (data.righe || []).forEach(function(r) {
        const orig = r.documento && box.querySelector('input[data-fascicolo-doc="' + r.documento.id + '"]');
        if (!orig) return;
        const nota = document.createElement('span');
        nota.style.cssText = 'color:var(--a)';
        if (r.firmato) {
          orig.checked = false;
          nota.textContent = ' (versione non firmata: si pubblica quella FIRMATO_)';
        } else {
          nota.textContent = ' (non ancora firmata dall\'ingegnere: ' + (STATI_DOCFIN[r.stato] || { nome: r.stato }).nome.toLowerCase() + ')';
        }
        if (orig.nextElementSibling) orig.nextElementSibling.appendChild(nota);
      });
    } catch (e) { console.warn('Fascicolo e documenti finali:', e); }
    return esito;
  };
}
if (typeof pubblicaFascicoloSede === 'function') {
  const pubblicaFascicoloSedeSenzaDocFin = pubblicaFascicoloSede;
  // eslint-disable-next-line no-global-assign
  pubblicaFascicoloSede = async function() {
    const commessaId = FASCICOLO.commessaId;
    const esito = await pubblicaFascicoloSedeSenzaDocFin.apply(this, arguments);
    if (DOCFIN.attiva && commessaId && DOCFIN.commessaId === commessaId) {
      await caricaStatiDocumentiFinali({ id: commessaId }, true).catch(function(e) { console.warn('Stato dei documenti finali:', e); });
    }
    return esito;
  };
}

// ── Avvisi e Cosa tocca a me ─────────────────────────────────────────
if (typeof TIPI_AVVISO !== 'undefined' && TIPI_AVVISO && !TIPI_AVVISO[TIPO_AVVISO_DOCFIN_RESPINTO]) {
  TIPI_AVVISO[TIPO_AVVISO_DOCFIN_RESPINTO] = { icona: '↩️', nome: 'Documento finale respinto dall\'ingegnere' };
}

if (typeof registraFonteToccaAMe === 'function') {
  const contaDocFin = async function(giro, stati) {
    if (!(await verificaDocumentiFinaliStatiDisponibili())) return null;
    const l = giro && giro.memo ? await giro.memo('documenti-finali-da-fare', leggiDocumentiFinaliDaFare) : await leggiDocumentiFinaliDaFare();
    if (!l) return null;
    return l.filter(function(r) { return stati.includes(r.stato); });
  };
  registraFonteToccaAMe({
    id: 'documenti-finali-controllo', ruoli: ['capo_tecnico'], icona: '📑', priorita: 35,
    titolo: 'Documenti finali da controllare',
    vai: function() { apriElencoDocumentiFinali(); },
    conta: async function(giro) {
      const l = await contaDocFin(giro, ['da_controllare', 'respinto']);
      if (!l) return l;
      const respinti = l.filter(function(r) { return r.stato === 'respinto'; }).length;
      const tardi = l.filter(inRitardoDocFin).length;
      return { n: l.length, nota: [respinti ? respinti + ' respinti dall\'ingegnere' : '', tardi ? tardi + ' in ritardo' : ''].filter(Boolean).join(', '), livello: tardi || respinti ? 'urgente' : '' };
    }
  });
  registraFonteToccaAMe({
    id: 'documenti-finali-consegna', ruoli: ['segreteria'], icona: '📤', priorita: 35,
    titolo: 'Documenti finali da consegnare al cliente',
    vai: function() { apriElencoDocumentiFinali(); },
    conta: async function(giro) {
      const l = await contaDocFin(giro, ['firmato', 'da_consegnare']);
      if (!l) return l;
      const attesa = l.filter(function(r) { return r.saldo && !r.saldo.pagato && !r.saldo.accordo; }).length;
      return { n: l.length, nota: attesa ? attesa + ' in attesa del saldo' : '', livello: l.some(inRitardoDocFin) ? 'urgente' : '' };
    }
  });
  registraFonteToccaAMe({
    id: 'documenti-da-firmare', ruoli: ['ingegnere'], icona: '✍️', priorita: 35,
    titolo: 'Documenti finali da firmare',
    vai: function() { gotoPage('certificati-ingegnere'); },
    conta: async function(giro) {
      if (!(await verificaDocumentiFinaliStatiDisponibili())) return null;
      const l = giro && giro.memo ? await giro.memo('documenti-da-firmare', leggiDocumentiDaFirmare) : await leggiDocumentiDaFirmare();
      if (!l) return null;
      const da = l.filter(function(r) { return r.stato === 'da_firmare'; });
      const tardi = da.filter(inRitardoDocFin).length;
      return { n: da.length, nota: tardi ? tardi + ' in ritardo' : '', livello: tardi ? 'urgente' : '' };
    }
  });
}
