// ── CATALOGO & DDT ───────────────────────────────────────────
var RUOLI_PREZZI = ['titolare','commerciale','segreteria','contabile','rappresentante'];
var _catalogo = [];
var _ddtRighe = [];
var _ddtSearchTimeout = null;

async function loadCatalogo() {
  if(_catalogo.length > 0) return _catalogo;
  // A pagine da 1000: Supabase ne restituisce al massimo 1000 per richiesta
  // e il catalogo ne ha di più (1.364 il 03/12/2026). Ordine per codice e id
  // perché le pagine non si sovrappongano.
  var tutti = [], da = 0, PAGINA = 1000;
  while (true) {
    var res = await db.from('prodotti_catalogo').select('*').eq('attivo', true)
      .order('codice').order('id').range(da, da + PAGINA - 1);
    if (res.error) { console.warn('Catalogo: lettura non riuscita', res.error.message); break; }
    tutti = tutti.concat(res.data || []);
    if (!res.data || res.data.length < PAGINA) break;
    da += PAGINA;
  }
  _catalogo = tutti;
  return _catalogo;
}

function canSeePrezzi() {
  return RUOLI_PREZZI.indexOf(ROLE) !== -1;
}

// openM (js/01) chiama initDDTModal aprendo 'm-ddt'.
async function initDDTModal() {
  // Popola clienti
  var sel = ge('ddt-cli');
  if(sel) {
    sel.innerHTML = '<option value="">Seleziona...</option>' +
      CLIS.map(function(c) { return '<option value="' + c.id + '">' + esc(c.ragione_sociale) + '</option>'; }).join('');
    sel.onchange = function() { caricaSediDDT(this.value); };
  }
  // Popola OdL
  var odlSel = ge('ddt-odl');
  if(odlSel) {
    odlSel.innerHTML = '<option value="">Nessuno</option>' +
      ODLS.map(function(o) {
        var cli = o.clienti && o.clienti.ragione_sociale ? o.clienti.ragione_sociale : '';
        return '<option value="' + o.id + '">#' + (o.numero||'—') + ' ' + cli + '</option>';
      }).join('');
  }
  // Data di oggi
  var dEl = ge('ddt-data'); if(dEl) dEl.value = new Date().toISOString().split('T')[0];
  // Reset righe
  _ddtRighe = [];
  renderRigheDDT();
  // Precarica catalogo
  await loadCatalogo();
}

function cercaProdottoDDT() {
  clearTimeout(_ddtSearchTimeout);
  _ddtSearchTimeout = setTimeout(function() { _cercaProdottiAsync(); }, 250);
}

async function caricaSediDDT(clienteId) {
  var sel = ge('ddt-luogo');
  if(!sel) return;
  sel.innerHTML = '<option value="">Sede legale (default)</option>';
  if(!clienteId) return;
  // Carica dati cliente (sede legale)
  var rc = await db.from('clienti').select('ragione_sociale, indirizzo_fattura, citta_fattura, cap_fattura, citta, piva').eq('id', clienteId).single();
  if(rc.data) {
    var c = rc.data;
    var sedeLegale = [c.indirizzo_fattura, (c.cap_fattura||'') + ' ' + (c.citta_fattura||c.citta||'')].filter(function(x){return x && x.trim();}).join(', ');
    if(sedeLegale) {
      sel.innerHTML = '<option value="">Sede legale (default)</option>' +
        '<option value="' + sedeLegale + '">' + sedeLegale + '</option>';
    }
  }
  // Carica sedi aggiuntive
  var rs = await db.from('sedi_cliente').select('*').eq('cliente_id', clienteId).order('tipo');
  if(rs.data && rs.data.length) {
    rs.data.forEach(function(s) {
      var addr = [s.indirizzo, (s.cap||'') + ' ' + (s.citta||'')].filter(function(x){return x && x.trim();}).join(', ');
      var label = (s.tipo ? s.tipo + ' — ' : '') + addr;
      var opt = document.createElement('option');
      opt.value = addr;
      opt.textContent = label;
      sel.appendChild(opt);
    });
  }
}

async function _cercaProdottiAsync() {
  var q = (ge("ddt-search-prod").value || "").toLowerCase().trim();
  var resEl = ge("ddt-search-results");
  if (!q || q.length < 2) { resEl.style.display = "none"; return; }
  if (!_catalogo.length) {
    resEl.style.display = "block";
    resEl.innerHTML = "<div style=\"padding:10px;color:var(--m);font-size:13px\">Caricamento catalogo...</div>";
    await loadCatalogo();
  }
  if (!_catalogo.length) {
    resEl.style.display = "block";
    resEl.innerHTML = "<div style=\"padding:10px;color:var(--r);font-size:13px\">Catalogo vuoto. Sincronizza prima da TOLI-FIRE.html</div>";
    return;
  }
  var found = _catalogo.filter(function(p) {
    return p.codice.toLowerCase().includes(q) || p.articolo.toLowerCase().includes(q);
  }).slice(0, 30);
  if (!found.length) {
    resEl.style.display = "block";
    resEl.innerHTML = "<div style=\"padding:10px;color:var(--m);font-size:13px\">Nessun prodotto trovato</div>";
    return;
  }
  var html = "";
  for (var i = 0; i < found.length; i++) {
    var p = found[i];
    var prezzo = canSeePrezzi() ? " <b style=\"color:var(--g)\">\u20ac" + p.prezzo_cliente.toFixed(2) + "</b>" : "";
    var um = p.um ? " (" + p.um + ")" : "";
    html += "<div style=\"padding:8px 12px;cursor:pointer;font-size:13px;border-bottom:0.5px solid var(--bo)\"" +
      " onmouseover=\"this.style.background=&quot;var(--bg)&quot;\"" +
      " onmouseout=\"this.style.background=&quot;&quot;\"" +
      " onclick=\"aggiungiDaCatalogo(&quot;" + p.id + "&quot;)\">" +
      "<span style=\"font-family:monospace;font-size:11px;color:var(--m)\">" + p.codice + "</span> " +
      p.articolo + um + prezzo + "</div>";
  }
  resEl.style.display = "block";
  resEl.innerHTML = html;
}

async function aggiungiDaCatalogo(prodId) {
  var prod = _catalogo.find(function(p) { return p.id === prodId; });
  if(!prod) return;
  _ddtRighe.push({
    prodotto_id: prod.id,
    codice: prod.codice,
    descrizione: prod.articolo,
    um: prod.um || '',
    quantita: 1,
    prezzo_unitario: prod.prezzo_cliente || 0,
    _prod: prod
  });
  ge('ddt-search-prod').value = '';
  ge('ddt-search-results').style.display = 'none';
  renderRigheDDT();
}

