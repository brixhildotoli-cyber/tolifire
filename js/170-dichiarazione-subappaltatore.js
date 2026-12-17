// =====================================================================
// F21.3 — DICHIARAZIONE DEL SUBAPPALTATORE (sql/347, decisione E1 di Toli,
// regola di Erika: «obbligatorio» = avviso giallo o conferma, MAI un blocco).
// Per ogni subappaltatore con un ordine nella commessa (F18.23, js/111):
//   1. segreteria (o titolare) genera il MODELLO precompilato con il motore
//      dei PDF di js/00 (intestazione del subappaltatore, commessa, lavori
//      dei suoi ordini, dichiarazione di corretta esecuzione e posa) e lo
//      manda al subappaltatore (scaricato, più «✉️ Scrivi al subappaltatore»);
//   2. il subappaltatore lo firma e lo rimanda; la segreteria lo carica
//      («📤 Carica la firmata»): file nella cartella Chiusura della commessa
//      (registra_documento_commessa di sql/29) e collegato al subappaltatore
//      (registra_dichiarazione_subappaltatore). Il link di caricamento di
//      F20.14 NON si usa: accetta solo foto per posizione;
//   3. l'ingegnere lo CONTROLLA dalla pagina «📜 Certificati» (riquadro
//      #ing-dich-sub): «✓ Controllata» (chi e quando) o «↩️ Da rifare» con il
//      motivo. Lo può fare anche il titolare dalla commessa. Il giro completo
//      controllo → firma dei documenti finali è F21.5 (dopo).
// SALDO: al SAL del 100% (js/111, il saldo dell'ordine) senza dichiarazione
// controllata: avviso giallo nell'anteprima e conferma «Pagare lo stesso?».
// Il database non blocca niente; fatture_fornitori e la Cassa non si toccano.
// Righe «Dichiarazione del subappaltatore mancante» nella commessa e in Cosa
// tocca a me della segreteria; «da controllare» in quello dell'ingegnere.
// Senza sql/347 (dichiarazioni_subappaltatore_attiva assente, 404) il sito
// resta identico. Testi del modello: SOLO in TESTI_DICH_SUBAPPALTATORE qui
// sotto, DA VERIFICARE con il consulente o con Toli.
// =====================================================================

const DICH_SUB = { attiva: null, inVerifica: null, perCommessa: {} };
const RUOLI_DICH_SUB_UFFICIO = ['titolare', 'segreteria'];
const PREFISSO_FILE_DICH_SUB = 'Dichiarazione_subappaltatore_';

// ── Testi del modello (DA VERIFICARE con il consulente o con Toli) ──────
// Ogni frase con valore legale stampata nel modello sta qui.
const TESTI_DICH_SUBAPPALTATORE = {
  dichiara: { etichetta: 'Dichiara', testo:
    'Il sottoscritto, legale rappresentante dell\'impresa subappaltatrice sopra indicata, DICHIARA che le lavorazioni elencate ' +
    'nel presente documento, eseguite in subappalto per conto di TOLI FIRE nell\'ambito della commessa indicata, sono state ' +
    'eseguite e i prodotti posati in opera a regola d\'arte, secondo le istruzioni del fabbricante e nel rispetto delle ' +
    'condizioni previste dalle relative certificazioni, rapporti di classificazione, omologazioni e schede tecniche, nonché ' +
    'della normativa di prevenzione incendi applicabile e delle indicazioni ricevute da TOLI FIRE.' },
  materiali: { etichetta: 'Materiali', testo:
    'I materiali forniti da TOLI FIRE sono stati posati senza modifiche non previste dal fabbricante; quelli forniti ' +
    'dall\'impresa subappaltatrice sono conformi alle schede tecniche e alle certificazioni consegnate a TOLI FIRE.' },
  differenze: { etichetta: 'Differenze rispetto all\'ordine o al progetto', testo:
    '(scrivere «nessuna» se non ce ne sono)\n' +
    '______________________________________________________________________________\n' +
    '______________________________________________________________________________' },
  limiti: { etichetta: 'Limiti della dichiarazione', testo:
    'La presente dichiarazione riguarda esclusivamente le lavorazioni sopra elencate, eseguite dall\'impresa subappaltatrice. ' +
    'Non riguarda opere, prodotti o impianti preesistenti o di terzi, né modifiche successive all\'esecuzione.' },
  restituzione: { etichetta: 'Restituzione', testo:
    'Da restituire a TOLI FIRE firmata dal legale rappresentante (firma con timbro, oppure firma digitale). TOLI FIRE la ' +
    'controlla e la conserva nel fascicolo della commessa: il saldo dell\'ordine si paga con la dichiarazione ricevuta.' }
};

