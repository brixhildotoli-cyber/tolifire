// Check portale cliente (URL ?portale=<codice segreto> — accesso pubblico senza login)
// Il codice è generato dal gestionale (Scheda cliente > Link cliente) e
// salvato in portale_clienti. I dati arrivano SOLO dalle RPC portale_*
// (sql/13), che restituiscono i dati del cliente collegato al codice.
// Variabili globali portale
var _portaleCliId = null;   // id cliente restituito dal database (cartella dei file)
var _portaleTipo = null;
var _portaleFiles = [];

function portaleLinkNonValido() {
  var el = ge('portale-lista-docs');
  if(el) el.innerHTML = '<div style="text-align:center;padding:40px;color:var(--m)">Link non valido o non più attivo.<br><span style="font-size:12px">Contatta Toli Fire per ricevere un nuovo link.</span></div>';
}

async function checkPortaleCliente() {
  if(CARICA_TOKEN) return await checkLinkCaricamento();   // F20.14: link del subappaltatore
  if(!PORTALE_TOKEN) return false;

  // Mostra solo il portale
  ge('lp').style.display = 'none';
  var nav = ge('nav'); if(nav) nav.style.display = 'none';
  ge('app').style.display = 'block';
  document.querySelectorAll('.page').forEach(function(p){p.classList.remove('on');});
  var pg = ge('pg-portale-cliente'); if(pg) pg.classList.add('on');

  // Carica dati cliente e sedi (solo quelli del cliente del link)
  var rc = await dbPublic.rpc('portale_cliente', {p_token: PORTALE_TOKEN});
  if(rc.error || !rc.data) {
    portaleLinkNonValido();
    return true;
  }
  _portaleCliId = rc.data.cliente_id;
  ge('portale-nome').textContent = rc.data.ragione_sociale || '';

  // Sedi per il form
  var sediSel = ge('portale-sede');
  if(sediSel) {
    sediSel.innerHTML = '<option value="">— Sede principale —</option>' +
      (rc.data.sedi || []).map(function(s){
        var addr = (s.tipo||'').toUpperCase() + (s.nome?' — '+s.nome:'') + ': ' + (s.via||'') + ' ' + (s.civico||'') + (s.citta?' ('+s.citta+')':'');
        return '<option value="'+s.id+'">'+addr+'</option>';
      }).join('');
  }

  // Carica documenti
  await portaleCaricaDocs();
  return true;
}

function portaleTab(tab) {
  ['docs','ticket','upload','nuovo'].forEach(function(t) {
    var el = ge('portale-tab-'+t);
    var btn = ge('ptab-'+t);
    if(el) el.style.display = (t===tab) ? 'block' : 'none';
    if(btn) {
      btn.style.color = t===tab ? 'var(--g)' : 'var(--m)';
      btn.style.borderBottomColor = t===tab ? 'var(--g)' : 'transparent';
    }
  });
  if(tab === 'ticket') portaleCaricaTicket();
  if(tab === 'upload') portaleCaricaMieiFile();
}

async function portaleCaricaDocs() {
  var el = ge('portale-lista-docs');
  if(!el) return;
  if(!_portaleCliId) { portaleLinkNonValido(); return; }
  el.innerHTML = '<div class="load">Caricamento...</div>';

  // Documenti visibili al cliente, DDT e rapporti di intervento (RPC)
  var r = await dbPublic.rpc('portale_documenti', {p_token: PORTALE_TOKEN});
  if(r.error || !r.data) { portaleLinkNonValido(); return; }

  var html = '';

  // Sezione documenti caricati
  var docs = r.data.documenti || [];
  if(docs.length) {
    html += '<div style="font-size:13px;font-weight:700;color:var(--m);text-transform:uppercase;letter-spacing:.04em;margin-bottom:10px">📁 Documenti</div>';
    html += docs.map(function(d) {
      var icona = {'Contratto':'📄','DDT':'📦','Offerta':'💼','Certificato':'🏅','Relazione tecnica':'🔧','Fattura':'💶','Verbale':'📋','Altro':'📎'}[d.tipo_documento]||'📎';
      var data = d.caricato_il ? new Date(d.caricato_il).toLocaleDateString('it-IT') : '—';
      return '<div style="display:flex;justify-content:space-between;align-items:center;padding:12px;background:var(--bg);border-radius:var(--rs);margin-bottom:8px;gap:10px">' +
        '<div><div style="font-size:13px;font-weight:600">'+icona+' '+esc(d.nome_file)+'</div>' +
        '<div style="font-size:11px;color:var(--m)">'+d.tipo_documento+(esc(d.note)?' · '+esc(d.note):'')+' · '+data+'</div></div>' +
        '<button class="btn sm p" data-path="'+esc(d.storage_path)+'" data-nome="'+esc(d.nome_file)+'" onclick="scaricaPortale(this.dataset.path,this.dataset.nome)">⬇️ Scarica</button>' +
      '</div>';
    }).join('');
  }

  // Sezione DDT
  var ddts = r.data.ddt || [];
  if(ddts.length) {
    html += '<div style="font-size:13px;font-weight:700;color:var(--m);text-transform:uppercase;letter-spacing:.04em;margin:20px 0 10px">📦 Documenti di trasporto</div>';
    html += ddts.map(function(d) {
      var dt = d.data_emissione ? new Date(d.data_emissione+'T00:00:00').toLocaleDateString('it-IT') : '—';
      return '<div style="display:flex;justify-content:space-between;align-items:center;padding:12px;background:var(--bg);border-radius:var(--rs);margin-bottom:8px;gap:10px">' +
        '<div><div style="font-size:13px;font-weight:600">📦 DDT #'+(d.numero||'—')+'</div>' +
        '<div style="font-size:11px;color:var(--m)">'+dt+(esc(d.causale)?' · '+esc(d.causale):'')+'</div></div>' +
        '<button class="btn sm" data-id="'+d.id+'" onclick="scaricaDDTPortale(this.dataset.id)">🖨️ PDF</button>' +
      '</div>';
    }).join('');
  }

  // Sezione schede lavoro
  var sls = r.data.schede || [];
  if(sls.length) {
    html += '<div style="font-size:13px;font-weight:700;color:var(--m);text-transform:uppercase;letter-spacing:.04em;margin:20px 0 10px">🔧 Rapporti di intervento</div>';
    html += sls.map(function(s) {
      var dt = s.data_intervento ? new Date(s.data_intervento+'T00:00:00').toLocaleDateString('it-IT') : '—';
      var esiti = {conforme:'✅ Conforme',conforme_osservazioni:'⚠️ Con osservazioni',non_conforme:'❌ Non conforme'};
      return '<div style="display:flex;justify-content:space-between;align-items:center;padding:12px;background:var(--bg);border-radius:var(--rs);margin-bottom:8px;gap:10px">' +
        '<div><div style="font-size:13px;font-weight:600">🔧 Rapporto #'+(s.numero||'—')+'</div>' +
        '<div style="font-size:11px;color:var(--m)">'+dt+' · '+(esiti[s.esito]||s.esito||'—')+'</div></div>' +
        '<span style="font-size:11px;color:var(--m)">'+s.stato+'</span>' +
      '</div>';
    }).join('');
  }

  // F22.9 (sql/364): registro dei controlli dei presidi, sempre aggiornato
  if(await portaleRegistroAttivo()) {
    html = '<div id="portale-registro-box" style="display:flex;justify-content:space-between;align-items:center;padding:12px;background:var(--gl);border-radius:var(--rs);margin-bottom:16px;gap:10px;flex-wrap:wrap">' +
      '<div style="min-width:0"><div style="font-size:13px;font-weight:600">📒 Registro dei controlli</div>' +
      '<div style="font-size:11px;color:var(--m)">I vostri presidi antincendio con ultimo controllo, prossima scadenza ed esito, e gli interventi eseguiti. Si aggiorna a ogni intervento.</div></div>' +
      '<button class="btn sm p" id="portale-registro-btn" onclick="scaricaRegistroControlliPortale()">⬇️ Scarica il registro (PDF)</button></div>' + html;
  }

  if(!html) html = '<div style="text-align:center;padding:40px;color:var(--m)">Nessun documento disponibile al momento.<br><span style="font-size:12px">Contatta Toli Fire per informazioni.</span></div>';
  el.innerHTML = html;
}