function aggiungiRigaManuale() {
  _ddtRighe.push({
    prodotto_id: null,
    codice: '',
    descrizione: '',
    um: '',
    quantita: 1,
    prezzo_unitario: 0
  });
  renderRigheDDT();
}

function rimuoviRiga(i) {
  _ddtRighe.splice(i, 1);
  renderRigheDDT();
}

function aggiornaRiga(i, campo, valore) {
  _ddtRighe[i][campo] = campo === 'quantita' || campo === 'prezzo_unitario' ? parseFloat(valore)||0 : valore;
  aggiornaRigaCalcolo(i);
}

function aggiornaRigaCalcolo(i) {
  var el = ge('riga-tot-' + i);
  if(el) {
    var r = _ddtRighe[i];
    var tot = (r.quantita||0) * (r.prezzo_unitario||0);
    el.textContent = '€ ' + tot.toFixed(2);
  }
  aggiornaTotaleDDT();
}

function aggiornaTotaleDDT() {
  var tot = _ddtRighe.reduce(function(s, r) { return s + (r.quantita||0)*(r.prezzo_unitario||0); }, 0);
  var el = ge('ddt-totale'); if(el) el.textContent = tot.toFixed(2);
}

function renderRigheDDT() {
  var el = ge('ddt-righe-list'); if(!el) return;
  if(!_ddtRighe.length) {
    el.innerHTML = '<div style="text-align:center;padding:16px;color:var(--m);font-size:13px">Nessuna riga. Cerca un prodotto o aggiungi una riga manuale.</div>';
    aggiornaTotaleDDT();
    return;
  }
  var mostraPrezzi = canSeePrezzi();
  el.innerHTML = '<table style="width:100%;border-collapse:collapse;font-size:12px">' +
    '<thead><tr style="background:var(--bg)">' +
    '<th style="padding:6px 8px;text-align:left;font-weight:500;color:var(--m)">Codice</th>' +
    '<th style="padding:6px 8px;text-align:left;font-weight:500;color:var(--m)">Descrizione</th>' +
    '<th style="padding:6px 8px;text-align:left;font-weight:500;color:var(--m)">UM</th>' +
    '<th style="padding:6px 8px;text-align:center;font-weight:500;color:var(--m)">Qta</th>' +
    (mostraPrezzi ? '<th style="padding:6px 8px;text-align:right;font-weight:500;color:var(--m)">Prezzo €</th>' : '') +
    (mostraPrezzi ? '<th style="padding:6px 8px;text-align:right;font-weight:500;color:var(--m)">Totale</th>' : '') +
    '<th style="padding:6px 8px"></th>' +
    '</tr></thead><tbody>' +
    _ddtRighe.map(function(r, i) {
      return '<tr style="border-bottom:0.5px solid var(--bo)">' +
        '<td style="padding:4px 8px"><input type="text" value="' + (r.codice||'') + '" placeholder="Codice" style="width:80px;padding:4px 6px;border:0.5px solid var(--bo);border-radius:4px;font-size:12px" onchange="aggiornaRiga(' + i + ',\'codice\',this.value)"></td>' +
        '<td style="padding:4px 8px"><input type="text" value="' + (esc(r.descrizione)||'').replace(/"/g,'&quot;') + '" placeholder="Descrizione" style="width:100%;padding:4px 6px;border:0.5px solid var(--bo);border-radius:4px;font-size:12px" onchange="aggiornaRiga(' + i + ',\'descrizione\',this.value)"></td>' +
        '<td style="padding:4px 8px"><input type="text" value="' + (r.um||'') + '" placeholder="UM" style="width:50px;padding:4px 6px;border:0.5px solid var(--bo);border-radius:4px;font-size:12px" onchange="aggiornaRiga(' + i + ',\'um\',this.value)"></td>' +
        '<td style="padding:4px 8px;text-align:center"><input type="number" value="' + (r.quantita||1) + '" min="0" style="width:60px;padding:4px 6px;border:0.5px solid var(--bo);border-radius:4px;font-size:12px;text-align:center" oninput="aggiornaRiga(' + i + ',\'quantita\',this.value)"></td>' +
        (mostraPrezzi ? '<td style="padding:4px 8px;text-align:right"><input type="number" value="' + (r.prezzo_unitario||0).toFixed(2) + '" min="0" step="0.01" style="width:70px;padding:4px 6px;border:0.5px solid var(--bo);border-radius:4px;font-size:12px;text-align:right" oninput="aggiornaRiga(' + i + ',\'prezzo_unitario\',this.value)"></td>' : '') +
        (mostraPrezzi ? '<td style="padding:4px 8px;text-align:right;font-weight:500" id="riga-tot-' + i + '">€ ' + ((r.quantita||1)*(r.prezzo_unitario||0)).toFixed(2) + '</td>' : '') +
        '<td style="padding:4px 8px"><button class="btn sm" style="color:var(--r);padding:3px 8px" onclick="rimuoviRiga(' + i + ')">✕</button></td>' +
        '</tr>';
    }).join('') +
    '</tbody></table>';
  aggiornaTotaleDDT();
}

function apriNuovoDDT() {
  ge('ddt-id').value = '';
  ge('ddt-modal-title').textContent = 'Nuovo DDT';
  ge('ddt-save-btn').textContent = 'Crea DDT';
  ge('ddt-causale').value = '';
  ge('ddt-note').value = '';
  ge('ddt-luogo').value = '';
  ge('ddt-search-prod').value = '';
  openM('m-ddt');
}

async function modificaDDT(ddtId) {
  if (ROLE !== 'segreteria' && ROLE !== 'titolare') {
    toast('Non hai i permessi per modificare il DDT', 'err');
    return;
  }

  var res = await db
    .from('ddt')
    .select('id, numero, cliente_id, data_emissione, causale, note, odl_id, luogo_consegna')
    .eq('id', ddtId)
    .single();

  if (res.error) {
    toast('Errore caricamento DDT: ' + res.error.message, 'err');
    return;
  }

  var righeRes = await db
    .from('ddt_righe')
    .select('id, prodotto_id, codice, descrizione, um, quantita, prezzo_unitario')
    .eq('ddt_id', ddtId)
    .order('id');

  if (righeRes.error) {
    toast('Errore caricamento righe: ' + righeRes.error.message, 'err');
    return;
  }

  var ddt = res.data;

  await initDDTModal();

  ge('ddt-id').value = ddt.id;
  ge('ddt-modal-title').textContent = 'Modifica DDT n. ' + (ddt.numero || '—');
  ge('ddt-save-btn').textContent = 'Salva modifiche';

  ge('ddt-cli').value = ddt.cliente_id || '';
  ge('ddt-data').value = ddt.data_emissione || '';
  ge('ddt-causale').value = ddt.causale || '';
  ge('ddt-note').value = ddt.note || '';
  ge('ddt-odl').value = ddt.odl_id || '';

  await caricaSediDDT(ddt.cliente_id);

  if (ddt.luogo_consegna) {
    var luogoEsiste = Array.from(ge('ddt-luogo').options)
      .some(function(opzione) { return opzione.value === ddt.luogo_consegna; });

    if (!luogoEsiste) {
      var opzione = document.createElement('option');
      opzione.value = ddt.luogo_consegna;
      opzione.textContent = ddt.luogo_consegna;
      ge('ddt-luogo').appendChild(opzione);
    }

    ge('ddt-luogo').value = ddt.luogo_consegna;
  }

  _ddtRighe = (righeRes.data || []).map(function(riga) {
    return {
      prodotto_id: riga.prodotto_id || null,
      codice: riga.codice || '',
      descrizione: riga.descrizione || '',
      um: riga.um || '',
      quantita: Number(riga.quantita) || 1,
      prezzo_unitario: Number(riga.prezzo_unitario) || 0
    };
  });

  renderRigheDDT();
  mostraFinestra('m-ddt'); // DDT già compilato: senza initDDTModal
}

async function saveDdt() {
  var cid = v('ddt-cli');
  var data = v('ddt-data');
  var ddtId = v('ddt-id');
  var inModifica = !!ddtId;

  if (!cid || !data) {
    toast('Cliente e data obbligatori', 'err');
    return;
  }

  if (!_ddtRighe.length) {
    toast('Aggiungi almeno una riga', 'err');
    return;
  }

  var payload = {
    cliente_id: cid,
    data_emissione: data,
    causale: v('ddt-causale') || null,
    note: v('ddt-note') || null,
    odl_id: v('ddt-odl') || null,
    luogo_consegna: v('ddt-luogo') || null
  };

  Object.keys(payload).forEach(function(k) {
    if (payload[k] === null) delete payload[k];
  });

  // F20.11 (sql/179, js/129): conto lavorazione, commessa e subappaltatore
  if (typeof campiContoLavorazioneDDT === 'function') {
    var conto = campiContoLavorazioneDDT();
    if (conto === null) return;
    Object.assign(payload, conto);
  }

  var res;

  if (inModifica) {
    res = await db
      .from('ddt')
      .update(payload)
      .eq('id', ddtId)
      .select()
      .single();
  } else {
    payload.tecnico_id = ME.id;
    res = await db
      .from('ddt')
      .insert(payload)
      .select()
      .single();
  }

  if (res.error) {
    toast('Errore DDT: ' + res.error.message, 'err');
    return;
  }

  ddtId = res.data.id;

  if (inModifica) {
    var eliminaRighe = await db
      .from('ddt_righe')
      .delete()
      .eq('ddt_id', ddtId);

    if (eliminaRighe.error) {
      toast('Errore aggiornamento righe: ' + eliminaRighe.error.message, 'err');
      return;
    }
  }

  var righePayload = _ddtRighe.map(function(r) {
    return {
      ddt_id: ddtId,
      prodotto_id: r.prodotto_id || null,
      codice: r.codice || null,
      descrizione: r.descrizione || '—',
      um: r.um || null,
      quantita: r.quantita || 1,
      prezzo_unitario: canSeePrezzi() ? (r.prezzo_unitario || 0) : 0
    };
  });

  var resRighe = await db.from('ddt_righe').insert(righePayload);

  if (resRighe.error) {
    toast('Errore righe: ' + resRighe.error.message, 'err');
    return;
  }

  closeM('m-ddt');
  await loadDocs();

  toast(inModifica ? 'DDT aggiornato' : 'DDT creato', 'ok');

  if (!inModifica && confirm('DDT creato! Vuoi stampare/scaricare il PDF?')) {
    await stampaDDT(ddtId);
  }
}

// datiPortale: {ddt, righe} già letti dal portale clienti con la RPC
// portale_ddt (js/02 scaricaDDTPortale); senza, legge dal database.
async function stampaDDT(ddtId, datiPortale) {
  try {
    await caricaLibreriePDF();
    var ddt, righe;
    if(datiPortale) {
      ddt = datiPortale.ddt;
      righe = datiPortale.righe || [];
    } else {
      // Carica dati DDT
      var res = await db.from('ddt')
        .select('id, numero, data_emissione, causale, note, luogo_consegna, clienti(ragione_sociale, piva, codice_fiscale, indirizzo_fattura, citta_fattura, cap_fattura, citta), ordini_lavoro(numero)')
        .eq('id', ddtId).single();
      if(res.error) throw res.error;
      ddt = res.data;

      // Carica righe
      var res2 = await db.from('ddt_righe').select('*').eq('ddt_id', ddtId).order('id');
      if(res2.error) throw res2.error;
      righe = res2.data || [];
    }

    var { jsPDF } = window.jspdf;
    var doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

    // Header azienda
    doc.setFontSize(20);
    doc.setTextColor(8, 80, 65);
    doc.setFont('helvetica', 'bold');
    doc.text('TOLI FIRE', 15, 20);

    doc.setFontSize(9);
    doc.setTextColor(100, 100, 100);
    doc.setFont('helvetica', 'normal');
    doc.text('Via Bellatalla 62, Ospedaletto — 56121 Pisa', 15, 26);
doc.text('P.IVA: 02490980501 — amministrazione@toli-fire.com', 15, 30);

    // Titolo DDT
    doc.setFontSize(16);
    doc.setTextColor(30, 30, 30);
    doc.setFont('helvetica', 'bold');
    doc.text('DOCUMENTO DI TRASPORTO', 105, 20, { align: 'center' });

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text('Data: ' + (ddt.data_emissione || '—'), 150, 30);
    if(ddt.ordini_lavoro) doc.text('Intervento: #' + ddt.ordini_lavoro.numero, 150, 35);

    // Dati cliente - box destinatario
    var cli = ddt.clienti || {};
    var sede = [
      esc(cli.indirizzo_fattura),
      (cli.cap_fattura ? cli.cap_fattura + ' ' : '') + (esc(cli.citta_fattura) || esc(cli.citta) || '')
    ].filter(Boolean);

    var boxH = 10 + (sede.length * 5) + (cli.piva ? 5 : 0) + (cli.codice_fiscale ? 5 : 0) + 4;
    doc.setFillColor(245, 245, 245);
    doc.rect(15, 38, 90, boxH, 'F');
    doc.setFontSize(7);
    doc.setTextColor(120, 120, 120);
    doc.text('DESTINATARIO', 17, 43);
    doc.setFontSize(10);
    doc.setTextColor(20, 20, 20);
    doc.setFont('helvetica', 'bold');
    doc.text(cli.ragione_sociale || '—', 17, 49);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(60, 60, 60);
    var yy = 54;
    sede.forEach(function(line) { doc.text(line, 17, yy); yy += 5; });
    if (cli.piva) { doc.text('P.IVA: ' + cli.piva, 17, yy); yy += 5; }
    if (cli.codice_fiscale) { doc.text('C.F.: ' + cli.codice_fiscale, 17, yy); yy += 5; }

    // Luogo di consegna (se diverso da sede)
    if (ddt.luogo_consegna) {
      doc.setFillColor(230, 245, 235);
      doc.rect(110, 38, 85, 30, 'F');
      doc.setFontSize(7);
      doc.setTextColor(120, 120, 120);
      doc.text('LUOGO DI CONSEGNA', 112, 43);
      doc.setFontSize(9);
      doc.setTextColor(20, 20, 20);
      doc.setFont('helvetica', 'bold');
      var lineeConsegna = doc.splitTextToSize(ddt.luogo_consegna, 80);
      doc.text(lineeConsegna, 112, 49);
      doc.setFont('helvetica', 'normal');
    }

    var startY = Math.max(38 + boxH + 4, 72);

    // Causale
    if(esc(ddt.causale)) {
      doc.setFontSize(9);
      doc.setTextColor(80, 80, 80);
      doc.text('Causale: ' + ddt.causale, 15, startY);
      startY += 6;
    }

    // Tabella righe (F20.11: niente prezzi nei DDT di conto lavorazione)
    var mostraPrezzi = canSeePrezzi() && !ddt.senza_prezzi;
    var columns = ['Codice', 'Descrizione', 'UM', 'Qta'];
    if(mostraPrezzi) columns.push('Prezzo €', 'Totale €');

    var rows = righe.map(function(r) {
      var row = [r.codice || '—', r.descrizione, r.um || '—', r.quantita];
      if(mostraPrezzi) {
        row.push('€ ' + (r.prezzo_unitario||0).toFixed(2));
        row.push('€ ' + (r.totale||0).toFixed(2));
      }
      return row;
    });

    doc.autoTable({
      startY: startY + 2,
      head: [columns],
      body: rows,
      styles: { fontSize: 9, cellPadding: 3 },
      headStyles: { fillColor: [8, 80, 65], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 248, 248] },
      columnStyles: mostraPrezzi ? {
        0: { cellWidth: 25 },
        1: { cellWidth: 75 },
        2: { cellWidth: 15 },
        3: { cellWidth: 15, halign: 'center' },
        4: { cellWidth: 25, halign: 'right' },
        5: { cellWidth: 25, halign: 'right' }
      } : {
        0: { cellWidth: 30 },
        1: { cellWidth: 110 },
        2: { cellWidth: 20 },
        3: { cellWidth: 20, halign: 'center' }
      }
    });

    // Totale
    if(mostraPrezzi) {
      var totale = righe.reduce(function(s, r) { return s + (r.totale||0); }, 0);
      var finalY = doc.lastAutoTable.finalY + 5;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('Totale: € ' + totale.toFixed(2), 180, finalY, { align: 'right' });
    }

    // Note
    if(esc(ddt.note)) {
      var noteY = doc.lastAutoTable.finalY + (mostraPrezzi ? 12 : 8);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 100, 100);
      doc.text('Note: ' + ddt.note, 15, noteY);
    }

    // Footer legale
    var footerY = 265;
    doc.setDrawColor(180, 180, 180);
    doc.setLineWidth(0.3);
    doc.line(15, footerY, 195, footerY);
    footerY += 5;
    doc.setFontSize(7.5);
    doc.setTextColor(80, 80, 80);
    doc.setFont('helvetica', 'bold');
    doc.text('CLAUSOLA DI CONSEGNA', 15, footerY);
    footerY += 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    var clausola = "Il presente documento, generato successivamente alla consegna della merce, attesta l'avvenuta consegna dei beni sopra elencati al destinatario indicato. " +
      "Eventuali contestazioni relative a vizi apparenti, ammanchi o difformita' rispetto all'ordine devono essere comunicate per iscritto entro 24 ore dalla consegna. " +
      "Decorso tale termine, la merce si intende accettata in conformita' a quanto indicato nel presente documento.";
    var lines = doc.splitTextToSize(clausola, 180);
    doc.text(lines, 15, footerY);
    footerY += lines.length * 3.5 + 4;
    doc.setFontSize(7);
    doc.setTextColor(140, 140, 140);
    doc.text('Documento generato il ' + new Date().toLocaleDateString('it-IT') + ' — Toli Fire S.r.l.', 15, footerY);


    doc.save('DDT_' + (ddt.data_emissione||'').replace(/-/g,'') + '_' + (ddt.clienti?.ragione_sociale||'cliente').substring(0,20).replace(/\s/g,'_') + '.pdf');
    toast('PDF scaricato', 'ok');

  } catch(e) {
    console.error('PDF error:', e);
    toast('Errore PDF: ' + e.message, 'err');
  }
}

