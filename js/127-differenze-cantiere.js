// ── F20.8 Segnalazione differenze dal cantiere (sql/176) ────────────────
// Scelte di Erika del 01/12:
//   - Segnalano la squadra del giorno della commessa (oggi o ieri, dal
//     telefono: «📐 Differenza» sotto ogni posizione di «📍 Posizioni da
//     posare» e nel giorno di cantiere, js/33) e il capo tecnico (anche
//     dall'ufficio: riquadro «📐 Differenze dal cantiere» nella scheda
//     «🏗️ Cantiere» della commessa, #cmd-differenze-cantiere di js/32, e
//     sotto ogni posizione di js/122). FOTO e MOTIVO obbligatori: la foto va
//     nella cartella «cantiere» dei documenti della commessa (come le foto di
//     posa di js/125, rimpicciolita con ridimensionaFotoGiornale di js/35).
//   - Misura fuori tolleranza o supporto non adatto: SOLO AVVISO, nessun
//     blocco. La posizione resta libera, compare «⚠️ differenza da decidere».
//   - Misura, quantità, errore del rilievo → Acquisti (commerciale) decide
//     (anche l'ingegnere se cambia classe o sistema); supporto non compatibile
//     → avviso URGENTE all'ingegnere; dopo 4 ore lavorative senza decisione
//     avviso anche al titolare (lo fa il database a ogni lettura).
//   - Lavoro extra: passa da registra_lavoro_extra (js/36, sql/38): si vede
//     anche tra i «➕ Lavori extra» con l'origine; NON si segna eseguito
//     finché la variante non è accettata.
//   - Chi paga dalla causale (rilievo TOLI = costo interno; misura o cambio
//     del cliente = variante a carico del cliente).
//   - Impedimento → bottone «🛑 Fermo» di js/100 (niente doppioni).
//   - Errore di posa → la checklist di posa della posizione torna «da fare»
//     (js/125), rifacimento a costo interno, si chiude con la foto «dopo».
// Senza rete: niente coda (serve caricare la foto, come la checklist di posa).
// Senza sql/176 (differenze_cantiere_attive) non compare niente.

const DIFF = { attiva: null, aperta: null, giorno: null, scelta: null, elenco: null, perLavoroExtra: {}, dopo: null };
const RUOLI_DIFFERENZE = ['titolare', 'segreteria', 'capo_tecnico', 'commerciale', 'ingegnere', 'rappresentante', 'tecnico'];
const RUOLI_DIFFERENZE_COMMESSA = ['titolare', 'segreteria', 'capo_tecnico', 'commerciale', 'rappresentante'];
const RUOLI_DIFFERENZE_DA_DECIDERE = ['titolare', 'capo_tecnico', 'commerciale', 'ingegnere', 'rappresentante'];
const TIPI_DIFFERENZA = {
  misura: { icona: '📏', nome: 'Misura diversa dal rilievo', posizione: true },
  quantita: { icona: '🔢', nome: 'Quantità in più o in meno' },
  extra: { icona: '➕', nome: 'Lavoro extra chiesto dal cliente' },
  errore_rilievo: { icona: '📐', nome: 'Errore del rilievo' },
  supporto: { icona: '🧱', nome: 'Supporto non compatibile con la certificazione', posizione: true },
  errore_posa: { icona: '🔧', nome: 'Errore di posa (da rifare)', posizione: true }
};
const CAUSALI_DIFFERENZA = {
  rilievo_toli: 'Errore del nostro rilievo (paga TOLI)',
  misura_cliente: 'Misura data dal cliente (variante a carico del cliente)',
  richiesta_cliente: 'Il cliente ha chiesto il cambio (a carico del cliente)',
  condizioni_cantiere: 'Cantiere diverso dal previsto (si decide)',
  errore_posa: 'Errore di posa (paga TOLI)'
};
const CAUSALI_PER_TIPO = {
  misura: ['misura_cliente', 'rilievo_toli', 'richiesta_cliente', 'condizioni_cantiere'],
  quantita: ['condizioni_cantiere', 'rilievo_toli', 'misura_cliente', 'richiesta_cliente'],
  extra: ['richiesta_cliente', 'misura_cliente', 'condizioni_cantiere'],
  errore_rilievo: ['rilievo_toli', 'misura_cliente', 'richiesta_cliente', 'condizioni_cantiere'],
  supporto: ['condizioni_cantiere', 'rilievo_toli', 'misura_cliente', 'richiesta_cliente'],
  errore_posa: ['errore_posa']
};
const STATI_DIFFERENZA = {
  registrata: { testo: 'Registrata (entro tolleranza)', classe: 'bgray' },
  da_decidere: { testo: '⚠️ Da decidere', classe: 'bwarn' },
  in_variante: { testo: '🧾 In variante', classe: 'bblue' },
  decisa: { testo: '✅ Decisa', classe: 'bok' },
  eseguita: { testo: '✔️ Fatta', classe: 'bok' },
  annullata: { testo: 'Annullata', classe: 'bgray' }
};
const DECISIONI_DIFFERENZA = {
  si_procede: 'Si procede così',
  a_misura: 'A misura: quantità reale nel SAL e in fattura',
  a_corpo: 'A corpo: prezzo invariato',
  variante_cliente: 'Variante a carico del cliente',
  costo_interno: 'Costo interno TOLI (rifacimento o consuntivo)',
  non_si_posa: 'Non si posa: serve un altro sistema o prodotto'
};
const DECISIONI_PER_TIPO = {
  misura: ['si_procede', 'variante_cliente', 'costo_interno', 'non_si_posa'],
  quantita: ['a_misura', 'a_corpo', 'variante_cliente', 'costo_interno'],
  errore_rilievo: ['costo_interno', 'variante_cliente', 'si_procede'],
  supporto: ['non_si_posa', 'si_procede', 'variante_cliente']
};
const CHI_PAGA_DIFFERENZA = { toli: 'TOLI (costo interno)', cliente: 'il cliente (variante)', da_decidere: 'da decidere', nessuno: 'nessuno' };

async function verificaDifferenzeDisponibili() {
  if (DIFF.attiva !== null) return DIFF.attiva;
  if (typeof ROLE === 'undefined' || !ROLE) return false;   // prima dell'accesso non si decide
  if (!RUOLI_DIFFERENZE.includes(ROLE)) { DIFF.attiva = false; return false; }
  try {
    const { data, error } = await db.rpc('differenze_cantiere_attive');
    if (!error) DIFF.attiva = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883') DIFF.attiva = false;   // sql/176 non c'è
    else { console.warn('Differenze dal cantiere:', error.message); return false; }   // errore passeggero: si riprova
  } catch (e) { return false; }
  return DIFF.attiva;
}

