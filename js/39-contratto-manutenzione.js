// =====================================================================
// F10.1 — CONTRATTO DI MANUTENZIONE E RINNOVO (Fase 10, Service).
// Il contratto vive in clienti_periodicita (durata, inizio, fine, note,
// frequenze per tipo di presidio, js/08). Con sql/40:
//   - presidi previsti dal contratto per tipo (presidi_contratto, jsonb)
//     nella griglia "Frequenza controlli" (campi perio-n-<tipo>);
//   - preventivo del contratto (preventivo_id, stesso cliente; lo
//     collegano titolare e segreteria, che leggono i preventivi e
//     scrivono il contratto);
//   - esito del rinnovo (RPC registra_rinnovo_contratto): "Rinnovato"
//     (nuovo inizio, durata, nuova fine, preventivo del rinnovo) oppure
//     "Non rinnovato" (motivo obbligatorio); storico in
//     clienti_periodicita_rinnovi. Lo registrano titolare, segreteria,
//     capo tecnico (Responsabile Service) e il rappresentante per i suoi
//     clienti.
//   - promemoria: lista "Contratti in scadenza" (contratti attivi che
//     finiscono entro impostazioni.giorni_preavviso_rinnovo giorni,
//     predefinito 60, o già scaduti) nella dashboard del rappresentante
//     (suoi clienti) e del titolare (tutti). Decisione del 29/10: il
//     promemoria va SOLO al rappresentante del cliente (tolto dalla
//     dashboard del capo tecnico; il titolare vede comunque tutto). Con
//     l'esito il contratto esce dalla lista.
// Scelta (da confermare da Toli): il "Commerciale" della roadmap è il
// ruolo rappresentante (D1), il promemoria va al rappresentante del
// cliente. Il piano interventi NON si rigenera da solo dopo il rinnovo:
// la scheda lo suggerisce a titolare e capo tecnico.
// Senza sql/40: avviso "non ancora attivo" nella scheda, nessuna lista.
// Finestra m-rinnovo-contratto (id rnc-).
// F16.41 (sql/119): sotto il preventivo del contratto il riquadro «🔒 Prezzi
// bloccati del contratto» di js/142 (titolare, segreteria, rappresentante).
// Collegando un preventivo il database copia le sue voci in prezzi_contratto.
// F16.44 (sql/122): sotto ogni contratto in scadenza la riga «🏷️ Prezzi al
// rinnovo» e nella scheda il riquadro «🏷️ Prezzi del rinnovo» di js/145
// (titolare con la proposta, rappresentante e segreteria solo lo stato e i
// prezzi decisi). Senza sql/122 nessuna riga e nessuna richiesta.
// F22.5 (sql/361, js/177): nella finestra del mancato rinnovo, se il contratto
// non è ancora finito, la data di fine della disdetta (registra_disdetta_contratto);
// il database annulla i controlli programmati dopo la fine (D16). Nei Contratti
// in scadenza «⛔ manutenzioni bloccate» oltre la tolleranza (E9).
// =====================================================================

const RUOLI_ESITO_RINNOVO = ['titolare', 'segreteria', 'capo_tecnico', 'rappresentante'];
const RUOLI_PREVENTIVO_CONTRATTO = ['titolare', 'segreteria'];
const RUOLI_PIANO_INTERVENTI = ['titolare', 'capo_tecnico'];
// Decisione del 29/10: niente box per il capo tecnico.
const BOX_CONTRATTI_SCADENZA = {
  rappresentante: 'rap-contratti-scadenza',
  titolare: 'tit-contratti-scadenza'
};
const ETICHETTE_STATO_PREVENTIVO_CONTRATTO = {
  bozza: 'Bozza',
  in_attesa_approvazione: 'In attesa di approvazione',
  approvato: 'Approvato',
  inviato: 'Inviato al cliente',
  inviato_a_rappresentante: 'Inviato al rappresentante',
  in_attesa_anticipo: 'In attesa dell\'anticipo',
  accettato: 'Accettato',
  rifiutato: 'Rifiutato',
  scaduto: 'Scaduto'
};

let contrattoRinnovoDisponibile = true; // riordino 17/11: SQL già in produzione, nessuna lettura di controllo
const colonnePeriodicitaVerificate = {};
let contrattoRinnovoAperto = null; // { cliId, ragione, perio, esito }
const contrattiScadenzaCache = {};

// true se sql/40 è stato eseguito (colonna contratto_stato).
async function verificaContrattoRinnovoDisponibile() {
  if (contrattoRinnovoDisponibile !== null) return contrattoRinnovoDisponibile;
  const { error } = await db.from('clienti_periodicita').select('contratto_stato').limit(1);
  if (!error) {
    contrattoRinnovoDisponibile = true;
  } else if (error.code === '42703' || error.code === 'PGRST204' || /contratto_stato/i.test(error.message || '')) {
    contrattoRinnovoDisponibile = false;
  } else {
    return false;
  }
  return contrattoRinnovoDisponibile;
}

function contrattoRinnovoAttivo() {
  return contrattoRinnovoDisponibile === true;
}

// Una colonna di clienti_periodicita esiste? (evacuatore_fumi: la
// griglia la chiede, ma la colonna arriva solo con sql/40).
async function colonnaPeriodicitaEsiste(colonna) {
  if (colonnePeriodicitaVerificate[colonna] !== undefined) return colonnePeriodicitaVerificate[colonna];
  const { error } = await db.from('clienti_periodicita').select(colonna).limit(1);
  if (!error) colonnePeriodicitaVerificate[colonna] = true;
  else if (error.code === '42703' || error.code === 'PGRST204') colonnePeriodicitaVerificate[colonna] = false;
  else return true; // errore diverso: non si toglie nulla
  return colonnePeriodicitaVerificate[colonna];
}

function giorniPreavvisoRinnovo() {
  const n = (typeof IMPOSTAZIONI !== 'undefined' && IMPOSTAZIONI) ? IMPOSTAZIONI.giorni_preavviso_rinnovo : null;
  return (n === null || n === undefined || !isFinite(Number(n))) ? 60 : Number(n);
}

function puoRegistrareRinnovo() {
  return RUOLI_ESITO_RINNOVO.includes(ROLE);
}

function puoCollegarePreventivoContratto() {
  return RUOLI_PREVENTIVO_CONTRATTO.includes(ROLE);
}

// dataLocaleISO(): ora dataLocaleISO() di js/01 (riordino del 17/11).