// ── F22.9: REGISTRO DEI CONTROLLI (sql/364) ──────────────────────────
// Senza sql/364 (portale_registro_controlli_attivo assente) niente riquadro.
var _portaleRegistroAttivo = null;
async function portaleRegistroAttivo() {
  if(_portaleRegistroAttivo !== null) return _portaleRegistroAttivo;
  var r = await dbPublic.rpc('portale_registro_controlli_attivo');
  _portaleRegistroAttivo = !r.error && r.data === true;
  return _portaleRegistroAttivo;
}

var ESITI_REGISTRO_PORTALE = {ok:'Conforme', anomalia:'Anomalia', scaduto:'Scaduto', fuori_servizio:'Fuori servizio', non_trovato:'Non trovato', inaccessibile:'Non accessibile'};
var ESITI_INTERVENTO_PORTALE = {conforme:'Conforme', conforme_osservazioni:'Con osservazioni', non_conforme:'Non conforme'};

async function scaricaRegistroControlliPortale() {
  var btn = ge('portale-registro-btn');
  if(btn && btn.disabled) return; // doppio tocco
  if(btn) { btn.disabled = true; btn.textContent = '⏳ Preparo il PDF...'; }
  try {
    if(typeof caricaLibreriePDF === 'function') await caricaLibreriePDF();
    var r = await dbPublic.rpc('portale_registro_controlli', {p_token: PORTALE_TOKEN});
    if(r.error || !r.data) { alert('Registro non disponibile: riprova o contatta Toli Fire.'); return; }
    var nome = registroControlliPDF(r.data);
    if(nome) toast('Registro scaricato ✓', 'ok');
  } catch(e) {
    console.warn('Registro dei controlli:', e);
    alert('Non è stato possibile preparare il registro: riprova.');
  } finally {
    if(btn) { btn.disabled = false; btn.textContent = '⬇️ Scarica il registro (PDF)'; }
  }
}

function registroControlliPDF(d) {
  var jsPDF = window.jspdf && window.jspdf.jsPDF;
  if(!jsPDF) { alert('Il PDF non si può generare su questo dispositivo.'); return null; }
  var doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  var M = 12, y = 16;
  var dt = function(x) { return x ? new Date(String(x).slice(0,10)+'T00:00:00').toLocaleDateString('it-IT') : '—'; };
  var tipoNome = function(t) { return (typeof tpl === 'function' ? tpl(t) : t || '—').replace(/^[^A-Za-zÀ-ÿ]+/, ''); };
  var sedi = {}; (d.sedi || []).forEach(function(s) { sedi[s.id] = [(s.tipo||'').toUpperCase(), s.nome, [s.via, s.civico].filter(Boolean).join(' '), s.citta].filter(Boolean).join(' - '); });
  var presidi = {}; (d.presidi || []).forEach(function(p) { presidi[p.id] = p; });
  doc.setFontSize(15); doc.setFont('helvetica', 'bold'); doc.text('Registro dei controlli antincendio', M, y); y += 7;
  doc.setFontSize(10); doc.setFont('helvetica', 'normal');
  doc.text('Cliente: ' + (d.ragione_sociale || '—'), M, y); y += 5;
  doc.text('Aggiornato al ' + new Date(d.generato_il || Date.now()).toLocaleString('it-IT') + ' - Toli Fire', M, y); y += 6;
  doc.setFont('helvetica', 'bold'); doc.text('PRESIDI', M, y); y += 2;
  doc.autoTable({
    startY: y,
    head: [['Sede', 'Tipo', 'Matricola', 'Ubicazione', 'Ultimo controllo', 'Prossima scadenza', 'Esito']],
    body: (d.presidi || []).map(function(p) { return [p.sede_id ? (sedi[p.sede_id] || '—') : 'Sede principale', tipoNome(p.tipo), p.matricola || '—', [p.ubicazione, p.piano ? 'piano ' + p.piano : ''].filter(Boolean).join(', ') || '—', dt(p.data_ultimo_controllo), dt(p.data_prossimo_controllo), ESITI_REGISTRO_PORTALE[p.stato] || '—']; }),
    styles: { fontSize: 7.5, cellPadding: 1.6 }, headStyles: { fillColor: [8, 80, 65], textColor: 255 }, margin: { left: M, right: M }
  });
  y = doc.lastAutoTable.finalY + 8;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text('INTERVENTI ESEGUITI', M, y); y += 2;
  var tipi = {ordinario_programmato:'Manutenzione ordinaria', ordinario_chiamata:'Su chiamata', straordinario:'Straordinario', corso:'Corso antincendio', garanzia:'Intervento in garanzia'};
  doc.autoTable({
    startY: y,
    head: [['Data', 'Rapporto n.', 'Intervento', 'Esito']],
    body: (d.interventi || []).length ? d.interventi.map(function(x) { return [dt(x.data_intervento), String(x.numero || '—'), tipi[x.tipo] || 'Intervento', ESITI_INTERVENTO_PORTALE[x.esito] || (x.esito ? String(x.esito).replace(/_/g, ' ') : '—')]; }) : [['—', '—', 'Nessun intervento negli ultimi 5 anni', '—']],
    styles: { fontSize: 8, cellPadding: 1.8 }, headStyles: { fillColor: [8, 80, 65], textColor: 255 }, margin: { left: M, right: M }
  });
  y = doc.lastAutoTable.finalY + 8;
  if((d.controlli || []).length) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text('STORICO DEI CONTROLLI DEI PRESIDI', M, y); y += 2;
    doc.autoTable({
      startY: y,
      head: [['Data', 'Presidio', 'Esito']],
      body: d.controlli.map(function(c) { var p = presidi[c.impianto_id] || {}; return [dt(c.data), [tipoNome(p.tipo), p.matricola, p.ubicazione].filter(Boolean).join(' - ') || '—', ESITI_REGISTRO_PORTALE[c.stato] || '—']; }),
      styles: { fontSize: 7.5, cellPadding: 1.4 }, headStyles: { fillColor: [8, 80, 65], textColor: 255 }, margin: { left: M, right: M }
    });
  }
  var nome = 'Registro-controlli-' + String(d.ragione_sociale || 'cliente').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '-' + dataLocaleISO() + '.pdf';
  doc.save(nome);
  return nome;
}


// ── UPLOAD FILE DAL PORTALE CLIENTE ──────────────────────────
var _portaleUploadQueue = [];

function portaleHandleDrop(event) {
  var files = event.dataTransfer.files;
  if(files.length) portaleUploadFiles(files);
}

