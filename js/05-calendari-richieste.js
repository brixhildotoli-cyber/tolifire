// ── CALENDARIO TEAM (Giorno / Settimana / Mese) ─────────────
var _calTeamData = new Date(); _calTeamData.setHours(0,0,0,0);
var _calTeamVista = 'settimana'; // 'giorno' | 'settimana' | 'mese'
var _calTeamFiltro = 'tutti';    // 'tutti' | 'nessuno' | <tecnico_id>
var _calTeamOdls = [];
var _calTeamTecniciAll = [];     // tecnici attivi (per i bottoni filtro)
var _calTeamAssenze = [];        // F14.14: assenze del periodo (sql/69, assenze_personale)
window._calTeamSediMap = {};

function ctmMondayOf(d){
  var x = new Date(d); x.setHours(0,0,0,0);
  var dow = x.getDay();
  x.setDate(x.getDate() + ((dow === 0) ? -6 : 1 - dow));
  return x;
}

function setCalTeamVista(v){
  _calTeamVista = v;
  ['giorno','settimana','mese'].forEach(function(x){
    var el = ge('ctm-vista-'+x); if(el) el.classList.toggle('on', x===v);
  });
  loadCalendarioTeam();
}

function calTeamPrev(){
  var d = new Date(_calTeamData);
  if(_calTeamVista === 'giorno') d.setDate(d.getDate()-1);
  else if(_calTeamVista === 'settimana') d.setDate(d.getDate()-7);
  else d.setMonth(d.getMonth()-1);
  _calTeamData = d;
  loadCalendarioTeam();
}
function calTeamNext(){
  var d = new Date(_calTeamData);
  if(_calTeamVista === 'giorno') d.setDate(d.getDate()+1);
  else if(_calTeamVista === 'settimana') d.setDate(d.getDate()+7);
  else d.setMonth(d.getMonth()+1);
  _calTeamData = d;
  loadCalendarioTeam();
}
function calTeamToday(){
  _calTeamData = new Date(); _calTeamData.setHours(0,0,0,0);
  loadCalendarioTeam();
}

function filtraCalTeam(id){
  _calTeamFiltro = id;
  var btnTutti = ge('cteam-btn-tutti');
  if(btnTutti) btnTutti.classList.toggle('on', id==='tutti');
  document.querySelectorAll('#cteam-btn-tecnici .btn').forEach(function(b){
    b.classList.toggle('on', b.dataset.id === id);
  });
  // Re-render (no need to re-fetch dati)
  renderCalTeam();
}

async function loadCalendarioTeam(){
  // Calcola range in base alla vista
  var start, end, titolo;
  if(_calTeamVista === 'giorno'){
    start = new Date(_calTeamData); start.setHours(0,0,0,0);
    end = new Date(start); end.setDate(end.getDate()+1);
    titolo = start.toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  } else if(_calTeamVista === 'settimana'){
    start = ctmMondayOf(_calTeamData);
    end = new Date(start); end.setDate(end.getDate()+7);
    var endLabel = new Date(end); endLabel.setDate(endLabel.getDate()-1);
    titolo = start.toLocaleDateString('it-IT',{day:'numeric',month:'short'}) + ' – ' + endLabel.toLocaleDateString('it-IT',{day:'numeric',month:'short',year:'numeric'});
  } else {
    start = new Date(_calTeamData.getFullYear(), _calTeamData.getMonth(), 1);
    end = new Date(_calTeamData.getFullYear(), _calTeamData.getMonth()+1, 1);
    titolo = start.toLocaleDateString('it-IT',{month:'long',year:'numeric'});
  }
  var titEl = ge('cal-team-title'); if(titEl) titEl.textContent = titolo;

  var body = ge('cal-team-body');
  if(body) body.innerHTML = '<div class="load">Caricamento...</div>';

  // Carica tecnici attivi + OdL nel periodo (in parallelo)
  var [rTec, rOdl] = await Promise.all([
    db.from('utenti').select('id,nome,cognome').eq('ruolo','tecnico').eq('attivo',true).order('cognome'),
    db.from('ordini_lavoro')
      .select('id,numero,tipo,stato,data_pianificata,fascia_oraria,sede_id,in_ritardo_il,tecnico_id,clienti(ragione_sociale),utenti!ordini_lavoro_tecnico_id_fkey(id,nome,cognome)')
      .is('eliminato_il', null)
      // F14.14: date in ora locale (con toISOString in Italia si partiva dal giorno prima)
      .gte('data_pianificata', dataLocaleISO(start))
      .lt('data_pianificata', dataLocaleISO(end))
      .neq('stato','annullato')
  ]);
  _calTeamTecniciAll = rTec.data || [];
  _calTeamOdls = rOdl.data || [];

  // F14.14: assenze del periodo (solo con sql/69); il bottone "Segna assenza"
  // compare per titolare e capo tecnico quando le assenze sono attive.
  _calTeamAssenze = [];
  var assenzeAttive = await verificaAssenzeDisponibili();
  if(assenzeAttive){
    var ultimo = new Date(end); ultimo.setDate(ultimo.getDate()-1);
    _calTeamAssenze = (await leggiAssenzePersonale(dataLocaleISO(start), dataLocaleISO(ultimo))) || [];
  }
  var btnAss = ge('cteam-assenza-btn');
  if(btnAss) btnAss.style.display = (assenzeAttive && RUOLI_SEGNANO_ASSENZE.includes(ROLE)) ? '' : 'none';
  // F22.8: turni di reperibilità del periodo (solo con sql/363)
  try { await caricaTurniCalendarioTeam(start, end); } catch(e){ console.warn('Turni di reperibilità:', e); }

  // Bottoni filtro tecnico
  var bDiv = ge('cteam-btn-tecnici');
  if(bDiv){
    var html = _calTeamTecniciAll.map(function(t){
      return '<button class="btn'+(t.id===_calTeamFiltro?' on':'')+'" data-id="'+t.id+'" onclick="filtraCalTeam(this.dataset.id)">'+esc(t.nome)+' '+esc(t.cognome)+'</button>';
    }).join('');
    var nonAss = _calTeamOdls.filter(function(o){return !o.tecnico_id;}).length;
    html += '<button class="btn'+('nessuno'===_calTeamFiltro?' on':'')+'" data-id="nessuno" onclick="filtraCalTeam(this.dataset.id)">⚠️ Non assegnati'+(nonAss?' ('+nonAss+')':'')+'</button>';
    bDiv.innerHTML = html;
  }
  var btnTutti = ge('cteam-btn-tutti'); if(btnTutti) btnTutti.classList.toggle('on', _calTeamFiltro==='tutti');

  // Carica sedi referenziate (per tooltip e edit modal)
  var sedeIds = _calTeamOdls.map(function(o){return o.sede_id;}).filter(Boolean);
  window._calTeamSediMap = {};
  if(sedeIds.length){
    var rs = await db.from('sedi_cliente').select('id,tipo,nome,via,civico,citta').in('id',sedeIds);
    (rs.data||[]).forEach(function(s){ window._calTeamSediMap[s.id]=s; });
  }

  renderCalTeam(start, end);
}

function renderCalTeam(start, end){
  var el = ge('cal-team-body');
  if(!el) return;
  // Se chiamata senza argomenti (es. dal filtraCalTeam), ricalcola
  if(!start || !end){
    if(_calTeamVista === 'giorno'){
      start = new Date(_calTeamData); start.setHours(0,0,0,0);
      end = new Date(start); end.setDate(end.getDate()+1);
    } else if(_calTeamVista === 'settimana'){
      start = ctmMondayOf(_calTeamData);
      end = new Date(start); end.setDate(end.getDate()+7);
    } else {
      start = new Date(_calTeamData.getFullYear(), _calTeamData.getMonth(), 1);
      end = new Date(_calTeamData.getFullYear(), _calTeamData.getMonth()+1, 1);
    }
  }

  // Applica filtro tecnico (F24.10: e i livelli Service/Corsi accesi, js/12)
  var odls = _calTeamOdls.filter(function(o){
    if(!odlVisibileLivelli('calendario-team', o)) return false;
    if(_calTeamFiltro === 'tutti') return true;
    if(_calTeamFiltro === 'nessuno') return !o.tecnico_id;
    return o.tecnico_id === _calTeamFiltro;
  });

  // Tecnici da mostrare nelle righe (vista griglia)
  var tecniciRighe;
  if(_calTeamFiltro === 'tutti'){
    // include "Non assegnati" come pseudo-riga in fondo solo se ci sono OdL senza tecnico
    tecniciRighe = _calTeamTecniciAll.slice();
    if(_calTeamOdls.some(function(o){return !o.tecnico_id;})){
      tecniciRighe.push({id:'nessuno', nome:'Non', cognome:'assegnati'});
    }
  } else if(_calTeamFiltro === 'nessuno'){
    tecniciRighe = [{id:'nessuno', nome:'Non', cognome:'assegnati'}];
  } else {
    var found = _calTeamTecniciAll.find(function(t){return t.id===_calTeamFiltro;});
    tecniciRighe = found ? [found] : [];
  }

  // F22.8: riepilogo dei turni di reperibilità (vuoto senza sql/363)
  var riepilogoRep = htmlRiepilogoReperibilita();
  if(_calTeamVista === 'mese'){
    el.innerHTML = riepilogoRep + renderCalTeamMese(start, odls);
  } else {
    // Giorno o Settimana: griglia tecnico × giorno
    var giorni = [];
    var d = new Date(start);
    while(d < end){ giorni.push(new Date(d)); d.setDate(d.getDate()+1); }
    el.innerHTML = riepilogoRep + renderCalTeamGriglia(giorni, odls, tecniciRighe);
  }
  // F24.10: altri livelli accesi (cantieri...) nelle stesse celle (js/12)
  var ultimoTeam = new Date(end); ultimoTeam.setDate(ultimoTeam.getDate()-1);
  disegnaLivelliCalendario('calendario-team', dataLocaleISO(start), dataLocaleISO(ultimoTeam));
}

function renderCalTeamGriglia(giorni, odls, tecnici){
  if(!tecnici.length) return '<div class="ct-empty">Nessun tecnico da mostrare.</div>';
  var today = new Date(); today.setHours(0,0,0,0);
  var dayLabels = ['Lun','Mar','Mer','Gio','Ven','Sab','Dom'];
  var html = '<div class="ct-cal-grid"><table class="ct-cal-table"><thead><tr><th class="tec-col">Tecnico</th>';
  giorni.forEach(function(d){
    var isToday = d.getTime() === today.getTime();
    var dow = d.getDay();
    var lbl = dayLabels[dow===0?6:dow-1];
    html += '<th class="'+(isToday?'today':'')+'">'+lbl+'<br><span style="font-size:11px;font-weight:600">'+d.getDate()+'/'+(d.getMonth()+1)+'</span></th>';
  });
  html += '</tr></thead><tbody>';
  tecnici.forEach(function(t){
    var tecLabel = (t.id === 'nessuno') ? '⚠️ Non assegnati' : esc(t.nome+' '+(t.cognome||'').charAt(0)+'.');
    html += '<tr><td><div class="ct-cal-tec" title="'+esc(t.nome+' '+t.cognome)+'">'+tecLabel+'</div></td>';
    giorni.forEach(function(d){
      var isToday = d.getTime() === today.getTime();
      var ds = dataLocaleISO(d);
      var dayInts = odls.filter(function(o){
        if(t.id === 'nessuno') return !o.tecnico_id && o.data_pianificata === ds;
        return o.tecnico_id === t.id && o.data_pianificata === ds;
      });
      // F14.14: assenza del tecnico quel giorno (sql/69)
      var ass = (t.id === 'nessuno' || !livelloAcceso('calendario-team', 'assenze')) ? [] : _calTeamAssenze.filter(function(a){ return a.utente_id === t.id && a.data === ds; });
      // F22.8: turno di reperibilità del tecnico quel giorno (sql/363)
      var rep = t.id === 'nessuno' ? [] : turniDelGiorno(REPERIBILITA.turniTeam.filter(function(x){ return x.utente_id === t.id; }), ds);
      html += '<td class="ct-cal-cell '+(isToday?'today':'')+'" data-giorno="'+ds+'"'+(t.id === 'nessuno' ? '' : ' data-persona="'+esc(t.id)+'"')+'>' + ass.map(renderCalTeamAssenza).join('') + rep.map(function(x){ return htmlTurnoCella(x); }).join('') + dayInts.map(renderCalTeamEv).join('') + '</td>';
    });
    html += '</tr>';
  });
  html += '</tbody></table></div>';
  return html;
}

function renderCalTeamEv(o){
  var tipoCls = {ordinario_programmato:'ev-ord',ordinario_chiamata:'ev-chi',straordinario:'ev-str',corso:'ev-cor'}[o.tipo] || 'ev-ord';
  var ritardo = o.in_ritardo_il ? ' ev-ritardo' : '';
  var cli = o.clienti?.ragione_sociale || '—';
  return '<div class="ct-cal-ev '+tipoCls+ritardo+'"'+attrLivelloOdl(o)+' onclick="event.stopPropagation();openEditOdl(\''+o.id+'\')" title="'+esc(cli)+'">' +
    '<div class="ev-cli">'+esc(cli)+'</div>' +
    (o.fascia_oraria?'<div class="ev-meta">'+esc(o.fascia_oraria)+'</div>':'') +
  '</div>';
}

// F14.14: riquadro "Assente" nella cella del tecnico (clic: cambia o togli)
function renderCalTeamAssenza(a){
  var puo = RUOLI_SEGNANO_ASSENZE.includes(ROLE);
  return '<div class="ct-cal-ev" data-liv="assenze" data-persona="'+esc(a.utente_id)+'" style="background:var(--rl);color:var(--r);border-left-color:var(--r)" title="'+esc(testoAssenza(a))+'"' +
    (puo ? ' data-utente="'+esc(a.utente_id)+'" data-giorno="'+esc(a.data)+'" onclick="event.stopPropagation();apriAssenzaPersonale(this.dataset.utente,this.dataset.giorno)"' : '') + '>' +
    '<div class="ev-cli">🚫 Assente</div>' +
    '<div class="ev-meta">'+esc(orarioAssenza(a))+'</div>' +
  '</div>';
}

function renderCalTeamMese(start, odls){
  // Griglia mensile classica 7 colonne × N settimane.
  // Per cella: numero giorno + fino a 3 eventi colorati per tipo, "+N altri" se di più.
  var mese = start.getMonth();
  var firstDow = start.getDay();
  // Allinea a lunedì
  var firstMonday = new Date(start);
  firstMonday.setDate(firstMonday.getDate() - ((firstDow === 0) ? 6 : firstDow - 1));
  var today = new Date(); today.setHours(0,0,0,0);

  var html = '<div class="ctm-month-grid">';
  ['Lun','Mar','Mer','Gio','Ven','Sab','Dom'].forEach(function(g){ html += '<div class="ctm-month-head">'+g+'</div>'; });
  var current = new Date(firstMonday);
  // Numero settimane: max 6 per coprire tutti i mesi possibili
  for(var w=0; w<6; w++){
    for(var d=0; d<7; d++){
      var ds = dataLocaleISO(current);
      var isOtherMonth = current.getMonth() !== mese;
      var isToday = current.getTime() === today.getTime();
      var dayInts = odls.filter(function(o){return o.data_pianificata === ds;});
      var cls = 'ctm-month-day';
      if(isOtherMonth) cls += ' other-month';
      if(isToday) cls += ' today';
      html += '<div class="'+cls+'" data-giorno="'+ds+'"><div class="ctm-day-n">'+current.getDate()+'</div>';
      // F14.14: assenti del giorno (con il filtro su un tecnico, solo lui)
      _calTeamAssenze.filter(function(a){
        return a.data === ds && livelloAcceso('calendario-team', 'assenze') && (_calTeamFiltro === 'tutti' || a.utente_id === _calTeamFiltro);
      }).forEach(function(a){
        html += '<div class="ctm-month-ev" data-liv="assenze" data-persona="'+esc(a.utente_id)+'" style="background:var(--rl);color:var(--r);font-weight:600" title="'+esc(testoAssenza(a))+'"' +
          (RUOLI_SEGNANO_ASSENZE.includes(ROLE) ? ' data-utente="'+esc(a.utente_id)+'" data-giorno="'+esc(a.data)+'" onclick="event.stopPropagation();apriAssenzaPersonale(this.dataset.utente,this.dataset.giorno)"' : '') +
          '>🚫 '+esc(a.nome)+'</div>';
      });
      // F22.8: reperibili del giorno (con il filtro su un tecnico, solo lui)
      turniDelGiorno(REPERIBILITA.turniTeam.filter(function(x){ return _calTeamFiltro === 'tutti' || x.utente_id === _calTeamFiltro; }), ds)
        .forEach(function(x){ html += htmlTurnoCella(x, true); });
      dayInts.slice(0,3).forEach(function(o){
        var tipoCls = {ordinario_programmato:'ev-ord',ordinario_chiamata:'ev-chi',straordinario:'ev-str',corso:'ev-cor'}[o.tipo] || 'ev-ord';
        var ritardo = o.in_ritardo_il ? ' ev-ritardo' : '';
        var cli = o.clienti?.ragione_sociale || '—';
        var tecAbbr = o.utenti ? esc(((o.utenti.nome||'').charAt(0)+(o.utenti.cognome||'').charAt(0)).toUpperCase()) : '—';
        var tooltip = cli + (o.utenti ? (' · '+o.utenti.nome+' '+o.utenti.cognome) : ' · non assegnato');
        html += '<div class="ctm-month-ev '+tipoCls+ritardo+'"'+attrLivelloOdl(o)+' onclick="event.stopPropagation();openEditOdl(\''+o.id+'\')" title="'+esc(tooltip)+'">' + tecAbbr + ' ' + esc(cli) + '</div>';
      });
      if(dayInts.length > 3) html += '<div class="ctm-month-more">+'+(dayInts.length-3)+' altri</div>';
      html += '</div>';
      current.setDate(current.getDate()+1);
    }
    // Fine se abbiamo già coperto tutto il mese
    if(current.getMonth() !== mese && current.getDay() === 1) break;
  }
  html += '</div>';
  return html;
}
// ── CALENDARIO PERSONALE INGEGNERE ────────────────────────────
let calIngAnno = new Date().getFullYear();
let calIngMese = new Date().getMonth();
let calIngDati = [];

function dataLocaleIng(data) {
  const anno = data.getFullYear();
  const mese = String(data.getMonth() + 1).padStart(2, '0');
  const giorno = String(data.getDate()).padStart(2, '0');

  return `${anno}-${mese}-${giorno}`;
}

function calIngPrev() {
  calIngMese--;

  if (calIngMese < 0) {
    calIngMese = 11;
    calIngAnno--;
  }

  loadCalendarioIngegnere();
}

function calIngNext() {
  calIngMese++;

  if (calIngMese > 11) {
    calIngMese = 0;
    calIngAnno++;
  }

  loadCalendarioIngegnere();
}

