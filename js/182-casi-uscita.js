// =====================================================================
// js/182-casi-uscita.js — F22.12 Casi dell'uscita (piano del titolare;
// regola di Erika: nessun blocco nuovo, solo avvisi e conferme; nessun
// importo cambia da solo). Database: sql/367 (casi_uscita_attivo). Senza
// sql/367 nessun riquadro, nessun bottone, nessuna richiesta nuova oltre al
// controllo casi_uscita_attivo: il sito resta com'era.
// Caricare dopo js/11, js/41, js/42, js/43, js/46, js/179 e prima di js/19.
//
// 1. SCHEDA DEL TECNICO (passo Chiusura, riquadro #tc-casi-uscita, js/11):
//    attesa (inizio e fine), secondo tecnico non previsto (motivo), spesa di
//    accesso imprevista (tipo, euro, foto della ricevuta = una foto del buono
//    con la didascalia «🧾 Ricevuta spesa di accesso»), ritorno con la causa
//    da una lista (cliente o nostra), esito «sostituito ricambio» con le voci.
//    Mancanze = conferme (controlloCasiUscitaPrimaDiSalvare): con «sostituito
//    ricambio» senza voci il buono NON si chiude finché non si scrivono le
//    voci o non si toglie l'esito (il database rifiuta comunque la scheda).
// 2. BUONO (ms-buono, aggancio in js/42): riquadro «🚐 Casi dell'uscita» e
//    «📄 Lettera di adeguamento» (secondo tecnico la prima volta).
// 3. BOZZA DELLA FATTURA (aggancio in js/43, casiUscitaBozza): attesa a quarti
//    d'ora oltre i minuti compresi (Regole) a costo orario ÷ 0,71, spesa di
//    accesso a costo ÷ 0,71 (spuntata se il contratto ha la clausola),
//    secondo tecnico (costo TOLI la prima volta, poi spuntato), urgenza in
//    giornata = diritto di uscita × 1,5, ritorno del cliente = diritto di
//    uscita intero, ritorno nostro = nessuna riga spuntata, tutti i presidi
//    non trovati o inaccessibili = uscita a vuoto (diritto di uscita
//    spuntato), ricambi come righe da prezzare, addebiti già decisi dal
//    titolare (annullamento con meno di 24 ore, uscita a vuoto) sullo stesso
//    intervento.
// 4. ANNULLAMENTO DEL CLIENTE (finestra dell'intervento, box appuntamento di
//    js/41): «🚫 Il cliente annulla l'appuntamento» (registra_annullamento_
//    cliente: ore di preavviso calcolate dal database). Il titolare decide
//    l'addebito nella finestra delle uscite a vuoto (js/11), con l'importo
//    della visita già proposto (diritto di uscita o visita programmata).
// 5. CONTATORE DEI RITORNI (Cosa tocca a me di titolare e capo tecnico).
// =====================================================================

const CAUSE_RITORNO = {
  cliente_non_pronto: 'Cliente: locali o impianto non pronti',
  cliente_nuova_richiesta: 'Cliente: nuova richiesta sul posto',
  cliente_accesso: 'Cliente: accesso non dato la volta prima',
  nostra_lavoro_non_finito: 'Nostra: lavoro non finito la prima volta',
  nostra_materiale_dimenticato: 'Nostra: materiale o ricambio dimenticato',
  nostra_errore: 'Nostra: errore o guasto dopo il nostro intervento'
};
const TIPI_SPESA_ACCESSO = { ztl: 'ZTL o permesso', parcheggio: 'Parcheggio', badge: 'Badge', accompagnatore: 'Accompagnatore', altro: 'Altra spesa di accesso' };
const DIDASCALIA_RICEVUTA_ACCESSO = '🧾 Ricevuta spesa di accesso';
const CASI_USCITA = { attivo: null, ricambi: [] };

async function verificaCasiUscitaDisponibile() {
  if (CASI_USCITA.attivo !== null) return CASI_USCITA.attivo;
  try {
    const { data, error } = await db.rpc('casi_uscita_attivo');
    if (!error) CASI_USCITA.attivo = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883' || /casi_uscita_attivo/.test(error.message || '')) CASI_USCITA.attivo = false;
    else return false;
  } catch (e) { return false; }
  return CASI_USCITA.attivo;
}

function ritornoNostro(causa) { return /^nostra_/.test(causa || ''); }
function ritornoCliente(causa) { return /^cliente_/.test(causa || ''); }
function margineDivisoreCasi() {
  const m = typeof regolaUscita === 'function' ? regolaUscita('margine_minimo_totale') : 29;
  return Math.max(1 - m / 100, 0.05);
}
function r2Casi(x) { return Math.round((Number(x) || 0) * 100) / 100; }

// Minuti dell'attesa e quarti d'ora da fatturare (oltre i minuti compresi delle Regole)
function minutiAttesa(inizio, fine) {
  if (!inizio || !fine) return 0;
  const a = String(inizio).slice(0, 5).split(':').map(Number), b = String(fine).slice(0, 5).split(':').map(Number);
  let m = (b[0] * 60 + b[1]) - (a[0] * 60 + a[1]);
  if (m < 0) m += 24 * 60;
  return m;
}
function quartiAttesa(minuti) {
  const compresi = typeof regolaUscita === 'function' ? regolaUscita('attesa_compresa_min') : 10;
  return { compresi: compresi, quarti: Math.max(Math.ceil((Number(minuti) - compresi) / 15), 0) };
}
function testoAttesa(minuti) {
  const q = quartiAttesa(minuti);
  return minuti + ' minuti: ' + (q.quarti ? q.quarti + (q.quarti === 1 ? ' quarto d\'ora' : ' quarti d\'ora') + ' oltre i ' + q.compresi + ' compresi' : 'dentro i ' + q.compresi + ' minuti compresi, niente da fatturare');
}

