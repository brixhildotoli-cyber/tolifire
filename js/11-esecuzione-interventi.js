// ── TECNICO ───────────────────────────────────────────────────
function buildSB(){const bar=ge('tsbar');bar.innerHTML=Array.from({length:5},(_,i)=>`<div style="flex:1;height:3px;border-radius:2px;background:rgba(255,255,255,${i===0?.9:.3})" id="tsb${i}"></div>`).join('');}
const TL=['Step 1 — Dati','Step 2 — Check-list','Step 3 — Anomalie','Step 4 — Aggiorna presidi','Step 5 — Chiusura'];


// ── TECNICO: impossibilitato + relazione tecnica ──────────────
function toggleImpossibilitato() {
  var cb = ge('tc-impossibilitato');
  var box = ge('tc-imp-box');
  if(box) box.style.display = cb && cb.checked ? 'block' : 'none';
}

// F22.1 — Motivo del "non completato" da una LISTA (allineata alle cause dei
// fermi del cantiere, js/100) più il testo facoltativo (obbligatorio solo
// per "Altro"). Il testo salvato in motivo_impossibilitato è "Cliente
// assente — dettagli", così chi lo legge oggi (capo tecnico, Documenti,
// Scheda cliente) non cambia; con sql/357 il codice va anche in
// schede_lavoro.motivo_codice (contatore e proposta "uscita a vuoto").
const MOTIVI_RIPROGRAMMARE = {
  cliente_assente: 'Cliente assente', sede_chiusa: 'Sede chiusa', accesso_negato: 'Accesso negato',
  meteo: 'Meteo', mezzo_guasto: 'Mezzo guasto', materiale_mancante: 'Materiale mancante',
  tempo_insufficiente: 'Tempo insufficiente', tecnico_malato: 'Tecnico malato', altro: 'Altro'
};
function aggiornaMotivoImpossibilitato() {
  var lbl = ge('tc-imp-motivo-lbl');
  if(lbl) lbl.textContent = v('tc-imp-codice') === 'altro' ? 'Scrivi il motivo *' : 'Dettagli (facoltativo)';
}
// Controllo del motivo: restituisce il messaggio di errore o '' se va bene.
function erroreMotivoImpossibilitato() {
  var codice = v('tc-imp-codice');
  var testo = (v('tc-imp-motivo') || '').trim();
  if(!codice) return 'Scegli il motivo per cui non hai potuto completare l\'intervento';
  if(codice === 'altro' && testo.length < 3) return 'Con "Altro" scrivi il motivo';
  return '';
}
function testoMotivoImpossibilitato() {
  var codice = v('tc-imp-codice');
  var testo = (v('tc-imp-motivo') || '').trim();
  if(codice === 'altro') return testo;
  return (MOTIVI_RIPROGRAMMARE[codice] || codice) + (testo ? ' — ' + testo : '');
}

// sql/357 eseguito? (riprogrammare_attivo; senza, il sito salva solo il testo)
const RIPROG = { attivo: null };
async function verificaRiprogrammareDisponibile() {
  if (RIPROG.attivo !== null) return RIPROG.attivo;
  try {
    const { data, error } = await db.rpc('riprogrammare_attivo');
    if (!error) RIPROG.attivo = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883' || /riprogrammare_attivo/.test(error.message || '')) RIPROG.attivo = false;
    else return false;
  } catch (e) { return false; }
  return RIPROG.attivo;
}

function mostraRelazioneBox() {
  var tipo = v('tc2');
  var box = ge('tc-relazione-box');
  if(box) box.style.display = tipo === 'ordinario_programmato' ? 'block' : 'none';
}

// Mostra info sede selezionata
function mostraInfoSede() {
  var sel = ge('tc1-sede');
  var info = ge('tc-sede-info');
  if(!sel || !info) return;
  var opt = sel.options[sel.selectedIndex];
  if(sel.value && opt) {
    info.style.display = 'block';
    info.innerHTML = '📍 <strong>' + opt.text + '</strong>';
  } else {
    info.style.display = 'none';
  }
}

function tnav(n){for(let i=0;i<5;i++){ge('ts'+i).classList.toggle('on',i===n);ge('tsb'+i).style.background=i===n?'rgba(255,255,255,.9)':i<n?'rgba(255,255,255,.6)':'rgba(255,255,255,.3)';}ge('tsl').textContent=TL[n];if(n===1)buildCKL();if(n===2)mostraNcGraveTecnico();if(n===3)loadPC();if(n===4)buildRiep();}
function tnext(from){
  // Passo Presidi con l'audit: tutti i presidi compilati (js/40).
  if(from===3&&!auditPassoPresidiCompleto())return;
  if(from===0&&!v('tc1')){toast('Seleziona un cliente','err');return;}
  if(from===0&&!v('tc3')){toast('Inserisci la data','err');return;}
  if(from===1){
    var imp = ge('tc-impossibilitato');
    if(imp && imp.checked) {
      var errMotivo = erroreMotivoImpossibilitato();
      if(errMotivo){toast(errMotivo,'err');return;}
    }
  }
  if(from===1) mostraRelazioneBox();
  // F22.4: con la spunta "Non conformità grave" serve il testo
  if(from===2){var errNc=erroreNcGraveTecnico();if(errNc){toast(errNc,'err');return;}}
  tnav(from+1);
}
function tprev(from){tnav(from-1);}

function buildCKL(){const tipo=v('tc2'),chk=CKL[tipo]||CKL.ordinario_chiamata;let html='';Object.entries(chk).forEach(([sec,items])=>{html+=`<div class="cs">${sec}</div>`;items.forEach((item,i)=>{const id=sec.replace(/\W/g,'')+i;html+=`<div class="ci" id="cw${id}" onclick="tgChk('${id}')"><input type="checkbox" id="cb${id}"><label for="cb${id}">${item}</label></div>`;});});ge('chkc').innerHTML=html;document.querySelectorAll('.ci input').forEach(cb=>cb.addEventListener('change',updCKP));updCKP();}
function tgChk(id){const cb=ge('cb'+id);if(cb){cb.checked=!cb.checked;ge('cw'+id).classList.toggle('done',cb.checked);updCKP();}}
function updCKP(){const all=document.querySelectorAll('.ci input'),done=document.querySelectorAll('.ci input:checked'),pct=all.length?Math.round(done.length/all.length*100):0;const pf=ge('cpf');if(pf){pf.style.width=pct+'%';ge('cpb').className='pb'+(pct<50?' e':pct<100?' w':'');ge('cpc').textContent=done.length+' / '+all.length+' completati';}}




async function loadSediPresidio(cliId, selectedSedeId) {
  const sel = ge('mpsede');

  if (!sel) return;

  sel.innerHTML =
    '<option value="">Sede principale / non specificata</option>';

  if (!cliId) return;

  const { data: sedi, error } = await db
    .from('sedi_cliente')
    .select('id,tipo,nome,via,civico,cap,citta')
    .eq('cliente_id', cliId)
    .order('tipo');

  if (error) {
    console.error('Errore caricamento sedi:', error);
    toast('Non riesco a caricare le sedi: ' + error.message, 'err');
    return;
  }

  (sedi || []).forEach(function(sede) {
    const intestazione =
      (sede.tipo || 'Sede').toUpperCase() +
      (sede.nome ? ' — ' + sede.nome : '');

    const indirizzo = [sede.via, sede.civico]
      .filter(Boolean)
      .join(' ');

    const localita = [sede.cap, sede.citta]
      .filter(Boolean)
      .join(' ');

    const etichetta = [intestazione, indirizzo, localita]
      .filter(Boolean)
      .join(' · ');

    const opt = document.createElement('option');
    opt.value = sede.id;
    opt.textContent = etichetta;

    if (selectedSedeId && sede.id === selectedSedeId) {
      opt.selected = true;
    }

    sel.appendChild(opt);
  });
}

// Passo Presidi di "Esegui intervento" (riordino del 18/11, passo 7a): prima
// js/40, js/51 e js/55 ritoccavano loadPC a catena; ora i passi sono qui, nello
// stesso ordine di prima:
//  1. cambio di cliente: storico in memoria azzerato (js/55);
//  2. sostituzione dei presidi attiva? (js/51);
//  3. elenco: da censire con l'audit (renderPresidiAudit, js/40), altrimenti
//     quello di sempre (disegnaPassoPresidi, qui sotto);
//  4. bottone "Sostituito" (js/51);
//  5. controlli dei presidi già spuntati e storico in sottofondo (js/55).
async function loadPC() {
  azzeraStoricoEseguiSeCambiaCliente();
  try { await verificaSostituzionePresidiDisponibile(); } catch (e) {}
  const r = auditAttivoSuScheda() ? await renderPresidiAudit() : await disegnaPassoPresidi();
  try { decoraSostituzionePassoPresidi(); } catch (e) { console.warn('Bottone Sostituito:', e); }
  try { aggiornaControlliAperti(); } catch (e) { console.warn('Controlli presidi:', e); }
  caricaStoricoPassoPresidi().catch(function(e) { console.warn('Storico presidi:', e); });
  return r;
}