if (typeof TIPI_AVVISO !== 'undefined' && TIPI_AVVISO) {
  [['differenza_cantiere', '📐', 'Differenza dal cantiere da decidere'], ['differenza_supporto', '🧱', 'Supporto non compatibile (urgente)'],
   ['differenza_scaduta', '⏰', 'Differenza non decisa entro 4 ore'], ['differenza_extra', '➕', 'Lavoro extra dal cantiere'],
   ['differenza_da_registrare', '➕', 'Lavoro extra da mandare in variante'], ['differenza_decisa', '✅', 'Differenza dal cantiere decisa']].forEach(function(t) {
    if (!TIPI_AVVISO[t[0]]) TIPI_AVVISO[t[0]] = { icona: t[1], nome: t[2] };
  });
}
if (typeof registraAzioneRapidaAvviso === 'function') {
  ['differenza_cantiere', 'differenza_supporto', 'differenza_scaduta', 'differenza_extra', 'differenza_da_registrare'].forEach(function(tipo) {
    registraAzioneRapidaAvviso(tipo, {
      etichetta: '📐 Differenze dal cantiere',
      puo: function() { return DIFF.attiva === true && RUOLI_DIFFERENZE_DA_DECIDERE.includes(ROLE); },
      fai: function() { closeM('m-avvisi'); return apriDifferenzeDaDecidere(); }
    });
  });
}

// ── Piccoli aiuti ─────────────────────────────────────────────────────
function numeroDiff(n) {
  const x = Number(n);
  return n === null || n === undefined || n === '' || !isFinite(x) ? '' : x.toLocaleString('it-IT', { maximumFractionDigits: 2 });
}
function quandoDiff(ts) {
  return ts ? new Date(ts).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
}
function testoDifferenza(d) {
  switch (d.tipo) {
    case 'misura':
      return 'Trovato ' + (numeroDiff(d.larghezza_reale) || '?') + ' × ' + (numeroDiff(d.altezza_reale) || '?') + ' cm' +
        (d.misura_prevista ? ', rilievo ' + String(d.misura_prevista) : '') + (d.scarto_cm !== null && d.scarto_cm !== undefined ? ' (' + numeroDiff(d.scarto_cm) + ' cm)' : '') +
        (d.cambia_classe ? ' · cambia classe o sistema' : '');
    case 'quantita':
      return 'Trovate ' + numeroDiff(d.quantita_reale) + ' invece di ' + numeroDiff(d.quantita_prevista) +
        (d.scarto_perc !== null && d.scarto_perc !== undefined ? ' (' + (Number(d.scarto_perc) > 0 ? '+' : '') + numeroDiff(d.scarto_perc) + '%)' : '') +
        (d.cambia_classe ? ' · cambia classe o sistema' : '');
    case 'extra':
      return String(d.descrizione_extra || '');
    default:
      return '';
  }
}
function differenzaAperta(d) {
  return d.stato === 'da_decidere' || d.stato === 'in_variante' || (d.stato === 'decisa' && d.tipo === 'errore_posa');
}
function puoDecidereDifferenza(d) {
  if (d.stato !== 'da_decidere') return false;
  if (['misura', 'quantita', 'errore_rilievo'].includes(d.tipo)) return ['commerciale', 'ingegnere', 'titolare'].includes(ROLE);
  if (d.tipo === 'supporto') return ['ingegnere', 'titolare'].includes(ROLE);
  return false;
}

// ── Disegno di una differenza ─────────────────────────────────────────
function htmlDifferenza(d, puoSegnalare, conCommessa) {
  const t = TIPI_DIFFERENZA[d.tipo] || { icona: '📐', nome: d.tipo };
  const st = STATI_DIFFERENZA[d.stato] || { testo: d.stato, classe: 'bgray' };
  const righe = [];
  const dett = testoDifferenza(d);
  if (dett) righe.push('<div style="font-size:13px">' + esc(dett) + '</div>');
  righe.push('<div style="font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere">' + esc(d.motivo || '') + '</div>');
  righe.push('<div style="font-size:12px;color:var(--m)">Perché: ' + esc(CAUSALI_DIFFERENZA[d.causale] || d.causale || '') +
    ' · chi paga: <b>' + esc(CHI_PAGA_DIFFERENZA[d.chi_paga] || d.chi_paga || '') + '</b></div>');
  if (d.stato === 'da_decidere' && d.scadenza_decisione) {
    righe.push(d.scaduta
      ? '<div style="font-size:12px;color:var(--r);font-weight:600">⏰ Oltre le 4 ore lavorative: avvisato il titolare</div>'
      : '<div style="font-size:12px;color:var(--a)">⏰ Da decidere entro ' + esc(quandoDiff(d.scadenza_decisione)) + (d.tipo === 'supporto' ? ' (ingegnere)' : ' (Acquisti)') + '</div>');
  }
  if (d.stato === 'da_decidere' && d.tipo === 'extra') righe.push('<div style="font-size:12px;color:var(--a)">Il capo tecnico lo manda in variante ad Acquisti</div>');
  if (d.tipo === 'extra' && d.stato === 'in_variante') {
    righe.push(d.lavoro_extra_stato === 'accettato'
      ? '<div class="lex-via">✅ Variante accettata dal cliente: si può eseguire</div>'
      : '<div class="lex-stop">⛔ Non eseguire: aspetta la variante accettata dal cliente' + (d.lavoro_extra_numero ? ' (lavoro extra n. ' + esc(d.lavoro_extra_numero) + ')' : '') + '</div>');
  }
  if (d.decisione) {
    righe.push('<div style="font-size:12px">🧭 <b>' + esc(DECISIONI_DIFFERENZA[d.decisione] || d.decisione) + '</b>' + (d.decisione_nota ? ': ' + esc(d.decisione_nota) : '') +
      (d.decisa_da_nome ? ' <span style="color:var(--m)">(' + esc(d.decisa_da_nome) + ', ' + esc(quandoDiff(d.decisa_il)) + ')</span>' : '') + '</div>');
  }
  if (d.stato === 'decisa' && d.tipo === 'errore_posa') righe.push('<div style="font-size:12px;color:var(--a)">🔧 Rifai la posa: la checklist della posizione è tornata da fare; poi carica la foto «dopo»</div>');
  if (d.stato === 'annullata' && d.annullata_motivo) righe.push('<div style="font-size:12px;color:var(--m)">Annullata: ' + esc(d.annullata_motivo) + '</div>');
  const foto = ['<button type="button" class="btn sm" data-path="' + esc(d.foto_path) + '" onclick="apriFotoDifferenza(this.dataset.path)">📷 Foto' + (d.foto_dopo_path ? ' prima' : '') + '</button>'];
  if (d.foto_dopo_path) foto.push('<button type="button" class="btn sm" data-path="' + esc(d.foto_dopo_path) + '" onclick="apriFotoDifferenza(this.dataset.path)">📷 Foto dopo</button>');

  const id = ' data-id="' + esc(d.id) + '"';
  const azioni = [];
  if (puoDecidereDifferenza(d)) azioni.push('<button type="button" class="btn sm p"' + id + ' onclick="apriDecidiDifferenza(this.dataset.id)">🧭 Decidi</button>');
  if (d.tipo === 'extra' && d.stato === 'da_decidere' && ['capo_tecnico', 'titolare'].includes(ROLE)) {
    azioni.push('<button type="button" class="btn sm p"' + id + ' onclick="mandaDifferenzaInVariante(this)">🧾 Manda in variante ad Acquisti</button>');
  }
  const puoFare = puoSegnalare || ROLE === 'titolare';
  if (d.tipo === 'extra' && d.stato === 'in_variante' && d.lavoro_extra_stato === 'accettato' && puoFare) {
    azioni.push('<button type="button" class="btn sm p"' + id + ' onclick="segnaDifferenzaEseguita(this)">✔️ Segna eseguito</button>');
  }
  if (d.stato === 'decisa' && d.tipo !== 'errore_posa' && d.tipo !== 'extra' && puoFare) {
    azioni.push('<button type="button" class="btn sm"' + id + ' onclick="segnaDifferenzaEseguita(this)">✔️ Fatto</button>');
  }
  if (d.stato === 'decisa' && d.tipo === 'errore_posa' && puoSegnalare) {
    azioni.push('<button type="button" class="btn sm p"' + id + ' data-commessa="' + esc(d.commessa_id) + '" data-codice="' + esc(d.posizione_codice || '') + '" onclick="scegliFotoDopoDifferenza(this)">📷 Foto dopo il rifacimento</button>');
  }
  if (['capo_tecnico', 'titolare'].includes(ROLE) && !['eseguita', 'annullata'].includes(d.stato) &&
      (d.stato !== 'in_variante' || ['annullato', 'rifiutato'].includes(d.lavoro_extra_stato))) {
    azioni.push('<button type="button" class="btn sm" style="color:var(--r)"' + id + ' onclick="apriAnnullaDifferenza(this.dataset.id)">Annulla</button>');
  }
  if (conCommessa && typeof canAccessPage === 'function' && canAccessPage('commessa-detail')) {
    azioni.push('<button type="button" class="btn sm" data-commessa="' + esc(d.commessa_id) + '" onclick="closeM(\'m-differenze-da-decidere\'); openCommessaDetail(this.dataset.commessa)">Apri commessa</button>');
  }
  return '<div data-differenza="' + esc(d.id) + '" style="padding:8px 0;border-top:0.5px solid var(--bo)' + (d.stato === 'annullata' ? ';opacity:.65' : '') + '">' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-weight:700">' +
      (conCommessa ? esc(d.commessa_codice || '') + (d.cliente ? ' · ' + esc(d.cliente) : '') + ' · ' : '') +
      'n. ' + esc(d.numero) + ' ' + t.icona + ' ' + esc(t.nome) + (d.posizione_codice ? ' · ' + esc(d.posizione_codice) : '') +
      ' <span class="bx ' + st.classe + '">' + esc(st.testo) + '</span>' + (d.tipo === 'supporto' && d.stato === 'da_decidere' ? ' <span class="bx berr">🚨 urgente</span>' : '') + '</div>' +
    righe.join('') +
    '<div style="font-size:11px;color:var(--m)">Segnalata da ' + esc(d.segnalata_da_nome || '') + ' · ' + esc(quandoDiff(d.segnalata_il)) + '</div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">' + foto.concat(azioni).join('') + '</div>' +
    '</div>';
}