async function portaleUploadFiles(files) {
  if(!_portaleCliId) { alert('Link non valido: contatta Toli Fire'); return; }

  var fileArr = Array.from(files);
  var queue = ge('portale-upload-queue');

  // Mostra progress per ogni file
  queue.innerHTML = fileArr.map(function(f, i) {
    var size = f.size > 1024*1024 ? (f.size/1024/1024).toFixed(1)+' MB' : (f.size/1024).toFixed(0)+' KB';
    return '<div id="pup-'+i+'" style="display:flex;align-items:center;gap:10px;padding:10px;background:var(--bg);border-radius:var(--rs);margin-bottom:6px">' +
      '<div style="font-size:20px">'+(f.type.startsWith('video/')? '🎥' : f.type.startsWith('image/')? '🖼️' : f.type.includes('pdf')? '📄' : '📎')+'</div>' +
      '<div style="flex:1"><div style="font-size:13px;font-weight:600">'+f.name+'</div><div style="font-size:11px;color:var(--m)">'+size+'</div></div>' +
      '<div id="pup-stato-'+i+'" style="font-size:12px;color:var(--m)">In attesa...</div>' +
    '</div>';
  }).join('');

  // Carica uno alla volta
  for(var i = 0; i < fileArr.length; i++) {
    var f = fileArr[i];
    var statoEl = ge('pup-stato-'+i);
    if(statoEl) statoEl.textContent = '⏳ Caricamento...';

    // F2.3 — lo storage rifiuta chiavi con accenti e spazi ("Invalid key"):
    // via gli accenti (NFD), spazi e caratteri non ammessi diventano '-'
    var safeName = f.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'file';
    var path = _portaleCliId + '/cliente/' + Date.now() + '_' + safeName;

    var up = await dbPublic.storage.from('documenti-clienti').upload(path, f, {
      cacheControl: '3600',
      upsert: false
    });

    if(up.error) {
      if(statoEl) statoEl.innerHTML = '<span style="color:var(--r)">❌ Errore</span>';
      console.error('Upload error:', up.error);
      continue;
    }

    // Salva metadati (RPC: cliente e nota li decide il database)
    var tipo = f.type.startsWith('video/') ? 'Video' :
               f.type.startsWith('image/') ? 'Foto' :
               f.type.includes('pdf') ? 'PDF' : 'Documento';

    var reg = await dbPublic.rpc('portale_registra_documento', {
      p_token: PORTALE_TOKEN,
      p_nome_file: f.name,
      p_tipo_documento: tipo,
      p_storage_path: path,
      p_dimensione: f.size
    });

    if(reg.error) {
      if(statoEl) statoEl.innerHTML = '<span style="color:var(--r)">❌ Errore</span>';
      console.error('Registrazione file:', reg.error);
      continue;
    }

    if(statoEl) statoEl.innerHTML = '<span style="color:var(--g)">✅ Caricato</span>';
  }

  // Ricarica lista dopo 1 secondo
  setTimeout(function() {
    queue.innerHTML = '';
    portaleCaricaMieiFile();
  }, 1500);
}

async function portaleCaricaMieiFile() {
  var el = ge('portale-miei-file');
  if(!el) return;
  el.innerHTML = '<div class="load">Caricamento...</div>';

  var r = await dbPublic.rpc('portale_documenti', {p_token: PORTALE_TOKEN});
  if(r.error || !r.data) {
    el.innerHTML = '<div style="text-align:center;padding:20px;color:var(--r);font-size:13px">Link non valido: contatta Toli Fire</div>';
    return;
  }

  var docs = r.data.miei_file || [];

  if(!docs.length) {
    el.innerHTML = '<div style="text-align:center;padding:20px;color:var(--m);font-size:13px">Nessun file caricato ancora</div>';
    return;
  }

  el.innerHTML = docs.map(function(d) {
    var size = d.dimensione ? (d.dimensione > 1024*1024 ? (d.dimensione/1024/1024).toFixed(1)+' MB' : Math.round(d.dimensione/1024)+' KB') : '';
    var data = new Date(d.caricato_il).toLocaleDateString('it-IT');
    var icona = {Video:'🎥', Foto:'🖼️', PDF:'📄', Documento:'📎'}[d.tipo_documento] || '📎';
    return '<div style="display:flex;align-items:center;gap:10px;padding:10px;background:var(--bg);border-radius:var(--rs);margin-bottom:6px">' +
      '<div style="font-size:20px">'+icona+'</div>' +
      '<div style="flex:1"><div style="font-size:13px;font-weight:600">'+esc(d.nome_file)+'</div>' +
        '<div style="font-size:11px;color:var(--m)">'+size+(size?' · ':'')+data+'</div></div>' +
      '<button class="btn sm p" data-path="'+esc(d.storage_path)+'" data-nome="'+esc(d.nome_file)+'" onclick="scaricaPortale(this.dataset.path,this.dataset.nome)">⬇️</button>' +
    '</div>';
  }).join('');
}

async function portaleCaricaTicket() {
  var el = ge('portale-lista-ticket');
  if(!el) return;
  if(!_portaleCliId) { el.innerHTML = '<div class="empty">Link non valido: contatta Toli Fire</div>'; return; }
  el.innerHTML = '<div class="load">Caricamento richieste...</div>';
  var r = await dbPublic.rpc('portale_ticket', {p_token: PORTALE_TOKEN});
  if(r.error) { el.innerHTML = '<div style="color:var(--r);padding:20px">Errore: '+r.error.message+'</div>'; return; }
  var tickets = r.data || [];
  if(!tickets.length) {
    el.innerHTML = '<div style="text-align:center;padding:40px;color:var(--m)">Nessuna richiesta inviata ancora.<br>' +
      '<button class="btn p" style="margin-top:12px" onclick="portaleTab(\"nuovo\")">+ Invia prima richiesta</button></div>';
    return;
  }
  var stati = {aperto:'🟡 In attesa',in_lavorazione:'🔵 In lavorazione',chiuso:'✅ Risolto'};
  var statiCol = {aperto:'var(--a)',in_lavorazione:'var(--b)',chiuso:'var(--g)'};
  var tipi = {segnalazione:'🚨 Segnalazione',intervento:'🔧 Richiesta intervento',preventivo:'💼 Richiesta preventivo',reclamo:'⚠️ Reclamo'}; // F22.2: con sql/358 i reclami non arrivano al portale
  el.innerHTML = tickets.map(function(t) {
    var dt = new Date(t.creato_il).toLocaleDateString('it-IT');
    var odl = t.ordini_lavoro;
    var schedInfo = '';
    // Decisione di Toli del 02/11 (sql/51): finché l'appuntamento non è
    // fissato il portale non riceve la data indicativa, solo questo segno.
    if(odl && odl.in_attesa_appuntamento) {
      schedInfo = '<div style="background:var(--bl);border-left:3px solid var(--b);border-radius:var(--rs);padding:10px;margin-top:10px">' +
        '<div style="font-size:12px;font-weight:600;color:var(--b)">📞 Intervento in programmazione</div>' +
        '<div style="font-size:13px;margin-top:3px">Vi chiameremo per fissare insieme giorno e ora.</div>' +
      '</div>';
    } else if(odl && odl.data_pianificata) {
      var dataInt = new Date(odl.data_pianificata+'T00:00:00').toLocaleDateString('it-IT',{weekday:'long',day:'2-digit',month:'long',year:'numeric'});
      schedInfo = '<div style="background:var(--gl);border-left:3px solid var(--g);border-radius:var(--rs);padding:10px;margin-top:10px">' +
        '<div style="font-size:12px;font-weight:600;color:var(--g)">✅ Intervento schedulato</div>' +
        // F10.3: con sql/43 l'ora dell'appuntamento fissato (solo se fissato per quella data)
        '<div style="font-size:13px;margin-top:3px">📅 ' + dataInt + (odl.appuntamento_ora ? ' · ore ' + esc(odl.appuntamento_ora) : (odl.fascia_oraria ? ' · ' + esc(odl.fascia_oraria) : '')) + '</div>' +
      '</div>';
    } else if(t.stato === 'in_lavorazione') {
      schedInfo = '<div style="background:var(--bl);border-left:3px solid var(--b);border-radius:var(--rs);padding:10px;margin-top:10px">' +
        '<div style="font-size:12px;color:var(--b)">🔵 Presa in carico — vi contatteremo a breve per definire la data</div>' +
      '</div>';
    }
    return '<div style="border:0.5px solid var(--bo);border-radius:var(--rs);padding:14px;margin-bottom:12px">' +
      '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">' +
        '<div style="flex:1">' +
          '<div style="font-size:14px;font-weight:600">'+esc(t.titolo)+'</div>' +
          '<div style="font-size:12px;color:var(--m);margin-top:3px">'+(tipi[t.tipo]||t.tipo)+' · '+dt+'</div>' +
          (esc(t.descrizione) ? '<div style="font-size:13px;color:var(--t);margin-top:6px">'+esc(t.descrizione)+'</div>' : '') +
          schedInfo +
        '</div>' +
        '<span style="white-space:nowrap;font-size:12px;font-weight:600;color:'+(statiCol[t.stato]||'var(--m)')+'">'+( stati[t.stato]||t.stato)+'</span>' +
      '</div></div>';
  }).join('');
}