async function disegnaPassoPresidi(){
  ricordaPosizionePagina();
  const cid=v('tc1');if(!cid){ge('pcl').innerHTML='<div class="empty">Seleziona un cliente</div>';return;}
  // Tecnico: con le policy per ruolo (sql/08) legge impianti, periodicità e
  // sedi solo dei clienti dei suoi interventi; per un intervento compilato a
  // mano su un altro cliente usa la RPC parco_presidi_cliente (sql/07).
  // Se la RPC non esiste ancora resta la lettura diretta.
  let pp=null, perio=null, sediList=null;
  if(ROLE==='tecnico'){
    const r=await db.rpc('parco_presidi_cliente',{p_cliente_id:cid});
    if(!r.error && r.data){pp=r.data.impianti||[];perio=r.data.periodicita||null;sediList=r.data.sedi||[];}
  }
  if(!pp){
    const [{data:ppDir},{data:perioDir}]=await Promise.all([
      db.from('impianti').select('*').eq('cliente_id',cid).order('tipo').order('matricola'),
      db.from('clienti_periodicita').select('*').eq('cliente_id',cid).maybeSingle()
    ]);
    pp=ppDir; perio=perioDir;
  }
  // Eliminati e sostituiti (sql/53) non sono più nel registro del cliente.
  pp=(pp||[]).filter(function(p){return !p.eliminato_il;});
  const el=ge('pcl');
  if(!pp?.length){
    el.innerHTML='<div class="empty">Nessun presidio censito.<br><button class="btn p sm" style="margin-top:8px" onclick="apriAggiungiPresidioTec()">+ Aggiungi primo presidio</button></div>';
    return;
  }
  // Carica sedi del cliente (se non sono già arrivate dalla RPC)
  if(!sediList){
    var sediRes = await db.from('sedi_cliente').select('id,tipo,nome,via,civico,citta').eq('cliente_id',cid).order('tipo');
    sediList = sediRes.data || [];
  }
  var sediMap2 = {}; sediList.forEach(function(s){sediMap2[s.id]=s;});

  // Raggruppa per sede poi per tipo
  var bySede2 = {'': {label:'Sede principale', items:[]}};
  // F2.3 — le sedi hanno via/civico/città (non "indirizzo"), sia dalla RPC sia dalla lettura diretta
  sediList.forEach(function(s){ var indS=[s.via,s.civico].filter(Boolean).join(' '); bySede2[s.id]={label:esc((s.tipo||'').toUpperCase())+(s.nome?' — '+esc(s.nome):'')+': '+(esc(indS)||'—')+(s.citta?', '+esc(s.citta):''), items:[]}; });
  pp.forEach(function(p){ var k=p.sede_id||''; if(!bySede2[k]) bySede2[k]={label:'Sede N/D',items:[]}; bySede2[k].items.push(p); });

  var hasMultiSede = sediList.length > 0;

  el.innerHTML=Object.keys(bySede2).filter(function(k){return bySede2[k].items.length>0;}).map(function(sedeKey){
    var gruppo = bySede2[sedeKey];
    // Raggruppa per tipo dentro la sede
    var byTipo={};
    gruppo.items.forEach(function(p){if(!byTipo[p.tipo])byTipo[p.tipo]=[];byTipo[p.tipo].push(p);});
    var sedeHeader = hasMultiSede ? '<div style="font-size:12px;font-weight:700;color:var(--b);margin-bottom:8px;padding:6px 8px;background:var(--bl);border-radius:6px">📍 '+gruppo.label+'</div>' : '';
    return sedeHeader + Object.keys(byTipo).map(function(tipo){
    var presidi=byTipo[tipo];
    var mesiTipo=perio?.[tipo]?PERIO_MESI[perio[tipo]]:null;
    var presidi=byTipo[tipo];
    return '<div style="margin-bottom:12px">' +
      '<div style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--m);margin-bottom:6px">'+tpl(tipo)+' ('+presidi.length+')</div>' +
      presidi.map(function(p){
        var mesi=mesiTipo||p.periodicita_mesi||0;
        var periLabel=mesi?'ogni '+mesi+' mesi':'periodicità N/D';
        var statoIcon=si2(p.stato); // F22.9: anche non trovato e inaccessibile
        return '<div style="background:var(--bg);border-radius:var(--rs);padding:10px;margin-bottom:6px">' +
          '<div style="display:flex;align-items:flex-start;gap:10px">' +
            '<input type="checkbox" id="upd-'+p.id+'" data-mesi="'+mesi+'" data-tipo="'+esc(p.tipo||'')+'" style="width:18px;height:18px;accent-color:var(--g);margin-top:3px" onchange="togglePresidioDetail(this)" data-pid="'+p.id+'">' +
            '<div style="flex:1">' +
              '<div style="font-size:13px;font-weight:600">'+statoIcon+' '+tpl(p.tipo)+' — '+( esc(p.matricola)||'N/A')+'</div>' +
              '<div style="font-size:12px;color:var(--m)">'+( esc(p.ubicazione)||'—')+(p.piano?' · Piano '+p.piano:'')+' · '+periLabel+'</div>' +
              '<div style="font-size:11px;color:var(--m)">Ult. verifica: '+(fd(p.data_ultimo_controllo)||'Mai')+' · Pross.: '+fd(p.data_prossimo_controllo)+'</div>' +
            '</div>' +
            '<button class="btn sm" data-pid="'+p.id+'" onclick="editPresidioTec(this.dataset.pid)" style="font-size:11px">✏️</button>' +
          '</div>' +
          // Pannello espandibile quando spuntato
          '<div id="detail-'+p.id+'" style="display:none;margin-top:10px;border-top:0.5px solid var(--bo);padding-top:10px">' +
            '<div class="fr">' +
              '<div class="f" style="margin:0"><label style="font-size:11px">Stato dopo verifica</label>' +
                '<select id="stato-'+p.id+'" data-pid="'+p.id+'" style="width:100%;font-size:13px" onchange="aggiornaEsitoNonControllato(this.dataset.pid)">' +
                  '<option value="ok"'+(p.stato==='ok'?' selected':'')+'>✅ OK / Conforme</option>' +
                  '<option value="anomalia"'+(p.stato==='anomalia'?' selected':'')+'>⚠️ Anomalia rilevata</option>' +
                  '<option value="fuori_servizio"'+(p.stato==='fuori_servizio'?' selected':'')+'>🔴 Fuori servizio</option>' +
                  // F22.9: presidio NON controllato (fuori dall'audit). Si parte sempre da un esito di controllo:
                  // non trovato e inaccessibile valgono solo per questo intervento.
                  '<option value="non_trovato">❓ Non trovato sul posto</option>' +
                  '<option value="inaccessibile">🚫 Inaccessibile (non raggiungibile)</option>' +
                '</select></div>' +
              '<div class="f" style="margin:0"><label style="font-size:11px">Note intervento</label>' +
                // F22.9: dopo un «non trovato/inaccessibile» la nota era il motivo per il cliente: si riparte vuota
                '<input type="text" id="note-'+p.id+'" value="'+(presidioNonControllato(p.stato)?'':(esc(p.note)||''))+'" placeholder="Anomalie, ricambi..." style="font-size:13px"></div>' +
            '</div>' +
            '<div id="nonctrl-'+p.id+'" class="al2 w" style="display:none;font-size:12px;margin:8px 0 0"></div>' +
          '</div>' +
        '</div>';
      }).join('') +
    '</div>';
  }).join('');
  }).join('');
}

// F22.9 — Esito «non trovato» o «inaccessibile» (fuori dall'audit): il presidio
// non si segna controllato (date di prima), il testo delle note va nel buono del
// cliente. Solo un avviso: nessun obbligo nuovo.
function aggiornaEsitoNonControllato(pid) {
  var sel = ge('stato-'+pid), box = ge('nonctrl-'+pid), nota = ge('note-'+pid);
  if(!sel || !box) return;
  var non = presidioNonControllato(sel.value);
  box.style.display = non ? 'block' : 'none';
  box.innerHTML = non ? '⚠️ <b>' + esc(ESITI_PRESIDIO_NON_CONTROLLATO[sel.value]) + '</b>: il presidio NON risulta controllato (ultima verifica e prossima scadenza restano quelle di prima) e compare nel buono del cliente. ' +
    'Scrivi nelle note cosa leggerà il cliente (es. «Locale chiuso a chiave, nessuno con le chiavi») e fai una foto con 📷 nel passo Foto.' : '';
  if(nota) nota.placeholder = non ? 'Testo per il cliente: perché non è stato controllato' : 'Anomalie, ricambi...';
}

function togglePresidioDetail(el) {
  var pid = el.dataset ? el.dataset.pid : el;
  var detail = ge('detail-'+pid);
  if(detail) detail.style.display = el.checked ? 'block' : 'none';
  // Spuntato: si aprono i controlli con lo storico (js/55).
  if(el.checked && pid) assicuraControlliPresidio(pid, false);
}

function buildRiep(){const ce=ge('tc1'),cn=ce.options[ce.selectedIndex]?.text||'—';const te=ge('tc5'),tn=te.options[te.selectedIndex]?.text||'—';
  const done=document.querySelectorAll('.ci input:checked')
  .length,total=document.querySelectorAll('.ci input')
  .length;ge('triepilogo')
  .innerHTML=`<div style="display:flex;flex-direction:column;gap:8px;font-size:13px">
  <div style="display:flex;justify-content:space-between">
  <span style="color:var(--m)">Cliente</span><strong>${cn}</strong></div>
  <div style="display:flex;justify-content:space-between">
  <span style="color:var(--m)">Tecnico</span><strong>${tn}</strong></div>
  <div style="display:flex;justify-content:space-between">
  <span style="color:var(--m)">Data</span><strong>${fd(v('tc3'))}</strong></div>
  <div style="display:flex;justify-content:space-between">
  <span style="color:var(--m)">Tipo</span><strong>${tl(v('tc2'))}</strong>
  </div><div style="display:flex;justify-content:space-between">
  <span style="color:var(--m)">Check-list</span><strong>${done}/${total} completate</strong>
  </div><div style="display:flex;justify-content:space-between">
  <span style="color:var(--m)">Esito</span><strong>${v('tc13').replace(/_/g,' ')}</strong>
  </div>${v('tc14')==='true'?'<div><span class="bx berr">⚠ Intervento straordinario richiesto</span></div>':''}</div>`;
  // Con l'audit: riga "🔎 Audit presidi" (js/40).
  aggiungiAuditRiepilogo();
  // F22.4: presa visione della non conformità grave
  aggiornaPresaVisioneTecnico();}

// F2.1 — Avviso che resta a video finché l'utente non preme "Ho capito"
// (non si chiude cliccando fuori). corpoHtml deve essere già passato da esc().
function mostraAvvisoBloccante(titolo, corpoHtml){
  var id='m-avviso-bloccante';
  var el=ge(id);
  if(!el){
    el=document.createElement('div');el.className='mbg';el.id=id;
    el._mbgListener=function(){}; // niente chiusura al click fuori
    document.body.appendChild(el);
  }
  el.innerHTML='<div class="modal" style="max-width:440px">'+
    '<div class="mh" style="color:var(--r)">⚠ '+esc(titolo)+'</div>'+
    '<div style="font-size:14px">'+corpoHtml+'</div>'+
    '<div style="margin-top:16px;text-align:right"><button class="btn p" onclick="closeM(\'m-avviso-bloccante\')">Ho capito</button></div>'+
    '</div>';
  openM(id);
}

// F2.2 — Interventi "da riprogrammare": ordini tornati in coda "da
// pianificare" perché il tecnico ha segnato "Non ho potuto completare
// l'intervento". Non c'è uno stato nuovo nel database: l'ordine torna
// 'da_pianificare' (così code, KPI e calendari lo contano come da pianificare)
// e il motivo si legge dalla scheda di lavoro collegata (schede_lavoro con
// impossibilitato = true). Restituisce { odl_id: {motivo, data, n} } con il
// motivo più recente e quante volte non è stato completato.
async function caricaMotiviRiprogrammare(odlIds){
  var mappa = {};
  var ids = (odlIds || []).filter(Boolean);
  if(!ids.length) return mappa;
  // a blocchi di 100 per non allungare troppo l'indirizzo della richiesta
  var righe = [];
  for(var i = 0; i < ids.length; i += 100){
    var r = await db.from('schede_lavoro')
      .select('odl_id,motivo_impossibilitato,data_intervento,creato_il')
      .in('odl_id', ids.slice(i, i+100))
      .eq('impossibilitato', true)
      .is('eliminato_il', null);
    if(r.error){ console.warn('Motivi da riprogrammare non caricati:', r.error.message); return mappa; }
    righe = righe.concat(r.data || []);
  }
  righe.sort(function(a,b){ return String(b.creato_il||'').localeCompare(String(a.creato_il||'')); });
  righe.forEach(function(s){
    if(!mappa[s.odl_id]) mappa[s.odl_id] = {motivo: s.motivo_impossibilitato || '', data: s.data_intervento, n: 0};
    mappa[s.odl_id].n++;
  });
  return mappa;
}