// Riquadro con l'elenco (scheda Cantiere della commessa o finestra del giorno)
function htmlElencoDifferenze(dati, compatto) {
  const tutte = dati.differenze || [];
  const aperte = tutte.filter(differenzaAperta);
  const altre = tutte.filter(function(d) { return !differenzaAperta(d); });
  const puo = dati.puo_segnalare === true;
  const bottone = puo ? '<button type="button" class="btn p cant-azione" onclick="apriSegnalaDifferenza(null)">📐 Segnala una differenza</button>' : '';
  return '<div style="font-size:15px;font-weight:700;margin-bottom:4px">📐 Differenze dal cantiere' + (aperte.length ? ' <span class="bx bwarn">' + aperte.length + ' aperte</span>' : '') + '</div>' +
    (compatto ? '' : '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Misure, quantità, supporti o lavori diversi da quelli del rilievo, con foto e motivo. Le posizioni restano libere: la decisione arriva da Acquisti o dall\'ingegnere entro 4 ore lavorative.</div>') +
    bottone +
    (aperte.length ? aperte.map(function(d) { return htmlDifferenza(d, puo, false); }).join('') : (compatto ? '' : '<div class="empty">Nessuna differenza aperta.</div>')) +
    (altre.length ? '<details style="margin-top:6px"><summary style="font-size:12px;cursor:pointer;color:var(--m)">Registrate, decise e chiuse (' + altre.length + ')</summary>' +
      altre.map(function(d) { return htmlDifferenza(d, puo, false); }).join('') + '</details>' : '');
}

// Bollini e bottone sotto ogni posizione (js/122: [data-posizione-cantiere])
function decoraPosizioniDifferenze(contenitore, dati) {
  const box = document.querySelector(contenitore);
  if (!box || !dati) return;
  box.querySelectorAll('[data-diff-bollino], [data-diff-posizione]').forEach(function(el) { el.remove(); });
  const puo = dati.puo_segnalare === true;
  const perCodice = {};
  (dati.differenze || []).forEach(function(d) { if (d.posizione_codice) (perCodice[d.posizione_codice] = perCodice[d.posizione_codice] || []).push(d); });
  box.querySelectorAll('[data-posizione-cantiere]').forEach(function(riga) {
    const codice = riga.getAttribute('data-posizione-cantiere');
    const elenco = perCodice[codice] || [];
    const testa = riga.firstElementChild;
    const daDecidere = elenco.filter(function(d) { return d.stato === 'da_decidere'; }).length;
    const nonPosare = elenco.some(function(d) { return d.stato === 'decisa' && d.decisione === 'non_si_posa'; });
    const daRifare = elenco.some(function(d) { return d.stato === 'decisa' && d.tipo === 'errore_posa'; });
    const bollini = [];
    if (daDecidere) bollini.push('<span class="bx bwarn" data-diff-bollino>⚠️ differenza da decidere</span>');
    if (nonPosare) bollini.push('<span class="bx berr" data-diff-bollino>⛔ deciso: non si posa così</span>');
    if (daRifare) bollini.push('<span class="bx bwarn" data-diff-bollino>🔧 da rifare (errore di posa)</span>');
    if (testa && bollini.length) testa.insertAdjacentHTML('beforeend', bollini.join(''));
    const pos = (dati.posizioni || []).find(function(p) { return p.codice === codice; });
    if (puo && pos) {
      riga.insertAdjacentHTML('beforeend', '<div data-diff-posizione style="margin-top:4px"><button type="button" class="btn sm" data-pos="' + esc(pos.id) + '" onclick="apriSegnalaDifferenza(this.dataset.pos)">📐 Differenza</button></div>');
    }
  });
}

function aggiornaMappaLavoriExtra(dati) {
  (dati.differenze || []).forEach(function(d) { if (d.lavoro_extra_id) DIFF.perLavoroExtra[d.lavoro_extra_id] = d; });
}

// Origine nel riquadro «➕ Lavori extra» (js/36)
function htmlOrigineLavoroExtra(r) {
  const d = r && DIFF.perLavoroExtra[r.id];
  if (!d) return '';
  return '<div style="font-size:12px;margin-top:2px">📐 Segnalato dal cantiere da ' + esc(d.segnalata_da_nome || '') + ' il ' + esc(quandoDiff(d.segnalata_il)) +
    ' (differenza n. ' + esc(d.numero) + (d.posizione_codice ? ', ' + esc(d.posizione_codice) : '') + ') ' +
    '<button type="button" class="btn sm" data-path="' + esc(d.foto_path) + '" onclick="apriFotoDifferenza(this.dataset.path)">📷 Foto</button></div>';
}

