// =====================================================================
// js/145-prezzi-rinnovo.js — F16.44: passaggio dal prezzo storico al nuovo
// listino al RINNOVO del contratto (piano del titolare; decisioni di Toli D1
// e T3; vincoli di Erika del 03-07/12/2026; database:
// sql/122-passaggio-dal-prezzo-storico-nuovo). Caricare dopo js/144 e prima
// di js/19.
//
// Il contratto è la riga di clienti_periodicita (D1), i suoi prezzi quelli
// di prezzi_contratto (sql/119, js/142). 60 giorni prima della fine del
// contratto (la lista «📄 Contratti in scadenza» di js/39) il database
// confronta per ogni voce il prezzo che il cliente paga con il minimo
// (pavimento dopo la provvigione) e prepara una PROPOSTA. NESSUN PREZZO
// CAMBIA DA SOLO: decide il titolare.
// 1. Titolare: fonte 'prezzi-rinnovo' (pagina ⚖️ Decisioni e «Cosa tocca a
//    me»; urgente dopo il promemoria) con «✅ Applica tutto» (al minimo, si
//    può scrivere di più), «🟡 Prezzo intermedio» (con scadenza al massimo
//    12 mesi; il ritorno al minimo alla scadenza vale solo se spuntato) e
//    «✋ Lascia andare» (nessun aumento), sempre con il motivo. Fonte
//    'prezzi-rinnovo-tempi': contratti in grandi quantità «in attesa dei
//    tempi reali» (nessun aumento). Riga «🏷️ Prezzi al rinnovo» sotto ogni
//    contratto in scadenza con «⚖️ Decidi».
// 2. Rappresentante (solo i suoi clienti): nella stessa riga «in attesa
//    della decisione del titolare» (nessun numero) e, dopo la decisione, i
//    prezzi nuovi (in giallo quelli intermedi fino alla scadenza) con
//    «📄 Lettera dei prezzi del rinnovo» per il cliente.
// 3. Scheda del cliente (tab Periodicità, js/39): riquadro «🏷️ Prezzi del
//    rinnovo» per titolare, segreteria e rappresentante, sotto i prezzi
//    bloccati.
// Costi e pavimenti li legge SOLO il titolare (proposte_prezzi_rinnovo); gli
// altri ruoli ricevono da prezzi_rinnovo_clienti lo stato e i prezzi decisi.
// Senza sql/122 (regola promemoria_prezzi_rinnovo_1_gg assente): nessuna
// riga, nessuna fonte, nessuna richiesta in più.
// Finestre (create qui): m-prr-elenco (id prre-), m-prr-decidi (prrd-).
// =====================================================================

var RUOLI_PREZZI_RINNOVO = ['titolare', 'segreteria', 'rappresentante'];
var RUOLI_BOX_PREZZI_RINNOVO = ['titolare', 'rappresentante']; // come BOX_CONTRATTI_SCADENZA di js/39
var PREZZI_RINNOVO = { perCliente: {}, proposte: null, decisione: null };
var NOMI_SCELTA_RINNOVO = {
  applica: '✅ Applica tutto',
  intermedio: '🟡 Prezzo intermedio',
  lascia: '✋ Lascia andare'
};

// sql/122 eseguito? Dalla regola promemoria_prezzi_rinnovo_1_gg (regole lette al login)
function prezziRinnovoPronti() {
  return !!(typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe.promemoria_prezzi_rinnovo_1_gg);
}
function puoVederePrezziRinnovo() {
  return prezziRinnovoPronti() && RUOLI_PREZZI_RINNOVO.includes(ROLE) && typeof canSeePrezzi === 'function' && canSeePrezzi();
}
function euroPRR(n) {
  return n === null || n === undefined || n === '' ? '—' : euro(n);
}
function percPRR(n) {
  return n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('it-IT', { maximumFractionDigits: 2 }) + '%';
}
function dataPRR(iso) {
  return iso ? fd(String(iso).slice(0, 10)) : '—';
}

// ── 1. Riga sotto ogni contratto in scadenza (chiamate da js/39) ───────────
function htmlSegnapostoPrezziRinnovo(cliId) {
  if (!cliId || !RUOLI_BOX_PREZZI_RINNOVO.includes(ROLE) || !puoVederePrezziRinnovo()) return '';
  return '<div class="prr-riga" data-cli="' + esc(cliId) + '"></div>';
}

