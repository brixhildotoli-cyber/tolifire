// =====================================================================
// F21.4 — FASCICOLO DELLA SEDE E REGISTRO PRESIDI (sql/348).
// A commessa CHIUSA, nella scheda della commessa («Commessa e documenti»,
// dopo le dichiarazioni) il riquadro #cmd-fascicolo per segreteria e
// titolare (anche l'informatico):
//   - elenco dei file della cartella Chiusura (dichiarazioni, DiCo,
//     verbale, allegati) con la spunta; le dichiarazioni dei subappaltatori
//     (documenti interni, F21.3) partono senza spunta;
//   - «📤 Pubblica nel fascicolo del cliente»: il sito copia ogni file
//     spuntato da commesse-documenti a documenti-clienti (scarica e carica,
//     percorso dato dal database), poi pubblica_documento_finale lo registra
//     in documenti_cliente (visibile al cliente, con sede e commessa): lo vede
//     il portale del cliente e la scheda cliente > Documenti, e NON si può
//     più cancellare (trigger del database, per tutti i ruoli). Un secondo
//     clic non duplica niente;
//   - nello stesso clic registra_porte_posate_presidi mette nel registro
//     presidi della sede le porte posate (posizioni P-xx della lavorazione
//     porte_rei con la checklist di posa completa) con matricola, data e
//     controllo semestrale, e manda al rappresentante l'avviso «Proponi il
//     contratto di manutenzione» (Cosa tocca a me e 🔔).
// Decisione E1 di Toli: i documenti finali si consegnano dopo il saldo, salvo
// accordo diverso del titolare. Regola di Erika: NESSUN blocco, solo avviso
// giallo e conferma «Pubblicare lo stesso?». Il giro di controllo e firma
// (F21.5) viene dopo.
// Senza sql/348 (fascicolo_sede_attivo assente, 404) il sito resta identico.
// =====================================================================

const FASCICOLO = { attivo: null, inVerifica: null, dati: null, commessaId: null, inCorso: false };
const RUOLI_FASCICOLO_SEDE = ['titolare', 'segreteria'];
const TIPO_AVVISO_CONTRATTO_PORTE = 'contratto_porte_posate';

async function verificaFascicoloSedeDisponibile() {
  if (FASCICOLO.attivo !== null) return FASCICOLO.attivo;
  if (!FASCICOLO.inVerifica) FASCICOLO.inVerifica = verificaFascicoloUnaVolta().finally(() => { FASCICOLO.inVerifica = null; });
  return FASCICOLO.inVerifica;
}

async function verificaFascicoloUnaVolta() {
  try {
    const { data, error } = await db.rpc('fascicolo_sede_attivo');
    if (!error) FASCICOLO.attivo = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883' || /fascicolo_sede_attivo/.test(error.message || '')) FASCICOLO.attivo = false;   // sql/348 non c'è
    else return false;
  } catch (e) { return false; }
  return FASCICOLO.attivo;
}

function dataFascicolo(t) {
  return t ? new Date(t).toLocaleDateString('it-IT') : '';
}

// Dichiarazione del subappaltatore (F21.3): documento interno, non spuntato.
function documentoInternoFascicolo(d) {
  const prefisso = typeof PREFISSO_FILE_DICH_SUB !== 'undefined' ? PREFISSO_FILE_DICH_SUB : 'Dichiarazione_subappaltatore_';
  return String(d.nome_file || '').indexOf(prefisso) === 0;
}

// ── Riquadro nella scheda della commessa (chiamato da js/26) ─────────────
async function caricaFascicoloSedeCommessa(commessa) {
  const box = ge('cmd-fascicolo');
  if (!box) return;
  box.innerHTML = '';
  FASCICOLO.dati = null;
  FASCICOLO.commessaId = null;
  if (!commessa || commessa.stato !== 'chiusa' || !RUOLI_FASCICOLO_SEDE.includes(ROLE)) return;
  if (!(await verificaFascicoloSedeDisponibile())) return;
  const { data, error } = await db.rpc('fascicolo_sede_commessa', { p_commessa_id: commessa.id });
  if (typeof commessaApertaId !== 'undefined' && commessaApertaId && commessaApertaId !== commessa.id) return;
  if (error) { console.warn('Fascicolo della sede:', error.message); return; }
  FASCICOLO.dati = data;
  FASCICOLO.commessaId = commessa.id;
  box.innerHTML = htmlFascicoloSede(data);
}

function testoSaldoFascicolo(saldo) {
  if (saldo === 'da_incassare') return 'Il saldo (fattura finale) non risulta ancora incassato';
  if (saldo === 'senza_fattura_finale') return 'Non c\'è ancora la fattura finale della commessa';
  return '';
}

