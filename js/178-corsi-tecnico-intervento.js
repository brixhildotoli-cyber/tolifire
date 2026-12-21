// ── F22.6 — CORSI E VISITE ASSEGNANDO UN TECNICO A UN INTERVENTO ─────────
// Piano del titolare: assegnando un tecnico a un intervento il gestionale
// controlla corsi e visite (matrice F19.3: lavori in quota per gli evacuatori
// di fumo, spazi confinati per le riserve idriche) «con lo stesso blocco di
// F19.9». F19.9 per decisione di Erika del 16/11 è SOLO AVVISO, anche per i
// corsi di legge (regola di Erika: «obbligatorio» = avviso giallo o conferma,
// nessun blocco nuovo): qui quindi avviso giallo nella finestra e conferma
// al salvataggio. NESSUN SQL nuovo.
//   - Corsi richiesti dall'intervento: presidi della SEDE (senza sede nessun
//     presidio: evacuatore_fumi → lavori_quota; riserva idrica, vasca di
//     accumulo, serbatoio, cisterna nell'ubicazione o nel modello SOLO di
//     pompe antincendio e sprinkler → spazi_confinati) e parole intere nelle
//     note e nei materiali dell'intervento (le stesse più evacuatore,
//     lucernario → lavori_quota, e le parole dei corsi del catalogo,
//     corsi_catalogo.parole_preventivo di sql/156: PLE, ponteggio, gru…).
//     Solo corsi attivi per le persone.
//   - Tecnico: documenti in vigore (documenti_team_subappalti, sql/32) validi
//     alla data dell'intervento; visita di idoneità scaduta o «non idonea»
//     (idoneita_persone di sql/153) sempre, visita non registrata solo se
//     l'intervento richiede un corso.
//   - Dove: finestra dell'intervento (m-odl: avviso sotto il tecnico e
//     conferma in saveOdl), finestra del calendario (m-cal-edit, js/12),
//     trascinamento nel calendario settimanale del capo tecnico (ctDrop),
//     Piano mensile (schedulaOdl, riprogrammaOdlPiano, schedulaRipartenzaPiano)
//     e «Cambia tecnico» (aggiornaOdlPiano, con Annulla torna il tecnico di
//     prima), richiesta del cliente (pianificaDaTicket) e intervento in
//     garanzia (creaInterventoGaranzia, js/42). Solo quando il tecnico cambia
//     (o l'intervento è nuovo). Il riquadro di m-odl si svuota a ogni
//     apertura (setModalMode); doppio tocco su «Crea intervento» = una volta.
// Ruoli: titolare, segreteria, capo tecnico (leggono i documenti del team).
// Senza sql/32 o con un errore di lettura: nessun avviso, tutto come prima.

const CORSI_INTERVENTO = { ruoli: ['titolare', 'informatico', 'segreteria', 'capo_tecnico'] };
const CORSI_PER_PRESIDIO = { evacuatore_fumi: ['lavori_quota'] };
const PAROLE_CORSI_SERVICE = {
  lavori_quota: ['evacuatore', 'evacuatori', 'lucernario', 'lucernari', 'lavori in quota', 'in copertura'],
  spazi_confinati: ['riserva idrica', 'riserve idriche', 'vasca di accumulo', 'vasche di accumulo', 'serbatoio', 'serbatoi',
    'cisterna', 'cisterne', 'spazio confinato', 'spazi confinati']
};
// Parole cercate nell'ubicazione e nel modello dei presidi: SOLO per i tipi
// pertinenti (correzione del controllo: un estintore nel «Locale serbatoio
// gasolio» non chiede gli spazi confinati).
const PAROLE_PRESIDI_PERTINENTI = {
  spazi_confinati: { tipi: ['pompa_antincendio', 'sprinkler'], parole: PAROLE_CORSI_SERVICE.spazi_confinati }
};