// ── 1. Scheda del tecnico ─────────────────────────────────────────────
function htmlCasiUscitaTecnico() {
  const cause = function(pref, etichetta) {
    return '<optgroup label="' + etichetta + '">' + Object.keys(CAUSE_RITORNO).filter(function(k) { return k.indexOf(pref) === 0; })
      .map(function(k) { return '<option value="' + k + '">' + esc(CAUSE_RITORNO[k]) + '</option>'; }).join('') + '</optgroup>';
  };
  const spunta = function(id, testo) {
    return '<div style="display:flex;align-items:center;gap:10px;margin:10px 0 4px"><input type="checkbox" id="' + id + '" onchange="aggiornaCasiUscitaTecnico()" style="width:18px;height:18px">' +
      '<label for="' + id + '" style="font-size:13px;font-weight:600;cursor:pointer">' + testo + '</label></div>';
  };
  return '<div style="font-size:14px;font-weight:700;margin-bottom:2px">🚐 Casi dell\'uscita</div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Compila solo quello che è successo oggi: l\'ufficio lo trova nel buono e nella fattura.</div>' +
    '<div style="font-size:13px;font-weight:600">⏳ Attesa sul posto (es. il cliente ti ha fatto aspettare)</div>' +
    '<div class="fr"><div class="f" style="margin:0"><label>Inizio attesa</label><input type="time" id="tc-cu-att-ini" onchange="aggiornaCasiUscitaTecnico()"></div>' +
    '<div class="f" style="margin:0"><label>Fine attesa</label><input type="time" id="tc-cu-att-fine" onchange="aggiornaCasiUscitaTecnico()"></div></div>' +
    '<div id="tc-cu-att-testo" style="font-size:12px;color:var(--m);margin-top:2px"></div>' +
    spunta('tc-cu-secondo', '👥 Eravamo in due: secondo tecnico non previsto') +
    '<div id="tc-cu-secondo-box" style="display:none"><div class="f" style="margin:0"><label>Perché serviva il secondo tecnico</label>' +
    '<input type="text" id="tc-cu-secondo-motivo" maxlength="500" placeholder="es. scala alta da tenere, porta REI pesante da smontare"></div></div>' +
    spunta('tc-cu-spesa', '🅿️ Spesa di accesso imprevista (ZTL, parcheggio, badge…)') +
    '<div id="tc-cu-spesa-box" style="display:none"><div class="fr"><div class="f" style="margin:0"><label>Tipo</label><select id="tc-cu-spesa-tipo">' +
    Object.keys(TIPI_SPESA_ACCESSO).map(function(k) { return '<option value="' + k + '">' + esc(TIPI_SPESA_ACCESSO[k]) + '</option>'; }).join('') + '</select></div>' +
    '<div class="f" style="margin:0"><label>Quanto hai pagato (€)</label><input type="text" inputmode="decimal" id="tc-cu-spesa-euro" placeholder="es. 10,00"></div></div>' +
    '<button type="button" class="btn sm" style="margin-top:6px" onclick="ge(\'tc-cu-spesa-foto\').click()">📷 Foto della ricevuta</button> ' +
    '<span id="tc-cu-spesa-foto-stato" style="font-size:12px;color:var(--m)"></span>' +
    '<input type="file" id="tc-cu-spesa-foto" accept="image/*,.pdf" capture="environment" style="display:none" onchange="aggiungiRicevutaAccesso(this)"></div>' +
    spunta('tc-cu-ritorno', '↩️ È un ritorno (siamo già venuti per questo lavoro)') +
    '<div id="tc-cu-ritorno-box" style="display:none"><div class="f" style="margin:0"><label>Di chi è la causa del ritorno</label><select id="tc-cu-ritorno-causa">' +
    '<option value="">— scegli la causa —</option>' + cause('cliente_', 'Del cliente (nuova uscita a suo carico)') + cause('nostra_', 'Nostra (costo TOLI)') + '</select></div></div>' +
    spunta('tc-cu-ricambio', '🔩 Esito: sostituito ricambio') +
    '<div id="tc-cu-ricambio-box" style="display:none"><div style="font-size:12px;color:var(--m);margin-bottom:4px">Scrivi ogni ricambio che hai montato: senza le voci il buono non si chiude con questo esito.</div>' +
    '<div id="tc-cu-ricambi"></div><button type="button" class="btn sm" onclick="aggiungiRicambioTecnico()">➕ Aggiungi ricambio</button></div>';
}

async function mostraCasiUscitaTecnico() {
  const box = ge('tc-casi-uscita');
  if (!box) return;
  if (!(await verificaCasiUscitaDisponibile())) { box.style.display = 'none'; return; }
  if (!box.dataset.pronto) {
    box.innerHTML = htmlCasiUscitaTecnico();
    box.dataset.pronto = '1';
    CASI_USCITA.ricambi = [];
    disegnaRicambiTecnico();
  }
  const imp = ge('tc-impossibilitato') && ge('tc-impossibilitato').checked;
  box.style.display = imp ? 'none' : 'block';
  aggiornaCasiUscitaTecnico();
}

function aggiornaCasiUscitaTecnico() {
  [['tc-cu-secondo', 'tc-cu-secondo-box'], ['tc-cu-spesa', 'tc-cu-spesa-box'], ['tc-cu-ritorno', 'tc-cu-ritorno-box'], ['tc-cu-ricambio', 'tc-cu-ricambio-box']]
    .forEach(function(x) { const cb = ge(x[0]), b = ge(x[1]); if (cb && b) b.style.display = cb.checked ? 'block' : 'none'; });
  const t = ge('tc-cu-att-testo');
  if (t) {
    const ini = v('tc-cu-att-ini'), fine = v('tc-cu-att-fine');
    t.textContent = ini && fine ? '⏳ ' + testoAttesa(minutiAttesa(ini, fine)) : (ini || fine ? 'Scrivi inizio e fine dell\'attesa.' : '');
  }
  if (ge('tc-cu-ricambio') && ge('tc-cu-ricambio').checked && !CASI_USCITA.ricambi.length) aggiungiRicambioTecnico();
  const st = ge('tc-cu-spesa-foto-stato');
  if (st) st.textContent = ricevuteAccessoTecnico() ? '✅ Ricevuta tra le foto del buono' : 'Nessuna ricevuta: fotografala';
}

// La ricevuta ha un segno suo (ricevutaAccesso): il tecnico può cambiare la
// nota della foto, al caricamento la didascalia ricomincia sempre con
// DIDASCALIA_RICEVUTA_ACCESSO (così il buono la riconosce).
function ricevuteAccessoTecnico() {
  return (typeof _fotoTecnico !== 'undefined' ? _fotoTecnico : []).filter(function(f) { return f.ricevutaAccesso === true; }).length;
}
function didascaliaRicevutaAccesso(testo) {
  const t = String(testo || '').trim();
  if (t.indexOf(DIDASCALIA_RICEVUTA_ACCESSO) === 0) return t;
  return (DIDASCALIA_RICEVUTA_ACCESSO + (t ? ' — ' + t : '')).slice(0, 500);
}
if (typeof uploadFotoIntervento === 'function') {
  const uploadFotoInterventoPrimaF2212 = uploadFotoIntervento;
  // eslint-disable-next-line no-global-assign
  uploadFotoIntervento = function() {
    (typeof _fotoTecnico !== 'undefined' ? _fotoTecnico : []).forEach(function(f) {
      if (f && f.ricevutaAccesso === true) f.didascalia = didascaliaRicevutaAccesso(f.didascalia);
    });
    return uploadFotoInterventoPrimaF2212.apply(this, arguments);
  };
}
function aggiungiRicevutaAccesso(inp) {
  const f = inp && inp.files && inp.files[0];
  if (!f) return;
  _fotoTecnico.push({ file: f, url: URL.createObjectURL(f), didascalia: DIDASCALIA_RICEVUTA_ACCESSO, ricevutaAccesso: true });
  if (typeof renderFotoPreview === 'function') renderFotoPreview();
  inp.value = '';
  aggiornaCasiUscitaTecnico();
  toast('Ricevuta aggiunta alle foto del buono ✓', 'ok');
}