// ── CATALOGO PAGE (visibile a chi può vedere prezzi) ──────────

// ── F16.3 — PREZZI DEL CATALOGO: UNA SOLA FUNZIONE ─────────────────
// (sql/94-pavimento-riga-provvigione-fasce; decisione di Toli T3)
// prezziCatalogo(prodotto) è l'unico punto che calcola i 3 prezzi salvati
// (prezzo_grandi_quantita, prezzo_cliente, prezzo_non_cliente: li leggono
// DDT e bozze di fattura). Due strade:
//  - prodotto con fascia_attiva (solo dopo sql/94, la accende il titolare):
//    prezziDaCosto(costo, p) = pavimento costo / (0,71 − p) × 1,03 / 1,15 /
//    1,30, per eccesso a 0,10 €, minimo 3 € (salvo sotto_minimo_ammesso);
//    costo = voce di servizio (materiale + minuti × costo orario) o ultimo
//    costo d'acquisto o, se manca, listino − sconto del fornitore (STIMA,
//    in giallo). Gemella di fasce_prodotto del database (il trigger di
//    sql/94 riscrive comunque i prezzi dei prodotti con la fascia).
//  - tutti gli altri prodotti: i moltiplicatori di sempre (cliente × 1,70,
//    non cliente × 1,85, grandi quantità × 1,25 sul costo, minimo 3 €), che
//    restano finché Toli non dice altro (vincolo di Erika del 03/12).
// Il costo dal listino usa lo sconto della regola
// sconto_listino_fornitore_perc (70 = il numero fisso di prima); senza
// sql/94 resta 70. p = provvigione della riga in frazione (0 di default;
// F16.43 la passerà dal cliente). I numeri vengono dalle Regole (le regole
// nuove di sql/94 non sono in REGOLE_PREDEFINITE: senza sql/94 valgono i
// predefiniti qui sotto e le fasce non si usano).
var PARAMETRI_FASCE_PREDEFINITI = {
  margine_minimo_totale: 29, fascia_grandi_quantita_perc: 3, fascia_cliente_perc: 15,
  fascia_non_cliente_perc: 30, prezzo_minimo_voce: 3, sconto_listino_fornitore_perc: 70,
  costo_operaio_giorno: 150, costo_mezzo_giorno: 30, resa_lavoro_perc: 85, tecnici_voce_servizio: 1,
  provvigione_forniture_perc: 5, provvigione_manutenzione_perc: 10
};
var MOLTIPLICATORI_CATALOGO = { cliente: 1.70, non_cliente: 1.85, grandi_quantita: 1.25, minimo: 3.00 };

