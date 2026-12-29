// ── CALENDARIO ───────────────────────────────────────────────

var calYear = new Date().getFullYear();
var calMonth = new Date().getMonth();
var calOdls = [];

function calPrev() { calMonth--; if(calMonth<0){calMonth=11;calYear--;} loadCalendario(); }
function calNext() { calMonth++; if(calMonth>11){calMonth=0;calYear++;} loadCalendario(); }

async function loadCalendario() {
  var mesi = ['Gennaio','Febbraio','Marzo','Aprile','Maggio','Giugno','Luglio','Agosto','Settembre','Ottobre','Novembre','Dicembre'];
  var titEl = ge('cal-title');
  if(titEl) titEl.textContent = mesi[calMonth] + ' ' + calYear;

  // Range del mese (F24.10: date in ora locale, con toISOString in Italia
  // il mese partiva dall'ultimo giorno del mese prima)
  var dataInizio = dataLocaleISO(new Date(calYear, calMonth, 1));
  var dataFine = dataLocaleISO(new Date(calYear, calMonth+1, 0));

  var res = await db.from('ordini_lavoro')
    .select('id,numero,tipo,stato,data_pianificata,fascia_oraria,sede_id,tecnico_id,clienti(ragione_sociale),utenti!ordini_lavoro_tecnico_id_fkey(nome,cognome)')
    .gte('data_pianificata', dataInizio)
    .lte('data_pianificata', dataFine)
    .order('data_pianificata');
  calOdls = res.data || [];

  // Carica sedi degli OdL
  var sedeIdsCal = calOdls.map(function(o){return o.sede_id;}).filter(Boolean);
  window._calSediMap = {};
  if(sedeIdsCal.length) {
    var rsc = await db.from('sedi_cliente').select('id,tipo,nome,via,civico,citta').in('id', sedeIdsCal);
    (rsc.data||[]).forEach(function(s){ window._calSediMap[s.id] = s; });
  }

  // Carica anche cicli pianificati del mese (non ancora con OdL)
  var meseStr = calYear + '-' + String(calMonth+1).padStart(2,'0');
  var rCicli = await db.from('cicli_pianificati')
    .select('*, clienti(ragione_sociale)')
    .eq('mese_anno', meseStr)
    .eq('stato', 'pianificato')
    .is('odl_id', null);
  calCicli = rCicli.data || [];

  renderCalendar();
  renderCalList();
}

function renderCalendar() {
  var headsEl = ge('cal-heads');
  var bodyEl = ge('cal-body');
  if(!headsEl || !bodyEl) return;

  var giorni = ['Lun','Mar','Mer','Gio','Ven','Sab','Dom'];
  headsEl.innerHTML = giorni.map(function(g) {
    return '<div class="cal-head">' + g + '</div>';
  }).join('');

  var oggi = dataLocaleISO();
  var primoGiorno = new Date(calYear, calMonth, 1);
  var ultimoGiorno = new Date(calYear, calMonth+1, 0).getDate();

  // Giorno settimana del primo (0=dom, converti in lun=0)
  var startDow = primoGiorno.getDay();
  startDow = startDow === 0 ? 6 : startDow - 1;

  var cells = [];
  // Celle vuote prima
  for(var i=0; i<startDow; i++) {
    cells.push('<div class="cal-day other-month"></div>');
  }

  for(var d=1; d<=ultimoGiorno; d++) {
    var dateStr = calYear + '-' + String(calMonth+1).padStart(2,'0') + '-' + String(d).padStart(2,'0');
    var isToday = dateStr === oggi;
    // F24.10: solo gli interventi dei livelli accesi e del filtro persona/ruolo
    var dayOdls = calOdls.filter(function(o) { return o.data_pianificata === dateStr && odlVisibileLivelli('calendario', o); });

    var evHtml = dayOdls.slice(0,3).map(function(o) {
      var cls = o.tipo === 'straordinario' ? 'str' : o.tipo === 'corso' ? 'cor' : o.tipo === 'ordinario_chiamata' ? 'chi' : 'ord';
      var cli = o.clienti && o.clienti.ragione_sociale ? o.clienti.ragione_sociale : '—';
      return '<div class="cal-ev ' + cls + '"' + attrLivelloOdl(o) + ' onclick="event.stopPropagation();openOdlDetail(\'' + o.id + '\')" title="' + esc(cli) + '">' + esc(cli) + '</div>';
    }).join('');
    if(dayOdls.length > 3) evHtml += '<div style="font-size:10px;color:var(--m)">+' + (dayOdls.length-3) + ' altri</div>';
    // Cicli pianificati senza OdL (da schedulare)
    var dayCicli = calCicli.filter(function(c) { return c.data_prevista === dateStr; });
    if(dayCicli.length) {
      evHtml += '<div style="font-size:10px;color:var(--m);border-top:0.5px dashed var(--bo);margin-top:2px;padding-top:2px">' +
        '📋 ' + dayCicli.length + ' da pianificare</div>';
    }

    var canEdit = ROLE === 'capo_tecnico' || ROLE === 'segreteria' || ROLE === 'titolare';
    var clickAttr = canEdit ? 'onclick="calDayClick(\'' + dateStr + '\')"' : '';

    cells.push('<div class="cal-day' + (isToday?' today':'') + '" data-giorno="' + dateStr + '" ' + clickAttr + '>' +
      '<div class="cal-day-n">' + d + '</div>' + evHtml + '</div>');
  }

  bodyEl.innerHTML = cells.join('');
  // F24.10: gli altri livelli accesi (cantieri, assenze...) nelle stesse celle
  disegnaLivelliCalendario('calendario', dataLocaleISO(primoGiorno), dataLocaleISO(new Date(calYear, calMonth+1, 0)));
}

function calDayClick(dateStr) {
  // Apre modal OdL nuovo con la data precompilata
  var editId = ge('mcli-odl-id');
  if(editId) editId.value = ''; // assicura nuovo OdL
  if(ge('modal-odl-title')) ge('modal-odl-title').textContent = 'Nuovo intervento';
  ge('mo3').value = dateStr;
  openM('m-odl');
}

function renderCalList() {
  ricordaPosizionePagina();
  var el = ge('cal-list');
  if(!el) return;
  if(!calOdls.length) {
    el.innerHTML = '<div class="empty">Nessun intervento pianificato questo mese.</div>';
    return;
  }
  var tipiLabel = {ordinario_programmato:'Manutenzione',ordinario_chiamata:'Su chiamata',straordinario:'Straordinario',corso:'Corso'};
  var canEdit = ROLE === 'capo_tecnico' || ROLE === 'titolare';
  var canDel = ROLE === 'titolare';
  // F24.10: l'elenco segue livelli e filtri del calendario
  var visibili = calOdls.filter(function(o) { return odlVisibileLivelli('calendario', o); });
  if(!visibili.length) {
    el.innerHTML = '<div class="empty">Nessun intervento con i livelli e i filtri scelti.</div>';
    return;
  }
  el.innerHTML = visibili.map(function(o) {
    var cli = o.clienti && o.clienti.ragione_sociale ? esc(o.clienti.ragione_sociale) : '—';
    var tec = o.utenti ? esc(o.utenti.nome + ' ' + o.utenti.cognome) : '<span style="color:var(--r)">Non assegnato</span>';
    var statoLabel = bs(o.stato);
    var sedeObj = o.sede_id && window._calSediMap ? window._calSediMap[o.sede_id] : null;
    var sedeStr = sedeObj ? '📍 ' + esc((sedeObj.tipo||'').toUpperCase()) + (sedeObj.nome?' — '+esc(sedeObj.nome):'') + ': ' + esc(sedeObj.via||'') + ' ' + esc(sedeObj.civico||'') + (sedeObj.citta?' ('+esc(sedeObj.citta)+')':'') : '📍 Sede principale';
    return '<div style="display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-bottom:0.5px solid var(--bo);gap:10px">' +
      '<div style="flex:1">' +
        '<div style="font-size:13px;font-weight:600">' + cli + '</div>' +
        '<div style="font-size:12px;color:var(--m);margin-top:2px">' + fd(o.data_pianificata) + (o.fascia_oraria?' · '+o.fascia_oraria:'') + ' · ' + (tipiLabel[o.tipo]||o.tipo) + '</div>' +
        '<div style="font-size:12px;color:var(--m)">' + sedeStr + '</div>' +
        '<div style="font-size:12px;color:var(--m)">👤 ' + tec + '</div>' +
      '</div>' +
      '<div style="display:flex;gap:6px;align-items:center;flex-shrink:0">' +
        statoLabel +
        (canEdit ? '<button class="btn sm" data-id="'+o.id+'" onclick="apriEditOdlCal(this.dataset.id)">✏️ Modifica</button>' : '') +
        (canDel ? '<button class="btn sm" style="color:var(--r)" data-id="'+o.id+'" onclick="eliminaOdlCal(this.dataset.id)">🗑️</button>' : '') +
      '</div></div>';
  }).join('');
}

