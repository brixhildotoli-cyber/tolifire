// =====================================================================
// js/55 — Storico semestrale dei presidi da "Esegui intervento"
// (richiesta di Erika del 04/11; database: sql/255, il sito funziona
// anche senza).
//
// Al passo Presidi di "Esegui intervento" (loadPC di js/11, anche con
// l'audit di js/40 e il bottone Sostituito di js/51) spuntando un presidio
// si aprono TUTTE le voci del suo controllo, già impostate come
// nell'ultima scheda dello storico (voci_x_si / voci_x_no / voci_x_vuote;
// se non c'è una scheda, le voci del registro del presidio o quelle
// standard del tipo, CKL_PRESIDIO di js/01), cliccabili SI / NO / senza
// esito. Restano stato e note di sempre.
// Chiuso l'intervento (salvaInt di js/11 chiama dopoSalvataggioStoricoIntervento), per ogni
// presidio spuntato nasce la scheda dello storico nel SEMESTRE DELLA DATA
// DELL'INTERVENTO (1° = gennaio-giugno, 2° = luglio-dicembre; mese 1/7 o
// 2/8 secondo il gruppo della scheda di origine o del presidio). Se nello
// stesso semestre c'è già una scheda di quel presidio si tiene la prima.
// Con sql/255: RPC registra_scheda_presidio_intervento (anche il tecnico,
// solo per i clienti che legge). Senza: titolare e capo tecnico scrivono
// direttamente (policy schede_importazione e manichette_importazione), il
// tecnico riceve un avviso e le schede non nascono.
// "Non ho potuto completare": nessuna scheda (il controllo non è fatto).
// =====================================================================

const storicoEsegui = {
  ultime: {},      // id presidio -> ultima scheda dello storico (o null)
  presidi: {},     // id presidio -> riga di impianti
  esiti: {},       // id presidio -> { voci: [..], esiti: {voce: 'SI'|'NO'|''} }
  caricamento: 0,
  rpc: null        // true/false: c'è sql/255?
};

// Voci proposte per le manichette senza scheda precedente (CKL_PRESIDIO non
// ha le manichette). Proposta, da confermare da Toli.
const VOCI_MANICHETTA_STORICO = ['Verifica integrità manichetta', 'Verifica raccordi', 'Verifica lancia',
  'Prova di tenuta in pressione', 'Verifica cassetta e segnaletica'];

async function storicoEseguiRpcDisponibile() {
  if (storicoEsegui.rpc !== null) return storicoEsegui.rpc;
  const r = await db.rpc('registra_scheda_presidio_intervento', {
    p_impianto_id: '00000000-0000-0000-0000-000000000000', p_dati: {}, p_data: dataLocaleISO(),
    p_odl_id: null, p_tecnico_id: null, p_token: null
  });
  const msg = String((r.error && (r.error.message || '')) || '');
  // Funzione assente: PGRST202 / "Could not find the function".
  storicoEsegui.rpc = !(r.error && (r.error.code === 'PGRST202' || /could not find the function/i.test(msg)));
  return storicoEsegui.rpc;
}

// Regola unica in js/01 (periodoControlloPresidio): sei periodi con sql/354.
function periodoStoricoEsegui(data, ciclo, sposta) {
  return periodoControlloPresidio(ciclo, data, !!sposta);
}
// Periodo del presidio come lo vede il database (sql/354: registro, se no
// l'ultima scheda); senza sql/354 come prima (gennaio/luglio per il testo).
function cicloEsegui(pid) {
  const p = storicoEsegui.presidi[pid] || {};
  const scheda = storicoEsegui.ultime[pid];
  if (!seiPeriodiPresidi()) return 'gennaio_luglio';
  return cicloAttualePresidio(p.ciclo_manutenzione, p.tipo === 'manichetta' ? (scheda && scheda.dati && scheda.dati.riferimento_ciclo) : (scheda && scheda.ciclo));
}
function testoSemestreEsegui(anno, semestre) {
  return (semestre === 1 ? '1° semestre (gennaio–giugno) ' : '2° semestre (luglio–dicembre) ') + anno;
}