async function loadCalendarioIngegnere() {
  const box = ge('cal-ing-lista');
  const titolo = ge('cal-ing-title');

  if (!box) return;

  const mesi = [
    'Gennaio', 'Febbraio', 'Marzo', 'Aprile',
    'Maggio', 'Giugno', 'Luglio', 'Agosto',
    'Settembre', 'Ottobre', 'Novembre', 'Dicembre'
  ];

  if (titolo) {
    titolo.textContent = `${mesi[calIngMese]} ${calIngAnno}`;
  }

  const inizio = dataLocaleIng(new Date(calIngAnno, calIngMese, 1));
  const fine = dataLocaleIng(new Date(calIngAnno, calIngMese + 1, 0));

  box.innerHTML = '<div class="load">Caricamento calendario...</div>';

  const { data, error } = await db
    .from('calendario_personale')
    .select('*')
    .eq('utente_id', ME.id)
    .gte('data', inizio)
    .lte('data', fine)
    .order('data', { ascending: true })
    .order('ora_inizio', { ascending: true });

  if (error) {
    box.innerHTML =
      '<div class="al2 e">Errore: ' + esc(error.message) + '</div>';
    return;
  }

  calIngDati = data || [];

  const attivitaPerData = {};

  calIngDati.forEach(function(attivita) {
    if (!attivitaPerData[attivita.data]) {
      attivitaPerData[attivita.data] = [];
    }

    attivitaPerData[attivita.data].push(attivita);
  });

  const giorniSettimana = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];

  const primoGiorno = new Date(calIngAnno, calIngMese, 1);

  // Converte domenica=0 in lunedì=0.
  const spaziIniziali = (primoGiorno.getDay() + 6) % 7;

  const giorniDelMese = new Date(
    calIngAnno,
    calIngMese + 1,
    0
  ).getDate();

  const oggi = dataLocaleIng(new Date());

  let html = giorniSettimana.map(function(giorno) {
    return `<div class="cal-head">${giorno}</div>`;
  }).join('');

  for (let i = 0; i < spaziIniziali; i++) {
    html += '<div class="cal-day other-month"></div>';
  }

  for (let giorno = 1; giorno <= giorniDelMese; giorno++) {
    const dataCorrente = dataLocaleIng(
      new Date(calIngAnno, calIngMese, giorno)
    );

    const attivitaDelGiorno = attivitaPerData[dataCorrente] || [];

    const anteprima = attivitaDelGiorno.slice(0, 3).map(function(attivita) {
      const ora = attivita.ora_inizio
        ? attivita.ora_inizio.slice(0, 5) + ' '
        : '';

      const classe = attivita.tipo === 'scadenza' ? 'str' : 'ord';

      // F24.10: livello «Scadenze» o «Sopralluoghi dell'ingegnere» (js/12)
      return `
        <div
          class="cal-ev ${classe}"
          data-liv="${attivita.tipo === 'scadenza' ? 'scadenze' : 'ingegnere'}"
          data-persona="${esc(attivita.utente_id || '')}"
          onclick="event.stopPropagation(); modificaAttivitaIngegnere('${attivita.id}')">
          ${ora}${esc(attivita.titolo)}
        </div>
      `;
    }).join('');

    const altreAttivita = attivitaDelGiorno.length > 3
      ? `<div class="cal-ev ord">+${attivitaDelGiorno.length - 3} altre</div>`
      : '';

    html += `
      <div
        class="cal-day ${dataCorrente === oggi ? 'today' : ''}"
        data-giorno="${dataCorrente}"
        onclick="apriNuovaAttivitaIngegnere('${dataCorrente}')">

        <div class="cal-day-n">${giorno}</div>

        ${anteprima}
        ${altreAttivita}
      </div>
    `;
  }

  box.innerHTML = `<div class="cal-grid">${html}</div>`;
  // F24.10: livelli del calendario (js/12)
  disegnaLivelliCalendario('calendario-ingegnere', inizio, fine);
}

function apriNuovaAttivitaIngegnere(dataSelezionata = null) {
  ge('mai-id').value = '';
  ge('mai-titolo').textContent = 'Nuova attività';
  ge('mai-titolo-attivita').value = '';
  ge('mai-data').value = dataSelezionata || dataLocaleIng(new Date());
  ge('mai-tipo').value = 'attivita';
  ge('mai-inizio').value = '';
  ge('mai-fine').value = '';
  ge('mai-descrizione').value = '';
  ge('mai-elimina').style.display = 'none';

  openM('m-attivita-ingegnere');
}

function modificaAttivitaIngegnere(id) {
  const attivita = calIngDati.find(function(item) {
    return item.id === id;
  });

  if (!attivita) {
    toast('Attività non trovata', 'err');
    return;
  }

  ge('mai-id').value = attivita.id;
  ge('mai-titolo').textContent = 'Modifica attività';
  ge('mai-titolo-attivita').value = attivita.titolo || '';
  ge('mai-data').value = attivita.data || '';
  ge('mai-tipo').value = attivita.tipo || 'attivita';
  ge('mai-inizio').value = attivita.ora_inizio
    ? attivita.ora_inizio.slice(0, 5)
    : '';
  ge('mai-fine').value = attivita.ora_fine
    ? attivita.ora_fine.slice(0, 5)
    : '';
  ge('mai-descrizione').value = attivita.descrizione || '';
  ge('mai-elimina').style.display = '';

  openM('m-attivita-ingegnere');
}

async function salvaAttivitaIngegnere() {
  const id = v('mai-id');
  const titolo = v('mai-titolo-attivita').trim();
  const data = v('mai-data');

  if (!titolo || !data) {
    toast('Titolo e data sono obbligatori', 'err');
    return;
  }

  const inizio = v('mai-inizio') || null;
  const fine = v('mai-fine') || null;

  if (inizio && fine && fine <= inizio) {
    toast('L’orario di fine deve essere successivo all’orario di inizio', 'err');
    return;
  }


  const payload = {
    titolo: titolo,
    data: data,
    tipo: v('mai-tipo'),
    ora_inizio: inizio,
    ora_fine: fine,
    descrizione: v('mai-descrizione').trim() || null
  };

  let error;

  if (id) {
    ({ error } = await db
      .from('calendario_personale')
      .update(payload)
      .eq('id', id));
  } else {
    payload.utente_id = ME.id;

    ({ error } = await db
      .from('calendario_personale')
      .insert(payload));
  }

  if (error) {
    toast('Errore salvataggio: ' + error.message, 'err');
    return;
  }

  closeM('m-attivita-ingegnere');
  toast(id ? 'Attività aggiornata' : 'Attività creata', 'ok');

  await loadCalendarioIngegnere();
}

// D4: bottone "Elimina attività" della finestra m-attivita-ingegnere.
// RLS: calendario_personale_delete_proprio (utente_id = auth.uid()).
async function eliminaAttivitaIngegnere(id) {
  if (!id) return;

  if (!confirm('Eliminare questa attività dal calendario?')) {
    return;
  }

  // .select() restituisce le righe tolte: se le regole del database non
  // permettono la cancellazione non c'è errore ma nessuna riga.
  const { data, error } = await db
    .from('calendario_personale')
    .delete()
    .eq('id', id)
    .select('id');

  if (error) {
    toast('Errore eliminazione: ' + error.message, 'err');
    return;
  }

  if (!data || !data.length) {
    toast('Attività non eliminata: puoi togliere solo le tue attività', 'err');
    return;
  }

  closeM('m-attivita-ingegnere');
  toast('Attività eliminata', 'ok');
  if (ROLE === 'commerciale') {
  await loadDashCommerciale();
} else {
  await loadCalendarioIngegnere();
}
}

// ── CALENDARIO TECNICO ───────────────────────────────────────
var _calTecAnno = new Date().getFullYear();
var _calTecMese = new Date().getMonth();

async function loadCalendarioTecnico() {
  var mesi = ['Gennaio','Febbraio','Marzo','Aprile','Maggio','Giugno','Luglio','Agosto','Settembre','Ottobre','Novembre','Dicembre'];
  var titEl = ge('cal-tec-title');
  if(titEl) titEl.textContent = mesi[_calTecMese] + ' ' + _calTecAnno;

  // F10.3: date in ora locale (con toISOString il mese partiva dall'ultimo
  // giorno del mese prima e perdeva l'ultimo giorno del mese)
  var dataInizio = dataLocaleISO(new Date(_calTecAnno, _calTecMese, 1));
  var dataFine = dataLocaleISO(new Date(_calTecAnno, _calTecMese+1, 0));

  // Carica OdL assegnati al tecnico
  // F10.3: con sql/43 anche l'ora dell'appuntamento fissato (js/41); gli
  // interventi senza appuntamento fissato il database non li restituisce.
  var colApp = (typeof colonneAppuntamento === 'function') ? await colonneAppuntamento() : '';
  var r = await db.from('ordini_lavoro')
    .select('id,numero,tipo,stato,data_pianificata,fascia_oraria,note_per_tecnico,sede_id,clienti(ragione_sociale)' + colApp)
    .eq('tecnico_id', ME.id)
    .gte('data_pianificata', dataInizio)
    .lte('data_pianificata', dataFine)
    .neq('stato','annullato')
    .order('data_pianificata');

  // Carica sedi separatamente per gli OdL che hanno sede_id
  var sedeIds = (r.data||[]).map(function(o){return o.sede_id;}).filter(Boolean);
  var sediMap = {};
  if(sedeIds.length) {
    var rs = await db.from('sedi_cliente').select('id,tipo,nome,via,civico,citta').in('id',sedeIds);
    (rs.data||[]).forEach(function(s){ sediMap[s.id]=s; });
  }

  var odls = r.data || [];
  var el = ge('cal-tec-lista');
  if(!el) return;

  if(!odls.length) {
    el.innerHTML = '<div class="empty">Nessun intervento assegnato questo mese.</div>';
  } else {
    var tipi = {ordinario_programmato:'🔧 Manutenzione',ordinario_chiamata:'📞 Su chiamata',straordinario:'⚡ Straordinario',corso:'📚 Corso'};
    el.innerHTML = odls.map(function(o) {
      var cli = o.clienti?.ragione_sociale || '—';
      var data = o.data_pianificata ? new Date(o.data_pianificata+'T00:00:00').toLocaleDateString('it-IT',{weekday:'long',day:'2-digit',month:'long'}) : '—';
      var oraApp = (typeof oraAppuntamento === 'function') ? oraAppuntamento(o) : '';
      var fasciaStr = oraApp ? ' · 📞 ore ' + oraApp + ' (appuntamento con il cliente)' : (o.fascia_oraria ? ' · ' + o.fascia_oraria : '');
      var sedeObj = o.sede_id ? sediMap[o.sede_id] : null;
      var sede = sedeObj ? (sedeObj.tipo||'').toUpperCase() + (sedeObj.nome?' — '+sedeObj.nome:'') + ': ' + (sedeObj.via||'') + ' ' + (sedeObj.civico||'') + (sedeObj.citta?' ('+sedeObj.citta+')':'') : null;
      var canRichiedi = o.stato !== 'completato';
      // F24.10: data-liv/data-persona per i livelli Service e Corsi (js/12)
      return '<div style="border:0.5px solid var(--bo);border-radius:var(--rs);padding:14px;margin-bottom:10px"' + attrLivelloOdl(Object.assign({ tecnico_id: ME.id }, o)) + '>' +
        '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">' +
          '<div style="flex:1">' +
            '<div style="font-size:13px;font-weight:600;margin-bottom:3px">' + esc(cli) + '</div>' +
            '<div style="font-size:12px;color:var(--m)">' + (tipi[o.tipo]||o.tipo) + esc(fasciaStr) + '</div>' +
            '<div style="font-size:13px;font-weight:500;color:var(--b);margin-top:4px">📅 ' + data + '</div>' +
            (sede ? '<div style="font-size:12px;color:var(--m);margin-top:3px">📍 ' + sede + '</div>' : '<div style="font-size:12px;color:var(--m);margin-top:3px">📍 Sede principale</div>') +
            (esc(o.note_per_tecnico) ? '<div style="font-size:12px;color:var(--a);margin-top:4px;padding:6px 8px;background:var(--al);border-radius:6px">📝 ' + esc(o.note_per_tecnico) + '</div>' : '') +
          '</div>' +
          '<div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">' +
            (canRichiedi ? '<button class="btn sm" data-id="'+o.id+'" data-data="'+o.data_pianificata+'" data-cli="'+cli+'" onclick="apriRichiestaModifica(this.dataset.id,this.dataset.data,this.dataset.cli)">✏️ Richiedi modifica</button>' : '') +
          '</div>' +
        '</div></div>';
    }).join('');
  }

  // F24.10: livelli del calendario (scadenze; Service, Corsi e Cantieri si
  // accendono e spengono qui, js/12)
  disegnaLivelliCalendario('calendario-tec', dataInizio, dataFine);

  // F22.8: i miei turni di reperibilità del mese (solo con sql/363)
  try { await mostraTurniCalendarioTecnico(_calTecAnno, _calTecMese); } catch(e){ console.warn('Turni di reperibilità:', e); }

  // Carica richieste in attesa del tecnico
  await loadRichiesteInAttesaTecnico();

  // F8.2: giorni di cantiere in cui il tecnico è in squadra (js/33, solo con sql/35)
  if (typeof caricaCantieriCalendarioTecnico === 'function') {
    try { await caricaCantieriCalendarioTecnico(_calTecAnno, _calTecMese); } catch(e){ console.warn('caricaCantieriCalendarioTecnico:', e); }
  }
  // F8.4: le mie ore in cantiere del mese (js/35, solo con sql/37)
  if (typeof caricaMieOreCalendarioTecnico === 'function') {
    try { await caricaMieOreCalendarioTecnico(_calTecAnno, _calTecMese); } catch(e){ console.warn('caricaMieOreCalendarioTecnico:', e); }
  }
}


// B5: vecchio modal m-schedula-tec + helpers rimossi. La funzione
// apriSchedulazionePersonale ora riusa m-odl in modalità 'tecnico-self'
// (definita più in basso). caricaSediSchedula e inviaSchedulazione
// sono diventate obsolete; loadSediForOdl e saveOdl coprono entrambi.

function calTecPrev() {
  _calTecMese--;
  if(_calTecMese < 0) { _calTecMese = 11; _calTecAnno--; }
  loadCalendarioTecnico();
}
function calTecNext() {
  _calTecMese++;
  if(_calTecMese > 11) { _calTecMese = 0; _calTecAnno++; }
  loadCalendarioTecnico();
}

async function loadRichiesteInAttesaTecnico() {
  var r = await db.from('richieste_modifica_odl')
    .select('*, ordini_lavoro(numero,clienti(ragione_sociale))')
    .eq('tecnico_id', ME.id)
    .eq('stato','in_attesa')
    .order('creato_il', {ascending:false})
    .limit(5);

  var richieste = r.data || [];
  var div = ge('cal-tec-richieste');
  var lista = ge('cal-tec-richieste-lista');
  if(!div || !lista) return;

  if(!richieste.length) { div.style.display='none'; return; }
  div.style.display = 'block';

  var stati = {in_attesa:'⏳ In attesa',approvata:'✅ Approvata',rifiutata:'❌ Rifiutata'};
  var statiCol = {in_attesa:'var(--a)',approvata:'var(--g)',rifiutata:'var(--r)'};
  lista.innerHTML = richieste.map(function(r) {
    var cli = r.ordini_lavoro?.clienti?.ragione_sociale || '—';
    var tipi = {cambio_data:'Cambio data',cambio_orario:'Cambio orario',rinvio:'Rinvio',annullamento:'Annullamento',note:'Note'};
    return '<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:0.5px solid var(--bo);font-size:13px">' +
      '<div><span style="font-weight:600">' + cli + '</span> · ' + (tipi[r.tipo_modifica]||r.tipo_modifica) +
        (r.data_richiesta ? ' → ' + new Date(r.data_richiesta+'T00:00:00').toLocaleDateString('it-IT') : '') +
        (esc(r.note_risposta) ? '<div style="font-size:11px;color:var(--m)">Risposta: ' + esc(r.note_risposta) + '</div>' : '') +
      '</div>' +
      '<span style="color:'+statiCol[r.stato]+';font-weight:600;white-space:nowrap">' + (stati[r.stato]||r.stato) + '</span>' +
    '</div>';
  }).join('');
}

function apriRichiestaModifica(odlId, dataAttuale, nomeCliente) {
  ricordaPosizionePagina();
  // Crea modal al volo
  var m = ge('m-richiesta-modifica');
  if(!m) {
    m = document.createElement('div');
    m.id = 'm-richiesta-modifica';
    m.className = 'mbg';
    m.innerHTML = '<div class="modal" style="max-width:480px">' +
      '<div class="mh">✏️ Richiesta modifica intervento <button class="mx" data-mid="m-richiesta-modifica" onclick="closeM(this.dataset.mid)">✕</button></div>' +
      '<div id="m-rich-body"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', function(e){ if(e.target===this) this.classList.remove('on'); });
  }

  ge('m-rich-body').innerHTML =
    '<div style="padding:16px">' +
    '<div style="font-size:13px;font-weight:600;margin-bottom:12px">Cliente: ' + nomeCliente + '</div>' +
    '<div class="f"><label>Tipo modifica *</label>' +
      '<select id="rich-tipo" style="width:100%" onchange="aggiornaFormRichiesta()">' +
        '<option value="cambio_data">📅 Cambio data</option>' +
        '<option value="cambio_orario">🕐 Cambio orario</option>' +
        '<option value="rinvio">⏭️ Rinvio</option>' +
        '<option value="annullamento">❌ Annullamento</option>' +
        '<option value="note">📝 Nota/comunicazione</option>' +
      '</select></div>' +
    '<div id="rich-data-field" class="f"><label>Nuova data richiesta</label><input type="date" id="rich-data"></div>' +
    '<div id="rich-ora-field" class="f" style="display:none"><label>Orario richiesto</label><input type="text" id="rich-ora" placeholder="Es: mattina, 09:00-12:00"></div>' +
    '<div class="f"><label>Motivo / note</label><textarea id="rich-note" style="min-height:80px" placeholder="Spiega il motivo della richiesta..."></textarea></div>' +
    '<div class="al2 i" style="margin-top:8px">La richiesta verrà inviata al capo tecnico e al titolare per approvazione.' +
      // F10.3: con sql/43 un cambio di data, orario o un rinvio approvato torna alla segreteria (js/41)
      ((typeof appuntamentiAttivi === 'function' && appuntamentiAttivi()) ? ' Se cambia data, orario o è un rinvio, dopo l\'approvazione la segreteria richiama il cliente: l\'intervento ricompare nel tuo calendario con il nuovo appuntamento.' : '') +
    '</div>' +
    '<div style="display:flex;gap:8px;margin-top:14px">' +
      '<button class="btn" data-mid="m-richiesta-modifica" onclick="closeM(this.dataset.mid)">Annulla</button>' +
      '<button class="btn p" data-odl="'+odlId+'" onclick="inviaRichiestaModifica(this.dataset.odl)">📤 Invia richiesta</button>' +
    '</div></div>';

  openM('m-richiesta-modifica');
}

function aggiornaFormRichiesta() {
  var tipo = ge('rich-tipo') ? ge('rich-tipo').value : '';
  var df = ge('rich-data-field');
  var of = ge('rich-ora-field');
  if(df) df.style.display = ['cambio_data','rinvio'].includes(tipo) ? 'block' : 'none';
  if(of) of.style.display = tipo === 'cambio_orario' ? 'block' : 'none';
}

async function inviaRichiestaModifica(odlId) {
  var tipo = ge('rich-tipo').value;
  var note = ge('rich-note').value.trim();
  if(!note) { toast('Scrivi il motivo della richiesta','err'); return; }

  var payload = {
    odl_id: odlId,
    tecnico_id: ME.id,
    tipo_modifica: tipo,
    data_richiesta: ge('rich-data').value || null,
    orario_richiesto: ge('rich-ora') ? ge('rich-ora').value || null : null,
    note_richiesta: note,
    stato: 'in_attesa'
  };

  var r = await db.from('richieste_modifica_odl').insert(payload);
  if(r.error) { toast('Errore: '+r.error.message,'err'); return; }

  toast('✅ Richiesta inviata! In attesa di approvazione.','ok');
  closeM('m-richiesta-modifica');
  await loadCalendarioTecnico();
}