function openOdlDetail(id) {
  apriEditOdlCal(id);
}

async function apriEditOdlCal(id) {
  ricordaPosizionePagina();
  var odl = calOdls.find(function(o) { return o.id === id; });
  if(!odl) {
    // Se non in cache, carica da DB
    var r = await db.from('ordini_lavoro').select('*,clienti(ragione_sociale),utenti!ordini_lavoro_tecnico_id_fkey(nome,cognome)').eq('id',id).single();
    if(r.error) { toast('Errore caricamento','err'); return; }
    odl = r.data;
  }

  await loadCS(); await loadUS();

  var m = ge('m-cal-edit');
  if(!m) {
    m = document.createElement('div');
    m.id = 'm-cal-edit';
    m.className = 'mbg';
    document.body.appendChild(m);
    m.addEventListener('click', function(e){ if(e.target===this) this.classList.remove('on'); });
  }

  var canEdit = ROLE === 'capo_tecnico' || ROLE === 'titolare';
  var tecOpts = '<option value="">— Nessuno —</option>' +
    UTENTI.filter(function(u){return ['tecnico','capo_tecnico'].includes(u.ruolo);})
    .map(function(u){return '<option value="'+u.id+'"'+(odl.tecnico_id===u.id?' selected':'')+'>'+esc(u.nome)+' '+esc(u.cognome)+'</option>';}).join('');

  // Carica sedi del cliente per il select
  var sediOpts = '<option value="">Sede principale</option>';
  if(odl.cliente_id || odl.clienti) {
    var cliId2 = odl.cliente_id;
    if(!cliId2 && odl.clienti) {
      // cerca id dal nome
      var found = CLIS.find(function(c){return c.ragione_sociale === odl.clienti.ragione_sociale;});
      if(found) cliId2 = found.id;
    }
    if(cliId2) {
      var rSedi2 = await db.from('sedi_cliente').select('id,tipo,nome,via,civico,citta').eq('cliente_id', cliId2).order('tipo');
      sediOpts += (rSedi2.data||[]).map(function(s){
        var lbl = (s.tipo||'').toUpperCase()+(s.nome?' — '+s.nome:'')+': '+(s.via||'')+' '+(s.civico||'')+(s.citta?' ('+s.citta+')':'');
        return '<option value="'+s.id+'"'+(odl.sede_id===s.id?' selected':'')+'>'+lbl+'</option>';
      }).join('');
    }
  }

  m.innerHTML = '<div class="modal" style="max-width:500px">' +
    '<div class="mh">✏️ Modifica intervento <button class="mx" data-mid="m-cal-edit" onclick="closeM(this.dataset.mid)">✕</button></div>' +
    '<div style="padding:16px">' +
      '<div style="font-size:14px;font-weight:600;margin-bottom:14px">'+(odl.clienti?.ragione_sociale||'—')+'</div>' +
      '<div class="fr">' +
        '<div class="f"><label>Data</label><input type="date" id="ce-data" value="'+(odl.data_pianificata||'')+'" '+(canEdit?'':'readonly')+'></div>' +
        '<div class="f"><label>Fascia oraria</label><input type="text" id="ce-fascia" value="'+(odl.fascia_oraria||'')+'" placeholder="Es: mattina" '+(canEdit?'':'readonly')+'></div>' +
      '</div>' +
      '<div class="f"><label>📍 Sede intervento</label><select id="ce-sede" '+(canEdit?'':'disabled')+'>'+sediOpts+'</select></div>' +
      '<div class="f"><label>Tecnico assegnato</label><select id="ce-tec" '+(canEdit?'':'disabled')+'>'+tecOpts+'</select></div>' +
      '<div class="f"><label>Note</label><textarea id="ce-note" style="min-height:60px" '+(canEdit?'':'readonly')+'>'+(esc(odl.note_per_tecnico)||'')+'</textarea></div>' +
      (canEdit ?
        '<div style="display:flex;gap:8px;margin-top:14px">' +
          '<button class="btn" data-mid="m-cal-edit" onclick="closeM(this.dataset.mid)">Annulla</button>' +
          '<button class="btn p" data-id="'+id+'" onclick="salvaEditOdlCal(this.dataset.id)">💾 Salva</button>' +
        '</div>'
        :
        '<div style="margin-top:14px"><button class="btn" data-mid="m-cal-edit" onclick="closeM(this.dataset.mid)">Chiudi</button></div>'
      ) +
    '</div></div>';

  openM('m-cal-edit');
  ripristinaPosizionePagina();
}

async function salvaEditOdlCal(id) {
  var data = ge('ce-data').value;
  var fascia = ge('ce-fascia').value;
  var tecId = ge('ce-tec').value;
  var note = ge('ce-note').value;
  if(!data) { toast('Inserisci la data','err'); return; }

  var sedeId = ge('ce-sede') ? ge('ce-sede').value || null : null;
  var payload = {
    data_pianificata: data,
    fascia_oraria: fascia || null,
    tecnico_id: tecId || null,
    sede_id: sedeId,
    note_per_tecnico: note || null,
    stato: 'pianificato'
  };

  var r = await db.from('ordini_lavoro').update(payload).eq('id', id);
  if(r.error) { toast('Errore: '+r.error.message,'err'); return; }
  toast('✅ Intervento aggiornato','ok');
  closeM('m-cal-edit');
  if(ge('pg-calendario-tec') && ge('pg-calendario-tec').classList.contains('on')) {
    loadCalendarioTecnico();
  } else {
    loadCalendario();
  }
}

async function eliminaOdlCal(id) {
  if(ROLE !== 'titolare') { toast('Solo il titolare può eliminare','err'); return; }
  if(!confirm('Eliminare questo intervento dal calendario? (Soft-delete: recuperabile)')) return;
  await softDel('schede_lavoro').eq('odl_id', id);
  var r = await softDel('ordini_lavoro').eq('id', id);
  if(r.error) { toast('Errore: '+r.error.message,'err'); return; }
  toast('Intervento eliminato','ok');
  loadCalendario();
}

// ── TECNICO: carica OdL assegnati ────────────────────────────

async function loadStoricoInterventiTecnico() {
  ricordaPosizionePagina();
  const box = ge('tec-storico-interventi');

  if (!box) return;

  if (!['tecnico', 'capo_tecnico'].includes(ROLE)) {
    box.innerHTML = '';
    return;
  }

  box.innerHTML = '<div class="load">Caricamento interventi...</div>';

  const { data: schede, error } = await db
    .from('schede_lavoro')
    .select(`
      id,
      numero,
      data_intervento,
      ora_inizio,
      ora_fine,
      lavori_eseguiti,
      anomalie_rilevate,
      esito,
      stato,
      impossibilitato,
      creato_il,
      clienti(ragione_sociale),
      ordini_lavoro(tipo)
    `)
    .eq('tecnico_id', ME.id)
    .is('eliminato_il', null)
    .order('data_intervento', { ascending: false })
    .order('creato_il', { ascending: false })
    .limit(30);

  if (error) {
    box.innerHTML = `
      <div class="al2 e">
        Errore caricamento storico: ${esc(error.message)}
      </div>
    `;
    return;
  }

  if (!schede?.length) {
    box.innerHTML = `
      <div class="empty">
        Nessun intervento compilato finora.
      </div>
    `;
    return;
  }

  box.innerHTML = schede.map(function(scheda) {
    const cliente =
      scheda.clienti?.ragione_sociale || 'Cliente non disponibile';

    const tipo =
      tl(scheda.ordini_lavoro?.tipo || '') || 'Intervento';

    // F2.2 — scheda di un intervento non completato: non va in segreteria,
    // l'intervento torna da pianificare al capo tecnico
    const stato = scheda.impossibilitato
      ? 'Non completato — torna al capo tecnico'
      : scheda.stato === 'firmata'
      ? 'Inviata alla segreteria'
      : (WFL[scheda.stato] || scheda.stato || '—');

    const classeStato = scheda.impossibilitato
      ? 'berr'
      : scheda.stato === 'firmata'
      ? 'bblue'
      : scheda.stato === 'approvata'
        ? 'bok'
        : 'bgray';

    const lavori = (scheda.lavori_eseguiti || 'Nessun lavoro indicato.')
      .slice(0, 180);

    return `
      <div style="padding:12px 0;border-bottom:1px solid var(--bo)">
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
          <div style="min-width:0">
            <div style="font-size:14px;font-weight:700">
              ${esc(cliente)}
            </div>

            <div style="font-size:12px;color:var(--m);margin-top:3px">
              ${esc(tipo)} · ${esc(fd(scheda.data_intervento))}
              ${scheda.numero ? ' · Scheda n. ' + esc(String(scheda.numero)) : ''}
            </div>
          </div>

          <span class="bx ${classeStato}">
            ${esc(stato)}
          </span>
        </div>

        <div style="font-size:13px;white-space:pre-wrap;margin-top:9px">
          ${esc(lavori)}${(scheda.lavori_eseguiti || '').length > 180 ? '…' : ''}
        </div>

        ${scheda.anomalie_rilevate ? `
          <div style="font-size:12px;color:var(--a);margin-top:7px">
            ⚠️ Anomalie registrate
          </div>
        ` : ''}

        <button
          class="btn sm"
          style="margin-top:10px"
          onclick="openScheda('${scheda.id}')"
        >
          📄 Apri riepilogo completo
        </button>
      </div>
    `;
  }).join('');
}