async function verificaDichiarazioniSubappaltatoreDisponibili() {
  if (DICH_SUB.attiva !== null) return DICH_SUB.attiva;
  // Una sola chiamata anche se più parti della pagina chiedono insieme.
  if (!DICH_SUB.inVerifica) DICH_SUB.inVerifica = verificaDichSubUnaVolta().finally(() => { DICH_SUB.inVerifica = null; });
  return DICH_SUB.inVerifica;
}

async function verificaDichSubUnaVolta() {
  try {
    const { data, error } = await db.rpc('dichiarazioni_subappaltatore_attiva');
    if (!error) DICH_SUB.attiva = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883' || /dichiarazioni_subappaltatore_attiva/.test(error.message || '')) DICH_SUB.attiva = false;   // sql/347 non c'è
    else return false;
  } catch (e) { return false; }
  return DICH_SUB.attiva;
}

async function leggiDichiarazioniSubCommessa(commessaId) {
  const { data, error } = await db.rpc('dichiarazioni_subappaltatore_commessa', { p_commessa_id: commessaId });
  if (error) { console.warn('Dichiarazioni dei subappaltatori:', error.message); return null; }
  DICH_SUB.perCommessa[commessaId] = Array.isArray(data) ? data : [];
  return DICH_SUB.perCommessa[commessaId];
}

function dataDichSub(t) {
  return t ? new Date(t).toLocaleDateString('it-IT') : '';
}

// ── Riquadro nella scheda della commessa (dentro #cmd-subappalti) ────────
function puoCaricareDichSub(commessa) {
  return RUOLI_DICH_SUB_UFFICIO.includes(ROLE) && (ROLE === 'titolare' || !['chiusa', 'annullata'].includes(commessa.stato));
}

function htmlStatoDichSub(r) {
  const chi = function(nome, il) { return (nome ? ' da ' + esc(nome) : '') + (il ? ' il ' + esc(dataDichSub(il)) : ''); };
  if (r.stato === 'approvata') {
    return '<div style="font-size:12px;color:var(--g)">✅ Controllata' + chi(r.approvata_da_nome, r.approvata_il) +
      (r.nota_approvazione ? ' · ' + esc(r.nota_approvazione) : '') + '</div>';
  }
  if (r.stato === 'caricata') {
    return '<div style="font-size:12px">⏳ Caricata' + chi(r.caricata_da_nome, r.caricata_il) + ': <b style="color:var(--a)">da controllare dall\'ingegnere</b></div>';
  }
  if (r.stato === 'da_rifare') {
    return '<div class="al2 w" style="font-size:12px;margin:4px 0 0">↩️ Da rifare: ' + esc(r.da_rifare_motivo || '') + ' (' + chi(r.da_rifare_da_nome, r.da_rifare_il).trim() + '). Chiedi al subappaltatore il file corretto.</div>';
  }
  return r.serve
    ? '<div class="al2 w" style="font-size:12px;margin:4px 0 0">⚠️ Dichiarazione del subappaltatore mancante: senza, il saldo dell\'ordine chiede una conferma.</div>'
    : '<div style="font-size:12px;color:var(--m)">Da raccogliere a fine lavori (o prima del saldo).</div>';
}

