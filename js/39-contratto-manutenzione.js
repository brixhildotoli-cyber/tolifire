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
// F22.15 (sql/370): «📦 Abbonamento annuo della sede» (proposta, PDF, firma,
// rinnovo tacito) in fondo al file; nei Contratti in scadenza la riga del
// rinnovo da solo.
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
  // F22.15 (sql/370): riquadro «📦 Abbonamento annuo della sede» in cima (senza sql/370 vuoto)
  box.innerHTML = '<div id="perio-abbonamento-box"></div>' + htmlSoglia + htmlPreventivo + htmlBloccati + htmlRinnovoPrezzi + '<div id="perio-rinnovo-box" style="margin-top:12px"></div>';
  // F22.2 (sql/358, js/05): «⚠️ Reclamo sul contratto»
  if (perio.id && typeof aggiungiBottoneReclamo === 'function') {
    aggiungiBottoneReclamo(box, { cliente: cliId, contratto: perio.id }, '⚠️ Reclamo sul contratto').catch(function(e) { console.warn('Reclamo sul contratto:', e); });
  }
  await caricaRinnovoContrattoScheda(cliId, perio);
  if (htmlSoglia && typeof caricaFasciaClienteScheda === 'function') await caricaFasciaClienteScheda(cliId, perio);
  if (htmlBloccati) await caricaPrezziBloccatiScheda(cliId);
  if (htmlRinnovoPrezzi) await caricaPrezziRinnovoScheda(cliId);
  try { await caricaAbbonamentoSede(cliId, perio); } catch (e) { console.warn('Abbonamento della sede:', e); }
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
  // F22.15: abbonamento con la durata cambiata a mano = solo una conferma, nessun blocco
  if (typeof confermaDurataAbbonamento === 'function' && !confermaDurataAbbonamento(payload)) return false;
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

  // F22.15 (sql/370): rinnovo tacito degli abbonamenti, una volta per sessione
  try { await rinnovaAbbonamentiUnaVolta(); } catch (e) { console.warn('Rinnovo degli abbonamenti:', e); }
  try { await verificaAbbonamentoSede(); } catch (e) { /* senza sql/370: lista come prima */ }

  const preavviso = giorniPreavvisoRinnovo();
  const limite = aggiungiGiorniISO(dataLocaleISO(), preavviso);

  const { data, error } = await db
    .from('clienti_periodicita')
    .select('id, cliente_id, durata_contratto, data_inizio_contratto, data_fine_contratto, presidi_contratto, preventivo_id, contratto_stato, ' +
      (typeof contrattoSogliaPronto === 'function' && contrattoSogliaPronto() ? 'tipo_contratto, valore_annuo, ' : '') + // F16.40 (sql/118)
      (typeof canoneContrattoPronto === 'function' && canoneContrattoPronto() ? 'sblocco_scaduto_fino_al, ' : '') + // F22.5 (sql/361)
      (ABBONAMENTO.attivo === true ? 'modalita_fatturazione, canone_dettaglio, ' : '') + // F22.15 (sql/370)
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
    const abbonamento = testoAbbonamentoScadenza(c); // F22.15
    if (abbonamento) dettagli.push(abbonamento);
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

// =====================================================================
// F22.15 — ABBONAMENTO ANNUO DELLA SEDE (sql/370; decisione di Toli D1:
// tutto su clienti_periodicita, modalità di fatturazione 'abbonamento').
// Per i piccoli clienti: 2 visite programmate all'anno nel giro di zona,
// fino a 3 estintori per visita, registro compreso, UNA fattura annuale
// anticipata (origine 'canone' di F22.5). Prezzo per fascia di km dalla
// base (Regole: 95 € fino a 10 km, 105 € fino a 30, 125 € fino a 45, 135 €
// fino a 60; con un agente il prezzo sale con la sua provvigione). Estintori
// in più dal buono a prezzo Cliente (js/179 chiama righeAbbonamentoBuono).
// Scheda del cliente, tab Periodicità, riquadro «📦 Abbonamento annuo della
// sede» (titolare, segreteria, rappresentante per i suoi clienti):
//   - senza contratto in vigore: la PROPOSTA (aperta da sola a chi ha fino
//     a 3 presidi nel registro): sede, km, estintori, provvigione
//     dell'agente → prezzo dal database (abbonamento_sede_proposta),
//     «📄 PDF della proposta» e «✍️ Il cliente ha firmato» (data della firma)
//     = attiva_abbonamento_sede: contratto di un anno, 2 controlli nel piano,
//     bozza della fattura annuale per la segreteria, visite nei giri;
//   - con l'abbonamento: cosa comprende, fino a quando, rinnovo tacito (con
//     il prezzo del nuovo anno quando è già calcolato) e il PDF.
// Rinnovo tacito: abbonamenti_rinnovo una volta per sessione dalla dashboard
// di titolare, segreteria e rappresentante (avviso 60 giorni prima, rinnovo
// dopo la fine senza disdetta, fattura dell'anno). La disdetta è il
// «❌ Non rinnovato» di sempre.
// Senza sql/370 (abbonamento_sede_attivo assente) nessun riquadro e nessuna
// richiesta in più dopo la prima: tutto come prima.
// =====================================================================
const RUOLI_ABBONAMENTO = ['titolare', 'segreteria', 'rappresentante'];
// Valori di partenza (gli stessi di sql/370 se una regola manca)
const ABBONAMENTO_REGOLE_BASE = {
  abbonamento_sede_10km: 95, abbonamento_sede_30km: 105, abbonamento_sede_45km: 125, abbonamento_sede_60km: 135,
  abbonamento_sede_estintori: 3, margine_minimo_totale: 29
};
const ABBONAMENTO = { attivo: null, cliId: null, perio: null, sedi: [], proposta: null, timer: null, rinnovoPromessa: null, presidi: 0 };

// sql/370 eseguito? (abbonamento_sede_attivo; senza, niente di nuovo)
async function verificaAbbonamentoSede() {
  if (ABBONAMENTO.attivo !== null) return ABBONAMENTO.attivo;
  try {
    const r = await db.rpc('abbonamento_sede_attivo');
    if (!r.error) ABBONAMENTO.attivo = r.data === true;
    else if (r.error.code === 'PGRST202' || r.error.code === '42883' || /abbonamento_sede_attivo/.test(r.error.message || '')) ABBONAMENTO.attivo = false;
    else return false;
  } catch (e) { return false; }
  return ABBONAMENTO.attivo;
}
function puoAbbonamento() { return RUOLI_ABBONAMENTO.includes(ROLE); }
function regolaAbbonamento(chiave) {
  const riga = typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe ? REGOLE_STATO.righe[chiave] : null;
  const n = riga && typeof numeroRegola === 'function' ? numeroRegola(riga.valore) : null;
  return n !== null && n !== undefined ? n : ABBONAMENTO_REGOLE_BASE[chiave];
}
function abbonamentoDelContratto(perio) {
  return !!(perio && perio.modalita_fatturazione === 'abbonamento');
}
function numeroAbbonamento(x) {
  if (x === null || x === undefined) return null;
  const t = String(x).trim().replace(/\s/g, '').replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return isFinite(n) ? n : NaN;
}
function kmAbbonamentoTesto(n) { return (Number(n) || 0).toLocaleString('it-IT', { maximumFractionDigits: 1 }); }

// Gemella di abbonamento_prezzo_calcolo (sql/370): solo per i testi (il prezzo vero lo dà il database).
function prezzoAbbonamentoSede(km, provvigione) {
  if (km === null || km === undefined || isNaN(km)) return { prezzo: null, errore: 'Scrivi i km dalla base (solo andata)' };
  const fascia = km <= 10 ? 10 : km <= 30 ? 30 : km <= 45 ? 45 : km <= 60 ? 60 : null;
  if (!fascia) return { prezzo: null, oltre_limite: true, errore: 'Sede oltre 60 km dalla base: niente abbonamento, serve il contratto di manutenzione con il giro fisso' };
  const base = regolaAbbonamento('abbonamento_sede_' + fascia + 'km');
  const p = Number(provvigione) || 0;
  if (!(p > 0)) return { prezzo: base, prezzo_base: base, fascia_km: fascia };
  const m = regolaAbbonamento('margine_minimo_totale') / 100;
  const den = 1 - m - p / 100;
  if (den <= 0.05) return { prezzo: null, errore: 'Margine più provvigione troppo alti: il prezzo non si può calcolare' };
  return { prezzo: Math.ceil(Number((base * (1 - m) / den).toFixed(6)) / 5) * 5, prezzo_base: base, fascia_km: fascia };
}

// Da caricaContrattoManutenzione: riquadro in cima al contratto.
async function caricaAbbonamentoSede(cliId, perio) {
  const box = ge('perio-abbonamento-box');
  if (!box) return;
  box.innerHTML = '';
  if (!puoAbbonamento() || !(await verificaAbbonamentoSede())) return;
  perio = perio || {};
  ABBONAMENTO.cliId = cliId; ABBONAMENTO.perio = perio; ABBONAMENTO.proposta = null;
  const oggi = dataLocaleISO();
  const inVigore = perio.data_inizio_contratto && perio.data_fine_contratto && perio.data_fine_contratto >= oggi && perio.contratto_stato !== 'non_rinnovato';
  if (abbonamentoDelContratto(perio)) { disegnaAbbonamentoAttivo(); return; }
  if (inVigore) return; // contratto normale in vigore: niente proposta
  const [rs, ri] = await Promise.all([
    db.from('sedi_cliente').select('*').eq('cliente_id', cliId).order('principale', { ascending: false }),
    db.from('impianti').select('id', { count: 'exact', head: true }).eq('cliente_id', cliId).is('eliminato_il', null)
  ]);
  if (!ge('perio-abbonamento-box') || ABBONAMENTO.cliId !== cliId) return;
  ABBONAMENTO.sedi = rs.data || [];
  ABBONAMENTO.presidi = ri.count || 0;
  disegnaPropostaAbbonamento();
}

function htmlCosaComprendeAbbonamento(max) {
  return '<ul style="margin:6px 0 6px 18px;font-size:12px">' +
    '<li>2 visite programmate all\'anno nel giro della zona (viaggio compreso)</li>' +
    '<li>fino a ' + esc(String(max)) + ' estintori controllati per visita, registro dei controlli compreso</li>' +
    '<li>una sola fattura annuale anticipata</li>' +
    '<li>estintori in più e altri presidi al prezzo Cliente; ricariche, revisioni e sostituzioni a parte</li>' +
    '<li>si rinnova da solo ogni anno (avviso 60 giorni prima con il prezzo del nuovo anno); per non rinnovare basta la disdetta entro la scadenza</li></ul>';
}

function disegnaPropostaAbbonamento() {
  const box = ge('perio-abbonamento-box');
  if (!box) return;
  const max = regolaAbbonamento('abbonamento_sede_estintori');
  const aperta = ABBONAMENTO.presidi <= max;
  const sedi = ABBONAMENTO.sedi;
  const s0 = sedi[0] || {};
  const opz = sedi.map(function(s) {
    return '<option value="' + esc(s.id) + '">' + esc((s.nome || s.tipo || 'Sede') + (s.citta ? ' · ' + s.citta : '') + (s.via ? ' · ' + s.via + (s.civico ? ' ' + s.civico : '') : '')) + '</option>';
  }).join('');
  let h = '<details id="abb-proposta" class="abb-proposta"' + (aperta ? ' open' : '') + ' style="background:var(--bl);border-radius:var(--rs);padding:10px 12px;margin:6px 0 10px">' +
    '<summary style="cursor:pointer;font-size:14px;font-weight:600">📦 Abbonamento annuo della sede' + (aperta ? ' · da proporre' : ' (per le sedi con fino a ' + max + ' estintori)') + '</summary>';
  if (!sedi.length) {
    h += '<div class="al2 w" style="margin-top:8px;font-size:12px">⚠️ Il cliente non ha sedi: aggiungi la sede (scheda del cliente) per proporre l\'abbonamento.</div></details>';
    box.innerHTML = h;
    return;
  }
  h += '<div style="font-size:12px;color:var(--m);margin:6px 0">Il cliente ha ' + ABBONAMENTO.presidi + (ABBONAMENTO.presidi === 1 ? ' presidio' : ' presidi') + ' nel registro. ' +
    (aperta ? 'Proponi l\'abbonamento: una fattura l\'anno invece di due uscite da pagare.' : 'L\'abbonamento è pensato per chi ha fino a ' + max + ' estintori.') + '</div>' +
    '<div class="fr"><div class="f"><label for="abb-sede">Sede</label><select id="abb-sede" style="width:100%" onchange="sedeAbbonamentoCambiata()">' + opz + '</select></div>' +
    '<div class="f"><label for="abb-km">Km dalla base (solo andata)</label><input type="number" id="abb-km" min="0" max="5000" step="0.1" inputmode="decimal" placeholder="Dalle mappe" value="' +
      (s0.km_base !== undefined && s0.km_base !== null ? esc(String(s0.km_base)) : '') + '" oninput="calcolaPropostaAbbonamentoPiuTardi()"></div></div>' +
    '<div class="fr"><div class="f"><label for="abb-estintori">Estintori della sede</label><input type="number" id="abb-estintori" min="1" max="100" step="1" inputmode="numeric" placeholder="Quanti" oninput="calcolaPropostaAbbonamentoPiuTardi()"></div>' +
    '<div class="f"><label for="abb-provv">Provvigione dell\'agente % (solo se il cliente è di un agente)</label><input type="number" id="abb-provv" min="0" max="50" step="0.5" inputmode="decimal" placeholder="Nessun agente" oninput="calcolaPropostaAbbonamentoPiuTardi()"></div></div>' +
    '<div id="abb-risultato" style="margin-top:4px"></div>' +
    htmlCosaComprendeAbbonamento(max) +
    '<div class="fr" style="align-items:flex-end"><div class="f"><label for="abb-firma">Data della firma</label><input type="date" id="abb-firma" value="' + esc(dataLocaleISO()) + '"></div>' +
    '<div class="f" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" type="button" onclick="pdfAbbonamentoSede(false)">📄 PDF della proposta</button>' +
    '<button class="btn sm p" type="button" id="abb-firma-btn" onclick="firmaAbbonamentoSede(this)">✍️ Il cliente ha firmato</button></div></div>' +
    '<div style="font-size:11px;color:var(--m);margin-top:4px">Alla firma: contratto di un anno, 2 controlli nel piano, fattura annuale in bozza per la segreteria, visite nei giri della zona.</div>' +
    '</details>';
  box.innerHTML = h;
  sedeAbbonamentoCambiata();
}

async function sedeAbbonamentoCambiata() {
  const s = ABBONAMENTO.sedi.find(function(x) { return x.id === v('abb-sede'); }) || {};
  if (s.km_base !== undefined && s.km_base !== null && ge('abb-km')) ge('abb-km').value = s.km_base;
  // estintori del registro della sede (si possono correggere: cliente nuovo = scritti a mano)
  const r = await db.from('impianti').select('id', { count: 'exact', head: true })
    .eq('cliente_id', ABBONAMENTO.cliId).eq('tipo', 'estintore').is('eliminato_il', null).or('sede_id.eq.' + s.id + ',sede_id.is.null');
  if (ge('abb-estintori') && !r.error && r.count > 0) ge('abb-estintori').value = r.count;
  calcolaPropostaAbbonamento();
}

function calcolaPropostaAbbonamentoPiuTardi() {
  clearTimeout(ABBONAMENTO.timer);
  ABBONAMENTO.timer = setTimeout(calcolaPropostaAbbonamento, 400);
}

async function calcolaPropostaAbbonamento() {
  const el = ge('abb-risultato');
  if (!el) return;
  const km = numeroAbbonamento(v('abb-km'));
  const provv = numeroAbbonamento(v('abb-provv'));
  if (km === null || isNaN(km)) {
    ABBONAMENTO.proposta = null;
    el.innerHTML = '<div class="al2 i" style="font-size:12px">ℹ️ Scrivi i km della sede dalla base (dalle mappe, solo andata): il prezzo lo calcola il gestionale.</div>';
    return;
  }
  const { data, error } = await db.rpc('abbonamento_sede_proposta', { p_cliente_id: ABBONAMENTO.cliId, p_sede_id: v('abb-sede') || null,
    p_km: km, p_provvigione: provv !== null && !isNaN(provv) ? provv : null });
  if (!ge('abb-risultato')) return;
  if (error) { ABBONAMENTO.proposta = null; el.innerHTML = '<div class="al2 e" style="font-size:12px">⛔ ' + esc(error.message) + '</div>'; return; }
  ABBONAMENTO.proposta = data;
  const est = numeroAbbonamento(v('abb-estintori'));
  const max = data.estintori_max || regolaAbbonamento('abbonamento_sede_estintori');
  const motivi = (data.motivi || []).filter(function(m) { return !/^Nel registro ci sono/.test(m); });
  if (est !== null && !isNaN(est) && est > max) motivi.push('Con ' + est + ' estintori l\'abbonamento non c\'è (fino a ' + max + '): proponi il contratto di manutenzione.');
  else if (est === null && (data.motivi || []).some(function(m) { return /^Nel registro ci sono/.test(m); })) motivi.push(data.motivi.find(function(m) { return /^Nel registro ci sono/.test(m); }));
  el.innerHTML = (data.prezzo !== null && data.prezzo !== undefined
      ? '<div class="abb-prezzo" style="font-size:16px;font-weight:700;margin:4px 0">💶 ' + esc(euro(data.prezzo)) + ' l\'anno + IVA</div>' +
        '<div style="font-size:12px;color:var(--m)">Sede a ' + esc(kmAbbonamentoTesto(data.km)) + ' km dalla base (fascia fino a ' + esc(String(data.fascia_km)) + ' km' +
        (Number(data.provvigione_perc) > 0 ? ', con la provvigione dell\'agente del ' + esc(String(data.provvigione_perc)) + '% sul prezzo di ' + esc(euro(data.prezzo_base)) : '') + ').</div>'
      : '') +
    motivi.map(function(m) { return '<div class="al2 w" style="margin-top:6px;font-size:12px">⚠️ ' + esc(m) + '</div>'; }).join('');
}

async function firmaAbbonamentoSede(btn) {
  const p = ABBONAMENTO.proposta;
  const km = numeroAbbonamento(v('abb-km'));
  const est = numeroAbbonamento(v('abb-estintori'));
  const firma = v('abb-firma');
  if (km === null || isNaN(km)) { toast('Scrivi i km della sede dalla base', 'err'); ge('abb-km').focus(); return; }
  if (est === null || isNaN(est) || est < 1) { toast('Scrivi quanti estintori ha la sede', 'err'); ge('abb-estintori').focus(); return; }
  if (!firma) { toast('Scrivi la data della firma', 'err'); return; }
  if (!p || p.prezzo === null || p.prezzo === undefined) { toast('Prima il prezzo: controlla i km della sede', 'err'); return; }
  if (!confirm('Abbonamento annuo della sede firmato il ' + fd(firma) + ' a ' + euro(p.prezzo) + ' l\'anno + IVA?\n\nNasce il contratto di un anno con 2 visite e la fattura annuale anticipata in bozza per la segreteria.')) return;
  const provv = numeroAbbonamento(v('abb-provv'));
  btn.disabled = true;
  const testo = btn.textContent;
  btn.textContent = '⏳ Registrazione...';
  const { data, error } = await db.rpc('attiva_abbonamento_sede', { p_cliente_id: ABBONAMENTO.cliId, p_sede_id: v('abb-sede'), p_data_firma: firma,
    p_km: km, p_estintori: Math.round(est), p_provvigione: provv !== null && !isNaN(provv) ? provv : null, p_nota: null });
  btn.disabled = false;
  btn.textContent = testo;
  if (error) { toast('Abbonamento non registrato: ' + error.message, 'err'); return; }
  toast('✅ Abbonamento attivo fino al ' + fd(data.fine) + ': fattura annuale di ' + euro(data.prezzo) + ' in bozza per la segreteria' +
    (data.nei_giri > 0 ? ' · ' + data.nei_giri + (data.nei_giri === 1 ? ' visita già in un giro' : ' visite già nei giri') : ''), 'ok');
  if (typeof loadPeriodicitaCliente === 'function') await loadPeriodicitaCliente(ABBONAMENTO.cliId);
}

function disegnaAbbonamentoAttivo() {
  const box = ge('perio-abbonamento-box');
  const p = ABBONAMENTO.perio || {};
  if (!box) return;
  const d = p.canone_dettaglio || {};
  const prezzi = typeof canSeePrezzi === 'function' && canSeePrezzi();
  const max = d.estintori_max || regolaAbbonamento('abbonamento_sede_estintori');
  const rinnovo = p.data_fine_contratto ? aggiungiGiorniISO(p.data_fine_contratto, 1) : null;
  const disdetto = p.contratto_stato === 'non_rinnovato';
  let h = '<div class="abb-attivo" style="background:var(--bl);border-radius:var(--rs);padding:10px 12px;margin:6px 0 10px">' +
    '<div style="font-size:14px;font-weight:600">📦 Abbonamento annuo della sede</div>' +
    '<div style="font-size:13px;margin-top:4px">' + esc(d.sede || 'Sede') + (prezzi && p.canone_importo !== null && p.canone_importo !== undefined ? ' · <b>' + esc(euro(p.canone_importo)) + ' l\'anno + IVA</b>' : '') + '</div>' +
    '<div style="font-size:12px;color:var(--m)">Dal ' + esc(fd(p.data_inizio_contratto)) + ' al ' + esc(fd(p.data_fine_contratto)) +
      (d.firmato_il ? ' · firmato il ' + esc(fd(d.firmato_il)) + (d.firmato_da_nome ? ' (' + esc(d.firmato_da_nome) + ')' : '') : '') + '</div>' +
    htmlCosaComprendeAbbonamento(max);
  if (disdetto) {
    h += '<div class="al2 e" style="font-size:12px">❌ Disdetto: finisce il ' + esc(fd(p.data_fine_contratto)) + ' e non si rinnova.</div>';
  } else if (rinnovo) {
    const nuovo = prezzi && d.preavviso_per === p.data_fine_contratto && d.preavviso_prezzo ? ' a ' + euro(d.preavviso_prezzo) + ' l\'anno + IVA' : '';
    h += '<div class="al2 i" style="font-size:12px">🔁 Si rinnova da solo il ' + esc(fd(rinnovo)) + esc(nuovo) + ' (prezzo ricalcolato 60 giorni prima). Per non rinnovare: <b>❌ Non rinnovato</b> entro il ' + esc(fd(p.data_fine_contratto)) + '.</div>';
  }
  h += '<div style="margin-top:8px"><button class="btn sm" type="button" onclick="pdfAbbonamentoSede(true)">📄 PDF dell\'abbonamento</button></div></div>';
  box.innerHTML = h;
  sorvegliaDurataAbbonamento();
}

// PDF «Abbonamento annuo della sede»: proposta (dati della finestra) o abbonamento in corso.
async function pdfAbbonamentoSede(attivo) {
  if (!(await preparaPDF())) return;
  const p = ABBONAMENTO.perio || {};
  const d = p.canone_dettaglio || {};
  const prop = ABBONAMENTO.proposta || {};
  const cli = (typeof CLIS !== 'undefined' ? CLIS : []).find(function(c) { return c.id === ABBONAMENTO.cliId; }) || {};
  let nomeCliente = cli.ragione_sociale || prop.cliente;
  if (!nomeCliente) {
    const r = await db.from('clienti').select('ragione_sociale').eq('id', ABBONAMENTO.cliId).maybeSingle();
    nomeCliente = r.data ? r.data.ragione_sociale : 'Cliente';
  }
  const prezzo = attivo ? p.canone_importo : prop.prezzo;
  if (prezzo === null || prezzo === undefined) { toast('Prima il prezzo: scrivi i km della sede', 'err'); return; }
  const sede = attivo ? d.sede : (prop.sede || (function() { const s = ABBONAMENTO.sedi.find(function(x) { return x.id === v('abb-sede'); }) || {}; return [s.via, s.civico, s.citta].filter(Boolean).join(' '); })());
  const max = (attivo ? d.estintori_max : prop.estintori_max) || regolaAbbonamento('abbonamento_sede_estintori');
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const margine = 16, utile = 210 - margine * 2;
  let y = intestazionePdfToli(doc, { dicitura: attivo ? 'Abbonamento' : 'Proposta' });
  const riga = function(testo, opz) {
    opz = opz || {};
    doc.setFont('helvetica', opz.grassetto ? 'bold' : 'normal');
    doc.setFontSize(opz.dim || 10);
    doc.splitTextToSize(String(testo), utile - (opz.rientro || 0)).forEach(function(t) {
      if (y > 275) { doc.addPage(); y = 20; }
      doc.text(t, margine + (opz.rientro || 0), y);
      y += (opz.dim || 10) * 0.45;
    });
    y += opz.dopo || 1.5;
  };
  riga('Abbonamento annuo della sede', { grassetto: true, dim: 16, dopo: 4 });
  riga('Cliente: ' + nomeCliente, { grassetto: true });
  if (sede) riga('Sede: ' + sede);
  if (attivo && p.data_inizio_contratto) riga('Periodo: dal ' + fd(p.data_inizio_contratto) + ' al ' + fd(p.data_fine_contratto));
  y += 3;
  riga('Cosa comprende', { grassetto: true, dim: 12, dopo: 2 });
  ['2 visite programmate all\'anno di controllo periodico dei presidi antincendio, nel giro della zona (viaggio compreso).',
    'Fino a ' + max + ' estintori controllati in ogni visita.',
    'Registro dei controlli aggiornato a ogni visita.',
    'Una sola fattura annuale anticipata.'].forEach(function(t) { riga('•  ' + t, { rientro: 2 }); });
  y += 3;
  riga('Prezzo', { grassetto: true, dim: 12, dopo: 2 });
  riga(euro(prezzo) + ' l\'anno + IVA.', { grassetto: true, dim: 12 });
  riga('Estintori oltre i ' + max + ' e altri presidi: al prezzo Cliente del listino in vigore. Ricariche, revisioni, sostituzioni e lavori straordinari a parte, su preventivo.');
  y += 3;
  riga('Durata, rinnovo e disdetta', { grassetto: true, dim: 12, dopo: 2 });
  riga('L\'abbonamento dura un anno dalla firma e si rinnova da solo di anno in anno. 60 giorni prima della scadenza comunichiamo il prezzo del nuovo anno. Per non rinnovare basta la disdetta entro la scadenza.');
  riga('Pagamento: fattura annuale anticipata alla firma e, per gli anni seguenti, all\'inizio di ogni nuovo anno.');
  y += 14;
  if (y > 250) { doc.addPage(); y = 30; }
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  doc.text('Data ____________________', margine, y);
  doc.text('Per accettazione (timbro e firma del cliente)', 210 - margine, y, { align: 'right' });
  doc.line(210 - margine - 75, y + 14, 210 - margine, y + 14);
  if (typeof piedePdfToli === 'function') piedePdfToli(doc, { sinistra: 'Abbonamento annuo della sede' });
  const nome = (typeof nomeFilePdfPulito === 'function' ? nomeFilePdfPulito('Abbonamento annuo della sede ' + nomeCliente) : 'Abbonamento_annuo_della_sede') + '.pdf';
  doc.save(nome);
}

// Durata del contratto cambiata a mano su un abbonamento (dura sempre un anno e si rinnova da
// solo): avviso giallo vicino al riquadro e conferma al salvataggio, mai un blocco.
function contrattoAncoraAbbonamento() {
  const sel = ge('perio-modalita-abbonamento');
  return abbonamentoDelContratto(ABBONAMENTO.perio) && !ge('perio-modalita') && (!sel || sel.value === 'abbonamento');
}
function sorvegliaDurataAbbonamento() {
  const pd = ge('perio-durata');
  if (!pd) return;
  if (!pd.dataset.abbonamento) {
    pd.dataset.abbonamento = '1';
    pd.addEventListener('change', sorvegliaDurataAbbonamento);
  }
  const box = ge('perio-abbonamento-box');
  const vecchio = ge('abb-durata-avviso');
  if (vecchio) vecchio.remove();
  if (!box || !contrattoAncoraAbbonamento() || !pd.value || pd.value === 'annuale') return;
  box.insertAdjacentHTML('beforeend', '<div id="abb-durata-avviso" class="al2 w" style="font-size:12px;margin:4px 0 8px">⚠️ L\'abbonamento annuo della sede dura un anno e si rinnova da solo: con una durata diversa le date del contratto non sono più quelle dell\'abbonamento (fattura e visite restano annuali). Se il cliente vuole un contratto più lungo, cambia la modalità di fatturazione.</div>');
}
function confermaDurataAbbonamento(payload) {
  if (!payload || !payload.durata_contratto || payload.durata_contratto === 'annuale' || !contrattoAncoraAbbonamento()) return true;
  if (ABBONAMENTO.perio && ABBONAMENTO.perio.durata_contratto === payload.durata_contratto) return true;
  return confirm('Questo contratto è un abbonamento annuo della sede: dura un anno e si rinnova da solo.\n' +
    'Hai scelto una durata diversa: fattura e visite restano annuali.\n\nSalvare lo stesso?');
}

// Rinnovo tacito, avviso 60 giorni prima e fattura dell'anno: una volta per sessione.
// Chi arriva mentre il rinnovo è in corso (dashboard della segreteria e Contratti in
// scadenza insieme) aspetta la stessa promessa: righe dell'abbonamento sempre complete.
function rinnovaAbbonamentiUnaVolta() {
  if (!ABBONAMENTO.rinnovoPromessa) ABBONAMENTO.rinnovoPromessa = rinnovaAbbonamentiOra();
  return ABBONAMENTO.rinnovoPromessa;
}
async function rinnovaAbbonamentiOra() {
  if (!(await verificaAbbonamentoSede()) || !puoAbbonamento()) return;
  const { data, error } = await db.rpc('abbonamenti_rinnovo');
  if (error) { console.warn('Rinnovo degli abbonamenti:', error.message); return; }
  if (data && (data.rinnovati > 0 || data.fatture > 0) && ROLE !== 'rappresentante') {
    toast('🔁 Abbonamenti della sede: ' + (data.rinnovati > 0 ? data.rinnovati + ' rinnovati da soli, ' : '') + data.fatture + (data.fatture === 1 ? ' fattura annuale' : ' fatture annuali') + ' in bozza da emettere', 'ok');
  }
}

// Riga di «Contratti in scadenza» per un abbonamento
function testoAbbonamentoScadenza(c) {
  if (!abbonamentoDelContratto(c)) return '';
  const d = c.canone_dettaglio || {};
  const prezzo = typeof canSeePrezzi === 'function' && canSeePrezzi() && d.preavviso_per === c.data_fine_contratto && d.preavviso_prezzo
    ? ' a ' + euro(d.preavviso_prezzo) : '';
  return '📦 abbonamento della sede: si rinnova da solo il ' + fd(aggiungiGiorniISO(c.data_fine_contratto, 1)) + prezzo + ' (per non rinnovare: ❌ Non rinnovato entro il ' + fd(c.data_fine_contratto) + ')';
}

// Buono → bozza della fattura (js/179): visita, registro e fino a 3 estintori sono
// nella fattura annuale; gli estintori in più a prezzo Cliente.
async function righeAbbonamentoBuono(out, d, s) {
  const det = (d.contratto && d.contratto.canone_dettaglio) || {};
  const max = Number(det.estintori_max) || regolaAbbonamento('abbonamento_sede_estintori');
  const nota = 'Abbonamento annuo della sede: visita, registro e fino a ' + max + ' estintori sono già nella fattura annuale. ';
  out.minimo = null;
  const nEst = (d.controllati || []).filter(function(p) { return p.tipo === 'estintore'; }).length;
  const inizio = 'Controllo periodico ' + (typeof nomeTipoPresidio === 'function' ? nomeTipoPresidio('estintore') : 'Estintori').toLowerCase();
  for (const r of out.righe) {
    if (r.f229 === 'uscita') {
      r.incl = false;
      r.nota = nota + 'Il diritto di uscita non si fattura.';
      continue;
    }
    if (r.f229 !== 'presidi' || String(r.descrizione || '').indexOf(inizio) !== 0) continue;
    if (nEst <= max) {
      r.incl = false;
      r.descrizione = r.descrizione + ': compresi nell\'abbonamento';
      r.nota = nota + 'Non si fattura.';
      continue;
    }
    const extra = nEst - max;
    const pc = await prezzoClienteControlloEstintore().catch(function() { return null; });
    const prezzo = pc ? pc.prezzo : (Number(r.prezzo_unitario) || 0);
    r.quantita = extra;
    r.prezzo_unitario = prezzo; r.prezzoProposto = prezzo;
    r.origine = 'scheda'; r.fonte_prezzo = null;
    r.incl = prezzo > 0;
    r.descrizione = 'Controllo periodico estintori del ' + fd(s.data_intervento) + ': ' + extra + (extra === 1 ? ' estintore' : ' estintori') + ' oltre i ' + max + ' compresi nell\'abbonamento';
    r.nota = nota + (prezzo > 0 ? 'Gli estintori in più a prezzo Cliente' + (pc ? ' (' + (pc.codice ? pc.codice + ' ' : '') + pc.articolo + ')' : '') + '.'
      : 'Nessun prezzo Cliente nel catalogo per il controllo degli estintori: scrivi il prezzo e spunta la riga.');
  }
  return out;
}

// Prezzo Cliente del controllo degli estintori: prima i prodotti con la fascia
// (js/179), poi tutto il catalogo con il prezzo cliente.
async function prezzoClienteControlloEstintore() {
  const scegli = function(elenco) {
    const p = typeof migliorePerTipo === 'function' ? migliorePerTipo(elenco.filter(function(x) { return Number(x.prezzo_cliente) > 0 && x.attivo !== false; }),
      'estintore', function(x) { return x.articolo; }) : null;
    return p ? { prezzo: Math.round(Number(p.prezzo_cliente) * 100) / 100, articolo: p.articolo, codice: p.codice } : null;
  };
  const conFascia = typeof prodottiFasciaControlli === 'function' && typeof fascePronte === 'function' && fascePronte() ? scegli(await prodottiFasciaControlli()) : null;
  if (conFascia) return conFascia;
  const r = await db.from('prodotti_catalogo').select('*').gt('prezzo_cliente', 0).ilike('articolo', '%estint%').limit(300);
  return r.error ? null : scegli(r.data || []);
}