async function leggiPrezziRinnovoClienti(ids) {
  const elenco = (ids || []).filter(Boolean);
  if (!elenco.length || !puoVederePrezziRinnovo()) return null;
  const { data, error } = await db.rpc('prezzi_rinnovo_clienti', { p_clienti: elenco });
  if (error) { console.warn('Prezzi al rinnovo:', error.message); return null; }
  elenco.forEach(function(id) { delete PREZZI_RINNOVO.perCliente[id]; });
  (data || []).forEach(function(s) { PREZZI_RINNOVO.perCliente[s.cliente_id] = s; });
  return data || [];
}

async function caricaPrezziRinnovoScadenza(contratti) {
  if (!RUOLI_BOX_PREZZI_RINNOVO.includes(ROLE) || !puoVederePrezziRinnovo()) return;
  const ids = (contratti || []).map(function(c) { return c.cliente_id; });
  const dati = await leggiPrezziRinnovoClienti(ids);
  if (!dati) return;
  document.querySelectorAll('.prr-riga[data-cli]').forEach(function(el) {
    const s = PREZZI_RINNOVO.perCliente[el.dataset.cli];
    el.innerHTML = s ? htmlStatoPrezziRinnovo(s, 'scadenza') : '';
  });
}

// Prezzi decisi (per tutti i ruoli che li vedono): in giallo l'intermedio
function htmlPrezziDecisiRinnovo(s) {
  const voci = s.voci || [];
  if (!voci.length) return '';
  const giallo = !!s.intermedio_attivo;
  return '<div class="' + (giallo ? 'al2 w' : '') + '" style="font-size:12px;margin-top:4px;overflow-wrap:anywhere' + (giallo ? '' : ';color:var(--m)') + '">' +
    voci.map(function(v) {
      let t = esc(v.descrizione || 'Voce') + (v.unita_misura ? ' (' + esc(v.unita_misura) + ')' : '') + ': ' +
        esc(euroPRR(v.prezzo_attuale)) + ' → <b>' + esc(euroPRR(v.prezzo_nuovo)) + '</b> dal ' + esc(dataPRR(s.decorrenza));
      if (v.fino) {
        t += ' <span class="bx bwarn" style="font-size:10px">prezzo intermedio fino al ' + esc(dataPRR(v.fino)) + '</span>';
        t += v.prezzo_dopo !== null && v.prezzo_dopo !== undefined
          ? ', poi <b>' + esc(euroPRR(v.prezzo_dopo)) + '</b> dal ' + esc(dataPRR(v.dal_dopo))
          : '';
      }
      return '<div>' + t + '</div>';
    }).join('') + '</div>';
}

function htmlStatoPrezziRinnovo(s, dove) {
  if (!s) return '';
  const tit = ROLE === 'titolare';
  const stile = 'font-size:12px;margin-top:6px;overflow-wrap:anywhere';
  let h = '';
  if (s.stato === 'da_decidere' && tit) {
    h = '<div style="' + stile + '">🏷️ <b>Prezzi al rinnovo</b>: ' + esc(String(s.voci_sotto || 0)) + (Number(s.voci_sotto) === 1 ? ' voce' : ' voci') +
      ' sotto il minimo, aumento del cliente <b>+' + esc(percPRR(s.aumento_perc)) + '</b>' +
      (s.oltre_tetto ? ' <span class="bx berr" style="font-size:10px">⚠️ oltre il tetto del ' + esc(percPRR(s.tetto_perc)) + '</span>' : '') +
      ' · dal ' + esc(dataPRR(s.decorrenza)) +
      ' <button class="btn sm p" type="button" style="margin-left:4px" onclick="apriProposteRinnovo()">⚖️ Decidi</button></div>';
  } else if (s.stato === 'in_attesa_tempi' && tit) {
    h = '<div style="' + stile + ';color:var(--m)">🏷️ <b>Prezzi al rinnovo</b>: ⏳ in attesa dei tempi reali (voci in grandi quantità): nessun aumento per ora.</div>';
  } else if (s.stato === 'in_attesa_titolare') {
    h = '<div style="' + stile + ';color:var(--m)">🏷️ <b>Prezzi al rinnovo</b>: in attesa della decisione del titolare. Il rinnovo va avanti come sempre.</div>';
  } else if (s.stato === 'invariata') {
    h = '<div style="' + stile + ';color:var(--m)">🏷️ <b>Prezzi del rinnovo</b>: restano quelli di oggi' +
      (s.deciso_da_nome ? ' (deciso da ' + esc(s.deciso_da_nome) + (s.deciso_il ? ', ' + esc(dataPRR(s.deciso_il)) : '') + ')' : '') + '.</div>';
  } else if (s.stato === 'decisa') {
    h = '<div style="' + stile + '">🏷️ <b>Prezzi del rinnovo</b> decisi' +
      (s.deciso_da_nome ? ' da ' + esc(s.deciso_da_nome) + (s.deciso_il ? ' il ' + esc(dataPRR(s.deciso_il)) : '') : '') + ':' +
      htmlPrezziDecisiRinnovo(s) +
      (s.motivo ? '<div style="color:var(--m)">Motivo: «' + esc(s.motivo) + '»</div>' : '') +
      (s.lettera ? '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:6px">' +
        '<button class="btn sm' + (s.lettera_il ? '' : ' p') + '" type="button" data-cli="' + esc(s.cliente_id) + '" onclick="scaricaLetteraRinnovoPrezzi(this.dataset.cli)">📄 Lettera dei prezzi del rinnovo</button>' +
        '<span style="font-size:11px;color:var(--m)">' + (s.lettera_il ? 'generata il ' + esc(dataPRR(s.lettera_il)) + (s.lettera_da_nome ? ' da ' + esc(s.lettera_da_nome) : '') : '<b>da mandare al cliente</b>') + '</span></div>' : '') +
      '</div>';
  }
  return h;
}