// Tendina "Intervento assegnato" del tecnico: interventi, poi il segno 🔎 per
// quelli con audit (js/40). Riordino del 18/11, passo 7b.
async function loadOdlTecnico() {
  await disegnaTendinaInterventiTecnico();
  await segnaAuditTendinaInterventi();
}

async function disegnaTendinaInterventiTecnico() {
  var sel = ge('tc-odl');
  if(!sel) return;
  nascondiCampoTecnico();
  // F10.3: con sql/43 anche l'ora dell'appuntamento fissato (js/41)
  var colApp = (typeof colonneAppuntamento === 'function') ? await colonneAppuntamento() : '';
  var res = await db.from('ordini_lavoro')
    .select('id,numero,tipo,stato,data_pianificata,fascia_oraria,note_per_tecnico,clienti(ragione_sociale,referente_telefono)' + colApp)
    .eq('tecnico_id', ME.id)
    .in('stato', ['da_pianificare','pianificato'])
    .order('data_pianificata');
  // F2.2 — Un intervento "da pianificare" senza data è tornato in coda
  // (non completato, da riprogrammare): lo ripianifica il capo tecnico, quindi
  // non si propone al tecnico finché non ha di nuovo una data.
  var odls = (res.data || []).filter(function(o){ return o.stato === 'pianificato' || o.data_pianificata; });
  // F2.1 — Ricaricando l'elenco si mantiene l'intervento già scelto; se non c'è
  // più (chiuso o riassegnato) i campi precompilati si svuotano (preloadFromOdl),
  // altrimenti il salvataggio creerebbe un doppione.
  var scelto = sel.value;
  sel.innerHTML = '<option value="">— Seleziona OdL o compila manualmente —</option>' +
    odls.map(function(o) {
      var cli = o.clienti && o.clienti.ragione_sociale ? o.clienti.ragione_sociale : '—';
      var tel = o.clienti && o.clienti.referente_telefono ? ' 📞' + o.clienti.referente_telefono : '';
      var oraApp = (typeof oraAppuntamento === 'function') ? oraAppuntamento(o) : '';
      var fascia = oraApp ? ' (ore ' + oraApp + ')' : (o.fascia_oraria ? ' (' + o.fascia_oraria + ')' : '');
      var tipo = {ordinario_programmato:'Manutenzione',ordinario_chiamata:'Su chiamata',straordinario:'Straordinario',corso:'Corso'}[o.tipo] || o.tipo || '';
      return '<option value="' + o.id + '">' + fd(o.data_pianificata) + fascia + ' — ' + cli + ' — ' + tipo + '</option>';
    }).join('');
  if(scelto && odls.some(function(o){ return o.id === scelto; })) sel.value = scelto;
  else if(_tcPrecaricatoDaOdl) preloadFromOdl();
}

// true quando i campi di "Esegui intervento" sono stati compilati da un
// intervento assegnato (tendina tc-odl): serve a svuotarli se la scelta si toglie.
var _tcPrecaricatoDaOdl = false;
// Scelta dell'intervento assegnato: l'audit di un altro intervento si azzera,
// si compilano i campi, poi si carica l'audit dell'intervento scelto (js/40).
async function preloadFromOdl() {
  var odlId = v('tc-odl');
  azzeraAuditSeCambiaIntervento(odlId);
  await precaricaInterventoAssegnato();
  await caricaAuditInterventoScelto(odlId);
}

async function precaricaInterventoAssegnato() {
  var odlId = v('tc-odl');
  if(!odlId) {
    // F2.1 — Tolta la scelta dell'intervento assegnato: si svuotano i campi
    // che erano stati precompilati da quell'intervento, così il salvataggio
    // non crea un doppione dell'intervento pianificato (che resterebbe aperto).
    // Chi vuole un intervento estemporaneo ricompila cliente e data.
    if(_tcPrecaricatoDaOdl) {
      _tcPrecaricatoDaOdl = false;
      ['tc1','tc5','tc6'].forEach(function(id){ var el = ge(id); if(el) el.value = ''; });
      var tipoR = ge('tc2'); if(tipoR) tipoR.value = 'ordinario_programmato';
      var dataR = ge('tc3'); if(dataR) dataR.value = dataLocaleISO();
      // Tutto sincrono (niente await): non si sovrappone a un precaricamento in corso
      var sedeR = ge('tc1-sede'); if(sedeR) sedeR.innerHTML = '<option value="">Sede principale / da definire</option>';
      var infoR = ge('tec-odl-info'); if(infoR) { infoR.style.display = 'none'; infoR.innerHTML = ''; }
      toast('Intervento assegnato tolto: campi svuotati. Per un intervento non pianificato scegli cliente e data.', 'ok');
    }
    return;
  }
  var colApp = (typeof colonneAppuntamento === 'function') ? await colonneAppuntamento() : '';
  var res = await db.from('ordini_lavoro')
    .select('cliente_id,tipo,data_pianificata,tecnico_id,note_per_tecnico,sede_id,materiali_da_portare,note_capo_tecnico,clienti(ragione_sociale,referente_telefono)' + colApp)
    .eq('id', odlId).single();
  var o = res.data;
  if(!o) return;
  // Se nel frattempo la scelta è cambiata, non sovrascrivere i campi
  if(v('tc-odl') !== odlId) return;
  _tcPrecaricatoDaOdl = true;
  var cliSel = ge('tc1'); if(cliSel) cliSel.value = o.cliente_id || '';
  var tipoSel = ge('tc2'); if(tipoSel) tipoSel.value = o.tipo || 'ordinario_programmato';
  var dataSel = ge('tc3'); if(dataSel) dataSel.value = o.data_pianificata || '';
  var tecSel = ge('tc5'); if(tecSel) tecSel.value = o.tecnico_id || '';
  var noteSel = ge('tc6'); if(noteSel && o.note_per_tecnico) noteSel.value = o.note_per_tecnico;
  await loadSediTec();
  if(o.sede_id) { var sedeSel = ge('tc1-sede'); if(sedeSel) sedeSel.value = o.sede_id; }
  // Mostra le card briefing (materiali / presidi auto / note operative / cliente)
  var infoDiv = ge('tec-odl-info');
  if(infoDiv && o.clienti) {
    infoDiv.innerHTML = renderInfoIntervento(o);
    infoDiv.style.display = 'block';
    await calcolaPresidiSede(o.cliente_id, o.sede_id, 'tec-presidi-box');
  }
  toast('✅ Dati caricati. Procedi con la compilazione.', 'ok');
}