function selPortaleTipo(tipo) {
  _portaleTipo = tipo;
  ['segnalazione','intervento','preventivo'].forEach(function(t) {
    var el = ge('ptipo-'+t);
    if(el) el.style.border = t===tipo ? '2px solid var(--g)' : '2px solid var(--bo)';
    if(el) el.style.background = t===tipo ? 'var(--gl)' : '';
  });
}

function mostraAnteprima(input) {
  _portaleFiles = Array.from(input.files);
  var div = ge('portale-anteprima');
  div.innerHTML = _portaleFiles.map(function(f,i) {
    var isImg = f.type.startsWith('image/');
    if(isImg) {
      var url = URL.createObjectURL(f);
      return '<div style="position:relative;width:80px;height:80px;border-radius:8px;overflow:hidden;border:0.5px solid var(--bo)">' +
        '<img src="'+url+'" style="width:100%;height:100%;object-fit:cover">' +
        '<div style="position:absolute;bottom:0;left:0;right:0;background:rgba(0,0,0,.5);color:white;font-size:9px;padding:2px 4px;text-overflow:ellipsis;overflow:hidden;white-space:nowrap">'+f.name+'</div></div>';
    }
    return '<div style="width:80px;height:80px;border-radius:8px;border:0.5px solid var(--bo);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:11px;color:var(--m)"><div style="font-size:24px">📎</div>'+f.name.substring(0,10)+'</div>';
  }).join('');
}

async function inviaTicketPortale() {
  if(!_portaleCliId) { ge('portale-invio-stato').textContent = '⚠️ Link non valido: contatta Toli Fire'; return; }
  if(!_portaleTipo) { ge('portale-invio-stato').textContent = '⚠️ Seleziona il tipo di richiesta'; return; }
  var titolo = ge('portale-titolo').value.trim();
  if(!titolo) { ge('portale-invio-stato').textContent = '⚠️ Inserisci un oggetto'; return; }

  var btn = ge('btn-invia-ticket');
  btn.disabled = true; btn.textContent = '⏳ Invio...';
  ge('portale-invio-stato').textContent = '';

  // Reparto destinatario, stato e priorità li decide il database
  // (preventivo -> commerciale, intervento -> capo_tecnico, segnalazione -> segreteria)
  var r = await dbPublic.rpc('portale_invia_ticket', {
    p_token: PORTALE_TOKEN,
    p_tipo: _portaleTipo,
    p_titolo: titolo,
    p_descrizione: ge('portale-desc').value || null,
    p_sede_id: ge('portale-sede').value || null
  });

  if(r.error) {
    ge('portale-invio-stato').innerHTML = '<div style="color:var(--r);padding:10px;background:var(--rl,#fef2f2);border-radius:var(--rs)">❌ Errore invio: ' + r.error.message + '<br><small>Riprova o contatta direttamente Toli Fire</small></div>';
    btn.disabled=false; btn.textContent='📤 Invia richiesta';
    return;
  }

  // Upload allegati (r.data = id della nuova richiesta)
  var ticketId = r.data;
  var erroriAllegati = 0;
  for(var i=0; i<_portaleFiles.length; i++) {
    var f = _portaleFiles[i];
    var path = _portaleCliId + '/tickets/' + ticketId + '/' + f.name.replace(/[^a-zA-Z0-9._-]/g,'_');
    var up = await dbPublic.storage.from('ticket-allegati').upload(path, f);
    var reg = up.error ? up : await dbPublic.rpc('portale_registra_allegato_ticket', {
      p_token: PORTALE_TOKEN, p_ticket_id: ticketId, p_nome_file: f.name, p_storage_path: path
    });
    if(reg.error) { erroriAllegati++; console.error('Allegato richiesta:', reg.error); }
  }

  // Reset form
  ge('portale-titolo').value=''; ge('portale-desc').value='';
  ge('portale-anteprima').innerHTML=''; _portaleFiles=[];
  selPortaleTipo(null); _portaleTipo=null;
  btn.disabled=false; btn.textContent='📤 Invia richiesta';

  ge('portale-invio-stato').innerHTML = '<div style="background:var(--gl);color:var(--g);padding:12px;border-radius:var(--rs);font-weight:600">✅ Richiesta inviata! Ti risponderemo al più presto.' +
    (erroriAllegati ? '<br><span style="color:var(--r);font-weight:400">⚠️ ' + erroriAllegati + ' allegati non caricati: inviali a Toli Fire per email.</span>' : '') + '</div>';
  // Ricarica subito i ticket in background
  await portaleCaricaTicket();
  setTimeout(function(){ portaleTab('ticket'); }, 1500);
}

async function scaricaDDTPortale(ddtId) {
  var r = await dbPublic.rpc('portale_ddt', {p_token: PORTALE_TOKEN, p_ddt_id: ddtId});
  if(r.error || !r.data) { alert('DDT non disponibile. Contatta Toli Fire.'); return; }
  await stampaDDT(ddtId, r.data);
}