// ── 2. Scheda del cliente (tab Periodicità, chiamate da js/39) ─────────────
function htmlPrezziRinnovoBox(perio) {
  if (!perio || !perio.preventivo_id || !puoVederePrezziRinnovo()) return '';
  return '<div id="perio-prezzi-rinnovo-box" style="margin-top:8px"></div>';
}

async function caricaPrezziRinnovoScheda(cliId) {
  const box = ge('perio-prezzi-rinnovo-box');
  if (!box || !cliId || !puoVederePrezziRinnovo()) return;
  const dati = await leggiPrezziRinnovoClienti([cliId]);
  if (!ge('perio-prezzi-rinnovo-box')) return;
  const s = dati ? PREZZI_RINNOVO.perCliente[cliId] : null;
  const h = s ? htmlStatoPrezziRinnovo(s, 'scheda') : '';
  box.innerHTML = h ? '<div style="background:var(--bg);border-radius:var(--rs);padding:10px">' + h + '</div>' : '';
}

// ── 3. Proposte del titolare (fonte di ⚖️ Decisioni) ──────────────────────
async function leggiProposteRinnovo() {
  if (ROLE !== 'titolare' || !prezziRinnovoPronti()) return null;
  const { data, error } = await db.rpc('proposte_prezzi_rinnovo');
  if (error) { console.warn('Prezzi al rinnovo:', error.message); return null; }
  PREZZI_RINNOVO.proposte = data || { proposte: [] };
  return PREZZI_RINNOVO.proposte;
}

function preparaFinestrePrezziRinnovo() {
  if (ge('m-prr-decidi')) return;
  document.body.insertAdjacentHTML('beforeend',
    '<div class="mbg" id="m-prr-elenco"><div class="modal" style="max-width:680px">' +
      '<button class="x" onclick="closeM(\'m-prr-elenco\')">×</button>' +
      '<h3>🏷️ Prezzi dei contratti al rinnovo</h3>' +
      '<div class="al2 i" style="margin-bottom:8px;font-size:12px">Contratti che scadono entro il preavviso del rinnovo con voci pagate meno del minimo (dopo la provvigione del venditore). Nessun prezzo cambia da solo: decidi tu, con il motivo. Senza la tua decisione il rinnovo va avanti come sempre (ricevi un promemoria).</div>' +
      '<div id="prre-elenco"></div>' +
    '</div></div>' +
    '<div class="mbg" id="m-prr-decidi"><div class="modal" style="max-width:560px">' +
      '<button class="x" onclick="closeM(\'m-prr-decidi\')">×</button>' +
      '<h3 id="prrd-titolo">Decisione</h3>' +
      '<div id="prrd-testo" class="al2 i" style="margin-bottom:10px;font-size:12px;overflow-wrap:anywhere"></div>' +
      '<div id="prrd-voci"></div>' +
      '<div id="prrd-intermedio-box">' +
        '<div class="f"><label for="prrd-fino">Prezzo intermedio fino al *</label><input type="date" id="prrd-fino"><div id="prrd-fino-nota" style="font-size:11px;color:var(--m);margin-top:4px"></div></div>' +
        '<label style="display:flex;gap:8px;align-items:flex-start;font-size:13px;margin:4px 0 8px"><input type="checkbox" id="prrd-poi"> <span>Dal giorno dopo la scadenza torna al minimo (il prezzo di destra di ogni voce)</span></label>' +
        '<div style="font-size:11px;color:var(--m);margin-bottom:8px">Senza la spunta il prezzo intermedio resta anche dopo la scadenza: quel giorno ricevi un avviso e decidi tu.</div>' +
      '</div>' +
      '<div class="f"><label for="prrd-motivo">Motivo *</label><textarea id="prrd-motivo" rows="3" maxlength="1000" placeholder="es. Cliente storico, aumento in due passi"></textarea></div>' +
      '<div class="ma"><button class="btn" onclick="closeM(\'m-prr-decidi\')">Annulla</button><button class="btn p" id="prrd-conferma" onclick="confermaDecisionePrezziRinnovo()">Conferma</button></div>' +
    '</div></div>');
  ['m-prr-elenco', 'm-prr-decidi'].forEach(function(id) {
    const m = ge(id);
    m.addEventListener('click', function(e) { if (e.target === m) m.classList.remove('on'); });
  });
}