// ── DASHBOARD CAPO TECNICO / TITOLARE: approva richieste ─────
async function loadRichiesteModifica(targetId) {
  var el = ge(targetId || 'dash-richieste-modifica');
  if(!el) return;

  var r = await db.from('richieste_modifica_odl')
    .select('*, utenti!richieste_modifica_odl_tecnico_id_fkey(nome,cognome), ordini_lavoro(numero,data_pianificata,clienti(ragione_sociale))')
    .eq('stato','in_attesa')
    .order('creato_il', {ascending:false});

  var richieste = r.data || [];
  var cnt = ge('dash-rich-count');
  if(cnt) { cnt.textContent = richieste.length; cnt.style.display = richieste.length ? 'inline' : 'none'; }

  if(!richieste.length) {
    el.innerHTML = '<div class="empty">✅ Nessuna richiesta in attesa</div>';
    return;
  }

  var tipi = {cambio_data:'📅 Cambio data',cambio_orario:'🕐 Cambio orario',rinvio:'⏭️ Rinvio',annullamento:'❌ Annullamento',note:'📝 Nota'};

  el.innerHTML = richieste.map(function(rq) {
    var tec = rq.utenti ? rq.utenti.nome+' '+rq.utenti.cognome : '—';
    var cli = rq.ordini_lavoro?.clienti?.ragione_sociale || '—';
    var dataAtt = rq.ordini_lavoro?.data_pianificata ? new Date(rq.ordini_lavoro.data_pianificata+'T00:00:00').toLocaleDateString('it-IT') : '—';
    var dataRich = rq.data_richiesta ? new Date(rq.data_richiesta+'T00:00:00').toLocaleDateString('it-IT') : null;
    return '<div style="border:0.5px solid var(--a);border-radius:var(--rs);padding:12px;margin-bottom:10px;background:var(--al)">' +
      '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">' +
        '<div style="flex:1">' +
          '<div style="font-size:13px;font-weight:600">' + (tipi[rq.tipo_modifica]||rq.tipo_modifica) + '</div>' +
          '<div style="font-size:12px;color:var(--m);margin-top:2px">Tecnico: <strong>' + tec + '</strong> · Cliente: <strong>' + cli + '</strong></div>' +
          '<div style="font-size:12px;color:var(--m)">Data attuale: ' + dataAtt + (dataRich ? ' → Richiesta: <strong>' + dataRich + '</strong>' : '') + '</div>' +
          (rq.orario_richiesto ? '<div style="font-size:12px;color:var(--m)">Orario: ' + rq.orario_richiesto + '</div>' : '') +
          '<div style="font-size:12px;margin-top:6px;padding:6px 8px;background:white;border-radius:6px">' + (rq.note_richiesta||'—') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="f" style="margin-top:10px"><label style="font-size:11px">Risposta (opzionale)</label>' +
        '<input type="text" id="rich-resp-'+rq.id+'" placeholder="Es: Approvato, spostato a mercoledì prossimo..." style="font-size:13px"></div>' +
      '<div style="display:flex;gap:8px;margin-top:10px">' +
        '<button class="btn p" data-id="'+rq.id+'" data-odl="'+rq.odl_id+'" data-tipo="'+rq.tipo_modifica+'" data-data="'+(rq.data_richiesta||'')+'" data-stato="approvata" onclick="rispondiRichiestaBtn(this)">✅ Approva</button>' +
        '<button class="btn warn" data-id="'+rq.id+'" data-stato="rifiutata" onclick="rispondiRichiestaBtn(this)">❌ Rifiuta</button>' +
      '</div></div>';
  }).join('');
}


function rispondiRichiestaBtn(btn) {
  var id = btn.dataset.id;
  var odl = btn.dataset.odl || null;
  var tipo = btn.dataset.tipo || null;
  var data = btn.dataset.data || null;
  var stato = btn.dataset.stato;
  rispondiRichiesta(id, odl, tipo, data, stato);
}

async function rispondiRichiesta(richId, odlId, tipo, nuovaData, stato) {
  var nota = ge('rich-resp-'+richId) ? ge('rich-resp-'+richId).value : '';

  // Se approvata e cambio data: aggiorna l'OdL
  if(stato === 'approvata' && odlId) {
    if(['cambio_data','rinvio'].includes(tipo) && nuovaData) {
      await db.from('ordini_lavoro').update({data_pianificata: nuovaData}).eq('id', odlId);
    }
    if(tipo === 'annullamento') {
      await db.from('ordini_lavoro').update({stato: 'annullato'}).eq('id', odlId);
    }
  }

  // Aggiorna stato richiesta
  var r = await db.from('richieste_modifica_odl').update({
    stato: stato,
    note_risposta: nota || null,
    risposto_da: ME.id,
    risposto_il: new Date().toISOString()
  }).eq('id', richId);

  if(r.error) { toast('Errore: '+r.error.message,'err'); return; }
  toast(stato==='approvata' ? '✅ Richiesta approvata' : '❌ Richiesta rifiutata', 'ok');
  await loadRichiesteModifica();
  if(ge('pg-calendario') && ge('pg-calendario').classList.contains('on')) loadCalendario();
}

// ── DASHBOARD TICKET ─────────────────────────────────────────
async function loadDashTicket(targetId) {
  var el = ge(targetId || 'dash-ticket-lista');
  var cnt = ge('dash-ticket-count');
  if(!el) return;

  // Query base senza filtro stato
  var query = db.from('ticket_clienti')
    .select('*, clienti(ragione_sociale)')
    .is('eliminato_il', null)
    .neq('stato','chiuso')
    .order('creato_il', {ascending:false})
    .limit(20);

  // Filtra per reparto in base al ruolo
  if(ROLE === 'capo_tecnico') query = query.in('assegnato_a',['capo_tecnico']);
  if(ROLE === 'commerciale') query = query.in('assegnato_a',['commerciale']);
  // segreteria e titolare vedono tutto

  var r = await query;
  var tickets = r.data || [];

  if(r.error) {
    el.innerHTML = '<div style="color:red;padding:10px">Errore query: ' + r.error.message + '</div>';
    return;
  }

  if(cnt) {
    cnt.textContent = tickets.length + ' aperte';
    cnt.style.display = tickets.length ? 'inline' : 'none';
  }

  if(!tickets.length) {
    // Riordino del 17/11: tolta la riga "Debug: ROLE=…" (una lettura in più
    // e i titoli delle richieste di altri sullo schermo del capo tecnico).
    el.innerHTML = '<div class="empty">✅ Nessuna richiesta aperta</div>';
    return;
  }

  var tipiIcon = {segnalazione:'🚨',intervento:'🔧',preventivo:'💼',reclamo:'⚠️'};
  var prioritaCol = {bassa:'var(--m)',normale:'var(--b)',alta:'var(--a)',urgente:'var(--r)'};

  el.innerHTML = tickets.map(function(t) {
    var dt = new Date(t.creato_il).toLocaleDateString('it-IT');
    var cli = t.clienti?.ragione_sociale || '—';
    return '<div style="display:flex;justify-content:space-between;align-items:flex-start;padding:10px 0;border-bottom:0.5px solid var(--bo);gap:10px">' +
      '<div style="flex:1">' +
        '<div style="display:flex;align-items:center;gap:8px;margin-bottom:2px">' +
          '<span style="font-size:16px">'+(tipiIcon[t.tipo]||'📋')+'</span>' +
          '<span style="font-size:13px;font-weight:600">'+esc(t.titolo)+'</span>' +
          '<span style="width:8px;height:8px;border-radius:50%;background:'+(prioritaCol[t.priorita]||'var(--m)')+'"></span>' +
        '</div>' +
        '<div style="font-size:12px;color:var(--m)">'+esc(cli)+' · '+dt+'</div>' +
        htmlRigaPrimaRispostaReclamo(t) +
        htmlRigaScadenzaChiamata(t) +
        (esc(t.descrizione) ? '<div style="font-size:12px;color:var(--t);margin-top:4px;opacity:.8">'+esc(t.descrizione).substring(0,80)+(esc(t.descrizione).length>80?'...':'')+'</div>' : '') +
      '</div>' +
      '<div style="display:flex;gap:6px;flex-shrink:0">' +
        '<button class="btn sm p" data-id="'+t.id+'" onclick="apriTicket(this.dataset.id)">Gestisci</button>' +
      '</div>' +
    '</div>';
  }).join('');
}

async function apriTicket(id) {
  // Apri modal gestione ticket
  var r = await db.from('ticket_clienti')
    .select('*, clienti(ragione_sociale,referente_telefono,referente_email)')
    .eq('id', id).single();
  if(r.error || !r.data) { toast('Errore caricamento della richiesta','err'); return; }
  var t = r.data;

  // Carica allegati
  var ra = await db.from('ticket_allegati').select('*').eq('ticket_id', id);
  var allegati = ra.data || [];

  var tipiIcon = {segnalazione:'🚨',intervento:'🔧',preventivo:'💼',reclamo:'⚠️'};
  var tipiLabel = {segnalazione:'Segnalazione',intervento:'Richiesta intervento',preventivo:'Richiesta preventivo',reclamo:'Reclamo'};
  // F22.2: reclamo (sql/358): collegamenti e prima risposta al cliente
  RECLAMI.aperto = null;
  var htmlReclamo = t.tipo === 'reclamo' ? await htmlReclamoTicket(t) : '';
  // F22.3: intervento in garanzia dal reclamo (js/42, con sql/359; senza, vuoto)
  var htmlGaranzia = (t.tipo === 'reclamo' && typeof htmlGaranziaReclamo === 'function') ? await htmlGaranziaReclamo(t).catch(function(e) { console.warn('Garanzia del reclamo:', e); return ''; }) : '';
  // F22.7: chiamata (segnalazione o intervento): tempi, prezzi, accettazione, intervento collegato
  CHIAMATE.aperta = eChiamata(t) ? t : null;
  var htmlChiamata = eChiamata(t) ? await htmlChiamataTicket(t).catch(function(e) { console.warn('Chiamata:', e); return ''; }) : '';

  var allegatHtml = allegati.length ? allegati.map(function(a){
    return '<button class="btn sm" data-path="'+esc(a.storage_path)+'" data-nome="'+esc(a.nome_file)+'" onclick="scaricaAllegato(this.dataset.path,this.dataset.nome)">📎 '+esc(a.nome_file)+'</button>';
  }).join('') : '<span style="font-size:12px;color:var(--m)">Nessun allegato</span>';

  var html = '<div style="padding:16px">' +
    '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px">' +
      '<span style="font-size:24px">'+(tipiIcon[t.tipo]||'📋')+'</span>' +
      '<div><div style="font-size:16px;font-weight:700">'+esc(t.titolo)+'</div>' +
      '<div style="font-size:12px;color:var(--m)">'+(tipiLabel[t.tipo]||t.tipo)+' · '+new Date(t.creato_il).toLocaleDateString('it-IT')+'</div></div>' +
    '</div>' +
    '<div class="g2" style="margin-bottom:14px">' +
      '<div style="background:var(--bg);border-radius:var(--rs);padding:12px"><div style="font-size:11px;color:var(--m);margin-bottom:4px">CLIENTE</div>' +
        '<div style="font-weight:600">'+( t.clienti?.ragione_sociale||'—')+'</div>' +
        (t.clienti?.referente_telefono ? '<div style="font-size:12px">📞 '+t.clienti.referente_telefono+'</div>' : '') +
        (t.clienti?.referente_email ? '<div style="font-size:12px">✉️ '+t.clienti.referente_email+'</div>' : '') +
      '</div>' +
      '<div style="background:var(--bg);border-radius:var(--rs);padding:12px"><div style="font-size:11px;color:var(--m);margin-bottom:4px">SEDE</div>' +
        '<div>'+(t.sede_id ? 'Sede specifica' : 'Sede principale')+'</div>' +
      '</div>' +
    '</div>' +
    htmlReclamo +
    htmlChiamata +
    (esc(t.descrizione) ? '<div style="background:var(--bg);border-radius:var(--rs);padding:12px;margin-bottom:14px"><div style="font-size:11px;color:var(--m);margin-bottom:6px">DESCRIZIONE</div><div style="font-size:13px">'+esc(t.descrizione)+'</div></div>' : '') +
    '<div style="margin-bottom:14px"><div style="font-size:11px;color:var(--m);margin-bottom:6px">ALLEGATI</div><div style="display:flex;flex-wrap:wrap;gap:6px">'+allegatHtml+'</div></div>' +
    '<div class="f"><label>Note interne</label><textarea id="ticket-note-int" style="min-height:60px" placeholder="Aggiungi note per il team...">'+(esc(t.note_interne)||'')+'</textarea></div>' +
    '<div class="fr" style="margin-top:12px">' +
      '<div class="f"><label>Stato</label><select id="ticket-stato"><option value="aperto"'+(t.stato==='aperto'?' selected':'')+'>🟡 Aperto</option><option value="in_lavorazione"'+(t.stato==='in_lavorazione'?' selected':'')+'>🔵 In lavorazione</option><option value="chiuso"'+(t.stato==='chiuso'?' selected':'')+'>✅ Chiuso</option></select></div>' +
      '<div class="f"><label>Priorità</label><select id="ticket-priorita"><option value="bassa"'+(t.priorita==='bassa'?' selected':'')+'>⬇️ Bassa</option><option value="normale"'+(t.priorita==='normale'?' selected':'')+'>➡️ Normale</option><option value="alta"'+(t.priorita==='alta'?' selected':'')+'>⬆️ Alta</option><option value="urgente"'+(t.priorita==='urgente'?' selected':'')+'>🔴 Urgente</option></select></div>' +
    '</div>' +
    // Pianifica intervento (solo per tipo intervento/segnalazione)
    ((['intervento','segnalazione','reclamo'].includes(t.tipo) && t.stato !== 'chiuso') ?
      '<div style="background:var(--gl);border-radius:var(--rs);padding:14px;margin-top:14px">' +
        '<div style="font-size:13px;font-weight:600;margin-bottom:10px;color:var(--g)">📅 Pianifica intervento</div>' +
        '<div class="fr">' +
          '<div class="f" style="margin:0"><label style="font-size:11px">Data intervento</label><input type="date" id="ticket-piano-data"></div>' +
          '<div class="f" style="margin:0"><label style="font-size:11px">Tecnico</label><select id="ticket-piano-tec" style="width:100%"><option value="">— Seleziona —</option>'+
            UTENTI.filter(function(u){return ['tecnico','capo_tecnico'].includes(u.ruolo);}).map(function(u){return '<option value="'+u.id+'">'+esc(u.nome)+' '+esc(u.cognome)+'</option>';}).join('')+
          '</select></div>' +
        '</div>' +
        '<button class="btn p" style="margin-top:8px;width:100%" data-tid="'+t.id+'" data-cid="'+t.cliente_id+'" data-sid="'+(t.sede_id||'')+'" onclick="pianificaDaTicketBottone(this)">✅ Crea ordine di lavoro e pianifica</button>' +
      '</div>'
    : '') +
    htmlGaranzia +
    '<div style="display:flex;gap:8px;margin-top:16px">' +
      '<button class="btn" data-mid="m-ticket" onclick="closeM(this.dataset.mid)">Chiudi</button>' +
      '<button class="btn p" data-id="'+t.id+'" onclick="salvaTicket(this.dataset.id)">💾 Salva</button>' +
      (ROLE==='titolare'||ROLE==='segreteria' ? '<button class="btn" data-id="'+t.id+'" onclick="eliminaTicket(this.dataset.id)" style="color:var(--r)">🗑️</button>' : '') +
    '</div>' +
  '</div>';

  // Mostra in modal
  var m = ge('m-ticket');
  if(!m) {
    m = document.createElement('div');
    m.id = 'm-ticket';
    m.className = 'mbg';
    m.innerHTML = '<div class="modal" style="max-width:680px"><div class="mh">Gestione richiesta <button class="mx" data-mid="m-ticket" onclick="closeM(this.dataset.mid)">✕</button></div><div id="m-ticket-body"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', function(e){ if(e.target===this) this.classList.remove('on'); });
  }
  ge('m-ticket-body').innerHTML = html;
  m.classList.add('on');

  ripristinaPosizionePagina();
}


async function pianificaDaTicket(ticketId, cliId, sedeId) {
  var data = ge('ticket-piano-data') ? ge('ticket-piano-data').value : '';
  var tecId = ge('ticket-piano-tec') ? ge('ticket-piano-tec').value : '';
  if(!data) { toast('Seleziona la data intervento','err'); return; }
  // F22.7: solo conferme (scadenza della priorità, listino senza accettazione scritta, intervento già collegato)
  if(!(await confermeChiamataPrimaDiPianificare(ticketId, cliId, data))) return;
  var urgente = ge('ticket-priorita') && ge('ticket-priorita').value === 'urgente';

  // Crea OdL collegato al ticket
  var rOdl = await db.from('ordini_lavoro').insert({
    cliente_id: cliId,
    tipo: 'ordinario_chiamata',
    tecnico_id: tecId || null,
    data_pianificata: data,
    sede_id: sedeId || null,
    stato: 'pianificato',
    note_per_tecnico: (RECLAMI.aperto && RECLAMI.aperto.id === ticketId && RECLAMI.aperto.tipo === 'reclamo')
      ? 'Intervento da reclamo del cliente: ' + RECLAMI.aperto.titolo : (urgente ? 'Intervento da richiesta cliente (chiamata urgente)' : 'Intervento da richiesta cliente')
  }).select().single();

  if(rOdl.error) { toast('Errore creazione intervento: '+rOdl.error.message,'err'); return; }

  // Aggiorna ticket: salva odl_id per mostrare data al cliente nel portale
  await db.from('ticket_clienti').update({
    stato: 'in_lavorazione',
    odl_id: rOdl.data.id,
    note_interne: (ge('ticket-note-int').value||'') || null,
    aggiornato_il: new Date().toISOString()
  }).eq('id', ticketId);

  toast(rOdl.data.appuntamento_richiesto && !rOdl.data.appuntamento_fissato
    ? '✅ Intervento creato. Il tecnico lo vede dopo l\'appuntamento: «📞 Fissa appuntamento» nella richiesta o in Appuntamenti da fissare'
    : '✅ Intervento pianificato e richiesta aggiornata','ok');
  chiudiModal('m-ticket');
  loadDash();
  await loadDashTicket();
  if(ge('pg-interventi') && ge('pg-interventi').classList.contains('on')) loadOdl();

  ripristinaPosizionePagina();
}