// ── Letture ───────────────────────────────────────────────────────────
async function caricaDifferenzeCommessa(commessa) {
  const box = ge('cmd-differenze-cantiere');
  if (!commessa || !RUOLI_DIFFERENZE_COMMESSA.includes(ROLE) || !(await verificaDifferenzeDisponibili())) { if (box) box.innerHTML = ''; return; }
  const { data, error } = await db.rpc('differenze_cantiere_commessa', { p_commessa_id: commessa.id });
  if (typeof commessaApertaId !== 'undefined' && commessaApertaId && commessaApertaId !== commessa.id) return;
  const qui = ge('cmd-differenze-cantiere');
  if (error) { if (qui) qui.innerHTML = '<div class="card cant-card"><div class="al2 e">Differenze dal cantiere non caricate: ' + esc(error.message) + '</div></div>'; return; }
  DIFF.aperta = { tipo: 'commessa', id: commessa.id, contenitore: '#cmd-posizioni-cantiere', elenco: '#cmd-differenze-cantiere', dati: data || {} };
  aggiornaMappaLavoriExtra(DIFF.aperta.dati);
  if (qui) qui.innerHTML = '<div class="card cant-card">' + htmlElencoDifferenze(DIFF.aperta.dati, false) + '</div>';
  decoraPosizioniDifferenze('#cmd-posizioni-cantiere', DIFF.aperta.dati);
  if (typeof lavoriExtraAperti !== 'undefined' && lavoriExtraAperti && lavoriExtraAperti.commessa && lavoriExtraAperti.commessa.id === commessa.id &&
      typeof disegnaLavoriExtraCommessa === 'function' && Object.keys(DIFF.perLavoroExtra).length) disegnaLavoriExtraCommessa();
}

async function caricaDifferenzeGiorno(giornoId, contenitore) {
  if (!giornoId || !(await verificaDifferenzeDisponibili())) return null;
  const { data, error } = await db.rpc('differenze_cantiere_giorno', { p_giorno_id: giornoId });
  if (error) { toast('Differenze dal cantiere non caricate: ' + error.message, 'err'); return null; }
  DIFF.aperta = { tipo: 'giorno', id: giornoId, contenitore: contenitore || null, elenco: contenitore ? contenitore + ' [data-diff-testa]' : null, dati: data || {} };
  const box = contenitore ? document.querySelector(contenitore) : null;
  if (box) {
    let testa = box.querySelector('[data-diff-testa]');
    if (!testa) {
      testa = document.createElement('div');
      testa.setAttribute('data-diff-testa', '');
      testa.style.cssText = 'margin:4px 0 8px;padding:6px 8px;border-radius:8px;background:var(--b2, #f3f4f6)';
      box.insertBefore(testa, box.firstChild);
    }
    testa.innerHTML = htmlElencoDifferenze(DIFF.aperta.dati, true);
    decoraPosizioniDifferenze(contenitore, DIFF.aperta.dati);
  }
  return DIFF.aperta.dati;
}

async function ricaricaDifferenze() {
  const a = DIFF.aperta;
  if (a && a.tipo === 'commessa' && typeof cantiereAperto !== 'undefined' && cantiereAperto && cantiereAperto.commessa && cantiereAperto.commessa.id === a.id) {
    await caricaDifferenzeCommessa(cantiereAperto.commessa);
    if (typeof caricaLavoriExtraCommessa === 'function' && ge('cmd-lavori-extra')) caricaLavoriExtraCommessa(cantiereAperto.commessa).catch(function() {});
    if (typeof ricaricaChecklistPosa === 'function' && typeof POSA !== 'undefined' && POSA.aperta) ricaricaChecklistPosa().catch(function() {});
  } else if (a && a.tipo === 'giorno') {
    await caricaDifferenzeGiorno(a.id, a.contenitore && document.querySelector(a.contenitore) ? a.contenitore : null);
    if (typeof ricaricaChecklistPosa === 'function' && typeof POSA !== 'undefined' && POSA.aperta && POSA.aperta.tipo === 'giorno') ricaricaChecklistPosa().catch(function() {});
  }
  if (ge('m-differenze-da-decidere') && ge('m-differenze-da-decidere').classList.contains('on')) await disegnaDifferenzeDaDecidere();
  if (typeof caricaToccaAMe === 'function' && ge('pg-dashboard') && ge('pg-dashboard').classList.contains('on')) caricaToccaAMe();
}

function trovaDifferenza(id) {
  const liste = [];
  if (DIFF.aperta && DIFF.aperta.dati) liste.push(DIFF.aperta.dati.differenze || []);
  if (DIFF.elenco) liste.push(DIFF.elenco);
  for (const l of liste) { const d = l.find(function(x) { return x.id === id; }); if (d) return d; }
  return null;
}

// ── Segnalazione ──────────────────────────────────────────────────────
function finestraDifferenza(id, larghezza) {
  let m = ge(id);
  if (!m) {
    m = document.createElement('div');
    m.className = 'mbg';
    m.id = id;
    document.body.appendChild(m);
  }
  m.dataset.larghezza = larghezza || 520;
  return m;
}

async function apriSegnalaDifferenzaGiorno(giornoId) {
  const dati = await caricaDifferenzeGiorno(giornoId, null);
  if (!dati) return;
  if (dati.puo_segnalare !== true) { toast('Le differenze si segnalano nel giorno di cantiere (oggi o ieri)', 'err'); return; }
  apriSegnalaDifferenza(null);
}

function apriSegnalaDifferenza(posizioneId) {
  const a = DIFF.aperta;
  if (!a || !a.dati || a.dati.puo_segnalare !== true) return;
  const d = a.dati;
  const m = finestraDifferenza('m-differenza-cantiere');
  const posizioni = d.posizioni || [];
  m.innerHTML = '<div class="modal" style="max-width:560px"><button class="x" onclick="closeM(\'m-differenza-cantiere\')">×</button>' +
    '<h3>📐 Differenza dal cantiere · ' + esc(d.codice || '') + '</h3>' +
    '<div class="f"><label>Cosa è diverso *</label><select id="dif-tipo" onchange="campiTipoDifferenza()">' +
      '<option value="">Scegli…</option>' +
      Object.keys(TIPI_DIFFERENZA).map(function(k) { return '<option value="' + k + '">' + TIPI_DIFFERENZA[k].icona + ' ' + esc(TIPI_DIFFERENZA[k].nome) + '</option>'; }).join('') +
      '<option value="impedimento">🛑 Impedimento: non si può lavorare</option></select></div>' +
    '<div class="f"><label>Posizione</label><select id="dif-posizione" onchange="campiTipoDifferenza()"><option value="">Tutta la commessa (nessuna posizione)</option>' +
      posizioni.map(function(p) { return '<option value="' + esc(p.id) + '"' + (p.id === posizioneId ? ' selected' : '') + '>' + esc(p.codice) + (p.ubicazione ? ' · ' + esc(p.ubicazione) : '') + '</option>'; }).join('') + '</select></div>' +
    '<div id="dif-campi"></div>' +
    '<div id="dif-comuni">' +
      '<div class="f"><label>Perché (decide chi paga) *</label><select id="dif-causale"></select></div>' +
      '<div class="f"><label>Motivo *</label><textarea id="dif-motivo" rows="3" maxlength="1000" style="width:100%" placeholder="Cosa hai trovato (almeno 5 caratteri)"></textarea></div>' +
      '<div class="f"><label>Foto * (obbligatoria)</label><input type="file" id="dif-foto" accept="image/*" capture="environment"></div>' +
      '<div class="al2 i" style="margin:6px 0">La posizione resta libera: si lavora sulle altre e la checklist di posa si spunta lo stesso. La foto va nella cartella Cantiere della commessa.</div>' +
    '</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeM(\'m-differenza-cantiere\')">Annulla</button>' +
    '<button class="btn p" id="dif-salva" onclick="salvaDifferenzaCantiere()">Invia la segnalazione</button></div></div>';
  openM('m-differenza-cantiere');
  if (posizioneId) { ge('dif-tipo').value = 'misura'; }
  campiTipoDifferenza();
}