function leggiRicambiDaCampi() {
  CASI_USCITA.ricambi = CASI_USCITA.ricambi.map(function(r, i) {
    const d = ge('tc-cu-ric-d-' + i), q = ge('tc-cu-ric-q-' + i);
    return { descrizione: d ? d.value : r.descrizione, quantita: q ? q.value : r.quantita };
  });
}
function disegnaRicambiTecnico() {
  const box = ge('tc-cu-ricambi');
  if (!box) return;
  box.innerHTML = CASI_USCITA.ricambi.map(function(r, i) {
    return '<div style="display:flex;gap:6px;align-items:flex-end;margin-bottom:6px">' +
      '<div class="f" style="margin:0;flex:1"><label>Ricambio</label><input type="text" id="tc-cu-ric-d-' + i + '" maxlength="200" value="' + esc(r.descrizione || '') + '" placeholder="es. manometro, valvola, maniglione"></div>' +
      '<div class="f" style="margin:0;width:70px"><label>Q.tà</label><input type="text" inputmode="decimal" id="tc-cu-ric-q-' + i + '" value="' + esc(String(r.quantita || 1)) + '"></div>' +
      '<button type="button" class="btn sm" data-i="' + i + '" onclick="togliRicambioTecnico(Number(this.dataset.i))">✕</button></div>';
  }).join('');
}
function aggiungiRicambioTecnico() { leggiRicambiDaCampi(); CASI_USCITA.ricambi.push({ descrizione: '', quantita: 1 }); disegnaRicambiTecnico(); }
function togliRicambioTecnico(i) { leggiRicambiDaCampi(); CASI_USCITA.ricambi.splice(i, 1); disegnaRicambiTecnico(); }
function ricambiValidiTecnico() {
  leggiRicambiDaCampi();
  return CASI_USCITA.ricambi.map(function(r) {
    const q = Number(String(r.quantita || '').replace(',', '.'));
    return { descrizione: String(r.descrizione || '').trim().slice(0, 200), quantita: q > 0 ? Math.round(q * 100) / 100 : 1 };
  }).filter(function(r) { return r.descrizione.length >= 2; });
}
function euroSpesaTecnico() {
  const n = Number(String(v('tc-cu-spesa-euro') || '').trim().replace(/\s/g, '').replace(',', '.'));
  return isFinite(n) && n > 0 && n <= 10000 ? Math.round(n * 100) / 100 : null;
}
function spuntato(id) { const cb = ge(id); return !!(cb && cb.checked); }
function togliSpunta(id) { const cb = ge(id); if (cb) cb.checked = false; aggiornaCasiUscitaTecnico(); }

// Conferme prima di salvare (mai un blocco): true = si salva
function controlloCasiUscitaPrimaDiSalvare() {
  if (CASI_USCITA.attivo !== true || !ge('tc-casi-uscita') || !ge('tc-casi-uscita').dataset.pronto) return true;
  if (ge('tc-impossibilitato') && ge('tc-impossibilitato').checked) return true;
  if (spuntato('tc-cu-ricambio') && !ricambiValidiTecnico().length) {
    if (!confirm('Hai scelto «🔩 Sostituito ricambio» ma non hai scritto i ricambi: con questo esito il buono non si chiude.\n\nOK = togli l\'esito e chiudi il buono senza ricambi\nAnnulla = torna a scrivere i ricambi')) {
      tnav(4); setTimeout(function() { const el = ge('tc-cu-ric-d-0') || ge('tc-cu-ricambio'); if (el) el.focus(); }, 200); return false;
    }
    togliSpunta('tc-cu-ricambio'); CASI_USCITA.ricambi = []; disegnaRicambiTecnico();
  }
  const ini = v('tc-cu-att-ini'), fine = v('tc-cu-att-fine');
  if ((ini && !fine) || (!ini && fine)) {
    if (!confirm('Dell\'attesa hai scritto solo ' + (ini ? 'l\'inizio' : 'la fine') + '. Salvare senza l\'attesa?')) return false;
    ge('tc-cu-att-ini').value = ''; ge('tc-cu-att-fine').value = '';
  }
  if (spuntato('tc-cu-secondo') && !(v('tc-cu-secondo-motivo') || '').trim() &&
      !confirm('Manca il motivo del secondo tecnico: l\'ufficio lo usa per la lettera al cliente. Salvare lo stesso?')) return false;
  if (spuntato('tc-cu-spesa')) {
    if (euroSpesaTecnico() === null) {
      if (!confirm('Manca l\'importo della spesa di accesso. Salvare senza la spesa?')) return false;
      togliSpunta('tc-cu-spesa');
    } else if (!ricevuteAccessoTecnico() && !confirm('Manca la foto della ricevuta della spesa di accesso. Salvare lo stesso?')) return false;
  }
  if (spuntato('tc-cu-ritorno') && !v('tc-cu-ritorno-causa')) {
    if (!confirm('Manca la causa del ritorno. Salvare senza segnarlo come ritorno?')) return false;
    togliSpunta('tc-cu-ritorno');
  }
  return true;
}

// Colonne per l'insert della scheda (vuoto senza sql/367 o se non completato)
function campiCasiUscitaScheda(impossibilitato) {
  if (CASI_USCITA.attivo !== true || impossibilitato || !ge('tc-casi-uscita') || !ge('tc-casi-uscita').dataset.pronto) return {};
  const out = {};
  const ini = v('tc-cu-att-ini'), fine = v('tc-cu-att-fine');
  if (ini && fine) { out.attesa_inizio = ini; out.attesa_fine = fine; }
  if (spuntato('tc-cu-secondo')) { out.secondo_tecnico = true; out.secondo_tecnico_motivo = (v('tc-cu-secondo-motivo') || '').trim().slice(0, 500) || null; }
  const euro = euroSpesaTecnico();
  if (spuntato('tc-cu-spesa') && euro !== null) { out.spesa_accesso_tipo = v('tc-cu-spesa-tipo') || 'altro'; out.spesa_accesso_euro = euro; }
  if (spuntato('tc-cu-ritorno') && v('tc-cu-ritorno-causa')) out.ritorno_causa = v('tc-cu-ritorno-causa');
  const ric = ricambiValidiTecnico();
  if (spuntato('tc-cu-ricambio') && ric.length) { out.ricambio_sostituito = true; out.ricambi = ric; }
  return out;
}

function azzeraCasiUscitaTecnico() {
  const box = ge('tc-casi-uscita');
  if (!box) return;
  box.innerHTML = ''; delete box.dataset.pronto; box.style.display = 'none';
  CASI_USCITA.ricambi = [];
}

// Passo Chiusura (buildRiep di js/11): il riquadro si prepara qui
if (typeof buildRiep === 'function') {
  const buildRiepPrimaF2212 = buildRiep;
  // eslint-disable-next-line no-global-assign
  buildRiep = function() {
    const r = buildRiepPrimaF2212.apply(this, arguments);
    mostraCasiUscitaTecnico().catch(function(e) { console.warn('Casi dell\'uscita:', e); });
    return r;
  };
}

// ── 2. Buono di lavoro ─────────────────────────────────────────────────
function casiUscitaPresenti(s) {
  return !!(s && (s.attesa_inizio || s.secondo_tecnico || s.spesa_accesso_euro || s.ritorno_causa || s.ricambio_sostituito));
}