// F2.2 — Le schede "non completate" (impossibilitato = true) non vanno alla
// segreteria né alla contabilità: le vedono solo chi pianifica (capo tecnico,
// titolare/informatico) e il tecnico. Usata da Documenti e Scheda cliente.
function vedeSchedeNonCompletate(){
  return ROLE === 'titolare' || ROLE === 'capo_tecnico' || ROLE === 'tecnico';
}

// Riquadro con il motivo, per chi pianifica (capo tecnico / Resp. Service).
function boxRiprogrammare(info){
  if(!info) return '';
  return '<div style="background:var(--rl,#fef2f2);border-left:3px solid var(--r);padding:8px 10px;border-radius:var(--rs);margin-top:6px;font-size:12px">' +
    '<strong style="color:var(--r)">↻ Da riprogrammare</strong>' +
    (info.n > 1 ? ' <span style="color:var(--m)">(non completato '+info.n+' volte)</span>' : '') +
    '<br><span style="color:var(--m)">Tentativo del '+esc(fd(info.data))+' — motivo del tecnico:</span> ' +
    esc(info.motivo || '—') +
    '</div>';
}

// F22.1 — Contatore degli interventi non completati per motivo (per il
// report del venerdì, F24.2, e già ora per titolare e capo tecnico):
// riprogrammati_conteggio di sql/357. Restituisce il testo "3 (Cliente
// assente 2, Meteo 1)" degli ultimi 7 giorni, '' se nessuno, null senza sql/357.
async function testoContatoreRiprogrammati(giorni) {
  if (!['titolare', 'capo_tecnico'].includes(ROLE) || !(await verificaRiprogrammareDisponibile())) return null;
  var al = dataLocaleISO();
  var dal = aggiungiGiorniISO(al, -((giorni || 7) - 1));
  const { data, error } = await db.rpc('riprogrammati_conteggio', { p_dal: dal, p_al: al });
  if (error) { console.warn('Contatore da riprogrammare:', error.message); return null; }
  var righe = data || [];
  var tot = righe.reduce(function(a, r){ return a + Number(r.interventi || 0); }, 0);
  if (!tot) return '';
  return tot + ' (' + righe.map(function(r){
    return (MOTIVI_RIPROGRAMMARE[r.motivo_codice] || 'motivo non indicato') + ' ' + r.interventi;
  }).join(', ') + ')';
}

// F22.1 — Uscite a vuoto degli interventi (solo titolare, con sql/357): il
// tecnico ha segnato "Cliente assente" e l'appuntamento era fissato dalla
// segreteria per quel giorno; la proposta la mette il database, il titolare
// decide (decidi_uscita_a_vuoto). Si apre da "Cosa tocca a me" (js/46).
async function apriUsciteAVuoto() {
  if (ROLE !== 'titolare') { toast('L\'addebito dell\'uscita a vuoto lo decide il titolare', 'err'); return; }
  if (!(await verificaRiprogrammareDisponibile())) { toast('Funzione non ancora attiva', 'err'); return; }
  openM('m-uscite-vuoto');
  await caricaUsciteAVuoto();
}

async function caricaUsciteAVuoto() {
  var lista = ge('usv-lista'), cont = ge('usv-contatore');
  if (!lista) return;
  lista.innerHTML = '<div style="color:var(--m);font-size:13px">Caricamento…</div>';
  var dal60 = aggiungiGiorniISO(dataLocaleISO(), -60);
  const [rDa, rDecise, contatore] = await Promise.all([
    db.from('schede_lavoro').select('id,numero,odl_id,cliente_id,data_intervento,motivo_impossibilitato,uscita_vuoto_appuntamento,clienti(ragione_sociale)')
      .eq('uscita_vuoto', 'da_decidere').is('eliminato_il', null).order('data_intervento', { ascending: true }).limit(100),
    db.from('schede_lavoro').select('id,numero,data_intervento,uscita_vuoto,uscita_vuoto_importo,uscita_vuoto_deciso_da_nome,clienti(ragione_sociale)')
      .in('uscita_vuoto', ['addebitare', 'non_addebitare']).is('eliminato_il', null).gte('data_intervento', dal60)
      .order('data_intervento', { ascending: false }).limit(20),
    testoContatoreRiprogrammati(7)
  ]);
  if (cont) cont.innerHTML = contatore ? '↻ Interventi non completati negli ultimi 7 giorni: <b>' + esc(contatore) + '</b>' : '';
  if (rDa.error) { lista.innerHTML = '<div class="al2 w">Non riesco a leggere le uscite a vuoto: ' + esc(rDa.error.message) + '</div>'; return; }
  var da = rDa.data || [];
  var html = da.length ? da.map(function(s) {
    return '<div class="card" style="margin-bottom:8px;padding:10px">' +
      '<div style="font-weight:700">' + esc((s.clienti && s.clienti.ragione_sociale) || '—') + (s.numero ? ' <span style="color:var(--m);font-weight:400">· scheda #' + esc(s.numero) + '</span>' : '') + '</div>' +
      '<div style="font-size:12px;color:var(--m)">Appuntamento del ' + esc(fd(s.uscita_vuoto_appuntamento || s.data_intervento)) + ' — ' + esc(s.motivo_impossibilitato || 'Cliente assente') + '</div>' +
      '<div class="g2" style="margin-top:6px"><div class="f" style="margin:0"><label>Importo (€)</label><input type="number" min="0" step="0.01" id="usv-imp-' + s.id + '"></div>' +
      '<div class="f" style="margin:0"><label>Nota</label><input type="text" maxlength="500" id="usv-nota-' + s.id + '"></div></div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
      '<button class="btn sm p" onclick="decidiUscitaAVuoto(\'' + s.id + '\',\'addebitare\')">💶 Addebita al cliente</button>' +
      '<button class="btn sm" onclick="decidiUscitaAVuoto(\'' + s.id + '\',\'non_addebitare\')">Non addebitare</button></div>' +
    '</div>';
  }).join('') : '<div style="font-size:13px;color:var(--m)">✅ Nessuna uscita a vuoto da decidere.</div>';
  var decise = rDecise.data || [];
  if (decise.length) {
    html += '<div style="font-size:12px;font-weight:700;color:var(--m);margin:12px 0 4px">Decise negli ultimi 60 giorni</div>' +
      decise.map(function(s) {
        return '<div style="font-size:12px;padding:4px 0;border-bottom:1px solid var(--bo)">' + esc(fd(s.data_intervento)) + ' · ' +
          esc((s.clienti && s.clienti.ragione_sociale) || '—') + ' — ' +
          (s.uscita_vuoto === 'addebitare' ? '<b>da addebitare ' + esc(euro(s.uscita_vuoto_importo)) + '</b>' : 'non addebitata') +
          (s.uscita_vuoto_deciso_da_nome ? ' <span style="color:var(--m)">(' + esc(s.uscita_vuoto_deciso_da_nome) + ')</span>' : '') + '</div>';
      }).join('');
  }
  lista.innerHTML = html;
  // F22.12 (js/182, sql/367): importo della visita proposto e annullamenti con meno di 24 ore
  if (typeof dopoListaUsciteAVuoto === 'function') await dopoListaUsciteAVuoto(da).catch(function(e) { console.warn('Casi dell\'uscita:', e); });
}

async function decidiUscitaAVuoto(schedaId, decisione) {
  var imp = ge('usv-imp-' + schedaId), nota = ge('usv-nota-' + schedaId);
  var importo = imp && imp.value !== '' ? Number(imp.value) : null;
  if (decisione === 'addebitare' && !(importo > 0)) { toast('Indica l\'importo da addebitare', 'err'); if (imp) imp.focus(); return; }
  const { error } = await db.rpc('decidi_uscita_a_vuoto', { p_scheda_id: schedaId, p_decisione: decisione, p_importo: decisione === 'addebitare' ? importo : null, p_nota: nota ? (nota.value || null) : null });
  if (error) { toast('Non salvato: ' + error.message, 'err'); return; }
  toast(decisione === 'addebitare' ? 'Uscita a vuoto da addebitare: ' + euro(importo) : 'Uscita a vuoto non addebitata', 'ok');
  await caricaUsciteAVuoto();
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}

// "Salva e chiudi intervento" (riordino del 18/11, passo 7b): prima si
// raccolgono le schede dello storico (js/55), poi si salva l'intervento con
// l'audit (js/40) o come sempre (salvaInterventoNormale), infine si scrivono
// le schede nello storico (js/55).
async function salvaInt(){
  // F22.4: testo della non conformità grave e conferma se manca la firma
  // (prima dell'audit, così annullando non si salva niente)
  if(!controlloNcGravePrimaDiSalvare()) return;
  // F22.12 (js/182): casi dell'uscita (attesa, secondo tecnico, spesa, ritorno, ricambi): solo conferme
  if(typeof controlloCasiUscitaPrimaDiSalvare === 'function' && !controlloCasiUscitaPrimaDiSalvare()) return;
  // F22.13 (js/183): quattro tocchi partenza, arrivo, fine, rientro: solo una conferma se mancano
  if(typeof controlloTempiUscitaPrimaDiSalvare === 'function' && !controlloTempiUscitaPrimaDiSalvare()) return;
  const raccolta = raccogliStoricoDaSalvare();
  const r = auditAttivoSuScheda() && !schedaImpossibilitata() ? await salvaInterventoConAudit() : await salvaInterventoNormale();
  await dopoSalvataggioStoricoIntervento(raccolta);
  return r;
}