// Ultima scheda: per i presidi la più recente per anno e mese, per le
// manichette per data dell'intervento.
function ultimaSchedaStorico(schede, manichetta) {
  return (schede || []).slice().sort(function(a, b) {
    if (manichetta) {
      return String(b.data_intervento || '').localeCompare(String(a.data_intervento || '')) ||
        String(b.creato_il || '').localeCompare(String(a.creato_il || ''));
    }
    return (Number(b.anno) - Number(a.anno)) || (Number(b.mese) - Number(a.mese));
  })[0] || null;
}

// Legge registro e ultime schede dei presidi mostrati al passo Presidi.
async function caricaStoricoPassoPresidi() {
  await verificaPeriodiPresidi(); // sei periodi (sql/354)?
  const ids = [...document.querySelectorAll('#pcl input[type=checkbox][id^="upd-"]')]
    .map(function(cb) { return cb.dataset.pid || cb.id.slice(4); })
    .filter(function(id) { return id && !(id in storicoEsegui.ultime); });
  if (!ids.length) return;
  const giro = ++storicoEsegui.caricamento;
  try {
    for (let i = 0; i < ids.length; i += 100) {
      const r = await db.from('impianti').select('*').in('id', ids.slice(i, i + 100));
      (r.data || []).forEach(function(p) { storicoEsegui.presidi[p.id] = p; });
    }
    const manichette = ids.filter(function(id) { return storicoEsegui.presidi[id] && storicoEsegui.presidi[id].tipo === 'manichetta'; });
    const altri = ids.filter(function(id) { return manichette.indexOf(id) < 0; });
    const lettura = typeof leggiSchedeScadenze === 'function' ? leggiSchedeScadenze : null;
    const [sp, sm] = lettura ? await Promise.all([
      altri.length ? lettura('schede_presidi', altri).catch(function() { return []; }) : [],
      manichette.length ? lettura('schede_manichette', manichette).catch(function() { return []; }) : []
    ]) : [[], []];
    if (giro !== storicoEsegui.caricamento) return;
    ids.forEach(function(id) {
      const man = manichette.indexOf(id) >= 0;
      storicoEsegui.ultime[id] = ultimaSchedaStorico((man ? sm : sp).filter(function(s) { return s.impianto_id === id; }), man);
    });
  } catch (e) {
    console.warn('Storico del passo Presidi:', e);
    ids.forEach(function(id) { if (!(id in storicoEsegui.ultime)) storicoEsegui.ultime[id] = null; });
  }
  // Ridisegna i controlli già aperti ma non ancora toccati.
  ids.forEach(function(id) {
    const cb = ge('upd-' + id);
    if (cb && cb.checked && !(storicoEsegui.esiti[id] && storicoEsegui.esiti[id].toccato)) {
      delete storicoEsegui.esiti[id];
      assicuraControlliPresidio(id, true);
    }
  });
}

// Voci ed esiti di partenza: ultima scheda, poi registro, poi voci standard.
function esitiPartenzaPresidio(pid) {
  const scheda = storicoEsegui.ultime[pid];
  const p = storicoEsegui.presidi[pid] || {};
  const fonte = scheda && scheda.dati ? scheda.dati : p;
  const si = Array.isArray(fonte.voci_x_si) ? fonte.voci_x_si : [];
  const no = Array.isArray(fonte.voci_x_no) ? fonte.voci_x_no : [];
  const vuote = Array.isArray(fonte.voci_x_vuote) ? fonte.voci_x_vuote : [];
  let voci = [...new Set([...si, ...no, ...vuote])];
  let origine = scheda ? 'scheda' : 'registro';
  if (!voci.length) {
    voci = p.tipo === 'manichetta' ? VOCI_MANICHETTA_STORICO.slice() : (CKL_PRESIDIO[p.tipo] || []).slice();
    origine = 'standard';
  }
  const esiti = {};
  voci.forEach(function(voce) { esiti[voce] = no.includes(voce) ? 'NO' : si.includes(voce) ? 'SI' : ''; });
  return { voci: voci, esiti: esiti, origine: origine, toccato: false };
}