async function htmlCasiUscitaBuono(s, d, prezziVisibili) {
  if (!casiUscitaPresenti(s)) return '';
  const righe = [];
  if (s.attesa_inizio && s.attesa_fine) {
    righe.push('⏳ <b>Attesa</b> dalle ' + esc(String(s.attesa_inizio).slice(0, 5)) + ' alle ' + esc(String(s.attesa_fine).slice(0, 5)) + ' = ' + esc(testoAttesa(minutiAttesa(s.attesa_inizio, s.attesa_fine))) + '.');
  }
  if (s.secondo_tecnico) {
    righe.push('👥 <b>Secondo tecnico non previsto</b>' + (s.secondo_tecnico_motivo ? ': ' + esc(s.secondo_tecnico_motivo) : '') + '. ' +
      (s.secondo_tecnico_prima_volta
        ? 'Prima volta per questa sede: <b>costo a carico di TOLI</b>. I tecnici minimi della sede sono ora 2; per il contratto serve la lettera di adeguamento dal prossimo ciclo.' +
          (prezziVisibili ? ' <button type="button" class="btn sm" data-id="' + esc(s.id) + '" onclick="scaricaLetteraSecondoTecnico(this.dataset.id)">📄 Lettera di adeguamento</button>' : '')
        : 'La sede chiedeva già due tecnici (o è già successo): il secondo tecnico si fattura.'));
  }
  if (s.spesa_accesso_euro) {
    let ricevute = 0;
    const rf = await db.from('schede_foto').select('id').eq('scheda_id', s.id).like('didascalia', DIDASCALIA_RICEVUTA_ACCESSO + '%');
    if (!rf.error) ricevute = (rf.data || []).length;
    righe.push('🅿️ <b>Spesa di accesso imprevista</b>: ' + esc(TIPI_SPESA_ACCESSO[s.spesa_accesso_tipo] || s.spesa_accesso_tipo) + ' ' + esc(euroBuono(s.spesa_accesso_euro)) +
      (ricevute ? ' (ricevuta tra le foto)' : ' <span style="color:var(--a)">(senza foto della ricevuta)</span>') + '. ' +
      (s.spesa_accesso_scheda_sede ? 'Scheda accesso della sede aggiornata nelle note; gli euro per le prossime uscite li scrive l\'ufficio nei Dati della sede.' : ''));
  }
  if (s.ritorno_causa) {
    righe.push('↩️ <b>Ritorno</b>: ' + esc(CAUSE_RITORNO[s.ritorno_causa] || s.ritorno_causa) + '. ' +
      (ritornoNostro(s.ritorno_causa) ? 'Costo TOLI: nessuna riga da fatturare; contato per il tecnico e per il mezzo.' : 'Nuova uscita a carico del cliente (diritto di uscita): avvisa il cliente prima della fattura.'));
  }
  if (s.ricambio_sostituito) {
    const l = Array.isArray(s.ricambi) ? s.ricambi : [];
    righe.push('🔩 <b>Sostituito ricambio</b>: ' + esc(l.map(function(r) { return (r.quantita && Number(r.quantita) !== 1 ? r.quantita + ' × ' : '') + r.descrizione; }).join('; ') || '—') + '.');
  }
  return titoletto('🚐 Casi dell\'uscita') + '<div class="buono-casi-uscita" style="font-size:12px;background:var(--bg);border-radius:var(--rs);padding:8px">' +
    righe.map(function(r) { return '<div style="margin-bottom:4px">' + r + '</div>'; }).join('') +
    (prezziVisibili ? '<div style="color:var(--m)">Le righe sono già proposte nella bozza della fattura («🧾 Crea bozza fattura»).</div>' : '') + '</div>';
}

// Lettera di adeguamento per il secondo tecnico (dal prossimo ciclo)
if (typeof registraModelloPdf === 'function') {
  registraModelloPdf('lettera_adeguamento_tecnici', {
    nome: 'Lettera di adeguamento: secondo tecnico',
    titolo: 'ADEGUAMENTO DEL CONTRATTO DAL PROSSIMO CICLO',
    testi: {
      premessa: { etichetta: 'Comunicazione', testo: 'Gentile Cliente, durante l\'ultimo intervento presso la Vostra sede è stato necessario un secondo tecnico non previsto dal contratto. Il costo di questa volta resta a nostro carico. Dal prossimo ciclo di manutenzione l\'intervento presso la sede sarà svolto da due tecnici, con il diritto di uscita indicato sotto.' },
      chiusura: { etichetta: 'Chiusura', testo: 'Le altre condizioni del contratto restano invariate. Per qualsiasi chiarimento il Vostro referente resta a disposizione. Cordiali saluti.' }
    },
    sezioni: [
      { tipo: 'campi', titolo: 'Destinatario', da: 'destinatario' },
      { tipo: 'campi', titolo: 'Intervento', da: 'intervento' },
      { tipo: 'testo', chiave: 'premessa', titolo: '' },
      { tipo: 'tabella', titolo: 'Diritto di uscita per la sede', colonne: ['Voce', 'Fino a oggi', 'Dal prossimo ciclo'], da: 'voci', vuota: 'Nessuna voce.' },
      { tipo: 'testo', chiave: 'chiusura', titolo: '' },
      { tipo: 'firme', etichette: ['TOLI FIRE', 'Per presa visione (il cliente)'] }
    ],
    leggiDati: async function(contesto) {
      const g = contesto.lettera || { cliente: 'Cliente di esempio', sede: 'Sede di esempio, Pisa', data: dataLocaleISO(), motivo: 'scala alta da tenere', d1: 80, d2: 120 };
      return {
        destinatario: [['Spett.le', g.cliente], ['Sede', g.sede || '']],
        intervento: [['Intervento del', fd(g.data)], ['Motivo del secondo tecnico', g.motivo || '—']],
        voci: [['Diritto di uscita (viaggio e mezzo)', g.d1 ? euroBuono(g.d1) + ' + IVA (1 tecnico)' : '—', g.d2 ? euroBuono(g.d2) + ' + IVA (2 tecnici)' : 'da definire']],
        nomeCliente: g.cliente
      };
    },
    nomeFile: function(dati) { return 'Adeguamento_due_tecnici_' + (dati.nomeCliente || ''); }
  });
}

let letteraSecondoTecnicoInCorso = false;
async function scaricaLetteraSecondoTecnico(schedaId) {
  if (letteraSecondoTecnicoInCorso || !canSeePrezzi()) return;
  letteraSecondoTecnicoInCorso = true;
  try {
    const { data: s, error } = await db.from('schede_lavoro').select('*,clienti(ragione_sociale),ordini_lavoro(sede_id)').eq('id', schedaId).maybeSingle();
    if (error || !s) { toast('Buono non trovato', 'err'); return; }
    const sedeId = s.ordini_lavoro && s.ordini_lavoro.sede_id;
    let sede = null;
    if (sedeId) { const r = await db.from('sedi_cliente').select('*').eq('id', sedeId).maybeSingle(); sede = r.data || null; }
    let d1 = null, d2 = null;
    if (sede && sede.km_base !== null && sede.km_base !== undefined && sede.durata_base_min !== null && typeof calcolaUscita === 'function') {
      const base = { km: sede.km_base, durata_min: sede.durata_base_min, ore_lavoro: 0, p_uscita: 0, p_lavoro: 0, pedaggi: sede.pedaggi_euro ?? null, spese_accesso: sede.spese_accesso_euro ?? 0, materiale: 0 };
      const c1 = calcolaUscita(Object.assign({ tecnici: 1 }, base)), c2 = calcolaUscita(Object.assign({ tecnici: 2 }, base));
      if (!c1.errore) d1 = c1.diritto_uscita;
      if (!c2.errore) d2 = c2.diritto_uscita;
    }
    if (d2 === null) toast('La sede non ha ancora km e minuti: il diritto di uscita con due tecnici resta «da definire» nella lettera', 'err');
    await generaPdfDaModello('lettera_adeguamento_tecnici', { lettera: {
      cliente: (s.clienti && s.clienti.ragione_sociale) || '—',
      sede: sede ? [sede.nome, [sede.via, sede.civico].filter(Boolean).join(' '), sede.citta].filter(Boolean).join(', ') : '',
      data: s.data_intervento, motivo: s.secondo_tecnico_motivo, d1: d1, d2: d2 } }, { scarica: true });
    toast('Lettera scaricata: mandala al cliente prima del prossimo ciclo', 'ok');
  } catch (e) {
    toast('Lettera non generata: ' + (e.message || e), 'err');
  } finally { letteraSecondoTecnicoInCorso = false; }
}