async function apriProposteRinnovo() {
  if (ROLE !== 'titolare') return;
  preparaFinestrePrezziRinnovo();
  ge('prre-elenco').innerHTML = '<div class="avv-vuoto">⏳ Prezzi dei contratti al rinnovo…</div>';
  openM('m-prr-elenco');
  const d = await leggiProposteRinnovo();
  if (!d) { ge('prre-elenco').innerHTML = '<div class="avv-vuoto">Proposte non lette: riprova più tardi.</div>'; return; }
  disegnaProposteRinnovo();
}

function totaliProposta(p) {
  let oggi = 0, nuovo = 0;
  (p.voci || []).forEach(function(v) {
    const q = Number(v.quantita) || 0;
    oggi += q * (Number(v.prezzo) || 0);
    nuovo += q * (v.sotto ? Number(v.pavimento) || 0 : Number(v.prezzo) || 0);
  });
  return { oggi: Math.round(oggi * 100) / 100, nuovo: Math.round(nuovo * 100) / 100 };
}

function disegnaProposteRinnovo() {
  const box = ge('prre-elenco');
  const d = PREZZI_RINNOVO.proposte || {};
  const righe = d.proposte || [];
  if (!box) return;
  if (!righe.length) { box.innerHTML = '<div class="avv-vuoto">Nessun prezzo da decidere al rinnovo 🎉</div>'; return; }
  box.innerHTML = righe.map(function(p, i) {
    const attesa = p.stato === 'in_attesa_tempi';
    const etichette = [];
    if (attesa) etichette.push('<span class="dec-etichetta">⏳ In attesa dei tempi reali</span>');
    if (p.oltre_tetto) etichette.push('<span class="dec-etichetta dec-prom">📈 +' + esc(percPRR(p.aumento_perc)) + ' oltre il tetto del ' + esc(percPRR(p.tetto_perc)) + '</span>');
    else if (!attesa) etichette.push('<span class="dec-etichetta">📈 +' + esc(percPRR(p.aumento_perc)) + ' entro il tetto del ' + esc(percPRR(p.tetto_perc)) + '</span>');
    if (p.promemoria2_il) etichette.push('<span class="dec-etichetta dec-prom">⏰ Secondo promemoria</span>');
    else if (p.promemoria1_il) etichette.push('<span class="dec-etichetta">⏰ Promemoria</span>');
    const tot = totaliProposta(p);
    const voci = (p.voci || []).filter(function(v) { return v.sotto; }).map(function(v) {
      const st = v.storico ? ' · ultimi 12 mesi ' + euroPRR(v.storico.prezzo) + ' (' + (v.storico.fonte === 'fattura' ? 'fattura' : 'preventivo') + (v.storico.numero ? ' n. ' + v.storico.numero : '') + ' del ' + dataPRR(v.storico.data) + ')' : '';
      return '<div style="border-top:0.5px solid var(--bo);padding:4px 0">' + esc(v.descrizione) + (v.quantita ? ' ×' + esc(String(Number(v.quantita))) : '') +
        (v.gq ? ' <span class="bx bgray" style="font-size:10px">grandi quantità</span>' : '') +
        '<br>oggi <b>' + esc(euroPRR(v.prezzo)) + '</b> · minimo <b>' + esc(euroPRR(v.pavimento)) + '</b>' +
        ' (costo ' + esc(euroPRR(v.costo)) + ', provvigione ' + esc(percPRR(v.provvigione_perc)) + ')' + esc(st) + '</div>';
    }).join('');
    const bottoni = [];
    if (!attesa) {
      bottoni.push('<button type="button" class="btn sm p" onclick="apriDecisionePrezziRinnovo(' + i + ',\'applica\')">' + NOMI_SCELTA_RINNOVO.applica + '</button>');
      bottoni.push('<button type="button" class="btn sm" onclick="apriDecisionePrezziRinnovo(' + i + ',\'intermedio\')">' + NOMI_SCELTA_RINNOVO.intermedio + '</button>');
      bottoni.push('<button type="button" class="btn sm" onclick="apriDecisionePrezziRinnovo(' + i + ',\'lascia\')">' + NOMI_SCELTA_RINNOVO.lascia + '</button>');
    }
    if (p.cliente_id && typeof apriContrattoCliente === 'function') bottoni.push('<button type="button" class="btn sm" onclick="closeM(\'m-prr-elenco\');apriContrattoCliente(\'' + esc(p.cliente_id) + '\')">Apri il contratto</button>');
    return '<div class="avv-card dec-card' + (p.oltre_tetto || p.promemoria2_il ? ' urgente' : '') + '" id="prre-' + esc(p.id) + '">' +
      '<div class="dec-riga-testa">' + etichette.join('') + '</div>' +
      '<div class="avv-testo"><b>' + esc(p.cliente || 'Cliente') + '</b> · contratto fino al ' + esc(dataPRR(p.fine_contratto)) +
        (p.rappresentante ? ' · ' + esc(p.rappresentante) : ' · senza venditore') + '</div>' +
      (attesa ? '<div class="al2 i" style="font-size:12px;margin:4px 0">In attesa dei tempi reali: nessun aumento finché la sede non ha ' + esc(String(Number(p.tempi_reali_richiesti) || 3)) + ' mesi di tempi reali (oggi ' + esc(String(Number(p.tempi_reali_mesi) || 0)) + '). Il rinnovo va avanti con i prezzi di oggi.</div>' : '') +
      '<div class="avv-meta">Prezzi dal ' + esc(dataPRR(p.decorrenza)) + ' · totale annuo ' + esc(euroPRR(tot.oggi)) + ' → ' + esc(euroPRR(tot.nuovo)) + voci + '</div>' +
      '<div class="avv-azioni dec-azioni">' + bottoni.join('') + '</div>' +
    '</div>';
  }).join('');
}