// Contenitore dei controlli: nel pannello della spunta (detail-) o, con
// l'audit, nei dati del presidio trovato (aud-dati-).
function contenitoreControlliPresidio(pid) {
  let box = ge('cks-' + pid);
  if (box) return box;
  const padre = ge('aud-dati-' + pid) || ge('detail-' + pid);
  if (!padre) return null;
  box = document.createElement('div');
  box.id = 'cks-' + pid;
  box.style.cssText = 'margin-top:10px';
  padre.appendChild(box);
  return box;
}

function assicuraControlliPresidio(pid, ridisegna) {
  const box = contenitoreControlliPresidio(pid);
  if (!box) return;
  if (box.dataset.pronto === '1' && !ridisegna) return;
  if (!storicoEsegui.esiti[pid]) storicoEsegui.esiti[pid] = esitiPartenzaPresidio(pid);
  disegnaControlliPresidio(pid);
}

function disegnaControlliPresidio(pid) {
  const box = ge('cks-' + pid);
  const stato = storicoEsegui.esiti[pid];
  if (!box || !stato) return;
  box.dataset.pronto = '1';
  const scheda = storicoEsegui.ultime[pid];
  const p = storicoEsegui.presidi[pid] || {};
  let provenienza;
  if (stato.origine === 'scheda' && scheda) {
    const d = scheda.dati || {};
    provenienza = 'Come nell’ultima scheda dello storico' +
      (p.tipo === 'manichetta'
        ? (scheda.data_intervento ? ' (intervento del ' + fd(scheda.data_intervento) + ')' : '')
        : ' (' + testoSemestreEsegui(Number(scheda.anno), Number(scheda.mese) < 7 ? 1 : 2) + (d.data_ultimo_controllo ? ', verifica del ' + fd(d.data_ultimo_controllo) : '') + ')');
  } else if (stato.origine === 'registro') {
    provenienza = 'Come nel registro del presidio (nessuna scheda nello storico)';
  } else {
    provenienza = 'Voci standard del controllo (nessuna scheda precedente)';
  }
  const di = v('tc3');
  const ciclo = cicloEsegui(pid);
  const periodo = di ? periodoStoricoEsegui(di, ciclo) : null;
  const fuori = di && controlloFuoriPeriodo(ciclo, di);
  const bottone = function(i, valore, testo, colore) {
    const scelto = (stato.esiti[stato.voci[i]] || '') === valore;
    return '<button type="button" data-pid="' + esc(pid) + '" data-i="' + i + '" data-esito="' + valore + '" onclick="scegliEsitoControllo(this)" ' +
      'aria-pressed="' + (scelto ? 'true' : 'false') + '" style="min-width:52px;min-height:36px;padding:4px 8px;border-radius:6px;font-size:13px;font-weight:700;cursor:pointer;' +
      'border:1px solid ' + (scelto ? colore : 'var(--bo)') + ';background:' + (scelto ? colore : 'var(--w,#fff)') + ';color:' + (scelto ? '#fff' : 'var(--m)') + '">' + testo + '</button>';
  };
  const righe = stato.voci.map(function(voce, i) {
    return '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 0;border-bottom:1px solid var(--bl)">' +
      '<span style="font-size:13px;flex:1 1 160px;overflow-wrap:anywhere">' + esc(voce) + '</span>' +
      '<span style="display:flex;gap:4px">' + bottone(i, 'SI', 'SI', 'var(--g)') + bottone(i, 'NO', 'NO', 'var(--r)') + bottone(i, '', '—', '#64748b') + '</span>' +
    '</div>';
  }).join('');
  const conta = { SI: 0, NO: 0, '': 0 };
  stato.voci.forEach(function(voce) { conta[stato.esiti[voce] || '']++; });
  box.innerHTML =
    '<div style="background:var(--w,#fff);border:1px solid var(--bo);border-radius:var(--rs);padding:8px 10px">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
        '<b style="font-size:12px">Controlli del presidio</b>' +
        '<button type="button" class="btn sm" data-pid="' + esc(pid) + '" onclick="tuttiSiControlliPresidio(this.dataset.pid)" style="font-size:11px">✓ Tutti SI</button>' +
      '</div>' +
      '<div style="font-size:11px;color:var(--m);margin:2px 0 4px">' + esc(provenienza) + '. Tocca SI, NO o — per cambiare.</div>' +
      '<div style="font-size:11px;margin-bottom:4px"><b style="color:var(--g)">' + conta.SI + ' SI</b> · <b style="color:var(--r)">' + conta.NO + ' NO</b> · ' + conta[''] + ' senza esito</div>' +
      (righe || '<div style="font-size:12px;color:var(--m)">Nessuna voce di controllo per questo tipo.</div>') +
      '<div style="font-size:11px;color:var(--m);margin-top:6px">📁 Alla chiusura va nello storico' +
        (fuori ? ': la data non è in un mese del ' + esc(nomePeriodoPresidi(ciclo)) + ', alla chiusura ti chiedo se tenere il periodo o spostarlo al ' + esc(nomePeriodoPresidi(periodoDaData(di))) :
         periodo ? ': ' + esc(testoSemestreEsegui(periodo.anno, periodo.semestre)) : ' nel semestre della data dell’intervento') + (seiPeriodiPresidi() ? '. Se il semestre ha già una scheda, alla chiusura ti chiedo se sostituirla.</div>' : '. Se il semestre ha già una scheda, si tiene quella.</div>') +
    '</div>';
}