async function scaricaPortale(path, nomeFile) {
  var r = await dbPublic.storage.from('documenti-clienti').createSignedUrl(path, 3600);
  if(r.error) { alert('Errore nel download. Contatta Toli Fire.'); return; }
  var a = document.createElement('a');
  a.href = r.data.signedUrl;
  a.download = nomeFile;
  a.target = '_blank';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

// ── F20.14 LINK DI CARICAMENTO DEL SUBAPPALTATORE (?carica=<codice>) ──
// Senza login, stesso schema del portale clienti: il codice va alle RPC
// (link_caricamento_apri, prenota_foto_link, conferma_foto_link, sql/182) e,
// per il file, nell'intestazione x-carica-token. Si vedono solo il codice
// della commessa e le posizioni (codice e ubicazione). Il nome del file lo
// decide il database; la foto arriva «da assegnare» al capo tecnico (js/131).
// Senza sql/182 il link dice «non valido».
const CARICA_TOKEN = new URLSearchParams(window.location.search).get('carica') || '';
const TIPI_FOTO_CARICA = ['image/jpeg', 'image/png', 'image/webp'];
const LIMITE_FOTO_CARICA = 10 * 1024 * 1024;
let dbCarica = null;
let caricaInCorso = false;
let caricaFatte = 0;

function scriviPaginaCarica(html) {
  let pg = ge('pg-carica-foto');
  if(!pg) {
    pg = document.createElement('div');
    pg.className = 'page';
    pg.id = 'pg-carica-foto';
    ge('app').appendChild(pg);
  }
  pg.innerHTML = '<div style="max-width:560px;margin:0 auto;padding:16px;box-sizing:border-box">' +
    '<div style="display:flex;align-items:center;gap:12px;padding:8px 0 16px"><div style="font-size:26px">🔥</div>' +
    '<div><div style="font-size:18px;font-weight:700;color:var(--g)">Toli Fire</div><div style="font-size:13px;color:var(--m)">Foto del cantiere</div></div></div>' +
    html + '</div>';
  document.querySelectorAll('.page').forEach(function(p){ p.classList.toggle('on', p === pg); });
}

function caricaLinkNonValido() {
  scriviPaginaCarica('<div class="card" data-carica-non-valido style="text-align:center;padding:32px 16px;color:var(--m)">Link non valido o non più attivo.<br><span style="font-size:13px">Chiedi un nuovo link a Toli Fire.</span></div>');
}

async function checkLinkCaricamento() {
  ge('lp').style.display = 'none';
  const nav = ge('nav'); if(nav) nav.style.display = 'none';
  ge('app').style.display = 'block';
  scriviPaginaCarica('<div class="load">Caricamento...</div>');
  dbCarica = supabase.createClient(SU, SK, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { 'apikey': SK, 'Authorization': 'Bearer ' + SK, 'x-carica-token': CARICA_TOKEN } }
  });
  const r = await dbCarica.rpc('link_caricamento_apri', { p_token: CARICA_TOKEN });
  if(r.error && typeof erroreDiRete === 'function' && erroreDiRete(r.error)) {
    scriviPaginaCarica('<div class="card" style="text-align:center;padding:32px 16px">Connessione assente.<br><button type="button" class="btn p" style="margin-top:14px" onclick="checkLinkCaricamento()">Riprova</button></div>');
    return true;
  }
  if(r.error || !r.data) { caricaLinkNonValido(); return true; }
  const posizioni = r.data.posizioni || [];
  scriviPaginaCarica('<div class="card" style="padding:16px">' +
    '<div style="font-size:15px;margin-bottom:12px">Commessa <b>' + esc(r.data.codice || '') + '</b></div>' +
    (posizioni.length
      ? '<div class="f"><label for="carica-posizione">1. Scegli la posizione</label><select id="carica-posizione" style="width:100%;font-size:16px">' +
        '<option value="">Altro / non so</option>' +
        posizioni.map(function(p) { return '<option value="' + esc(p.id) + '">' + esc(p.codice + (p.ubicazione ? ' · ' + p.ubicazione : '')) + '</option>'; }).join('') + '</select></div>'
      : '') +
    '<label class="btn p" style="width:100%;justify-content:center;padding:14px;font-size:16px;box-sizing:border-box;cursor:pointer">📷 ' + (posizioni.length ? '2. ' : '') + 'Scatta o scegli le foto' +
    '<input type="file" id="carica-foto" accept="image/jpeg,image/png,image/webp" multiple style="display:none" onchange="caricaFotoLink(this)"></label>' +
    '<div style="font-size:12px;color:var(--m);margin-top:8px">Solo foto, al massimo 10 MB l\'una. Le foto arrivano al capo tecnico di Toli Fire.</div>' +
    '<div id="carica-esito" style="margin-top:12px"></div></div>');
  return true;
}

async function inviaFotoLink(originale, posizione) {
  let file = originale;
  if(typeof ridimensionaFotoGiornale === 'function') file = await ridimensionaFotoGiornale(originale);
  if(TIPI_FOTO_CARICA.indexOf(file.type) < 0) return { errore: 'si caricano solo foto JPEG, PNG o WEBP' };
  if(file.size > LIMITE_FOTO_CARICA) return { errore: 'foto troppo grande (oltre 10 MB)' };
  const pren = await dbCarica.rpc('prenota_foto_link', { p_token: CARICA_TOKEN, p_posizione_id: posizione || null, p_tipo: file.type, p_dimensione: file.size });
  if(pren.error) return { errore: pren.error.message, chiuso: pren.error.code === '28000' };
  const up = await dbCarica.storage.from('commesse-documenti').upload(pren.data.percorso, file, { upsert: false, contentType: file.type });
  if(up.error) return { errore: 'non caricata, riprova' };
  const conf = await dbCarica.rpc('conferma_foto_link', { p_token: CARICA_TOKEN, p_foto_id: pren.data.foto_id });
  if(conf.error) return { errore: conf.error.message, chiuso: conf.error.code === '28000' };
  return { ok: true };
}

async function caricaFotoLink(input) {
  const foto = Array.from(input.files || []);
  if(!foto.length || caricaInCorso) return;
  const sel = ge('carica-posizione');
  const posizione = sel ? sel.value : '';
  const esito = ge('carica-esito');
  const errori = [];
  let ok = 0;
  caricaInCorso = true;
  input.disabled = true;
  if(sel) sel.disabled = true;
  for(let i = 0; i < foto.length; i++) {
    esito.innerHTML = '<div class="al2 i" style="margin:0">⏳ Foto ' + (i + 1) + ' di ' + foto.length + '...</div>';
    let r;
    try { r = await inviaFotoLink(foto[i], posizione); } catch(e) { r = { errore: 'non caricata, riprova' }; }
    if(r.chiuso) { caricaInCorso = false; caricaLinkNonValido(); return; }
    if(r.ok) { ok++; caricaFatte++; } else errori.push((foto[i].name || 'foto') + ': ' + r.errore);
  }
  caricaInCorso = false;
  input.disabled = false;
  input.value = '';
  if(sel) sel.disabled = false;
  esito.innerHTML = (ok ? '<div class="al2 ok" data-carica-ok style="margin:0 0 8px">✅ ' + (ok === 1 ? '1 foto inviata' : ok + ' foto inviate') + (caricaFatte > ok ? ' (' + caricaFatte + ' in tutto)' : '') + '</div>' : '') +
    errori.map(function(e) { return '<div class="al2 e" style="margin:0 0 6px">' + esc(e) + '</div>'; }).join('');
}

function toggleNavMobile() {
  const nav = ge('nav');
  const btn = ge('nav-toggle');

  nav.classList.toggle('mobile-open');

  const aperto = nav.classList.contains('mobile-open');
  btn.setAttribute('aria-expanded', aperto ? 'true' : 'false');
  btn.textContent = aperto ? '✕ Chiudi' : '☰ Menu';
  ripristinaPosizionePagina();
}

function chiudiNavMobile() {
  const nav = ge('nav');
  const btn = ge('nav-toggle');

  if (!nav || !btn) return;

  nav.classList.remove('mobile-open');
  btn.setAttribute('aria-expanded', 'false');
  btn.textContent = '☰ Menu';
  ripristinaPosizionePagina();
}