async function salvaTicket(id) {
  // F22.2: chiudere un reclamo senza prima risposta registrata = solo conferma
  var rec = RECLAMI.aperto && RECLAMI.aperto.id === id ? RECLAMI.aperto : null;
  if (rec && rec.tipo === 'reclamo' && !rec.prima_risposta_il && ge('ticket-stato').value === 'chiuso'
      && !confirm('La prima risposta al cliente non è registrata. Chiudere lo stesso il reclamo?')) return;
  var r = await db.from('ticket_clienti').update({
    stato: ge('ticket-stato').value,
    priorita: ge('ticket-priorita').value,
    note_interne: ge('ticket-note-int').value || null,
    aggiornato_il: new Date().toISOString()
  }).eq('id', id);
  if(r.error) { toast('Errore: '+r.error.message,'err'); return; }
  // F22.7: chiamata messa urgente (con sql/362 il database avvisa il capo tecnico)
  var ch = CHIAMATE.aperta && CHIAMATE.aperta.id === id ? CHIAMATE.aperta : null;
  var avvisato = ch && ch.priorita !== 'urgente' && ge('ticket-priorita').value === 'urgente' && !ch.odl_id && ge('ticket-stato').value !== 'chiuso' && CHIAMATE.attivo === true;
  toast(avvisato ? '✅ Richiesta aggiornata: chiamata urgente, il capo tecnico riceve l\'avviso' : '✅ Richiesta aggiornata','ok');
  closeM('m-ticket');
  await loadDashTicket();
  if (ch && typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}

async function eliminaTicket(id) {
  if(!confirm('Eliminare questa richiesta? (Soft-delete: la traccia resta nel DB)')) return;
  // Allegati: hard-delete (sono solo metadati di file)
  await db.from('ticket_allegati').delete().eq('ticket_id', id);
  // Ticket: soft-delete
  var r = await softDel('ticket_clienti').eq('id', id);
  if(r.error){ toast('Errore: '+r.error.message,'err'); return; }
  toast('Richiesta eliminata','ok');
  closeM('m-ticket');
  await loadDashTicket();
}

async function scaricaAllegato(path, nomeFile) {
  var r = await firmaFile('ticket-allegati', path, 3600);
  if(r.error) { toast('Errore download','err'); return; }
  var a = document.createElement('a');
  a.href = r.data.signedUrl; a.download = nomeFile; a.target='_blank';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
}

// ── F22.7 GUASTI E CHIAMATE (tempi sempre; avviso e accettazione con sql/362) ──
// Una "Richiesta del cliente" di tipo segnalazione o intervento è una
// CHIAMATA (guasto). Tempi dalla priorità che c'è già (ticket_clienti.priorita,
// dal portale arriva 'normale'): urgente = in giornata, alta = 1 giorno
// lavorativo, normale = 3 giorni lavorativi (aggiungiGgLav di js/01, con le
// festività), bassa = nessuna scadenza. Si conta dal giorno in cui la
// richiesta è arrivata; vale finché la chiamata non ha il suo intervento.
// Nella finestra «Gestione richiesta»: riquadro CHIAMATA con i tempi, i prezzi
// (contratto di manutenzione in vigore = prezzi del contratto, l'intervento
// su chiamata si fattura a parte; senza contratto = listino e accettazione
// scritta del cliente prima di partire, salvo urgenza) e l'intervento
// collegato con «📞 Fissa appuntamento» (js/41: senza appuntamento il tecnico
// non lo vede, sql/50). «✅ Crea ordine di lavoro e pianifica» chiede solo
// CONFERME (regola di Erika, nessun blocco): data oltre la scadenza, cliente
// senza contratto e senza accettazione scritta (con sql/362, non per le
// urgenti), richiesta che ha già un intervento.
// Con sql/362: «✍️ Registra accettazione scritta» (registra_accettazione_listino:
// titolare, segreteria, capo tecnico; «Togli» solo titolare e segreteria) con
// il documento facoltativo negli allegati della richiesta; avviso urgente
// «chiamata_urgente» al capo tecnico quando una chiamata diventa urgente
// (lo crea il database; js/58 lo apre sulla richiesta). Cosa tocca a me del
// capo tecnico: «Chiamate urgenti o in scadenza da pianificare» (js/46).
// Senza sql/362: tempi, prezzi e conferme sulla data come sopra; niente
// accettazione, niente conferma sul listino, niente avviso.
const CHIAMATE = { attivo: null, aperta: null };
const TIPI_CHIAMATA = ['segnalazione', 'intervento'];
const GIORNI_PRIORITA_CHIAMATA = { urgente: 0, alta: 1, normale: 3, bassa: null };
const RUOLI_ACCETTAZIONE_LISTINO = ['titolare', 'segreteria', 'capo_tecnico'];
const RUOLI_TOGLI_ACCETTAZIONE = ['titolare', 'segreteria'];
const MODI_ACCETTAZIONE_LISTINO = {
  firma: '✍️ Modulo firmato', email: '✉️ Email', pec: '📨 PEC', whatsapp: '💬 WhatsApp', allegato: '📎 Documento negli allegati', altro: 'Altro'
};

// sql/362 eseguito? (guasti_chiamate_attivo; senza, niente accettazione)
async function verificaChiamateDisponibili() {
  if (CHIAMATE.attivo !== null) return CHIAMATE.attivo;
  try {
    var r = await db.rpc('guasti_chiamate_attivo');
    if (!r.error) CHIAMATE.attivo = r.data === true;
    else if (r.error.code === 'PGRST202' || r.error.code === '42883' || /guasti_chiamate_attivo/.test(r.error.message || '')) CHIAMATE.attivo = false;
    else return false;
  } catch (e) { return false; }
  return CHIAMATE.attivo;
}

function eChiamata(t) { return !!t && TIPI_CHIAMATA.includes(t.tipo); }

// Giorno entro cui fare l'intervento (AAAA-MM-GG) o null
function scadenzaChiamata(t) {
  if (!eChiamata(t) || !t.creato_il) return null;
  var gg = GIORNI_PRIORITA_CHIAMATA[t.priorita || 'normale'];
  if (gg === null || gg === undefined) return null;
  var arrivo = dataLocaleISO(new Date(t.creato_il));
  return gg === 0 ? arrivo : aggiungiGgLav(arrivo, gg);
}

// { classe: e|w, testo, ritardo } o null (chiusa, con intervento, senza scadenza)
function statoScadenzaChiamata(t) {
  if (!eChiamata(t) || t.stato === 'chiuso' || t.odl_id) return null;
  var entro = scadenzaChiamata(t);
  if (!entro) return null;
  var oggi = dataLocaleISO();
  var urgente = t.priorita === 'urgente';
  if (entro < oggi) return { classe: 'e', ritardo: true, testo: '⏰ Intervento in ritardo: ' + (urgente ? 'era urgente, andava fatto il ' : 'andava fatto entro il ') + fd(entro) };
  if (entro === oggi) return { classe: urgente ? 'e' : 'w', ritardo: false, testo: urgente ? '🔴 Urgente: intervento in giornata (oggi)' : '⏱️ Intervento entro oggi' };
  return { classe: 'w', ritardo: false, testo: '⏱️ Intervento entro il ' + fd(entro) + (t.priorita === 'alta' ? ' (alta: 1 giorno lavorativo)' : ' (3 giorni lavorativi)') };
}

// Riga corta nelle liste delle richieste (vuota se non serve)
function htmlRigaScadenzaChiamata(t) {
  var st = statoScadenzaChiamata(t);
  if (!st) return '';
  return '<div class="chm-scadenza" style="font-size:12px;font-weight:600;color:' + (st.classe === 'e' ? 'var(--r)' : 'var(--a)') + ';margin-top:2px">' + esc(st.testo) + '</div>';
}

// Contratto di manutenzione del cliente al giorno indicato:
// { stato: 'attivo'|'assente'|'scaduto'|'non_rinnovato'|'non_iniziato'|'sconosciuto', fine }
async function contrattoChiamata(cliId, giorno) {
  if (!cliId) return { stato: 'sconosciuto' };
  var r = await db.from('clienti_periodicita').select('id,data_inizio_contratto,data_fine_contratto,contratto_stato')
    .eq('cliente_id', cliId).order('creato_il', { ascending: true, nullsFirst: false }).limit(1);
  if (r.error) return { stato: 'sconosciuto' };
  var c = (r.data || [])[0] || null;
  if (typeof statoContrattoAlGiorno === 'function') return statoContrattoAlGiorno(c, giorno || dataLocaleISO());
  return c ? { stato: 'attivo', fine: c.data_fine_contratto || null } : { stato: 'assente' };
}

// Riquadro CHIAMATA della finestra «Gestione richiesta» (apriTicket)
async function htmlChiamataTicket(t) {
  if (!eChiamata(t)) return '';
  var attivo = await verificaChiamateDisponibili();
  var parti = [];
  var st = statoScadenzaChiamata(t);
  var etichette = { urgente: 'urgente: in giornata', alta: 'alta: entro 1 giorno lavorativo', normale: 'normale: entro 3 giorni lavorativi', bassa: 'bassa: senza scadenza' };
  parti.push('<div style="font-size:12px;color:var(--m)">Priorità ' + esc(etichette[t.priorita || 'normale'] || t.priorita) +
    ' (dal giorno di arrivo, ' + esc(new Date(t.creato_il).toLocaleDateString('it-IT')) + '). La cambi qui sotto con <b>Priorità</b> e <b>💾 Salva</b>' +
    (attivo ? '; con «Urgente» arriva subito l\'avviso al capo tecnico.' : '.') + '</div>');
  if (st) parti.push('<div class="al2 ' + st.classe + '" style="margin:6px 0 0">' + esc(st.testo) + '</div>');
  // F22.8: chiamata fuori orario (reperibile e uscita proposta)
  parti.push(await htmlFuoriOrarioChiamata(t).catch(function(e) { console.warn('Fuori orario:', e); return ''; }));

  // Prezzi: contratto o listino
  var ctr = await contrattoChiamata(t.cliente_id, dataLocaleISO());
  var senzaContratto = ctr.stato !== 'attivo' && ctr.stato !== 'sconosciuto';
  if (ctr.stato === 'attivo') {
    parti.push('<div class="chm-prezzi" style="font-size:13px;margin-top:8px">📄 <b>Contratto di manutenzione in vigore</b>' + (ctr.fine ? ' (fino al ' + esc(fd(ctr.fine)) + ')' : '') +
      ': l\'intervento su chiamata è fuori dal contratto e si fattura a parte, ai <b>prezzi del contratto</b>.</div>');
  } else if (senzaContratto) {
    var perche = { assente: 'Il cliente non ha un contratto di manutenzione', scaduto: 'Il contratto di manutenzione è scaduto', non_rinnovato: 'Il contratto di manutenzione non è stato rinnovato', non_iniziato: 'Il contratto di manutenzione non è ancora iniziato' }[ctr.stato] || 'Nessun contratto in vigore';
    parti.push('<div class="chm-prezzi" style="font-size:13px;margin-top:8px">📋 ' + esc(perche) + ': si lavora ai <b>prezzi del listino</b>. ' +
      'Prima di partire serve l\'<b>accettazione scritta</b> del cliente (salvo urgenza).</div>');
    if (attivo) parti.push(htmlAccettazioneListino(t));
  }

  // Intervento collegato
  if (t.odl_id) parti.push(await htmlInterventoChiamata(t.odl_id));
  return '<div id="chm-riquadro" style="background:var(--bg);border-radius:var(--rs);padding:12px;margin-bottom:14px;border-left:3px solid ' + (t.priorita === 'urgente' ? 'var(--r)' : 'var(--b)') + '">' +
    '<div style="font-size:11px;color:var(--m);margin-bottom:6px">CHIAMATA</div>' + parti.join('') + '</div>';
}

function htmlAccettazioneListino(t) {
  if (t.accettazione_listino_il) {
    return '<div class="al2 ok chm-accettata" style="margin:8px 0 0">✅ Accettazione scritta registrata il ' + esc(dataOraReclamo(t.accettazione_listino_il)) +
      (t.accettazione_listino_da_nome ? ' da ' + esc(t.accettazione_listino_da_nome) : '') +
      (t.accettazione_listino_modo ? ' · ' + esc(MODI_ACCETTAZIONE_LISTINO[t.accettazione_listino_modo] || t.accettazione_listino_modo) : '') +
      (t.accettazione_listino_nota ? '<br><span style="font-size:12px">' + esc(t.accettazione_listino_nota) + '</span>' : '') +
      (RUOLI_TOGLI_ACCETTAZIONE.includes(ROLE) ? ' <button class="btn sm" style="margin-left:6px" data-id="' + esc(t.id) + '" onclick="togliAccettazioneListino(this)">Togli</button>' : '') +
    '</div>';
  }
  if (!RUOLI_ACCETTAZIONE_LISTINO.includes(ROLE)) {
    return '<div class="al2 w" style="margin:8px 0 0">Accettazione scritta non ancora registrata.</div>';
  }
  return '<div style="margin-top:8px">' +
    '<div class="al2 w" style="margin:0 0 8px">Accettazione scritta non ancora registrata.</div>' +
    '<div class="fr">' +
      '<div class="f" style="margin:0"><label for="chm-modo">Come ha accettato</label><select id="chm-modo">' +
        Object.keys(MODI_ACCETTAZIONE_LISTINO).map(function(k) { return '<option value="' + k + '">' + MODI_ACCETTAZIONE_LISTINO[k] + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="f" style="margin:0"><label for="chm-nota">Nota (facoltativa)</label><input type="text" id="chm-nota" maxlength="500" placeholder="es. Mail del referente del 21/12"></div>' +
    '</div>' +
    '<div class="f" style="margin:6px 0 0"><label for="chm-file">Documento firmato o mail (facoltativo, va negli allegati)</label><input type="file" id="chm-file" accept=".pdf,.jpg,.jpeg,.png,.eml,.msg"></div>' +
    '<button class="btn p sm" style="margin-top:8px" data-id="' + esc(t.id) + '" data-cliente="' + esc(t.cliente_id || '') + '" onclick="registraAccettazioneListino(this)">✍️ Registra accettazione scritta</button>' +
  '</div>';
}

async function htmlInterventoChiamata(odlId) {
  var r = await db.from('ordini_lavoro').select('id,numero,data_pianificata,stato,tecnico_id,appuntamento_richiesto,appuntamento_fissato').eq('id', odlId).maybeSingle();
  if (r.error || !r.data) return '<div style="font-size:13px;margin-top:8px">🔧 Intervento collegato.</div>';
  var o = r.data;
  var tec = (UTENTI || []).find(function(u) { return u.id === o.tecnico_id; });
  var aperto = ['da_pianificare', 'pianificato'].includes(o.stato || 'da_pianificare');
  var serveApp = aperto && o.appuntamento_richiesto && !o.appuntamento_fissato;
  return '<div class="chm-intervento" style="font-size:13px;margin-top:8px">🔧 <b>Intervento collegato</b>' + (o.numero ? ' n. ' + esc(o.numero) : '') +
    (o.data_pianificata ? ' del ' + esc(fd(o.data_pianificata)) : '') + ' · tecnico: ' + (tec ? esc(tec.nome + ' ' + tec.cognome) : 'da assegnare') +
    (serveApp ? '<div class="al2 w" style="margin:6px 0 0">📞 Appuntamento con il cliente da fissare: il tecnico vede l\'intervento solo dopo.' +
        (typeof apriFissaAppuntamento === 'function' && typeof RUOLI_FISSA_APPUNTAMENTO !== 'undefined' && RUOLI_FISSA_APPUNTAMENTO.includes(ROLE)
          ? ' <button class="btn sm p" style="margin-left:6px" data-id="' + esc(o.id) + '" onclick="closeM(\'m-ticket\');apriFissaAppuntamento(this.dataset.id)">📞 Fissa appuntamento</button>' : '') + '</div>'
      : (aperto && o.appuntamento_fissato ? '<div style="font-size:12px;color:var(--g);margin-top:4px">✅ Appuntamento fissato: è nel calendario del tecnico.</div>' : '')) +
  '</div>';
}

async function registraAccettazioneListino(btn) {
  if (btn.disabled) return;
  var id = btn.dataset.id;
  var modo = v('chm-modo') || 'altro';
  var nota = (v('chm-nota') || '').trim();
  var file = ge('chm-file') && ge('chm-file').files && ge('chm-file').files[0];
  if (modo === 'allegato' && !file && !confirm('Hai scelto «Documento negli allegati» ma non hai scelto il file. Registrare lo stesso?')) return;
  btn.disabled = true;
  if (file) {
    var percorso = (btn.dataset.cliente || 'senza-cliente') + '/tickets/' + id + '/' + Date.now() + '_' + file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    var up = await db.storage.from('ticket-allegati').upload(percorso, file, { upsert: false, contentType: file.type || 'application/octet-stream' });
    var reg = up.error ? up : await db.from('ticket_allegati').insert({ ticket_id: id, nome_file: file.name, storage_path: percorso });
    if (reg.error && !confirm('Il documento non si è caricato (' + reg.error.message + '). Registrare lo stesso l\'accettazione?')) { btn.disabled = false; return; }
  }
  var r = await db.rpc('registra_accettazione_listino', { p_ticket_id: id, p_modo: modo, p_nota: nota || null });
  if (r.error) { btn.disabled = false; toast('Errore: ' + r.error.message, 'err'); return; }
  toast('✅ Accettazione scritta registrata', 'ok');
  closeM('m-ticket');
  await apriTicket(id);
}

async function togliAccettazioneListino(btn) {
  if (btn.disabled) return;
  if (!confirm('Togliere l\'accettazione scritta registrata? (il documento resta negli allegati)')) return;
  btn.disabled = true;
  var id = btn.dataset.id;
  var r = await db.rpc('togli_accettazione_listino', { p_ticket_id: id });
  if (r.error) { btn.disabled = false; toast('Errore: ' + r.error.message, 'err'); return; }
  toast('Accettazione tolta', 'ok');
  closeM('m-ticket');
  await apriTicket(id);
}

// Bottone «✅ Crea ordine di lavoro e pianifica»: doppio tocco = una sola
// creazione (anche con le conferme dei corsi di js/178 e quelle qui sotto)
async function pianificaDaTicketBottone(btn) {
  if (btn.dataset.inCorso === '1') return;
  btn.dataset.inCorso = '1';
  try { await pianificaDaTicket(btn.dataset.tid, btn.dataset.cid, btn.dataset.sid); }
  finally { delete btn.dataset.inCorso; }
}

// Conferme prima di creare l'intervento dalla chiamata (true = si va avanti)
async function confermeChiamataPrimaDiPianificare(ticketId, cliId, data) {
  var r = await db.from('ticket_clienti').select('*').eq('id', ticketId).maybeSingle();
  var t = r.data;
  if (r.error || !t) return true;
  if (t.odl_id && !confirm('Questa richiesta ha già un intervento collegato. Crearne un altro?')) return false;
  if (!eChiamata(t)) return true;
  // priorità scelta nella finestra (anche se non ancora salvata)
  if (ge('ticket-priorita') && ge('ticket-priorita').value) t.priorita = ge('ticket-priorita').value;
  var entro = scadenzaChiamata(t);
  if (entro && data > entro && !confirm((t.priorita === 'urgente' ? 'Chiamata URGENTE: l\'intervento va fatto in giornata (' + fd(entro) + ').'
      : 'Per la priorità «' + (t.priorita || 'normale') + '» l\'intervento va fatto entro il ' + fd(entro) + '.') +
      '\nPianificarlo lo stesso il ' + fd(data) + '?')) return false;
  if (t.priorita !== 'urgente' && !t.accettazione_listino_il && await verificaChiamateDisponibili()) {
    var ctr = await contrattoChiamata(cliId, data);
    if (ctr.stato !== 'attivo' && ctr.stato !== 'sconosciuto' && !confirm('Il cliente non ha un contratto di manutenzione in vigore: si lavora ai prezzi del listino ' +
        'e prima di partire serve la sua accettazione scritta, che non è registrata (riquadro CHIAMATA, «✍️ Registra accettazione scritta»).\n' +
        'Creare lo stesso l\'intervento?')) return false;
  }
  return true;
}

// ── F22.7 Elenco delle chiamate urgenti o in scadenza (Cosa tocca a me) ──
// Chiamate non chiuse e senza intervento: urgenti, in ritardo o da fare oggi.
async function leggiChiamateDaPianificare() {
  var r = await db.from('ticket_clienti').select('id,titolo,tipo,stato,priorita,creato_il,odl_id,cliente_id,clienti(ragione_sociale)')
    .in('tipo', TIPI_CHIAMATA).is('odl_id', null).neq('stato', 'chiuso').is('eliminato_il', null)
    .order('creato_il', { ascending: true }).limit(500);
  if (r.error) return null;
  var oggi = dataLocaleISO();
  return (r.data || []).filter(function(t) {
    var entro = scadenzaChiamata(t);
    return t.priorita === 'urgente' || (entro && entro <= oggi);
  });
}

async function apriElencoChiamate() {
  var m = ge('m-chiamate');
  if (!m) {
    m = document.createElement('div');
    m.id = 'm-chiamate';
    m.className = 'mbg';
    m.innerHTML = '<div class="modal" style="max-width:640px"><div class="mh">🔴 Chiamate urgenti o in scadenza <button class="mx" data-mid="m-chiamate" onclick="closeM(this.dataset.mid)">✕</button></div>' +
      '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Richieste dei clienti (guasti e interventi) ancora senza intervento: urgenti (in giornata), in ritardo o da fare oggi. Apri con <b>Gestisci</b> e usa <b>✅ Crea ordine di lavoro e pianifica</b>.</div>' +
      '<div id="chm-lista"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', function(e) { if (e.target === this) closeM('m-chiamate'); });
  }
  openM('m-chiamate');
  var el = ge('chm-lista');
  el.innerHTML = '<div class="load">Caricamento…</div>';
  var lista = await leggiChiamateDaPianificare();
  if (lista === null) { el.innerHTML = '<div class="al2 w">Non riesco a leggere le richieste dei clienti.</div>'; return; }
  el.innerHTML = lista.length ? lista.map(function(t) {
    return '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:0.5px solid var(--bo)">' +
      '<div style="flex:1;min-width:0;font-size:13px"><b>' + esc(t.titolo) + '</b>' +
        '<div style="font-size:12px;color:var(--m)">' + esc((t.clienti && t.clienti.ragione_sociale) || '') + ' · arrivata il ' + esc(new Date(t.creato_il).toLocaleDateString('it-IT')) + ' · ' + esc(t.priorita || 'normale') + '</div>' +
        htmlRigaScadenzaChiamata(t) + '</div>' +
      '<button class="btn sm p" data-id="' + esc(t.id) + '" onclick="closeM(\'m-chiamate\');apriTicket(this.dataset.id)">Gestisci</button></div>';
  }).join('') : '<div style="font-size:13px;color:var(--m)">✅ Nessuna chiamata urgente o in scadenza.</div>';
}

// ── F22.8 REPERIBILITÀ (turni e chiamate fuori orario; con sql/363) ────────
// TURNI (tabella turni_reperibilita: utente, dal, al, nota): li scrivono
// titolare e capo tecnico con «📟 Turno di reperibilità» nel Calendario team
// (o con un clic sul riquadro «📟 Reperibile»); li leggono anche segreteria e
// tecnico (il tecnico vede i suoi nel suo calendario). Il database rifiuta
// gli altri ruoli anche da console. Il reperibile è un tecnico o il capo
// tecnico. Due turni insieme = solo una conferma (vale quello iniziato per
// ultimo), nessun blocco.
// CHIAMATA FUORI ORARIO: una segnalazione o richiesta di intervento arrivata
// prima delle 8 o dalle 17 dei giorni lavorativi, di sabato, domenica o nelle
// festività. Con sql/363 il database scrive la fascia (fuori_orario) e il
// reperibile del turno (reperibile_id) e gli manda l'avviso urgente
// «chiamata_reperibile» (notifica sul telefono, F14.6); senza turno l'avviso
// va al capo tecnico. Nel riquadro CHIAMATA: riga «🌙 Chiamata fuori orario»,
// il reperibile e, per chi vede i prezzi, l'uscita fuori orario proposta
// (mai sotto il diritto di uscita della sede × 1,5: js/42). Senza sql/363:
// niente turni né avviso; la riga fuori orario e la proposta si calcolano
// dall'ora di arrivo, nessun errore.
const REPERIBILITA = { attivo: null, promessa: null, turniTeam: [], modulo: null };
const RUOLI_SCRIVONO_TURNI = ['titolare', 'capo_tecnico'];
const RUOLI_LEGGONO_TURNI = ['titolare', 'capo_tecnico', 'segreteria', 'tecnico'];

// sql/363 eseguito? (reperibilita_attiva; gli altri ruoli non la chiedono)
function verificaReperibilitaDisponibile() {
  if (!RUOLI_LEGGONO_TURNI.includes(ROLE)) return Promise.resolve(false);
  if (REPERIBILITA.attivo !== null) return Promise.resolve(REPERIBILITA.attivo);
  if (!REPERIBILITA.promessa) {
    REPERIBILITA.promessa = db.rpc('reperibilita_attiva').then(function(r) {
      REPERIBILITA.promessa = null;
      if (!r.error) REPERIBILITA.attivo = r.data === true;
      else if (r.error.code === 'PGRST202' || r.error.code === '42883' || /reperibilita_attiva/.test(r.error.message || '')) REPERIBILITA.attivo = false;
      return REPERIBILITA.attivo === true;
    }, function() { REPERIBILITA.promessa = null; return false; });
  }
  return REPERIBILITA.promessa;
}

// Turni che toccano il periodo [dal, al) (Date o testo); null se non attivi
async function leggiTurniReperibilita(dal, al, soloMiei) {
  if (!(await verificaReperibilitaDisponibile())) return null;
  var q = db.from('turni_reperibilita').select('id,utente_id,dal,al,nota,creato_da_nome,utenti!turni_reperibilita_utente_id_fkey(nome,cognome)')
    .lt('dal', new Date(al).toISOString()).gt('al', new Date(dal).toISOString()).order('dal');
  if (soloMiei) q = q.eq('utente_id', ME.id);
  var r = await q;
  if (r.error) { console.warn('Turni di reperibilità:', r.error.message); return null; }
  return r.data || [];
}

function nomeReperibile(t) {
  var u = t && t.utenti;
  if (u && (u.nome || u.cognome)) return ((u.nome || '') + ' ' + (u.cognome || '')).trim();
  var id = t && (t.utente_id || t.id);
  var x = (UTENTI || []).find(function(p) { return p.id === id; });
  return x ? ((x.nome || '') + ' ' + (x.cognome || '')).trim() : 'Reperibile';
}

function oraBreveTurno(d) { return d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }); }
function dataOraTurno(iso) {
  var d = new Date(iso);
  return d.toLocaleDateString('it-IT', { weekday: 'short', day: '2-digit', month: '2-digit' }) + ' ' + oraBreveTurno(d);
}
function testoTurnoReperibilita(t) {
  return nomeReperibile(t) + ': dal ' + dataOraTurno(t.dal) + ' al ' + dataOraTurno(t.al) + (t.nota ? ' · ' + t.nota : '');
}