function htmlDichiarazioniSub(commessa, righe) {
  const carica = puoCaricareDichSub(commessa);
  const titolare = ROLE === 'titolare';
  return '<div id="cmd-dich-sub" style="margin-top:10px;padding-top:8px;border-top:0.5px solid var(--bo)">' +
    '<div style="font-size:13px;font-weight:700">📝 Dichiarazioni dei subappaltatori</div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:4px">Dichiarazione di corretta esecuzione e posa: modello da mandare, firmata dal subappaltatore, controllata dall\'ingegnere.</div>' +
    righe.map(function(r) {
      const attr = 'data-sub="' + esc(r.subappaltatore_id) + '"';
      return '<div data-dich-sub="' + esc(r.subappaltatore_id) + '" data-stato="' + esc(r.stato) + '" style="padding:6px 0;border-top:0.5px solid var(--bo)">' +
        '<div style="font-size:13px"><b>' + esc(r.subappaltatore || '') + '</b> · ' + esc((r.ordini || []).map(function(o) { return o.codice; }).join(', ')) + '</div>' +
        htmlStatoDichSub(r) +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
          (RUOLI_DICH_SUB_UFFICIO.includes(ROLE) ? '<button type="button" class="btn sm" ' + attr + ' onclick="scaricaModelloDichSub(this.dataset.sub)">📄 Modello da mandare</button>' +
            '<button type="button" class="btn sm" ' + attr + ' onclick="scriviSubappaltatoreDichSub(this.dataset.sub)">✉️ Scrivi al subappaltatore</button>' : '') +
          (carica && r.stato !== 'approvata' ? '<label class="btn sm p" style="cursor:pointer">📤 Carica la firmata<input type="file" ' + attr +
            ' accept=".pdf,.p7m,application/pdf,application/pkcs7-mime" style="display:none" onchange="caricaFirmataDichSub(this)"></label>' : '') +
          (r.storage_path ? '<button type="button" class="btn sm" data-path="' + esc(r.storage_path) + '" onclick="scaricaDocumentoCommessa(this.dataset.path)">📄 Apri la firmata</button>' : '') +
          (titolare && r.stato === 'caricata' ? '<button type="button" class="btn sm" data-id="' + esc(r.dichiarazione_id) + '" onclick="approvaDichSub(this.dataset.id)">✓ Controllata</button>' : '') +
          (titolare && ['caricata', 'approvata'].includes(r.stato) ? '<button type="button" class="btn sm" data-id="' + esc(r.dichiarazione_id) + '" onclick="daRifareDichSub(this.dataset.id)">↩️ Da rifare</button>' : '') +
        '</div></div>';
    }).join('') + '</div>';
}

async function caricaDichiarazioniSubCommessa(commessa) {
  const box = ge('cmd-subappalti');
  if (!box || !commessa || !RUOLI_DICH_SUB_UFFICIO.includes(ROLE) || !(await verificaDichiarazioniSubappaltatoreDisponibili())) return;
  const righe = await leggiDichiarazioniSubCommessa(commessa.id);
  if (typeof commessaApertaId !== 'undefined' && commessaApertaId && commessaApertaId !== commessa.id) return;
  const vecchio = ge('cmd-dich-sub');
  if (vecchio) vecchio.remove();
  const card = box.querySelector('.card');
  if (!righe || !righe.length || !card) return;
  card.insertAdjacentHTML('beforeend', htmlDichiarazioniSub(commessa, righe));
}

if (typeof caricaOrdiniSubappaltoCommessa === 'function') {
  const caricaOrdiniSubappaltoSenzaDichiarazioni = caricaOrdiniSubappaltoCommessa;
  // eslint-disable-next-line no-global-assign
  caricaOrdiniSubappaltoCommessa = async function(commessa) {
    const esito = await caricaOrdiniSubappaltoSenzaDichiarazioni.apply(this, arguments);
    try { await caricaDichiarazioniSubCommessa(commessa); } catch (e) { console.warn('Dichiarazioni dei subappaltatori:', e); }
    return esito;
  };
}

function commessaDichSub() {
  return typeof ordiniSubappaltoCommessa !== 'undefined' && ordiniSubappaltoCommessa ? ordiniSubappaltoCommessa.commessa : null;
}

function rigaDichSub(subId) {
  const c = commessaDichSub();
  return c ? (DICH_SUB.perCommessa[c.id] || []).find(function(r) { return r.subappaltatore_id === subId; }) : null;
}

// ── Modello PDF (motore unico di js/00) ─────────────────────────────────
async function ordiniDelSubappaltatore(commessaId, subId) {
  const { data, error } = await db.from('ordini_subappalto')
    .select('id, codice, data_ordine, stato, righe, materiali_toli, subappaltatore_ragione_sociale, subappaltatore_partita_iva, subappaltatore_indirizzo, subappaltatore_email, subappaltatore_pec, subappaltatore_referente')
    .eq('commessa_id', commessaId).eq('subappaltatore_id', subId).neq('stato', 'annullato').order('numero', { ascending: true });
  if (error) throw new Error(error.message);
  return data || [];
}