function campiTipoDifferenza() {
  const tipo = (ge('dif-tipo') || {}).value || '';
  const posId = (ge('dif-posizione') || {}).value || '';
  const d = (DIFF.aperta && DIFF.aperta.dati) || {};
  const pos = (d.posizioni || []).find(function(p) { return p.id === posId; }) || null;
  const campi = ge('dif-campi');
  const comuni = ge('dif-comuni');
  const salva = ge('dif-salva');
  if (!campi) return;
  const impedimento = tipo === 'impedimento';
  comuni.style.display = impedimento ? 'none' : '';
  salva.style.display = impedimento ? 'none' : '';
  let html = '';
  if (impedimento) {
    const fermo = typeof apriFermoCantiere === 'function' && typeof FERMI !== 'undefined' && FERMI.attivo === true;
    html = '<div class="al2 w">Per un impedimento (cliente assente, area non pronta, materiale mancante, meteo…) si usa <b>🛑 Fermo</b>: la segreteria riprogramma e il titolare decide l\'addebito.</div>' +
      (fermo ? '<button type="button" class="btn p" onclick="fermoDaDifferenza()">🛑 Apri il Fermo</button>' : '<div style="font-size:12px;color:var(--m)">Il bottone «🛑 Fermo» è nel giorno di cantiere.</div>');
  } else if (tipo === 'misura') {
    const prev = pos && (pos.larghezza || pos.altezza) ? (numeroDiff(pos.larghezza) || '?') + ' × ' + (numeroDiff(pos.altezza) || '?') + ' cm' : '';
    html = '<div style="font-size:12px;color:var(--m);margin-bottom:4px">' + (prev ? 'Misura del rilievo: <b>' + esc(prev) + '</b>. ' : '') +
      'Tolleranza ' + esc(numeroDiff(d.tolleranza_misura_cm) || '2') + ' cm: entro si registra soltanto, oltre si avvisa Acquisti.</div>' +
      '<div style="display:flex;gap:8px"><div class="f" style="flex:1"><label>Larghezza trovata (cm)</label><input type="text" inputmode="decimal" id="dif-larghezza" oninput="anteprimaDifferenza()"></div>' +
      '<div class="f" style="flex:1"><label>Altezza trovata (cm)</label><input type="text" inputmode="decimal" id="dif-altezza" oninput="anteprimaDifferenza()"></div></div>' +
      '<label style="font-size:13px"><input type="checkbox" id="dif-cambia" onchange="anteprimaDifferenza()"> Cambia la classe o il sistema certificato (avvisa anche l\'ingegnere)</label>';
  } else if (tipo === 'quantita') {
    html = '<div style="display:flex;gap:8px"><div class="f" style="flex:1"><label>Quantità prevista</label><input type="text" inputmode="decimal" id="dif-qprev"' +
      (pos ? ' value="' + esc(numeroDiff(pos.quantita)) + '" readonly' : '') + ' oninput="anteprimaDifferenza()"></div>' +
      '<div class="f" style="flex:1"><label>Quantità trovata *</label><input type="text" inputmode="decimal" id="dif-qreal" oninput="anteprimaDifferenza()"></div></div>' +
      '<div style="font-size:12px;color:var(--m)">Entro il ' + esc(numeroDiff(d.tolleranza_quantita) || '5') + '% si registra soltanto; oltre decide Acquisti (a misura: quantità reale nel SAL e in fattura; a corpo: variante solo se il cliente ha chiesto il cambio).</div>' +
      '<label style="font-size:13px"><input type="checkbox" id="dif-cambia"> Cambia la classe o il sistema certificato (avvisa anche l\'ingegnere)</label>';
  } else if (tipo === 'extra') {
    html = '<div class="f"><label>Quale lavoro chiede il cliente *</label><input type="text" id="dif-descr" maxlength="500" placeholder="Es. sigillare anche il secondo cavedio"></div>' +
      '<div class="f"><label>Chi lo chiede per il cliente</label><input type="text" id="dif-chiesto" maxlength="200" placeholder="Nome e ruolo (facoltativo)"></div>' +
      '<div class="al2 e" style="margin:4px 0">⛔ Non si esegue prima che il cliente abbia accettato la variante: va ad Acquisti per il prezzo e al rappresentante del cliente.</div>';
  } else if (tipo === 'supporto') {
    html = '<div class="al2 w" style="margin:4px 0">Avviso urgente all\'ingegnere: non posare su quel supporto finché non decide. Lavora sulle altre posizioni.</div>';
  } else if (tipo === 'errore_posa') {
    html = '<div class="al2 w" style="margin:4px 0">La posizione torna da posare (la sua checklist di posa si rimette da fare): il rifacimento è a costo interno. Questa è la foto «prima»; alla fine carica la foto «dopo».</div>';
  }
  if (TIPI_DIFFERENZA[tipo] && TIPI_DIFFERENZA[tipo].posizione && !posId) html = '<div class="al2 w" style="margin:4px 0">Scegli la posizione (P-xx).</div>' + html;
  campi.innerHTML = html + '<div id="dif-anteprima" style="font-size:13px;margin:4px 0"></div>';
  const causale = ge('dif-causale');
  if (causale) {
    const ammesse = CAUSALI_PER_TIPO[tipo] || Object.keys(CAUSALI_DIFFERENZA);
    causale.innerHTML = (ammesse.length > 1 ? '<option value="">Scegli…</option>' : '') + ammesse.map(function(k) { return '<option value="' + k + '">' + esc(CAUSALI_DIFFERENZA[k]) + '</option>'; }).join('');
  }
}

function numeroCampoDiff(id) {
  const t = String((ge(id) || {}).value || '').trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return isFinite(n) && n >= 0 ? n : NaN;
}