function apriDecisionePrezziRinnovo(i, scelta) {
  const p = ((PREZZI_RINNOVO.proposte && PREZZI_RINNOVO.proposte.proposte) || [])[i];
  if (!p || ROLE !== 'titolare' || p.stato !== 'da_decidere') return;
  preparaFinestrePrezziRinnovo();
  PREZZI_RINNOVO.decisione = { p: p, scelta: scelta };
  ge('prrd-titolo').textContent = NOMI_SCELTA_RINNOVO[scelta] || 'Decisione';
  const tot = totaliProposta(p);
  ge('prrd-testo').innerHTML = '<b>' + esc(p.cliente || '') + '</b> · contratto fino al ' + esc(dataPRR(p.fine_contratto)) +
    '<br>Totale annuo oggi ' + esc(euroPRR(tot.oggi)) + ', al minimo ' + esc(euroPRR(tot.nuovo)) + ' (+' + esc(percPRR(p.aumento_perc)) + (p.oltre_tetto ? ', oltre il tetto del ' + esc(percPRR(p.tetto_perc)) : '') + ')' +
    (scelta === 'applica' ? '<br>I prezzi nuovi valgono dal <b>' + esc(dataPRR(p.decorrenza)) + '</b> (o dal giorno dopo il preavviso della lettera, se decidi tardi). Puoi scrivere un prezzo più alto del minimo, non più basso. Il venditore riceve un avviso e scarica la lettera per il cliente.' : '') +
    (scelta === 'intermedio' ? '<br>Prezzo tra quello di oggi e il minimo, dal <b>' + esc(dataPRR(p.decorrenza)) + '</b> fino alla data che scegli (al massimo 12 mesi). Il venditore riceve un avviso e scarica la lettera.' : '') +
    (scelta === 'lascia' ? '<br>Nessun aumento al rinnovo: i prezzi restano quelli di oggi e il contratto si rinnova come sempre. Il venditore riceve un avviso.' : '');
  const conPrezzi = scelta === 'applica' || scelta === 'intermedio';
  ge('prrd-voci').innerHTML = conPrezzi ? (p.voci || []).filter(function(v) { return v.sotto; }).map(function(v, k) {
    const pav = Number(v.pavimento);
    const att = Number(v.prezzo);
    // proposta dell'intermedio: +25% (il tetto), sempre sotto il minimo
    const tetto = Number(p.tetto_perc) || 25;
    let inter = Math.ceil(att * (1 + tetto / 100) * 100 - 1e-6) / 100;
    if (inter >= pav) inter = Math.round((pav - 0.01) * 100) / 100;
    if (inter <= att) inter = '';
    const valore = scelta === 'applica' ? pav.toFixed(2) : (inter === '' ? '' : inter.toFixed(2));
    return '<div class="f"><label for="prrd-p-' + k + '">' + esc(v.descrizione) + ' — oggi ' + esc(euroPRR(att)) + ', minimo ' + esc(euroPRR(pav)) + '</label>' +
      '<input type="number" id="prrd-p-' + k + '" data-riga="' + esc(v.riga_id) + '" step="0.01" inputmode="decimal"' +
      (scelta === 'applica' ? ' min="' + pav.toFixed(2) + '"' : ' min="' + (att + 0.01).toFixed(2) + '" max="' + (pav - 0.01).toFixed(2) + '"') +
      ' value="' + esc(valore) + '"></div>';
  }).join('') : '';
  ge('prrd-intermedio-box').style.display = scelta === 'intermedio' ? '' : 'none';
  if (scelta === 'intermedio') {
    ge('prrd-fino').min = String(p.decorrenza || '').slice(0, 10);
    ge('prrd-fino').max = String(p.intermedio_max || '').slice(0, 10);
    ge('prrd-fino').value = '';
    ge('prrd-poi').checked = false;
    ge('prrd-fino-nota').textContent = 'Dal ' + dataPRR(p.decorrenza) + ' al ' + dataPRR(p.intermedio_max) + ' (al massimo 12 mesi).';
  }
  ge('prrd-motivo').value = '';
  openM('m-prr-decidi');
}