// Render delle card briefing al tecnico quando apre un intervento dalla dashboard
function renderInfoIntervento(o){
  var c = o.clienti || {};
  var tel = c.referente_telefono ? '<a href="tel:'+esc(c.referente_telefono)+'" style="color:var(--g);text-decoration:none">📞 '+esc(c.referente_telefono)+'</a>' : '';
  var html = '';
  // Card cliente
  html += '<div style="background:var(--bl);border-radius:10px;padding:12px;font-size:13px;margin-bottom:10px">';
  html += '<div style="font-weight:600;font-size:14px;margin-bottom:4px">'+esc(c.ragione_sociale||'—')+'</div>';
  if(tel) html += '<div>'+tel+'</div>';
  html += '</div>';
  // F10.3: appuntamento fissato dalla segreteria, con l'ora esatta (js/41, solo con sql/43)
  if(typeof htmlAppuntamentoTecnico === 'function') html += htmlAppuntamentoTecnico(o);
  // Card materiali da portare
  if(o.materiali_da_portare){
    html += '<div style="background:var(--gl);border-left:3px solid var(--gm);border-radius:10px;padding:12px;font-size:13px;margin-bottom:10px">';
    html += '<div style="font-size:11px;font-weight:700;color:var(--g);text-transform:uppercase;letter-spacing:.04em;margin-bottom:6px">📦 Materiali da portare</div>';
    html += '<div style="white-space:pre-wrap">'+esc(o.materiali_da_portare)+'</div>';
    html += '</div>';
  }
  // Card presidi della sede (placeholder, riempita da calcolaPresidiSede)
  html += '<div style="background:var(--w);border:0.5px solid var(--bo);border-radius:10px;padding:12px;margin-bottom:10px">';
  html += '<div style="font-size:11px;font-weight:700;color:var(--m);text-transform:uppercase;letter-spacing:.04em;margin-bottom:8px">🧯 Presidi della sede</div>';
  html += '<div id="tec-presidi-box"><div style="color:var(--m);font-size:12px">⏳ Calcolo...</div></div>';
  html += '</div>';
  // Card note operative
  if(o.note_capo_tecnico){
    html += '<div style="background:var(--al);border-left:3px solid var(--a);border-radius:10px;padding:12px;font-size:13px;margin-bottom:10px">';
    html += '<div style="font-size:11px;font-weight:700;color:var(--a);text-transform:uppercase;letter-spacing:.04em;margin-bottom:6px">📝 Note operative</div>';
    html += '<div style="white-space:pre-wrap">'+esc(o.note_capo_tecnico)+'</div>';
    html += '</div>';
  }
  // Note generiche legacy (mostrate solo se valorizzate)
  if(o.note_per_tecnico){
    html += '<div style="background:var(--bg);border-radius:10px;padding:10px;font-size:12px;color:var(--m);margin-bottom:10px">';
    html += '<strong>Note:</strong> '+esc(o.note_per_tecnico);
    html += '</div>';
  }
  return html;
}

// Calcola e mostra l'elenco presidi della sede (caso A: cliente ricorrente).
// Se non ci sono presidi, suggerisce di scrivere a mano i materiali (caso B).
async function calcolaPresidiSede(cliId, sedeId, containerId){
  var el = ge(containerId);
  if(!el) return;
  if(!cliId){ el.innerHTML = '<div style="color:var(--m);font-size:12px;padding:4px">Seleziona prima un cliente.</div>'; return; }
  el.innerHTML = '<div style="color:var(--m);font-size:12px;padding:4px">⏳ Calcolo presidi...</div>';

  var q = db.from('impianti').select('id,tipo,modello,marca,matricola,ubicazione,data_prossimo_controllo,data_scadenza_collaudo,stato').eq('cliente_id', cliId);
  if(sedeId) q = q.eq('sede_id', sedeId);
  var r = await q;
  if(r.error){ el.innerHTML = '<div style="color:var(--r);font-size:12px">Errore: '+esc(r.error.message)+'</div>'; return; }
  var presidi = r.data || [];

  if(!presidi.length){
    el.innerHTML = '<div style="color:var(--m);font-size:13px;padding:8px;line-height:1.4">📭 Nessun presidio censito per questa sede.<br><span style="font-size:12px">Cliente nuovo o lavoro extra: usa il campo <strong>"Materiali da portare"</strong> sopra per scrivere cosa serve.</span></div>';
    return;
  }

  var oggi = new Date().toISOString().split('T')[0];
  var in30 = new Date(Date.now()+30*86400000).toISOString().split('T')[0];

  var scaduti = presidi.filter(function(p){ return p.data_prossimo_controllo && p.data_prossimo_controllo < oggi; });
  var inScadenza = presidi.filter(function(p){ return p.data_prossimo_controllo && p.data_prossimo_controllo >= oggi && p.data_prossimo_controllo <= in30; });
  var collaudoScaduto = presidi.filter(function(p){ return p.data_scadenza_collaudo && p.data_scadenza_collaudo < oggi; });
  var anomalie = presidi.filter(function(p){ return p.stato === 'anomalia'; });

  // Conteggio per tipo
  var perTipo = {};
  presidi.forEach(function(p){ perTipo[p.tipo] = (perTipo[p.tipo]||0) + 1; });
  var conteggi = Object.keys(perTipo).sort().map(function(t){
    return '<span style="background:var(--w);padding:3px 10px;border-radius:20px;font-size:12px;margin-right:6px;margin-bottom:4px;display:inline-block;border:0.5px solid var(--bo)">'+tpl(t)+' × '+perTipo[t]+'</span>';
  }).join('');

  function lista(arr, max){
    var n = max || 4;
    return arr.slice(0,n).map(function(p){
      var ext = p.matricola ? ' #'+esc(p.matricola) : '';
      var loc = p.ubicazione ? ' — '+esc(p.ubicazione) : '';
      return tpl(p.tipo)+ext+loc;
    }).join('<br>') + (arr.length>n ? '<br>... e altri '+(arr.length-n) : '');
  }

  var html = '';
  html += '<div style="margin-bottom:10px"><strong style="font-size:13px">📊 '+presidi.length+' presidi censiti</strong></div>';
  html += '<div style="margin-bottom:12px">'+conteggi+'</div>';
  if(scaduti.length){
    html += '<div style="background:var(--rl);color:var(--r);padding:8px 10px;border-radius:6px;margin-bottom:6px;font-size:12px">';
    html += '<strong>❌ Scaduti: '+scaduti.length+'</strong>';
    html += '<div style="margin-top:4px;line-height:1.5">'+lista(scaduti)+'</div></div>';
  }
  if(inScadenza.length){
    html += '<div style="background:var(--al);color:var(--a);padding:8px 10px;border-radius:6px;margin-bottom:6px;font-size:12px">';
    html += '<strong>⚠️ In scadenza nei 30gg: '+inScadenza.length+'</strong>';
    html += '<div style="margin-top:4px;line-height:1.5">'+lista(inScadenza)+'</div></div>';
  }
  if(collaudoScaduto.length){
    html += '<div style="background:var(--rl);color:var(--r);padding:8px 10px;border-radius:6px;margin-bottom:6px;font-size:12px">';
    html += '<strong>🔧 Collaudo scaduto (da sostituire): '+collaudoScaduto.length+'</strong>';
    html += '<div style="margin-top:4px;line-height:1.5">'+lista(collaudoScaduto)+'</div></div>';
  }
  if(anomalie.length){
    html += '<div style="background:var(--al);color:var(--a);padding:8px 10px;border-radius:6px;margin-bottom:6px;font-size:12px">';
    html += '<strong>🔧 Con anomalie segnalate: '+anomalie.length+'</strong>';
    html += '<div style="margin-top:4px;line-height:1.5">'+lista(anomalie)+'</div></div>';
  }
  if(!scaduti.length && !inScadenza.length && !collaudoScaduto.length && !anomalie.length){
    html += '<div style="background:var(--gl);color:var(--g);padding:8px 10px;border-radius:6px;font-size:12px;font-weight:500">✅ Tutti i presidi in regola, nessuna anomalia.</div>';
  }
  el.innerHTML = html;
}

// Campo tecnico visibile per tutti: il tecnico propone sé stesso ma può
// scegliere un collega (decisione di Erika del 23/10, da confermare da Toli
// in F1.4). Il nome della funzione resta per non toccare i punti che la chiamano.
function nascondiCampoTecnico() {
  var f = ge('tc5-field');
  if(f) f.style.display = '';
  // Imposta automaticamente ME come tecnico, se non è già scelto qualcuno
  var sel = ge('tc5');
  if(sel && ROLE === 'tecnico' && !sel.value) sel.value = ME.id;
}