if (typeof registraModelloPdf === 'function') {
  registraModelloPdf('dichiarazione_subappaltatore', {
    nome: 'Dichiarazione del subappaltatore',
    titolo: 'DICHIARAZIONE DI CORRETTA ESECUZIONE E POSA IN OPERA DEL SUBAPPALTATORE',
    testi: TESTI_DICH_SUBAPPALTATORE,
    sezioni: [
      { tipo: 'campi', titolo: 'Impresa subappaltatrice (dichiarante)', da: 'impresa' },
      { tipo: 'campi', titolo: 'Commessa', da: 'commessa' },
      { tipo: 'tabella', titolo: 'Lavori eseguiti dall\'impresa subappaltatrice', colonne: ['Ordine', 'Lavorazione'], da: 'lavori', vuota: 'Nessuna lavorazione negli ordini.' },
      { tipo: 'testo', chiave: 'dichiara' },
      { tipo: 'campi', titolo: 'Materiali forniti da TOLI FIRE', da: 'materiali_toli' },
      { tipo: 'testo', chiave: 'materiali' },
      { tipo: 'campi', titolo: 'Periodo di esecuzione', da: 'periodo' },
      { tipo: 'testo', chiave: 'differenze' },
      { tipo: 'testo', chiave: 'limiti' },
      { tipo: 'testo', chiave: 'restituzione' },
      { tipo: 'firme', etichette: ['Luogo e data', 'Il legale rappresentante (timbro e firma)'] }
    ],
    nomeFile: function(d) { return PREFISSO_FILE_DICH_SUB + (d.codiceCommessa || '') + '_' + (d.nomeSubappaltatore || '') + '_da_firmare'; }
  });
}

async function datiModelloDichSub(commessa, subId) {
  const ordini = await ordiniDelSubappaltatore(commessa.id, subId);
  if (!ordini.length) throw new Error('nessun ordine del subappaltatore in questa commessa');
  const o = ordini[ordini.length - 1];
  const sede = commessa.sedi_cliente || null;
  const luogo = sede ? [sede.nome, [sede.via, sede.civico].filter(Boolean).join(' '), sede.citta].filter(Boolean).join(', ') : '';
  const lavori = [];
  ordini.forEach(function(x) { (x.righe || []).forEach(function(r) { lavori.push([x.codice + ' del ' + fd(x.data_ordine), r.descrizione || '']); }); });
  const materiali = ordini.filter(function(x) { return x.materiali_toli; }).map(function(x) { return [x.codice, x.materiali_toli]; });
  return {
    intestazione: { nome: o.subappaltatore_ragione_sociale, indirizzo: o.subappaltatore_indirizzo || '',
                    fiscale: [o.subappaltatore_partita_iva ? 'P.IVA: ' + o.subappaltatore_partita_iva : '', o.subappaltatore_pec || o.subappaltatore_email || ''].filter(Boolean).join(' — ') },
    impresa: [['Ragione sociale', o.subappaltatore_ragione_sociale], ['Partita IVA', o.subappaltatore_partita_iva || ''],
              ['Sede', o.subappaltatore_indirizzo || ''], ['Legale rappresentante', 'Nome e cognome: ______________________________']],
    commessa: [['Committente (appaltatore)', TOLI_PDF_AZIENDA.nome + ' — ' + TOLI_PDF_AZIENDA.indirizzo], ['Commessa', commessa.codice + (commessa.titolo ? ' — ' + commessa.titolo : '')],
               ['Cliente finale', (commessa.clienti && commessa.clienti.ragione_sociale) || ''], ['Luogo dei lavori', luogo],
               ['Ordini di subappalto', ordini.map(function(x) { return x.codice + ' del ' + fd(x.data_ordine); }).join(', ')]],
    lavori: lavori,
    materiali_toli: materiali,
    periodo: [['Dal', '____ / ____ / ________'], ['Al', '____ / ____ / ________']],
    codiceCommessa: commessa.codice, nomeSubappaltatore: o.subappaltatore_ragione_sociale,
    email: o.subappaltatore_pec || o.subappaltatore_email || ''
  };
}