async function salvaInterventoNormale(){
  // Il tecnico può intestare l'intervento anche a un collega tecnico o capo
  // tecnico (decisione di Erika del 23/10, da confermare da Toli in F1.4;
  // policy sql/09 ordini_lavoro_inserimento). Se non sceglie nessuno, è lui.
  const cid=v('tc1'),tid=(v('tc5')||(ROLE==='tecnico'?ME.id:'')),di=v('tc3');if(!cid||!di){toast('Dati mancanti','err');return;}
  var impossibilitato = ge('tc-impossibilitato') && ge('tc-impossibilitato').checked;
  var errMotivo = impossibilitato ? erroreMotivoImpossibilitato() : '';
  if(errMotivo){toast(errMotivo,'err');return;}
  var motivoImp = impossibilitato ? testoMotivoImpossibilitato() : null;
  var motivoCodice = impossibilitato ? v('tc-imp-codice') : null;
  const btn=ge('savebtn');btn.disabled=true;btn.textContent='Salvataggio...';
  // F22.1: il codice del motivo solo se c'è sql/357 (colonna motivo_codice); dopo aver spento il bottone (niente doppio salvataggio)
  var conCodice = impossibilitato && await verificaRiprogrammareDisponibile();
  var relazioneDettaglio = v('tc-relaz-lavori') || null;
  var relazioneRacc = v('tc-relaz-racc') || null;
  const chkDone=[];document.querySelectorAll('.ci input:checked').forEach(cb=>{chkDone.push(cb.nextElementSibling.textContent);});
  const chkTxt=chkDone.length?'CHECK-LIST:\n'+chkDone.map(t=>'✓ '+t).join('\n'):null;
  const sedeId=v('tc1-sede')||null;
  const riattivaBtn=function(){btn.disabled=false;btn.textContent='Salva e chiudi intervento ✓';};
  // F2.1 — Se è stato scelto un intervento assegnato (tendina "Intervento
  // assegnato"), si chiude QUELLO: niente ordine nuovo, niente doppioni nel
  // calendario. Il ciclo del Piano mensile collegato passa a "eseguito".
  // Senza intervento scelto (intervento estemporaneo) si crea un ordine nuovo
  // già completato, come prima.
  const odlSelId=v('tc-odl')||null;
  let odl=null, odlPrima=null;
  if(odlSelId){
    const rPrima=await db.from('ordini_lavoro').select('id,cliente_id,tipo,tecnico_id,data_pianificata,stato,sede_id,note_per_tecnico').eq('id',odlSelId).maybeSingle();
    odlPrima=rPrima.data;
    if(rPrima.error||!odlPrima){toast('Non trovo l\'intervento selezionato: ricarica la pagina e riprova.','err');riattivaBtn();return;}
    if(odlPrima.stato==='completato'){toast('Questo intervento risulta già chiuso: ricarica la pagina.','err');riattivaBtn();return;}
    if(odlPrima.cliente_id!==cid){toast('Il cliente non corrisponde all\'intervento selezionato: rimetti il cliente dell\'intervento oppure togli la scelta in "Intervento assegnato".','err');riattivaBtn();return;}
    // Il tecnico non può passare a un collega un intervento assegnato a lui
    // (policy ordini_lavoro: modifica solo dei propri): lo riassegna il capo tecnico.
    if(ROLE==='tecnico' && tid && tid!==odlPrima.tecnico_id){toast('Questo intervento è assegnato a te: per intestarlo a un collega chiedi al capo tecnico di riassegnarlo.','err');riattivaBtn();return;}
    // F2.2 — Se il tecnico non è riuscito a svolgerlo, l'intervento NON
    // diventa "completato": torna in coda "da pianificare" senza data, così il
    // capo tecnico lo ripianifica (lista "Da pianificare", Piano mensile). Il
    // tecnico resta quello di prima (le regole del database non gli permettono
    // di togliersi dall'intervento); il motivo sta nella scheda salvata qui
    // sotto (impossibilitato / motivo_impossibilitato).
    const agg={tipo:v('tc2')||odlPrima.tipo,tecnico_id:tid||odlPrima.tecnico_id||null,data_pianificata:di,sede_id:sedeId||odlPrima.sede_id||null};
    if(impossibilitato){
      agg.stato='da_pianificare';
      agg.data_pianificata=null;
      agg.in_ritardo_il=null;
    } else agg.stato='completato';
    if(v('tc6')) agg.note_per_tecnico=v('tc6');
    // Il filtro sullo stato evita di chiudere due volte lo stesso intervento
    // (es. salvato da due telefoni): se nel frattempo è stato chiuso non torna nulla.
    let qUpd=db.from('ordini_lavoro').update(agg).eq('id',odlSelId);
    qUpd=odlPrima.stato?qUpd.eq('stato',odlPrima.stato):qUpd.is('stato',null);
    const rUpd=await qUpd.select().maybeSingle();
    if(rUpd.error){toast(rUpd.error.code==='42501'?'Non hai i permessi per chiudere questo intervento.':'Errore intervento: '+rUpd.error.message,'err');riattivaBtn();return;}
    if(!rUpd.data){toast('Non è stato possibile chiudere l\'intervento (già chiuso o non assegnato a te): ricarica la pagina.','err');riattivaBtn();return;}
    odl=rUpd.data;
  } else {
    // F2.2 — Intervento estemporaneo non completato: nasce già in coda "da
    // pianificare" (senza data) invece che "completato", per non contarlo
    // tra gli interventi fatti e farlo ripianificare al capo tecnico.
    const rIns=await db.from('ordini_lavoro').insert({cliente_id:cid,tipo:v('tc2'),tecnico_id:tid||null,data_pianificata:impossibilitato?null:di,stato:impossibilitato?'da_pianificare':'completato',note_per_tecnico:v('tc6')||null,sede_id:sedeId}).select().single();
    if(rIns.error){toast(rIns.error.code==='42501'?'Non hai i permessi per registrare questo intervento: scegli come tecnico te stesso o un collega tecnico.':'Errore intervento: '+rIns.error.message,'err');riattivaBtn();return;}
    odl=rIns.data;
  }
  const straord=v('tc14')==='true';
  const rigaScheda={odl_id:odl.id,tecnico_id:tid||odl.tecnico_id||ME.id,cliente_id:cid,data_intervento:di,ora_inizio:v('tc4')||null,ora_fine:v('tc17')||null,lavori_eseguiti:chkTxt?chkTxt+'\n\n'+(v('tc10')||''):v('tc10')||null,anomalie_rilevate:v('tc12')||null,
      esito: impossibilitato ? 'non_completato' : v('tc13'),
      note_interne: relazioneDettaglio ? '[RELAZIONE TECNICA]\n'+relazioneDettaglio+(relazioneRacc?'\n\nRACCOMANDAZIONI: '+relazioneRacc:'') : null,
      impossibilitato: impossibilitato || false,
      motivo_impossibilitato: motivoImp,intervento_straordinario_richiesto:straord,urgenza_straordinario:straord?v('tc15'):null,descrizione_intervento_necessario:straord?v('tc16'):null,nome_firmatario:v('tc18')||null,
      // F2.2 (decisione di Erika del 23/10, da confermare da Toli in F1.4) —
      // la scheda di un intervento NON completato non va alla segreteria: resta
      // 'bozza' (stato già previsto dal database) e quindi fuori da "Da
      // approvare", fatturazione e contatori. La vedono capo tecnico e titolare
      // come motivo da riprogrammare (caricaMotiviRiprogrammare).
      stato: impossibilitato ? 'bozza' : 'firmata'};
  // F22.1: con il codice il database propone al titolare l'uscita a vuoto
  // (cliente assente con appuntamento fissato per quel giorno).
  if(conCodice) rigaScheda.motivo_codice = motivoCodice;
  // F22.4: non conformità grave (solo con sql/360: la spunta c'è solo allora)
  const conNcGrave = ncGraveSceltaTecnico();
  if(conNcGrave) Object.assign(rigaScheda, campiNcGraveScheda());
  // F22.12 (js/182, solo con sql/367): attesa, secondo tecnico, spesa di accesso, ritorno, ricambi
  if(typeof campiCasiUscitaScheda === 'function') Object.assign(rigaScheda, campiCasiUscitaScheda(impossibilitato));
  // F22.13 (js/183, solo con sql/368): orari dei quattro tocchi e presidi controllati per tipo
  if(typeof campiTempiUscitaScheda === 'function') Object.assign(rigaScheda, campiTempiUscitaScheda(impossibilitato));
  // F22.14 (js/42, solo con sql/369): estintori da revisionare con la proposta e la scelta del cliente
  if(typeof campiRevisioniScheda === 'function') Object.assign(rigaScheda, campiRevisioniScheda(impossibilitato));
  const {data:schedaData,error:e2}=await db.from('schede_lavoro').insert(rigaScheda).select().single();
  var scheda = schedaData || {};
  if(e2){
    // Scheda non salvata: l'intervento scelto torna com'era (resta da eseguire)
    if(odlPrima){
      const rRip=await db.from('ordini_lavoro').update({stato:odlPrima.stato,tipo:odlPrima.tipo,tecnico_id:odlPrima.tecnico_id,data_pianificata:odlPrima.data_pianificata,sede_id:odlPrima.sede_id,note_per_tecnico:odlPrima.note_per_tecnico}).eq('id',odlPrima.id).select('id');
      if(rRip.error||!rRip.data||!rRip.data.length){
        // Ripristino fallito: l'intervento risulta chiuso senza scheda. Avviso
        // persistente (finestra da chiudere a mano), non un toast che sparisce.
        const ceR=ge('tc1'),cliR=(ceR&&ceR.options[ceR.selectedIndex])?ceR.options[ceR.selectedIndex].text:'—';
        const msgR=impossibilitato
          ?'La scheda non è stata salvata e l\'intervento è rimasto in coda "da pianificare" senza il motivo: avvisa il capo tecnico.'
          :'La scheda non è stata salvata e l\'intervento è rimasto segnato come completato: avvisa il capo tecnico.';
        console.error('F2.1 ripristino intervento fallito',odlPrima.id,rRip.error);
        mostraAvvisoBloccante('Intervento da sistemare',
          '<p style="margin:0 0 10px">'+esc(msgR)+'</p>'+
          '<p style="margin:0 0 6px"><strong>Cliente:</strong> '+esc(cliR)+'</p>'+
          '<p style="margin:0 0 6px"><strong>Data pianificata:</strong> '+esc(fd(odlPrima.data_pianificata))+'</p>'+
          '<p style="margin:0 0 6px"><strong>Data esecuzione indicata:</strong> '+esc(fd(di))+'</p>'+
          '<p style="margin:10px 0 0;color:var(--m);font-size:12px">Errore scheda: '+esc(e2.message)+(rRip.error?' — errore ripristino: '+esc(rRip.error.message):'')+'</p>');
        toast(msgR,'err');riattivaBtn();return;
      }
    }
    toast('Errore scheda: '+e2.message+'. L\'intervento è rimasto aperto: riprova.','err');riattivaBtn();return;
  }
  // Ciclo del Piano mensile collegato -> eseguito. Lo fa anche il trigger
  // sql/17 (necessario per il tecnico, che non può modificare i cicli);
  // qui è un tentativo in più per i ruoli che pianificano: un errore non blocca.
  if(odlPrima && !impossibilitato){
    const rCic=await db.from('cicli_pianificati').update({stato:'eseguito'}).eq('odl_id',odl.id).eq('stato','pianificato');
    if(rCic.error) console.warn('Ciclo pianificato non aggiornato dal sito (ci pensa il trigger sql/17):',rCic.error.message);
  }
  // Aggiorna presidi selezionati con stato e note specifici
  const pch=document.querySelectorAll('#pcl input[type=checkbox]:checked');
  for(const cb of pch){
    const pid=cb.id.replace('upd-','');
    const mesi=parseInt(cb.dataset.mesi)||12;
    const d=new Date(di+'T00:00:00');d.setMonth(d.getMonth()+mesi);
    var nuovoStato = ge('stato-'+pid) ? ge('stato-'+pid).value : 'ok';
    var noteP = ge('note-'+pid) ? ge('note-'+pid).value.trim() : null;
    // F22.9: non trovato o inaccessibile = non controllato: solo esito e testo, le date restano
    if(presidioNonControllato(nuovoStato)){
      await db.from('impianti').update({stato:nuovoStato,note:noteP||null}).eq('id',pid);
      continue;
    }
    await db.from('impianti').update({
      data_ultimo_controllo:di,
      data_prossimo_controllo:dataLocaleISO(d),
      stato: nuovoStato,
      note: noteP || null
    }).eq('id',pid);
  }
  btn.disabled=false;btn.textContent='Salva e chiudi intervento ✓';
  // Upload foto se presenti
  if(_fotoTecnico.length > 0) {
    toast('⏳ Caricamento foto...','ok');
    await uploadFotoIntervento(odl.id, scheda.id || odl.id);
  }
  toast(impossibilitato?'✅ Scheda salvata. L\'intervento torna in coda "da pianificare" con il tuo motivo: lo ripianifica il capo tecnico.':'✅ Intervento salvato! Scheda inviata in segreteria.','ok');
  _tcPrecaricatoDaOdl = false;
  var infoOdl = ge('tec-odl-info'); if(infoOdl){infoOdl.style.display='none';infoOdl.innerHTML='';}
  ['tc-odl','tc1','tc5','tc6','tc10','tc12','tc16','tc17','tc18','tc-relaz-lavori','tc-relaz-racc','tc-imp-motivo','tc-imp-codice'].forEach(id=>{const el=ge(id);if(el)el.value='';});
  var impCb = ge('tc-impossibilitato'); if(impCb){impCb.checked=false; toggleImpossibilitato(); aggiornaMotivoImpossibilitato();}
  var relBox = ge('tc-relazione-box'); if(relBox) relBox.style.display='none';
  azzeraNcGraveTecnico();
  if(typeof azzeraCasiUscitaTecnico === 'function') azzeraCasiUscitaTecnico();
  if(typeof dopoSalvataggioTempiUscita === 'function') dopoSalvataggioTempiUscita();
  if(typeof azzeraRevisioniTecnico === 'function') azzeraRevisioniTecnico();
  tnav(0);gotoPage('dashboard');document.querySelectorAll('.nb')[0]?.classList.add('on');document.querySelectorAll('.nb').forEach((t,i)=>{if(i>0)t.classList.remove('on');});

  ripristinaPosizionePagina();
  // F22.4: finestra della non conformità grave (modulo PDF, email)
  if(conNcGrave) dopoSalvataggioNcGrave(scheda);
}