// =====================================================================
// F24.10 — CALENDARIO UNICO A LIVELLI
// Un solo componente per i 5 calendari: Calendario (titolare, segreteria,
// capo tecnico come Capo Operativo), Calendari team (capo tecnico come
// Resp. Service), Il mio calendario del tecnico, I miei appuntamenti del
// rappresentante, Il mio calendario dell'ingegnere. Ognuna delle 5 pagine è
// una VISTA PREDEFINITA (VISTE_CALENDARIO): stessi livelli, accesi in modo
// diverso. Le pagine restano com'erano (bottoni, finestre, frecce del mese):
// in cima la barra «Livelli» (cl-barra-<vista>) con un bottone per livello
// e, per chi vede gli altri, i filtri Persona e Ruolo.
//   Livelli: 🔧 Service (interventi), 🏗️ Cantieri (giorni di cantiere della
//   squadra, commesse_squadra_giorni di sql/35), 🤝 Appuntamenti dei
//   venditori (appuntamenti_commerciali), 📐 Sopralluoghi dell'ingegnere
//   (calendario_personale dell'ingegnere: per lui i suoi; per titolare,
//   segreteria e capo tecnico con sql/383, sopralluoghi_ingegnere_periodo),
//   🚫 Assenze (sql/69, assenze_personale), 📚 Corsi (interventi di tipo
//   corso), ⏰ Scadenze (le mie scadenze in calendario_personale).
//   Ogni ruolo vede solo i livelli che il database gli fa leggere
//   (LIVELLI_PER_RUOLO): il rappresentante non vede gli interventi, il
//   tecnico non vede le assenze degli altri...
// - Livelli «nativi» della vista: li disegna la pagina come prima; ogni
//   evento ha data-liv e data-persona (id delle persone, separati da spazio)
//   e si nasconde se il livello è spento o fuori dal filtro. Dove la pagina
//   mostra al massimo 3 eventi per giorno filtra prima (odlVisibileLivelli).
// - Livelli «aggiunti»: letti qui (sorgenti) e messi nelle celle della
//   pagina con data-giorno (e data-persona nella griglia per tecnico di
//   Calendari team); il tecnico, che non ha la griglia, li ha in elenco
//   (cl-elenco-calendario-tec).
// - Clic sull'evento = rotta dell'oggetto (F14.1, apriRottaScheda): cantiere
//   → commessa sulla scheda 🏗️ Cantiere; intervento → la sua finestra;
//   appuntamento → scheda del cliente; assenza → «Segna assenza» per chi le
//   segna. Senza una scheda (o senza permesso) si apre il riepilogo
//   dell'evento (finestra m-evento-livello, creata qui).
// - Scelte salvate sul dispositivo (localStorage, per vista e ruolo).
// Nessun obbligo nuovo, nessun bottone tolto: senza sql/383 il livello dei
// sopralluoghi c'è solo per l'ingegnere; senza sql/69 niente assenze; senza
// sql/35 niente cantieri (come prima).
// =====================================================================
const LIVELLI_CALENDARIO = [
  { id: 'service', nome: '🔧 Service', colore: 'var(--b)', sfondo: 'var(--bl)' },
  { id: 'cantieri', nome: '🏗️ Cantieri', colore: '#8A4B08', sfondo: '#FCE3C4' },
  { id: 'appuntamenti', nome: '🤝 Appuntamenti venditori', colore: 'var(--g)', sfondo: 'var(--gl)' },
  { id: 'ingegnere', nome: '📐 Sopralluoghi ingegnere', colore: '#0E5E73', sfondo: '#D5F1F7' },
  { id: 'assenze', nome: '🚫 Assenze', colore: 'var(--r)', sfondo: 'var(--rl)' },
  { id: 'corsi', nome: '📚 Corsi', colore: 'var(--p)', sfondo: 'var(--pl)' },
  { id: 'scadenze', nome: '⏰ Scadenze', colore: 'var(--a)', sfondo: 'var(--al)' }
];

// Livelli che ogni ruolo può leggere (le stesse regole le impone il database)
const LIVELLI_PER_RUOLO = {
  titolare: ['service', 'cantieri', 'appuntamenti', 'ingegnere', 'assenze', 'corsi', 'scadenze'],
  segreteria: ['service', 'cantieri', 'appuntamenti', 'ingegnere', 'assenze', 'corsi', 'scadenze'],
  capo_tecnico: ['service', 'cantieri', 'ingegnere', 'assenze', 'corsi', 'scadenze'],
  tecnico: ['service', 'cantieri', 'corsi', 'scadenze'],
  rappresentante: ['appuntamenti', 'scadenze'],
  ingegnere: ['ingegnere', 'scadenze']
};

// Le 5 viste predefinite. nativi: livelli che la pagina disegna da sé;
// accesi: livelli accesi la prima volta; celle: dove mettere gli eventi
// aggiunti; elenco: contenitore dell'elenco (senza griglia); filtri: Persona
// e Ruolo (solo per chi vede gli altri).
const VISTE_CALENDARIO = {
  'calendario': { nativi: ['service', 'corsi'], accesi: ['service', 'corsi', 'cantieri', 'assenze'], celle: '#cal-body', filtri: true },
  'calendario-team': { nativi: ['service', 'corsi', 'assenze'], accesi: ['service', 'corsi', 'assenze', 'cantieri'], celle: '#cal-team-body', filtri: false },
  'calendario-tec': { nativi: ['service', 'corsi', 'cantieri'], accesi: ['service', 'corsi', 'cantieri', 'scadenze'], elenco: 'cl-elenco-calendario-tec', filtri: false },
  'calendario-appuntamenti': { nativi: ['appuntamenti'], accesi: ['appuntamenti', 'scadenze'], celle: '#app-cal-body', filtri: false },
  'calendario-ingegnere': { nativi: ['ingegnere', 'scadenze'], accesi: ['ingegnere', 'scadenze'], celle: '#cal-ing-lista', filtri: false }
};
const RUOLI_FILTRANO_CALENDARIO = ['titolare', 'segreteria', 'capo_tecnico'];
const EVENTI_PER_CELLA_LIVELLI = 4;
const DURATA_CACHE_LIVELLI_MS = 60000;

const CAL_LIVELLI = { scelte: {}, periodo: {}, giro: {}, cache: {}, utenti: null, utentiPromessa: null, attivo383: null, eventi: {} };

function livelloCalendario(id) {
  return LIVELLI_CALENDARIO.find(function(l) { return l.id === id; }) || { id: id, nome: id, colore: 'var(--m)', sfondo: 'var(--bg)' };
}

// sql/383: sopralluoghi dell'ingegnere per titolare, segreteria, capo tecnico
async function calendarioLivelliAttivo() {
  if (CAL_LIVELLI.attivo383 !== null) return CAL_LIVELLI.attivo383;
  try {
    const { data, error } = await db.rpc('calendario_livelli_attivo');
    if (!error) CAL_LIVELLI.attivo383 = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883' || /calendario_livelli_attivo/.test(error.message || '')) CAL_LIVELLI.attivo383 = false;
    else return false;
  } catch (e) { return false; }
  return CAL_LIVELLI.attivo383;
}

// ── Scelte (livelli accesi, persona, ruolo) ────────────────────────────
function chiaveScelteLivelli(vista) { return 'cal_livelli_' + vista + '_' + (typeof ROLE !== 'undefined' ? ROLE : ''); }

function scelteLivelli(vista) {
  if (CAL_LIVELLI.scelte[vista]) return CAL_LIVELLI.scelte[vista];
  const conf = VISTE_CALENDARIO[vista] || { accesi: [] };
  let s = null;
  try { s = JSON.parse(localStorage.getItem(chiaveScelteLivelli(vista)) || 'null'); } catch (e) { s = null; }
  if (!s || !Array.isArray(s.accesi)) s = { accesi: conf.accesi.slice(), persona: '', ruolo: '' };
  if (!conf.filtri || !RUOLI_FILTRANO_CALENDARIO.includes(ROLE)) { s.persona = ''; s.ruolo = ''; }
  CAL_LIVELLI.scelte[vista] = s;
  return s;
}

function salvaScelteLivelli(vista) {
  try { localStorage.setItem(chiaveScelteLivelli(vista), JSON.stringify(CAL_LIVELLI.scelte[vista])); } catch (e) {}
}

function livelloAcceso(vista, liv) {
  return scelteLivelli(vista).accesi.includes(liv);
}

function ruoloUtenteLivelli(id) {
  const u = (CAL_LIVELLI.utenti || []).find(function(x) { return x.id === id; });
  return u ? (u.ruolo === 'informatico' ? 'titolare' : u.ruolo) : '';
}

function nomeUtenteLivelli(id) {
  const u = (CAL_LIVELLI.utenti || []).find(function(x) { return x.id === id; });
  return u ? [u.nome, u.cognome].filter(Boolean).join(' ') : '';
}

// Il livello è acceso e le persone passano i filtri Persona e Ruolo?
function eventoVisibileLivelli(vista, liv, persone) {
  const s = scelteLivelli(vista);
  if (!s.accesi.includes(liv)) return false;
  persone = (persone || []).filter(Boolean);
  if (s.persona && !persone.includes(s.persona)) return false;
  // senza l'elenco delle persone ancora letto il filtro Ruolo aspetta
  if (s.ruolo && CAL_LIVELLI.utenti && !persone.some(function(id) { return ruoloUtenteLivelli(id) === s.ruolo; })) return false;
  return true;
}

function livelloOdl(o) { return o && o.tipo === 'corso' ? 'corsi' : 'service'; }

function odlVisibileLivelli(vista, o) {
  return eventoVisibileLivelli(vista, livelloOdl(o), [o.tecnico_id]);
}