async function scaricaModelloDichSub(subId) {
  const commessa = commessaDichSub();
  if (!commessa || !RUOLI_DICH_SUB_UFFICIO.includes(ROLE)) return null;
  try {
    const dati = await datiModelloDichSub(commessa, subId);
    const esito = await generaPdfDaModello('dichiarazione_subappaltatore', dati, { scarica: true });
    toast('Modello scaricato: mandalo al subappaltatore da firmare ✓', 'ok');
    return esito;
  } catch (e) {
    toast('Modello non generato: ' + e.message, 'err');
    return null;
  }
}

async function scriviSubappaltatoreDichSub(subId) {
  const commessa = commessaDichSub();
  if (!commessa) return;
  let dati;
  try { dati = await datiModelloDichSub(commessa, subId); } catch (e) { toast('Dati non letti: ' + e.message, 'err'); return; }
  if (!dati.email) { toast('Il subappaltatore non ha email né PEC: aggiungila in Team e subappalti', 'err'); return; }
  const oggetto = 'Dichiarazione di corretta esecuzione e posa — commessa ' + commessa.codice;
  const ordini = (dati.commessa.find(function(c) { return c[0] === 'Ordini di subappalto'; }) || [])[1] || '';
  const testo = 'Buongiorno,\nin allegato il modello della dichiarazione di corretta esecuzione e posa per i lavori della commessa ' +
    commessa.codice + (ordini ? ' (ordini ' + ordini + ')' : '') + '.\nVi chiediamo di restituirla firmata dal legale rappresentante.\n\nGrazie,\n' + TOLI_PDF_AZIENDA.nome;
  window.location.href = 'mailto:' + encodeURIComponent(dati.email) + '?subject=' + encodeURIComponent(oggetto) + '&body=' + encodeURIComponent(testo);
  toast('Ricorda di allegare il modello scaricato', 'ok');
}

// ── Caricamento del firmato nella cartella Chiusura ──────────────────────
async function caricaFirmataDichSub(input) {
  const file = input.files && input.files[0];
  const subId = input.dataset.sub;
  input.value = '';
  const commessa = commessaDichSub();
  if (!file || !commessa || !puoCaricareDichSub(commessa)) return;
  if (!/\.(pdf|p7m)$/i.test(file.name)) { toast('Carica il PDF firmato (o il .p7m della firma digitale)', 'err'); return; }
  const r = rigaDichSub(subId);
  if (r && r.stato === 'caricata' && !confirm('C\'è già una dichiarazione da controllare: la sostituisci con questo file?')) return;
  const nome = nomeFilePdfPulito(PREFISSO_FILE_DICH_SUB + commessa.codice + '_' + ((r && r.subappaltatore) || '') + '_FIRMATA') + (/\.p7m$/i.test(file.name) ? '.pdf.p7m' : '.pdf');
  const path = commessa.id + '/chiusura/' + Date.now() + '_' + nome;
  const up = await db.storage.from('commesse-documenti').upload(path, file, { upsert: false, contentType: /\.p7m$/i.test(file.name) ? 'application/pkcs7-mime' : 'application/pdf' });
  if (up.error) { toast('File non caricato: ' + up.error.message, 'err'); return; }
  const rd = await db.rpc('registra_documento_commessa', { p_commessa_id: commessa.id, p_cartella: 'chiusura', p_storage_path: path, p_nome_file: nome,
    p_nota: 'Dichiarazione del subappaltatore firmata' + (r && r.subappaltatore ? ': ' + r.subappaltatore : '') });
  if (rd.error) { await db.storage.from('commesse-documenti').remove([path]); toast('File non registrato: ' + rd.error.message, 'err'); return; }
  const rr = await db.rpc('registra_dichiarazione_subappaltatore', { p_commessa_id: commessa.id, p_subappaltatore_id: subId, p_documento_id: rd.data });
  if (rr.error) { toast('Il file è nella cartella Chiusura, ma non è collegato al subappaltatore: ' + rr.error.message, 'err'); return; }
  toast('Dichiarazione caricata ✓ Ora la controlla l\'ingegnere', 'ok');
  await caricaOrdiniSubappaltoCommessa(commessa);
  if (typeof caricaDocumentiCommessa === 'function' && commessaApertaId === commessa.id) caricaDocumentiCommessa(commessa).catch(function() { /* solo l'elenco */ });
}