// sql/94 eseguito? Dalla regola fascia_cliente_perc (regole lette al login),
// senza nessuna richiesta in più.
function fascePronte() {
  return !!(typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe.fascia_cliente_perc);
}

// F16.43 (sql/121): prezzo proposto delle righe di sola fornitura. sql/121 c'è
// se esiste la regola proposta_prezzo_fornitura (letta al login, nessuna
// richiesta in più); le proposte si mostrano solo con la regola a 1.
function proposteFasceInstallate() {
  return !!(typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe.proposta_prezzo_fornitura);
}
function propostePrezzoPronte() {
  if (!fascePronte() || !proposteFasceInstallate()) return false;
  return Number(REGOLE_STATO.righe.proposta_prezzo_fornitura.valore) === 1;
}

function parametroFasce(chiave) {
  var riga = typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe ? REGOLE_STATO.righe[chiave] : null;
  var n = riga && riga.valore !== null && riga.valore !== undefined && riga.valore !== '' ? Number(riga.valore) : NaN;
  return isFinite(n) ? n : PARAMETRI_FASCE_PREDEFINITI[chiave];
}

// Per eccesso a 0,10 € sul valore a 6 decimali (come ceil(round(x*10, 6))/10
// del database): 145,0704 → 145,10; 103,00000000000001 → 103,00.
function arrotondaEccesso10Cent(x) {
  return Math.ceil(Number((Number(x) * 10).toFixed(6))) / 10;
}