function scegliEsitoControllo(btn) {
  const pid = btn.dataset.pid, stato = storicoEsegui.esiti[pid];
  if (!stato) return;
  const voce = stato.voci[Number(btn.dataset.i)];
  if (voce === undefined) return;
  stato.esiti[voce] = btn.dataset.esito || '';
  stato.toccato = true;
  disegnaControlliPresidio(pid);
}

function tuttiSiControlliPresidio(pid) {
  const stato = storicoEsegui.esiti[pid];
  if (!stato) return;
  stato.voci.forEach(function(voce) { stato.esiti[voce] = 'SI'; });
  stato.toccato = true;
  disegnaControlliPresidio(pid);
}

function aggiornaControlliAperti() {
  document.querySelectorAll('#pcl input[type=checkbox][id^="upd-"]:checked').forEach(function(cb) {
    assicuraControlliPresidio(cb.dataset.pid || cb.id.slice(4), false);
  });
}

// ── Aggancio al passo Presidi ───────────────────────────────────────────
// Passo 1 di loadPC (js/11): cambio di cliente, si riparte da zero. Dopo l'elenco
// loadPC chiama aggiornaControlliAperti e caricaStoricoPassoPresidi (riordino del 18/11).
function azzeraStoricoEseguiSeCambiaCliente() {
  const cid = v('tc1');
  if (storicoEsegui.cliente !== cid) {
    storicoEsegui.cliente = cid;
    storicoEsegui.ultime = {}; storicoEsegui.presidi = {}; storicoEsegui.esiti = {};
  }
}

// Spunta del presidio, "Esito audit" e ritorno dal passo chiamano
// assicuraControlliPresidio / aggiornaControlliAperti (js/11 e js/40).
(function() {
  // La data dell'intervento cambia il semestre scritto sotto i controlli.
  document.addEventListener('change', function(e) {
    if (e.target && e.target.id === 'tc3') {
      Object.keys(storicoEsegui.esiti).forEach(function(pid) { if (ge('cks-' + pid)) disegnaControlliPresidio(pid); });
    }
  });
})();