function htmlPorteFascicolo(p, avviso, codice) {
  if (!p || !Number(p.totale)) {
    return '<div style="font-size:12px;color:var(--m);margin-top:8px">🚪 Nessuna porta tagliafuoco nel rilievo di questa commessa: niente da aggiungere al registro presidi.</div>';
  }
  const righe = [];
  righe.push('🚪 Porte posate: <b>' + esc(p.posate) + '</b>' + (Number(p.nel_registro) ? ' · già nel registro presidi della sede: ' + esc(p.nel_registro) : '') +
    (Number(p.da_registrare) ? ' · da aggiungere: <b>' + esc(p.da_registrare) + '</b>' : ''));
  if (Number(p.non_posate)) righe.push('<span style="color:var(--a)">⚠️ ' + esc(p.non_posate) + ' con la checklist di posa non completa: non entrano nel registro.</span>');
  if (Number(p.doppioni)) righe.push('<span style="color:var(--a)">⚠️ ' + esc(p.doppioni) + ' con una matricola già presente nel registro della sede: non si aggiungono di nuovo.</span>');
  if (Number(p.matricole_da_completare)) righe.push('<span style="color:var(--a)">⚠️ ' + esc(p.matricole_da_completare) + ' senza matricola nella riga d\'ordine: entrano come «' + esc(codice || '') + ' P-xx», da completare nel registro presidi.</span>');
  if (avviso) righe.push('📣 Avviso «Proponi il contratto di manutenzione» a ' + esc(avviso.destinatario_nome || 'rappresentante') + (avviso.stato === 'aperto' ? ' (aperto)' : ' (' + esc(avviso.stato) + ')'));
  return '<div style="font-size:12px;margin-top:8px;padding-top:6px;border-top:0.5px solid var(--bo)">' + righe.join('<br>') + '</div>';
}

function htmlFascicoloSede(d) {
  const c = d.commessa || {};
  const documenti = Array.isArray(d.documenti) ? d.documenti : [];
  const daPubblicare = documenti.filter(function(x) { return !x.pubblicato; });
  const porteDaFare = d.porte && Number(d.porte.da_registrare) > 0;
  const saldo = testoSaldoFascicolo(d.saldo);
  const righe = documenti.map(function(x) {
    if (x.pubblicato) {
      return '<div style="font-size:12px;padding:5px 0;border-top:0.5px solid var(--bo)">🔒 ' + esc(x.nome_file) +
        ' · <span style="color:var(--g)">inviato al cliente il ' + esc(dataFascicolo(x.pubblicato.il)) + (x.pubblicato.da_nome ? ' da ' + esc(x.pubblicato.da_nome) : '') + '</span></div>';
    }
    const interno = documentoInternoFascicolo(x);
    return '<label style="display:flex;gap:8px;align-items:flex-start;font-size:12px;padding:5px 0;border-top:0.5px solid var(--bo);cursor:pointer">' +
      '<input type="checkbox" data-fascicolo-doc="' + esc(x.id) + '"' + (interno ? '' : ' checked') + '>' +
      '<span>📄 ' + esc(x.nome_file) + ' · ' + esc(dataFascicolo(x.caricato_il)) +
      (interno ? ' <span style="color:var(--m)">(dichiarazione del subappaltatore: documento interno, spunta solo se va al cliente)</span>' : '') + '</span></label>';
  });
  return '<div class="card" style="margin-top:8px">' +
    '<div style="font-size:14px;font-weight:700">📤 Fascicolo della sede del cliente</div>' +
    '<div style="font-size:12px;color:var(--m);margin-top:2px">' + esc(c.cliente || '') + (c.sede ? ' · sede ' + esc(c.sede) : '') +
      '. I documenti pubblicati compaiono nel portale del cliente e nella sua scheda (Documenti) e <b>non si possono più cancellare</b>.</div>' +
    (saldo && daPubblicare.length ? '<div class="al2 w" style="font-size:12px;margin:8px 0 0">⚠️ ' + esc(saldo) +
      ': i documenti finali si consegnano dopo il saldo, salvo accordo diverso deciso dal titolare.</div>' : '') +
    (documenti.length ? '<div style="margin-top:6px">' + righe.join('') + '</div>'
      : '<div style="font-size:12px;color:var(--a);margin-top:8px">⚠️ Nessun documento nella cartella Chiusura: carica prima la dichiarazione e gli allegati.</div>') +
    (!c.sede_id && d.porte && Number(d.porte.totale) ? '<div class="al2 w" style="font-size:12px;margin:8px 0 0">⚠️ Commessa senza sede: le porte vanno nel registro del cliente senza sede.</div>' : '') +
    htmlPorteFascicolo(d.porte, d.avviso_contratto, c.codice) +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">' +
      (daPubblicare.length || porteDaFare
        ? '<button type="button" class="btn sm p" id="cmd-fascicolo-pubblica" onclick="pubblicaFascicoloSede()">📤 Pubblica nel fascicolo del cliente</button>'
        : '<div style="font-size:12px;color:var(--g)">✅ Tutto pubblicato nel fascicolo della sede.</div>') +
    '</div></div>';
}

// ── Pubblicazione (un clic) ─────────────────────────────────────────────
function errorePresenteFascicolo(error) {
  const m = String((error && (error.message || error.error || error.statusCode)) || '');
  return /exist|duplicate|409/i.test(m) || (error && String(error.statusCode) === '409');
}