// ── SAVE ──────────────────────────────────────────────────────
// B4 — Imposta la modalità del modal m-odl. Modi: 'create' | 'edit' | 'assign' | 'tecnico-self'.
// Aggiorna classe CSS, titolo, label CTA, e popola summary se necessario.
function setModalMode(mode){
  var m = document.querySelector('#m-odl .modal');
  if(!m) return;
  m.classList.remove('mode-create','mode-edit','mode-assign','mode-tecnico-self');
  m.classList.add('mode-' + mode);
  // F2.2 — il riquadro "da riprogrammare" vale solo per l'intervento aperto
  // da openEditOdl: per un intervento nuovo si svuota.
  if(mode === 'create' || mode === 'tecnico-self'){
    var boxRip = ge('mo-riprogrammare'); if(boxRip){ boxRip.style.display='none'; boxRip.innerHTML=''; }
    window._moStatoOrig = null;
  }
  var btn = ge('mo-btn-save');
  var title = ge('modal-odl-title');
  if(mode === 'assign'){
    if(title) title.firstChild.nodeValue = 'Assegna intervento ';
    if(btn) btn.textContent = '✅ Assegna';
    // Popola summary con i valori attuali dei campi
    populateAssignSummary();
  } else if(mode === 'edit'){
    if(btn) btn.textContent = 'Salva modifiche';
  } else if(mode === 'tecnico-self'){
    if(title) title.firstChild.nodeValue = 'Schedula intervento personale ';
    if(btn) btn.textContent = '📅 Aggiungi al mio calendario';
  } else {
    // create
    if(title) title.firstChild.nodeValue = 'Nuovo intervento ';
    if(btn) btn.textContent = 'Crea intervento';
  }
}

function populateAssignSummary(){
  var el = ge('mo-summary-content');
  if(!el) return;
  var cliSel = ge('mo1');
  var cliText = cliSel ? (cliSel.options[cliSel.selectedIndex]?.text || '—') : '—';
  var sedeSel = ge('mo-sede');
  var sedeText = sedeSel ? (sedeSel.options[sedeSel.selectedIndex]?.text || '—') : '—';
  var tipoSel = ge('mo2');
  var tipoText = tipoSel ? (tipoSel.options[tipoSel.selectedIndex]?.text || '—') : '—';
  var note = v('mo6');
  var materiali = v('mo-materiali');
  var html = '';
  html += '<div style="margin-bottom:6px"><strong>'+esc(cliText)+'</strong></div>';
  if(sedeText && sedeText !== 'Sede principale / da definire') html += '<div style="font-size:12px;color:var(--m);margin-bottom:4px">📍 '+esc(sedeText)+'</div>';
  html += '<div style="font-size:12px;color:var(--m);margin-bottom:6px">🔧 '+esc(tipoText)+'</div>';
  if(materiali) html += '<div style="font-size:12px;color:var(--g);margin-top:8px;padding:6px 8px;background:var(--gl);border-radius:6px"><strong>📦 Materiali:</strong> '+esc(materiali)+'</div>';
  if(note) html += '<div style="font-size:12px;color:var(--m);margin-top:6px"><em>📝 '+esc(note)+'</em></div>';
  el.innerHTML = html;
}

async function saveOdl(){
  const cid=v('mo1'),tipo=v('mo2'),data=v('mo3');
  if(!cid||!tipo||!data){toast('Compila cliente, tipo e data','err');return;}
  const sede=v('mo-sede');
  const editId = ge('mcli-odl-id') ? ge('mcli-odl-id').value : '';
  const soprId = ge('mo-sopr-id') ? ge('mo-sopr-id').value : '';
  const payload={cliente_id:cid,tipo,data_pianificata:data,fascia_oraria:v('mo4')||null,tecnico_id:v('mo5')||null,note_per_tecnico:v('mo6')||null,sede_id:sede||null,materiali_da_portare:v('mo-materiali')||null,note_capo_tecnico:v('mo-note-cap')||null};
  let error, newOdlId = null;
  if(editId) {
    // F2.2 — Chi pianifica (capo tecnico, titolare/informatico, segreteria) e
    // assegna tecnico + data a un intervento "da pianificare" (anche da
    // riprogrammare) lo rende "pianificato", come fa il trascinamento nel
    // calendario (ctDrop); prima restava "da pianificare". Policy ordini_lavoro
    // (produzione odl_update e sql/09): modifica permessa a questi ruoli.
    var puoPianificare = ROLE === 'capo_tecnico' || ROLE === 'titolare' || ROLE === 'segreteria';
    if(puoPianificare && window._moStatoOrig === 'da_pianificare' && payload.tecnico_id && payload.data_pianificata) payload.stato = 'pianificato';
    const r = await db.from('ordini_lavoro').update(payload).eq('id',editId);
    error = r.error;
  } else {
    // Tecnico che schedula sé stesso: forza tecnico_id=ME e stato=pianificato
    if(ROLE === 'tecnico'){
      payload.tecnico_id = ME.id;
      payload.stato = 'pianificato';
    } else {
      payload.stato = (ROLE === 'capo_tecnico') ? 'pianificato' : 'da_pianificare';
    }
    const r = await db.from('ordini_lavoro').insert(payload).select().single();
    error = r.error;
    if(!error && r.data) newOdlId = r.data.id;
  }
  if(error){toast('Errore: '+error.message,'err');return;}
  // Se l'OdL nasce da un sopralluogo accettato, aggiorna sopralluoghi.odl_creato_id
  if(newOdlId && soprId){
    await db.from('sopralluoghi').update({odl_creato_id:newOdlId}).eq('id', soprId);
  }
  if(ge('mcli-odl-id')) ge('mcli-odl-id').value='';
  if(ge('mo-sopr-id')) ge('mo-sopr-id').value='';
  if(ge('modal-odl-title')) ge('modal-odl-title').textContent='Nuovo intervento';
  closeM('m-odl');
  toast(editId?'Intervento aggiornato ✓':'Intervento creato ✓','ok');
  await loadCS();loadDash();
  if(ge('pg-interventi')&&ge('pg-interventi').classList.contains('on'))loadOdl();
  if(ge('pg-calendario')&&ge('pg-calendario').classList.contains('on'))loadCalendario();
  if(ge('pg-calendario-tec')&&ge('pg-calendario-tec').classList.contains('on'))loadCalendarioTecnico();
  if(ge('pg-trattative')&&ge('pg-trattative').classList.contains('on'))loadSopralluoghiList();
}

// Apre m-odl vuoto (usato dal bottone rappresentante "+ Pianifica intervento")
async function openNuovoOdlVuoto(){
  await loadCS(); await loadUS();
  // Reset
  ['mo1','mo-sede','mo2','mo3','mo4','mo5','mo6','mo-materiali','mo-note-cap'].forEach(function(id){
    var el = ge(id); if(el) el.value = id==='mo2'?'ordinario_chiamata':(id==='mo4'?'mattina':'');
  });
  if(ge('mcli-odl-id')) ge('mcli-odl-id').value='';
  if(ge('mo-sopr-id')) ge('mo-sopr-id').value='';
  var pp = ge('mo-presidi-preview'); if(pp) pp.innerHTML='<div style="color:var(--m);font-size:12px;padding:4px">Seleziona prima un cliente.</div>';
  setModalMode('create');
  if(ge('modal-odl-title')) ge('modal-odl-title').firstChild && (ge('modal-odl-title').firstChild.nodeValue='Nuovo intervento (da pianificare) ');
  openM('m-odl');
}

// Apre m-odl in modalità "create" pulito (usato dai bottoni "+ Pianifica intervento").
async function apriNuovoIntervento(){
  ricordaPosizionePagina();
  await loadCS(); await loadUS();
  if(ge('mcli-odl-id')) ge('mcli-odl-id').value='';
  if(ge('mo-sopr-id')) ge('mo-sopr-id').value='';
  ['mo1','mo-sede','mo3','mo5','mo6','mo-materiali','mo-note-cap'].forEach(function(id){
    var el = ge(id); if(el) el.value = '';
  });
  var t = ge('mo2'); if(t) t.value = 'ordinario_programmato';
  var f = ge('mo4'); if(f) f.value = 'mattina';
  var pp = ge('mo-presidi-preview'); if(pp) pp.innerHTML='<div style="color:var(--m);font-size:12px;padding:4px">Seleziona prima un cliente.</div>';
  setModalMode('create');
  if(ge('modal-odl-title') && ge('modal-odl-title').firstChild){
    ge('modal-odl-title').firstChild.nodeValue = 'Nuovo intervento ';
  }
  openM('m-odl');
}

// Apre m-odl in modalità "tecnico-self": il tecnico schedula un proprio intervento.
// Sostituisce il vecchio m-schedula-tec (B5).
async function apriSchedulazionePersonale(){
  ricordaPosizionePagina();
  await loadCS(); // CLIS popolato
  // Reset
  ['mo1','mo-sede','mo3','mo4','mo6','mo-materiali','mo-note-cap'].forEach(function(id){
    var el = ge(id); if(el) el.value = '';
  });
  // Tipo default "su chiamata", data oggi, fascia mattina
  var t = ge('mo2'); if(t) t.value = 'ordinario_chiamata';
  var d = ge('mo3'); if(d) d.value = new Date().toISOString().split('T')[0];
  var f = ge('mo4'); if(f) f.value = 'mattina';
  // Popola dropdown clienti
  var cliSel = ge('mo1');
  if(cliSel){
    cliSel.innerHTML = '<option value="">Seleziona cliente...</option>' +
      (CLIS||[]).map(function(c){ return '<option value="'+c.id+'">'+esc(c.ragione_sociale)+'</option>'; }).join('');
  }
  // Reset altri stati modal
  if(ge('mcli-odl-id')) ge('mcli-odl-id').value='';
  if(ge('mo-sopr-id')) ge('mo-sopr-id').value='';
  var pp = ge('mo-presidi-preview'); if(pp) pp.innerHTML='<div style="color:var(--m);font-size:12px;padding:4px">Seleziona prima un cliente.</div>';
  setModalMode('tecnico-self');
  openM('m-odl');
}