// ── Chiusura dell'intervento: schede nello storico ───────────────────────
function raccogliStoricoDaSalvare() {
  const presidi = [];
  document.querySelectorAll('#pcl input[type=checkbox][id^="upd-"]:checked').forEach(function(cb) {
    const pid = cb.dataset.pid || cb.id.slice(4);
    if (!pid) return;
    // F22.9: presidio non trovato o inaccessibile = non controllato, niente scheda nello storico
    if (typeof presidioNonControllato === 'function' && ge('stato-' + pid) && presidioNonControllato(ge('stato-' + pid).value)) return;
    if (!storicoEsegui.esiti[pid]) storicoEsegui.esiti[pid] = esitiPartenzaPresidio(pid);
    const st = storicoEsegui.esiti[pid];
    presidi.push({
      pid: pid,
      mesi: parseInt(cb.dataset.mesi, 10) || 12,
      stato: ge('stato-' + pid) ? ge('stato-' + pid).value : 'ok',
      note: ge('note-' + pid) ? ge('note-' + pid).value.trim() : '',
      voci: st.voci.slice(),
      esiti: Object.assign({}, st.esiti),
      token: (crypto.randomUUID ? crypto.randomUUID() : null)
    });
  });
  return {
    cid: v('tc1'), di: v('tc3'), odl: v('tc-odl') || null,
    tecnico: v('tc5') || (ROLE === 'tecnico' && typeof ME !== 'undefined' && ME ? ME.id : null),
    impossibilitato: !!(ge('tc-impossibilitato') && ge('tc-impossibilitato').checked),
    presidi: presidi
  };
}

const CAMPI_NON_DA_COPIARE_STORICO = ['id', 'creato_il', 'eliminato_il', 'eliminato_da', 'clienti', 'sede_label',
  'sostituito_da', 'sostituito_il', 'sostituito_odl_id', 'sostituito_motivo'];

function datiSchedaStorico(x, di) {
  const p = storicoEsegui.presidi[x.pid] || {};
  const scheda = storicoEsegui.ultime[x.pid];
  const base = Object.assign({}, scheda && scheda.dati ? scheda.dati : {}, p);
  CAMPI_NON_DA_COPIARE_STORICO.forEach(function(k) { delete base[k]; });
  const prossima = new Date(di + 'T00:00:00');
  prossima.setMonth(prossima.getMonth() + x.mesi);
  const statoPrima = (scheda && scheda.dati && scheda.dati.stato) || p.stato;
  const dati = Object.assign(base, {
    data_ultimo_controllo: di,
    data_prossimo_controllo: dataLocaleISO(prossima),
    stato: x.stato || null,
    note: x.note || null,
    // L'esito scritto resta solo se lo stato non è cambiato.
    esito_verifica: x.stato === statoPrima ? (base.esito_verifica || null) : null,
    voci_x_si: x.voci.filter(function(voce) { return x.esiti[voce] === 'SI'; }),
    voci_x_no: x.voci.filter(function(voce) { return x.esiti[voce] === 'NO'; }),
    voci_x_vuote: x.voci.filter(function(voce) { return !x.esiti[voce]; }),
    fonte_pdf: null,
    pagina_pdf: null
  });
  if (p.tipo) dati.tipo = p.tipo;
  return dati;
}