function pavimentoProdotto(costo, p, margine) {
  var m = margine === undefined || margine === null ? parametroFasce('margine_minimo_totale') : Number(margine);
  var den = 1 - m / 100 - (Number(p) || 0);
  if (!(den > 0.05)) return null;
  return Number(((Number(costo) || 0) / den).toFixed(6));
}

// Le tre fasce (gemella di fasce_prodotto di sql/94). opz: { sottoMinimo }
function prezziDaCosto(costo, p, opz) {
  opz = opz || {};
  var c = Math.max(Number(costo) || 0, 0);
  var pav = pavimentoProdotto(c, p);
  if (pav === null) return null;
  var minimo = opz.sottoMinimo ? 0 : parametroFasce('prezzo_minimo_voce');
  var fascia = function(perc) { return Math.max(arrotondaEccesso10Cent(pav * (1 + perc / 100)), minimo); };
  return {
    costo: c,
    provvigione: Number(p) || 0,
    pavimento: Math.round(pav * 100) / 100,
    grandi_quantita: fascia(parametroFasce('fascia_grandi_quantita_perc')),
    cliente: fascia(parametroFasce('fascia_cliente_perc')),
    non_cliente: fascia(parametroFasce('fascia_non_cliente_perc'))
  };
}

function scontoListinoCatalogo() {
  return fascePronte() ? parametroFasce('sconto_listino_fornitore_perc') : PARAMETRI_FASCE_PREDEFINITI.sconto_listino_fornitore_perc;
}

// Costo orario delle voci di servizio: (costo giorno × tecnici + mezzo) / (8 × resa)
function costoOrarioServizio() {
  return (parametroFasce('costo_operaio_giorno') * parametroFasce('tecnici_voce_servizio') + parametroFasce('costo_mezzo_giorno')) /
    (8 * Math.max(parametroFasce('resa_lavoro_perc'), 1) / 100);
}

// Costo del prodotto per le fasce (gemella di costo_prodotto_fasce di sql/94):
// { costo, fonte: 'servizio' | 'ultimo' | 'listino' (stima) }
function costoProdottoFasce(prod) {
  prod = prod || {};
  var minuti = Number(prod.minuti_lavoro) || 0;
  if (minuti > 0) {
    return { costo: Math.round(((Number(prod.materiale_costo) || 0) + minuti / 60 * costoOrarioServizio()) * 10000) / 10000, fonte: 'servizio' };
  }
  if (Number(prod.costo_ultimo) > 0) return { costo: Number(prod.costo_ultimo), fonte: 'ultimo' };
  return { costo: Math.round(Math.max(Number(prod.listino_base) || 0, 0) * (1 - scontoListinoCatalogo() / 100) * 10000) / 10000, fonte: 'listino' };
}

// I moltiplicatori di sempre (prodotti senza fascia attiva)
function prezziMoltiplicatoriCatalogo(costo) {
  var M = MOLTIPLICATORI_CATALOGO;
  return {
    prezzo_cliente: Math.max(costo * M.cliente, M.minimo),
    prezzo_non_cliente: Math.max(costo * M.non_cliente, M.minimo),
    prezzo_grandi_quantita: Math.max(costo * M.grandi_quantita, M.minimo)
  };
}

// L'unica funzione dei prezzi salvati di un prodotto (p = 0 nel catalogo).
function prezziCatalogo(prod) {
  if (prod && prod.fascia_attiva && fascePronte()) {
    var f = prezziDaCosto(costoProdottoFasce(prod).costo, 0, { sottoMinimo: !!prod.sotto_minimo_ammesso });
    if (f) return { prezzo_cliente: f.cliente, prezzo_non_cliente: f.non_cliente, prezzo_grandi_quantita: f.grandi_quantita };
  }
  // Senza fascia: la stessa formula di prima di Modifica e + Aggiungi
  // (base = listino − listino × 0,70, poi base + base × 0,70 / 0,85 / 0,25),
  // identica al centesimo; cambia solo lo sconto, che viene dalla regola.
  var listino = Math.max(Number(prod && prod.listino_base) || 0, 0);
  var base = listino - listino * (scontoListinoCatalogo() / 100);
  return {
    prezzo_cliente: Math.max(base + base*0.70, MOLTIPLICATORI_CATALOGO.minimo),
    prezzo_non_cliente: Math.max(base + base*0.85, MOLTIPLICATORI_CATALOGO.minimo),
    prezzo_grandi_quantita: Math.max(base + base*0.25, MOLTIPLICATORI_CATALOGO.minimo)
  };
}