// Apre m-odl pre-compilato da un sopralluogo accettato
async function accettaSopralluogo(soprId){
  var r = await db.from('sopralluoghi').select('*').eq('id', soprId).single();
  if(r.error){ toast('Errore caricamento sopralluogo: '+r.error.message,'err'); return; }
  var s = r.data;
  if(!s.cliente_id){ toast('Sopralluogo senza cliente associato: crea prima il cliente.','err'); return; }
  await loadCS(); await loadUS();
  // Reset poi precompila
  ['mo3','mo4','mo5','mo6','mo-note-cap'].forEach(function(id){ var el=ge(id); if(el) el.value=''; });
  ge('mo1').value = s.cliente_id;
  await loadSediForOdl();
  ge('mo2').value = (s.urgenza==='urgente'||s.urgenza==='entro_30gg') ? 'ordinario_chiamata' : 'straordinario';
  // Componi una bozza materiali dal contenuto del sopralluogo
  var materiali = [];
  if(s.estintori_n) materiali.push(s.estintori_n+' estintori — '+(s.estintori_tipo||'tipo da definire'));
  if(s.idranti_n) materiali.push(s.idranti_n+' idranti');
  if(s.porte_rei_n) materiali.push(s.porte_rei_n+' porte REI');
  if(s.luci_emergenza_n) materiali.push(s.luci_emergenza_n+' luci emergenza');
  if(s.richiesta_cliente) materiali.push('— RICHIESTA CLIENTE —\n'+s.richiesta_cliente);
  if(s.anomalie_rilevate) materiali.push('— ANOMALIE RILEVATE —\n'+s.anomalie_rilevate);
  ge('mo-materiali').value = materiali.join('\n');
  ge('mo-note-cap').value = s.note_commerciali || '';
  ge('mo6').value = 'Da sopralluogo del ' + (s.creato_il ? new Date(s.creato_il).toLocaleDateString('it-IT') : '—');
  ge('mo-sopr-id').value = soprId;
  if(ge('mcli-odl-id')) ge('mcli-odl-id').value='';
  await calcolaPresidiSede(s.cliente_id, null, 'mo-presidi-preview');
  setModalMode('create');
  if(ge('modal-odl-title') && ge('modal-odl-title').firstChild){
    ge('modal-odl-title').firstChild.nodeValue = 'Accettazione sopralluogo → nuovo intervento ';
  }
  openM('m-odl');
}
async function saveImp(){
  // Senza dati caricati i campi sono vuoti: salvare azzererebbe i dati aziendali (F3.2).
  if(typeof IMPOSTAZIONI==='undefined'||!IMPOSTAZIONI){toast('Dati aziendali non caricati, ricarica la pagina','err');return;}
  const {error}=await db.from('impostazioni').update({ragione_sociale:v('si1')||null,indirizzo:v('si2')||null,cap:v('si3')||null,citta:v('si4')||null,piva:v('si5')||null,telefono:v('si6')||null,email:v('si7')||null}).eq('id',1);if(error){toast('Errore: '+error.message,'err');return;}toast('Dati aziendali salvati ✓','ok');loadImp();}

async function saveUser(){
  const nome=v('mu1').trim(),cognome=v('mu2').trim(),email=v('mu3').trim(),pwd=v('mu4'),ruolo=v('mu6');
  if(!nome||!cognome||!email||!pwd||!ruolo){toast('Compila tutti i campi','err');return;}
  if(pwd.length<6){toast('Password min 6 caratteri','err');return;}
  // Client temporaneo: il signUp avrebbe cambiato la sessione attiva al nuovo utente,
  // facendo fallire l'INSERT su utenti (policy: solo titolare). Così la sessione
  // del titolare resta sul client principale `db`.
  const dbTmp = supabase.createClient(SU, SK, {auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error} = await dbTmp.auth.signUp({email,password:pwd});
  if(error){toast('Errore: '+error.message,'err');return;}
  if(data.user){
    const r = await db.from('utenti').insert({id:data.user.id,nome,cognome,email,ruolo,attivo:true});
    if(r.error){toast('Errore inserimento utente: '+r.error.message,'err');return;}
    // Conferma email automaticamente
    await db.rpc('confirm_user_email',{user_email:email}).catch(()=>{});
  }
  closeM('m-user');toast(`${nome} ${cognome} (${ruolo}) creato ✓`,'ok');
  ['mu1','mu2','mu3','mu4'].forEach(id=>{const el=ge(id);if(el)el.value='';});
  loadTeam();loadUS();
}



// ── F22.4 — NON CONFORMITÀ GRAVE (sql/360) ────────────────────────────────
// Il tecnico segna sulla scheda una non conformità grave (porta REI che non
// chiude, idrante senza pressione, centrale in guasto): il database manda
// subito un avviso urgente al capo tecnico e al rappresentante del cliente
// con la proposta di intervento. Il responsabile dell'attività prende
// visione del modulo (PDF di js/04) firmando sul telefono o per email; senza
// presa visione la scheda si salva lo stesso (nessun blocco) ma la non
// conformità resta aperta e dal giorno dopo lo sa la segreteria.
// Senza sql/360 nessun riquadro: tutto come prima.
const NCG = { attiva: null, firma: null, firmaPer: '', segni: 0, giornoDopoFatto: false, scheda: null };
const NC_GRAVE_ESEMPI = ['Porta REI che non chiude', 'Idrante senza pressione', 'Centrale di rivelazione in guasto',
  'Estintore scarico o mancante', 'Uscita di emergenza bloccata', 'Impianto sprinkler fuori servizio'];
const COLONNE_NC_GRAVE = 'id,numero,data_intervento,cliente_id,tecnico_id,odl_id,esito,stato,creato_il,nc_grave,nc_grave_testo,' +
  'nc_grave_proposta,nc_grave_responsabile,nc_grave_email,nc_grave_email_inviata_il,nc_grave_presa_visione,nc_grave_presa_visione_il,' +
  'nc_grave_presa_visione_nome,nc_grave_presa_visione_da_nome,nc_grave_avviso_segreteria_il';
const EMAIL_NC_VALIDA = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

async function verificaNcGraveDisponibile() {
  if (NCG.attiva !== null) return NCG.attiva;
  try {
    const { data, error } = await db.rpc('nc_grave_attiva');
    if (!error) NCG.attiva = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883' || /nc_grave_attiva/.test(error.message || '')) NCG.attiva = false;
    else return false;
  } catch (e) { return false; }
  return NCG.attiva;
}

// Ruoli che registrano la presa visione (gli stessi di registra_presa_visione_nc)
function puoRegistrareNcGrave() {
  return ['titolare', 'capo_tecnico', 'segreteria', 'tecnico', 'rappresentante'].includes(ROLE);
}

// ── Scheda del tecnico ──
async function mostraNcGraveTecnico() {
  const card = ge('tc-nc-card');
  if (!card) return;
  const attiva = await verificaNcGraveDisponibile();
  card.style.display = attiva ? 'block' : 'none';
  const esempi = ge('tc-nc-esempi');
  if (attiva && esempi && !esempi.innerHTML) {
    esempi.innerHTML = NC_GRAVE_ESEMPI.map(function(t, i) {
      return '<button type="button" class="btn sm" onclick="aggiungiEsempioNcGrave(' + i + ')">' + esc(t) + '</button>';
    }).join('');
  }
}

function toggleNcGrave() {
  const cb = ge('tc-nc-grave'), box = ge('tc-nc-box');
  if (box) box.style.display = cb && cb.checked ? 'block' : 'none';
  if (cb && cb.checked && v('tc13') === 'conforme') ge('tc13').value = 'non_conforme_urgente';
}

function aggiungiEsempioNcGrave(i) {
  const t = ge('tc-nc-testo');
  if (!t || !NC_GRAVE_ESEMPI[i]) return;
  t.value = t.value.trim() ? t.value.trim() + '; ' + NC_GRAVE_ESEMPI[i] : NC_GRAVE_ESEMPI[i] + ': ';
  t.focus();
}

function ncGraveSceltaTecnico() {
  const cb = ge('tc-nc-grave');
  return NCG.attiva === true && !!cb && cb.checked;
}

function erroreNcGraveTecnico() {
  if (!ncGraveSceltaTecnico()) return '';
  if ((v('tc-nc-testo') || '').trim().length < 5) return 'Non conformità grave: scrivi cosa hai trovato';
  const email = (v('tc-nc-email') || '').trim();
  if (email && !EMAIL_NC_VALIDA.test(email)) return 'Non conformità grave: l\'email del responsabile non è valida';
  return '';
}

// Passo Chiusura (buildRiep): riquadro della presa visione
async function aggiornaPresaVisioneTecnico() {
  const box = ge('tc-nc-presa');
  if (!box) return;
  const scelta = ncGraveSceltaTecnico();
  box.style.display = scelta ? 'block' : 'none';
  if (!scelta) return;
  aggiornaStatoFirmaTecnico();
  // responsabile ed email proposti dal referente del cliente
  const cid = v('tc1');
  if (cid && (!v('tc-nc-resp') || !v('tc-nc-email'))) {
    const { data } = await db.from('clienti').select('referente_nome,referente_email').eq('id', cid).maybeSingle();
    if (data) {
      if (!v('tc-nc-resp') && (data.referente_nome || v('tc18'))) ge('tc-nc-resp').value = data.referente_nome || v('tc18');
      if (!v('tc-nc-email') && data.referente_email) ge('tc-nc-email').value = data.referente_email;
    }
  }
}

function aggiornaStatoFirmaTecnico() {
  const el = ge('tc-nc-firma-stato');
  if (!el) return;
  el.innerHTML = NCG.firma
    ? '<span style="color:var(--g);font-weight:600">✅ Firmato da ' + esc(NCG.firma.nome) + ' alle ' +
      esc(NCG.firma.ora.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })) + '</span>' +
      ' <button type="button" class="btn sm" onclick="NCG.firma=null;aggiornaStatoFirmaTecnico()">Togli la firma</button>'
    : '<span class="al2 w" style="display:block;margin:0">Il responsabile non ha ancora firmato.</span>';
}