// ── Controllo (ingegnere; titolare dalla commessa) ───────────────────────
async function approvaDichSub(id) {
  if (!['titolare', 'ingegnere'].includes(ROLE) || !id) return false;
  const nota = prompt('Dichiarazione controllata: firma, timbro e lavori corretti? Si registrano il tuo nome e la data.\nNota (facoltativa):', '');
  if (nota === null) return false;
  const { error } = await db.rpc('approva_dichiarazione_subappaltatore', { p_id: id, p_nota: nota.trim() || null });
  if (error) { toast('Non segnata: ' + error.message, 'err'); return false; }
  toast('Dichiarazione controllata ✓', 'ok');
  await aggiornaDopoControlloDichSub();
  return true;
}

async function daRifareDichSub(id) {
  if (!['titolare', 'ingegnere'].includes(ROLE) || !id) return false;
  const motivo = prompt('Cosa va corretto? (lo legge la segreteria, che chiede il file nuovo al subappaltatore)');
  if (motivo === null) return false;
  if (motivo.trim().length < 3) { toast('Scrivi cosa va corretto', 'err'); return false; }
  const { error } = await db.rpc('dichiarazione_subappaltatore_da_rifare', { p_id: id, p_motivo: motivo.trim() });
  if (error) { toast('Non segnata: ' + error.message, 'err'); return false; }
  toast('Rimandata da rifare ✓', 'ok');
  await aggiornaDopoControlloDichSub();
  return true;
}

async function aggiornaDopoControlloDichSub() {
  if (ROLE === 'ingegnere') return caricaDichiarazioniSubIngegnere();
  const c = commessaDichSub();
  if (c && typeof commessaApertaId !== 'undefined' && commessaApertaId === c.id) return caricaOrdiniSubappaltoCommessa(c);
}

// ── Avviso al saldo (SAL del 100%, js/111) ───────────────────────────────
function saldoSenzaDichSub(ordineId) {
  const c = commessaDichSub();
  const righe = c ? DICH_SUB.perCommessa[c.id] : null;
  if (!righe) return null;
  const r = righe.find(function(x) { return (x.ordini || []).some(function(o) { return o.id === ordineId; }); });
  return r && r.stato !== 'approvata' ? r : null;
}

function testoSaldoDichSub(r) {
  return r.stato === 'caricata' ? 'la dichiarazione del subappaltatore è caricata ma non ancora controllata dall\'ingegnere'
    : r.stato === 'da_rifare' ? 'la dichiarazione del subappaltatore è da rifare (' + (r.da_rifare_motivo || '') + ')'
    : 'Dichiarazione del subappaltatore mancante';
}

if (typeof apriSalSubappalto === 'function') {
  const apriSalSenzaDichiarazione = apriSalSubappalto;
  // eslint-disable-next-line no-global-assign
  apriSalSubappalto = function() {
    const esito = apriSalSenzaDichiarazione.apply(this, arguments);
    const c = commessaDichSub();
    if (c) {
      verificaDichiarazioniSubappaltatoreDisponibili().then(function(attiva) { return attiva ? leggiDichiarazioniSubCommessa(c.id) : null; })
        .then(function() { if (ge('msal-perc') && ge('msal-perc').value) anteprimaSalSubappalto(); })
        .catch(function(e) { console.warn('Dichiarazioni dei subappaltatori:', e); });
    }
    return esito;
  };
}

if (typeof anteprimaSalSubappalto === 'function') {
  const anteprimaSalSenzaDichiarazione = anteprimaSalSubappalto;
  // eslint-disable-next-line no-global-assign
  anteprimaSalSubappalto = function() {
    const esito = anteprimaSalSenzaDichiarazione.apply(this, arguments);
    const box = ge('msal-anteprima');
    const vecchio = ge('msal-dich-sub');
    if (vecchio) vecchio.remove();
    if (!box || numeroScrittoSubappalto(v('msal-perc')) !== 100) return esito;
    const r = saldoSenzaDichSub(box.dataset.ordine);
    if (r) {
      box.insertAdjacentHTML('afterend', '<div id="msal-dich-sub" class="al2 w" style="font-size:13px">⚠️ È il saldo dell\'ordine: ' + esc(testoSaldoDichSub(r)) +
        '. Puoi registrarlo lo stesso (ti chiede conferma); la segreteria la raccoglie dalla commessa.</div>');
    }
    return esito;
  };
}