function anteprimaDifferenza() {
  const box = ge('dif-anteprima');
  if (!box) return;
  const tipo = (ge('dif-tipo') || {}).value;
  const d = (DIFF.aperta && DIFF.aperta.dati) || {};
  const pos = (d.posizioni || []).find(function(p) { return p.id === ((ge('dif-posizione') || {}).value || ''); }) || null;
  const cambia = !!(ge('dif-cambia') && ge('dif-cambia').checked);
  let testo = '';
  if (tipo === 'misura' && pos) {
    const l = numeroCampoDiff('dif-larghezza'), a = numeroCampoDiff('dif-altezza');
    const scarti = [];
    if (l !== null && !isNaN(l) && pos.larghezza !== null && pos.larghezza !== undefined && isFinite(Number(pos.larghezza))) scarti.push(Math.abs(l - Number(pos.larghezza)));
    if (a !== null && !isNaN(a) && pos.altezza !== null && pos.altezza !== undefined && isFinite(Number(pos.altezza))) scarti.push(Math.abs(a - Number(pos.altezza)));
    if (scarti.length) {
      const s = Math.max.apply(null, scarti), toll = Number(d.tolleranza_misura_cm || 2);
      testo = s > toll || cambia ? '⚠️ Fuori tolleranza (' + numeroDiff(s) + ' cm): avviso ad Acquisti' + (cambia ? ' e all\'ingegnere' : '') : '✅ Entro tolleranza (' + numeroDiff(s) + ' cm): solo registrata';
    }
  } else if (tipo === 'quantita') {
    const p = numeroCampoDiff('dif-qprev'), r = numeroCampoDiff('dif-qreal');
    if (p && r !== null && !isNaN(r)) {
      const perc = Math.round((r - p) / p * 1000) / 10, toll = Number(d.tolleranza_quantita || 5);
      testo = Math.abs(perc) > toll || cambia ? '⚠️ ' + (perc > 0 ? '+' : '') + numeroDiff(perc) + '%: oltre la tolleranza, decide Acquisti' : '✅ ' + (perc > 0 ? '+' : '') + numeroDiff(perc) + '%: entro la tolleranza, solo registrata';
    }
  }
  box.textContent = testo;
}

function fermoDaDifferenza() {
  const a = DIFF.aperta;
  closeM('m-differenza-cantiere');
  if (!a || typeof apriFermoCantiere !== 'function') return;
  if (a.tipo === 'giorno') apriFermoCantiere({ giornoId: a.id, titolo: 'Commessa ' + (a.dati.codice || '') });
  else apriFermoCantiere({ commessaId: a.id, titolo: 'Commessa ' + (a.dati.codice || '') });
}

async function caricaFotoDifferenza(commessaId, codice, file, prefisso) {
  const limite = typeof LIMITE_FILE_COMMESSA !== 'undefined' ? LIMITE_FILE_COMMESSA : 50 * 1024 * 1024;
  if (file.size > limite) throw new Error('Foto troppo grande (oltre 50 MB)');
  const ridotta = typeof ridimensionaFotoGiornale === 'function' ? await ridimensionaFotoGiornale(file) : file;
  const nome = typeof nomeFileSicuroCommessa === 'function' ? nomeFileSicuroCommessa(ridotta.name || 'foto.jpg') : String(ridotta.name || 'foto.jpg').replace(/[^0-9A-Za-z._-]+/g, '-');
  const path = commessaId + '/cantiere/differenza_' + (prefisso || '') + (String(codice || 'C').replace(/[^0-9A-Za-z-]/g, '') || 'C') + '_' + Date.now() + '_' + nome;
  const up = await db.storage.from('commesse-documenti').upload(path, ridotta, { upsert: false, contentType: ridotta.type || 'image/jpeg' });
  if (up.error) throw new Error('Foto non caricata: ' + up.error.message);
  return path;
}
async function togliFotoDifferenza(path) {
  try { await db.storage.from('commesse-documenti').remove([path]); } catch (e) { /* resta il file non registrato */ }
}

async function salvaDifferenzaCantiere() {
  const a = DIFF.aperta;
  if (!a || !a.dati) return;
  const tipo = v('dif-tipo');
  const posId = v('dif-posizione') || null;
  const causale = v('dif-causale');
  const motivo = v('dif-motivo').trim();
  const file = ge('dif-foto') && ge('dif-foto').files && ge('dif-foto').files[0];
  if (!TIPI_DIFFERENZA[tipo]) { toast('Scegli cosa è diverso', 'err'); return; }
  if (TIPI_DIFFERENZA[tipo].posizione && !posId) { toast('Scegli la posizione (P-xx)', 'err'); return; }
  if (!causale) { toast('Scegli il perché', 'err'); return; }
  if (motivo.length < 5) { toast('Scrivi il motivo (almeno 5 caratteri)', 'err'); return; }
  if (!file) { toast('La foto è obbligatoria', 'err'); return; }
  const dati = {};
  if (tipo === 'misura') {
    const l = numeroCampoDiff('dif-larghezza'), al = numeroCampoDiff('dif-altezza');
    if ((l === null && al === null) || Number.isNaN(l) || Number.isNaN(al)) { toast('Scrivi la misura trovata (larghezza o altezza in cm)', 'err'); return; }
    if (l !== null) dati.larghezza = String(l);
    if (al !== null) dati.altezza = String(al);
    dati.cambia_classe = !!ge('dif-cambia').checked;
  } else if (tipo === 'quantita') {
    const r = numeroCampoDiff('dif-qreal'), p = numeroCampoDiff('dif-qprev');
    if (r === null || Number.isNaN(r)) { toast('Scrivi la quantità trovata', 'err'); return; }
    if (!posId && (!p || Number.isNaN(p))) { toast('Scrivi la quantità prevista', 'err'); return; }
    dati.quantita_reale = String(r);
    if (!posId) dati.quantita_prevista = String(p);
    dati.cambia_classe = !!ge('dif-cambia').checked;
  } else if (tipo === 'extra') {
    dati.descrizione = v('dif-descr').trim();
    dati.chiesto_da = v('dif-chiesto').trim();
    if (!dati.descrizione) { toast('Scrivi quale lavoro chiede il cliente', 'err'); return; }
  }
  if (typeof senzaRete === 'function' && senzaRete()) { toast('Serve la rete per inviare la foto: riprova appena hai campo', 'err'); return; }
  const commessaId = a.dati.commessa_id;
  const pos = (a.dati.posizioni || []).find(function(p) { return p.id === posId; });
  const b = ge('dif-salva');
  b.disabled = true;
  let path;
  try {
    toast('Caricamento della foto...', 'ok');
    path = await caricaFotoDifferenza(commessaId, pos ? pos.codice : 'C', file);
  } catch (e) { b.disabled = false; toast(e.message || String(e), 'err'); return; }
  const { data, error } = await db.rpc('segnala_differenza_cantiere', {
    p_commessa_id: commessaId, p_posizione_id: posId, p_tipo: tipo, p_causale: causale, p_motivo: motivo,
    p_storage_path: path, p_nome_file: file.name || null, p_dati: dati
  });
  b.disabled = false;
  if (error) { await togliFotoDifferenza(path); toast('Differenza non registrata: ' + error.message, 'err'); return; }
  closeM('m-differenza-cantiere');
  const r = data || {};
  const msg = {
    registrata: 'Registrata: entro tolleranza, nessun avviso',
    da_decidere: tipo === 'extra' ? 'Segnalato al capo tecnico: lo manda in variante. Non eseguirlo prima dell\'accettazione' :
      (tipo === 'supporto' ? 'Avvisato l\'ingegnere (urgente). Lavora sulle altre posizioni' : 'Avvisati Acquisti: decisione entro 4 ore lavorative. La posizione resta libera'),
    in_variante: 'Lavoro extra mandato ad Acquisti per la variante: non eseguirlo prima dell\'accettazione',
    decisa: 'Posizione riaperta: rifalla e carica la foto «dopo»'
  }[r.stato] || 'Differenza registrata';
  toast(msg + ' ✓', 'ok');
  await ricaricaDifferenze();
}