// ── 3. Bozza della fattura ─────────────────────────────────────────────
function rigaCasi(descrizione, quantita, um, prezzo, incl, nota, chiave) {
  const p = r2Casi(prezzo);
  return { incl: !!incl, origine: 'scheda', fonte_prezzo: null, ddt_id: null, f2212: chiave, descrizione: descrizione,
    quantita: quantita, unita_misura: um || '', prezzo_unitario: p, prezzoProposto: p, sconto_perc: 0, nota: nota || '' };
}

async function urgenzaInGiornata(s) {
  if (!s.odl_id || typeof RUOLI_LEGGONO_RICHIESTE === 'undefined' || !RUOLI_LEGGONO_RICHIESTE.includes(ROLE)) return null;
  const r = await db.from('ticket_clienti').select('id,priorita,creato_il,titolo').eq('odl_id', s.odl_id).is('eliminato_il', null).limit(5);
  if (r.error) return null;
  return (r.data || []).find(function(t) { return t.priorita === 'urgente' && t.creato_il && dataLocaleISO(new Date(t.creato_il)) === s.data_intervento; }) || null;
}

// Testo della riga in fattura (il database lo riconosce con lo stesso inizio:
// «Visita addebitata: appuntamento del GG/MM/AAAA alle HH:MM»)
function descrizioneVisitaAddebitata(a) {
  return 'Visita addebitata: appuntamento del ' + fd(a.appuntamento_giorno) + ' alle ' + String(a.appuntamento_ora || '08:00').slice(0, 5) +
    (a.tipo === 'spostamento' ? ' spostato' : ' annullato') + ' con meno di ' + String(Number(a.soglia_ore) || 24).replace('.', ',') + ' ore di preavviso';
}
function testoAnnullamento(a) {
  return 'Appuntamento del ' + fd(a.appuntamento_giorno) + (a.appuntamento_ora ? ' alle ' + oraBreve(a.appuntamento_ora) : '') +
    (a.tipo === 'spostamento' ? ' spostato o tolto' : ' annullato dal cliente') + ' con ' + String(a.ore_preavviso).replace('.', ',') +
    ' ore di preavviso (meno di ' + String(a.soglia_ore).replace('.', ',') + ')';
}

// Addebiti già decisi dal titolare sullo stesso intervento (annullamento, uscita a vuoto)
async function addebitiDecisiIntervento(s) {
  const out = [];
  if (!s.odl_id) return out;
  const [ra, ru] = await Promise.all([
    db.from('annullamenti_visita').select('id,appuntamento_giorno,appuntamento_ora,tipo,soglia_ore,ore_preavviso,importo').eq('odl_id', s.odl_id).eq('addebito', 'addebitare'),
    db.from('schede_lavoro').select('id,data_intervento,uscita_vuoto_importo,motivo_impossibilitato').eq('odl_id', s.odl_id).eq('uscita_vuoto', 'addebitare').neq('id', s.id).is('eliminato_il', null)
  ]);
  (ra.error ? [] : ra.data || []).forEach(function(a) {
    out.push({ descrizione: descrizioneVisitaAddebitata(a), importo: Number(a.importo) || 0 });
  });
  (ru.error ? [] : ru.data || []).forEach(function(x) {
    out.push({ descrizione: 'Uscita a vuoto del ' + fd(x.data_intervento) + ' (cliente assente o sede inaccessibile all\'appuntamento)', importo: Number(x.uscita_vuoto_importo) || 0 });
  });
  if (!out.length) return out;
  // già in una fattura attiva dello stesso cliente: non si propone due volte
  const rf = await db.from('fatture_righe').select('descrizione,fatture!inner(cliente_id,stato,eliminato_il)')
    .eq('fatture.cliente_id', s.cliente_id).in('descrizione', out.map(function(x) { return x.descrizione; }));
  const gia = new Set((rf.error ? [] : rf.data || []).filter(function(r) { return r.fatture && !r.fatture.eliminato_il && r.fatture.stato !== 'annullata'; }).map(function(r) { return r.descrizione; }));
  return out.filter(function(x) { return !gia.has(x.descrizione); });
}