function attrLivelloOdl(o) {
  return ' data-liv="' + livelloOdl(o) + '" data-persona="' + esc(o.tecnico_id || '') + '"';
}

function svuotaLivelliCalendario() { CAL_LIVELLI.cache = {}; }

// ── Sorgenti: OdL, commesse_squadra_giorni, calendario_personale,
// appuntamenti_commerciali, assenze (RPC di sql/69) ─────────────────────
const SORGENTE_LIVELLO = { service: 'odl', corsi: 'odl', cantieri: 'cantieri', appuntamenti: 'appuntamenti', ingegnere: 'ingegnere', assenze: 'assenze', scadenze: 'scadenze' };

function oraBreveLivelli(t) { return t ? String(t).slice(0, 5) : ''; }

async function leggiSorgenteLivelli(sorgente, dal, al) {
  const chiave = sorgente + '|' + dal + '|' + al;
  const c = CAL_LIVELLI.cache[chiave];
  if (c && Date.now() - c.il < DURATA_CACHE_LIVELLI_MS) return c.promessa;
  const promessa = caricaSorgenteLivelli(sorgente, dal, al).catch(function(e) {
    console.warn('Calendario a livelli, ' + sorgente + ':', e);
    delete CAL_LIVELLI.cache[chiave];
    return [];
  });
  CAL_LIVELLI.cache[chiave] = { il: Date.now(), promessa: promessa };
  return promessa;
}

async function caricaSorgenteLivelli(sorgente, dal, al) {
  if (sorgente === 'odl') {
    let q = db.from('ordini_lavoro')
      .select('id,numero,tipo,stato,data_pianificata,fascia_oraria,tecnico_id,clienti(ragione_sociale)')
      .is('eliminato_il', null).gte('data_pianificata', dal).lte('data_pianificata', al)
      .neq('stato', 'annullato').order('data_pianificata');
    if (ROLE === 'tecnico') q = q.eq('tecnico_id', ME.id);
    const r = await q;
    if (r.error) throw r.error;
    const tipi = { ordinario_programmato: 'Manutenzione', ordinario_chiamata: 'Su chiamata', straordinario: 'Straordinario', corso: 'Corso' };
    return (r.data || []).map(function(o) {
      const cli = (o.clienti && o.clienti.ragione_sociale) || 'Cliente';
      return { liv: livelloOdl(o), data: o.data_pianificata, ora: o.fascia_oraria || '', testo: cli,
        righe: ['Intervento n. ' + (o.numero || '—') + ' · ' + (tipi[o.tipo] || o.tipo || ''), 'Stato: ' + (o.stato || '—')],
        persone: o.tecnico_id ? [o.tecnico_id] : [], oggetto: 'intervento', id: o.id };
    });
  }
  if (sorgente === 'cantieri') {
    if (typeof verificaSquadraDisponibile !== 'function' || !(await verificaSquadraDisponibile())) return [];
    const r = await db.from('commesse_squadra_giorni')
      .select('id,data,orario,commessa_id,commesse(codice,titolo,clienti(ragione_sociale)),commesse_squadra_persone(utente_id)')
      .gte('data', dal).lte('data', al).order('data');
    if (r.error) throw r.error;
    return (r.data || []).map(function(g) {
      const c = g.commesse || {};
      const persone = (g.commesse_squadra_persone || []).map(function(p) { return p.utente_id; }).filter(Boolean);
      return { liv: 'cantieri', data: g.data, ora: g.orario || '', testo: (c.codice ? c.codice + ' · ' : '') + ((c.clienti && c.clienti.ragione_sociale) || c.titolo || 'Cantiere'),
        righe: [c.titolo || '', persone.length ? 'Squadra: ' + persone.length + (persone.length === 1 ? ' persona' : ' persone') : 'Squadra ancora da scegliere'],
        persone: persone, oggetto: 'cantiere', id: g.commessa_id };
    });
  }
  if (sorgente === 'appuntamenti') {
    const r = await db.from('appuntamenti_commerciali')
      .select('id,titolo,tipo,stato,inizio,fine,rappresentante_id,cliente_id,clienti(ragione_sociale)')
      .gte('inizio', new Date(dal + 'T00:00:00').toISOString())
      .lt('inizio', new Date(aggiungiGiorniISO(al, 1) + 'T00:00:00').toISOString())
      .order('inizio');
    if (r.error) throw r.error;
    return (r.data || []).map(function(a) {
      const cli = (a.clienti && a.clienti.ragione_sociale) || 'Senza cliente';
      return { liv: 'appuntamenti', data: dataLocaleISO(new Date(a.inizio)), ora: typeof formatOraApp === 'function' ? formatOraApp(a.inizio) : '',
        testo: (a.titolo || 'Appuntamento') + ' — ' + cli, righe: ['Tipo: ' + (a.tipo || '—') + ' · stato: ' + (a.stato || '—')],
        persone: a.rappresentante_id ? [a.rappresentante_id] : [], oggetto: a.cliente_id ? 'cliente' : '', id: a.cliente_id || '' };
    });
  }
  if (sorgente === 'ingegnere') {
    const tipi = { sopralluogo: 'Sopralluogo', verifica_tecnica: 'Verifica tecnica', riunione: 'Riunione', attivita: 'Attività' };
    let righe;
    if (ROLE === 'ingegnere') {
      const r = await db.from('calendario_personale').select('id,utente_id,data,ora_inizio,ora_fine,tipo,titolo')
        .eq('utente_id', ME.id).gte('data', dal).lte('data', al).not('tipo', 'in', '(scadenza,assenza,assenza_tolta)').order('data');
      if (r.error) throw r.error;
      righe = r.data || [];
    } else {
      if (!(await calendarioLivelliAttivo())) return [];
      const r = await db.rpc('sopralluoghi_ingegnere_periodo', { p_dal: dal, p_al: al });
      if (r.error) throw r.error;
      righe = r.data || [];
    }
    return righe.map(function(x) {
      return { liv: 'ingegnere', data: x.data, ora: oraBreveLivelli(x.ora_inizio), testo: x.titolo || tipi[x.tipo] || 'Sopralluogo',
        righe: [(tipi[x.tipo] || x.tipo || '') + (x.nome ? ' · ' + x.nome : '') + (x.ora_fine ? ' · fino alle ' + oraBreveLivelli(x.ora_fine) : '')],
        persone: x.utente_id ? [x.utente_id] : [], oggetto: '', id: x.id };
    });
  }
  if (sorgente === 'assenze') {
    if (typeof leggiAssenzePersonale !== 'function') return [];
    const elenco = (await leggiAssenzePersonale(dal, al)) || [];
    return elenco.map(function(a) {
      return { liv: 'assenze', data: a.data, ora: a.ora_inizio ? oraBreveLivelli(a.ora_inizio) : '', testo: (a.nome || 'Persona') + ' assente',
        righe: [typeof testoAssenza === 'function' ? testoAssenza(a) : ''], persone: [a.utente_id], oggetto: 'assenza', id: a.utente_id };
    });
  }
  if (sorgente === 'scadenze') {
    const r = await db.from('calendario_personale').select('id,data,ora_inizio,titolo,descrizione')
      .eq('utente_id', ME.id).eq('tipo', 'scadenza').gte('data', dal).lte('data', al).order('data');
    if (r.error) throw r.error;
    return (r.data || []).map(function(x) {
      return { liv: 'scadenze', data: x.data, ora: oraBreveLivelli(x.ora_inizio), testo: x.titolo || 'Scadenza',
        righe: [x.descrizione || ''], persone: [ME.id], oggetto: ROLE === 'ingegnere' ? 'attivita' : '', id: x.id };
    });
  }
  return [];
}

async function caricaUtentiLivelli() {
  if (CAL_LIVELLI.utenti) return CAL_LIVELLI.utenti;
  if (!CAL_LIVELLI.utentiPromessa) {
    CAL_LIVELLI.utentiPromessa = db.from('utenti').select('id,nome,cognome,ruolo').eq('attivo', true).order('cognome').order('nome')
      .then(function(r) { CAL_LIVELLI.utenti = r.error ? [] : (r.data || []); return CAL_LIVELLI.utenti; },
        function() { CAL_LIVELLI.utenti = []; return CAL_LIVELLI.utenti; });
  }
  return CAL_LIVELLI.utentiPromessa;
}