// ── Decisione (Acquisti, ingegnere, titolare) ─────────────────────────
function apriDecidiDifferenza(id) {
  const d = trovaDifferenza(id);
  if (!d) return;
  DIFF.scelta = d;
  const ammesse = (DECISIONI_PER_TIPO[d.tipo] || []).filter(function(k) { return k !== 'variante_cliente' || !['rilievo_toli', 'errore_posa'].includes(d.causale); });
  const m = finestraDifferenza('m-decidi-differenza');
  m.innerHTML = '<div class="modal" style="max-width:560px"><button class="x" onclick="closeM(\'m-decidi-differenza\')">×</button>' +
    '<h3>🧭 Decidi la differenza</h3>' +
    '<div style="margin-bottom:8px">' + htmlDifferenzaSenzaAzioni(d) + '</div>' +
    '<div class="f"><label>Decisione *</label><select id="dec-dif-scelta" onchange="chiPagaDecisioneDifferenza()"><option value="">Scegli…</option>' +
      ammesse.map(function(k) { return '<option value="' + k + '">' + esc(DECISIONI_DIFFERENZA[k]) + '</option>'; }).join('') + '</select></div>' +
    '<div id="dec-dif-paga" style="font-size:13px;margin:4px 0"></div>' +
    (['rilievo_toli', 'errore_posa'].includes(d.causale) ? '<div class="al2 i" style="margin:4px 0">L\'errore è nostro: niente variante al cliente.</div>' : '') +
    '<div class="f"><label>Cosa si fa, in breve *</label><textarea id="dec-dif-nota" rows="3" maxlength="1000" style="width:100%" placeholder="Es. porta 80 × 210 al posto della 90, variante al cliente"></textarea></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeM(\'m-decidi-differenza\')">Annulla</button>' +
    '<button class="btn p" id="dec-dif-salva" onclick="salvaDecisioneDifferenza()">Salva la decisione</button></div></div>';
  openM('m-decidi-differenza');
}

function htmlDifferenzaSenzaAzioni(d) {
  const div = document.createElement('div');
  div.innerHTML = htmlDifferenza(d, false, !!d.commessa_codice);
  div.querySelectorAll('button:not([data-path])').forEach(function(b) { b.remove(); });
  return div.innerHTML;
}

function chiPagaDecisioneDifferenza() {
  const d = DIFF.scelta;
  const k = v('dec-dif-scelta');
  const box = ge('dec-dif-paga');
  if (!d || !box) return;
  const chi = { variante_cliente: 'cliente', costo_interno: 'toli', a_misura: 'cliente', a_corpo: 'nessuno' }[k] || (d.chi_paga !== 'da_decidere' ? d.chi_paga : 'nessuno');
  box.innerHTML = k ? 'Chi paga: <b>' + esc(CHI_PAGA_DIFFERENZA[chi] || chi) + '</b>' : '';
}

async function salvaDecisioneDifferenza() {
  const d = DIFF.scelta;
  const k = v('dec-dif-scelta');
  const nota = v('dec-dif-nota').trim();
  if (!d) return;
  if (!k) { toast('Scegli la decisione', 'err'); return; }
  if (nota.length < 5) { toast('Scrivi la decisione in breve (almeno 5 caratteri)', 'err'); return; }
  const b = ge('dec-dif-salva');
  b.disabled = true;
  const { error } = await db.rpc('decidi_differenza_cantiere', { p_differenza_id: d.id, p_decisione: k, p_nota: nota, p_chi_paga: null });
  b.disabled = false;
  if (error) { toast('Decisione non salvata: ' + error.message, 'err'); return; }
  closeM('m-decidi-differenza');
  toast('Decisione salvata ✓: il capo tecnico è avvisato', 'ok');
  await ricaricaDifferenze();
}

// ── Altre azioni ──────────────────────────────────────────────────────
async function mandaDifferenzaInVariante(el) {
  el.disabled = true;
  const { error } = await db.rpc('manda_differenza_in_variante', { p_differenza_id: el.dataset.id, p_descrizione: null });
  el.disabled = false;
  if (error) { toast('Non mandato in variante: ' + error.message, 'err'); return; }
  toast('Lavoro extra mandato ad Acquisti per la variante ✓: non eseguirlo prima dell\'accettazione', 'ok');
  await ricaricaDifferenze();
}

async function segnaDifferenzaEseguita(el) {
  el.disabled = true;
  const { error } = await db.rpc('segna_differenza_eseguita', { p_differenza_id: el.dataset.id, p_nota: null });
  el.disabled = false;
  if (error) { toast('Non segnata: ' + error.message, 'err'); return; }
  toast('Segnata fatta ✓', 'ok');
  await ricaricaDifferenze();
}

function scegliFotoDopoDifferenza(el) {
  DIFF.dopo = { id: el.dataset.id, commessa: el.dataset.commessa, codice: el.dataset.codice };
  let input = ge('dif-foto-dopo-input');
  if (!input) {
    input = document.createElement('input');
    input.type = 'file';
    input.id = 'dif-foto-dopo-input';
    input.accept = 'image/*';
    input.setAttribute('capture', 'environment');
    input.style.display = 'none';
    input.onchange = function() { caricaFotoDopoDifferenza(this); };
    document.body.appendChild(input);
  }
  input.value = '';
  input.click();
}

async function caricaFotoDopoDifferenza(input) {
  const s = DIFF.dopo;
  const file = input && input.files && input.files[0];
  if (input) input.value = '';
  if (!s || !file) return;
  if (typeof senzaRete === 'function' && senzaRete()) { toast('Serve la rete per inviare la foto', 'err'); return; }
  let path;
  try { toast('Caricamento della foto...', 'ok'); path = await caricaFotoDifferenza(s.commessa, s.codice, file, 'dopo_'); }
  catch (e) { toast(e.message || String(e), 'err'); return; }
  const { error } = await db.rpc('registra_foto_dopo_differenza', { p_differenza_id: s.id, p_storage_path: path, p_nome_file: file.name || null });
  if (error) { await togliFotoDifferenza(path); toast('Foto non registrata: ' + error.message, 'err'); return; }
  DIFF.dopo = null;
  toast('Rifacimento registrato con la foto ✓', 'ok');
  await ricaricaDifferenze();
}

function apriAnnullaDifferenza(id) {
  const d = trovaDifferenza(id);
  if (!d) return;
  DIFF.scelta = d;
  const m = finestraDifferenza('m-annulla-differenza');
  m.innerHTML = '<div class="modal" style="max-width:480px"><button class="x" onclick="closeM(\'m-annulla-differenza\')">×</button>' +
    '<h3>Annulla la differenza n. ' + esc(d.numero) + '</h3>' +
    '<div class="f"><label>Motivo *</label><textarea id="ann-dif-motivo" rows="3" maxlength="500" style="width:100%" placeholder="Es. segnalata per errore (almeno 5 caratteri)"></textarea></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeM(\'m-annulla-differenza\')">Indietro</button>' +
    '<button class="btn p" id="ann-dif-salva" onclick="salvaAnnullaDifferenza()">Annulla la differenza</button></div></div>';
  openM('m-annulla-differenza');
}