// Senza sql/255: titolare e capo tecnico scrivono direttamente.
async function scriviSchedaStoricoDiretta(x, dati, raccolta) {
  const p = storicoEsegui.presidi[x.pid] || {};
  const scheda = storicoEsegui.ultime[x.pid];
  const di = raccolta.di;
  if (p.tipo === 'manichetta') {
    const ciclo = (scheda && scheda.dati && scheda.dati.riferimento_ciclo) || (periodoValidoPresidi(p.ciclo_manutenzione) ? p.ciclo_manutenzione : 'gennaio_luglio');
    const periodo = periodoStoricoEsegui(di, ciclo);
    const inizio = periodo.anno + (periodo.semestre === 1 ? '-01-01' : '-07-01');
    const fine = periodo.anno + (periodo.semestre === 1 ? '-06-30' : '-12-31');
    const gia = await db.from('schede_manichette').select('id').eq('impianto_id', x.pid).gte('data_intervento', inizio).lte('data_intervento', fine).limit(1);
    if (gia.error) throw gia.error;
    if (gia.data && gia.data.length) return { creata: false, anno: periodo.anno, semestre: periodo.semestre };
    const r = await db.from('schede_manichette').insert({
      impianto_id: x.pid, data_intervento: di, precedente_id: scheda ? scheda.id : null,
      tecnico_id: raccolta.tecnico || (scheda ? scheda.tecnico_id : null), salvataggio_id: x.token,
      dati: Object.assign(dati, { riferimento_anno: periodo.anno, riferimento_semestre: periodo.semestre, riferimento_ciclo: ciclo, odl_id: raccolta.odl, origine_scheda: 'esegui_intervento' })
    });
    if (r.error && r.error.code !== '23505') throw r.error;
    return { creata: !r.error, anno: periodo.anno, semestre: periodo.semestre };
  }
  const ciclo = scheda ? scheda.ciclo : (periodoValidoPresidi(p.ciclo_manutenzione) ? p.ciclo_manutenzione : 'gennaio_luglio');
  const periodo = periodoStoricoEsegui(di, ciclo);
  const gia = await db.from('schede_presidi').select('id').eq('impianto_id', x.pid).eq('anno', periodo.anno)
    .gte('mese', periodo.semestre === 1 ? 1 : 7).lte('mese', periodo.semestre === 1 ? 6 : 12).limit(1);
  if (gia.error) throw gia.error;
  if (gia.data && gia.data.length) return { creata: false, anno: periodo.anno, semestre: periodo.semestre };
  const r = await db.from('schede_presidi').insert({
    impianto_id: x.pid, anno: periodo.anno, mese: periodo.mese, ciclo: ciclo,
    precedente_id: scheda ? scheda.id : null,
    tecnico_id: raccolta.tecnico || (scheda ? scheda.tecnico_id : null),
    dati: Object.assign(dati, { anno_manutenzione: periodo.anno, ciclo_manutenzione: ciclo, odl_id: raccolta.odl, origine_scheda: 'esegui_intervento' })
  });
  if (r.error && r.error.code !== '23505') throw r.error;
  return { creata: !r.error, anno: periodo.anno, semestre: periodo.semestre };
}

// Lo storico dei presidi lo scrivono tecnico, capo tecnico e titolare
// (informatico = titolare): con gli altri ruoli l'intervento si chiude come prima.
const RUOLI_STORICO_ESEGUI = ['titolare', 'capo_tecnico', 'tecnico'];