if (typeof salvaSalSubappalto === 'function') {
  const salvaSalSenzaDichiarazione = salvaSalSubappalto;
  // eslint-disable-next-line no-global-assign
  salvaSalSubappalto = async function(id) {
    if (numeroScrittoSubappalto(v('msal-perc')) === 100) {
      const c = commessaDichSub();
      // stato non ancora letto (finestra appena aperta): si legge ora
      if (c && !DICH_SUB.perCommessa[c.id] && (await verificaDichiarazioniSubappaltatoreDisponibili())) await leggiDichiarazioniSubCommessa(c.id);
      const r = saldoSenzaDichSub(id);
      if (r && !confirm('⚠️ ' + testoSaldoDichSub(r) + ' (' + (r.subappaltatore || '') + ').\nÈ il saldo dell\'ordine. Pagare lo stesso?')) return;
    }
    return salvaSalSenzaDichiarazione.apply(this, arguments);
  };
}

// ── Ingegnere: pagina «📜 Certificati» ──────────────────────────────────
async function leggiDichiarazioniSubDaFare() {
  const { data, error } = await db.rpc('dichiarazioni_subappaltatore_da_fare');
  if (error) { console.warn('Dichiarazioni dei subappaltatori:', error.message); return null; }
  return Array.isArray(data) ? data : [];
}

async function caricaDichiarazioniSubIngegnere() {
  let box = ge('ing-dich-sub');
  if (!box) {
    const prima = ge('ing-dichiarazioni');
    if (!prima) return;
    prima.insertAdjacentHTML('afterend', '<div id="ing-dich-sub"></div>');
    box = ge('ing-dich-sub');
  }
  box.innerHTML = '';
  if (ROLE !== 'ingegnere' || !(await verificaDichiarazioniSubappaltatoreDisponibili())) return;
  const elenco = await leggiDichiarazioniSubDaFare();
  if (!elenco) return;
  const daControllare = elenco.filter(function(r) { return r.stato === 'caricata'; });
  const righe = daControllare.map(function(r) {
    return '<div style="padding:8px 0;border-top:0.5px solid var(--bo)" data-ing-dich-sub="' + esc(r.dichiarazione_id) + '">' +
      '<div style="font-size:13px"><b>' + esc(r.subappaltatore || '') + '</b> · commessa ' + esc(r.codice || '') + (r.cliente ? ' · ' + esc(r.cliente) : '') + '</div>' +
      '<div style="font-size:11px;color:var(--m)">' + esc(r.nome_file || '') + ' · caricata ' + (r.caricata_da_nome ? 'da ' + esc(r.caricata_da_nome) + ' ' : '') + 'il ' + esc(dataDichSub(r.caricata_il)) +
        ' · lavori: ' + esc((r.ordini || []).map(function(o) { return o.codice; }).join(', ')) + '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
        (r.storage_path ? '<button type="button" class="btn sm" data-path="' + esc(r.storage_path) + '" onclick="scaricaDocumentoCommessa(this.dataset.path)">📄 Apri</button>' : '') +
        '<button type="button" class="btn sm p" data-id="' + esc(r.dichiarazione_id) + '" onclick="approvaDichSub(this.dataset.id)">✓ Controllata</button>' +
        '<button type="button" class="btn sm" data-id="' + esc(r.dichiarazione_id) + '" onclick="daRifareDichSub(this.dataset.id)">↩️ Da rifare</button>' +
      '</div></div>';
  });
  box.innerHTML = '<div class="card" style="margin-bottom:14px"><div style="font-size:14px;font-weight:700">📝 Dichiarazioni dei subappaltatori da controllare</div>' +
    '<div style="font-size:12px;color:var(--m);margin-top:2px">Firmate dai subappaltatori e caricate dalla segreteria: aprile, controlla firma, timbro e lavori, poi <b>✓ Controllata</b> o <b>↩️ Da rifare</b> con il motivo.</div>' +
    (righe.length ? (typeof listaCorta === 'function' ? listaCorta(righe, 5) : righe.join('')) : '<div style="font-size:13px;margin-top:8px">✅ Nessuna dichiarazione da controllare.</div>') + '</div>';
}