async function salvaAnnullaDifferenza() {
  const d = DIFF.scelta;
  const motivo = v('ann-dif-motivo').trim();
  if (!d) return;
  if (motivo.length < 5) { toast('Scrivi il motivo (almeno 5 caratteri)', 'err'); return; }
  const { error } = await db.rpc('annulla_differenza_cantiere', { p_differenza_id: d.id, p_motivo: motivo });
  if (error) { toast('Non annullata: ' + error.message, 'err'); return; }
  closeM('m-annulla-differenza');
  toast('Differenza annullata', 'ok');
  await ricaricaDifferenze();
}

async function apriFotoDifferenza(path) {
  if (!path) return;
  if (typeof scaricaDocumentoCommessa === 'function') return scaricaDocumentoCommessa(path);
  const { data, error } = await db.storage.from('commesse-documenti').createSignedUrl(path, 600);
  if (error || !data || !data.signedUrl) { toast('Foto non disponibile' + (error ? ': ' + error.message : ''), 'err'); return; }
  window.open(data.signedUrl, '_blank', 'noopener');
}

// ── Da decidere (Cosa tocca a me, avvisi) ─────────────────────────────
async function leggiDifferenzeDaDecidere() {
  if (!RUOLI_DIFFERENZE_DA_DECIDERE.includes(ROLE) || !(await verificaDifferenzeDisponibili())) return null;
  const { data, error } = await db.rpc('differenze_da_decidere');
  if (error) { console.warn('Differenze da decidere:', error.message); return null; }
  DIFF.elenco = data || [];
  return DIFF.elenco;
}

async function apriDifferenzeDaDecidere() {
  const m = finestraDifferenza('m-differenze-da-decidere');
  m.innerHTML = '<div class="modal" style="max-width:640px"><button class="x" onclick="closeM(\'m-differenze-da-decidere\')">×</button>' +
    '<h3>📐 Differenze dal cantiere</h3><div id="dif-da-decidere"><div class="load">Caricamento...</div></div>' +
    '<div class="ma"><button class="btn" onclick="closeM(\'m-differenze-da-decidere\')">Chiudi</button></div></div>';
  openM('m-differenze-da-decidere');
  await disegnaDifferenzeDaDecidere();
}

async function disegnaDifferenzeDaDecidere() {
  const box = ge('dif-da-decidere');
  if (!box) return;
  const elenco = await leggiDifferenzeDaDecidere();
  if (elenco === null) { box.innerHTML = '<div class="al2 e">Differenze non disponibili.</div>'; return; }
  const spiega = {
    commerciale: 'Misure, quantità ed errori del rilievo da decidere (entro 4 ore lavorative) e lavori extra da preparare in variante.',
    ingegnere: 'Supporti non compatibili con la certificazione (urgenti) e differenze che cambiano classe o sistema.',
    titolare: 'Tutte le differenze ancora da decidere e i lavori extra in variante.',
    capo_tecnico: 'Lavori extra segnalati dalla squadra da mandare in variante ed errori di posa da rifare.',
    rappresentante: 'Lavori extra chiesti in cantiere dai tuoi clienti: Acquisti prepara la variante, tu la porti al cliente.'
  }[ROLE] || '';
  box.innerHTML = '<div style="font-size:12px;color:var(--m);margin-bottom:6px">' + esc(spiega) + '</div>' +
    (elenco.length ? elenco.map(function(d) { return htmlDifferenza(d, ROLE === 'capo_tecnico', true); }).join('') : '<div class="empty">Niente da decidere 🎉</div>');
}

if (typeof registraFonteToccaAMe === 'function') {
  registraFonteToccaAMe({
    id: 'differenze_cantiere', ruoli: RUOLI_DIFFERENZE_DA_DECIDERE.slice(), icona: '📐',
    titolo: 'Differenze dal cantiere',
    conta: async function() {
      const elenco = await leggiDifferenzeDaDecidere();
      if (elenco === null) return null;
      const scadute = elenco.filter(function(d) { return d.scaduta; }).length;
      const urgenti = elenco.filter(function(d) { return d.tipo === 'supporto' && d.stato === 'da_decidere'; }).length;
      const extra = elenco.filter(function(d) { return d.tipo === 'extra'; }).length;
      const nota = [scadute ? scadute + ' oltre le 4 ore' : '', urgenti ? '🚨 ' + urgenti + ' supporti non compatibili' : '', extra ? extra + ' lavori extra' : ''].filter(Boolean).join(' · ');
      return { n: elenco.length, nota: nota, livello: scadute || urgenti ? 'urgente' : '', vai: function() { apriDifferenzeDaDecidere(); } };
    }
  });
}

// ── Aggancio ai riquadri delle posizioni (js/122, dopo js/125) ────────
if (typeof caricaPosizioniCantiere === 'function') {
  const caricaPosizioniCantiereSenzaDifferenze = caricaPosizioniCantiere;
  // eslint-disable-next-line no-global-assign
  caricaPosizioniCantiere = async function(commessa) {
    const esito = await caricaPosizioniCantiereSenzaDifferenze.apply(this, arguments);
    try { if (commessa && RUOLI_DIFFERENZE_COMMESSA.includes(ROLE) && ge('cmd-differenze-cantiere')) await caricaDifferenzeCommessa(commessa); }
    catch (e) { console.warn('Differenze dal cantiere:', e); }
    return esito;
  };
}
if (typeof apriPosizioniGiornoCantiere === 'function') {
  const apriPosizioniGiornoSenzaDifferenze = apriPosizioniGiornoCantiere;
  // eslint-disable-next-line no-global-assign
  apriPosizioniGiornoCantiere = async function(giornoId) {
    const esito = await apriPosizioniGiornoSenzaDifferenze.apply(this, arguments);
    try { if (giornoId && ge('mpc-corpo')) await caricaDifferenzeGiorno(giornoId, '#mpc-corpo'); }
    catch (e) { console.warn('Differenze dal cantiere:', e); }
    return esito;
  };
}
// Giorno di cantiere del tecnico (js/33): bottone accanto a «🛑 Fermo»
if (typeof htmlGiornoCantiereTecnico === 'function') {
  const htmlGiornoCantiereTecnicoSenzaDifferenza = htmlGiornoCantiereTecnico;
  // eslint-disable-next-line no-global-assign
  htmlGiornoCantiereTecnico = function(g) {
    const html = htmlGiornoCantiereTecnicoSenzaDifferenza.apply(this, arguments);
    const oggi = dataLocaleISO(new Date());
    if (DIFF.attiva !== true || !g || !g.giorno_id || g.data > oggi || g.data < aggiungiGiorniISO(oggi, -1)) return html;
    const bottone = '<button class="btn sq-azione" type="button" style="margin-top:8px" data-diff-giorno="' + esc(g.giorno_id) + '" onclick="apriSegnalaDifferenzaGiorno(this.dataset.diffGiorno)">📐 Differenza dal cantiere</button>';
    const i = html.lastIndexOf('</details>');
    const j = i >= 0 ? html.lastIndexOf('</div>', i) : -1;
    return j >= 0 ? html.slice(0, j) + bottone + html.slice(j) : html;
  };
}
['caricaMieiCantieriDashboard', 'caricaCantieriCalendarioTecnico'].forEach(function(nome) {
  if (typeof window[nome] !== 'function') return;
  const originale = window[nome];
  window[nome] = async function() {
    try { if (ROLE === 'tecnico') await verificaDifferenzeDisponibili(); } catch (e) { /* senza */ }
    return originale.apply(this, arguments);
  };
});