async function scriviStoricoIntervento(raccolta) {
  if (!RUOLI_STORICO_ESEGUI.includes(ROLE)) return { attivo: false, ruolo: true, create: 0, gia: 0, errori: [] };
  const conRpc = await storicoEseguiRpcDisponibile();
  const diretta = !conRpc && (typeof gestisceStoricoPresidi === 'function' ? gestisceStoricoPresidi() : ['titolare', 'capo_tecnico'].includes(ROLE));
  if (!conRpc && !diretta) {
    return { attivo: false, create: 0, gia: 0, errori: [] };
  }
  const esito = { attivo: true, create: 0, gia: 0, sostituite: 0, errori: [], semestri: {} };
  // Fuori periodo (sql/354, decisione di Erika del 18/12): una domanda per
  // ogni periodo dei presidi spuntati che non ha il mese dell'intervento.
  const sposta = {};
  if (conRpc && seiPeriodiPresidi()) {
    const perCiclo = {};
    raccolta.presidi.forEach(function(x) {
      const c = cicloEsegui(x.pid);
      if (controlloFuoriPeriodo(c, raccolta.di)) (perCiclo[c] = perCiclo[c] || []).push(x.pid);
    });
    for (const c of Object.keys(perCiclo).sort(function(a, b) { return ordinePeriodoPresidi(a) - ordinePeriodoPresidi(b); })) {
      const risposta = await chiediPeriodoControllo(c, raccolta.di, perCiclo[c].length);
      perCiclo[c].forEach(function(pid) { sposta[pid] = risposta; });
    }
  }
  // Correzione (sql/354, Erika 18/12): presidi che hanno già la scheda del
  // semestre del controllo; una sola domanda per tutti. Annulla = come prima.
  const sostituisci = {};
  if (conRpc && seiPeriodiPresidi()) {
    const occupati = [];
    for (const x of raccolta.presidi) {
      const p = storicoEsegui.presidi[x.pid] || {};
      const dove = periodoControlloPresidio(cicloEsegui(x.pid), raccolta.di, !!sposta[x.pid]);
      try { if (dove && await schedaGiaNelSemestre(x.pid, p.tipo === 'manichetta', dove.anno, dove.semestre)) occupati.push(x.pid); }
      catch (e) { console.warn('Controllo delle schede del semestre non riuscito:', e.message); }
    }
    if (occupati.length && confirm(occupati.length + (occupati.length === 1 ? ' presidio ha' : ' presidi hanno') +
        ' già la scheda di questo semestre: sostituirle con quelle di questo intervento?\n\nOK = sostituisce (le schede di prima restano nel registro delle azioni). Annulla = tiene quelle di prima.')) {
      occupati.forEach(function(pid) { sostituisci[pid] = true; });
    }
  }
  for (const x of raccolta.presidi) {
    const p = storicoEsegui.presidi[x.pid] || {};
    const nome = tpl(p.tipo) + ' ' + (p.matricola || '') + (p.ubicazione ? ' (' + p.ubicazione + ')' : '');
    try {
      const dati = datiSchedaStorico(x, raccolta.di);
      let r;
      if (conRpc) {
        const rr = await db.rpc('registra_scheda_presidio_intervento', {
          p_impianto_id: x.pid, p_dati: dati, p_data: raccolta.di, p_odl_id: raccolta.odl,
          p_tecnico_id: raccolta.tecnico || null, p_token: x.token,
          ...(seiPeriodiPresidi() ? { p_sposta: !!sposta[x.pid], p_sostituisci: !!sostituisci[x.pid] } : {})
        });
        if (rr.error) throw rr.error;
        r = rr.data || {};
      } else {
        r = await scriviSchedaStoricoDiretta(x, dati, raccolta);
      }
      if (r.creata) esito.create++; else if (r.sostituita) esito.sostituite++; else esito.gia++;
      if (r.anno) esito.semestri[testoSemestreEsegui(Number(r.anno), Number(r.semestre))] = true;
      // Il registro del presidio tiene le voci dell'ultimo controllo (come i
      // dati importati); se non riesce, la scheda dello storico resta.
      db.from('impianti').update({ voci_x_si: dati.voci_x_si, voci_x_no: dati.voci_x_no, voci_x_vuote: dati.voci_x_vuote })
        .eq('id', x.pid).then(function(u) { if (u.error) console.warn('Voci del registro non aggiornate:', u.error.message); });
    } catch (e) {
      esito.errori.push(nome + ': ' + (e.message || e));
    }
  }
  return esito;
}