async function confermaDecisionePrezziRinnovo() {
  const dec = PREZZI_RINNOVO.decisione;
  if (!dec) return;
  const motivo = String(ge('prrd-motivo').value || '').trim();
  if (motivo.length < 3) { toast('Scrivi il motivo (almeno 3 caratteri)', 'err'); ge('prrd-motivo').focus(); return; }
  const prezzi = [];
  let errore = '';
  document.querySelectorAll('#prrd-voci input[data-riga]').forEach(function(inp) {
    const n = Number(String(inp.value || '').replace(',', '.'));
    if (!isFinite(n) || n <= 0) { errore = errore || 'Scrivi tutti i prezzi'; return; }
    prezzi.push({ riga_id: inp.dataset.riga, prezzo: Math.round(n * 100) / 100 });
  });
  if (errore) { toast(errore, 'err'); return; }
  if (dec.scelta === 'intermedio' && !ge('prrd-fino').value) { toast('Scrivi fino a quando vale il prezzo intermedio', 'err'); ge('prrd-fino').focus(); return; }
  const btn = ge('prrd-conferma');
  btn.disabled = true;
  try {
    const { error } = await db.rpc('decidi_prezzi_rinnovo', {
      p_id: dec.p.id,
      p_scelta: dec.scelta,
      p_motivo: motivo,
      p_prezzi: dec.scelta === 'lascia' ? null : prezzi,
      p_fino: dec.scelta === 'intermedio' ? ge('prrd-fino').value : null,
      p_poi_pieno: dec.scelta === 'intermedio' ? ge('prrd-poi').checked : false
    });
    if (error) { toast('Non salvato: ' + error.message, 'err'); return; }
    closeM('m-prr-decidi');
    PREZZI_RINNOVO.decisione = null;
    toast(dec.scelta === 'lascia' ? 'Decisione salvata ✓ I prezzi restano quelli di oggi' : 'Prezzi del rinnovo decisi ✓ Il venditore riceve l\'avviso con la lettera', 'ok');
    await leggiProposteRinnovo();
    disegnaProposteRinnovo();
    const pg = ge('pg-decisioni');
    if (pg && pg.classList.contains('on') && typeof loadDecisioni === 'function') loadDecisioni();
    if (typeof caricaContrattiInScadenzaDashboard === 'function' && ge(BOX_CONTRATTI_SCADENZA[ROLE] || '')) caricaContrattiInScadenzaDashboard().catch(function() {});
  } finally {
    btn.disabled = false;
  }
}