function buildNav() {
  const tabs = NAV[ROLE] || NAV.tecnico;
  const c = ge('ntabs');

  c.innerHTML = '';

  tabs.forEach((t, i) => {
    const b = document.createElement('button');

    b.className = 'nb' + (i === 0 ? ' on' : '');
    b.textContent = t.l;

    b.onclick = () => {
      gotoPage(t.id);
      document.querySelectorAll('.nb').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      chiudiNavMobile();
    };

    c.appendChild(b);
  });
}

// Fine portale

// Pagine accessibili per ruolo
const PAGINE_RUOLO = {
  titolare:       ['dashboard','calendario','piano-mensile','trattative','preventivi-titolare','preventivo-detail','progetti-da-preventivare','presidi','workflow','interventi','clienti','documenti','fatture','catalogo','impostazioni','cliente-detail','progetto-detail','fornitore-detail', 'tecnico','sopralluogo','commesse','commessa-detail','team-subappalti','scheda-documenti','ore-cantiere','decisioni','report-venerdi','richieste-acquisto','gare','info'],
  capo_tecnico:   ['dashboard','calendario','calendario-team','piano-mensile','presidi','interventi','tecnico','clienti','documenti','cliente-detail','commesse','commessa-detail','team-subappalti','scheda-documenti','ore-cantiere','richieste-acquisto','info'],
  segreteria:     ['dashboard','calendario','workflow','presidi','interventi','tecnico','clienti','documenti','fatture','catalogo','cliente-detail', 'fornitore-detail','commesse','commessa-detail','team-subappalti','scheda-documenti','richieste-acquisto','gare','info'],
  contabile:      ['dashboard','workflow','fatture','documenti','catalogo','info'],
  tecnico:        ['dashboard','calendario-tec','tecnico','presidi','documenti','info'], // presidi: consultazione (js/68, sql/257)
  commerciale:    ['dashboard','progetti-da-preventivare', 'preventivi', 'fornitori', 'fornitore-detail','preventivo-detail','clienti','documenti','progetto-detail','fatture','catalogo','cliente-detail', 'richieste-acquisto','gare','info','commesse','commessa-detail'],
  rappresentante: ['dashboard','dashboard-rapp','calendario-appuntamenti','clienti', 'progetti', 'presidi','trattative','preventivi-rapp','cliente-detail','progetto-detail','catalogo', 'info','commesse','commessa-detail'],
  ingegnere:      ['dashboard','calendario-ingegnere','verifiche-tecniche','documenti', 'certificati-ingegnere','progetto-detail','cliente-detail','info'],
  
};
// F13.3: il titolare (e l'informatico, che ha ROLE 'titolare') apre anche le
// pagine di lavoro degli altri ruoli, così fa rilievi, verifiche e preventivi
// con il suo nome senza "Entra come". Non entrano nel menu (NAV in js/01): si
// aprono dai collegamenti delle pagine (es. "← Fornitori" nella scheda
// fornitore) e dalla guida Info (info-tit-8).
['fornitori', 'progetti', 'verifiche-tecniche', 'preventivi'].forEach(function(pagina) {
  if (!PAGINE_RUOLO.titolare.includes(pagina)) PAGINE_RUOLO.titolare.push(pagina);
});
// L’ingegnere può consultare clienti e relative schede, senza modificarli.
if (!PAGINE_RUOLO.ingegnere.includes('clienti')) {
  PAGINE_RUOLO.ingegnere.push('clienti');
}

if (!PAGINE_RUOLO.ingegnere.includes('cliente-detail')) {
  PAGINE_RUOLO.ingegnere.push('cliente-detail');
}

function canAccessPage(id) {
  if(!ROLE) return false;
  var allowed = PAGINE_RUOLO[ROLE] || [];
  return allowed.indexOf(id) !== -1;
}


// Pagina Info: mostra la guida del ruolo (id "guida-<ROLE>"; l'informatico
// ha ROLE 'titolare' e vede quella del titolare). L'indice in cima alla guida
// (.guida-indice) si costruisce dai suoi <h4 id="info-...">.
// Il titolare (e l'informatico) sceglie anche la guida degli altri ruoli,
// per esempio per leggerla o stamparla per la segreteria.
function loadInfo(ruoloGuida) {
  document.querySelectorAll('.guida-ruolo').forEach(function(guida) {
    guida.style.display = 'none';
  });

  const scelta = ge('info-scegli-guida');
  const boxScelta = ge('info-scegli-guida-box');
  const puoScegliere = ROLE === 'titolare';
  if (boxScelta) boxScelta.style.display = puoScegliere ? '' : 'none';
  const ruolo = (puoScegliere && typeof ruoloGuida === 'string' && ruoloGuida) ? ruoloGuida : ROLE;
  if (scelta && puoScegliere) scelta.value = ruolo;

  const guidaAttiva = ge('guida-' + ruolo);
  let avviso = ge('info-nessuna-guida');

  if (guidaAttiva) {
    if (avviso) avviso.style.display = 'none';
    guidaAttiva.style.display = 'block';
    ge('info-titolo').textContent =
      guidaAttiva.getAttribute('data-titolo') || 'Informazioni';
    costruisciIndiceGuida(guidaAttiva);
    // F24.3 (js/191): novità del ruolo con la data, riquadro del gestionale fermo
    if (typeof riempiNovitaGuida === 'function') riempiNovitaGuida(guidaAttiva, ruolo);
  } else {
    // Non si svuota #info-contenuto: le guide degli altri ruoli restano
    // (un nuovo login nella stessa pagina deve ritrovarle).
    ge('info-titolo').textContent = 'Informazioni';
    if (!avviso) {
      avviso = document.createElement('div');
      avviso.id = 'info-nessuna-guida';
      avviso.className = 'al2';
      avviso.textContent = 'Nessuna guida disponibile per questo ruolo.';
      ge('info-contenuto').prepend(avviso);
    }
    avviso.style.display = '';
    if (typeof aggiornaRiquadroEmergenza === 'function') aggiornaRiquadroEmergenza();
  }
}

function costruisciIndiceGuida(guida) {
  const box = guida.querySelector('.guida-indice');
  if (!box || box.dataset.pronto) return;
  const sezioni = guida.querySelectorAll('h4[id]');
  if (!sezioni.length) { box.style.display = 'none'; return; }
  box.innerHTML = '<div class="guida-indice-titolo">In questa guida</div><ul>' +
    Array.prototype.map.call(sezioni, function(h) {
      return '<li><a href="#' + esc(h.id) + '" data-sezione="' + esc(h.id) +
        '" onclick="return vaiSezioneGuida(this.dataset.sezione)">' + esc(h.textContent.trim()) + '</a></li>';
    }).join('') + '</ul>';
  box.dataset.pronto = '1';
}

function vaiSezioneGuida(id) {
  const h = ge(id);
  if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return false;
}