// ── IMPORT EXCEL CATALOGO ────────────────────────────────────

function aggiornaAnteprima() {
  var sconto = parseFloat(ge('import-sconto').value) || 0;
  if (sconto < 0) sconto = 0;
  if (sconto > 99) sconto = 99;
  var LISTINO = 100;
  var costo = LISTINO * (1 - sconto / 100);
  var pr = prezziMoltiplicatoriCatalogo(costo);
  var fmt = function(n) { return '€ ' + n.toFixed(2); };
  ge('ap-costo').textContent = fmt(costo);
  ge('ap-cliente').textContent = fmt(pr.prezzo_cliente);
  ge('ap-noncliente').textContent = fmt(pr.prezzo_non_cliente);
  ge('ap-grandi').textContent = fmt(pr.prezzo_grandi_quantita);
  // F16.3: anteprima dei prodotti con fascia attiva (solo dopo sql/94)
  var box = ge('ap-fasce');
  if (box) {
    var f = fascePronte() ? prezziDaCosto(costo, 0) : null;
    box.style.display = f ? '' : 'none';
    if (f) box.innerHTML = '🏷️ Prodotti con <b>fascia attiva</b> senza ultimo costo d\'acquisto (costo ' + fmt(costo) + '): grandi quantità ' +
      fmt(f.grandi_quantita) + ' · cliente ' + fmt(f.cliente) + ' · non cliente ' + fmt(f.non_cliente) + '. Li calcola il database dal pavimento.';
  }
}

async function importaExcelCatalogo(input) {
  if (ROLE !== 'titolare') { toast('Solo il titolare può importare il catalogo', 'err'); return; }
  var file = input.files[0];
  if (!file) return;
  input.value = '';

  // Leggi sconto configurato nel modal (default 70%)
  var scontoEl = ge('import-sconto');
  var SCONTO = scontoEl ? (parseFloat(scontoEl.value) || 70) : 70;
  if (SCONTO < 0) SCONTO = 0;
  if (SCONTO > 99) SCONTO = 99;
  var MOLTIPLICATORE_COSTO = 1 - SCONTO / 100; // es. 70% sconto → pago 30%

  var bar = ge('catalogo-import-bar');
  var status = ge('catalogo-import-status');
  bar.style.display = 'block';
  status.textContent = '⏳ Lettura file (sconto ' + SCONTO + '%)...';

  try {
    await caricaLibreriaExcel();
    var arrayBuffer = await file.arrayBuffer();
    var workbook = XLSX.read(arrayBuffer, { type: 'array' });

    var prodotti = [];
    var codiciVuotiFile = [];

    workbook.SheetNames.forEach(function(sheetName) {
      var ws = workbook.Sheets[sheetName];
      var jsonData = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });

      // Trova riga header (CODICE)
      var headerRow = -1;
      for (var i = 0; i < Math.min(10, jsonData.length); i++) {
        if (jsonData[i] && String(jsonData[i][0]).toUpperCase().includes('CODICE')) {
          headerRow = i; break;
        }
      }
      if (headerRow === -1) return;

      var categoriaCorrente = null;
      for (var r = headerRow + 1; r < jsonData.length; r++) {
        var row = jsonData[r];
        if (!row || row.every(function(c) { return c === null || c === ''; })) continue;

        var codice   = row[0];
        var articolo = row[1];
        var um       = row[2];
        var pagCat   = row[3];
        var listino  = row[4];

        // Riga di categoria (ha codice ma non listino)
        if (codice && !listino && articolo === null) {
          categoriaCorrente = String(codice);
          continue;
        }
        if (!codice && listino !== null && listino !== '' && !isNaN(parseFloat(listino))) {
          codiciVuotiFile.push(sheetName + ', riga ' + (r + 1));
          continue;
        }
        if (!codice || !listino || isNaN(parseFloat(listino))) continue;

        var l = parseFloat(listino);
        // Calcolo prezzi: sconto configurabile dal titolare
        var costo = l * MOLTIPLICATORE_COSTO; // es. 70% sconto → pago 30% del listino
        // F16.3: i moltiplicatori di sempre; i prodotti con fascia attiva li
        // ricalcola il trigger di sql/94 dal pavimento (la fascia resta accesa).
        var prezziImport = prezziMoltiplicatoriCatalogo(costo);
        prodotti.push({
          codice:                 String(codice).trim().toUpperCase(),
          articolo:               String(articolo || '').trim(),
          um:                     um ? String(um).trim() : null,
          pag_cat:                pagCat ? String(pagCat).trim() : null,
          listino_base:           l,
          prezzo_cliente:         prezziImport.prezzo_cliente,
          prezzo_non_cliente:     prezziImport.prezzo_non_cliente,
          prezzo_grandi_quantita: prezziImport.prezzo_grandi_quantita,
          categoria:              categoriaCorrente,
          foglio:                 sheetName,
          attivo:                 true
        });
      }
    });

    if (!prodotti.length) {
      status.textContent = '⚠️ Nessun prodotto trovato. Verifica il formato del file.';
      return;
    }

    // F16.2: import SENZA cancellazione. Stesso codice = stesso prodotto
    // (stesso id: le righe dei DDT che puntano a prodotto_id restano
    // collegate), i codici nuovi si aggiungono, quelli che mancano nel file
    // diventano "non attivo" (non si cancellano). Prezzi calcolati come prima.
    var esito = await importaCatalogoSenzaCancellare(prodotti, codiciVuotiFile, status);
    if (!esito) { bar.style.display = 'none'; return; }

    _catalogo = []; // Reset cache
    if (!esito.errori.length) {
      status.textContent = '✅ ' + esito.importati + ' prodotti importati: ' + esito.aggiornati + ' aggiornati, ' +
        esito.nuovi + ' nuovi, ' + esito.disattivati + ' non più nel file messi "non attivo" (non cancellati)' +
        (esito.riattivati ? ', ' + esito.riattivati + ' tornati attivi' : '') + '.';
      bar.style.background = 'var(--gl)';
      bar.style.borderColor = 'var(--gm)';
      setTimeout(function() { bar.style.display = 'none'; }, 8000);
    } else {
      status.textContent = '⚠️ ' + esito.importati + ' importati, ' + esito.errori.length + ' non importati (' +
        esito.errori.slice(0, 5).map(function(x) { return x.codice + ': ' + x.motivo; }).join('; ') +
        (esito.errori.length > 5 ? '; ...' : '') + '). Nessun prodotto è stato messo "non attivo": correggi e reimporta.';
      bar.style.background = 'var(--al)';
    }
    loadPaginaCatalogo();

  } catch(e) {
    console.error('Import error:', e);
    status.textContent = '❌ Errore: ' + e.message;
  }
}