// ── 4. Lettera dei prezzi del rinnovo (venditore, segreteria, titolare) ─────
if (typeof registraModelloPdf === 'function') {
  registraModelloPdf('lettera_rinnovo_prezzi', {
    nome: 'Lettera dei prezzi del rinnovo',
    titolo: 'PREZZI DEL CONTRATTO DAL RINNOVO',
    testi: {
      premessa: { etichetta: 'Comunicazione', testo: 'Gentile Cliente, in vista del rinnovo del contratto di manutenzione in essere, Vi comunichiamo i prezzi delle voci sotto elencate in vigore dalla data indicata. Le voci non elencate restano invariate.' },
      chiusura: { etichetta: 'Chiusura', testo: 'Le altre condizioni del contratto restano invariate. Per qualsiasi chiarimento il Vostro referente commerciale resta a disposizione. Cordiali saluti.' }
    },
    sezioni: [
      { tipo: 'campi', titolo: 'Destinatario', da: 'destinatario' },
      { tipo: 'campi', titolo: 'Contratto', da: 'contratto' },
      { tipo: 'testo', chiave: 'premessa', titolo: '' },
      { tipo: 'tabella', titolo: 'Prezzi dal rinnovo', colonne: ['Voce', 'U.M.', 'Prezzo attuale', 'Nuovo prezzo', 'In vigore'], da: 'voci', vuota: 'Nessuna voce.' },
      { tipo: 'testo', chiave: 'chiusura', titolo: '' },
      { tipo: 'firme', etichette: ['TOLI FIRE', 'Per presa visione (il cliente)'] }
    ],
    leggiDati: async function(contesto) {
      // PDF di prova (Impostazioni > Modelli dei PDF): dati d'esempio
      const g = contesto.lettera || { cliente: 'Cliente di esempio', indirizzo: 'Via di esempio 1, 56100 Pisa (PI)', decorrenza: dataLocaleISO(), preventivo_numero: 1,
        contratto_fine: dataLocaleISO(), voci: [{ descrizione: 'Controllo semestrale estintore', unita_misura: 'pz', prezzo_attuale: 3, prezzo_nuovo: 3.75, dal: dataLocaleISO(), prezzo_dopo: 4.10, dal_dopo: aggiungiGiorniISO(dataLocaleISO(), 180) }] };
      const righe = [];
      (g.voci || []).forEach(function(v) {
        const dal = v.dal || g.decorrenza;
        const conDopo = v.prezzo_dopo !== null && v.prezzo_dopo !== undefined && v.dal_dopo;
        righe.push([v.descrizione, v.unita_misura || '', euroPRR(v.prezzo_attuale), euroPRR(v.prezzo_nuovo),
          conDopo ? 'dal ' + dataPRR(dal) + ' al ' + dataPRR(aggiungiGiorniISO(String(v.dal_dopo).slice(0, 10), -1)) : 'dal ' + dataPRR(dal)]);
        if (conDopo) righe.push([v.descrizione, v.unita_misura || '', euroPRR(v.prezzo_nuovo), euroPRR(v.prezzo_dopo), 'dal ' + dataPRR(v.dal_dopo)]);
      });
      return {
        destinatario: [['Spett.le', g.cliente], ['Indirizzo', g.indirizzo || ''], ['PEC', g.pec || '']],
        contratto: [['Preventivo', g.preventivo_numero ? 'n. ' + g.preventivo_numero : ''],
          ['Contratto in essere fino al', dataPRR(g.contratto_fine)],
          ['Prezzi nuovi dal', dataPRR(g.decorrenza)]],
        voci: righe,
        nomeCliente: g.cliente,
        decorrenza: g.decorrenza
      };
    },
    nomeFile: function(dati) { return 'Prezzi_rinnovo_' + (dati.nomeCliente || '') + '_dal_' + String(dati.decorrenza || '').slice(0, 10); }
  });
}

async function scaricaLetteraRinnovoPrezzi(cliId) {
  if (!cliId || !puoVederePrezziRinnovo()) return;
  const { data, error } = await db.rpc('lettera_rinnovo_prezzi', { p_cliente_id: cliId });
  if (error) { toast('Lettera non letta: ' + error.message, 'err'); return; }
  if (!data) { toast('Nessuna lettera: i prezzi del rinnovo non sono ancora decisi', 'err'); return; }
  try {
    await generaPdfDaModello('lettera_rinnovo_prezzi', { lettera: data }, { scarica: true });
  } catch (e) {
    toast('Lettera non generata: ' + (e.message || e), 'err');
    return;
  }
  // segnata da chi la manda (venditore o segreteria): la segreteria non ne
  // manda una seconda con le lettere di adeguamento
  if (ROLE === 'rappresentante' || ROLE === 'segreteria') {
    const r = await db.rpc('segna_lettera_rinnovo_prezzi', { p_proposta: data.proposta_id });
    if (r.error) console.warn('Lettera dei prezzi del rinnovo:', r.error.message);
    toast('Lettera scaricata: mandala al cliente prima del ' + dataPRR(data.decorrenza), 'ok');
  } else {
    toast('Lettera scaricata (la manda il venditore o la segreteria prima del ' + dataPRR(data.decorrenza) + ')', 'ok');
  }
  await leggiPrezziRinnovoClienti([cliId]);
  document.querySelectorAll('.prr-riga[data-cli="' + cliId + '"]').forEach(function(el) {
    el.innerHTML = htmlStatoPrezziRinnovo(PREZZI_RINNOVO.perCliente[cliId], 'scadenza');
  });
  if (ge('perio-prezzi-rinnovo-box')) await caricaPrezziRinnovoScheda(cliId);
}