// giorniTraISO e aggiungiGiorniISO: in js/01 (riordino del 17/11).

// Fine contratto = inizio + 1 anno (o 5) − 1 giorno, come calcolaFineContratto.
function fineContrattoDaInizio(inizioIso, durata) {
  if (!inizioIso) return '';
  const d = new Date(inizioIso + 'T00:00:00');
  d.setFullYear(d.getFullYear() + (durata === 'quinquennale' ? 5 : 1));
  d.setDate(d.getDate() - 1);
  return dataLocaleISO(d);
}

// Scadenza del contratto rispetto a oggi e al preavviso.
function scadenzaContratto(perio) {
  if (!perio || !perio.data_fine_contratto) return null;
  const giorni = giorniTraISO(dataLocaleISO(), perio.data_fine_contratto);
  const preavviso = giorniPreavvisoRinnovo();
  let testo, classe;
  if (giorni < 0) {
    testo = 'Scaduto da ' + Math.abs(giorni) + (Math.abs(giorni) === 1 ? ' giorno' : ' giorni');
    classe = 'berr';
  } else if (giorni === 0) {
    testo = 'Scade oggi';
    classe = 'berr';
  } else {
    testo = 'Scade tra ' + giorni + (giorni === 1 ? ' giorno' : ' giorni');
    classe = giorni <= preavviso ? 'bwarn' : 'bok';
  }
  return { giorni: giorni, testo: testo, classe: classe, inScadenza: giorni <= preavviso };
}

function testoPresidiContratto(presidi) {
  if (!presidi || typeof presidi !== 'object') return '';
  return TIPI_PRESIDI
    .filter(function(t) { return Number(presidi[t]) > 0; })
    .map(function(t) { return Number(presidi[t]) + ' ' + tpl(t).replace(/^\S+\s/, '').toLowerCase(); })
    .join(', ');
}