async function casiUscitaBozza(s, d, righe, prop) {
  const avvisi = [];
  if (!s || !d || d.garanzia || !(await verificaCasiUscitaDisponibile())) return avvisi;
  const div = margineDivisoreCasi();
  const divTesto = div.toFixed(2).replace('.', ',');
  const uscita = righe.find(function(r) { return r.f229 === 'uscita' || r.f229 === 'giro'; });
  const D = prop && prop.uscita ? Number(prop.uscita.D) || 0 : 0;
  const contrattoAttivo = !!(d.periodo && d.periodo.stato === 'attivo');
  const clausole = (d.contratto && d.contratto.clausole_contratto) || {};

  // Attesa: quarti d'ora oltre i minuti compresi, a costo orario ÷ 0,71
  if (s.attesa_inizio && s.attesa_fine) {
    const min = minutiAttesa(s.attesa_inizio, s.attesa_fine), q = quartiAttesa(min);
    let r = righe.find(function(x) { return x.f229 === 'attesa'; });
    if (!r) {
      const costoOra = typeof costoOrarioRegole === 'function' ? costoOrarioRegole(1, true) : 22.06;
      r = rigaCasi('Attesa sul posto oltre i minuti compresi', 1, 'quarti d\'ora', costoOra / 4 / div, false, '', 'attesa');
      r.f229 = 'attesa'; righe.push(r);
    }
    r.quantita = Math.max(q.quarti, 1);
    r.incl = q.quarti > 0;
    r.descrizione = 'Attesa sul posto del ' + fd(s.data_intervento) + ' (' + min + ' minuti, ' + q.compresi + ' compresi, poi a quarti d\'ora)';
    r.nota = 'Dal buono: attesa dalle ' + String(s.attesa_inizio).slice(0, 5) + ' alle ' + String(s.attesa_fine).slice(0, 5) + ' = ' + testoAttesa(min) + '. Quarto d\'ora a costo orario ÷ ' + divTesto + '.';
  }
  // Spesa di accesso imprevista: costo ÷ 0,71, spuntata se il contratto la prevede
  if (s.spesa_accesso_euro) {
    let r = righe.find(function(x) { return x.f229 === 'accessi'; });
    if (!r) { r = rigaCasi('', 1, '', 0, false, '', 'accessi'); r.f229 = 'accessi'; righe.push(r); }
    const p = r2Casi(Number(s.spesa_accesso_euro) / div);
    r.descrizione = 'Spese di accesso (' + (TIPI_SPESA_ACCESSO[s.spesa_accesso_tipo] || 'accesso') + ') del ' + fd(s.data_intervento);
    r.quantita = 1; r.prezzo_unitario = p; r.prezzoProposto = p;
    // spese fisse della sede già nel diritto di uscita (F22.9): niente spunta automatica, resta l'avviso
    const speseFisse = prop && prop.uscita ? Number(prop.uscita.spese) || 0 : 0;
    const clausola = contrattoAttivo && clausole.spese_accesso === true;
    r.incl = clausola && !(speseFisse > 0);
    r.nota = 'Pagati dal tecnico ' + euroBuono(s.spesa_accesso_euro) + ' ÷ ' + divTesto + '. ' +
      (speseFisse > 0
        ? 'Le spese fisse della sede (' + euroBuono(speseFisse) + ') sono già nel diritto di uscita: spunta questa riga solo se è una spesa diversa' +
          (clausola ? ' (il contratto prevede le spese di accesso a carico del cliente).' : '.')
        : (clausola ? 'Il contratto prevede le spese di accesso a carico del cliente.'
          : (contrattoAttivo ? 'Il contratto NON ha la clausola delle spese di accesso: costo TOLI, spunta solo se va addebitata.' : 'Cliente senza contratto in vigore: spunta se la spesa va addebitata.')));
  }
  // Secondo tecnico: costo TOLI la prima volta, poi si fattura
  if (s.secondo_tecnico) {
    const ore = Number(s.ore_lavorate) || (typeof oreDaOrari === 'function' ? oreDaOrari(s.ora_inizio, s.ora_fine) : 0) || 1;
    const costoOra = typeof costoOrarioRegole === 'function' ? costoOrarioRegole(1, false) : 18.75;
    const prima = s.secondo_tecnico_prima_volta === true;
    righe.push(rigaCasi('Secondo tecnico (' + (s.secondo_tecnico_motivo || 'intervento che richiede due tecnici') + ')', ore, 'ore', costoOra / div, !prima,
      prima ? 'Prima volta per questa sede: costo a carico di TOLI (riga non spuntata). Dal prossimo ciclo vale la lettera di adeguamento.'
        : 'La sede richiede due tecnici: costo orario ÷ ' + divTesto + ' per le ore del buono.', 'secondo_tecnico'));
  }
  // Ricambi scritti dal tecnico
  (Array.isArray(s.ricambi) ? s.ricambi : []).forEach(function(x) {
    righe.push(rigaCasi('Ricambio sostituito: ' + x.descrizione, Number(x.quantita) || 1, 'n.', 0, false,
      'Ricambio scritto dal tecnico: se è già in un DDT non serve; altrimenti scrivi il prezzo e spunta la riga.', 'ricambio'));
  });
  // Urgenza in giornata: diritto di uscita × 1,5 (non con la maggiorazione fuori orario, che lo comprende)
  const fuoriOrario = righe.some(function(r) { return r.incl && /^Maggiorazione intervento fuori orario/.test(r.descrizione || ''); });
  const urg = uscita && D > 0 && !fuoriOrario ? await urgenzaInGiornata(s) : null;
  if (urg) {
    const p = r2Casi(D * 1.5);
    uscita.descrizione = 'Diritto di uscita urgente in giornata (viaggio e mezzo)';
    uscita.prezzo_unitario = p; uscita.prezzoProposto = p; uscita.incl = true;
    uscita.nota = 'Chiamata urgente arrivata il giorno dell\'intervento: diritto di uscita ' + euroBuono(D) + ' × 1,5.';
  }
  // Ritorno per causa del cliente: nuova uscita con il diritto di uscita intero
  if (ritornoCliente(s.ritorno_causa)) {
    if (uscita && D > 0 && !urg) {
      uscita.descrizione = DESCRIZIONI_FATTURA_BUONO.uscita; uscita.prezzo_unitario = r2Casi(D); uscita.prezzoProposto = r2Casi(D); uscita.incl = true;
      uscita.nota = 'Ritorno per causa del cliente (' + (CAUSE_RITORNO[s.ritorno_causa] || '') + '): nuova uscita con il diritto di uscita intero.';
    }
    avvisi.push({ chiave: 'ritorno_cliente', testo: 'Ritorno per causa del cliente (' + (CAUSE_RITORNO[s.ritorno_causa] || s.ritorno_causa) + '): nuova uscita a suo carico. Avvisa il cliente prima di emettere la fattura.' });
  }
  // Tutti i presidi non trovati o inaccessibili = uscita a vuoto
  if ((d.nonControllati || []).length && !(d.controllati || []).length) {
    if (uscita) { uscita.incl = true; uscita.nota = 'Uscita a vuoto: nessun presidio controllato (tutti non trovati o inaccessibili). ' + (uscita.nota || ''); }
    avvisi.push({ chiave: 'uscita_vuoto_presidi', testo: 'Tutti i presidi sono risultati non trovati o inaccessibili: è un\'uscita a vuoto, si fattura la visita (diritto di uscita o visita programmata).' });
  }
  // Addebiti già decisi dal titolare sullo stesso intervento
  const addebiti = await addebitiDecisiIntervento(s).catch(function() { return []; });
  addebiti.forEach(function(a) {
    righe.push(rigaCasi(a.descrizione, 1, '', a.importo, a.importo > 0, 'Addebito deciso dal titolare.', 'addebito'));
  });
  // Ritorno per causa nostra: nessuna riga da fatturare
  if (ritornoNostro(s.ritorno_causa)) {
    righe.forEach(function(r) {
      if (r.f2212 === 'addebito') return;
      if (!r.f229 && !r.f2212 && r.origine === 'scheda' && !(Number(r.prezzo_unitario) > 0)) return; // riga descrittiva dell'intervento
      if (r.incl) r.nota = 'Ritorno per causa nostra: costo TOLI, riga non spuntata. ' + (r.nota || '');
      r.incl = false;
      if (r.calcolata) r.inclScelto = true;
    });
    avvisi.push({ chiave: 'ritorno_nostro', testo: 'Ritorno per causa nostra (' + (CAUSE_RITORNO[s.ritorno_causa] || s.ritorno_causa) + '): costo TOLI, nessuna riga da fatturare (righe non spuntate).' });
  }
  return avvisi;
}

// ── 4. Annullamento del cliente (finestra dell'intervento) ────────────────
if (typeof caricaBoxAppuntamentoOdl === 'function') {
  const caricaBoxAppuntamentoOdlPrimaF2212 = caricaBoxAppuntamentoOdl;
  // eslint-disable-next-line no-global-assign
  caricaBoxAppuntamentoOdl = async function(odlId) {
    const r = await caricaBoxAppuntamentoOdlPrimaF2212.apply(this, arguments);
    try {
      if (!odlId || !(await verificaCasiUscitaDisponibile())) return r;
      const rim = document.querySelector('#mo-appuntamento button[onclick^="rimandaAppuntamentoOdl"]');
      if (!rim || document.getElementById('moap-annulla-cliente')) return r;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn sm'; b.id = 'moap-annulla-cliente'; b.dataset.id = odlId;
      b.textContent = '🚫 Il cliente annulla l\'appuntamento';
      b.onclick = function() { annullaAppuntamentoCliente(this.dataset.id, this); };
      rim.parentNode.insertBefore(b, rim.nextSibling);
    } catch (e) { console.warn('Annullamento del cliente:', e); }
    return r;
  };
}