function gotoPage(id){
  // Controllo accessi
  if(!canAccessPage(id)) {
    toast('Non hai accesso a questa sezione', 'err');
    return;
  }
  // Chiudi tutti i modal aperti
  document.querySelectorAll('.mbg.on').forEach(function(m){ m.classList.remove('on'); });
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('on'));
  const pg=ge('pg-'+id);if(pg)pg.classList.add('on');
  if(id==='interventi')loadOdl();
  if(id==='clienti')loadCli();
  if(id==='documenti'){loadDocs();var b=ge('btn-nuovo-ddt');if(b)b.style.display='';}
  if(id==='presidi')loadPresidi();
  if(id==='impostazioni')loadTeam();
  if(id==='workflow')loadWorkflow();
  if(id==='calendario-appuntamenti'){loadAppuntamentiCommerciali();}
  if(id==='calendario')loadCalendario();
  if(id==='calendario-tec'){loadCalendarioTecnico();}
  if(id==='calendario-team'){loadCalendarioTeam();}
  if(id==='piano-mensile'){var n=new Date();_pianoAnno=n.getFullYear();_pianoMese=n.getMonth()+1;aggiornaPianoLabel();loadPianificazioneMensile(_pianoAnno,_pianoMese);}
  if(id==='dashboard-rapp')loadDashRappresentante();
  if(id==='preventivi-rapp')loadPreventiviRappresentante();
  if(id==='calendario-ingegnere')loadCalendarioIngegnere();
  if(id === 'certificati-ingegnere') {loadCertificatiIngegnere();}
  if(id==='verifiche-tecniche')loadVerificheTecniche();
  if(id==='progetti'){loadPaginaProgetti();}
  if(id==='progetti-da-preventivare') loadProgettiDaPreventivare();
  if(id==='preventivi') loadPreventivi();
  if(id==='preventivi-titolare') loadPreventiviTitolare();
  if(id==='trattative')loadTrattative();
  if(id==='catalogo'){loadPaginaCatalogo();var _ba=ge('btn-add-prodotto');if(_ba)_ba.style.display=(ROLE==='titolare')?'':'none';var _bi=ge('btn-import-excel');if(_bi)_bi.style.display=(ROLE==='titolare')?'':'none';}
  if(id==='fatture'){loadFatture();}
  if(id==='tecnico'){loadOdlTecnico(); loadStoricoInterventiTecnico();}
  if(id==='fornitori')loadFornitori();
  if(id==='commesse')loadCommesse(); // F5.3, js/26
  if(id==='team-subappalti')loadTeamSubappalti(); // F7.1, js/30
  if(id==='ore-cantiere')loadOreCantiere(); // riepilogo ore, js/49
  if(id==='richieste-acquisto'&&typeof loadRichiesteAcquisto==='function')loadRichiesteAcquisto(); // richieste di acquisto, js/74 (sql/268)
  if(id==='gare'&&typeof loadGare==='function')loadGare(); // gare, js/77 (sql/113)
  if(id==='decisioni'&&typeof loadDecisioni==='function')loadDecisioni(); // F14.7, js/60
  if(id==='report-venerdi'&&typeof loadReportVenerdi==='function')loadReportVenerdi(); // F24.2, js/190
  if(id==='preventivazione') loadPreventivazione();
  if(id==='sopralluogo' && ROLE!=='rappresentante' && ROLE!=='titolare'){toast('Accesso non consentito','err');return;}
  if(id === 'info') loadInfo();
  window.scrollTo(0,0);
}

async function caricaAvvisoProgettiDaPreventivareCommerciale() {
  ricordaPosizionePagina();
  if (ROLE !== 'commerciale') return;

  const box = ge('com-avviso-progetti');
  if (!box) return;

  const chiaveLetti = `progetti_da_preventivare_letti_${ME.id}`;

  let idGiaLetti = [];

  try {
    const salvati = JSON.parse(
      localStorage.getItem(chiaveLetti) || '[]'
    );

    idGiaLetti = Array.isArray(salvati) ? salvati : [];
  } catch {
    idGiaLetti = [];
  }

  const giaLetti = new Set(idGiaLetti);

  const { data: progetti, error } = await db
    .from('progetti_tecnici')
    .select('id')
    .in('stato', [
      'inviato_a_commerciale',
      'pronto_per_preventivo', 
      'in_preventivazione'
    ]);

  if (error) {
    console.error(
      'Errore lettura notifiche progetti:',
      error.message
    );
    box.innerHTML = '';
    return;
  }

    // Mostra solo i progetti che NON hanno ancora un preventivo reale collegato.
  const idsProgetti = (progetti || []).map(function(progetto) {
    return progetto.id;
  });

  let preventiviCollegati = [];

  if (idsProgetti.length) {
    const { data: righePreventivi, error: errorePreventivi } = await db
      .from('preventivi')
      .select('progetto_tecnico_id')
      .in('progetto_tecnico_id', idsProgetti);

    if (errorePreventivi) {
      box.innerHTML =
        '<div class="al2 e">Errore controllo preventivi: ' +
        esc(errorePreventivi.message) +
        '</div>';
      return;
    }

    preventiviCollegati = righePreventivi || [];
  }

  const progettiConPreventivo = new Set(
    preventiviCollegati
      .map(function(preventivo) {
        return preventivo.progetto_tecnico_id;
      })
      .filter(Boolean)
  );

  const progettiDaPreventivare = (progetti || []).filter(function(progetto) {
    return !progettiConPreventivo.has(progetto.id);
  });


  const nuovi = progettiDaPreventivare.filter(function(progetto) {
    return !giaLetti.has(progetto.id);
  });

  if (!nuovi.length) {
    box.innerHTML = '';
    return;
  }

  const testo = nuovi.length === 1
    ? 'Hai 1 nuovo progetto da preventivare'
    : `Hai ${nuovi.length} nuovi progetti da preventivare`;

  box.innerHTML = `
    <button
      class="rap-primary"
      style="background:#b91c1c;margin:14px 0"
      onclick="apriProgettiDaPreventivareDaDashboard()"
    >
      <span class="ico">📐</span>

      <span class="body">
        <span class="title">${testo}</span>
        <span class="sub">
          Il rappresentante ha inviato un progetto tecnico da controllare.
        </span>
      </span>

      <span class="chev">›</span>
    </button>
  `;
}

async function apriProgettiDaPreventivareDaDashboard() {
  ricordaPosizionePagina();
  if (ROLE !== 'commerciale') return;

  const box = ge('com-avviso-progetti');

  if (box) {
    box.innerHTML = '';
  }

  const chiaveLetti = `progetti_da_preventivare_letti_${ME.id}`;

  const { data: progetti, error } = await db
    .from('progetti_tecnici')
    .select('id')
    .in('stato', [
      'inviato_a_commerciale',
      'pronto_per_preventivo'
    ]);

  if (!error) {
    let idGiaLetti = [];

    try {
      const salvati = JSON.parse(
        localStorage.getItem(chiaveLetti) || '[]'
      );

      idGiaLetti = Array.isArray(salvati) ? salvati : [];
    } catch {
      idGiaLetti = [];
    }

    const tuttiGliId = [
      ...new Set([
        ...idGiaLetti,
        ...(progetti || []).map(function(progetto) {
          return progetto.id;
        })
      ])
    ];

    localStorage.setItem(
      chiaveLetti,
      JSON.stringify(tuttiGliId)
    );
  }

  gotoPage('progetti-da-preventivare');
}