function regexParolaCorsoIntervento(parola) {
  if (typeof regexParolaCorso === 'function') return regexParolaCorso(parola);
  const p = String(parola || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(^|[^\\p{L}\\p{N}])' + p + '(?=$|[^\\p{L}\\p{N}])', 'iu');
}

// Corsi del catalogo (sql/152) o, senza, la costante di js/30.
async function corsiCatalogoIntervento() {
  const mappa = {};
  let righe = null;
  try { if (typeof caricaCatalogoCorsi === 'function' && (await caricaCatalogoCorsi())) righe = CATALOGO_CORSI.righe || []; } catch (e) { righe = null; }
  if (righe && righe.length) {
    righe.forEach(function(c) {
      mappa[c.codice] = { nome: c.nome, legge: !!c.obbligo_legge, attivo: c.attivo !== false, per: c.per, parole: c.parole_preventivo || [] };
    });
  } else if (typeof TIPI_DOCUMENTO_TEAM_SUBAPPALTI !== 'undefined') {
    TIPI_DOCUMENTO_TEAM_SUBAPPALTI.forEach(function(t) {
      mappa[t.id] = { nome: t.nome, legge: !!t.obbligo_legge, attivo: t.attivo !== false, per: t.per, parole: [] };
    });
  }
  return mappa;
}

function nomeTecnicoIntervento(id) {
  const u = (typeof UTENTI !== 'undefined' && UTENTI ? UTENTI : []).find(function(x) { return x.id === id; });
  return u ? [u.nome, u.cognome].filter(Boolean).join(' ') : 'il tecnico';
}

// o: { tecnicoId, clienteId, sedeId, data, testi: [] }
// → { problemi: [{ testo, legge }], richiesti: [...] } oppure null (non verificabile)
async function controllaCorsiTecnicoIntervento(o) {
  if (!o || !o.tecnicoId || !o.clienteId || typeof ROLE === 'undefined' || !CORSI_INTERVENTO.ruoli.includes(ROLE)) return null;
  if (typeof verificaTeamSubappaltiDisponibili !== 'function' || !(await verificaTeamSubappaltiDisponibili())) return null;
  const data = o.data || dataLocaleISO();
  const catalogo = await corsiCatalogoIntervento();

  // Presidi solo con la sede: senza sede non si guardano i presidi di tutto il cliente
  let presidi = [];
  if (o.sedeId) {
    const rP = await db.from('impianti').select('tipo, ubicazione, modello').eq('cliente_id', o.clienteId).eq('sede_id', o.sedeId);
    presidi = rP.error ? [] : (rP.data || []);
  }
  // Parole (del Service e del catalogo) solo nelle note e nei materiali dell'intervento
  const testi = (o.testi || []).filter(Boolean).map(String);

  const richiesti = {};   // codice → perché
  presidi.forEach(function(p) {
    (CORSI_PER_PRESIDIO[p.tipo] || []).forEach(function(c) {
      if (!richiesti[c]) richiesti[c] = String(tpl(p.tipo)).replace(/^[^\p{L}]+/u, '').toLowerCase() + ' nella sede';
    });
  });
  Object.keys(PAROLE_PRESIDI_PERTINENTI).forEach(function(c) {
    if (richiesti[c]) return;
    const regola = PAROLE_PRESIDI_PERTINENTI[c];
    presidi.filter(function(p) { return regola.tipi.includes(p.tipo); }).some(function(p) {
      const testo = [p.ubicazione, p.modello].filter(Boolean).join(' ');
      const trovata = regola.parole.find(function(w) { return regexParolaCorsoIntervento(w).test(testo); });
      if (trovata) richiesti[c] = '«' + trovata + '» in ' + String(tpl(p.tipo)).replace(/^[^\p{L}]+/u, '').toLowerCase();
      return !!trovata;
    });
  });
  const codiciParole = Object.keys(PAROLE_CORSI_SERVICE).concat(Object.keys(catalogo).filter(function(c) { return (catalogo[c].parole || []).length; }));
  codiciParole.forEach(function(c) {
    if (richiesti[c]) return;
    const parole = (PAROLE_CORSI_SERVICE[c] || []).concat((catalogo[c] && catalogo[c].parole) || []);
    const trovata = parole.find(function(w) { const r = regexParolaCorsoIntervento(w); return testi.some(function(t) { return r.test(t); }); });
    if (trovata) richiesti[c] = '«' + trovata + '»';
  });
  // Solo corsi attivi per le persone (un corso spento dal titolare non si controlla)
  Object.keys(richiesti).forEach(function(c) {
    const k = catalogo[c];
    if (k && (!k.attivo || k.per === 'impresa')) delete richiesti[c];
  });

  const rD = await db.from('documenti_team_subappalti').select('id, tipo, data_scadenza').eq('utente_id', o.tecnicoId).is('sostituito_da', null);
  if (rD.error) return null;
  const documenti = rD.data || [];
  const problemi = [];
  Object.keys(richiesti).forEach(function(c) {
    const k = catalogo[c] || { nome: c, legge: true };
    const suoi = documenti.filter(function(d) { return d.tipo === c; });
    if (suoi.some(function(d) { return !d.data_scadenza || d.data_scadenza >= data; })) return;
    const scaduto = suoi.map(function(d) { return d.data_scadenza; }).sort().pop();
    problemi.push({ legge: !!k.legge, testo: (scaduto ? k.nome + ' scaduto il ' + fd(scaduto) : 'manca ' + k.nome) +
      ' (richiesto: ' + richiesti[c] + ')' + (k.legge ? ' ⚖️ per legge' : '') });
  });

  // Visita di idoneità sanitaria (D9: il capo tecnico vede solo sì / no)
  const visite = documenti.filter(function(d) { return d.tipo === 'idoneita_sanitaria'; });
  if (visite.length) {
    if (!visite.some(function(d) { return !d.data_scadenza || d.data_scadenza >= data; })) {
      problemi.push({ legge: true, testo: 'visita di idoneità scaduta il ' + fd(visite.map(function(d) { return d.data_scadenza; }).sort().pop()) + ' ⚖️ per legge' });
    } else {
      try {
        if (typeof verificaIdoneitaDisponibile !== 'function' || (await verificaIdoneitaDisponibile())) {
          const rI = await db.rpc('idoneita_persone');
          const ids = visite.map(function(d) { return d.id; });
          if (!rI.error && (rI.data || []).some(function(r) { return ids.includes(r.documento_id) && r.idoneo === false; })) {
            problemi.push({ legge: true, testo: 'visita di idoneità: NON idoneo ⚖️ per legge' });
          }
        }
      } catch (e) { /* senza sql/153 nessun esito */ }
    }
  } else if (Object.keys(richiesti).length) {
    problemi.push({ legge: true, testo: 'visita di idoneità non registrata ⚖️ per legge' });
  }
  return { problemi: problemi, richiesti: richiesti };
}

function testoConfermaCorsi(esito, tecnicoId) {
  return '⚠️ Corsi e visite di ' + nomeTecnicoIntervento(tecnicoId) + ' per questo intervento:\n' +
    esito.problemi.map(function(p) { return '• ' + p.testo; }).join('\n') +
    (esito.problemi.some(function(p) { return p.legge; })
      ? '\n\n⚖️ Obbligo di legge: senza il corso o la visita valida il tecnico non dovrebbe fare questo intervento.'
      : '') + '\n\nAssegnarlo lo stesso?';
}

// true = si può proseguire (nessun problema, non verificabile o confermato)
async function confermaCorsiTecnicoIntervento(o) {
  let esito = null;
  try { esito = await controllaCorsiTecnicoIntervento(o); } catch (e) { console.warn('Corsi del tecnico:', e); return true; }
  if (!esito || !esito.problemi.length) return true;
  return confirm(testoConfermaCorsi(esito, o.tecnicoId));
}

async function odlPerCorsi(id) {
  if (!id) return null;
  const { data } = await db.from('ordini_lavoro').select('id, cliente_id, sede_id, tecnico_id, data_pianificata, note_per_tecnico, materiali_da_portare, note_capo_tecnico').eq('id', id).maybeSingle();
  return data || null;
}

// ── Avviso giallo nelle finestre (sotto la scelta del tecnico) ──────────
function htmlAvvisoCorsi(esito, tecnicoId, modificabile) {
  if (!esito || !esito.problemi.length) return '';
  return '🎓 <b>Corsi e visite di ' + esc(nomeTecnicoIntervento(tecnicoId)) + '</b>: ' +
    esito.problemi.map(function(p) { return esc(p.testo); }).join('; ') +
    (modificabile === false ? '.' : '. Puoi assegnarlo lo stesso: ti verrà chiesta conferma.');
}

let numeroAvvisoCorsi = 0;
async function aggiornaAvvisoCorsiFinestra(idBox, dopoId, o) {
  const dopo = ge(dopoId);
  if (!dopo) return;
  let box = ge(idBox);
  if (!box) {
    box = document.createElement('div');
    box.id = idBox;
    box.className = 'al2 w';
    box.style.cssText = 'display:none;margin:0 0 10px;font-size:13px';
    dopo.parentNode.insertBefore(box, dopo.nextSibling);
  }
  const n = ++numeroAvvisoCorsi;
  let esito = null;
  try { esito = await controllaCorsiTecnicoIntervento(o); } catch (e) { esito = null; }
  if (n !== numeroAvvisoCorsi) return;  // scelta cambiata nel frattempo
  const html = htmlAvvisoCorsi(esito, o.tecnicoId, o.modificabile);
  box.innerHTML = html;
  box.style.display = html ? 'block' : 'none';
}

function avvisoCorsiFinestraIntervento() {
  if (!ge('mo5')) return;
  return aggiornaAvvisoCorsiFinestra('mo-corsi-avviso', 'mo-tecnico-field', {
    tecnicoId: v('mo5'), clienteId: v('mo1'), sedeId: v('mo-sede') || null, data: v('mo3') || null,
    testi: [v('mo6'), v('mo-materiali'), v('mo-note-cap')]
  });
}

async function avvisoCorsiFinestraCalendario(id) {
  if (!ge('ce-tec')) return;
  const odl = await odlPerCorsi(id);
  if (!odl) return;
  const campo = ge('ce-tec').closest('.f');
  if (campo && !campo.id) campo.id = 'ce-tecnico-field';
  return aggiornaAvvisoCorsiFinestra('ce-corsi-avviso', 'ce-tecnico-field', {
    tecnicoId: v('ce-tec'), clienteId: odl.cliente_id, sedeId: (ge('ce-sede') ? v('ce-sede') : odl.sede_id) || null,
    data: v('ce-data') || null, testi: [v('ce-note'), odl.materiali_da_portare, odl.note_capo_tecnico],
    modificabile: !ge('ce-tec').disabled
  });
}

document.addEventListener('change', function(e) {
  const id = e.target && e.target.id;
  if (['mo5', 'mo1', 'mo-sede', 'mo3'].includes(id)) avvisoCorsiFinestraIntervento();
  if (['ce-tec', 'ce-sede', 'ce-data'].includes(id)) {
    const b = document.querySelector('#m-cal-edit button[data-id]');
    if (b) avvisoCorsiFinestraCalendario(b.getAttribute('data-id'));
  }
});

// A ogni apertura di m-odl (nuovo, modifica, assegna, tecnico per sé) il
// riquadro si svuota; openEditOdl lo ricalcola dopo.
function svuotaAvvisoCorsiFinestra() {
  numeroAvvisoCorsi++;
  const box = ge('mo-corsi-avviso');
  if (box) { box.innerHTML = ''; box.style.display = 'none'; }
}
if (typeof setModalMode === 'function') {
  const setModalModeSenzaCorsi = setModalMode;
  // eslint-disable-next-line no-global-assign
  setModalMode = function() {
    svuotaAvvisoCorsiFinestra();
    return setModalModeSenzaCorsi.apply(this, arguments);
  };
}
['apriNuovoIntervento', 'openNuovoOdlVuoto', 'apriSchedulazionePersonale'].forEach(function(nome) {
  if (typeof window[nome] !== 'function') return;
  const prima = window[nome];
  window[nome] = function() { svuotaAvvisoCorsiFinestra(); return prima.apply(this, arguments); };
});

if (typeof openEditOdl === 'function') {
  const openEditOdlSenzaCorsi = openEditOdl;
  // eslint-disable-next-line no-global-assign
  openEditOdl = async function() {
    svuotaAvvisoCorsiFinestra();
    const r = await openEditOdlSenzaCorsi.apply(this, arguments);
    try { await avvisoCorsiFinestraIntervento(); } catch (e) { console.warn('Corsi del tecnico:', e); }
    return r;
  };
}

if (typeof apriEditOdlCal === 'function') {
  const apriEditOdlCalSenzaCorsi = apriEditOdlCal;
  // eslint-disable-next-line no-global-assign
  apriEditOdlCal = async function(id) {
    const r = await apriEditOdlCalSenzaCorsi.apply(this, arguments);
    try { await avvisoCorsiFinestraCalendario(id); } catch (e) { console.warn('Corsi del tecnico:', e); }
    return r;
  };
}

// ── Conferma al salvataggio (solo se il tecnico cambia) ─────────────────
if (typeof saveOdl === 'function') {
  const saveOdlSenzaCorsi = saveOdl;
  // eslint-disable-next-line no-global-assign
  saveOdl = async function() {
    // doppio tocco: il secondo si ignora finché il primo non ha finito
    if (CORSI_INTERVENTO.salvando) return;
    CORSI_INTERVENTO.salvando = true;
    try { return await saveOdlConCorsi.apply(this, arguments); } finally { CORSI_INTERVENTO.salvando = false; }
  };
  const saveOdlConCorsi = async function() {
    const tecnicoId = v('mo5');
    // il tecnico che crea un intervento per sé non passa di qui (lo assegna a sé il sito)
    if (tecnicoId && v('mo1') && ROLE !== 'tecnico') {
      const editId = (ge('mcli-odl-id') || {}).value;
      const prima = editId ? await odlPerCorsi(editId) : null;
      if (!prima || prima.tecnico_id !== tecnicoId) {
        const ok = await confermaCorsiTecnicoIntervento({ tecnicoId: tecnicoId, clienteId: v('mo1'), sedeId: v('mo-sede') || null,
          data: v('mo3') || null, testi: [v('mo6'), v('mo-materiali'), v('mo-note-cap')] });
        if (!ok) return;
      }
    }
    return saveOdlSenzaCorsi.apply(this, arguments);
  };
}

if (typeof salvaEditOdlCal === 'function') {
  const salvaEditOdlCalSenzaCorsi = salvaEditOdlCal;
  // eslint-disable-next-line no-global-assign
  salvaEditOdlCal = async function(id) {
    const tecnicoId = ge('ce-tec') ? ge('ce-tec').value : '';
    if (tecnicoId && ge('ce-data') && ge('ce-data').value) {
      const prima = await odlPerCorsi(id);
      if (prima && prima.tecnico_id !== tecnicoId) {
        const ok = await confermaCorsiTecnicoIntervento({ tecnicoId: tecnicoId, clienteId: prima.cliente_id,
          sedeId: (ge('ce-sede') ? ge('ce-sede').value : prima.sede_id) || null, data: ge('ce-data').value,
          testi: [ge('ce-note') ? ge('ce-note').value : '', prima.materiali_da_portare, prima.note_capo_tecnico] });
        if (!ok) return;
      }
    }
    return salvaEditOdlCalSenzaCorsi.apply(this, arguments);
  };
}

if (typeof ctDrop === 'function') {
  const ctDropSenzaCorsi = ctDrop;
  // eslint-disable-next-line no-global-assign
  ctDrop = async function(e) {
    e.preventDefault();
    const odlId = e.dataTransfer ? e.dataTransfer.getData('text/plain') : '';
    const target = e.target;
    const cell = target && target.closest ? target.closest('.ct-cal-cell') : null;
    // dataTransfer non è più leggibile dopo un await (come js/41)
    const ev = { preventDefault: function() {}, target: target, dataTransfer: { getData: function() { return odlId; } } };
    if (odlId && cell) {
      const tecnicoId = cell.getAttribute('data-tec');
      const prima = await odlPerCorsi(odlId);
      if (prima && tecnicoId && prima.tecnico_id !== tecnicoId) {
        const ok = await confermaCorsiTecnicoIntervento({ tecnicoId: tecnicoId, clienteId: prima.cliente_id, sedeId: prima.sede_id,
          data: cell.getAttribute('data-day'), testi: [prima.note_per_tecnico, prima.materiali_da_portare, prima.note_capo_tecnico] });
        if (!ok) { cell.classList.remove('drag-over'); return; }
      }
    }
    return ctDropSenzaCorsi.call(this, ev);
  };
}

if (typeof riprogrammaOdlPiano === 'function') {
  const riprogrammaOdlPianoSenzaCorsi = riprogrammaOdlPiano;
  // eslint-disable-next-line no-global-assign
  riprogrammaOdlPiano = async function(odlId) {
    const tecnicoId = v('prt-' + odlId);
    if (tecnicoId && v('prd-' + odlId)) {
      const prima = await odlPerCorsi(odlId);
      if (prima && prima.tecnico_id !== tecnicoId) {
        const ok = await confermaCorsiTecnicoIntervento({ tecnicoId: tecnicoId, clienteId: prima.cliente_id, sedeId: prima.sede_id,
          data: v('prd-' + odlId), testi: [prima.note_per_tecnico, prima.materiali_da_portare, prima.note_capo_tecnico] });
        if (!ok) return;
      }
    }
    return riprogrammaOdlPianoSenzaCorsi.apply(this, arguments);
  };
}

if (typeof schedulaOdl === 'function') {
  const schedulaOdlSenzaCorsi = schedulaOdl;
  // eslint-disable-next-line no-global-assign
  schedulaOdl = async function(cliId) {
    const tecnicoId = v('pt-' + cliId);
    if (tecnicoId && v('pd-' + cliId) && !(await confermaCorsiTecnicoIntervento({ tecnicoId: tecnicoId, clienteId: cliId, sedeId: null, data: v('pd-' + cliId), testi: [] }))) return;
    return schedulaOdlSenzaCorsi.apply(this, arguments);
  };
}

if (typeof schedulaRipartenzaPiano === 'function') {
  const schedulaRipartenzaSenzaCorsi = schedulaRipartenzaPiano;
  // eslint-disable-next-line no-global-assign
  schedulaRipartenzaPiano = async function(cliId) {
    const tecnicoId = v('rip-t-' + cliId);
    if (tecnicoId && v('rip-d-' + cliId) && !(await confermaCorsiTecnicoIntervento({ tecnicoId: tecnicoId, clienteId: cliId, sedeId: null, data: v('rip-d-' + cliId), testi: [] }))) return;
    return schedulaRipartenzaSenzaCorsi.apply(this, arguments);
  };
}

if (typeof pianificaDaTicket === 'function') {
  const pianificaDaTicketSenzaCorsi = pianificaDaTicket;
  // eslint-disable-next-line no-global-assign
  pianificaDaTicket = async function(ticketId, cliId, sedeId) {
    const tecnicoId = ge('ticket-piano-tec') ? ge('ticket-piano-tec').value : '';
    const data = ge('ticket-piano-data') ? ge('ticket-piano-data').value : '';
    if (tecnicoId && data && !(await confermaCorsiTecnicoIntervento({ tecnicoId: tecnicoId, clienteId: cliId, sedeId: sedeId || null, data: data,
      testi: [typeof RECLAMI !== 'undefined' && RECLAMI.aperto && RECLAMI.aperto.id === ticketId ? (RECLAMI.aperto.titolo || '') + ' ' + (RECLAMI.aperto.descrizione || '') : ''] }))) return;
    return pianificaDaTicketSenzaCorsi.apply(this, arguments);
  };
}

// Piano mensile, tendina «Cambia tecnico» degli interventi già schedulati
if (typeof aggiornaOdlPiano === 'function') {
  const aggiornaOdlPianoSenzaCorsi = aggiornaOdlPiano;
  // eslint-disable-next-line no-global-assign
  aggiornaOdlPiano = async function(odlId, campo, valore) {
    if (campo === 'tecnico_id' && valore) {
      const prima = await odlPerCorsi(odlId);
      if (prima && prima.tecnico_id !== valore) {
        const ok = await confermaCorsiTecnicoIntervento({ tecnicoId: valore, clienteId: prima.cliente_id, sedeId: prima.sede_id,
          data: prima.data_pianificata, testi: [prima.note_per_tecnico, prima.materiali_da_portare, prima.note_capo_tecnico] });
        if (!ok) {
          document.querySelectorAll('select[data-id="' + odlId + '"]').forEach(function(sel) {
            if (sel.getAttribute('onchange') && sel.getAttribute('onchange').indexOf('tecnico_id') !== -1) sel.value = prima.tecnico_id || '';
          });
          return;
        }
      }
    }
    return aggiornaOdlPianoSenzaCorsi.apply(this, arguments);
  };
}

// Intervento in garanzia dal reclamo (js/42, crea_intervento_garanzia)
if (typeof creaInterventoGaranzia === 'function') {
  const creaInterventoGaranziaSenzaCorsi = creaInterventoGaranzia;
  // eslint-disable-next-line no-global-assign
  creaInterventoGaranzia = async function(btn) {
    const tecnicoId = v('gar-tec');
    if (btn && btn.dataset.corsiInCorso === '1') return; // doppio tocco: una sola conferma
    if (btn && !btn.disabled && tecnicoId && v('gar-data') && v('gar-causale')) {
      btn.dataset.corsiInCorso = '1';
      try {
        const { data: t } = await db.from('ticket_clienti').select('cliente_id, sede_id, titolo, descrizione').eq('id', btn.dataset.id).maybeSingle();
        if (t && t.cliente_id && !(await confermaCorsiTecnicoIntervento({ tecnicoId: tecnicoId, clienteId: t.cliente_id, sedeId: t.sede_id || null,
          data: v('gar-data'), testi: [t.titolo, t.descrizione, v('gar-nota')] }))) return;
      } finally { delete btn.dataset.corsiInCorso; }
    }
    return creaInterventoGaranziaSenzaCorsi.apply(this, arguments);
  };
}