async function annullaAppuntamentoCliente(odlId, btn) {
  if (btn && btn.disabled) return;
  const motivo = (v('moap-motivo') || '').trim();
  if (motivo.length < 3) { toast('Scrivi nel campo Motivo chi ha annullato e perché', 'err'); if (ge('moap-motivo')) ge('moap-motivo').focus(); return; }
  if (btn) btn.disabled = true;   // doppio tocco: il secondo si ignora
  try {
    const { data: o } = await db.from('ordini_lavoro').select('id,appuntamento_giorno,appuntamento_ora').eq('id', odlId).maybeSingle();
    if (!o || !o.appuntamento_giorno) { toast('Appuntamento non trovato: ricarica', 'err'); return; }
    const quando = new Date(o.appuntamento_giorno + 'T' + (String(o.appuntamento_ora || '08:00').slice(0, 5)) + ':00');
    const ore = Math.round((quando - new Date()) / 360000) / 10;
    const soglia = typeof regolaCanone === 'function' ? regolaCanone('annullamento_penale_ore') : 24;
    if (!confirm('Il cliente annulla l\'appuntamento di ' + giornoLungo(o.appuntamento_giorno) + ' alle ' + oraBreve(o.appuntamento_ora) + '.\n' +
      (ore < soglia ? 'Mancano circa ' + String(ore).replace('.', ',') + ' ore (meno di ' + soglia + '): l\'addebito della visita lo propone il sito e lo decide il titolare.'
        : 'Mancano circa ' + String(ore).replace('.', ',') + ' ore: annullamento gratis.') +
      '\nL\'intervento torna alla segreteria per un appuntamento nuovo. Continuare?')) return;
    const { data, error } = await db.rpc('registra_annullamento_cliente', { p_odl_id: odlId, p_motivo: motivo });
    if (error) { toast('Non registrato: ' + error.message, 'err'); return; }
    const altri = data ? Number(data.altri_da_decidere) || 0 : 0;
    toast((data && data.addebito === 'da_decidere' ? 'Annullamento registrato: l\'addebito della visita va al titolare ✓'
      : data && data.addebito === 'gratis' ? 'Annullamento registrato (gratis) ✓' : 'Annullamento registrato ✓') +
      (altri ? ' — Attenzione: ' + (altri === 1 ? 'un appuntamento precedente era stato spostato' : altri + ' appuntamenti precedenti erano stati spostati') + ' con poco preavviso, l\'addebito lo decide il titolare' : ''), 'ok');
    if (typeof aggiornaDopoAppuntamento === 'function') await aggiornaDopoAppuntamento(odlId);
  } finally { if (btn) btn.disabled = false; }
}

// Proposta della visita (D intero o visita programmata di zona del contratto con giro fisso)
async function propostaVisitaAddebito(odlId, clienteId) {
  let sedeId = null;
  if (odlId) { const r = await db.from('ordini_lavoro').select('sede_id').eq('id', odlId).maybeSingle(); sedeId = r.data ? r.data.sede_id : null; }
  const u = typeof dirittoUscitaSedeFuoriOrario === 'function' ? await dirittoUscitaSedeFuoriOrario(sedeId, clienteId).catch(function() { return null; }) : null;
  if (!u || !(u.D > 0)) return null;
  const rc = await db.from('clienti_periodicita').select('*').eq('cliente_id', clienteId).limit(1);
  const c = rc.error ? null : (rc.data || [])[0];
  const det = c && c.canone_dettaglio;
  if (det && det.giro_fisso) {
    const div = Math.max(typeof regolaCanone === 'function' ? regolaCanone('quota_giro_divisore') : 4, 1);
    const min = typeof regolaCanone === 'function' ? regolaCanone('quota_giro_minima') : 15;
    return { importo: Number(det.quota_giro) > 0 ? r2Casi(det.quota_giro) : r2Casi(Math.max(u.D / div, min)), testo: 'visita programmata di zona (giro fisso del contratto)' };
  }
  return { importo: r2Casi(u.D), testo: 'diritto di uscita della sede' + (u.fonte === 'sede' ? '' : ' (minimo: sede senza km)') };
}

// Finestra del titolare (js/11, caricaUsciteAVuoto): importi proposti e annullamenti
async function dopoListaUsciteAVuoto(daDecidere) {
  if (!(await verificaCasiUscitaDisponibile())) return;
  const lista = ge('usv-lista');
  if (!lista) return;
  for (const s of (daDecidere || [])) {
    const inp = ge('usv-imp-' + s.id);
    if (!inp || inp.value) continue;
    const p = await propostaVisitaAddebito(s.odl_id, s.cliente_id).catch(function() { return null; });
    if (p && !inp.value) { inp.value = p.importo; inp.title = 'Proposta: ' + p.testo; inp.insertAdjacentHTML('afterend', '<div style="font-size:11px;color:var(--m)">Proposta: ' + esc(p.testo) + '</div>'); }
  }
  const campi = 'id,odl_id,cliente_id,appuntamento_giorno,appuntamento_ora,tipo,ore_preavviso,soglia_ore,motivo,registrato_da_nome,addebito,importo,decisione_nota,deciso_da_nome,deciso_il,clienti(ragione_sociale)';
  const dal = new Date(Date.now() - 60 * 86400000).toISOString();
  const [r, rd] = await Promise.all([
    db.from('annullamenti_visita').select(campi).eq('addebito', 'da_decidere').order('appuntamento_giorno').limit(100),
    db.from('annullamenti_visita').select(campi).in('addebito', ['addebitare', 'non_addebitare']).gte('deciso_il', dal).order('deciso_il', { ascending: false }).limit(100)
  ]);
  if (r.error) return;
  const l = r.data || [];
  const decisi = rd.error ? [] : rd.data || [];
  const soglia = typeof regolaCanone === 'function' ? regolaCanone('annullamento_penale_ore') : 24;
  let html = '<div style="font-size:13px;font-weight:700;margin:14px 0 6px">🚫 Appuntamenti annullati o spostati con meno di ' + esc(String(soglia)) + ' ore</div>';
  if (!l.length) html += '<div style="font-size:13px;color:var(--m)">✅ Nessun annullamento da decidere.</div>';
  html += l.map(function(a) { return cardAnnullamento(a, false); }).join('');
  if (decisi.length) {
    html += '<details style="margin-top:8px"><summary style="cursor:pointer;font-size:13px;font-weight:700">Decisi negli ultimi 60 giorni (' + decisi.length + ')</summary>' +
      decisi.map(function(a) { return cardAnnullamento(a, true); }).join('') + '</details>';
  }
  const box = document.createElement('div');
  box.id = 'usv-annullamenti';
  box.innerHTML = html;
  const vecchio = ge('usv-annullamenti');
  if (vecchio) vecchio.remove();
  lista.appendChild(box);
  for (const a of l) {
    const p = await propostaVisitaAddebito(a.odl_id, a.cliente_id).catch(function() { return null; });
    const inp = ge('ann-imp-' + a.id), t = ge('ann-prop-' + a.id);
    if (p && inp && !inp.value) { inp.value = p.importo; if (t) t.textContent = 'Proposta: ' + p.testo; }
  }
}