// Dati del modulo dalla scheda in compilazione (anteprima del PDF)
function datiNcGraveTecnico() {
  const ce = ge('tc1'), te = ge('tc5');
  const tecnico = te && te.value && te.options[te.selectedIndex] ? te.options[te.selectedIndex].text
    : (typeof ME !== 'undefined' && ME ? ((ME.nome || '') + ' ' + (ME.cognome || '')).trim() : '');
  return {
    _anteprima: true,
    cliente: ce && ce.value && ce.options[ce.selectedIndex] ? ce.options[ce.selectedIndex].text : '',
    tecnico: tecnico,
    data_intervento: v('tc3') || dataLocaleISO(),
    nc_grave_testo: (v('tc-nc-testo') || '').trim(),
    nc_grave_proposta: (v('tc-nc-proposta') || '').trim(),
    nc_grave_responsabile: (v('tc-nc-resp') || '').trim(),
    nc_grave_email: (v('tc-nc-email') || '').trim(),
    nc_grave_presa_visione: NCG.firma ? 'firma' : null,
    nc_grave_presa_visione_nome: NCG.firma ? NCG.firma.nome : null,
    nc_grave_presa_visione_il: NCG.firma ? NCG.firma.ora.toISOString() : null,
    nc_grave_firma: NCG.firma ? NCG.firma.dataUrl : null
  };
}

// Colonne da aggiungere alla scheda salvata (salvaInterventoNormale)
function campiNcGraveScheda() {
  const d = datiNcGraveTecnico();
  const r = {
    nc_grave: true,
    nc_grave_testo: d.nc_grave_testo,
    nc_grave_proposta: d.nc_grave_proposta || null,
    nc_grave_responsabile: d.nc_grave_responsabile || null,
    nc_grave_email: EMAIL_NC_VALIDA.test(d.nc_grave_email) ? d.nc_grave_email : null
  };
  // la data e "registrata da" le mette il database
  if (NCG.firma) Object.assign(r, { nc_grave_presa_visione: 'firma', nc_grave_presa_visione_nome: NCG.firma.nome, nc_grave_firma: NCG.firma.dataUrl });
  return r;
}

// Prima di salvare (salvaInt): testo obbligatorio solo con la spunta;
// senza firma solo una conferma (la scheda si salva lo stesso).
function controlloNcGravePrimaDiSalvare() {
  if (!ncGraveSceltaTecnico()) return true;
  const err = erroreNcGraveTecnico();
  if (err) { toast(err, 'err'); return false; }
  if (!NCG.firma) {
    return confirm('Il responsabile dell\'attività non ha firmato la presa visione della non conformità grave.\n\n' +
      'La scheda si salva, ma la non conformità resta aperta: dopo il salvataggio puoi mandargli il modulo per email; ' +
      'dal giorno dopo, senza presa visione, lo sa la segreteria.\n\nSalvare lo stesso?');
  }
  return true;
}

function azzeraNcGraveTecnico() {
  ['tc-nc-testo', 'tc-nc-proposta', 'tc-nc-resp', 'tc-nc-email'].forEach(function(id) { const el = ge(id); if (el) el.value = ''; });
  const cb = ge('tc-nc-grave'); if (cb) cb.checked = false;
  NCG.firma = null;
  toggleNcGrave();
  const box = ge('tc-nc-presa'); if (box) box.style.display = 'none';
}

// Dopo il salvataggio: finestra della non conformità (PDF, email)
function dopoSalvataggioNcGrave(scheda) {
  if (!scheda || !scheda.id) return;
  toast('🚨 Non conformità grave salvata: avviso urgente al capo tecnico e al rappresentante.', 'ok');
  apriNcGrave(scheda.id);
}

// ── Firma sul telefono (tela) ──
function apriFirmaNc(schedaId) {
  NCG.firmaPer = schedaId || '';
  const nome = schedaId ? (v('ncg-resp') || '') : (v('tc-nc-resp') || '');
  if (!schedaId && !nome.trim()) { toast('Scrivi prima il nome del responsabile dell\'attività', 'err'); const el = ge('tc-nc-resp'); if (el) el.focus(); return; }
  ge('ncf-nome').value = nome;
  const ok = ge('ncf-ok'); if (ok) ok.disabled = false;
  openM('m-nc-firma');
  preparaTelaFirmaNc();
}