// Livelli della vista per il ruolo (senza i SQL non eseguiti)
async function livelliDisponibiliVista(vista) {
  const base = LIVELLI_PER_RUOLO[ROLE] || [];
  const nativi = (VISTE_CALENDARIO[vista] || {}).nativi || [];
  const out = [];
  for (const liv of base) {
    if (liv === 'ingegnere' && ROLE !== 'ingegnere' && !(await calendarioLivelliAttivo())) continue;
    if (liv === 'assenze' && (typeof verificaAssenzeDisponibili !== 'function' || !(await verificaAssenzeDisponibili()))) continue;
    if (liv === 'cantieri' && !nativi.includes('cantieri') && (typeof verificaSquadraDisponibile !== 'function' || !(await verificaSquadraDisponibile()))) continue;
    out.push(liv);
  }
  return out;
}

// ── Barra «Livelli» ─────────────────────────────────────────────────────
function htmlBarraLivelli(vista, disponibili) {
  const s = scelteLivelli(vista);
  const conf = VISTE_CALENDARIO[vista] || {};
  const filtri = conf.filtri && RUOLI_FILTRANO_CALENDARIO.includes(ROLE);
  let html = '<div class="cl-riga"><span class="cl-etichetta">Livelli:</span>' + disponibili.map(function(id) {
    const l = livelloCalendario(id);
    const on = s.accesi.includes(id);
    return '<button type="button" class="cl-chip' + (on ? ' on' : '') + '" data-vista="' + esc(vista) + '" data-liv="' + esc(id) + '"' +
      ' style="--cl-col:' + l.colore + ';--cl-sf:' + l.sfondo + '" aria-pressed="' + (on ? 'true' : 'false') + '"' +
      ' title="' + (on ? 'Tocca per nascondere' : 'Tocca per mostrare') + '" onclick="cambiaLivelloCalendario(this.dataset.vista,this.dataset.liv)">' +
      esc(l.nome) + '</button>';
  }).join('') + '</div>';
  if (filtri) {
    const utenti = CAL_LIVELLI.utenti || [];
    const ruoli = [];
    utenti.forEach(function(u) { const r = u.ruolo === 'informatico' ? 'titolare' : u.ruolo; if (r && !ruoli.includes(r)) ruoli.push(r); });
    html += '<div class="cl-riga"><label class="cl-filtro">Persona: <select data-vista="' + esc(vista) + '" onchange="cambiaFiltroLivelli(this.dataset.vista,\'persona\',this.value)">' +
      '<option value="">Tutte</option>' + utenti.map(function(u) {
        return '<option value="' + esc(u.id) + '"' + (s.persona === u.id ? ' selected' : '') + '>' + esc([u.cognome, u.nome].filter(Boolean).join(' ')) + ' (' + esc(etichettaRuolo(u.ruolo)) + ')</option>';
      }).join('') + '</select></label>' +
      '<label class="cl-filtro">Ruolo: <select data-vista="' + esc(vista) + '" onchange="cambiaFiltroLivelli(this.dataset.vista,\'ruolo\',this.value)">' +
      '<option value="">Tutti</option>' + ruoli.map(function(r) {
        return '<option value="' + esc(r) + '"' + (s.ruolo === r ? ' selected' : '') + '>' + esc(etichettaRuolo(r)) + '</option>';
      }).join('') + '</select></label>' +
      ((s.persona || s.ruolo) ? '<button type="button" class="btn sm" data-vista="' + esc(vista) + '" onclick="togliFiltriLivelli(this.dataset.vista)">✕ Togli i filtri</button>' : '') +
      '</div>';
  }
  if (vista === 'calendario-team') html += '<div class="cl-nota">In Giorno e Settimana le righe sono dei tecnici: i cantieri compaiono nella riga di chi è in squadra (senza squadra nella riga «Non assegnati», se c\'è); sopralluoghi dell\'ingegnere e scadenze solo in Mese.</div>';
  return html;
}

function cambiaLivelloCalendario(vista, liv) {
  const s = scelteLivelli(vista);
  const i = s.accesi.indexOf(liv);
  if (i >= 0) s.accesi.splice(i, 1); else s.accesi.push(liv);
  salvaScelteLivelli(vista);
  rinfrescaVistaCalendario(vista);
}

function cambiaFiltroLivelli(vista, campo, valore) {
  const s = scelteLivelli(vista);
  s[campo] = valore || '';
  salvaScelteLivelli(vista);
  rinfrescaVistaCalendario(vista);
}

function togliFiltriLivelli(vista) {
  const s = scelteLivelli(vista);
  s.persona = ''; s.ruolo = '';
  salvaScelteLivelli(vista);
  rinfrescaVistaCalendario(vista);
}

// Ridisegna la vista con i dati già letti (le pagine con al massimo 3
// eventi per giorno rifanno la griglia, le altre solo livelli e filtri).
function rinfrescaVistaCalendario(vista) {
  if (vista === 'calendario' && typeof renderCalendar === 'function') { renderCalendar(); renderCalList(); return; }
  if (vista === 'calendario-team' && typeof renderCalTeam === 'function') { renderCalTeam(); return; }
  const p = CAL_LIVELLI.periodo[vista];
  if (p) disegnaLivelliCalendario(vista, p.dal, p.al);
}

// ── Disegno: barra, eventi aggiunti, filtri sugli eventi della pagina ───
async function disegnaLivelliCalendario(vista, dal, al) {
  const conf = VISTE_CALENDARIO[vista];
  if (!conf || !dal || !al) return;
  const giro = (CAL_LIVELLI.giro[vista] || 0) + 1;
  CAL_LIVELLI.giro[vista] = giro;
  CAL_LIVELLI.periodo[vista] = { dal: dal, al: al };
  const s = scelteLivelli(vista);
  // filtri e nomi: l'elenco delle persone serve prima di disegnare
  if (conf.filtri && RUOLI_FILTRANO_CALENDARIO.includes(ROLE)) {
    const primaVolta = !CAL_LIVELLI.utenti;
    await caricaUtentiLivelli();
    // filtro Ruolo salvato: la griglia (3 eventi per giorno) va rifatta con i ruoli
    if (primaVolta && s.ruolo && CAL_LIVELLI.giro[vista] === giro && vista === 'calendario') { rinfrescaVistaCalendario(vista); return; }
  }
  const disponibili = await livelliDisponibiliVista(vista);
  if (CAL_LIVELLI.giro[vista] !== giro) return;
  const barra = ge('cl-barra-' + vista);
  if (barra) barra.innerHTML = disponibili.length > 1 || (conf.filtri && RUOLI_FILTRANO_CALENDARIO.includes(ROLE)) ? htmlBarraLivelli(vista, disponibili) : '';
  applicaFiltriNativiLivelli(vista);

  const daLeggere = disponibili.filter(function(l) { return s.accesi.includes(l) && !conf.nativi.includes(l); });
  const sorgenti = [];
  daLeggere.forEach(function(l) { const so = SORGENTE_LIVELLO[l]; if (so && !sorgenti.includes(so)) sorgenti.push(so); });
  const letti = await Promise.all(sorgenti.map(function(so) { return leggiSorgenteLivelli(so, dal, al); }));
  if (CAL_LIVELLI.giro[vista] !== giro) return;
  let eventi = [];
  letti.forEach(function(lista) { eventi = eventi.concat(lista || []); });
  eventi = eventi.filter(function(e) { return daLeggere.includes(e.liv) && eventoVisibileLivelli(vista, e.liv, e.persone); });
  eventi.sort(function(a, b) { return (a.data + (a.ora || '')).localeCompare(b.data + (b.ora || '')); });
  CAL_LIVELLI.eventi[vista] = eventi;
  if (conf.elenco) disegnaElencoLivelli(vista, eventi);
  else iniettaEventiLivelli(vista, eventi);
}

function pagineVistaLivelli(vista) { return ge('pg-' + vista); }

// Eventi disegnati dalla pagina (data-liv): nascosti se il livello è spento
// o se non passano i filtri.
function applicaFiltriNativiLivelli(vista) {
  const pg = pagineVistaLivelli(vista);
  if (!pg) return;
  pg.querySelectorAll('[data-liv]').forEach(function(el) {
    if (el.classList.contains('cl-chip') || el.classList.contains('cl-ev')) return;
    const persone = String(el.dataset.persona || '').split(' ').filter(Boolean);
    const filtroPersone = scelteLivelli(vista).persona || scelteLivelli(vista).ruolo;
    const ok = livelloAcceso(vista, el.dataset.liv) && (!filtroPersone || eventoVisibileLivelli(vista, el.dataset.liv, persone));
    el.style.display = ok ? '' : 'none';
  });
}