function cardAnnullamento(a, deciso) {
  const decisione = deciso
    ? '<div style="font-size:12px;margin-top:4px">' + (a.addebito === 'addebitare' ? '💶 Addebitata: <b>' + esc(euro(a.importo)) + '</b>' : 'Non addebitata') +
      (a.deciso_da_nome ? ' · ' + esc(a.deciso_da_nome) : '') + (a.deciso_il ? ' il ' + esc(fd(String(a.deciso_il).slice(0, 10))) : '') +
      (a.decisione_nota ? ' — ' + esc(a.decisione_nota) : '') + '</div>'
    : '';
  const campi = '<div class="g2" style="margin-top:6px"><div class="f" style="margin:0"><label>Importo (€)</label><input type="number" min="0" step="0.01" id="ann-imp-' + a.id + '"' +
      (deciso && a.importo ? ' value="' + esc(String(a.importo)) + '"' : '') + '><div id="ann-prop-' + a.id + '" style="font-size:11px;color:var(--m)"></div></div>' +
    '<div class="f" style="margin:0"><label>Nota</label><input type="text" maxlength="500" id="ann-nota-' + a.id + '"' + (deciso && a.decisione_nota ? ' value="' + esc(a.decisione_nota) + '"' : '') + '></div></div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
    '<button class="btn sm p" data-id="' + esc(a.id) + '" onclick="decidiAddebitoAnnullamento(this.dataset.id,\'addebitare\',this)">💶 Addebita la visita</button>' +
    '<button class="btn sm" data-id="' + esc(a.id) + '" onclick="decidiAddebitoAnnullamento(this.dataset.id,\'non_addebitare\',this)">Non addebitare</button></div>';
  return '<div class="card" style="margin:8px 0;padding:10px">' +
    '<div style="font-weight:700">' + esc((a.clienti && a.clienti.ragione_sociale) || '—') + '</div>' +
    '<div style="font-size:12px;color:var(--m)">' + esc(testoAnnullamento(a)) + ' — ' + esc(a.motivo) +
    (a.registrato_da_nome ? ' · registrato da ' + esc(a.registrato_da_nome) : '') + '</div>' + decisione +
    (deciso ? '<details style="margin-top:4px"><summary style="cursor:pointer;font-size:12px">✏️ Cambia decisione</summary>' + campi + '</details>' : campi) +
    '</div>';
}

async function decidiAddebitoAnnullamento(id, decisione, btn) {
  if (btn && btn.disabled) return;
  const imp = ge('ann-imp-' + id), nota = ge('ann-nota-' + id);
  const importo = imp && imp.value !== '' ? Number(imp.value) : null;
  if (decisione === 'addebitare' && !(importo > 0)) { toast('Indica l\'importo da addebitare', 'err'); if (imp) imp.focus(); return; }
  if (btn) btn.disabled = true;
  try {
    const args = { p_id: id, p_decisione: decisione, p_importo: decisione === 'addebitare' ? importo : null, p_nota: nota ? (nota.value || null) : null };
    let { error } = await db.rpc('decidi_addebito_annullamento', args);
    // già in una fattura emessa: il database chiede conferma, la fattura non cambia da sola
    if (error && error.hint === 'fattura_emessa') {
      if (!confirm(error.message + '\n\nOK = cambia la decisione (poi sistema la fattura)\nAnnulla = lascia com\'è')) return;
      ({ error } = await db.rpc('decidi_addebito_annullamento', Object.assign({ p_forza: true }, args)));
    }
    if (error) { toast('Non salvato: ' + error.message, 'err'); return; }
    toast(decisione === 'addebitare' ? 'Visita da addebitare: ' + euro(importo) + ' (riga proposta nella fattura dell\'intervento)' : 'Annullamento non addebitato', 'ok');
    if (typeof caricaUsciteAVuoto === 'function') await caricaUsciteAVuoto();
    if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
  } finally { if (btn) btn.disabled = false; }
}

// ── 5. Cosa tocca a me: annullamenti da decidere e ritorni nostri ─────────
async function apriRitorniNostri() {
  let el = ge('m-ritorni');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg'; el.id = 'm-ritorni';
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:560px"><div class="mh">↩️ Ritorni degli ultimi 30 giorni <button class="btn sm" onclick="closeM(\'m-ritorni\')">✕</button></div><div id="mrit-lista"><div class="load">Caricamento...</div></div></div>';
  openM('m-ritorni');
  const al = dataLocaleISO(), dal = aggiungiGiorniISO(al, -29);
  const { data, error } = await db.rpc('ritorni_conteggio', { p_dal: dal, p_al: al });
  const box = ge('mrit-lista');
  if (!box) return;
  if (error) { box.innerHTML = '<div class="empty">Elenco non disponibile: ' + esc(error.message) + '</div>'; return; }
  const l = data || [];
  if (!l.length) { box.innerHTML = '<div class="empty">✅ Nessun ritorno.</div>'; return; }
  box.innerHTML = '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Causa nostra = costo TOLI (nessuna riga in fattura). Contati per tecnico e per il mezzo assegnato al tecnico quel giorno.</div>' +
    listaCorta(l.map(function(r) {
      return '<div style="padding:8px 0;border-top:0.5px solid var(--bo);font-size:13px"><b>👷 ' + esc(r.tecnico || '—') + '</b> · 🚐 ' + esc(r.mezzo || 'nessun mezzo assegnato') +
        '<div style="font-size:12px">Causa nostra: <b>' + esc(String(r.ritorni_nostri)) + '</b> · causa del cliente: ' + esc(String(r.ritorni_cliente)) + '</div></div>';
    }), 5);
}

if (typeof registraFonteToccaAMe === 'function') {
  registraFonteToccaAMe({
    id: 'annullamenti-da-decidere', ruoli: ['titolare'], icona: '🚫', priorita: 22,
    titolo: 'Appuntamenti annullati o spostati con meno di 24 ore: decidere l\'addebito della visita',
    vai: function() { if (typeof apriUsciteAVuoto === 'function') apriUsciteAVuoto(); },
    conta: async function() {
      if (!(await verificaCasiUscitaDisponibile())) return null;
      return numeroTAM(contaTAM('annullamenti_visita').eq('addebito', 'da_decidere'), 'annullamenti da decidere');
    }
  });
  registraFonteToccaAMe({
    id: 'ritorni-nostri', ruoli: ['titolare', 'capo_tecnico'], icona: '↩️', priorita: 30,
    titolo: 'Ritorni per causa nostra negli ultimi 30 giorni (costo TOLI)',
    vai: function() { apriRitorniNostri(); },
    conta: async function() {
      if (!(await verificaCasiUscitaDisponibile())) return null;
      return numeroTAM(contaTAM('schede_lavoro').like('ritorno_causa', 'nostra%').is('eliminato_il', null)
        .gte('data_intervento', aggiungiGiorniISO(dataLocaleISO(), -29)), 'ritorni nostri');
    }
  });
}