if (typeof loadCertificatiIngegnere === 'function') {
  const loadCertificatiIngegnereSenzaDichSub = loadCertificatiIngegnere;
  // eslint-disable-next-line no-global-assign
  loadCertificatiIngegnere = async function() {
    const esito = await loadCertificatiIngegnereSenzaDichSub.apply(this, arguments);
    caricaDichiarazioniSubIngegnere().catch(function(e) { console.warn('Dichiarazioni dei subappaltatori:', e); });
    return esito;
  };
}

// ── Segreteria: elenco delle mancanti (da Cosa tocca a me) ───────────────
async function apriElencoDichiarazioniSub() {
  const elenco = await leggiDichiarazioniSubDaFare();
  if (!elenco) { toast('Elenco non letto', 'err'); return; }
  const daFare = elenco.filter(function(r) { return r.stato === 'mancante' || r.stato === 'da_rifare'; });
  let el = ge('m-dich-sub');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-dich-sub';
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:560px"><button class="x" onclick="closeM(\'m-dich-sub\')">×</button>' +
    '<h3>📝 Dichiarazione del subappaltatore mancante</h3>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Commesse in fine lavori (o con un ordine saldato): apri la commessa, scarica il modello, mandalo al subappaltatore e carica la firmata.</div>' +
    (daFare.length ? daFare.map(function(r) {
      return '<div style="padding:8px 0;border-top:0.5px solid var(--bo);font-size:13px"><b>' + esc(r.subappaltatore || '') + '</b> · commessa ' + esc(r.codice || '') +
        (r.cliente ? ' · ' + esc(r.cliente) : '') +
        (r.stato === 'da_rifare' ? '<div style="font-size:12px;color:var(--a)">↩️ Da rifare: ' + esc(r.da_rifare_motivo || '') + '</div>' : '<div style="font-size:12px;color:var(--a)">⚠️ Mancante</div>') +
        '<button type="button" class="btn sm" style="margin-top:4px" data-id="' + esc(r.commessa_id) + '" onclick="closeM(\'m-dich-sub\');openCommessaDetail(this.dataset.id)">📁 Apri la commessa</button></div>';
    }).join('') : '<div class="empty" style="font-size:12px">✅ Nessuna dichiarazione mancante.</div>') + '</div>';
  openM('m-dich-sub');
}

// ── Fonti di «Cosa tocca a me» ───────────────────────────────────────────
if (typeof registraFonteToccaAMe === 'function') {
  registraFonteToccaAMe({
    id: 'dichiarazioni-subappaltatore', ruoli: ['segreteria'], icona: '📝', priorita: 40,
    titolo: 'Dichiarazione del subappaltatore mancante',
    vai: function() { apriElencoDichiarazioniSub(); },
    conta: async function(giro) {
      if (!(await verificaDichiarazioniSubappaltatoreDisponibili())) return null;
      const l = giro && giro.memo ? await giro.memo('dichiarazioni-subappaltatore', leggiDichiarazioniSubDaFare) : await leggiDichiarazioniSubDaFare();
      if (!l) return null;
      return l.filter(function(r) { return r.stato === 'mancante' || r.stato === 'da_rifare'; }).length;
    }
  });
  registraFonteToccaAMe({
    id: 'dichiarazioni-subappaltatore-controllo', ruoli: ['ingegnere'], icona: '📝', priorita: 40,
    titolo: 'Dichiarazioni dei subappaltatori da controllare',
    vai: function() { gotoPage('certificati-ingegnere'); },
    conta: async function(giro) {
      if (!(await verificaDichiarazioniSubappaltatoreDisponibili())) return null;
      const l = giro && giro.memo ? await giro.memo('dichiarazioni-subappaltatore', leggiDichiarazioniSubDaFare) : await leggiDichiarazioniSubDaFare();
      if (!l) return null;
      return l.filter(function(r) { return r.stato === 'caricata'; }).length;
    }
  });
}