// Dopo il salvataggio (salvaInt di js/11): schede nello storico.
async function dopoSalvataggioStoricoIntervento(raccolta) {
  // salvaInt svuota il cliente (tc1) solo se l'intervento è stato salvato.
  const salvato = !!raccolta.cid && !v('tc1');
  if (!salvato) return;
  const presidi = raccolta.presidi;
  const azzera = function() { storicoEsegui.esiti = {}; storicoEsegui.ultime = {}; storicoEsegui.presidi = {}; storicoEsegui.cliente = null; };
  if (raccolta.impossibilitato || !presidi.length || !raccolta.di) { azzera(); return; }
  const t = ge('toast');
  const prima = t && t.classList.contains('on') ? t.textContent : '';
  let esito;
  try { esito = await scriviStoricoIntervento(raccolta); } finally { azzera(); }
  if (esito.ruolo) return;
  if (!esito.attivo) {
    toast((prima ? prima + ' ' : '') + 'Storico presidi non aggiornato: per il tuo ruolo serve l’aggiornamento del database. Avvisa il capo tecnico.', 'err');
    return;
  }
  let msg = '📁 Storico presidi: ' + esito.create + (esito.create === 1 ? ' scheda nuova' : ' schede nuove') +
    (Object.keys(esito.semestri).length ? ' nel ' + Object.keys(esito.semestri).join(', ') : '') + '.';
  if (esito.sostituite) msg += ' ' + esito.sostituite + (esito.sostituite === 1 ? ' scheda sostituita' : ' schede sostituite') + ' (quelle di prima restano nel registro delle azioni).';
  if (esito.gia) msg += ' ' + esito.gia + (esito.gia === 1 ? ' presidio aveva' : ' presidi avevano') + ' già la scheda del semestre: tenuta la prima.';
  if (esito.errori.length) {
    toast((prima ? prima + ' ' : '') + msg + ' Errori: ' + esito.errori.length + '.', 'err');
    if (typeof mostraAvvisoBloccante === 'function') {
      mostraAvvisoBloccante('Storico presidi: schede non salvate',
        '<p style="margin:0 0 10px">L’intervento è chiuso, ma per questi presidi la scheda dello storico non è stata salvata. Avvisa il capo tecnico: la può aggiungere dallo storico del presidio.</p>' +
        '<ul style="margin:0;padding-left:18px">' + esito.errori.map(function(e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>');
    }
  } else {
    toast((prima ? prima + ' ' : '') + msg, 'ok');
  }
}

// ── "🧯 Apri schede manutenzione ordinaria" (Esegui intervento, passo 1) ──
// Il bottone chiamava apriManutenzioneOrdinaria(), mai scritta (CLAUDE.md D7):
// non succedeva nulla. Quello che il bottone promette ("riapre le ultime
// verifiche dei presidi del cliente: modifica soltanto ciò che è cambiato") lo
// fa già il passo 4 "Aggiorna presidi": porta lì, con la manutenzione ordinaria
// programmata scelta. Chiusura, storico del semestre e PDF restano quelli di
// sempre (salvaInt); check-list e anomalie si raggiungono con "← Indietro".
function apriManutenzioneOrdinaria() {
  if (!v('tc1')) { toast('Seleziona prima il cliente', 'err'); return; }
  if (!v('tc3')) { toast('Inserisci la data della verifica', 'err'); return; }
  const tipo = ge('tc2');
  // F22.3: l'intervento in garanzia resta in garanzia (il tecnico non può cambiarne il tipo)
  if (tipo && tipo.value !== 'ordinario_programmato' && tipo.value !== 'garanzia' && [...tipo.options].some(function(o) { return o.value === 'ordinario_programmato'; })) {
    tipo.value = 'ordinario_programmato';
    if (typeof mostraRelazioneBox === 'function') mostraRelazioneBox();
  }
  if (ge('chkc') && typeof buildCKL === 'function') buildCKL();
  tnav(3);
  window.scrollTo(0, 0);
  toast('Presidi della sede con l\'ultima verifica già riportata: cambia solo quello che è diverso', 'ok');
}