// ── Avvisi (tipi e azioni rapide) ────────────────────────────────────────
if (typeof TIPI_AVVISO !== 'undefined') {
  TIPI_AVVISO.prezzi_rinnovo_promemoria = { icona: '🏷️', nome: 'Prezzi del rinnovo da decidere' };
  TIPI_AVVISO.prezzi_rinnovo_sollecito = { icona: '⏰', nome: 'Prezzi del rinnovo: secondo promemoria' };
  TIPI_AVVISO.prezzi_rinnovo_intermedio = { icona: '🟡', nome: 'Prezzo intermedio arrivato alla scadenza' };
  TIPI_AVVISO.prezzi_rinnovo_decisi = { icona: '🏷️', nome: 'Prezzi del rinnovo decisi: lettera per il cliente' };
}
if (typeof registraAzioneRapidaAvviso === 'function') {
  ['prezzi_rinnovo_promemoria', 'prezzi_rinnovo_sollecito'].forEach(function(tipo) {
    registraAzioneRapidaAvviso(tipo, {
      etichetta: '⚖️ Decidi i prezzi',
      puo: function() { return ROLE === 'titolare' && prezziRinnovoPronti(); },
      fai: function() { closeM('m-avvisi'); return apriProposteRinnovo(); }
    });
  });
  registraAzioneRapidaAvviso('prezzi_rinnovo_decisi', {
    etichetta: '📄 Lettera dei prezzi del rinnovo',
    puo: function(a) { return !!a.rif_id && puoVederePrezziRinnovo(); },
    fai: function(a) { return scaricaLetteraRinnovoPrezzi(a.rif_id); }
  });
}

// ── Fonti di "Cosa tocca a me" e della pagina ⚖️ Decisioni ──────────────────
if (typeof registraFonteToccaAMe === 'function') {
  registraFonteToccaAMe({
    id: 'prezzi-rinnovo', ruoli: ['titolare'], icona: '🏷️', priorita: 26,
    titolo: 'Prezzi dei contratti al rinnovo da decidere',
    vai: function() { apriProposteRinnovo(); },
    conta: async function(giro) {
      if (!prezziRinnovoPronti()) return null;
      const d = giro && giro.memo ? await giro.memo('prezzi-rinnovo', leggiProposteRinnovo) : await leggiProposteRinnovo();
      if (!d) return null;
      const aperte = (d.proposte || []).filter(function(p) { return p.stato === 'da_decidere'; });
      const oltre = aperte.filter(function(p) { return p.oltre_tetto; }).length;
      return {
        n: aperte.length,
        nota: oltre ? oltre + (oltre === 1 ? ' contratto oltre il tetto di aumento' : ' contratti oltre il tetto di aumento') : undefined,
        livello: aperte.some(function(p) { return p.promemoria1_il; }) ? 'urgente' : undefined
      };
    }
  });
  registraFonteToccaAMe({
    id: 'prezzi-rinnovo-tempi', ruoli: ['titolare'], icona: '⏳', priorita: 27,
    titolo: 'Prezzi al rinnovo in attesa dei tempi reali (contratti in grandi quantità)',
    vai: function() { apriProposteRinnovo(); },
    conta: async function(giro) {
      if (!prezziRinnovoPronti()) return null;
      const d = giro && giro.memo ? await giro.memo('prezzi-rinnovo', leggiProposteRinnovo) : await leggiProposteRinnovo();
      if (!d) return null;
      const attesa = (d.proposte || []).filter(function(p) { return p.stato === 'in_attesa_tempi'; });
      return {
        n: attesa.length,
        nota: attesa.length ? 'In attesa dei tempi reali: nessun aumento per ' + attesa.map(function(p) { return p.cliente || 'cliente'; }).slice(0, 5).join(', ') : undefined
      };
    }
  });
}