function preparaTelaFirmaNc() {
  const tela = ge('ncf-tela');
  if (!tela) return;
  const ctx = tela.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, tela.width, tela.height);
  ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111111';
  NCG.segni = 0;
  if (tela._ncPronta) return;
  tela._ncPronta = true;
  let disegna = false, ultimo = null;
  const punto = function(e) {
    const r = tela.getBoundingClientRect();
    return { x: (e.clientX - r.left) * tela.width / r.width, y: (e.clientY - r.top) * tela.height / r.height };
  };
  tela.addEventListener('pointerdown', function(e) {
    e.preventDefault();
    disegna = true; ultimo = punto(e);
    try { tela.setPointerCapture(e.pointerId); } catch (_) {}
    ctx.beginPath(); ctx.arc(ultimo.x, ultimo.y, 1.5, 0, Math.PI * 2); ctx.fillStyle = '#111111'; ctx.fill();
    NCG.segni++;
  });
  tela.addEventListener('pointermove', function(e) {
    if (!disegna) return;
    e.preventDefault();
    const p = punto(e);
    ctx.beginPath(); ctx.moveTo(ultimo.x, ultimo.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    ultimo = p; NCG.segni++;
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function(t) { tela.addEventListener(t, function() { disegna = false; }); });
}

function cancellaFirmaNc() { preparaTelaFirmaNc(); }

async function confermaFirmaNc() {
  const nome = (v('ncf-nome') || '').trim();
  if (nome.length < 2) { toast('Scrivi il nome di chi firma', 'err'); return; }
  if (NCG.segni < 5) { toast('Manca la firma: firma con il dito nel riquadro bianco', 'err'); return; }
  const dataUrl = ge('ncf-tela').toDataURL('image/png');
  if (!NCG.firmaPer) {
    NCG.firma = { dataUrl: dataUrl, nome: nome, ora: new Date() };
    if (!v('tc-nc-resp')) ge('tc-nc-resp').value = nome;
    aggiornaStatoFirmaTecnico();
    closeM('m-nc-firma');
    toast('✅ Firma presa: si salva con la scheda', 'ok');
    return;
  }
  const ok = ge('ncf-ok'); if (ok) ok.disabled = true;
  const { error } = await db.rpc('registra_presa_visione_nc', { p_scheda_id: NCG.firmaPer, p_modo: 'firma', p_nome: nome, p_firma: dataUrl, p_email: null });
  if (ok) ok.disabled = false;
  if (error) { toast('Firma non salvata: ' + error.message, 'err'); return; }
  closeM('m-nc-firma');
  toast('✅ Presa visione registrata con la firma', 'ok');
  await caricaNcGrave(NCG.firmaPer);
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}

// ── Finestra della non conformità (tutti i ruoli che la vedono) ──
async function apriNcGrave(schedaId) {
  if (!schedaId) return;
  if (!(await verificaNcGraveDisponibile())) { toast('Funzione non ancora attiva', 'err'); return; }
  closeM('m-nc-grave-elenco');
  openM('m-nc-grave');
  await caricaNcGrave(schedaId);
}

async function leggiNcGrave(schedaId, conFirma) {
  const { data, error } = await db.from('schede_lavoro')
    .select(COLONNE_NC_GRAVE + (conFirma ? ',nc_grave_firma' : '') +
      ',clienti(ragione_sociale,referente_nome,referente_email,indirizzo_fattura,citta_fattura,citta),utenti!schede_lavoro_tecnico_id_fkey(nome,cognome)')
    .eq('id', schedaId).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function caricaNcGrave(schedaId) {
  const box = ge('ncg-corpo');
  if (!box) return;
  box.innerHTML = '<div style="color:var(--m);font-size:13px">Caricamento…</div>';
  let s;
  try { s = await leggiNcGrave(schedaId, true); } catch (e) { box.innerHTML = '<div class="al2 w">Non riesco a leggere la scheda: ' + esc(e.message) + '</div>'; return; }
  if (!s || !s.nc_grave) { box.innerHTML = '<div class="al2 i">Questa scheda non ha (più) una non conformità grave.</div>'; return; }
  NCG.scheda = s;
  const cli = s.clienti || {};
  const tec = s.utenti ? (s.utenti.nome || '') + ' ' + (s.utenti.cognome || '') : '';
  const id = esc(s.id);
  let html = '<div style="font-weight:700">' + esc(cli.ragione_sociale || '—') + '</div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Intervento del ' + esc(fd(s.data_intervento)) +
      (tec.trim() ? ' · tecnico ' + esc(tec) : '') + (s.numero ? ' · scheda #' + esc(s.numero) : '') + '</div>' +
    '<div style="background:var(--rl,#fef2f2);border-left:3px solid var(--r);padding:8px 10px;border-radius:var(--rs);font-size:13px;margin-bottom:8px">' +
      '<b style="color:var(--r)">Cosa ha trovato il tecnico</b><br><span style="white-space:pre-wrap">' + esc(s.nc_grave_testo) + '</span>' +
      (s.nc_grave_proposta ? '<br><b>Proposta di intervento:</b> <span style="white-space:pre-wrap">' + esc(s.nc_grave_proposta) + '</span>' : '') +
    '</div>';
  if (s.nc_grave_presa_visione) {
    html += '<div class="al2 i" style="margin-bottom:8px">✅ Presa visione ' + (s.nc_grave_presa_visione === 'firma' ? 'con la firma' : 'per email') +
      ' di <b>' + esc(s.nc_grave_presa_visione_nome || '') + '</b> il ' + esc(dataOraNc(s.nc_grave_presa_visione_il)) +
      (s.nc_grave_presa_visione_da_nome ? ' <span style="color:var(--m)">(registrata da ' + esc(s.nc_grave_presa_visione_da_nome) + ')</span>' : '') +
      (s.nc_grave_firma ? '<br><img src="' + esc(s.nc_grave_firma) + '" alt="Firma" style="max-width:220px;background:#fff;border:1px solid var(--bo);border-radius:4px;margin-top:6px">' : '') + '</div>';
  } else {
    html += '<div class="al2 w" style="margin-bottom:8px">Manca la presa visione del responsabile dell\'attività: la non conformità resta aperta.' +
      (s.nc_grave_email_inviata_il ? '<br>✉️ Comunicazione mandata a ' + esc(s.nc_grave_email || '') + ' il ' + esc(dataOraNc(s.nc_grave_email_inviata_il)) + ': aspetta la risposta.' : '') +
      (s.nc_grave_avviso_segreteria_il ? '<br>🔔 Avviso alla segreteria mandato il ' + esc(dataOraNc(s.nc_grave_avviso_segreteria_il)) + '.' : '') + '</div>';
    if (puoRegistrareNcGrave()) {
      html += '<div class="g2">' +
        '<div class="f"><label>Responsabile dell\'attività</label><input type="text" id="ncg-resp" maxlength="200" value="' + esc(s.nc_grave_responsabile || cli.referente_nome || '') + '"></div>' +
        '<div class="f"><label>Email del responsabile</label><input type="email" id="ncg-email" maxlength="200" value="' + esc(s.nc_grave_email || cli.referente_email || '') + '"></div></div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">' +
          '<button type="button" class="btn sm p" data-id="' + id + '" onclick="apriFirmaNc(this.dataset.id)">✍️ Firma sul telefono</button>' +
          '<button type="button" class="btn sm" data-id="' + id + '" onclick="mandaEmailNcGrave(this, this.dataset.id)">✉️ Manda per email</button>' +
          '<button type="button" class="btn sm" data-id="' + id + '" onclick="presaVisioneEmailNcGrave(this, this.dataset.id)">✔️ Presa visione ricevuta per email</button>' +
        '</div>';
    }
  }
  html += '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
    '<button type="button" class="btn sm" data-id="' + id + '" onclick="stampaModuloNcGrave(this.dataset.id)">📄 Scarica il modulo (PDF)</button>' +
    (s.odl_id && typeof openEditOdl === 'function' && ['titolare', 'capo_tecnico'].includes(ROLE)
      ? '<button type="button" class="btn sm" data-id="' + esc(s.odl_id) + '" onclick="closeM(\'m-nc-grave\');openEditOdl(this.dataset.id)">Apri intervento</button>' : '') +
    (!s.nc_grave_presa_visione && ['titolare', 'capo_tecnico'].includes(ROLE)
      ? '<button type="button" class="btn sm" style="color:var(--r)" data-id="' + id + '" onclick="togliNcGrave(this, this.dataset.id)">Togli la non conformità</button>' : '') +
    '</div>';
  box.innerHTML = html;
}

function dataOraNc(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('it-IT') + ' alle ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
}

function testoMailNcGrave(s) {
  const cli = (s.clienti && s.clienti.ragione_sociale) || s.cliente || '';
  const resp = (v('ncg-resp') || s.nc_grave_responsabile || '').trim();
  return {
    oggetto: 'Comunicazione di non conformità grave — ' + cli + ' — ' + fd(s.data_intervento),
    corpo: (resp ? 'Gentile ' + resp + ',' : 'Gentile responsabile,') + '\n\n' +
      'durante l\'intervento di manutenzione antincendio del ' + fd(s.data_intervento) + ' presso ' + cli +
      ' il nostro tecnico ha rilevato la seguente NON CONFORMITÀ GRAVE:\n\n' + (s.nc_grave_testo || '') + '\n\n' +
      (s.nc_grave_proposta ? 'Proposta di intervento: ' + s.nc_grave_proposta + '\n\n' : '') +
      'La situazione compromette la sicurezza antincendio dell\'attività: va risolta al più presto e, fino al ripristino, ' +
      'vanno adottate misure alternative (es. sorveglianza, segnalazione del presidio fuori servizio, informazione ai lavoratori).\n\n' +
      'Le chiediamo di rispondere a questa email per presa visione.\n\nCordiali saluti\nTOLI FIRE'
  };
}

// Apre la mail già scritta nel programma di posta del dispositivo (come js/50).
// A parte, così le prove automatiche la sostituiscono e non aprono la posta vera.
function apriMailNcGrave(href) { window.location.href = href; }

async function mandaEmailNcGrave(btn, schedaId) {
  const s = NCG.scheda;
  const email = (v('ncg-email') || '').trim();
  if (!s || s.id !== schedaId) return;
  if (!EMAIL_NC_VALIDA.test(email)) { toast('Scrivi un\'email valida del responsabile', 'err'); const el = ge('ncg-email'); if (el) el.focus(); return; }
  if (btn) btn.disabled = true;
  const { error } = await db.rpc('registra_presa_visione_nc', { p_scheda_id: schedaId, p_modo: 'email_inviata', p_nome: (v('ncg-resp') || '').trim() || null, p_firma: null, p_email: email });
  if (btn) btn.disabled = false;
  if (error) { toast('Non registrato: ' + error.message, 'err'); return; }
  const t = testoMailNcGrave(s);
  apriMailNcGrave('mailto:' + encodeURIComponent(email) + '?subject=' + encodeURIComponent(t.oggetto) + '&body=' + encodeURIComponent(t.corpo));
  toast('✉️ Mail pronta: quando il responsabile risponde premi «Presa visione ricevuta per email»', 'ok');
  await caricaNcGrave(schedaId);
}

async function presaVisioneEmailNcGrave(btn, schedaId) {
  const nome = (v('ncg-resp') || '').trim();
  if (nome.length < 2) { toast('Scrivi il nome di chi ha risposto alla mail', 'err'); const el = ge('ncg-resp'); if (el) el.focus(); return; }
  if (!confirm('Registrare la presa visione per email di ' + nome + '?')) return;
  if (btn) btn.disabled = true;
  const email = (v('ncg-email') || '').trim();
  const { error } = await db.rpc('registra_presa_visione_nc', { p_scheda_id: schedaId, p_modo: 'email', p_nome: nome, p_firma: null, p_email: EMAIL_NC_VALIDA.test(email) ? email : null });
  if (btn) btn.disabled = false;
  if (error) { toast('Non registrato: ' + error.message, 'err'); return; }
  toast('✅ Presa visione registrata', 'ok');
  await caricaNcGrave(schedaId);
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}

async function togliNcGrave(btn, schedaId) {
  if (!confirm('Togliere la non conformità grave da questa scheda (segnata per errore)? Gli avvisi già mandati restano da chiudere a mano.')) return;
  if (btn) btn.disabled = true;
  const { error } = await db.from('schede_lavoro').update({ nc_grave: false }).eq('id', schedaId);
  if (btn) btn.disabled = false;
  if (error) { toast('Non tolta: ' + error.message, 'err'); return; }
  toast('Non conformità grave tolta', 'ok');
  closeM('m-nc-grave');
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}

// ── Elenco (Cosa tocca a me) ──
async function apriElencoNcGrave() {
  if (!(await verificaNcGraveDisponibile())) { toast('Funzione non ancora attiva', 'err'); return; }
  openM('m-nc-grave-elenco');
  const box = ge('ncg-elenco');
  box.innerHTML = '<div style="color:var(--m);font-size:13px">Caricamento…</div>';
  const dal = aggiungiGiorniISO(dataLocaleISO(), -30);
  const sel = COLONNE_NC_GRAVE + ',clienti(ragione_sociale)';
  const [rAperte, rViste] = await Promise.all([
    db.from('schede_lavoro').select(sel).eq('nc_grave', true).is('nc_grave_presa_visione', null).is('eliminato_il', null)
      .order('creato_il', { ascending: true }).limit(100),
    db.from('schede_lavoro').select(sel).eq('nc_grave', true).not('nc_grave_presa_visione', 'is', null).is('eliminato_il', null)
      .gte('data_intervento', dal).order('data_intervento', { ascending: false }).limit(30)
  ]);
  if (rAperte.error) { box.innerHTML = '<div class="al2 w">Non riesco a leggere le non conformità: ' + esc(rAperte.error.message) + '</div>'; return; }
  const riga = function(s, aperta) {
    return '<div class="card" style="margin-bottom:8px;padding:10px">' +
      '<div style="font-weight:700">' + esc((s.clienti && s.clienti.ragione_sociale) || '—') +
        ' <span style="color:var(--m);font-weight:400;font-size:12px">· ' + esc(fd(s.data_intervento)) + '</span></div>' +
      '<div style="font-size:12px;margin:2px 0 6px">' + esc(String(s.nc_grave_testo || '').slice(0, 160)) + '</div>' +
      '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">' +
        (aperta ? '<span class="bx berr">Senza presa visione</span>' + (s.nc_grave_email_inviata_il ? ' <span class="bx bwarn">✉️ Mail mandata</span>' : '')
                : '<span class="bx bok">Presa visione ' + esc(s.nc_grave_presa_visione === 'firma' ? 'firmata' : 'per email') + '</span>') +
        '<button type="button" class="btn sm p" data-id="' + esc(s.id) + '" onclick="apriNcGrave(this.dataset.id)">🚨 Apri</button></div></div>';
  };
  const aperte = rAperte.data || [], viste = rViste.data || [];
  box.innerHTML = (aperte.length ? aperte.map(function(s) { return riga(s, true); }).join('')
      : '<div style="font-size:13px;color:var(--m);margin-bottom:8px">✅ Nessuna non conformità grave senza presa visione.</div>') +
    (viste.length ? '<div style="font-size:12px;font-weight:700;color:var(--m);margin:12px 0 4px">Con presa visione, ultimi 30 giorni</div>' +
      viste.map(function(s) { return riga(s, false); }).join('') : '');
}

// Segreteria: il giorno dopo l'avviso (lo fa anche pg_cron); una volta per sessione
async function avvisaNcGraveGiornoDopo() {
  if (NCG.giornoDopoFatto || !['segreteria', 'capo_tecnico', 'titolare'].includes(ROLE)) return;
  if (!(await verificaNcGraveDisponibile())) return;
  NCG.giornoDopoFatto = true;
  const { error } = await db.rpc('avvisa_nc_grave_senza_presa_visione');
  if (error) console.warn('Avviso del giorno dopo delle non conformità gravi:', error.message);
}

// ── Scheda in segreteria (openScheda di js/06) ──
function disegnaNcGraveScheda(s) {
  const box = ge('ms-nc-grave');
  if (!box) return;
  if (!s || !s.nc_grave) { box.style.display = 'none'; box.innerHTML = ''; return; }
  box.style.display = 'block';
  box.innerHTML = '<div style="background:var(--rl,#fef2f2);border-left:3px solid var(--r);padding:10px;border-radius:var(--rs);margin-bottom:10px">' +
    '<strong style="color:var(--r)">🚨 Non conformità grave</strong> ' +
    (s.nc_grave_presa_visione ? '<span class="bx bok">Presa visione di ' + esc(s.nc_grave_presa_visione_nome || '') + '</span>'
                              : '<span class="bx berr">Senza presa visione</span>') +
    '<div style="font-size:13px;margin-top:4px;white-space:pre-wrap">' + esc(s.nc_grave_testo || '') + '</div>' +
    (s.nc_grave_proposta ? '<div style="font-size:12px;margin-top:2px"><b>Proposta:</b> ' + esc(s.nc_grave_proposta) + '</div>' : '') +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">' +
      '<button type="button" class="btn sm" data-id="' + esc(s.id) + '" onclick="closeM(\'m-scheda\');apriNcGrave(this.dataset.id)">🚨 Apri la non conformità</button>' +
      '<button type="button" class="btn sm" data-id="' + esc(s.id) + '" onclick="stampaModuloNcGrave(this.dataset.id)">📄 Modulo (PDF)</button></div></div>';
}

// Approvazione in segreteria (chgStato di js/06): senza presa visione solo
// una conferma, mai un blocco.
async function confermaApprovazioneNcGrave(schedaId) {
  if (NCG.attiva !== true) return true;
  const { data } = await db.from('schede_lavoro').select('nc_grave,nc_grave_presa_visione').eq('id', schedaId).maybeSingle();
  if (!data || !data.nc_grave || data.nc_grave_presa_visione) return true;
  return confirm('Questa scheda ha una non conformità grave SENZA la presa visione del responsabile dell\'attività.\n\n' +
    'Puoi approvarla lo stesso: la non conformità resta aperta finché non registri la presa visione.\n\nApprovare?');
}