// Turni che toccano un giorno (AAAA-MM-GG, ora locale), con gli orari di quel giorno
function turniDelGiorno(turni, giorno) {
  var inizio = new Date(giorno + 'T00:00:00'), fine = new Date(giorno + 'T00:00:00');
  fine.setDate(fine.getDate() + 1);
  return (turni || []).filter(function(t) { return new Date(t.dal) < fine && new Date(t.al) > inizio; }).map(function(t) {
    var da = new Date(t.dal), a = new Date(t.al);
    return { turno: t, orario: (da > inizio ? oraBreveTurno(da) : '00:00') + '-' + (a < fine ? oraBreveTurno(a) : '24:00') };
  });
}

// Riquadro «📟 Reperibile» nella cella (clic: cambia o togli, solo chi scrive)
function htmlTurnoCella(x, breve) {
  var puo = RUOLI_SCRIVONO_TURNI.includes(ROLE);
  var stile = breve ? 'background:var(--al);color:var(--a);font-weight:600' : 'background:var(--al);color:var(--a);border-left-color:var(--a)';
  var clic = puo ? ' data-id="' + esc(x.turno.id) + '" onclick="event.stopPropagation();apriTurnoReperibilita(this.dataset.id)"' : '';
  if (breve) return '<div class="ctm-month-ev rep-turno" style="' + stile + '" title="' + esc('📟 ' + testoTurnoReperibilita(x.turno)) + '"' + clic + '>📟 ' + esc(nomeReperibile(x.turno)) + '</div>';
  return '<div class="ct-cal-ev rep-turno" style="' + stile + '" title="' + esc('📟 ' + testoTurnoReperibilita(x.turno)) + '"' + clic + '>' +
    '<div class="ev-cli">📟 Reperibile</div><div class="ev-meta">' + esc(x.orario) + '</div></div>';
}

// Riepilogo sopra la griglia del Calendario team (comprende il capo tecnico,
// che non ha una riga nella griglia)
function htmlRiepilogoReperibilita() {
  if (REPERIBILITA.attivo !== true) return '';
  var turni = REPERIBILITA.turniTeam || [];
  var puo = RUOLI_SCRIVONO_TURNI.includes(ROLE);
  return '<div id="cteam-reperibili" style="background:var(--al);border-radius:var(--rs);padding:8px 10px;margin-bottom:10px;font-size:12px;color:var(--a)">' +
    '<b>📟 Reperibilità in questo periodo:</b> ' +
    (turni.length ? turni.map(function(t) {
      return puo ? '<a href="#" data-id="' + esc(t.id) + '" onclick="event.preventDefault();apriTurnoReperibilita(this.dataset.id)" style="color:var(--a)">' + esc(testoTurnoReperibilita(t)) + '</a>'
        : esc(testoTurnoReperibilita(t));
    }).join(' · ') : 'nessun turno.' + (puo ? ' Le chiamate fuori orario arrivano al capo tecnico.' : '')) +
  '</div>';
}

// Calendario team: turni del periodo (chiamata da loadCalendarioTeam)
async function caricaTurniCalendarioTeam(start, end) {
  REPERIBILITA.turniTeam = [];
  var attivi = await verificaReperibilitaDisponibile();
  var btn = ge('cteam-reperibilita-btn');
  if (!btn && attivi && RUOLI_SCRIVONO_TURNI.includes(ROLE) && ge('cteam-btn-tecnici')) {
    btn = document.createElement('button');
    btn.className = 'btn';
    btn.id = 'cteam-reperibilita-btn';
    btn.textContent = '📟 Turno di reperibilità';
    btn.onclick = function() { apriTurnoReperibilita(); };
    var vicino = ge('cteam-assenza-btn');
    if (vicino && vicino.parentNode) vicino.parentNode.insertBefore(btn, vicino.nextSibling);
    else ge('cteam-btn-tecnici').parentNode.appendChild(btn);
  }
  if (btn) btn.style.display = attivi && RUOLI_SCRIVONO_TURNI.includes(ROLE) ? '' : 'none';
  if (!attivi) return;
  REPERIBILITA.turniTeam = (await leggiTurniReperibilita(start, end)) || [];
}

// Calendario del tecnico: i suoi turni del mese (sopra l'elenco degli interventi)
async function mostraTurniCalendarioTecnico(anno, mese) {
  var lista = ge('cal-tec-lista');
  if (!lista) return;
  var box = ge('cal-tec-reperibilita');
  if (!(await verificaReperibilitaDisponibile())) { if (box) box.remove(); return; }
  var turni = (await leggiTurniReperibilita(new Date(anno, mese, 1), new Date(anno, mese + 1, 1), true)) || [];
  if (!box) {
    box = document.createElement('div');
    box.id = 'cal-tec-reperibilita';
    var card = lista.closest('.card') || lista;
    card.parentNode.insertBefore(box, card);
  }
  box.innerHTML = turni.length
    ? '<div class="al2 w" style="margin:0 0 10px"><b>📟 I tuoi turni di reperibilità del mese</b>' +
        turni.map(function(t) { return '<div style="font-size:13px;margin-top:3px">Dal ' + esc(dataOraTurno(t.dal)) + ' al ' + esc(dataOraTurno(t.al)) + (t.nota ? ' · ' + esc(t.nota) : '') + '</div>'; }).join('') +
        '<div style="font-size:12px;margin-top:4px">Se un cliente chiama fuori orario ti arriva l\'avviso urgente (campanella e notifica sul telefono) con il telefono del cliente.</div></div>'
    : '';
}

// ── Finestra «📟 Turno di reperibilità» (creata dal codice) ──
function finestraTurnoReperibilita() {
  var m = ge('m-turno-reperibilita');
  if (m) return m;
  m = document.createElement('div');
  m.id = 'm-turno-reperibilita';
  m.className = 'mbg';
  m.innerHTML = '<div class="modal" style="max-width:520px"><div class="mh"><span id="rep-titolo">📟 Turno di reperibilità</span> <button class="mx" data-mid="m-turno-reperibilita" onclick="closeM(this.dataset.mid)">✕</button></div>' +
    '<div class="f"><label for="rep-persona">Chi è reperibile *</label><select id="rep-persona" onchange="controllaTurniSovrapposti()"></select></div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">' +
      '<button type="button" class="btn sm" onclick="propostaTurnoReperibilita(\'sera\')">🌙 Stasera → domattina</button>' +
      '<button type="button" class="btn sm" onclick="propostaTurnoReperibilita(\'weekend\')">📅 Fine settimana</button>' +
      '<button type="button" class="btn sm" onclick="propostaTurnoReperibilita(\'settimana\')">🗓️ Settimana intera</button>' +
    '</div>' +
    '<div class="fr"><div class="f"><label for="rep-dal">Dal *</label><input type="datetime-local" id="rep-dal" onchange="controllaTurniSovrapposti()"></div>' +
      '<div class="f"><label for="rep-al">Al *</label><input type="datetime-local" id="rep-al" onchange="controllaTurniSovrapposti()"></div></div>' +
    '<div class="f"><label for="rep-nota">Nota (facoltativa)</label><input type="text" id="rep-nota" maxlength="300" placeholder="Es. cambio con Rossi"></div>' +
    '<div id="rep-sovrapposti"></div>' +
    '<div class="al2 i" style="margin:0 0 10px">Le chiamate dei clienti che arrivano <b>fuori orario</b> (prima delle 8, dalle 17, sabato, domenica e festivi) nel turno arrivano al reperibile come <b>avviso urgente</b> sul telefono. Fuori dai turni arrivano al capo tecnico.</div>' +
    '<div style="display:flex;flex-wrap:wrap;gap:8px">' +
      '<button class="btn" data-mid="m-turno-reperibilita" onclick="closeM(this.dataset.mid)">Annulla</button>' +
      '<button class="btn" id="rep-togli" style="color:var(--r);display:none" onclick="togliTurnoReperibilita(this)">🗑️ Togli il turno</button>' +
      '<button class="btn p" id="rep-salva" onclick="salvaTurnoReperibilita(this)">📟 Salva il turno</button>' +
    '</div></div>';
  document.body.appendChild(m);
  m.addEventListener('click', function(e) { if (e.target === this) closeM('m-turno-reperibilita'); });
  return m;
}