// F16.2 — Import del catalogo SENZA cancellazione (sql/93 facoltativo: il
// vincolo unico prodotti_catalogo_codice_key c'è già in produzione).
// prodotti: righe già calcolate da importaExcelCatalogo (codice in
// maiuscolo e senza spazi). Restituisce null se il titolare annulla.
// Passi: 1) report dei codici ripetuti o vuoti nel file (conferma);
// 2) lettura dei prodotti che ci sono (id, codice, attivo); 3) upsert a
// blocchi di 50 per codice (stesso id, prezzi del file, attivo = true);
// 4) solo se tutto è entrato: i prodotti che mancano nel file diventano
// attivo = false, a blocchi di 100 id. Le richieste partono una alla volta
// (fila di js/01).
function normalizzaCodiceCatalogo(c) {
  return String(c == null ? '' : c).trim().toUpperCase();
}

function rapportoCodiciFileCatalogo(prodotti, codiciVuoti) {
  var visti = {}, unici = [], ripetuti = {};
  prodotti.forEach(function(p) {
    var k = normalizzaCodiceCatalogo(p.codice);
    if (visti[k]) { ripetuti[k] = (ripetuti[k] || 1) + 1; return; }
    visti[k] = true; unici.push(p);
  });
  return { unici: unici, ripetuti: ripetuti, vuoti: codiciVuoti || [] };
}

async function leggiCodiciCatalogoEsistenti() {
  var tutti = [], da = 0, PAGINA = 1000;
  while (true) {
    var res = await db.from('prodotti_catalogo').select('id,codice,attivo').order('id').range(da, da + PAGINA - 1);
    if (res.error) throw new Error('lettura del catalogo: ' + res.error.message);
    tutti = tutti.concat(res.data || []);
    if (!res.data || res.data.length < PAGINA) break;
    da += PAGINA;
  }
  return tutti;
}

async function importaCatalogoSenzaCancellare(prodotti, codiciVuoti, status) {
  var rap = rapportoCodiciFileCatalogo(prodotti, codiciVuoti);
  var codiciRipetuti = Object.keys(rap.ripetuti);
  if (codiciRipetuti.length || rap.vuoti.length) {
    var testo = 'Prima di importare, controlla il file:\n\n';
    if (codiciRipetuti.length) {
      testo += codiciRipetuti.length + ' codici ripetuti (si tiene la PRIMA riga di ognuno):\n' +
        codiciRipetuti.slice(0, 15).map(function(k) { return '- ' + k + ' (' + rap.ripetuti[k] + ' righe)'; }).join('\n') +
        (codiciRipetuti.length > 15 ? '\n- ... e altri ' + (codiciRipetuti.length - 15) : '') + '\n\n';
    }
    if (rap.vuoti.length) {
      testo += rap.vuoti.length + ' righe con il prezzo ma senza codice (non si importano):\n' +
        rap.vuoti.slice(0, 10).map(function(x) { return '- ' + x; }).join('\n') +
        (rap.vuoti.length > 10 ? '\n- ... e altre ' + (rap.vuoti.length - 10) : '') + '\n\n';
    }
    testo += 'Continuare con l\'import?';
    if (!confirm(testo)) { toast('Import annullato: il catalogo non è cambiato', 'ok'); return null; }
  }
  var daImportare = rap.unici;

  status.textContent = '⏳ Trovati ' + daImportare.length + ' prodotti. Confronto con il catalogo...';
  var esistenti = await leggiCodiciCatalogoEsistenti();
  var perCodice = {}, perNormalizzato = {};
  esistenti.forEach(function(e) {
    perCodice[e.codice] = e;
    var k = normalizzaCodiceCatalogo(e.codice);
    if (!perNormalizzato[k]) perNormalizzato[k] = e;
    else console.warn('Catalogo: codice presente più volte con maiuscole o spazi diversi:', e.codice, perNormalizzato[k].codice);
  });

  var oraIso = new Date().toISOString();
  var nelFile = {}, nuovi = 0, aggiornati = 0, riattivati = 0;
  var righe = daImportare.map(function(p) {
    var k = normalizzaCodiceCatalogo(p.codice);
    nelFile[k] = true;
    var c = perCodice[p.codice] || perNormalizzato[k];
    var riga = Object.assign({}, p, { attivo: true, aggiornato_il: oraIso });
    // stesso prodotto scritto con maiuscole o spazi diversi: si aggiorna quello (stesso id)
    if (c) { riga.codice = c.codice; aggiornati++; if (c.attivo === false) riattivati++; }
    else nuovi++;
    return riga;
  });

  var importati = 0, errori = [];
  var BLOCCO = 50;
  for (var i = 0; i < righe.length; i += BLOCCO) {
    var blocco = righe.slice(i, i + BLOCCO);
    var res = await db.from('prodotti_catalogo').upsert(blocco, { onConflict: 'codice' });
    if (res.error) {
      console.error('Blocco non importato:', res.error);
      for (var j = 0; j < blocco.length; j++) {
        var r1 = await db.from('prodotti_catalogo').upsert(blocco[j], { onConflict: 'codice' });
        if (r1.error) {
          console.error('Prodotto non importato:', blocco[j].codice, r1.error.message, r1.error.details);
          errori.push({ codice: blocco[j].codice, motivo: r1.error.message });
        } else importati++;
      }
    } else {
      importati += blocco.length;
    }
    status.textContent = '⏳ ' + importati + '/' + righe.length + ' importati...';
  }

  var disattivati = 0;
  if (!errori.length) {
    var assenti = esistenti.filter(function(e) {
      return e.attivo !== false && !nelFile[normalizzaCodiceCatalogo(e.codice)];
    }).map(function(e) { return e.id; });
    for (var a = 0; a < assenti.length; a += 100) {
      var ids = assenti.slice(a, a + 100);
      status.textContent = '⏳ Prodotti non più nel file: ' + Math.min(a + ids.length, assenti.length) + '/' + assenti.length + ' messi "non attivo"...';
      var rd = await db.from('prodotti_catalogo').update({ attivo: false, aggiornato_il: oraIso }).in('id', ids);
      if (rd.error) {
        errori.push({ codice: '(non attivi)', motivo: rd.error.message });
        break;
      }
      disattivati += ids.length;
    }
  }
  return { importati: importati, nuovi: nuovi, aggiornati: aggiornati, riattivati: riattivati,
           disattivati: disattivati, errori: errori };
}