async function copiaFileNelFascicolo(x) {
  const giu = await db.storage.from('commesse-documenti').download(x.storage_path);
  if (giu.error || !giu.data) return 'file non letto dalla cartella della commessa' + (giu.error && giu.error.message ? ' (' + giu.error.message + ')' : '');
  const su = await db.storage.from('documenti-clienti').upload(x.percorso_fascicolo, giu.data, {
    contentType: x.tipo_mime || giu.data.type || 'application/octet-stream', upsert: false
  });
  if (su.error && !errorePresenteFascicolo(su.error)) return 'file non copiato nel fascicolo (' + (su.error.message || 'errore') + ')';
  return null;
}

async function pubblicaFascicoloSede() {
  const d = FASCICOLO.dati;
  const commessaId = FASCICOLO.commessaId;
  if (!d || !commessaId || FASCICOLO.inCorso) return;
  const scelti = Array.from(document.querySelectorAll('#cmd-fascicolo input[data-fascicolo-doc]:checked')).map(function(el) { return el.dataset.fascicoloDoc; });
  const documenti = (d.documenti || []).filter(function(x) { return !x.pubblicato && scelti.includes(x.id); });
  const porte = d.porte && Number(d.porte.da_registrare) > 0;
  if (!documenti.length && !porte) { toast('Spunta almeno un documento da pubblicare', 'err'); return; }
  const saldo = testoSaldoFascicolo(d.saldo);
  if (documenti.length && saldo && !confirm(saldo + '.\nI documenti finali si consegnano al cliente dopo il saldo, salvo accordo diverso deciso dal titolare.\n\nPubblicare lo stesso?')) return;
  if (documenti.length && !confirm(documenti.length === 1
      ? 'Pubblicare il documento nel fascicolo del cliente?\nLo vedrà nel portale e non si potrà più cancellare.'
      : 'Pubblicare i ' + documenti.length + ' documenti nel fascicolo del cliente?\nLi vedrà nel portale e non si potranno più cancellare.')) return;

  FASCICOLO.inCorso = true;
  const bottone = ge('cmd-fascicolo-pubblica');
  if (bottone) { bottone.disabled = true; bottone.textContent = '⏳ Pubblicazione...'; }
  const errori = [];
  let pubblicati = 0;
  try {
    for (const x of documenti) {
      const copia = await copiaFileNelFascicolo(x);
      if (copia) { errori.push(x.nome_file + ': ' + copia); continue; }
      const { error } = await db.rpc('pubblica_documento_finale', { p_commessa_id: commessaId, p_documento_id: x.id });
      if (error) errori.push(x.nome_file + ': ' + error.message);
      else pubblicati++;
    }
    let porteMsg = '';
    if (d.porte && Number(d.porte.totale) > 0) {
      const { data, error } = await db.rpc('registra_porte_posate_presidi', { p_commessa_id: commessaId });
      if (error) errori.push('registro presidi: ' + error.message);
      else if (data && Number(data.aggiunte)) porteMsg = ', ' + data.aggiunte + (Number(data.aggiunte) === 1 ? ' porta aggiunta' : ' porte aggiunte') + ' al registro presidi (avviso al rappresentante)';
    }
    if (errori.length) toast('⚠️ ' + errori.join(' · '), 'err');
    else toast('✅ ' + (pubblicati ? pubblicati + (pubblicati === 1 ? ' documento pubblicato' : ' documenti pubblicati') : 'Documenti già pubblicati') + porteMsg, 'ok');
  } finally {
    FASCICOLO.inCorso = false;
  }
  if (typeof commessaApertaId === 'undefined' || !commessaApertaId || commessaApertaId === commessaId) {
    await caricaFascicoloSedeCommessa({ id: commessaId, stato: 'chiusa' });
  }
}

// ── Avviso al rappresentante: «Proponi il contratto di manutenzione» ──────
if (typeof TIPI_AVVISO !== 'undefined' && TIPI_AVVISO && !TIPI_AVVISO[TIPO_AVVISO_CONTRATTO_PORTE]) {
  TIPI_AVVISO[TIPO_AVVISO_CONTRATTO_PORTE] = { icona: '🚪', nome: 'Proponi il contratto di manutenzione' };
}

if (typeof registraFonteToccaAMe === 'function') {
  registraFonteToccaAMe({
    id: 'contratto-porte-posate', ruoli: ['rappresentante'], icona: '🚪', priorita: 45,
    titolo: 'Proponi il contratto di manutenzione',
    vai: function() { if (typeof apriAvvisi === 'function') apriAvvisi(); },
    conta: async function() {
      if (!(await verificaFascicoloSedeDisponibile())) return null;
      if (typeof leggiMieiAvvisi !== 'function') return null;
      const avvisi = await leggiMieiAvvisi();
      if (!avvisi) return null;
      return avvisi.filter(function(a) { return a.tipo === TIPO_AVVISO_CONTRATTO_PORTE; }).length;
    }
  });
}