function htmlEventoLivello(vista, e, i) {
  const l = livelloCalendario(e.liv);
  const testo = (e.ora ? e.ora + ' ' : '') + e.testo;
  return '<div class="cal-ev cl-ev" data-liv="' + esc(e.liv) + '" data-vista="' + esc(vista) + '" data-i="' + i + '"' +
    ' style="--cl-col:' + l.colore + ';--cl-sf:' + l.sfondo + '" title="' + esc(l.nome + ' · ' + testo) + '"' +
    ' onclick="event.stopPropagation();apriEventoLivello(this.dataset.vista,Number(this.dataset.i))">' +
    esc(l.nome.split(' ')[0] + ' ' + testo) + '</div>';
}

function iniettaEventiLivelli(vista, eventi) {
  const conf = VISTE_CALENDARIO[vista];
  const box = document.querySelector(conf.celle);
  if (!box) return;
  box.querySelectorAll('.cl-ev, .cl-altri').forEach(function(el) { el.remove(); });
  if (!eventi.length) return;
  const filtroTeam = vista === 'calendario-team' && typeof _calTeamFiltro !== 'undefined' ? _calTeamFiltro : 'tutti';
  box.querySelectorAll('[data-giorno]').forEach(function(cella) {
    // solo le caselle dei giorni: anche gli eventi della pagina (es. il
    // riquadro «🚫 Assente» di Calendari team) hanno data-giorno
    if (cella.matches('.ct-cal-ev, .ctm-month-ev, .cal-ev, .cl-ev, [data-liv]')) return;
    const giorno = cella.dataset.giorno;
    const persona = cella.dataset.persona || '';
    // riga «Non assegnati» di Calendari team (td senza persona): solo gli
    // eventi senza persone (cantiere senza squadra)
    const rigaSenzaPersona = !persona && cella.tagName === 'TD';
    const delGiorno = [];
    eventi.forEach(function(e, i) {
      if (e.data !== giorno) return;
      if (persona && !e.persone.includes(persona)) return;
      if (rigaSenzaPersona && e.persone.length) return;
      if (!persona && vista === 'calendario-team' && filtroTeam !== 'tutti' && !e.persone.includes(filtroTeam)) return;
      delGiorno.push(i);
    });
    if (!delGiorno.length) return;
    const html = delGiorno.slice(0, EVENTI_PER_CELLA_LIVELLI).map(function(i) { return htmlEventoLivello(vista, eventi[i], i); }).join('') +
      (delGiorno.length > EVENTI_PER_CELLA_LIVELLI
        ? '<div class="cl-altri" data-vista="' + esc(vista) + '" data-indici="' + delGiorno.join(' ') + '" title="Tocca per vederli tutti"' +
          ' onclick="event.stopPropagation();mostraGiornoLivelli(this.dataset.vista,this.dataset.indici)">+' + (delGiorno.length - EVENTI_PER_CELLA_LIVELLI) + ' altri ›</div>'
        : '');
    cella.insertAdjacentHTML('beforeend', html);
  });
}

// Il tecnico non ha la griglia: gli altri livelli in elenco per giorno.
function disegnaElencoLivelli(vista, eventi) {
  const box = ge(VISTE_CALENDARIO[vista].elenco);
  if (!box) return;
  if (!eventi.length) { box.innerHTML = ''; return; }
  let giornoPrima = '';
  box.innerHTML = '<div class="card" style="margin-bottom:14px"><div style="font-size:13px;font-weight:600;margin-bottom:8px">📌 Altri livelli del mese</div>' +
    eventi.map(function(e, i) {
      const titolo = e.data !== giornoPrima ? '<div class="cl-giorno">' + esc(typeof giornoAssenza === 'function' ? giornoAssenza(e.data) : fd(e.data)) + '</div>' : '';
      giornoPrima = e.data;
      return titolo + htmlEventoLivello(vista, e, i);
    }).join('') + '</div>';
}

// ── Clic: rotta dell'oggetto o riepilogo ───────────────────────────────
async function apriEventoLivello(vista, i) {
  const e = (CAL_LIVELLI.eventi[vista] || [])[i];
  if (!e) return;
  if (e.oggetto === 'cantiere' && e.id) {
    if (canAccessPage('commessa-detail') && typeof apriRottaScheda === 'function') {
      await apriRottaScheda({ tipo: 'rotta', oggetto: 'cantiere', id: String(e.id), rotta: '/cantiere/' + e.id });
      return;
    }
  }
  if (e.oggetto === 'intervento' && e.id && canAccessPage('interventi') && typeof openOdlDetail === 'function') {
    openOdlDetail(e.id);
    return;
  }
  if (e.oggetto === 'assenza' && typeof RUOLI_SEGNANO_ASSENZE !== 'undefined' && RUOLI_SEGNANO_ASSENZE.includes(ROLE)) {
    apriAssenzaPersonale(e.id, e.data);
    return;
  }
  if (e.oggetto === 'attivita' && typeof modificaAttivitaIngegnere === 'function' && ROLE === 'ingegnere') {
    modificaAttivitaIngegnere(e.id);
    return;
  }
  mostraRiepilogoEventoLivello(e);
}

// «+N altri ›» di una casella: tutti gli eventi aggiunti di quel giorno
function mostraGiornoLivelli(vista, indici) {
  const eventi = CAL_LIVELLI.eventi[vista] || [];
  const lista = String(indici || '').split(' ').map(Number).filter(function(i) { return eventi[i]; });
  if (!lista.length) return;
  finestraEventoLivello();
  ge('cle-titolo').textContent = '📅 ' + fd(eventi[lista[0]].data);
  ge('cle-corpo').innerHTML = lista.map(function(i) { return htmlEventoLivello(vista, eventi[i], i); }).join('') +
    '<div style="display:flex;justify-content:flex-end;margin-top:14px"><button class="btn" onclick="closeM(\'m-evento-livello\')">Chiudi</button></div>';
  ge('cle-corpo').querySelectorAll('.cl-ev').forEach(function(el) {
    el.style.fontSize = '13px'; el.style.whiteSpace = 'normal'; el.style.padding = '6px 8px';
    el.setAttribute('onclick', 'event.stopPropagation();closeM(\'m-evento-livello\');apriEventoLivello(this.dataset.vista,Number(this.dataset.i))');
  });
  openM('m-evento-livello');
}

function finestraEventoLivello() {
  let m = ge('m-evento-livello');
  if (!m) {
    m = document.createElement('div');
    m.className = 'mbg';
    m.id = 'm-evento-livello';
    m.innerHTML = '<div class="modal" style="max-width:460px"><div class="mh"><span id="cle-titolo"></span>' +
      '<button class="x" onclick="closeM(\'m-evento-livello\')">×</button></div><div id="cle-corpo"></div></div>';
    document.body.appendChild(m);
  }
  return m;
}

function mostraRiepilogoEventoLivello(e) {
  finestraEventoLivello();
  const l = livelloCalendario(e.liv);
  const nomi = (e.persone || []).map(nomeUtenteLivelli).filter(Boolean);
  const apri = e.oggetto && e.id && schedaApribileLivelli(e.oggetto);
  ge('cle-titolo').textContent = l.nome;
  ge('cle-corpo').innerHTML =
    '<div style="font-size:15px;font-weight:600;margin-bottom:6px">' + esc(e.testo) + '</div>' +
    '<div style="font-size:13px;color:var(--m)">📅 ' + esc(fd(e.data)) + (e.ora ? ' · ' + esc(e.ora) : '') + '</div>' +
    (e.righe || []).filter(Boolean).map(function(r) { return '<div style="font-size:13px;margin-top:4px">' + esc(r) + '</div>'; }).join('') +
    (nomi.length ? '<div style="font-size:13px;margin-top:4px">👤 ' + esc(nomi.join(', ')) + '</div>' : '') +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">' +
      (apri ? '<button class="btn p" data-oggetto="' + esc(e.oggetto) + '" data-id="' + esc(e.id) + '" onclick="closeM(\'m-evento-livello\');apriRottaScheda({tipo:\'rotta\',oggetto:this.dataset.oggetto,id:this.dataset.id,rotta:\'/\'+this.dataset.oggetto+\'/\'+this.dataset.id})">Apri ›</button>' : '') +
      '<button class="btn" onclick="closeM(\'m-evento-livello\')">Chiudi</button>' +
    '</div>';
  openM('m-evento-livello');
}

// La scheda dell'oggetto si può aprire con il ruolo di chi guarda?
function schedaApribileLivelli(oggetto) {
  if (typeof SCHEDE_CON_INDIRIZZO === 'undefined' || typeof apriRottaScheda !== 'function') return false;
  const scheda = SCHEDE_CON_INDIRIZZO[oggetto];
  if (!scheda) return false;
  const pagina = typeof scheda.pagina === 'function' ? scheda.pagina() : scheda.pagina;
  return !!pagina && canAccessPage(pagina);
}