function valoreDataOraLocale(d) {
  return dataLocaleISO(d) + 'T' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function propostaTurnoReperibilita(tipo) {
  var oggi = new Date(); oggi.setHours(0, 0, 0, 0);
  var dal = new Date(oggi), al = new Date(oggi);
  if (tipo === 'weekend') {
    // venerdì di questo fine settimana (oggi se è venerdì; ieri o l'altro ieri nel fine settimana)
    var dow = oggi.getDay();
    dal.setDate(oggi.getDate() + (dow === 6 ? -1 : (dow === 0 ? -2 : 5 - dow)));
    dal.setHours(17, 0, 0, 0);
    al = new Date(dal); al.setDate(al.getDate() + 3); al.setHours(8, 0, 0, 0);
  } else if (tipo === 'settimana') {
    dal = ctmMondayOf(oggi); dal.setHours(8, 0, 0, 0);
    if (dal < new Date()) dal.setDate(dal.getDate() + 7);
    al = new Date(dal); al.setDate(al.getDate() + 7);
  } else {
    dal.setHours(17, 0, 0, 0);
    al.setDate(al.getDate() + 1); al.setHours(8, 0, 0, 0);
  }
  ge('rep-dal').value = valoreDataOraLocale(dal);
  ge('rep-al').value = valoreDataOraLocale(al);
  controllaTurniSovrapposti();
}

async function apriTurnoReperibilita(id) {
  if (!RUOLI_SCRIVONO_TURNI.includes(ROLE)) { toast('I turni di reperibilità li mettono il capo tecnico e il titolare', 'err'); return; }
  if (!(await verificaReperibilitaDisponibile())) { toast('La reperibilità non è ancora attiva', 'err'); return; }
  finestraTurnoReperibilita();
  REPERIBILITA.modulo = { id: id || null, sovrapposti: [] };
  ge('rep-titolo').textContent = id ? '📟 Cambia il turno di reperibilità' : '📟 Nuovo turno di reperibilità';
  ge('rep-togli').style.display = id ? '' : 'none';
  ge('rep-salva').disabled = false;
  ge('rep-nota').value = '';
  ge('rep-sovrapposti').innerHTML = '';
  var sel = ge('rep-persona');
  sel.innerHTML = '<option value="">Caricamento...</option>';
  openM('m-turno-reperibilita');
  var [rp, rt] = await Promise.all([
    db.from('utenti').select('id,nome,cognome,ruolo').in('ruolo', ['tecnico', 'capo_tecnico']).eq('attivo', true).order('cognome').order('nome'),
    id ? db.from('turni_reperibilita').select('*').eq('id', id).maybeSingle() : Promise.resolve({ data: null })
  ]);
  sel.innerHTML = '<option value="">— Scegli il tecnico —</option>' + (rp.data || []).map(function(p) {
    return '<option value="' + esc(p.id) + '">' + esc((p.cognome || '') + ' ' + (p.nome || '')) + (p.ruolo === 'capo_tecnico' ? ' (capo tecnico)' : '') + '</option>';
  }).join('');
  var t = rt.data;
  if (id && !t) { closeM('m-turno-reperibilita'); toast('Turno non trovato: ricarica il calendario', 'err'); return; }
  if (t) {
    sel.value = t.utente_id;
    ge('rep-dal').value = valoreDataOraLocale(new Date(t.dal));
    ge('rep-al').value = valoreDataOraLocale(new Date(t.al));
    ge('rep-nota').value = t.nota || '';
    controllaTurniSovrapposti();
  } else {
    propostaTurnoReperibilita('sera');
  }
}

// Altri turni nello stesso periodo: solo un avviso (e una conferma salvando)
async function controllaTurniSovrapposti() {
  var box = ge('rep-sovrapposti');
  var mod = REPERIBILITA.modulo;
  if (!box || !mod) return;
  var dal = v('rep-dal'), al = v('rep-al');
  mod.sovrapposti = [];
  box.innerHTML = '';
  if (!dal || !al || al <= dal) return;
  var turni = (await leggiTurniReperibilita(new Date(dal), new Date(al))) || [];
  mod.sovrapposti = turni.filter(function(t) { return t.id !== mod.id; });
  if (mod.sovrapposti.length) {
    box.innerHTML = '<div class="al2 w" style="margin:0 0 10px">⚠️ Nello stesso periodo: ' + esc(mod.sovrapposti.map(testoTurnoReperibilita).join(' · ')) +
      '. Con due turni insieme la chiamata va a chi ha il turno iniziato per ultimo.</div>';
  }
}

async function salvaTurnoReperibilita(btn) {
  if (btn.dataset.inCorso === '1') return;
  var mod = REPERIBILITA.modulo || { id: null };
  var persona = v('rep-persona'), dal = v('rep-dal'), al = v('rep-al'), nota = (v('rep-nota') || '').trim();
  if (!persona) { toast('Scegli chi è reperibile', 'err'); return; }
  if (!dal || !al) { toast('Indica inizio e fine del turno', 'err'); return; }
  var dDal = new Date(dal), dAl = new Date(al);
  if (!(dAl > dDal)) { toast('La fine del turno deve essere dopo l\'inizio', 'err'); return; }
  if (dAl - dDal > 31 * 86400000) { toast('Un turno dura al massimo 31 giorni: dividilo in più turni', 'err'); return; }
  btn.dataset.inCorso = '1';
  try {
    await controllaTurniSovrapposti();
    if ((mod.sovrapposti || []).length && !confirm('Nello stesso periodo c\'è già: ' + mod.sovrapposti.map(testoTurnoReperibilita).join('; ') +
        '.\nLe chiamate fuori orario vanno a chi ha il turno iniziato per ultimo. Salvare lo stesso?')) return;
    var riga = { utente_id: persona, dal: dDal.toISOString(), al: dAl.toISOString(), nota: nota || null };
    var r = mod.id ? await db.from('turni_reperibilita').update(riga).eq('id', mod.id).select('id')
      : await db.from('turni_reperibilita').insert(riga).select('id');
    if (r.error) { toast('Turno non salvato: ' + r.error.message, 'err'); return; }
    if (!r.data || !r.data.length) { toast('Turno non salvato: non hai il permesso', 'err'); return; }
    closeM('m-turno-reperibilita');
    toast('📟 Turno salvato: ' + nomeReperibile({ utente_id: persona }) + ' reperibile dal ' + dataOraTurno(riga.dal) + ' al ' + dataOraTurno(riga.al), 'ok');
    dopoCambioTurni();
  } finally { delete btn.dataset.inCorso; }
}

async function togliTurnoReperibilita(btn) {
  var mod = REPERIBILITA.modulo;
  if (!mod || !mod.id || btn.dataset.inCorso === '1') return;
  if (!confirm('Togliere questo turno di reperibilità?')) return;
  btn.dataset.inCorso = '1';
  try {
    var r = await db.from('turni_reperibilita').delete().eq('id', mod.id).select('id');
    if (r.error) { toast('Turno non tolto: ' + r.error.message, 'err'); return; }
    closeM('m-turno-reperibilita');
    toast(r.data && r.data.length ? 'Turno tolto' : 'Turno già tolto', r.data && r.data.length ? 'ok' : 'warn');
    dopoCambioTurni();
  } finally { delete btn.dataset.inCorso; }
}

function dopoCambioTurni() {
  var pg = ge('pg-calendario-team');
  if (pg && pg.classList.contains('on')) loadCalendarioTeam();
}

// ── Riquadro CHIAMATA: riga della chiamata fuori orario ──
async function htmlFuoriOrarioChiamata(t) {
  if (!eChiamata(t) || !t.creato_il || typeof fasciaFuoriOrarioIstante !== 'function') return '';
  var conSql = Object.prototype.hasOwnProperty.call(t, 'fuori_orario');
  var fascia = conSql ? t.fuori_orario : fasciaFuoriOrarioIstante(t.creato_il);
  if (!fascia) return '';
  var arrivo = new Date(t.creato_il);
  var parti = ['<div class="chm-fuori-orario" style="font-size:13px;margin-top:8px">🌙 <b>Chiamata fuori orario</b> (' + esc(nomeFasciaFuoriOrario(fascia)) + '): arrivata ' +
    esc(arrivo.toLocaleDateString('it-IT', { weekday: 'long', day: '2-digit', month: '2-digit' })) + ' alle ' + esc(oraBreveTurno(arrivo)) + '.'];
  if (conSql && t.reperibile_id) parti.push(' 📟 Reperibile del turno: <b>' + esc(nomeReperibile({ utente_id: t.reperibile_id })) + '</b> (ha ricevuto l\'avviso urgente).');
  else if (conSql) parti.push(' Nessun reperibile nel turno: l\'avviso urgente è andato al capo tecnico.');
  parti.push('</div>');
  if (typeof canSeePrezzi === 'function' && canSeePrezzi() && typeof propostaUscitaFuoriOrario === 'function') {
    var p = await propostaUscitaFuoriOrario(fascia, t.sede_id, t.cliente_id, 1).catch(function(e) { console.warn('Uscita fuori orario:', e); return null; });
    if (p) parti.push('<div class="chm-prezzo-fuori-orario" style="font-size:13px;margin-top:4px">💶 Uscita fuori orario proposta: <b>' + esc(euroBuono(p.prezzo)) + '</b> + IVA ' +
      '(diritto di uscita ' + esc(p.fonteD === 'sede' ? 'della sede' : 'minimo') + ' ' + esc(euroBuono(p.D)) + ', mai sotto D × 1,5 = ' + esc(euroBuono(p.minimo)) + '). ' +
      'Solo una proposta: il prezzo vero va nel buono e nella fattura.' +
      (p.fonteD !== 'sede' ? '<div class="al2 w" style="margin:4px 0 0">La sede non ha ancora km e minuti dalla base: usato il diritto di uscita minimo. Controlla.</div>' : '') + '</div>');
  } else {
    parti.push('<div style="font-size:12px;color:var(--m);margin-top:4px">L\'uscita fuori orario si fattura con la maggiorazione (almeno il diritto di uscita × 1,5): la calcola l\'ufficio nel buono di lavoro.</div>');
  }
  return parti.join('');
}

// ── F22.2 RECLAMI: APERTURA E PRIMA RISPOSTA (con sql/358) ────────
// Un reclamo è una "Richiesta del cliente" (ticket_clienti) di tipo
// 'reclamo', collegabile a cliente, sede, commessa e contratto di
// manutenzione (clienti_periodicita, uno per cliente). Lo aprono titolare,
// segreteria e capo tecnico con «⚠️ Reclamo» nella scheda del cliente, su
// ogni sede, nel contratto (js/39) e nella commessa (js/26). Lo riceve il
// capo tecnico (Responsabile Service e Capo Operativo: assegnato_a lo mette
// il database). Prima risposta al cliente entro 2 giorni lavorativi
// (prima_risposta_entro, calcolata dal database con le festività di sql/63):
// si registra con «📞 Registra prima risposta» (RPC
// registra_prima_risposta_reclamo: quando, chi, come, cosa). Dopo la scadenza
// senza risposta il reclamo va anche al titolare in Cosa tocca a me (js/46).
// Poi intervento (Pianifica intervento, come le altre richieste) o garanzia.
// Senza sql/358 nessun bottone e nessuna riga: tutto come prima.
// Finestre m-reclamo (id rcl-) e m-reclami-elenco (id rce-) in index.html.
const RECLAMI = { attivo: null, contesto: null, aperto: null };
const RUOLI_RECLAMO = ['titolare', 'segreteria', 'capo_tecnico'];
const CANALI_RISPOSTA_RECLAMO = {
  telefono: '📞 Telefono', email: '✉️ Email', pec: '📨 PEC', di_persona: '🤝 Di persona', whatsapp: '💬 WhatsApp', altro: 'Altro'
};

// sql/358 eseguito? (reclami_attivo; senza, niente reclami)
async function verificaReclamiDisponibili() {
  if (RECLAMI.attivo !== null) return RECLAMI.attivo;
  try {
    var r = await db.rpc('reclami_attivo');
    if (!r.error) RECLAMI.attivo = r.data === true;
    else if (r.error.code === 'PGRST202' || r.error.code === '42883' || /reclami_attivo/.test(r.error.message || '')) RECLAMI.attivo = false;
    else return false;
  } catch (e) { return false; }
  return RECLAMI.attivo;
}

function puoAprireReclamo() {
  return RUOLI_RECLAMO.includes(ROLE);
}

function dataOraReclamo(ts) {
  if (!ts) return '—';
  var d = new Date(ts);
  return d.toLocaleDateString('it-IT') + ' ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
}

// Stato della prima risposta: { classe: ok|w|e, testo, ritardo } o null
function statoPrimaRispostaReclamo(t) {
  if (!t || t.tipo !== 'reclamo') return null;
  if (t.prima_risposta_il) {
    var giorno = dataLocaleISO(new Date(t.prima_risposta_il));
    var tardi = t.prima_risposta_entro && giorno > t.prima_risposta_entro;
    return { classe: 'ok', ritardo: false, testo: '✅ Prima risposta data il ' + dataOraReclamo(t.prima_risposta_il) +
      (t.prima_risposta_da_nome ? ' da ' + t.prima_risposta_da_nome : '') + (tardi ? ' (oltre i 2 giorni lavorativi)' : '') };
  }
  if (!t.prima_risposta_entro) return null;
  var oggi = dataLocaleISO();
  if (t.prima_risposta_entro < oggi) return { classe: 'e', ritardo: true, testo: '⏰ Prima risposta in ritardo: andava data entro il ' + fd(t.prima_risposta_entro) };
  if (t.prima_risposta_entro === oggi) return { classe: 'w', ritardo: false, testo: '📞 Prima risposta al cliente entro oggi' };
  return { classe: 'w', ritardo: false, testo: '📞 Prima risposta al cliente entro il ' + fd(t.prima_risposta_entro) };
}

// Riga corta nelle liste delle richieste (vuota se non è un reclamo)
function htmlRigaPrimaRispostaReclamo(t) {
  var st = statoPrimaRispostaReclamo(t);
  if (!st || t.stato === 'chiuso' && st.classe !== 'ok') return '';
  var colore = st.classe === 'e' ? 'var(--r)' : st.classe === 'ok' ? 'var(--g)' : 'var(--a)';
  return '<div style="font-size:12px;font-weight:600;color:' + colore + ';margin-top:2px">' + esc(st.testo) + '</div>';
}

// Riquadro del reclamo nella finestra «Gestione richiesta» (apriTicket)
async function htmlReclamoTicket(t) {
  RECLAMI.aperto = t;
  var collegati = [];
  if (t.sede_id) {
    var rs = await db.from('sedi_cliente').select('nome,tipo,via,civico,citta').eq('id', t.sede_id).maybeSingle();
    if (rs.data) collegati.push('📍 Sede: ' + esc([rs.data.nome || rs.data.tipo, [rs.data.via, rs.data.civico].filter(Boolean).join(' '), rs.data.citta].filter(Boolean).join(' — ')));
  }
  if (t.commessa_id) {
    var rc = await db.from('commesse').select('id,codice,titolo').eq('id', t.commessa_id).maybeSingle();
    var testoC = rc.data ? 'Commessa ' + esc(rc.data.codice || '') + (rc.data.titolo ? ' · ' + esc(rc.data.titolo) : '') : 'Commessa collegata';
    collegati.push('📁 ' + (canAccessPage('commessa-detail')
      ? '<a href="#" data-id="' + esc(t.commessa_id) + '" onclick="event.preventDefault();closeM(\'m-ticket\');openCommessaDetail(this.dataset.id)">' + testoC + '</a>'
      : testoC));
  }
  if (t.contratto_id) collegati.push('📄 Contratto di manutenzione del cliente');
  collegati.push('👷 Assegnato a: ' + esc(etichettaRuolo(t.assegnato_a || 'capo_tecnico')) + (t.aperto_da_nome ? ' · aperto da ' + esc(t.aperto_da_nome) : ''));

  var st = statoPrimaRispostaReclamo(t);
  var risposta = '';
  if (t.prima_risposta_il) {
    risposta = '<div class="al2 ok" style="margin-bottom:0">' + esc(st ? st.testo : 'Prima risposta data') +
      (t.prima_risposta_canale ? ' · ' + esc(CANALI_RISPOSTA_RECLAMO[t.prima_risposta_canale] || t.prima_risposta_canale) : '') +
      (t.prima_risposta_testo ? '<br><span style="font-size:12px">' + esc(t.prima_risposta_testo) + '</span>' : '') + '</div>';
  } else {
    risposta = (st ? '<div class="al2 ' + st.classe + '" style="margin-bottom:8px">' + esc(st.testo) + '</div>' : '') +
      (puoAprireReclamo() ? '<div class="fr">' +
        '<div class="f" style="margin:0"><label for="rcl-canale">Come hai risposto</label><select id="rcl-canale">' +
          Object.keys(CANALI_RISPOSTA_RECLAMO).map(function(k) { return '<option value="' + k + '">' + CANALI_RISPOSTA_RECLAMO[k] + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="f" style="margin:0"><label for="rcl-risposta">Cosa hai detto al cliente</label><input type="text" id="rcl-risposta" maxlength="2000" placeholder="es. Sopralluogo del capo tecnico giovedì mattina"></div>' +
      '</div>' +
      '<button class="btn p sm" style="margin-top:8px" data-id="' + esc(t.id) + '" onclick="registraPrimaRispostaReclamo(this)">📞 Registra prima risposta</button>' : '');
  }
  return '<div style="background:var(--bg);border-radius:var(--rs);padding:12px;margin-bottom:14px;border-left:3px solid var(--a)">' +
    '<div style="font-size:11px;color:var(--m);margin-bottom:6px">RECLAMO</div>' +
    '<div style="font-size:13px;line-height:1.6">' + collegati.join('<br>') + '</div>' +
    '<div style="font-size:11px;color:var(--m);margin:10px 0 6px">PRIMA RISPOSTA AL CLIENTE (entro 2 giorni lavorativi)</div>' + risposta +
  '</div>';
}

async function registraPrimaRispostaReclamo(btn) {
  if (btn.disabled) return;
  var id = btn.dataset.id;
  var testo = (v('rcl-risposta') || '').trim();
  if (!testo && !confirm('Non hai scritto cosa hai detto al cliente. Registrare lo stesso la prima risposta?')) return;
  btn.disabled = true;
  var r = await db.rpc('registra_prima_risposta_reclamo', { p_ticket_id: id, p_canale: v('rcl-canale') || 'telefono', p_testo: testo || null });
  if (r.error) { btn.disabled = false; toast('Errore: ' + r.error.message, 'err'); return; }
  toast('✅ Prima risposta registrata', 'ok');
  closeM('m-ticket');
  dopoModificaReclamo();
  await apriTicket(id);
}

// Ricarica liste, Cosa tocca a me e la scheda aperta dopo un reclamo
function dopoModificaReclamo() {
  loadDashTicket(ROLE === 'capo_tecnico' ? 'ct-ticket-lista' : undefined).catch(function() {});
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
  if (ge('m-reclami-elenco') && ge('m-reclami-elenco').classList.contains('on')) caricaElencoReclami(RECLAMI.filtroElenco);
  var ctx = RECLAMI.contesto;
  if (ctx && ctx.commessa && ge('pg-commessa-detail') && ge('pg-commessa-detail').classList.contains('on')) caricaReclamiCommessa({ id: ctx.commessa, cliente_id: ctx.cliente, sede_id: ctx.sede });
  if (ctx && ctx.cliente && ge('pg-cliente-detail') && ge('pg-cliente-detail').classList.contains('on')) caricaReclamiCliente(ctx.cliente);
}

// ── Bottoni «⚠️ Reclamo» (scheda cliente, sedi, contratto, commessa) ──
function htmlBottoneReclamo(ctx, testo) {
  return '<button class="btn sm" style="color:var(--r)" data-cliente="' + esc(ctx.cliente || '') + '" data-sede="' + esc(ctx.sede || '') +
    '" data-commessa="' + esc(ctx.commessa || '') + '" data-contratto="' + esc(ctx.contratto || '') +
    '" onclick="apriNuovoReclamo(this.dataset)">' + (testo || '⚠️ Reclamo') + '</button>';
}

// Aggiunge il bottone in fondo a un riquadro (solo con sql/358 e ruoli ammessi)
async function aggiungiBottoneReclamo(el, ctx, testo) {
  if (!el || !puoAprireReclamo() || !(await verificaReclamiDisponibili())) return;
  var vecchio = el.querySelector(':scope > .rcl-bottone');
  if (vecchio) vecchio.remove();
  var div = document.createElement('div');
  div.className = 'rcl-bottone';
  div.style.marginTop = '8px';
  div.innerHTML = htmlBottoneReclamo(ctx, testo);
  el.appendChild(div);
}

// Reclami (non chiusi) di un elenco: righe con «Gestisci»
function htmlRigheReclami(lista) {
  return lista.map(function(t) {
    return '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:0.5px solid var(--bo)">' +
      '<div style="flex:1;min-width:0;font-size:13px"><b>' + esc(t.titolo) + '</b>' +
        '<div style="font-size:12px;color:var(--m)">' + esc((t.clienti && t.clienti.ragione_sociale) || '') + (t.clienti ? ' · ' : '') + 'aperto il ' + esc(new Date(t.creato_il).toLocaleDateString('it-IT')) + '</div>' +
        htmlRigaPrimaRispostaReclamo(t) + '</div>' +
      '<button class="btn sm p" data-id="' + esc(t.id) + '" onclick="closeM(\'m-reclami-elenco\');apriTicket(this.dataset.id)">Gestisci</button></div>';
  }).join('');
}

// Scheda cliente: bottone vicino ai dati, uno per sede, e i reclami aperti
async function caricaReclamiCliente(cliId) {
  var box = ge('cd-info-content');
  if (!box || !cliId || !puoAprireReclamo() || !(await verificaReclamiDisponibili())) return;
  RECLAMI.contesto = { cliente: cliId };
  var r = await db.from('ticket_clienti').select('id,titolo,tipo,stato,creato_il,prima_risposta_entro,prima_risposta_il,prima_risposta_da_nome')
    .eq('cliente_id', cliId).eq('tipo', 'reclamo').neq('stato', 'chiuso').is('eliminato_il', null).order('creato_il', { ascending: false }).limit(20);
  var aperti = r.data || [];
  var vecchio = ge('cd-reclami');
  if (vecchio) vecchio.remove();
  var div = document.createElement('div');
  div.id = 'cd-reclami';
  div.style.margin = '0 0 14px';
  div.innerHTML = '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' + htmlBottoneReclamo({ cliente: cliId }) +
      (aperti.length ? '<span style="font-size:12px;color:var(--r);font-weight:600">' + aperti.length + (aperti.length === 1 ? ' reclamo aperto' : ' reclami aperti') + '</span>' : '') + '</div>' +
    (aperti.length ? '<div style="margin-top:6px">' + htmlRigheReclami(aperti) + '</div>' : '');
  box.insertBefore(div, box.firstChild);
  box.querySelectorAll('[data-dati-sede]').forEach(function(el) {
    var sedeId = el.getAttribute('data-dati-sede');
    var gia = el.parentNode.querySelector('.rcl-sede');
    if (gia) gia.remove();
    var b = document.createElement('div');
    b.className = 'rcl-sede';
    b.style.marginTop = '6px';
    b.innerHTML = htmlBottoneReclamo({ cliente: cliId, sede: sedeId }, '⚠️ Reclamo su questa sede');
    el.parentNode.appendChild(b);
  });
}

// Scheda commessa: bottone e reclami della commessa, in fondo al riepilogo
async function caricaReclamiCommessa(commessa) {
  var box = ge('cmd-riepilogo');
  if (!box || !commessa || !commessa.id || !puoAprireReclamo() || !(await verificaReclamiDisponibili())) return;
  RECLAMI.contesto = { cliente: commessa.cliente_id, sede: commessa.sede_id, commessa: commessa.id };
  var r = await db.from('ticket_clienti').select('id,titolo,tipo,stato,creato_il,prima_risposta_entro,prima_risposta_il,prima_risposta_da_nome')
    .eq('commessa_id', commessa.id).eq('tipo', 'reclamo').neq('stato', 'chiuso').is('eliminato_il', null).order('creato_il', { ascending: false }).limit(20);
  var aperti = r.data || [];
  var vecchio = ge('cmd-reclami');
  if (vecchio) vecchio.remove();
  var div = document.createElement('div');
  div.id = 'cmd-reclami';
  div.className = 'card';
  div.style.marginTop = '12px';
  div.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
      '<div style="font-size:13px;font-weight:700">⚠️ Reclami del cliente su questa commessa' + (aperti.length ? ' (' + aperti.length + ' aperti)' : '') + '</div>' +
      htmlBottoneReclamo({ cliente: commessa.cliente_id, sede: commessa.sede_id, commessa: commessa.id }) + '</div>' +
    (aperti.length ? '<div style="margin-top:6px">' + htmlRigheReclami(aperti) + '</div>' : '');
  box.appendChild(div);
}

// ── Finestra «Nuovo reclamo» ────────────────────────────────────
async function apriNuovoReclamo(ds) {
  if (!puoAprireReclamo()) { toast('Un reclamo lo aprono titolare, segreteria e capo tecnico', 'err'); return; }
  if (!(await verificaReclamiDisponibili())) { toast('Funzione non ancora attiva', 'err'); return; }
  var ctx = { cliente: ds.cliente || '', sede: ds.sede || '', commessa: ds.commessa || '', contratto: ds.contratto || '' };
  if (!ctx.cliente) { toast('Manca il cliente del reclamo', 'err'); return; }
  RECLAMI.contesto = ctx;
  ['rcl-titolo', 'rcl-descrizione', 'rcl-foto'].forEach(function(id) { if (ge(id)) ge(id).value = ''; });
  ge('rcl-priorita').value = 'alta';
  ge('rcl-salva').disabled = false;
  ge('rcl-cliente').textContent = '…';
  ge('rcl-sede').innerHTML = '<option value="">Caricamento…</option>';
  ge('rcl-commessa').innerHTML = '<option value="">Caricamento…</option>';
  openM('m-reclamo');

  var [rCli, rSedi, rComm, rCtr] = await Promise.all([
    db.from('clienti').select('ragione_sociale').eq('id', ctx.cliente).maybeSingle(),
    db.from('sedi_cliente').select('id,nome,tipo,via,civico,citta').eq('cliente_id', ctx.cliente).order('tipo'),
    db.from('commesse').select('id,codice,titolo,stato').eq('cliente_id', ctx.cliente).order('creato_il', { ascending: false }).limit(50),
    db.from('clienti_periodicita').select('id').eq('cliente_id', ctx.cliente).maybeSingle()
  ]);
  if (RECLAMI.contesto !== ctx) return; // nel frattempo aperto per un altro cliente
  ge('rcl-cliente').textContent = '🧍‍♂️ ' + ((rCli.data && rCli.data.ragione_sociale) || 'Cliente');
  ge('rcl-sede').innerHTML = '<option value="">— Nessuna sede in particolare —</option>' + (rSedi.data || []).map(function(s) {
    var testo = [s.nome || (s.tipo || '').toUpperCase(), [s.via, s.civico].filter(Boolean).join(' '), s.citta].filter(Boolean).join(' — ');
    return '<option value="' + esc(s.id) + '"' + (s.id === ctx.sede ? ' selected' : '') + '>' + esc(testo) + '</option>';
  }).join('');
  var commesse = rComm.data || [];
  if (ctx.commessa && !commesse.some(function(c) { return c.id === ctx.commessa; })) commesse.unshift({ id: ctx.commessa, codice: 'Commessa collegata' });
  ge('rcl-commessa').innerHTML = '<option value="">— Nessuna commessa —</option>' + commesse.map(function(c) {
    return '<option value="' + esc(c.id) + '"' + (c.id === ctx.commessa ? ' selected' : '') + '>' + esc([c.codice, c.titolo].filter(Boolean).join(' · ')) + '</option>';
  }).join('');
  var idContratto = ctx.contratto || (rCtr.data && rCtr.data.id) || '';
  ctx.idContratto = idContratto;
  ge('rcl-contratto-box').style.display = idContratto ? '' : 'none';
  ge('rcl-contratto').checked = !!ctx.contratto;
  var entro = typeof aggiungiGgLav === 'function' ? aggiungiGgLav(dataLocaleISO(), 2) : null;
  ge('rcl-info').innerHTML = 'Il reclamo arriva al <b>capo tecnico</b> (Service e cantieri). La <b>prima risposta al cliente</b> va data e registrata entro 2 giorni lavorativi' +
    (entro ? ': entro il <b>' + esc(fd(entro)) + '</b>' : '') + '. Se manca, il reclamo arriva al titolare.';
}

async function salvaNuovoReclamo(btn) {
  if (btn.disabled) return;
  var ctx = RECLAMI.contesto;
  if (!ctx || !ctx.cliente) { toast('Manca il cliente del reclamo', 'err'); return; }
  var titolo = (v('rcl-titolo') || '').trim();
  if (titolo.length < 3) { toast('Scrivi di cosa si lamenta il cliente', 'err'); ge('rcl-titolo').focus(); return; }
  var files = Array.prototype.slice.call((ge('rcl-foto') && ge('rcl-foto').files) || []);
  btn.disabled = true;
  var riga = {
    cliente_id: ctx.cliente,
    sede_id: v('rcl-sede') || null,
    commessa_id: v('rcl-commessa') || null,
    contratto_id: ge('rcl-contratto').checked && ctx.idContratto ? ctx.idContratto : null,
    tipo: 'reclamo',
    titolo: titolo,
    descrizione: (v('rcl-descrizione') || '').trim() || null,
    priorita: v('rcl-priorita') || 'alta',
    assegnato_a: 'capo_tecnico',
    stato: 'aperto'
  };
  var r = await db.from('ticket_clienti').insert(riga).select('id').single();
  if (r.error) { btn.disabled = false; toast('Errore: ' + r.error.message, 'err'); return; }
  var id = r.data.id, errori = 0;
  for (var i = 0; i < files.length; i++) {
    var f = files[i];
    var path = ctx.cliente + '/tickets/' + id + '/' + Date.now() + '_' + f.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    var up = await db.storage.from('ticket-allegati').upload(path, f, { upsert: false, contentType: f.type || 'application/octet-stream' });
    var reg = up.error ? up : await db.from('ticket_allegati').insert({ ticket_id: id, nome_file: f.name, storage_path: path });
    if (reg.error) { errori++; console.warn('Foto del reclamo:', reg.error.message); }
  }
  closeM('m-reclamo');
  toast(errori ? '⚠️ Reclamo aperto, ma ' + errori + ' foto non caricate' : '✅ Reclamo aperto: arriva al capo tecnico', errori ? 'err' : 'ok');
  ctx.commessa = riga.commessa_id || ctx.commessa;
  dopoModificaReclamo();
}

// ── Elenco dei reclami senza prima risposta (Cosa tocca a me) ──────
// filtro 'ritardo' = solo quelli oltre i 2 giorni lavorativi (titolare)
async function apriElencoReclami(filtro) {
  if (!(await verificaReclamiDisponibili())) { toast('Funzione non ancora attiva', 'err'); return; }
  RECLAMI.filtroElenco = filtro || '';
  ge('rce-titolo').textContent = filtro === 'ritardo' ? '⏰ Reclami con la prima risposta in ritardo' : '⚠️ Reclami senza prima risposta';
  openM('m-reclami-elenco');
  await caricaElencoReclami(filtro);
}

function queryReclamiSenzaRisposta(q, filtro) {
  q = q.eq('tipo', 'reclamo').is('prima_risposta_il', null).neq('stato', 'chiuso').is('eliminato_il', null);
  if (filtro === 'ritardo') q = q.lt('prima_risposta_entro', dataLocaleISO());
  else if (ROLE === 'capo_tecnico') q = q.eq('assegnato_a', 'capo_tecnico');
  return q;
}

async function caricaElencoReclami(filtro) {
  var el = ge('rce-lista');
  if (!el) return;
  el.innerHTML = '<div class="load">Caricamento…</div>';
  var r = await queryReclamiSenzaRisposta(db.from('ticket_clienti')
    .select('id,titolo,tipo,stato,creato_il,prima_risposta_entro,prima_risposta_il,clienti(ragione_sociale)'), filtro)
    .order('prima_risposta_entro', { ascending: true }).limit(100);
  if (r.error) { el.innerHTML = '<div class="al2 w">Non riesco a leggere i reclami: ' + esc(r.error.message) + '</div>'; return; }
  var lista = r.data || [];
  el.innerHTML = lista.length ? htmlRigheReclami(lista) : '<div style="font-size:13px;color:var(--m)">✅ Nessun reclamo senza prima risposta.</div>';
}

// ── DASHBOARD SEGRETERIA ─────────────────────────────────────
// Campi obbligatori cliente: ragione_sociale è già richiesta
// Campi importanti mancanti da segnalare:
const CAMPI_OBBLIGATORI_CLI = [
  {field:'piva',           label:'P.IVA'},
  {field:'codice_fiscale', label:'Codice fiscale'},
  {field:'referente_nome', label:'Referente'},
  {field:'referente_telefono', label:'Telefono'},
  {field:'referente_email',    label:'Email'},
  {field:'citta',              label:'Città'},
  {field:'indirizzo_fattura',  label:'Indirizzo fatturazione'},
  {field:'cap_fattura',        label:'CAP fatturazione'},
  {field:'citta_fattura',      label:'Città fatturazione'},
  {field:'codice_sdi',         label:'Codice SDI'},
  {field:'modalita_pagamento', label:'Modalità pagamento'},
];

async function loadDashSegreteria() {
  var el = ge('dash-seg-lista');
  var countEl = ge('dash-seg-count');
  if(!el) return;
  el.innerHTML = '<div class="load">Caricamento...</div>';

  // Carica tutti i clienti attivi con tutti i campi
  var r = await db.from('clienti')
    .select('id,ragione_sociale,piva,codice_fiscale,referente_nome,referente_telefono,referente_email,citta,indirizzo_fattura,cap_fattura,citta_fattura,codice_sdi,modalita_pagamento')
    .is('eliminato_il', null)
    .eq('stato','attivo')
    .order('ragione_sociale');

  var clienti = r.data || [];

  // Filtra solo quelli con campi mancanti
  var daFare = clienti.map(function(c) {
    var mancanti = CAMPI_OBBLIGATORI_CLI.filter(function(campo) {
      return !c[campo.field] || String(c[campo.field]).trim() === '';
    });
    return { cli: c, mancanti: mancanti };
  }).filter(function(x) { return x.mancanti.length > 0; });

  if(countEl) countEl.textContent = daFare.length > 0 ? daFare.length + ' da completare' : '';
  if(countEl) countEl.style.background = daFare.length > 0 ? 'var(--r)' : 'var(--g)';

  if(!daFare.length) {
    el.innerHTML = '<div class="empty">✅ Tutti i clienti hanno i dati completi!</div>';
    return;
  }

  el.innerHTML = daFare.map(function(x) {
    var mancantiHtml = x.mancanti.map(function(m) {
      return '<span style="background:var(--al);color:var(--a);padding:2px 8px;border-radius:10px;font-size:11px;margin:2px">' + m.label + '</span>';
    }).join('');
    return '<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:0.5px solid var(--bo);gap:10px;flex-wrap:wrap">' +
      '<div>' +
        '<div style="font-size:13px;font-weight:600">' + x.cli.ragione_sociale + '</div>' +
        '<div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:4px">' + mancantiHtml + '</div>' +
      '</div>' +
      '<button class="btn sm p" data-cliid="'+x.cli.id+'" onclick="apriClienteSegreteria(this.dataset.cliid)">✏️ Completa</button>' +
    '</div>';
  }).join('');
}

// "✏️ Completa" della segreteria e "✏️ Modifica dati del cliente" della
// finestra di emissione (js/44): la finestra del cliente di sempre (editCli
// di js/09: tutti i campi, sedi e banca RIBA), aperta sulla parte
// Fatturazione se mancano quei dati (o se sempreFatturazione).
// Fino al 19/11 compilava i campi spostati (referente nella P.IVA, P.IVA nel
// telefono, codice fiscale nell'email...) e non caricava le sedi.
async function apriClienteSegreteria(id, sempreFatturazione) {
  if (!puoModificareClienti()) { toast('I clienti sono in sola lettura per il tuo ruolo', 'err'); return; }
  var r = await db.from('clienti').select('*').eq('id', id).single();
  if(r.error || !r.data) { toast('Errore caricamento cliente', 'err'); return; }
  var cli = r.data;
  await editCli(cli);
  ge('mcli-title').textContent = 'Completa dati — ' + (cli.ragione_sociale || '');
  var mancaFatturazione = !cli.indirizzo_fattura || !cli.codice_sdi || !cli.modalita_pagamento;
  if(sempreFatturazione || mancaFatturazione) {
    setTimeout(function() {
      var tab = Array.from(document.querySelectorAll('#m-cli .tab')).find(function(t) {
        return (t.getAttribute('onclick') || '').includes('mct-fat');
      });
      if(tab) tab.click();
    }, 100);
  }
}

// ── DASHBOARD CAPO TECNICO ───────────────────────────────────
async function loadDashCapoTecnico(targetId) {
  var el = ge(targetId || 'dash-ct-lista');
  var meseEl = ge('dash-ct-mese');
  if(!el) return;

  var oggi = new Date();
  var meseStr = oggi.getFullYear() + '-' + String(oggi.getMonth()+1).padStart(2,'0');
  if(meseEl) meseEl.textContent = oggi.toLocaleDateString('it-IT',{month:'long',year:'numeric'});

  el.innerHTML = '<div class="load">Caricamento...</div>';

  // Cicli pianificati del mese corrente senza OdL
  var r = await db.from('cicli_pianificati')
    .select('*, clienti(ragione_sociale)')
    .eq('mese_anno', meseStr)
    .eq('stato','pianificato')
    .is('odl_id', null)
    .order('cliente_id');

  var cicli = r.data || [];

  if(!cicli.length) {
    el.innerHTML = '<div class="empty">✅ Tutti gli interventi di questo mese sono già schedulati</div>';
    return;
  }

  // Raggruppa per cliente
  var byCliente = {};
  cicli.forEach(function(c) {
    if(!byCliente[c.cliente_id]) byCliente[c.cliente_id] = { nome: c.clienti?.ragione_sociale||'—', tipi: [] };
    byCliente[c.cliente_id].tipi.push(c.tipo_presidio);
  });

  el.innerHTML = Object.keys(byCliente).map(function(cliId) {
    var g = byCliente[cliId];
    return '<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:0.5px solid var(--bo);gap:10px;flex-wrap:wrap">' +
      '<div>' +
        '<div style="font-size:13px;font-weight:600">' + esc(g.nome) + '</div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px">' +
          g.tipi.map(function(t){return '<span style="background:var(--bl);color:var(--b);padding:2px 8px;border-radius:10px;font-size:11px">'+tpl(t)+'</span>';}).join('') +
        '</div>' +
      '</div>' +
      '<button class="btn sm p" data-cli="'+cliId+'" data-mese="'+meseStr+'" onclick="creaOdlDaCiclo(this.dataset.cli,this.dataset.mese)">+ Schedula intervento</button>' +
    '</div>';
  }).join('');
}

// Apre m-odl pre-compilato per schedulare un intervento periodico
// (chiamato dal pannello "Interventi periodici del mese" della dashboard capo_tecnico)
async function creaOdlDaCiclo(cliId, meseAnno){
  if(!cliId) return;
  await apriNuovoIntervento();
  // Pre-seleziona cliente e carica sedi
  var cliSel = ge('mo1');
  if(cliSel){ cliSel.value = cliId; }
  await loadSediForOdl();
  await calcolaPresidiSede(cliId, null, 'mo-presidi-preview');
  // Tipo default per periodici
  var t = ge('mo2'); if(t) t.value = 'ordinario_programmato';
  // Nota suggerita
  var n = ge('mo6'); if(n) n.value = 'Intervento periodico — ' + (meseAnno || '');
}


// =====================================================================
// F14.14 — ASSENZE DEL PERSONALE (sql/69-assenze-personale.sql e
// 69-assenze-personale-VINCOLO.sql). Decisione di Toli D13: NIENTE
// sostituti per ruolo (il titolare cambia il ruolo all'utente e ha
// "Entra come"). Qui solo:
//   - l'assenza di un tecnico o capo tecnico nel calendario personale
//     (tipo 'assenza'), segnata e tolta SOLO da titolare (informatico) e
//     capo_tecnico con le RPC segna_assenza_personale e
//     togli_assenza_personale (il database rifiuta gli altri ruoli e le
//     scritture dirette); finestra m-assenza-personale (id asz-), aperta
//     dal calendario team ("🚫 Segna assenza", clic sul riquadro
//     "Assente") e dal box della dashboard;
//   - box della dashboard (caricaAssenzePersonaleDashboard, chiamata da
//     js/03): capo tecnico e titolare "🚫 Assenze e interventi da
//     riassegnare" (ct-assenze, tit-assenze); segreteria "📞 Clienti da
//     avvisare: tecnico assente" (seg-assenze) con testo fisso, Chiama,
//     Mail, Copia e "✓ Avvisato" (localStorage, come js/50);
//   - righe di "Cosa tocca a me" in js/46 (fonti assenze-*).
// Senza sql/69 (o senza il file -VINCOLO) nulla compare e nessun errore.
// =====================================================================
const RUOLI_SEGNANO_ASSENZE = ['titolare', 'capo_tecnico'];
const RUOLI_LEGGONO_ASSENZE = ['titolare', 'capo_tecnico', 'segreteria'];
const BOX_ASSENZE_DASHBOARD = { titolare: 'tit-assenze', capo_tecnico: 'ct-assenze', segreteria: 'seg-assenze' };
const GIORNI_BOX_ASSENZE = 7;      // oggi e i 6 giorni dopo
let assenzeDisponibiliPromessa = null;
let assenzeBoxCorrenti = { interventi: [] };

// Le assenze sono attive? (RPC di sql/69 e vincolo del file -VINCOLO)
function verificaAssenzeDisponibili() {
  if (!RUOLI_LEGGONO_ASSENZE.includes(ROLE)) return Promise.resolve(false);
  if (!assenzeDisponibiliPromessa) {
    assenzeDisponibiliPromessa = db.rpc('assenze_personale_attive').then(function(r) {
      return !r.error && r.data === true;
    }, function() { return false; });
  }
  return assenzeDisponibiliPromessa;
}

async function leggiAssenzePersonale(dal, al) {
  if (!(await verificaAssenzeDisponibili())) return null;
  const { data, error } = await db.rpc('assenze_personale', { p_dal: dal, p_al: al });
  if (error) { console.warn('Assenze del personale:', error.message); return null; }
  return Array.isArray(data) ? data : [];
}

async function leggiInterventiTecniciAssenti(dal, al) {
  if (!(await verificaAssenzeDisponibili())) return null;
  const { data, error } = await db.rpc('interventi_tecnici_assenti', { p_dal: dal, p_al: al });
  if (error) { console.warn('Interventi dei tecnici assenti:', error.message); return null; }
  return Array.isArray(data) ? data : [];
}

function orarioAssenza(a) {
  return a && a.ora_inizio ? a.ora_inizio + '-' + (a.ora_fine || '') : 'tutto il giorno';
}

function testoAssenza(a) {
  return (a.nome || 'Persona') + ' assente ' + orarioAssenza(a) + (a.nota ? ' · ' + a.nota : '');
}

function giornoAssenza(d) {
  return typeof giornoLungo === 'function' ? giornoLungo(d) : fd(d);
}

function giorniDopoAssenze(iso, n) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return dataLocaleISO(d);
}

// Ora dell'intervento: appuntamento fissato, altrimenti la fascia.
function oraInterventoAssente(o) {
  return o.appuntamento_ora ? 'ore ' + o.appuntamento_ora : (o.fascia || '');
}

// ── Finestra "Segna assenza" ─────────────────────────────────────────
async function apriAssenzaPersonale(utenteId, dal, al) {
  if (!RUOLI_SEGNANO_ASSENZE.includes(ROLE)) { toast('Le assenze le segnano il capo tecnico e il titolare', 'err'); return; }
  if (!(await verificaAssenzeDisponibili())) { toast('Le assenze non sono ancora attive', 'err'); return; }
  const sel = ge('asz-persona');
  sel.innerHTML = '<option value="">Caricamento...</option>';
  const oggi = dataLocaleISO();
  ge('asz-dal').value = dal || oggi;
  ge('asz-al').value = al || '';
  ge('asz-dal').min = ROLE === 'titolare' ? '' : oggi;
  ge('asz-lavorativi').checked = true;
  ge('asz-giornata').checked = true;
  ge('asz-ora-inizio').value = '';
  ge('asz-ora-fine').value = '';
  ge('asz-nota').value = '';
  ge('asz-esistente').innerHTML = '';
  aggiornaOreAssenza();
  openM('m-assenza-personale');

  const r = await db.from('utenti').select('id,nome,cognome,ruolo')
    .in('ruolo', ['tecnico', 'capo_tecnico']).eq('attivo', true).order('cognome').order('nome');
  const persone = r.data || [];
  sel.innerHTML = '<option value="">— Scegli la persona —</option>' + persone.map(function(p) {
    return '<option value="' + esc(p.id) + '">' + esc((p.cognome || '') + ' ' + (p.nome || '')) +
      (p.ruolo === 'capo_tecnico' ? ' (capo tecnico)' : '') + '</option>';
  }).join('');
  if (utenteId) sel.value = utenteId;
  await mostraAssenzaEsistente();
}

function aggiornaOreAssenza() {
  const giornata = ge('asz-giornata').checked;
  ge('asz-ore').style.display = giornata ? 'none' : '';
}

// Se la persona è già assente in quei giorni lo dice (e propone "Togli").
async function mostraAssenzaEsistente() {
  const box = ge('asz-esistente');
  const togli = ge('asz-togli');
  const utente = v('asz-persona');
  const dal = v('asz-dal');
  const al = v('asz-al') || dal;
  box.innerHTML = '';
  togli.style.display = 'none';
  if (!utente || !dal || al < dal) return;
  const assenze = (await leggiAssenzePersonale(dal, al)) || [];
  const sue = assenze.filter(function(a) { return a.utente_id === utente; });
  if (!sue.length) return;
  togli.style.display = '';
  // la prima assenza esistente precompila orari e nota
  const a = sue[0];
  if (a.ora_inizio) {
    ge('asz-giornata').checked = false;
    ge('asz-ora-inizio').value = a.ora_inizio;
    ge('asz-ora-fine').value = a.ora_fine || '';
  }
  if (a.nota && !v('asz-nota')) ge('asz-nota').value = a.nota;
  aggiornaOreAssenza();
  box.innerHTML = '<div class="al2 w" style="margin:0 0 10px">Già assente in ' + sue.length + ' ' + (sue.length === 1 ? 'giorno' : 'giorni') + ': ' +
    esc(sue.map(function(x) { return giornoAssenza(x.data) + ' (' + orarioAssenza(x) + ')'; }).join(', ')) +
    '. Salvando aggiorni orari e nota; con <b>Togli l\'assenza</b> la togli da questi giorni.</div>';
}

async function salvaAssenzaPersonale() {
  const utente = v('asz-persona');
  const dal = v('asz-dal');
  const al = v('asz-al') || dal;
  const giornata = ge('asz-giornata').checked;
  const inizio = giornata ? '' : v('asz-ora-inizio');
  const fine = giornata ? '' : v('asz-ora-fine');
  const nota = v('asz-nota').trim();
  if (!utente) { toast('Scegli la persona assente', 'err'); return; }
  if (!dal) { toast('Indica il primo giorno', 'err'); return; }
  if (al < dal) { toast('L\'ultimo giorno non può essere prima del primo', 'err'); return; }
  if (!giornata && (!inizio || !fine)) { toast('Indica dalle e alle, oppure spunta "Tutto il giorno"', 'err'); return; }
  if (!giornata && fine <= inizio) { toast('L\'ora di fine deve essere dopo l\'ora di inizio', 'err'); return; }
  const btn = ge('asz-salva');
  btn.disabled = true;
  const { data, error } = await db.rpc('segna_assenza_personale', {
    p_utente_id: utente, p_dal: dal, p_al: al,
    p_ora_inizio: inizio || null, p_ora_fine: fine || null,
    p_nota: nota || null, p_solo_lavorativi: ge('asz-lavorativi').checked
  });
  btn.disabled = false;
  if (error) { toast('Assenza non salvata: ' + error.message, 'err'); return; }
  closeM('m-assenza-personale');
  const n = (data && data.interventi) || 0;
  toast((data && data.persona ? data.persona : 'Persona') + ' assente per ' + ((data && data.giorni) || 0) + ' giorn' +
    (((data && data.giorni) || 0) === 1 ? 'o' : 'i') + (n ? ': ' + n + ' intervent' + (n === 1 ? 'o' : 'i') + ' da riassegnare' : ''), n ? 'warn' : 'ok');
  dopoCambioAssenze();
}

async function togliAssenzaPersonaleDaFinestra() {
  const utente = v('asz-persona');
  const dal = v('asz-dal');
  const al = v('asz-al') || dal;
  if (!utente || !dal || al < dal) { toast('Scegli persona e giorni', 'err'); return; }
  if (!confirm('Togli l\'assenza da ' + fd(dal) + (al !== dal ? ' a ' + fd(al) : '') + '?')) return;
  const { data, error } = await db.rpc('togli_assenza_personale', { p_utente_id: utente, p_dal: dal, p_al: al });
  if (error) { toast('Assenza non tolta: ' + error.message, 'err'); return; }
  closeM('m-assenza-personale');
  toast(data ? 'Assenza tolta (' + data + ' giorn' + (data === 1 ? 'o' : 'i') + ')' : 'Nessuna assenza in quei giorni', data ? 'ok' : 'warn');
  dopoCambioAssenze();
}

function dopoCambioAssenze() {
  if (typeof svuotaLivelliCalendario === 'function') svuotaLivelliCalendario(); // F24.10
  const pgCal = ge('pg-calendario');
  if (pgCal && pgCal.classList.contains('on')) renderCalendar();
  caricaAssenzePersonaleDashboard().catch(function(e) { console.warn('caricaAssenzePersonaleDashboard:', e); });
  const pg = ge('pg-calendario-team');
  if (pg && pg.classList.contains('on')) loadCalendarioTeam();
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}

// ── Box della dashboard ──────────────────────────────────────────────
function chiaveAvvisatoAssenza(o) {
  return 'assenza_avvisato_' + o.odl_id + '_' + o.data + '_' + (o.tecnico_id || '');
}

function leggiAvvisatoAssenza(o) {
  try { return localStorage.getItem(chiaveAvvisatoAssenza(o)); } catch (e) { return null; }
}

// Interventi di oggi da riassegnare (capo tecnico, titolare) o clienti da
// avvisare (segreteria, senza quelli già avvisati): per "Cosa tocca a me".
async function contaInterventiTecniciAssentiOggi(soloDaAvvisare) {
  const oggi = dataLocaleISO();
  const elenco = await leggiInterventiTecniciAssenti(oggi, oggi);
  if (!elenco) return null;
  return soloDaAvvisare ? elenco.filter(function(o) { return !leggiAvvisatoAssenza(o); }).length : elenco.length;
}

function testoAvvisoClienteAssenza(o) {
  const azienda = (typeof IMPOSTAZIONI !== 'undefined' && IMPOSTAZIONI && IMPOSTAZIONI.ragione_sociale) || 'TOLI Fire';
  const telAzienda = (typeof IMPOSTAZIONI !== 'undefined' && IMPOSTAZIONI && IMPOSTAZIONI.telefono) || '';
  const quando = giornoAssenza(o.data) + (o.appuntamento_ora ? ' alle ore ' + o.appuntamento_ora : '');
  const saluto = o.referente_nome ? 'Gentile ' + o.referente_nome + ',' : 'Gentile cliente,';
  return {
    oggetto: 'Intervento ' + azienda + ' del ' + quando + ': variazione',
    corpo: saluto + '\n\n' +
      'la informiamo che, per un\'assenza improvvisa del tecnico, l\'intervento previsto ' + quando +
      (o.sede ? ' presso ' + o.sede : '') + ' potrebbe subire un ritardo o essere spostato.\n' +
      'La ricontatteremo al più presto per confermare l\'orario o concordare una nuova data.\n\n' +
      'Ci scusiamo per il disagio' + (telAzienda ? ' e restiamo a disposizione al numero ' + telAzienda : '') + '.\n\n' +
      'Cordiali saluti,\n' + azienda
  };
}

async function caricaAssenzePersonaleDashboard() {
  const box = ge(BOX_ASSENZE_DASHBOARD[ROLE] || '');
  if (!box) return;
  if (!(await verificaAssenzeDisponibili())) { box.innerHTML = ''; return; }
  const oggi = dataLocaleISO();
  const al = giorniDopoAssenze(oggi, GIORNI_BOX_ASSENZE - 1);
  const segna = RUOLI_SEGNANO_ASSENZE.includes(ROLE);
  const [assenze, interventi] = await Promise.all([
    segna ? leggiAssenzePersonale(oggi, al) : Promise.resolve([]),
    leggiInterventiTecniciAssenti(oggi, al)
  ]);
  if (assenze === null || interventi === null) { box.innerHTML = ''; return; }
  assenzeBoxCorrenti = { interventi: interventi };
  box.innerHTML = segna ? htmlBoxAssenzeCapoTecnico(assenze, interventi, oggi) : htmlBoxAssenzeSegreteria(interventi, oggi);
}

function htmlBoxAssenzeCapoTecnico(assenze, interventi, oggi) {
  // assenti raggruppati per persona
  const perPersona = {};
  assenze.forEach(function(a) {
    (perPersona[a.utente_id] = perPersona[a.utente_id] || { nome: a.nome, giorni: [] }).giorni.push(a);
  });
  const assenti = Object.keys(perPersona).map(function(id) {
    const p = perPersona[id];
    const primo = p.giorni[0].data;
    const ultimo = p.giorni[p.giorni.length - 1].data;
    const note = p.giorni.map(function(g) { return g.nota; }).filter(Boolean);
    return '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 0;border-bottom:0.5px solid rgba(0,0,0,.05);font-size:13px">' +
      '<div style="min-width:0"><div style="font-weight:600">🚫 ' + esc(p.nome) + '</div>' +
        '<div style="font-size:12px;color:var(--m);overflow-wrap:anywhere">' +
          esc(p.giorni.map(function(g) { return giornoAssenza(g.data) + ' (' + orarioAssenza(g) + ')'; }).join(', ')) +
          (note.length ? ' · ' + esc(note[0]) : '') + '</div></div>' +
      '<button class="btn sm" data-utente="' + esc(id) + '" data-dal="' + esc(primo) + '" data-al="' + esc(ultimo) + '" ' +
        'onclick="apriAssenzaPersonale(this.dataset.utente,this.dataset.dal,this.dataset.al)">✏️ Cambia o togli</button>' +
    '</div>';
  }).join('');

  const diOggi = interventi.filter(function(o) { return o.data === oggi; });
  const dopo = interventi.filter(function(o) { return o.data !== oggi; });
  const riga = function(o) {
    return '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 0;border-bottom:0.5px solid rgba(0,0,0,.05);font-size:13px">' +
      '<div style="min-width:0"><div style="font-weight:600;overflow-wrap:anywhere">' + esc(o.cliente || 'Cliente') + '</div>' +
        '<div style="font-size:12px">' + esc(giornoAssenza(o.data)) + (oraInterventoAssente(o) ? ' · ' + esc(oraInterventoAssente(o)) : '') +
          ' · Intervento n. ' + esc(o.numero) + ' · <span style="color:var(--r)">' + esc(o.tecnico) + ' assente' +
          (o.assenza_ora_inizio ? ' ' + esc(o.assenza_ora_inizio + '-' + (o.assenza_ora_fine || '')) : '') + '</span></div>' +
        (o.sede ? '<div style="font-size:12px;color:var(--m);overflow-wrap:anywhere">📍 ' + esc(o.sede) + '</div>' : '') + '</div>' +
      '<button class="btn sm p" data-id="' + esc(o.odl_id) + '" onclick="openEditOdl(this.dataset.id)">Riassegna</button>' +
    '</div>';
  };

  return '<div class="tit-section" style="margin-top:14px">🚫 Assenze e interventi da riassegnare' +
      (diOggi.length ? ' (' + diOggi.length + ' oggi)' : '') + '</div>' +
    '<div class="rap-list-card" style="margin-bottom:14px">' +
      '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:6px">' +
        '<div style="font-size:12px;color:var(--m)">Chi manca oggi e nei prossimi ' + (GIORNI_BOX_ASSENZE - 1) + ' giorni.</div>' +
        '<button class="btn sm" onclick="apriAssenzaPersonale()">🚫 Segna un\'assenza</button>' +
      '</div>' +
      (assenti || '<div class="tit-empty">✅ Nessuno assente</div>') +
      (diOggi.length
        ? '<div class="al2 e" style="margin:10px 0 4px"><b>Interventi di oggi del tecnico assente: ' + diOggi.length +
          '</b>. Riassegnali entro le 9:00 (<b>Riassegna</b> apre l\'intervento: cambia il tecnico). La segreteria avvisa i clienti di quelli che restano.</div>' +
          diOggi.map(riga).join('')
        : '') +
      (dopo.length
        ? '<div style="font-size:12px;font-weight:700;color:var(--m);margin-top:10px;text-transform:uppercase">Prossimi giorni</div>' + dopo.map(riga).join('')
        : '') +
    '</div>';
}

function htmlBoxAssenzeSegreteria(interventi, oggi) {
  if (!interventi.length) return '';
  let daAvvisare = 0;
  const righe = interventi.map(function(o, i) {
    const avvisato = leggiAvvisatoAssenza(o);
    if (!avvisato) daAvvisare++;
    return '<div style="padding:10px 0;border-bottom:0.5px solid rgba(0,0,0,.05);font-size:13px;' + (avvisato ? 'opacity:.6' : '') + '">' +
      '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
        '<div style="font-weight:600;overflow-wrap:anywhere">' + esc(o.cliente || 'Cliente') + '</div>' +
        (avvisato ? '<span class="bx bok">✓ Avvisato ' + esc(avvisato) + '</span>' : '<span class="bx ' + (o.data === oggi ? 'berr' : 'bwarn') + '">Da avvisare</span>') +
      '</div>' +
      '<div style="font-size:12px;margin-top:2px"><strong>' + esc(giornoAssenza(o.data)) + (oraInterventoAssente(o) ? ' · ' + esc(oraInterventoAssente(o)) : '') + '</strong>' +
        ' · Tecnico assente: ' + esc(o.tecnico) + '</div>' +
      (o.sede ? '<div style="font-size:12px;color:var(--m);overflow-wrap:anywhere">📍 ' + esc(o.sede) + '</div>' : '') +
      '<div style="font-size:12px;overflow-wrap:anywhere">' + esc(o.referente_nome || 'Referente non indicato') +
        (o.referente_telefono ? ' · ' + esc(o.referente_telefono) : ' · <span style="color:var(--r)">telefono mancante</span>') +
        (o.referente_email ? ' · ' + esc(o.referente_email) : '') + '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">' +
        (o.referente_telefono ? '<a class="btn sm" href="tel:' + esc(o.referente_telefono) + '">📞 Chiama</a>' : '') +
        (o.referente_email ? '<button class="btn sm" onclick="apriMailAssenzaCliente(' + i + ')">✉️ Mail</button>' : '') +
        '<button class="btn sm" onclick="copiaTestoAssenzaCliente(' + i + ')">📋 Copia il testo</button>' +
        (avvisato
          ? '<button class="btn sm" onclick="segnaAvvisatoAssenza(' + i + ', false)">↩️ Togli "avvisato"</button>'
          : '<button class="btn sm p" onclick="segnaAvvisatoAssenza(' + i + ', true)">✓ Avvisato</button>') +
        '<button class="btn sm" data-id="' + esc(o.odl_id) + '" onclick="openEditOdl(this.dataset.id)">Apri intervento</button>' +
      '</div>' +
    '</div>';
  }).join('');
  return '<div class="tit-section" style="margin-top:14px">📞 Clienti da avvisare: tecnico assente' +
      (daAvvisare ? ' (' + daAvvisare + ')' : '') + '</div>' +
    '<div class="rap-list-card" style="margin-bottom:14px">' +
      '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Interventi di oggi e dei prossimi giorni ancora assegnati a un tecnico assente. ' +
        'Il capo tecnico li riassegna entro le 9:00: quelli riassegnati escono da qui da soli. Avvisa i clienti degli altri con il testo fisso, poi premi <b>✓ Avvisato</b>.</div>' +
      righe +
    '</div>';
}

function apriMailAssenzaCliente(indice) {
  const o = assenzeBoxCorrenti.interventi[indice];
  if (!o || !o.referente_email) return;
  const t = testoAvvisoClienteAssenza(o);
  window.location.href = 'mailto:' + encodeURIComponent(o.referente_email) +
    '?subject=' + encodeURIComponent(t.oggetto) + '&body=' + encodeURIComponent(t.corpo);
}

function copiaTestoAssenzaCliente(indice) {
  const o = assenzeBoxCorrenti.interventi[indice];
  if (!o) return;
  const testo = testoAvvisoClienteAssenza(o).corpo;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(testo).then(function() { toast('Testo copiato', 'ok'); }, function() { prompt('Copia il testo', testo); });
  } else {
    prompt('Copia il testo', testo);
  }
}

function segnaAvvisatoAssenza(indice, avvisato) {
  const o = assenzeBoxCorrenti.interventi[indice];
  if (!o) return;
  try {
    if (avvisato) {
      const adesso = new Date();
      localStorage.setItem(chiaveAvvisatoAssenza(o), adesso.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' }) + ' ' +
        adesso.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }));
    } else {
      localStorage.removeItem(chiaveAvvisatoAssenza(o));
    }
  } catch (e) {}
  caricaAssenzePersonaleDashboard();
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}