function testoPreventivoContratto(p) {
  if (!p) return '';
  const parti = ['n. ' + (p.numero ?? '—')];
  if (p.data_emissione) parti.push('del ' + fd(p.data_emissione));
  if (p.stato) parti.push(ETICHETTE_STATO_PREVENTIVO_CONTRATTO[p.stato] || String(p.stato).replace(/_/g, ' '));
  if (p.totale_imponibile !== null && p.totale_imponibile !== undefined) {
    parti.push(Number(p.totale_imponibile).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' }) + ' + IVA');
  }
  return parti.join(' · ');
}

async function preventiviDelCliente(cliId) {
  const { data, error } = await db
    .from('preventivi')
    .select('id, numero, data_emissione, stato, totale_imponibile')
    .eq('cliente_id', cliId)
    .order('data_emissione', { ascending: false })
    .limit(100);
  if (error) {
    console.warn('Preventivi del cliente:', error.message);
    return [];
  }
  return data || [];
}

// ── Scheda cliente → Periodicità ────────────────────────────────────

// Campo "N. previsti dal contratto" sotto la frequenza di ogni tipo (js/08).
function htmlPresidiContrattoTipo(tipo, perio) {
  if (!contrattoRinnovoAttivo()) return '';
  const n = perio && perio.presidi_contratto ? perio.presidi_contratto[tipo] : null;
  return `<label for="perio-n-${tipo}" style="display:block;font-size:11px;color:var(--m);margin-top:8px">N. previsti dal contratto</label>
    <input type="number" id="perio-n-${tipo}" min="0" max="100000" step="1" inputmode="numeric" value="${n !== null && n !== undefined ? esc(String(n)) : ''}" placeholder="—" style="width:100%;font-size:13px">`;
}

// Chiamata da loadPeriodicitaCliente (js/08) dopo la griglia.
async function caricaContrattoManutenzione(cliId, perio) {
  const box = ge('perio-contratto-extra');
  if (!box) return;
  await bloccaFrequenzaEvacuatoriSeManca();

  if (!contrattoRinnovoAttivo()) {
    box.innerHTML = '<div style="font-size:12px;color:var(--m);margin-top:6px">Presidi previsti, preventivo del contratto e rinnovo: non ancora attivi (aggiornamento del database in attesa).</div>';
    return;
  }

  perio = perio || {};
  let htmlPreventivo = '';
  if (puoCollegarePreventivoContratto()) {
    const preventivi = await preventiviDelCliente(cliId);
    let opzioni = preventivi.map(function(p) {
      return `<option value="${esc(p.id)}"${p.id === perio.preventivo_id ? ' selected' : ''}>${esc(testoPreventivoContratto(p))}</option>`;
    }).join('');
    // Il preventivo collegato non è nell'elenco (oltre i 100 o lettura
    // fallita): resta selezionato, così salvando non si scollega.
    if (perio.preventivo_id && !preventivi.some(function(p) { return p.id === perio.preventivo_id; })) {
      const { data: attuale } = await db.from('preventivi').select('id, numero, data_emissione, stato, totale_imponibile').eq('id', perio.preventivo_id).maybeSingle();
      opzioni = `<option value="${esc(perio.preventivo_id)}" selected>${attuale ? esc(testoPreventivoContratto(attuale)) : 'Preventivo collegato (non in elenco)'}</option>` + opzioni;
    }
    htmlPreventivo = `<div class="f" style="margin-top:10px"><label for="perio-preventivo">Preventivo del contratto</label>
      <select id="perio-preventivo" data-originale="${esc(perio.preventivo_id || '')}" style="width:100%">
        <option value="">— Nessun preventivo collegato —</option>${opzioni}
      </select>
      <div style="font-size:11px;color:var(--m);margin-top:4px">${preventivi.length ? 'Si salva con "Salva periodicità".' : 'Il cliente non ha ancora preventivi.'}</div></div>`;
  } else if (perio.preventivo_id) {
    const { data: p } = await db.from('preventivi').select('id, numero, data_emissione, stato, totale_imponibile').eq('id', perio.preventivo_id).maybeSingle();
    htmlPreventivo = `<div style="font-size:13px;margin-top:10px"><b>Preventivo del contratto:</b> ${p ? esc(testoPreventivoContratto(p)) : 'collegato (non visibile per il tuo ruolo)'}</div>`;
  }

  // F16.40 (sql/118): tipo, valore annuo, contratto firmato e fascia del cliente
  const htmlSoglia = typeof htmlContrattoSoglia === 'function' ? htmlContrattoSoglia(cliId, perio) : '';
  // F16.41 (sql/119): prezzi bloccati del contratto (js/142); senza sql/119 niente
  const htmlBloccati = typeof htmlPrezziBloccatiBox === 'function' ? htmlPrezziBloccatiBox(perio) : '';
  // F16.44 (sql/122): prezzi del rinnovo (js/145); senza sql/122 niente
  const htmlRinnovoPrezzi = typeof htmlPrezziRinnovoBox === 'function' ? htmlPrezziRinnovoBox(perio) : '';
  box.innerHTML = htmlSoglia + htmlPreventivo + htmlBloccati + htmlRinnovoPrezzi + '<div id="perio-rinnovo-box" style="margin-top:12px"></div>';
  // F22.2 (sql/358, js/05): «⚠️ Reclamo sul contratto»
  if (perio.id && typeof aggiungiBottoneReclamo === 'function') {
    aggiungiBottoneReclamo(box, { cliente: cliId, contratto: perio.id }, '⚠️ Reclamo sul contratto').catch(function(e) { console.warn('Reclamo sul contratto:', e); });
  }
  await caricaRinnovoContrattoScheda(cliId, perio);
  if (htmlSoglia && typeof caricaFasciaClienteScheda === 'function') await caricaFasciaClienteScheda(cliId, perio);
  if (htmlBloccati) await caricaPrezziBloccatiScheda(cliId);
  if (htmlRinnovoPrezzi) await caricaPrezziRinnovoScheda(cliId);
}

async function caricaRinnovoContrattoScheda(cliId, perio) {
  const box = ge('perio-rinnovo-box');
  if (!box) return;

  if (!perio || !perio.id) {
    box.innerHTML = '';
    return;
  }

  const { data: storico, error } = await db
    .from('clienti_periodicita_rinnovi')
    .select('*')
    .eq('cliente_id', cliId)
    .order('registrato_il', { ascending: false })
    .limit(20);
  if (error) console.warn('Storico rinnovi:', error.message);
  const righe = storico || [];
  const ultimo = righe[0] || null;

  let stato = '';
  const scad = scadenzaContratto(perio);
  if (perio.contratto_stato === 'non_rinnovato') {
    stato = `<div class="al2 e" style="margin-bottom:8px">❌ <b>Contratto non rinnovato</b>${ultimo && ultimo.esito === 'non_rinnovato' ? ': ' + esc(ultimo.motivo || '') + ' <span style="opacity:.8">(' + esc(ultimo.registrato_da_nome || '—') + ', ' + esc(new Date(ultimo.registrato_il).toLocaleDateString('it-IT')) + ')</span>' : ''}<br><span style="font-size:12px">Se il cliente ci ripensa registra "Rinnovato".</span></div>`;
  } else if (!perio.data_fine_contratto) {
    stato = '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Imposta e salva le date del contratto per il promemoria del rinnovo.</div>';
  } else if (scad) {
    const classeBox = scad.giorni < 0 ? 'e' : scad.inScadenza ? 'w' : 'ok';
    stato = `<div class="al2 ${classeBox}" style="margin-bottom:8px">📅 <b>Fine contratto ${esc(fd(perio.data_fine_contratto))}</b> · ${esc(scad.testo)}${scad.inScadenza ? '<br><span style="font-size:12px">In scadenza (preavviso ' + giorniPreavvisoRinnovo() + ' giorni): senti il cliente e registra l\'esito del rinnovo.</span>' : ''}</div>`;
  }

  // Piano interventi generato prima dell'ultimo rinnovo: suggerimento.
  let avvisoPiano = '';
  if (ultimo && ultimo.esito === 'rinnovato' && perio.contratto_stato !== 'non_rinnovato'
      && (!perio.ultima_generazione || new Date(perio.ultima_generazione) < new Date(ultimo.registrato_il))) {
    avvisoPiano = `<div class="al2 i" style="margin-bottom:8px">🔄 Contratto rinnovato fino al ${esc(fd(perio.data_fine_contratto))}: ${perio.pianificazione_generata ? 'il piano interventi è stato generato prima del rinnovo.' : 'il piano interventi non è ancora generato.'} ${RUOLI_PIANO_INTERVENTI.includes(ROLE) ? 'Usa "Rigenera piano interventi" qui sotto per il nuovo periodo (i cicli già eseguiti restano).' : 'Avvisa il capo tecnico di generare il piano per il nuovo periodo.'}</div>`;
  }

  let bottoni = '';
  // Bottoni solo quando serve: contratto in scadenza (o scaduto) o non rinnovato.
  if (puoRegistrareRinnovo() && perio.data_fine_contratto
      && (perio.contratto_stato === 'non_rinnovato' || (scad && scad.inScadenza))) {
    bottoni = `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">
      <button class="btn sm p" data-cli="${esc(cliId)}" onclick="apriRinnovoContratto(this.dataset.cli,'rinnovato')">✅ Rinnovato</button>
      ${perio.contratto_stato !== 'non_rinnovato' ? `<button class="btn sm" data-cli="${esc(cliId)}" onclick="apriRinnovoContratto(this.dataset.cli,'non_rinnovato')">❌ Non rinnovato</button>` : ''}
    </div>`;
  }

  const htmlStorico = righe.length ? `<details style="margin-top:4px"><summary style="cursor:pointer;font-size:12px;font-weight:600">Storico dei rinnovi (${righe.length})</summary>
    ${righe.map(function(r) {
      const quando = new Date(r.registrato_il).toLocaleDateString('it-IT');
      const chi = esc(r.registrato_da_nome || '—') + (r.registrato_da_ruolo ? ' (' + esc(etichettaRuoloContratto(r.registrato_da_ruolo)) + ')' : '');
      const cosa = r.esito === 'rinnovato'
        ? '✅ Rinnovato: ' + esc(fd(r.nuovo_inizio)) + ' → ' + esc(fd(r.nuova_fine)) + ' (' + esc(r.nuova_durata || '') + '; prima fino al ' + esc(fd(r.fine_precedente)) + ')'
        : '❌ Non rinnovato (fine ' + esc(fd(r.fine_precedente)) + '): ' + esc(r.motivo || '');
      return `<div style="font-size:12px;padding:6px 0;border-bottom:0.5px solid rgba(0,0,0,.06)">${cosa}${r.nota ? '<br><span style="color:var(--m)">Nota: ' + esc(r.nota) + '</span>' : ''}<br><span style="color:var(--m)">${esc(quando)} · ${chi}</span></div>`;
    }).join('')}</details>` : '';

  box.innerHTML = stato + avvisoPiano + bottoni + htmlStorico;
}

function etichettaRuoloContratto(ruolo) {
  if (typeof etichettaRuolo === 'function') return etichettaRuolo(ruolo);
  return String(ruolo || '').replace(/_/g, ' ');
}

// Per "Rigenera piano" (js/08): se il periodo attuale del contratto nasce
// da un rinnovo registrato (riga 'rinnovato' con nuovo_inizio = inizio
// attuale) restituisce la fine del periodo precedente, altrimenti null.
async function fineperiodoPrecedenteRinnovo(cliId, inizioContratto) {
  if (!inizioContratto || !(await verificaContrattoRinnovoDisponibile())) return null;
  const { data, error } = await db
    .from('clienti_periodicita_rinnovi')
    .select('fine_precedente')
    .eq('cliente_id', cliId)
    .eq('esito', 'rinnovato')
    .eq('nuovo_inizio', inizioContratto)
    .order('registrato_il', { ascending: false })
    .limit(1);
  if (error || !data || !data.length) return null;
  return data[0].fine_precedente || null;
}

// Senza la colonna evacuatore_fumi (arriva con sql/40) la frequenza non si
// può salvare: il campo si disattiva con la spiegazione.
async function bloccaFrequenzaEvacuatoriSeManca() {
  const sel = ge('perio-evacuatore_fumi');
  if (!sel || (await colonnaPeriodicitaEsiste('evacuatore_fumi'))) return;
  sel.disabled = true;
  sel.value = '';
  sel.title = 'Non ancora salvabile: aggiornamento del database in attesa';
  if (!ge('perio-evacuatore-nota')) {
    sel.insertAdjacentHTML('afterend', '<div id="perio-evacuatore-nota" style="font-size:11px;color:var(--m);margin-top:4px">Frequenza degli evacuatori non ancora salvabile (aggiornamento del database in attesa).</div>');
  }
}

// Chiamata da savePeriodicita (js/08) prima di salvare.
async function completaPayloadContratto(payload) {
  if (!(await colonnaPeriodicitaEsiste('evacuatore_fumi'))) delete payload.evacuatore_fumi;
  if (!contrattoRinnovoAttivo()) return true;

  const presidi = {};
  for (const t of TIPI_PRESIDI) {
    const el = ge('perio-n-' + t);
    if (!el) continue;
    const testo = String(el.value || '').trim();
    if (testo === '') continue;
    const n = Number(testo);
    if (!Number.isInteger(n) || n < 0 || n > 100000) {
      toast('Numero di presidi previsti non valido per ' + tpl(t) + ': intero da 0 a 100000', 'err');
      el.focus();
      return false;
    }
    presidi[t] = n;
  }
  payload.presidi_contratto = presidi;
  const sel = ge('perio-preventivo');
  // Si manda solo se cambiato: il collegamento attuale non si perde mai per sbaglio.
  if (sel && puoCollegarePreventivoContratto() && sel.value !== (sel.dataset.originale || '')) {
    payload.preventivo_id = sel.value || null;
  }
  // F16.40 (sql/118): tipo, valore annuo e contratto firmato (solo titolare e segreteria)
  if (typeof completaPayloadContrattoSoglia === 'function' && !(await completaPayloadContrattoSoglia(payload))) return false;
  return true;
}

// Apre la scheda cliente sul tab Periodicità (dalla dashboard).
async function apriContrattoCliente(cliId) {
  await openClienteDetail(cliId);
  const btn = document.querySelector('#pg-cliente-detail .tab[onclick*="cd-periodicita"]');
  if (btn) stab(btn, 'cd-periodicita');
}

// ── Finestra esito del rinnovo (m-rinnovo-contratto) ────────────────
async function apriRinnovoContratto(cliId, esito) {
  if (!puoRegistrareRinnovo()) {
    toast('Il tuo ruolo non registra l\'esito del rinnovo', 'err');
    return;
  }
  if (!(await verificaContrattoRinnovoDisponibile())) {
    toast('Il rinnovo dei contratti non è ancora attivo', 'err');
    return;
  }

  const { data: perio, error } = await db
    .from('clienti_periodicita')
    .select('*, clienti(ragione_sociale)')
    .eq('cliente_id', cliId)
    .maybeSingle();
  if (error || !perio) {
    toast('Contratto non trovato' + (error ? ': ' + error.message : ''), 'err');
    return;
  }
  if (!perio.data_fine_contratto) {
    toast('Imposta prima le date del contratto', 'err');
    return;
  }

  contrattoRinnovoAperto = { cliId: cliId, perio: perio, esito: esito };
  const rinnovato = esito === 'rinnovato';
  ge('rnc-titolo').textContent = rinnovato ? '✅ Contratto rinnovato' : '❌ Contratto non rinnovato';
  ge('rnc-sottotitolo').innerHTML = esc(perio.clienti?.ragione_sociale || 'Cliente') +
    ' · contratto ' + esc(perio.durata_contratto || 'annuale') + ' ' + esc(fd(perio.data_inizio_contratto)) + ' → ' + esc(fd(perio.data_fine_contratto));
  ge('rnc-box-rinnovato').style.display = rinnovato ? '' : 'none';
  ge('rnc-box-non-rinnovato').style.display = rinnovato ? 'none' : '';
  ge('rnc-conferma').textContent = rinnovato ? '✅ Registra il rinnovo' : '❌ Registra il mancato rinnovo';
  ge('rnc-motivo').value = '';
  ge('rnc-nota').value = '';
  // F22.5 (sql/361): disdetta anticipata con la data di fine (contratto non ancora finito)
  const boxDisdetta = ge('rnc-disdetta-box');
  if (boxDisdetta) {
    const conDisdetta = !rinnovato && typeof canoneContrattoPronto === 'function' && canoneContrattoPronto() && perio.data_fine_contratto > dataLocaleISO();
    boxDisdetta.style.display = conDisdetta ? '' : 'none';
    ge('rnc-fine-disdetta').value = '';
    ge('rnc-fine-disdetta').min = perio.data_inizio_contratto || '';
    ge('rnc-fine-disdetta').max = perio.data_fine_contratto || '';
  }

  if (rinnovato) {
    ge('rnc-durata').value = perio.durata_contratto === 'quinquennale' ? 'quinquennale' : 'annuale';
    ge('rnc-inizio').value = aggiungiGiorniISO(perio.data_fine_contratto, 1);
    ge('rnc-inizio').min = aggiungiGiorniISO(perio.data_fine_contratto, 1);
    ge('rnc-fine').value = fineContrattoDaInizio(ge('rnc-inizio').value, ge('rnc-durata').value);
    const boxPrev = ge('rnc-preventivo-box');
    const sel = ge('rnc-preventivo');
    sel.innerHTML = '<option value="">— Nessuno (resta quello del contratto) —</option>';
    boxPrev.style.display = 'none';
    if (ROLE !== 'capo_tecnico') {
      const preventivi = await preventiviDelCliente(cliId);
      if (preventivi.length) {
        sel.innerHTML += preventivi.map(function(p) {
          return `<option value="${esc(p.id)}">${esc(testoPreventivoContratto(p))}</option>`;
        }).join('');
        boxPrev.style.display = '';
      }
    }
  }
  aggiornaRinnovoContratto(false);
  openM('m-rinnovo-contratto');
}

// ricalcolaFine = true quando cambiano inizio o durata.
function aggiornaRinnovoContratto(ricalcolaFine) {
  const r = contrattoRinnovoAperto;
  if (!r) return;
  const btn = ge('rnc-conferma');
  const aiuto = ge('rnc-aiuto');
  if (r.esito === 'rinnovato') {
    if (ricalcolaFine) ge('rnc-fine').value = fineContrattoDaInizio(ge('rnc-inizio').value, ge('rnc-durata').value);
    const inizio = ge('rnc-inizio').value;
    const fine = ge('rnc-fine').value;
    let msg = '';
    if (!inizio) msg = 'Indica il nuovo inizio del contratto.';
    else if (inizio <= r.perio.data_fine_contratto) msg = 'Il nuovo inizio deve essere dopo il ' + fd(r.perio.data_fine_contratto) + '.';
    else if (!fine) msg = 'Indica la nuova fine del contratto.';
    else if (fine <= inizio) msg = 'La nuova fine deve essere dopo il nuovo inizio.';
    aiuto.textContent = msg || ('Nuovo periodo: ' + fd(inizio) + ' → ' + fd(fine) + '. Il piano interventi non si rigenera da solo.');
    aiuto.style.color = msg ? 'var(--r)' : 'var(--m)';
    btn.disabled = !!msg;
  } else {
    let ok = ge('rnc-motivo').value.trim().length > 0;
    const fineDisdetta = ge('rnc-fine-disdetta') && ge('rnc-disdetta-box') && ge('rnc-disdetta-box').style.display !== 'none' ? ge('rnc-fine-disdetta').value : '';
    let msgDisdetta = '';
    if (fineDisdetta && (fineDisdetta > r.perio.data_fine_contratto || (r.perio.data_inizio_contratto && fineDisdetta < r.perio.data_inizio_contratto))) {
      ok = false;
      msgDisdetta = 'La fine della disdetta va tra il ' + fd(r.perio.data_inizio_contratto) + ' e il ' + fd(r.perio.data_fine_contratto) + '.';
    }
    aiuto.textContent = msgDisdetta || (ok ? 'Il contratto esce dai contratti in scadenza. Lo storico resta.' +
      (typeof canoneContrattoPronto === 'function' && canoneContrattoPronto() ? ' I controlli programmati dopo il ' + fd(fineDisdetta || r.perio.data_fine_contratto) + ' si annullano.' : '')
      : 'Il motivo è obbligatorio.');
    aiuto.style.color = ok ? 'var(--m)' : 'var(--r)';
    btn.disabled = !ok;
  }
}

async function salvaRinnovoContratto() {
  const r = contrattoRinnovoAperto;
  if (!r) return;
  const btn = ge('rnc-conferma');
  aggiornaRinnovoContratto(false);
  if (btn.disabled) return;

  const parametri = {
    p_cliente_id: r.cliId,
    p_esito: r.esito,
    p_nota: ge('rnc-nota').value.trim() || null
  };
  if (r.esito === 'rinnovato') {
    parametri.p_nuova_fine = ge('rnc-fine').value;
    parametri.p_nuova_durata = ge('rnc-durata').value;
    parametri.p_nuovo_inizio = ge('rnc-inizio').value;
    parametri.p_preventivo_id = ge('rnc-preventivo').value || null;
  } else {
    parametri.p_motivo = ge('rnc-motivo').value.trim();
  }

  // F22.5 (sql/361): disdetta con una fine prima di quella del contratto
  const fineDisdetta = r.esito === 'non_rinnovato' && ge('rnc-disdetta-box') && ge('rnc-disdetta-box').style.display !== 'none' ? ge('rnc-fine-disdetta').value : '';
  const conDisdetta = !!fineDisdetta && fineDisdetta < r.perio.data_fine_contratto;

  btn.disabled = true;
  const testoBtn = btn.textContent;
  btn.textContent = '⏳ Salvataggio...';
  const { data, error } = conDisdetta
    ? await db.rpc('registra_disdetta_contratto', { p_cliente_id: r.cliId, p_data_fine: fineDisdetta, p_motivo: parametri.p_motivo, p_nota: parametri.p_nota })
    : await db.rpc('registra_rinnovo_contratto', parametri);
  btn.textContent = testoBtn;
  btn.disabled = false;
  if (error) {
    toast('Errore: ' + error.message, 'err');
    return;
  }

  closeM('m-rinnovo-contratto');
  contrattoRinnovoAperto = null;
  if (r.esito === 'rinnovato') {
    toast('✅ Rinnovo registrato: contratto fino al ' + fd(data?.data_fine_contratto) +
      (RUOLI_PIANO_INTERVENTI.includes(ROLE) ? '. Rigenera il piano interventi (Periodicità).' : '. Avvisa il capo tecnico per il piano interventi.'), 'ok');
  } else {
    toast((conDisdetta ? 'Disdetta registrata: contratto fino al ' + fd(fineDisdetta) : 'Mancato rinnovo registrato') +
      (data && data.cicli_annullati ? ' · ' + data.cicli_annullati + (data.cicli_annullati === 1 ? ' controllo annullato' : ' controlli annullati') + ' dopo la fine' : '') +
      // F22.5 (sql/361): rata del canone già in fattura oltre la nuova fine: solo avviso
      (data && data.rate_fatturate_oltre_fine > 0 ? ' · ⚠️ ' + (data.rate_fatturate_oltre_fine === 1 ? 'una rata del canone già in fattura va' : data.rate_fatturate_oltre_fine + ' rate del canone già in fattura vanno') +
        ' oltre la fine: valuta una nota di credito (Rate del canone, scheda Periodicità)' : ''),
      data && data.rate_fatturate_oltre_fine > 0 ? 'warn' : 'ok');
  }

  if (ge('pg-cliente-detail')?.classList.contains('on') && typeof currentCliId !== 'undefined' && currentCliId === r.cliId) {
    await loadPeriodicitaCliente(r.cliId);
  }
  await caricaContrattiInScadenzaDashboard();
}

// ── Dashboard: Contratti in scadenza ────────────────────────────────
async function caricaContrattiInScadenzaDashboard() {
  const box = ge(BOX_CONTRATTI_SCADENZA[ROLE] || '');
  if (!box) return;

  if (!(await verificaContrattoRinnovoDisponibile())) {
    box.innerHTML = '';
    return;
  }

  const preavviso = giorniPreavvisoRinnovo();
  const limite = aggiungiGiorniISO(dataLocaleISO(), preavviso);

  const { data, error } = await db
    .from('clienti_periodicita')
    .select('id, cliente_id, durata_contratto, data_inizio_contratto, data_fine_contratto, presidi_contratto, preventivo_id, contratto_stato, ' +
      (typeof contrattoSogliaPronto === 'function' && contrattoSogliaPronto() ? 'tipo_contratto, valore_annuo, ' : '') + // F16.40 (sql/118)
      (typeof canoneContrattoPronto === 'function' && canoneContrattoPronto() ? 'sblocco_scaduto_fino_al, ' : '') + // F22.5 (sql/361)
      'clienti(ragione_sociale, rappresentante_id, eliminato_il, referente_telefono, utenti!clienti_rappresentante_id_fkey(nome, cognome)), ' +
      'preventivi!clienti_periodicita_preventivo_id_fkey(numero)')
    .eq('contratto_stato', 'attivo')
    .not('data_fine_contratto', 'is', null)
    .lte('data_fine_contratto', limite)
    .order('data_fine_contratto', { ascending: true });

  if (error) {
    console.warn('Contratti in scadenza:', error.message);
    box.innerHTML = '';
    return;
  }

  let contratti = (data || []).filter(function(c) { return c.clienti && !c.clienti.eliminato_il; });
  if (ROLE === 'rappresentante') {
    contratti = contratti.filter(function(c) { return c.clienti.rappresentante_id === ME.id; });
  }
  contratti.forEach(function(c) { contrattiScadenzaCache[c.cliente_id] = c; });

  if (!contratti.length) {
    box.innerHTML = '';
    return;
  }

  const aiuti = {
    rappresentante: 'Contratti di manutenzione dei tuoi clienti che scadono entro ' + preavviso + ' giorni o già scaduti: senti il cliente e registra l\'esito del rinnovo. Con l\'esito il contratto esce dalla lista.',
    titolare: 'Contratti di manutenzione che scadono entro ' + preavviso + ' giorni (preavviso in Impostazioni) o già scaduti, senza esito del rinnovo. Li segue il rappresentante del cliente.'
  };

  const righe = contratti.map(function(c) {
    const scad = scadenzaContratto(c);
    const presidi = testoPresidiContratto(c.presidi_contratto);
    const rapp = c.clienti.utenti ? (c.clienti.utenti.nome || '') + ' ' + (c.clienti.utenti.cognome || '') : '';
    const dettagli = [
      'Fine ' + fd(c.data_fine_contratto),
      c.durata_contratto === 'quinquennale' ? 'quinquennale' : 'annuale'
    ];
    if (c.preventivi && c.preventivi.numero !== undefined && c.preventivi.numero !== null) dettagli.push('preventivo n. ' + c.preventivi.numero);
    const valoreAnnuo = testoValoreContrattoScadenza(c); // F16.40
    if (valoreAnnuo) dettagli.push(valoreAnnuo);
    // F22.5 (sql/361, E9): oltre la tolleranza le manutenzioni programmate sono bloccate
    if (scad && typeof canoneContrattoPronto === 'function' && canoneContrattoPronto() && -scad.giorni > regolaCanone('tolleranza_contratto_gg')
        && !(c.sblocco_scaduto_fino_al && c.sblocco_scaduto_fino_al >= dataLocaleISO())) {
      dettagli.push('⛔ manutenzioni bloccate (oltre ' + regolaCanone('tolleranza_contratto_gg') + ' giorni di tolleranza)');
    }
    const chi = ROLE === 'rappresentante' ? '' : (c.clienti.rappresentante_id
      ? '<div style="font-size:12px;color:var(--m)">Rappresentante: ' + esc(rapp.trim() || '—') + '</div>'
      : '<div style="font-size:12px;color:var(--r)">Cliente senza rappresentante</div>');
    return `<div style="padding:10px 0;border-bottom:0.5px solid rgba(0,0,0,.05);font-size:13px">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:flex-start">
        <div style="font-weight:600;min-width:0;overflow-wrap:anywhere">${esc(c.clienti.ragione_sociale || 'Cliente')}</div>
        <span class="bx ${scad ? scad.classe : 'bgray'}">${esc(scad ? scad.testo : '—')}</span>
      </div>
      <div style="font-size:12px;color:var(--m);margin-top:2px">${esc(dettagli.join(' · '))}</div>
      ${presidi ? '<div style="font-size:12px;color:var(--m)">Previsti: ' + esc(presidi) + '</div>' : ''}
      ${chi}
      ${typeof htmlSegnapostoPrezziRinnovo === 'function' ? htmlSegnapostoPrezziRinnovo(c.cliente_id) : ''}
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
        <button class="btn sm" data-cli="${esc(c.cliente_id)}" onclick="apriContrattoCliente(this.dataset.cli)">Apri contratto</button>
        ${puoRegistrareRinnovo() ? `<button class="btn sm p" data-cli="${esc(c.cliente_id)}" onclick="apriRinnovoContratto(this.dataset.cli,'rinnovato')">✅ Rinnovato</button>
        <button class="btn sm" data-cli="${esc(c.cliente_id)}" onclick="apriRinnovoContratto(this.dataset.cli,'non_rinnovato')">❌ Non rinnovato</button>` : ''}
      </div>
    </div>`;
  }).join('');

  box.innerHTML = `
    <div class="tit-section" style="margin-top:14px">📄 Contratti in scadenza (${contratti.length})</div>
    <div class="rap-list-card" style="margin-bottom:14px">
      <div style="font-size:12px;color:var(--m);margin-bottom:4px">${esc(aiuti[ROLE] || '')}</div>
      ${righe}
    </div>
  `;
  // F16.44 (sql/122): riga «🏷️ Prezzi al rinnovo» di ogni contratto (js/145)
  if (typeof caricaPrezziRinnovoScadenza === 'function') {
    caricaPrezziRinnovoScadenza(contratti).catch(function(e) { console.warn('Prezzi al rinnovo:', e); });
  }
}

// =====================================================================
// F16.40 — CONTRATTO ATTIVO CON SOGLIA DI VALORE (sql/118; decisioni di
// Toli D1 e T3; vincoli di Erika del 03-07/12/2026).
// Il contratto resta in clienti_periodicita (D1: nessuna tabella nuova, la
// tabella "contratti" non si usa). Con sql/118, nella scheda del cliente
// (tab Periodicità):
//   - Tipo di contratto (manutenzione, accordo quadro, subappalto
//     continuativo, appalto pubblico), Valore annuo (€ senza IVA) e il
//     Contratto firmato (file nel bucket documenti-clienti, cartella
//     <cliente>/contratto/). Li scrivono titolare e segreteria con
//     "Salva periodicità"; NON sono obbligatori (solo avvisi). Gli altri
//     ruoli li vedono (il capo tecnico senza il valore: non vede i prezzi).
//   - Riquadro "🏷️ Fascia del cliente" letto da fascia_cliente(cliente) del
//     database, l'unica fonte: Cliente / Non cliente con i motivi e gli
//     avvisi. Vale SOLO per i prodotti con la fascia accesa e la sola
//     fornitura (T3): lavori e manutenzioni restano al prezzo del
//     preventivo o del contratto. La usa anche il DDT (js/42).
//   - Senza valore annuo (tutti i contratti di oggi) la fascia segue la
//     regola di prima (contratto attivo e non scaduto = Cliente) con
//     l'avviso «valore annuo da scrivere»: nessun cliente cambia fascia
//     da un giorno all'altro.
//   - Insoluto: solo un avviso, gli interventi non cambiano (decide il
//     titolare).
// Il sito sa che sql/118 c'è dalla regola insoluto_non_cliente_gg (regole
// lette al login): senza sql/118 nessuna richiesta in più e tutto come prima.
// =====================================================================
const TIPI_CONTRATTO = {
  manutenzione: 'Manutenzione',
  accordo_quadro: 'Accordo quadro',
  subappalto_continuativo: 'Subappalto continuativo',
  appalto_pubblico: 'Appalto pubblico'
};
const RUOLI_CONTRATTO_SOGLIA = ['titolare', 'segreteria'];
// Chi vede la fascia: chi vede i prezzi (come prezzi_contratto_cliente, sql/44)
const RUOLI_FASCIA_CLIENTE = ['titolare', 'segreteria', 'commerciale', 'contabile', 'rappresentante'];
const fasciaClienteCache = {}; // cliente -> risultato di fascia_cliente | null (lettura non riuscita)

// sql/118 eseguito? Dalla regola insoluto_non_cliente_gg, senza richieste.
function contrattoSogliaPronto() {
  return !!(typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe.insoluto_non_cliente_gg);
}

function puoScrivereContrattoSoglia() {
  return RUOLI_CONTRATTO_SOGLIA.includes(ROLE);
}

function puoLeggereFasciaCliente() {
  return RUOLI_FASCIA_CLIENTE.includes(ROLE) && typeof canSeePrezzi === 'function' && canSeePrezzi();
}

function euroContratto(n) {
  return typeof euro === 'function' ? euro(n) : (Number(n) || 0).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
}

// Fascia del cliente dal database (fascia_cliente di sql/118). null = sql/118
// non eseguito, ruolo senza prezzi o lettura non riuscita (si usa la regola
// di prima). forza = rilegge anche se già letta.
async function fasciaClienteContratto(cliId, forza) {
  if (!cliId || !contrattoSogliaPronto() || !puoLeggereFasciaCliente()) return null;
  if (!forza && Object.prototype.hasOwnProperty.call(fasciaClienteCache, cliId)) return fasciaClienteCache[cliId];
  const { data, error } = await db.rpc('fascia_cliente', { p_cliente_id: cliId });
  if (error) {
    console.warn('Fascia del cliente:', error.message);
    delete fasciaClienteCache[cliId]; // si riprova la prossima volta
    return null;
  }
  fasciaClienteCache[cliId] = data || null;
  return fasciaClienteCache[cliId];
}

// Solo dalla memoria (per i conti sincroni del DDT): undefined = non letta.
function fasciaClienteInMemoria(cliId) {
  return cliId && Object.prototype.hasOwnProperty.call(fasciaClienteCache, cliId) ? fasciaClienteCache[cliId] : undefined;
}

// Campi del contratto nella scheda (prima del preventivo del contratto).
function htmlContrattoSoglia(cliId, perio) {
  perio = perio || {};
  if (!contrattoSogliaPronto() && !Object.prototype.hasOwnProperty.call(perio, 'valore_annuo')) return '';
  const scrive = puoScrivereContrattoSoglia();
  const prezzi = typeof canSeePrezzi === 'function' && canSeePrezzi();
  const tipo = perio.tipo_contratto || 'manutenzione';
  const valore = perio.valore_annuo !== null && perio.valore_annuo !== undefined ? Number(perio.valore_annuo) : null;
  const dis = scrive ? '' : ' disabled';
  const opzioni = Object.keys(TIPI_CONTRATTO).map(function(k) {
    return '<option value="' + esc(k) + '"' + (k === tipo ? ' selected' : '') + '>' + esc(TIPI_CONTRATTO[k]) + '</option>';
  }).join('');
  let h = '<div id="perio-soglia-box" style="margin-top:10px"><div class="fr">' +
    '<div class="f"><label for="perio-tipo-contratto">Tipo di contratto</label>' +
    '<select id="perio-tipo-contratto" data-originale="' + esc(tipo) + '" style="width:100%"' + dis + '>' + opzioni + '</select></div>';
  if (prezzi) {
    h += '<div class="f"><label for="perio-valore-annuo">Valore annuo (€ senza IVA)</label>' +
      '<input type="number" id="perio-valore-annuo" min="0" max="10000000" step="0.01" inputmode="decimal" placeholder="Da scrivere"' +
      ' data-originale="' + (valore === null ? '' : esc(String(valore))) + '" value="' + (valore === null ? '' : esc(String(valore))) + '"' + dis + '></div>';
  }
  h += '</div>';
  h += '<div class="f"><label' + (scrive ? ' for="perio-documento-file"' : '') + '>Contratto firmato</label>';
  if (perio.documento_firmato_path) {
    h += '<div style="margin-bottom:6px"><button class="btn sm" type="button" data-path="' + esc(perio.documento_firmato_path) + '" onclick="apriContrattoFirmato(this.dataset.path)">📄 Apri il contratto firmato</button></div>';
  } else {
    h += '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Non ancora caricato.</div>';
  }
  if (scrive) {
    h += '<input type="file" id="perio-documento-file" accept=".pdf,image/*" style="width:100%;font-size:12px">' +
      '<div style="font-size:11px;color:var(--m);margin-top:4px">' + (perio.documento_firmato_path ? 'Scegli un file solo per sostituirlo. ' : '') +
      'Tipo, valore e file si salvano con "Salva periodicità". Non sono obbligatori.</div>';
  }
  h += '</div><div id="perio-fascia-box"></div></div>';
  return h;
}

async function apriContrattoFirmato(path) {
  if (!path) return;
  const { data, error } = typeof firmaFile === 'function'
    ? await firmaFile('documenti-clienti', path, 3600)
    : await db.storage.from('documenti-clienti').createSignedUrl(path, 3600);
  if (error || !data || !data.signedUrl) { toast('Contratto firmato non disponibile: ' + ((error && error.message) || 'file non trovato'), 'err'); return; }
  window.open(data.signedUrl, '_blank', 'noopener');
}

function htmlFasciaCliente(f) {
  if (!f) return '';
  const cliente = f.fascia === 'cliente';
  const motivi = (f.motivi || []).map(function(m) { return '<li>' + esc(m) + '</li>'; }).join('');
  const avvisi = (f.avvisi || []).map(function(a) { return '<div class="al2 w" style="margin-top:6px;font-size:12px">⚠️ ' + esc(a) + '</div>'; }).join('');
  const c = f.contratto || {};
  const dettagli = [];
  if (c.valore_annuo !== null && c.valore_annuo !== undefined) dettagli.push('valore annuo ' + euroContratto(c.valore_annuo) + ' (soglia ' + euroContratto(f.soglia) + ')');
  if (f.prima_fattura) dettagli.push('prima fattura n. ' + (f.prima_fattura.numero || '—') + (f.prima_fattura.incassata ? ' incassata' : ' da incassare'));
  return '<div class="al2 ' + (cliente ? 'ok' : 'e') + '" style="margin-top:4px">🏷️ <b>Fascia del cliente: ' + esc(f.etichetta || (cliente ? 'Cliente' : 'Non cliente')) + '</b>' +
    (dettagli.length ? '<br><span style="font-size:12px">' + esc(dettagli.join(' · ')) + '</span>' : '') +
    (motivi ? '<ul style="margin:6px 0 0 18px;font-size:12px">' + motivi + '</ul>' : '') +
    '<div style="font-size:11px;margin-top:6px;opacity:.85">Vale solo per i prodotti con la fascia e la sola fornitura (DDT dal catalogo). Lavori e manutenzioni restano al prezzo del preventivo o del contratto.</div></div>' +
    avvisi;
}

// Riquadro della fascia nella scheda (dopo i campi del contratto).
async function caricaFasciaClienteScheda(cliId, perio) {
  const box = ge('perio-fascia-box');
  if (!box) return;
  if (!perio || !perio.id || !contrattoSogliaPronto() || !puoLeggereFasciaCliente()) { box.innerHTML = ''; return; }
  const f = await fasciaClienteContratto(cliId, true);
  if (!ge('perio-fascia-box')) return;
  box.innerHTML = f ? htmlFasciaCliente(f) : '<div style="font-size:12px;color:var(--m)">Fascia del cliente non letta: riprova più tardi.</div>';
}

// Da completaPayloadContratto: aggiunge al salvataggio solo i campi cambiati.
async function completaPayloadContrattoSoglia(payload) {
  if (!puoScrivereContrattoSoglia() || !ge('perio-soglia-box')) return true;
  const tipo = ge('perio-tipo-contratto');
  if (tipo && TIPI_CONTRATTO[tipo.value] && tipo.value !== (tipo.dataset.originale || 'manutenzione')) payload.tipo_contratto = tipo.value;
  const val = ge('perio-valore-annuo');
  if (val) {
    const testo = String(val.value || '').trim().replace(',', '.');
    const prima = val.dataset.originale === '' ? null : Number(val.dataset.originale);
    if (testo === '') {
      if (prima !== null) payload.valore_annuo = null;
    } else {
      const n = Number(testo);
      if (!isFinite(n) || n < 0 || n > 10000000) {
        toast('Valore annuo non valido: un importo da 0 a 10.000.000 €', 'err');
        val.focus();
        return false;
      }
      const arrotondato = Math.round(n * 100) / 100;
      if (prima === null || Math.abs(prima - arrotondato) >= 0.005) payload.valore_annuo = arrotondato;
    }
  }
  const input = ge('perio-documento-file');
  const file = input && input.files && input.files[0];
  if (file) {
    if (file.size > 15 * 1024 * 1024) { toast('Il contratto firmato supera 15 MB', 'err'); return false; }
    const path = payload.cliente_id + '/contratto/' + Date.now() + '_' + String(file.name).replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120);
    const up = await db.storage.from('documenti-clienti').upload(path, file, { upsert: false, contentType: file.type || 'application/pdf' });
    if (up.error) { toast('Contratto firmato non caricato: ' + up.error.message, 'err'); return false; }
    payload.documento_firmato_path = path;
  }
  delete fasciaClienteCache[payload.cliente_id];
  return true;
}

// Dashboard "Contratti in scadenza": valore annuo accanto alla fine (solo
// con sql/118 e per chi vede i prezzi).
function testoValoreContrattoScadenza(c) {
  if (!contrattoSogliaPronto() || !(typeof canSeePrezzi === 'function' && canSeePrezzi()) || !c || !Object.prototype.hasOwnProperty.call(c, 'valore_annuo')) return '';
  const tipo = c.tipo_contratto && c.tipo_contratto !== 'manutenzione' ? (TIPI_CONTRATTO[c.tipo_contratto] || c.tipo_contratto) + ' · ' : '';
  return tipo + (c.valore_annuo === null || c.valore_annuo === undefined ? 'valore annuo da scrivere' : 'valore annuo ' + euroContratto(c.valore_annuo));
}