async function loadDashCommerciale() {
  const ora = new Date().getHours();
  const saluto = ora < 12
    ? 'Buongiorno'
    : ora < 18
      ? 'Buon pomeriggio'
      : 'Buonasera';

  ge('com-greet-nome').textContent =
    saluto + ', ' + (ME.nome || '');

  ge('com-greet-data').textContent =
    new Date().toLocaleDateString('it-IT', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });

  // F6.2: consumabili e noli da procurare (js/28, solo con sql/31)
  if (typeof caricaRichiesteIntegrazioneDashboard === 'function') {
    caricaRichiesteIntegrazioneDashboard().catch(function(e){ console.warn('caricaRichiesteIntegrazioneDashboard:', e); });
  }
  // F8.5: lavori extra da preventivare (js/36, solo con sql/38)
  if (typeof caricaLavoriExtraDashboard === 'function') {
    caricaLavoriExtraDashboard().catch(function(e){ console.warn('caricaLavoriExtraDashboard:', e); });
  }

  const [
    progettiRicevutiRes,
    progettiLavorazioneRes,
    fornitoriRes,
    clientiRes
  ] = await Promise.all([
    db
      .from('progetti_tecnici')
      .select('id,titolo,tipologia,creato_il,clienti(ragione_sociale)')
      .in('stato', [
  'inviato_a_commerciale',
  'pronto_per_preventivo'
])
      .order('creato_il', { ascending: false }),

    db
      .from('progetti_tecnici')
      .select('id,titolo,tipologia,aggiornato_il,clienti(ragione_sociale)')
      .eq('stato', 'in_preventivazione')
      .order('aggiornato_il', { ascending: false }),

    db
      .from('fornitori')
      .select('id', { count: 'exact', head: true })
      .eq('attivo', true),

    db
      .from('clienti')
      .select('id', { count: 'exact', head: true })
      .eq('stato', 'attivo')
      .is('eliminato_il', null)
  ]);

  const progetti = progettiRicevutiRes.data || [];
  const progettiInLavorazione = progettiLavorazioneRes.data || [];

  ge('com-k-da-preventivare').textContent = progetti.length;
  ge('com-k-in-lavorazione').textContent = progettiInLavorazione.length;
  ge('com-k-fornitori').textContent = fornitoriRes.count || 0;
  ge('com-k-clienti').textContent = clientiRes.count || 0;

  const lista = ge('com-progetti-ricevuti');

  if (!progetti.length) {
    lista.innerHTML = `
      <div class="empty">
        ✅ Nessun progetto in attesa di preventivo.
      </div>
    `;
  } else {
    lista.innerHTML = progetti.slice(0, 5).map(function(progetto) {
      const data = progetto.creato_il
        ? new Date(progetto.creato_il).toLocaleString('it-IT', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          })
        : '—';

      return `
        <div style="padding:11px 0;border-bottom:1px solid var(--bo);display:flex;justify-content:space-between;gap:10px;align-items:center">
          <div>
            <div style="font-size:13px;font-weight:600">
              ${esc(progetto.titolo || 'Progetto tecnico')}
            </div>

            <div style="font-size:12px;color:var(--m);margin-top:3px">
              ${esc(progetto.clienti?.ragione_sociale || 'Cliente non indicato')}
              · ${esc(progetto.tipologia || 'Tipologia non indicata')}
              · ricevuto il ${data}
            </div>
          </div>

          <button
            class="btn sm info"
            onclick="gotoPage('progetti-da-preventivare')"
          >
            Gestisci
          </button>
        </div>
      `;
    }).join('');
  }

  const listaLavorazione = ge('com-progetti-lavorazione');

  if (!progettiInLavorazione.length) {
    listaLavorazione.innerHTML = `
      <div class="empty">
        Nessuna preventivazione attualmente in corso.
      </div>
    `;
  } else {
    listaLavorazione.innerHTML =
      progettiInLavorazione.slice(0, 5).map(function(progetto) {
        return `
          <div style="padding:11px 0;border-bottom:1px solid var(--bo);display:flex;justify-content:space-between;gap:10px;align-items:center">
            <div>
              <div style="font-size:13px;font-weight:600">
                ${esc(progetto.titolo || 'Progetto tecnico')}
              </div>

              <div style="font-size:12px;color:var(--m);margin-top:3px">
                ${esc(progetto.clienti?.ragione_sociale || 'Cliente non indicato')}
                · ${esc(progetto.tipologia || 'Tipologia non indicata')}
              </div>
            </div>

            <button
              class="btn sm info"
              onclick="gotoPage('preventivi')"
            >
              Continua
            </button>
          </div>
        `;
      }).join('');
  }

  await renderCalendarioCommerciale();
  await caricaAvvisoProgettiDaPreventivareCommerciale();
}
var comCalAnno = new Date().getFullYear();
var comCalMese = new Date().getMonth();

function calCommercialePrev() {
  comCalMese--;

  if (comCalMese < 0) {
    comCalMese = 11;
    comCalAnno--;
  }

  renderCalendarioCommerciale();
}

function calCommercialeNext() {
  comCalMese++;

  if (comCalMese > 11) {
    comCalMese = 0;
    comCalAnno++;
  }

  renderCalendarioCommerciale();
}

async function renderCalendarioCommerciale() {
  const box = ge('com-mini-calendario');
  const titolo = ge('com-cal-title');

  if (!box) return;

  const mesi = [
    'Gennaio', 'Febbraio', 'Marzo', 'Aprile',
    'Maggio', 'Giugno', 'Luglio', 'Agosto',
    'Settembre', 'Ottobre', 'Novembre', 'Dicembre'
  ];

  titolo.textContent = mesi[comCalMese] + ' ' + comCalAnno;
  box.innerHTML = '<div class="load">Caricamento calendario...</div>';

  const inizio = dataLocaleIng(new Date(comCalAnno, comCalMese, 1));
  const fine = dataLocaleIng(new Date(comCalAnno, comCalMese + 1, 0));

  const { data, error } = await db
    .from('calendario_personale')
    .select('id,titolo,data,ora_inizio,ora_fine,tipo,descrizione')
    .eq('utente_id', ME.id)
    .gte('data', inizio)
    .lte('data', fine)
    .order('data')
    .order('ora_inizio');

  if (error) {
    box.innerHTML = `
      <div style="grid-column:1/-1;padding:12px;color:var(--r)">
        Errore calendario: ${esc(error.message)}
      </div>
    `;
    return;
  }

  calIngDati = data || [];

  const perData = {};

  calIngDati.forEach(function(attivita) {
    if (!perData[attivita.data]) {
      perData[attivita.data] = [];
    }

    perData[attivita.data].push(attivita);
  });

  const giorniSettimana = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];

  let html = giorniSettimana.map(function(giorno) {
    return `<div class="cal-head">${giorno}</div>`;
  }).join('');

  const primoGiorno = new Date(comCalAnno, comCalMese, 1);
  const spaziIniziali = (primoGiorno.getDay() + 6) % 7;
  const giorniDelMese = new Date(comCalAnno, comCalMese + 1, 0).getDate();
  const oggi = dataLocaleIng(new Date());

  for (let i = 0; i < spaziIniziali; i++) {
    html += '<div class="cal-day other-month"></div>';
  }

  for (let giorno = 1; giorno <= giorniDelMese; giorno++) {
    const dataCorrente = dataLocaleIng(new Date(comCalAnno, comCalMese, giorno));
    const attivitaGiorno = perData[dataCorrente] || [];

    const anteprima = attivitaGiorno.slice(0, 2).map(function(attivita) {
      const ora = attivita.ora_inizio
        ? attivita.ora_inizio.slice(0, 5) + ' '
        : '';

      return `
        <div class="cal-ev ord"
          onclick="event.stopPropagation();modificaAttivitaIngegnere('${attivita.id}')">
          ${ora}${esc(attivita.titolo)}
        </div>
      `;
    }).join('');

    const altre = attivitaGiorno.length > 2
      ? `<div class="cal-ev ord">+${attivitaGiorno.length - 2} altre</div>`
      : '';

    html += `
      <div class="cal-day ${dataCorrente === oggi ? 'today' : ''}"
        onclick="apriNuovaAttivitaCommerciale('${dataCorrente}')">

        <div class="cal-day-n">${giorno}</div>
        ${anteprima}
        ${altre}
      </div>
    `;
  }

  box.innerHTML = html;
}