async function loadPaginaCatalogo() {
  var el = ge('catalogo-content'); if(!el) return;
  el.innerHTML = '<div class="load">Caricamento...</div>';
  await loadCatalogo();
  if(!_catalogo.length) {
    el.innerHTML = '<div class="empty">Nessun prodotto nel catalogo.<br><small>Importa i prodotti da TOLI-FIRE.html o aggiungi manualmente.</small></div>';
    return;
  }
  var mostraPrezzi = canSeePrezzi();
  var byCategoria = {};
  _catalogo.forEach(function(p) {
    var cat = p.categoria || 'Altro';
    if(!byCategoria[cat]) byCategoria[cat] = [];
    byCategoria[cat].push(p);
  });
  var html = Object.keys(byCategoria).sort().map(function(cat) {
    return '<div style="margin-bottom:20px">' +
      '<div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--m);margin-bottom:8px;padding-bottom:4px;border-bottom:0.5px solid var(--bo)">' + cat + '</div>' +
      '<div class="tw"><table><thead><tr>' +
      '<th>Codice</th><th>Descrizione</th><th>UM</th>' +
      (mostraPrezzi ? '<th style="text-align:right">Cliente €</th>' : '') +
      (mostraPrezzi ? '<th style="text-align:right">Non cl. €</th>' : '') +
      (mostraPrezzi ? '<th style="text-align:right">Grandi Q. €</th>' : '') +
      (canSeePrezzi() ? '<th></th>' : '') +
      '</tr></thead><tbody>' +
      byCategoria[cat].map(function(p) {
        var editBtn = (ROLE==='titolare') ?
          '<button class="btn sm" onclick="openEditProdotto(\'' + p.id + '\')">Modifica</button>' : '';
        // F16.3 (js/134): bottone delle fasce del titolare e riga della fascia (solo dopo sql/94)
        if (typeof bottoneFasceProdotto === 'function') editBtn += bottoneFasceProdotto(p);
        // F16.4 (js/135): storico dei costi per titolare e Acquisti (solo dopo sql/95)
        if (typeof bottoneStoricoCostiProdotto === 'function') editBtn += bottoneStoricoCostiProdotto(p);
        var rigaFascia = typeof htmlFasciaProdotto === 'function' ? htmlFasciaProdotto(p) : '';
        return '<tr>' +
          '<td style="font-family:monospace;font-size:12px">' + p.codice + '</td>' +
          '<td>' + p.articolo + rigaFascia + '</td>' +
          '<td style="color:var(--m)">' + (p.um||'—') + '</td>' +
          (mostraPrezzi ? '<td style="text-align:right;font-weight:500' + (p.prezzo_cliente <= 3.00 ? ';color:var(--a)' : '') + '">€ ' + p.prezzo_cliente.toFixed(2) + '</td>' : '') +
          (mostraPrezzi ? '<td style="text-align:right;color:var(--m)' + (p.prezzo_non_cliente <= 3.00 ? ';color:var(--a)' : '') + '">€ ' + p.prezzo_non_cliente.toFixed(2) + '</td>' : '') +
          (mostraPrezzi ? '<td style="text-align:right;color:var(--m)' + (p.prezzo_grandi_quantita <= 3.00 ? ';color:var(--a)' : '') + '">€ ' + p.prezzo_grandi_quantita.toFixed(2) + '</td>' : '') +
          (canSeePrezzi() ? '<td>' + editBtn + '</td>' : '') +
          '</tr>';
      }).join('') +
      '</tbody></table></div></div>';
  }).join('');
  el.innerHTML = html;
}

function openEditProdotto(id) {
  if(ROLE!=='titolare'){toast('Solo il titolare può modificare i prezzi','err');return;}
  var p = _catalogo.find(function(x) { return x.id === id; });
  if(!p) return;
  var nuovo = prompt('Nuovo listino base per ' + p.codice + ' (' + p.articolo + '):', p.listino_base.toFixed(2));
  if(nuovo === null) return;
  var val = parseFloat(nuovo);
  if(isNaN(val) || val < 0) { toast('Valore non valido', 'err'); return; }
  // Ricalcola con l'unica funzione dei prezzi (F16.3): fascia attiva =
  // pavimento e fasce; altrimenti i moltiplicatori di sempre sul listino
  // meno lo sconto del fornitore (regola, 70 come prima), non più fisso.
  var prezzi = prezziCatalogo(Object.assign({}, p, { listino_base: val }));
  var payload = Object.assign({
    listino_base: val,
    aggiornato_il: new Date().toISOString()
  }, prezzi);
  db.from('prodotti_catalogo').update(payload).eq('id', id).then(function(res) {
    if(res.error) { toast('Errore: ' + res.error.message, 'err'); return; }
    toast('Prodotto aggiornato', 'ok');
    _catalogo = [];
    loadPaginaCatalogo();
  });
}

async function addProdottoCatalogo() {
  if(ROLE!=='titolare'){toast('Solo il titolare può aggiungere prodotti','err');return;}
  var codice = prompt('Codice prodotto:'); if(!codice) return;
  var articolo = prompt('Descrizione:'); if(!articolo) return;
  var listino = parseFloat(prompt('Prezzo listino base (€):')||'0');
  if(isNaN(listino) || listino < 0) { toast('Prezzo non valido', 'err'); return; }
  var um = prompt('Unità di misura (es: NR, PZ, KG):') || '';
  var categoria = prompt('Categoria (opzionale):') || '';
  // F16.3: un prodotto nuovo nasce senza fascia (la accende il titolare)
  var payload = Object.assign({
    codice: codice.trim().toUpperCase(),
    articolo: articolo.trim(),
    um: um.trim() || null,
    categoria: categoria.trim() || null,
    listino_base: listino
  }, prezziCatalogo({ listino_base: listino, fascia_attiva: false }));
  var res = await db.from('prodotti_catalogo').insert(payload);
  if(res.error) { 
    toast('Errore: ' + res.error.message + ' | ' + (res.error.details||'') + ' | ' + (res.error.hint||''), 'err'); 
    console.error('Insert error full:', res.error);
    return; 
  }
  toast('Prodotto aggiunto', 'ok');
  _catalogo = [];
  loadPaginaCatalogo();
}



