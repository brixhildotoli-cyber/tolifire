// =====================================================================
// js/142-prezzi-bloccati.js — F16.41: prezzi bloccati del contratto,
// adeguamento con lettera e appalto pubblico (piano del titolare; decisione
// di Toli D1; vincoli di Erika del 03-07/12/2026; database:
// sql/119-prezzi-bloccati-adeguamento-appalto-pubblico). Caricare dopo
// js/141 e prima di js/19.
//
// Il contratto è la riga di clienti_periodicita (D1). Con sql/119 ogni voce
// del preventivo del contratto ha il suo PREZZO BLOCCATO (tabella
// prezzi_contratto: fino a quando, clausola di adeguamento sì/no, soglia
// 5%, preavviso 30 giorni). Qui:
// 1. Scheda del cliente, tab Periodicità (js/39): riquadro «🔒 Prezzi
//    bloccati del contratto» per titolare, segreteria e rappresentante
//    (solo i suoi clienti; sola lettura). Titolare e segreteria cambiano
//    clausola, soglia, preavviso e fine del blocco («✏️ Clausola e
//    durata») e scaricano la lettera di adeguamento. Costi e margini li
//    vede solo il titolare.
// 2. Controllo del margine = fonte del titolare (pagina ⚖️ Decisioni e
//    «Cosa tocca a me»): voci col margine dopo la provvigione sotto il 29%
//    sul costo_ultimo o col costo salito oltre la soglia. «Apri» mostra le
//    voci e le scelte: 📈 Adeguamento (prezzo nuovo da una data, lettera
//    PDF per la segreteria), 🤝 Assorbi fino al… (la segnalazione si ferma
//    fino a quella data), ✋ Non rinnovare (solo una nota). Appalto
//    pubblico: 🤝 Assorbi o 📑 Revisione prezzi del bando. Ogni scelta con
//    il motivo; NIENTE cambia da solo: il prezzo nuovo vale dalla
//    decorrenza solo dopo la scelta del titolare.
// 3. Lettere di adeguamento = fonte della segreteria: «📄 Genera la
//    lettera» (PDF dal modello lettera_adeguamento, motore unico di js/00)
//    e la data di chi l'ha generata.
// Il DDT (js/42) continua a leggere prezzi_contratto_cliente: con sql/119
// il database restituisce il prezzo deciso dalla decorrenza in poi, prima
// quello di sempre; js/42 aggiunge solo la riga «🔒 Prezzi bloccati».
// Senza sql/119 (regola prezzi_bloccati_mesi assente): nessun riquadro,
// nessuna fonte, nessuna richiesta in più.
// Finestre (create qui): m-pb-imp (id pbi-), m-pb-controllo (pbc-),
// m-pb-decidi (pbd-), m-pb-lettere (pbl-).
// =====================================================================

var RUOLI_PREZZI_BLOCCATI = ['titolare', 'segreteria', 'rappresentante'];
var RUOLI_PREZZI_BLOCCATI_SCRIVE = ['titolare', 'segreteria'];
var PREZZI_BLOCCATI = { scheda: null, cliId: null, controllo: null, lettere: null, decisione: null };
var NOMI_SCELTA_PREZZO = {
  adeguamento: '📈 Adeguamento con lettera',
  assorbi: '🤝 Assorbi fino al…',
  non_rinnovare: '✋ Non rinnovare',
  revisione_bando: '📑 Revisione prezzi del bando'
};

// sql/119 eseguito? Dalla regola prezzi_bloccati_mesi (regole lette al login)
function prezziBloccatiPronti() {
  return !!(typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe.prezzi_bloccati_mesi);
}
function puoVederePrezziBloccati() {
  return prezziBloccatiPronti() && RUOLI_PREZZI_BLOCCATI.includes(ROLE) && typeof canSeePrezzi === 'function' && canSeePrezzi();
}
function puoScriverePrezziBloccati() {
  return prezziBloccatiPronti() && RUOLI_PREZZI_BLOCCATI_SCRIVE.includes(ROLE);
}
function euroPB(n) {
  return n === null || n === undefined || n === '' ? '—' : euro(n);
}
function percPB(n) {
  return n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('it-IT', { maximumFractionDigits: 2 }) + '%';
}
function dataPB(iso) {
  return iso ? fd(String(iso).slice(0, 10)) : '—';
}

// ── 1. Scheda del cliente (chiamate da caricaContrattoManutenzione, js/39) ──
function htmlPrezziBloccatiBox(perio) {
  if (!perio || !perio.preventivo_id || !puoVederePrezziBloccati()) return '';
  return '<div id="perio-prezzi-bloccati-box" style="margin-top:12px"></div>';
}

async function caricaPrezziBloccatiScheda(cliId) {
  const box = ge('perio-prezzi-bloccati-box');
  if (!box || !cliId || !puoVederePrezziBloccati()) return;
  box.innerHTML = '<div style="font-size:12px;color:var(--m)">⏳ Prezzi bloccati del contratto…</div>';
  const { data, error } = await db.rpc('prezzi_bloccati_cliente', { p_cliente_id: cliId });
  if (!ge('perio-prezzi-bloccati-box')) return;
  if (error) {
    console.warn('Prezzi bloccati:', error.message);
    box.innerHTML = '<div style="font-size:12px;color:var(--m)">🔒 Prezzi bloccati del contratto non letti: riprova più tardi.</div>';
    return;
  }
  PREZZI_BLOCCATI.scheda = data || null;
  PREZZI_BLOCCATI.cliId = cliId;
  box.innerHTML = htmlPrezziBloccatiScheda(data);
}

function testoDecisionePrezzo(r) {
  if (!r || !r.decisione) return '';
  const chi = r.deciso_da_nome ? ' (' + r.deciso_da_nome + (r.deciso_il ? ', ' + dataPB(r.deciso_il) : '') + ')' : '';
  if (r.decisione === 'assorbi') return '🤝 Assorbito fino al ' + dataPB(r.assorbi_fino) + chi;
  if (r.decisione === 'non_rinnovare') return '✋ Da non rinnovare' + chi;
  if (r.decisione === 'adeguamento' && r.origine === 'preventivo') return '📈 Adeguamento deciso' + chi;
  if (r.decisione === 'revisione_bando' && r.origine === 'preventivo') return '📑 Revisione del bando decisa' + chi;
  return '';
}

function htmlPrezziBloccatiScheda(d) {
  if (!d || !d.contratto) return '';
  const righe = d.righe || [];
  const imp = d.impostazioni || {};
  const oggi = d.oggi || dataLocaleISO();
  const appalto = d.contratto.tipo === 'appalto_pubblico';
  let h = '<div style="background:var(--bg);border-radius:var(--rs);padding:10px;overflow-wrap:anywhere">' +
    '<div style="font-weight:600;margin-bottom:4px">🔒 Prezzi bloccati del contratto</div>';
  if (!righe.length) {
    return h + '<div style="font-size:12px;color:var(--m)">Il preventivo del contratto non ha voci: nessun prezzo bloccato.</div></div>';
  }
  const finito = imp.valido_fino && imp.valido_fino < oggi;
  h += '<div style="font-size:12px;margin-bottom:6px">' +
    (finito ? 'Blocco finito il <b>' + esc(dataPB(imp.valido_fino)) + '</b>: restano i prezzi in vigore finché il titolare non decide un adeguamento.'
            : 'Prezzi bloccati dal <b>' + esc(dataPB(imp.valido_dal)) + '</b> al <b>' + esc(dataPB(imp.valido_fino)) + '</b>' +
              (appalto ? ' (appalto pubblico: fino alla fine dell\'appalto)' : '') + '.') +
    '<br>Clausola di adeguamento: <b>' + (imp.clausola_mista ? 'solo su alcune voci' : (imp.clausola ? 'sì' : 'no')) + '</b>' +
    (imp.clausola || imp.clausola_mista ? ' (oltre il ' + esc(percPB(imp.soglia_perc)) + ' di aumento del costo, preavviso ' + esc(String(imp.preavviso_gg)) + ' giorni)' : '') +
    (appalto ? ' · revisione dei prezzi come da bando' : '') + '</div>';
  // una riga per voce: il prezzo in vigore e, sotto, quello futuro deciso
  const perVoce = {};
  const ordine = [];
  righe.forEach(function(r) {
    if (r.stato === 'passato') return;
    const k = r.voce_id || r.id;
    if (!perVoce[k]) { perVoce[k] = { vigore: null, futuri: [] }; ordine.push(k); }
    if (r.stato === 'futuro') perVoce[k].futuri.push(r); else perVoce[k].vigore = r;
  });
  h += ordine.map(function(k) {
    const g = perVoce[k];
    const r = g.vigore || g.futuri[0];
    const c = g.vigore && g.vigore.conti;
    let x = '<div class="pb-voce" style="border-top:0.5px solid var(--bo);padding:6px 0;font-size:12px">' +
      '<div><b>' + esc(r.descrizione) + '</b>' + (r.unita_misura ? ' <span style="color:var(--m)">(' + esc(r.unita_misura) + ')</span>' : '') + '</div>';
    if (g.vigore) {
      x += '<div>Prezzo in vigore: <b>' + esc(euroPB(g.vigore.prezzo)) + '</b>' +
        (g.vigore.origine !== 'preventivo' ? ' <span class="bx bok" style="font-size:10px">' + (g.vigore.origine === 'adeguamento' ? 'adeguato' : 'revisione del bando') + ' dal ' + esc(dataPB(g.vigore.valido_dal)) + '</span>' : '') +
        ' · bloccato fino al ' + esc(dataPB(g.vigore.valido_fino)) + '</div>';
    }
    g.futuri.forEach(function(f) {
      x += '<div style="color:var(--a, #b26a00)">➡️ Dal <b>' + esc(dataPB(f.valido_dal)) + '</b>: <b>' + esc(euroPB(f.prezzo)) + '</b>' +
        (f.prezzo_prima !== null && f.prezzo_prima !== undefined ? ' (prima ' + esc(euroPB(f.prezzo_prima)) + ')' : '') +
        ' · ' + (f.origine === 'adeguamento' ? 'adeguamento' : 'revisione del bando') + '</div>';
    });
    const dec = testoDecisionePrezzo(g.vigore);
    if (dec) x += '<div style="color:var(--m)">' + esc(dec) + (g.vigore.decisione_motivo ? ': «' + esc(g.vigore.decisione_motivo) + '»' : '') + '</div>';
    if (c) {
      x += '<div style="color:var(--m)">Costo ' + esc(euroPB(g.vigore.costo_riferimento)) + ' → oggi ' + esc(euroPB(c.costo_oggi)) +
        (c.variazione_perc !== null && c.variazione_perc !== undefined ? ' (' + (Number(c.variazione_perc) > 0 ? '+' : '') + esc(percPB(c.variazione_perc)) + ')' : '') +
        ' · margine dopo la provvigione ' + esc(percPB(c.margine_perc)) + (c.prodotto_codice ? ' · ' + esc(c.prodotto_codice) : '') + '</div>';
      if (c.segnalata) x += '<div class="al2 w" style="margin-top:4px;font-size:12px">⚠️ ' + esc(motivoSegnalazionePrezzo(c)) + ': decidi da <b>⚖️ Decisioni</b>.</div>';
    } else if (ROLE === 'titolare' && g.vigore) {
      x += '<div style="color:var(--m)">Voce non collegata a un prodotto del catalogo: il controllo del costo non si fa.</div>';
    }
    return x + '</div>';
  }).join('');
  if (puoScriverePrezziBloccati()) {
    h += '<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">' +
      '<button class="btn sm" type="button" onclick="apriImpostazioniPrezziBloccati()">✏️ Clausola e durata</button>';
    (d.lettere || []).forEach(function(l) {
      h += '<button class="btn sm' + (l.lettera_il ? '' : ' p') + '" type="button" data-dal="' + esc(String(l.decorrenza)) + '" onclick="scaricaLetteraAdeguamentoCliente(PREZZI_BLOCCATI.cliId, this.dataset.dal)">📄 Lettera di adeguamento dal ' + esc(dataPB(l.decorrenza)) + '</button>';
    });
    h += '</div>';
    (d.lettere || []).forEach(function(l) {
      h += '<div style="font-size:11px;color:var(--m);margin-top:4px">Lettera dal ' + esc(dataPB(l.decorrenza)) + ': ' +
        (l.lettera_il ? 'generata il ' + esc(dataPB(l.lettera_il)) + (l.lettera_da_nome ? ' da ' + esc(l.lettera_da_nome) : '') : '<b>da mandare al cliente</b>') + '</div>';
    });
  }
  return h + '</div>';
}

function motivoSegnalazionePrezzo(c) {
  const m = [];
  if (c.sotto_margine) m.push('margine ' + percPB(c.margine_perc) + ' sotto il ' + percPB(c.margine_minimo));
  if (c.costo_oltre) m.push('costo salito del ' + percPB(c.variazione_perc) + ' (soglia ' + percPB(c.soglia_perc) + ')');
  return m.join(' e ');
}

// ── Clausola, soglia, preavviso e fine del blocco (titolare e segreteria) ──
function preparaFinestrePrezziBloccati() {
  if (ge('m-pb-decidi')) return;
  document.body.insertAdjacentHTML('beforeend',
    '<div class="mbg" id="m-pb-imp"><div class="modal" style="max-width:480px">' +
      '<button class="x" onclick="closeM(\'m-pb-imp\')">×</button>' +
      '<h3>🔒 Clausola e durata dei prezzi bloccati</h3>' +
      '<label style="display:flex;gap:8px;align-items:center;font-size:13px;margin:4px 0 8px"><input type="checkbox" id="pbi-clausola"> Il contratto ha la clausola di adeguamento</label>' +
      '<div class="fr"><div class="f"><label for="pbi-soglia">Soglia di aumento del costo (%)</label><input type="number" id="pbi-soglia" min="0" max="100" step="0.5" inputmode="decimal"></div>' +
      '<div class="f"><label for="pbi-preavviso">Preavviso al cliente (giorni)</label><input type="number" id="pbi-preavviso" min="0" max="365" step="1" inputmode="numeric"></div></div>' +
      '<div class="f"><label for="pbi-fino">Prezzi bloccati fino al</label><input type="date" id="pbi-fino"><div id="pbi-nota" style="font-size:11px;color:var(--m);margin-top:4px"></div></div>' +
      '<div class="ma"><button class="btn" onclick="closeM(\'m-pb-imp\')">Annulla</button><button class="btn p" id="pbi-salva" onclick="salvaImpostazioniPrezziBloccati()">💾 Salva</button></div>' +
    '</div></div>' +
    '<div class="mbg" id="m-pb-controllo"><div class="modal" style="max-width:640px">' +
      '<button class="x" onclick="closeM(\'m-pb-controllo\')">×</button>' +
      '<h3>🔒 Prezzi bloccati da decidere</h3>' +
      '<div class="al2 i" style="margin-bottom:8px;font-size:12px">Voci dei contratti col margine dopo la provvigione sotto il minimo sul costo di oggi, o col costo salito oltre la soglia. Nessun prezzo cambia da solo: decidi tu, con il motivo.</div>' +
      '<div id="pbc-elenco"></div>' +
    '</div></div>' +
    '<div class="mbg" id="m-pb-decidi"><div class="modal" style="max-width:500px">' +
      '<button class="x" onclick="closeM(\'m-pb-decidi\')">×</button>' +
      '<h3 id="pbd-titolo">Decisione</h3>' +
      '<div id="pbd-testo" class="al2 i" style="margin-bottom:10px;font-size:12px;overflow-wrap:anywhere"></div>' +
      '<div id="pbd-prezzo-box"><div class="fr"><div class="f"><label for="pbd-prezzo">Prezzo nuovo (€) *</label><input type="number" id="pbd-prezzo" min="0.01" step="0.01" inputmode="decimal"></div>' +
      '<div class="f"><label for="pbd-dal">Vale dal *</label><input type="date" id="pbd-dal"></div></div><div id="pbd-avviso"></div></div>' +
      '<div id="pbd-assorbi-box" class="f"><label for="pbd-fino">Assorbi fino al *</label><input type="date" id="pbd-fino"></div>' +
      '<div class="f"><label for="pbd-motivo">Motivo *</label><textarea id="pbd-motivo" rows="3" maxlength="1000" placeholder="es. Cliente storico, recupero sui controlli"></textarea></div>' +
      '<div class="ma"><button class="btn" onclick="closeM(\'m-pb-decidi\')">Annulla</button><button class="btn p" id="pbd-conferma" onclick="confermaDecisionePrezzo()">Conferma</button></div>' +
    '</div></div>' +
    '<div class="mbg" id="m-pb-lettere"><div class="modal" style="max-width:600px">' +
      '<button class="x" onclick="closeM(\'m-pb-lettere\')">×</button>' +
      '<h3>📄 Lettere di adeguamento dei prezzi</h3>' +
      '<div class="al2 i" style="margin-bottom:8px;font-size:12px">Il titolare ha deciso un prezzo nuovo da una data: genera la lettera e mandala al cliente (PEC o email) prima della decorrenza.</div>' +
      '<div id="pbl-elenco"></div>' +
    '</div></div>');
  ['m-pb-imp', 'm-pb-controllo', 'm-pb-decidi', 'm-pb-lettere'].forEach(function(id) {
    const m = ge(id);
    m.addEventListener('click', function(e) { if (e.target === m) m.classList.remove('on'); });
  });
}

function apriImpostazioniPrezziBloccati() {
  const d = PREZZI_BLOCCATI.scheda;
  if (!d || !d.contratto || !puoScriverePrezziBloccati()) return;
  preparaFinestrePrezziBloccati();
  const imp = d.impostazioni || {};
  ge('pbi-clausola').checked = !!imp.clausola;
  ge('pbi-soglia').value = imp.soglia_perc !== null && imp.soglia_perc !== undefined ? String(Number(imp.soglia_perc)) : '';
  ge('pbi-preavviso').value = imp.preavviso_gg !== null && imp.preavviso_gg !== undefined ? String(imp.preavviso_gg) : '';
  ge('pbi-fino').value = imp.valido_fino || '';
  ge('pbi-fino').dataset.originale = imp.valido_fino || '';
  ge('pbi-nota').textContent = 'Al massimo ' + (Number(d.mesi) || 12) + ' mesi dall\'inizio (' + dataPB(imp.valido_dal) + ')' +
    (d.contratto.tipo === 'appalto_pubblico' ? ' o fino alla fine dell\'appalto (' + dataPB(d.contratto.fine) + ').' : '.');
  openM('m-pb-imp');
}

async function salvaImpostazioniPrezziBloccati() {
  const cliId = PREZZI_BLOCCATI.cliId;
  if (!cliId) return;
  const soglia = String(ge('pbi-soglia').value || '').replace(',', '.').trim();
  const preavviso = String(ge('pbi-preavviso').value || '').trim();
  const fino = ge('pbi-fino').value || '';
  const btn = ge('pbi-salva');
  btn.disabled = true;
  try {
    const { error } = await db.rpc('imposta_prezzi_bloccati', {
      p_cliente_id: cliId,
      p_clausola: ge('pbi-clausola').checked,
      p_soglia: soglia === '' ? null : Number(soglia),
      p_preavviso: preavviso === '' ? null : parseInt(preavviso, 10),
      p_valido_fino: fino && fino !== ge('pbi-fino').dataset.originale ? fino : null
    });
    if (error) { toast('Non salvato: ' + error.message, 'err'); return; }
    closeM('m-pb-imp');
    toast('Prezzi bloccati aggiornati ✓', 'ok');
    await caricaPrezziBloccatiScheda(cliId);
  } finally {
    btn.disabled = false;
  }
}

// ── 2. Controllo del margine (fonte del titolare) ────────────────────────
async function leggiControlloPrezziBloccati() {
  if (ROLE !== 'titolare' || !prezziBloccatiPronti()) return null;
  const { data, error } = await db.rpc('controllo_prezzi_contratto');
  if (error) { console.warn('Controllo dei prezzi bloccati:', error.message); return null; }
  PREZZI_BLOCCATI.controllo = data || { righe: [] };
  return PREZZI_BLOCCATI.controllo;
}

async function apriControlloPrezziBloccati() {
  preparaFinestrePrezziBloccati();
  ge('pbc-elenco').innerHTML = '<div class="avv-vuoto">⏳ Controllo i prezzi dei contratti…</div>';
  openM('m-pb-controllo');
  const c = await leggiControlloPrezziBloccati();
  if (!c) { ge('pbc-elenco').innerHTML = '<div class="avv-vuoto">Controllo non riuscito: riprova più tardi.</div>'; return; }
  disegnaControlloPrezziBloccati();
}

function disegnaControlloPrezziBloccati() {
  const box = ge('pbc-elenco');
  const righe = (PREZZI_BLOCCATI.controllo && PREZZI_BLOCCATI.controllo.righe) || [];
  if (!box) return;
  if (!righe.length) { box.innerHTML = '<div class="avv-vuoto">Nessun prezzo bloccato da decidere 🎉</div>'; return; }
  box.innerHTML = righe.map(function(r, i) {
    const etichette = [];
    if (r.sotto_margine) etichette.push('<span class="dec-etichetta dec-prom">📉 Margine sotto il ' + esc(percPB(r.margine_minimo)) + '</span>');
    if (r.costo_oltre) etichette.push('<span class="dec-etichetta">📈 Costo +' + esc(percPB(r.variazione_perc)) + '</span>');
    if (r.appalto_pubblico) etichette.push('<span class="dec-etichetta">🏛️ Appalto pubblico</span>');
    const bottoni = (r.scelte || []).map(function(s) {
      return '<button type="button" class="btn sm' + (s === 'adeguamento' || s === 'revisione_bando' ? ' p' : '') + '" onclick="apriDecisionePrezzo(' + i + ',\'' + esc(s) + '\')">' + esc(NOMI_SCELTA_PREZZO[s] || s) + '</button>';
    });
    if (r.cliente_id && typeof apriContrattoCliente === 'function') bottoni.push('<button type="button" class="btn sm" onclick="closeM(\'m-pb-controllo\');apriContrattoCliente(\'' + esc(r.cliente_id) + '\')">Apri il contratto</button>');
    return '<div class="avv-card dec-card' + (r.sotto_margine ? ' urgente' : '') + '" id="pbc-' + esc(r.id) + '">' +
      '<div class="dec-riga-testa">' + etichette.join('') + '</div>' +
      '<div class="avv-testo"><b>' + esc(r.cliente || 'Cliente') + '</b> · ' + esc(r.descrizione) + (r.prodotto_codice ? ' (' + esc(r.prodotto_codice) + ')' : '') + '</div>' +
      '<div class="avv-meta">Prezzo ' + esc(euroPB(r.prezzo)) + ' bloccato fino al ' + esc(dataPB(r.valido_fino)) + (r.clausola ? ' · clausola sì' : ' · senza clausola') +
        '<br>Costo ' + esc(euroPB(r.costo_riferimento)) + ' → oggi ' + esc(euroPB(r.costo_oggi)) +
        ' · margine dopo la provvigione (' + esc(percPB(r.provvigione_perc)) + ') <b>' + esc(percPB(r.margine_perc)) + '</b>' +
        (r.prezzo_proposto ? '<br>Prezzo proposto: <b>' + esc(euroPB(r.prezzo_proposto)) + '</b>' + (r.oltre_tetto ? ' ⚠️ oltre il tetto di aumento del ' + esc(percPB(r.tetto_perc)) : '') : '') +
        (r.decisione === 'assorbi' && r.assorbi_fino ? '<br>Era assorbito fino al ' + esc(dataPB(r.assorbi_fino)) : '') + '</div>' +
      '<div class="avv-azioni dec-azioni">' + bottoni.join('') + '</div>' +
    '</div>';
  }).join('');
}

function apriDecisionePrezzo(i, scelta) {
  const r = ((PREZZI_BLOCCATI.controllo && PREZZI_BLOCCATI.controllo.righe) || [])[i];
  if (!r || ROLE !== 'titolare') return;
  preparaFinestrePrezziBloccati();
  PREZZI_BLOCCATI.decisione = { riga: r, scelta: scelta };
  ge('pbd-titolo').textContent = NOMI_SCELTA_PREZZO[scelta] || 'Decisione';
  ge('pbd-testo').innerHTML = '<b>' + esc(r.cliente || '') + '</b> · ' + esc(r.descrizione) + '<br>Prezzo di oggi ' + esc(euroPB(r.prezzo)) +
    ' · margine ' + esc(percPB(r.margine_perc)) + ' · costo oggi ' + esc(euroPB(r.costo_oggi)) +
    (scelta === 'adeguamento' ? '<br>Dopo la conferma la segreteria trova la <b>lettera di adeguamento</b> da mandare al cliente. Il prezzo nuovo vale solo dalla data scritta.' : '') +
    (scelta === 'revisione_bando' ? '<br>Prezzo come da revisione prevista dal bando: nessuna lettera di adeguamento.' : '') +
    (scelta === 'non_rinnovare' ? '<br>Resta solo una nota per il rinnovo: il contratto non cambia stato e i prezzi restano quelli di oggi.' : '');
  const conPrezzo = scelta === 'adeguamento' || scelta === 'revisione_bando';
  ge('pbd-prezzo-box').style.display = conPrezzo ? '' : 'none';
  ge('pbd-assorbi-box').style.display = scelta === 'assorbi' ? '' : 'none';
  const minimo = scelta === 'adeguamento' ? r.decorrenza_adeguamento : r.decorrenza_revisione;
  ge('pbd-prezzo').value = r.prezzo_proposto ? String(r.prezzo_proposto) : '';
  ge('pbd-dal').value = minimo || '';
  ge('pbd-dal').min = minimo || '';
  ge('pbd-avviso').innerHTML = conPrezzo
    ? '<div style="font-size:11px;color:var(--m);margin-bottom:6px">Al più presto dal ' + esc(dataPB(minimo)) +
      (scelta === 'adeguamento' ? (r.clausola ? ' (preavviso di ' + esc(String(r.preavviso_gg)) + ' giorni)' : ' (senza clausola: dopo la fine del blocco, con il preavviso)') : '') + '.' +
      (r.oltre_tetto ? ' ⚠️ Il prezzo proposto supera il tetto di aumento annuo del ' + esc(percPB(r.tetto_perc)) + ': decidi tu.' : '') + '</div>'
    : '';
  ge('pbd-fino').value = r.assorbi_proposto || '';
  ge('pbd-fino').min = dataLocaleISO();
  ge('pbd-motivo').value = '';
  openM('m-pb-decidi');
}

async function confermaDecisionePrezzo() {
  const dec = PREZZI_BLOCCATI.decisione;
  if (!dec) return;
  const motivo = String(ge('pbd-motivo').value || '').trim();
  if (motivo.length < 3) { toast('Scrivi il motivo (almeno 3 caratteri)', 'err'); ge('pbd-motivo').focus(); return; }
  const conPrezzo = dec.scelta === 'adeguamento' || dec.scelta === 'revisione_bando';
  const prezzo = Number(String(ge('pbd-prezzo').value || '').replace(',', '.'));
  if (conPrezzo && (!isFinite(prezzo) || prezzo <= 0)) { toast('Scrivi il prezzo nuovo', 'err'); ge('pbd-prezzo').focus(); return; }
  if (conPrezzo && !ge('pbd-dal').value) { toast('Scrivi da quando vale il prezzo nuovo', 'err'); return; }
  if (dec.scelta === 'assorbi' && !ge('pbd-fino').value) { toast('Scrivi fino a quando assorbire', 'err'); return; }
  const btn = ge('pbd-conferma');
  btn.disabled = true;
  try {
    const { data, error } = await db.rpc('decidi_prezzo_contratto', {
      p_id: dec.riga.id,
      p_scelta: dec.scelta,
      p_motivo: motivo,
      p_prezzo: conPrezzo ? Math.round(prezzo * 100) / 100 : null,
      p_decorrenza: conPrezzo ? ge('pbd-dal').value : null,
      p_assorbi_fino: dec.scelta === 'assorbi' ? ge('pbd-fino').value : null
    });
    if (error) { toast('Non salvato: ' + error.message, 'err'); return; }
    closeM('m-pb-decidi');
    PREZZI_BLOCCATI.decisione = null;
    toast(dec.scelta === 'adeguamento' ? 'Adeguamento deciso ✓ La lettera è pronta per la segreteria' : 'Decisione salvata ✓', 'ok');
    if (dec.scelta === 'adeguamento' && data && data.cliente_id && data.decorrenza) {
      PREZZI_BLOCCATI.ultimaLettera = { cliId: data.cliente_id, dal: data.decorrenza };
    }
    await leggiControlloPrezziBloccati();
    disegnaControlloPrezziBloccati();
    if (PREZZI_BLOCCATI.ultimaLettera && dec.scelta === 'adeguamento') {
      ge('pbc-elenco').insertAdjacentHTML('afterbegin', '<div class="al2 ok" style="margin-bottom:8px;font-size:12px">📄 Lettera di adeguamento pronta. ' +
        '<button type="button" class="btn sm" onclick="scaricaLetteraAdeguamentoCliente(PREZZI_BLOCCATI.ultimaLettera.cliId, PREZZI_BLOCCATI.ultimaLettera.dal)">📄 Scarica la lettera</button></div>');
    }
    const pg = ge('pg-decisioni');
    if (pg && pg.classList.contains('on') && typeof loadDecisioni === 'function') loadDecisioni();
  } finally {
    btn.disabled = false;
  }
}

// ── 3. Lettere di adeguamento (fonte della segreteria) ─────────────────────
if (typeof registraModelloPdf === 'function') {
  registraModelloPdf('lettera_adeguamento', {
    nome: 'Lettera di adeguamento dei prezzi',
    titolo: 'ADEGUAMENTO DEI PREZZI DEL CONTRATTO',
    testi: {
      premessa: { etichetta: 'Comunicazione', testo: 'Gentile Cliente, come previsto dal contratto di manutenzione in essere, Vi comunichiamo con il preavviso concordato che, a causa dell\'aumento dei costi dei materiali, dalla data di decorrenza indicata i prezzi delle voci sotto elencate cambiano come segue.' },
      chiusura: { etichetta: 'Chiusura', testo: 'Le altre condizioni del contratto restano invariate. Per qualsiasi chiarimento restiamo a disposizione. Cordiali saluti.' }
    },
    sezioni: [
      { tipo: 'campi', titolo: 'Destinatario', da: 'destinatario' },
      { tipo: 'campi', titolo: 'Contratto', da: 'contratto' },
      { tipo: 'testo', chiave: 'premessa', titolo: '' },
      { tipo: 'tabella', titolo: 'Prezzi dal giorno della decorrenza', colonne: ['Voce', 'U.M.', 'Prezzo attuale', 'Nuovo prezzo', 'Variazione'], da: 'voci', vuota: 'Nessuna voce.' },
      { tipo: 'testo', chiave: 'chiusura', titolo: '' },
      { tipo: 'firme', etichette: ['TOLI FIRE', 'Per presa visione (il cliente)'] }
    ],
    leggiDati: async function(contesto) {
      // PDF di prova (Impostazioni > Modelli dei PDF): dati d'esempio
      const g = contesto.gruppo || { cliente: 'Cliente di esempio', indirizzo: 'Via di esempio 1, 56100 Pisa (PI)', decorrenza: dataLocaleISO(), preventivo_numero: 1,
        voci: [{ descrizione: 'Estintore a polvere 6 kg', unita_misura: 'pz', prezzo_prima: 180, prezzo_nuovo: 198 }] };
      const voci = (g.voci || []).map(function(v) {
        const prima = Number(v.prezzo_prima), nuovo = Number(v.prezzo_nuovo);
        const varia = prima > 0 ? ((nuovo - prima) / prima * 100) : null;
        return [v.descrizione, v.unita_misura || '', isFinite(prima) && v.prezzo_prima !== null ? euroPB(prima) : '—', euroPB(nuovo),
          varia === null ? '' : (varia > 0 ? '+' : '') + percPB(Math.round(varia * 100) / 100)];
      });
      return {
        destinatario: [['Spett.le', g.cliente], ['Indirizzo', g.indirizzo || ''], ['PEC', g.pec || '']],
        contratto: [['Preventivo', g.preventivo_numero ? 'n. ' + g.preventivo_numero : ''],
          ['Periodo', g.contratto_inizio ? dataPB(g.contratto_inizio) + ' – ' + dataPB(g.contratto_fine) : ''],
          ['Decorrenza', dataPB(g.decorrenza)]],
        voci: voci,
        nomeCliente: g.cliente,
        decorrenza: g.decorrenza
      };
    },
    nomeFile: function(dati) { return 'Adeguamento_prezzi_' + (dati.nomeCliente || '') + '_dal_' + String(dati.decorrenza || '').slice(0, 10); }
  });
}

async function leggiLettereAdeguamento(cliId) {
  if (!puoScriverePrezziBloccati()) return null;
  const { data, error } = await db.rpc('lettere_adeguamento', { p_cliente_id: cliId || null });
  if (error) { console.warn('Lettere di adeguamento:', error.message); return null; }
  return data || [];
}

async function apriLettereAdeguamento() {
  preparaFinestrePrezziBloccati();
  ge('pbl-elenco').innerHTML = '<div class="avv-vuoto">⏳ Lettere…</div>';
  openM('m-pb-lettere');
  const l = await leggiLettereAdeguamento(null);
  PREZZI_BLOCCATI.lettere = l || [];
  disegnaLettereAdeguamento();
}

function disegnaLettereAdeguamento() {
  const box = ge('pbl-elenco');
  const l = PREZZI_BLOCCATI.lettere || [];
  if (!box) return;
  if (!l.length) { box.innerHTML = '<div class="avv-vuoto">Nessuna lettera da mandare 🎉</div>'; return; }
  box.innerHTML = l.map(function(g, i) {
    return '<div class="avv-card' + (g.da_fare ? ' urgente' : '') + '">' +
      '<div class="avv-testo"><b>' + esc(g.cliente || 'Cliente') + '</b> · prezzi nuovi dal <b>' + esc(dataPB(g.decorrenza)) + '</b> (' + (g.voci || []).length + ((g.voci || []).length === 1 ? ' voce' : ' voci') + ')</div>' +
      '<div class="avv-meta">' + (g.da_fare ? 'Da mandare al cliente' : 'Generata il ' + esc(dataPB(g.lettera_il)) + (g.lettera_da_nome ? ' da ' + esc(g.lettera_da_nome) : '')) +
        (g.pec ? ' · PEC ' + esc(g.pec) : (g.email ? ' · email ' + esc(g.email) : '')) + '</div>' +
      '<div class="avv-azioni"><button type="button" class="btn sm p" onclick="generaLetteraAdeguamento(' + i + ')">📄 Genera la lettera</button></div>' +
    '</div>';
  }).join('');
}

async function generaLetteraAdeguamento(i) {
  const g = (PREZZI_BLOCCATI.lettere || [])[i];
  if (!g) return;
  await scaricaLetteraGruppo(g);
  PREZZI_BLOCCATI.lettere = (await leggiLettereAdeguamento(null)) || [];
  disegnaLettereAdeguamento();
}

async function scaricaLetteraGruppo(g) {
  try {
    await generaPdfDaModello('lettera_adeguamento', { gruppo: g }, { scarica: true });
  } catch (e) {
    toast('Lettera non generata: ' + (e.message || e), 'err');
    return false;
  }
  // Segnata come fatta solo quando la scarica la segreteria (chi la manda):
  // se il titolare la scarica per vederla resta nelle cose da fare della segreteria
  if (typeof ROLE !== 'undefined' && ROLE === 'segreteria') {
    const { error } = await db.rpc('segna_lettera_adeguamento', { p_cliente_id: g.cliente_id, p_decorrenza: g.decorrenza });
    if (error) console.warn('Lettera di adeguamento:', error.message);
    toast('Lettera scaricata: mandala al cliente prima del ' + dataPB(g.decorrenza), 'ok');
  } else {
    toast('Lettera scaricata (la segreteria la manda al cliente prima del ' + dataPB(g.decorrenza) + ')', 'ok');
  }
  return true;
}

// Dalla scheda del cliente o dopo la decisione del titolare
async function scaricaLetteraAdeguamentoCliente(cliId, dal) {
  if (!cliId || !dal) return;
  const l = await leggiLettereAdeguamento(cliId);
  const g = (l || []).find(function(x) { return String(x.decorrenza).slice(0, 10) === String(dal).slice(0, 10); });
  if (!g) { toast('Lettera non trovata', 'err'); return; }
  await scaricaLetteraGruppo(g);
  if (PREZZI_BLOCCATI.cliId === cliId && ge('perio-prezzi-bloccati-box')) await caricaPrezziBloccatiScheda(cliId);
}

// ── 4. DDT (chiamata da caricaPrezziContrattoDDT di js/42) ───────────────────
async function htmlPrezziBloccatiDDT(cliId) {
  if (!cliId || !puoVederePrezziBloccati()) return '';
  const { data, error } = await db.rpc('prezzi_bloccati_cliente', { p_cliente_id: cliId });
  if (error || !data || !data.contratto || !(data.righe || []).length) return '';
  const imp = data.impostazioni || {};
  const futuri = (data.righe || []).filter(function(r) { return r.stato === 'futuro'; });
  const oggi = data.oggi || dataLocaleISO();
  let t = imp.valido_fino && imp.valido_fino >= oggi ? '🔒 Prezzi del contratto bloccati fino al ' + dataPB(imp.valido_fino) : '🔒 Blocco dei prezzi finito il ' + dataPB(imp.valido_fino);
  if (futuri.length) {
    const prima = futuri.map(function(r) { return r.valido_dal; }).sort()[0];
    t += ' · prezzi nuovi dal ' + dataPB(prima) + ' (' + futuri.length + (futuri.length === 1 ? ' voce' : ' voci') + ')';
  }
  return '<div style="font-size:12px;margin-top:6px">' + esc(t) + '</div>';
}

// ── Fonti di "Cosa tocca a me" e della pagina ⚖️ Decisioni ──────────────────
if (typeof registraFonteToccaAMe === 'function') {
  registraFonteToccaAMe({
    id: 'prezzi-bloccati-controllo', ruoli: ['titolare'], icona: '🔒', priorita: 25,
    titolo: 'Prezzi bloccati dei contratti da decidere (margine o costo)',
    vai: function() { apriControlloPrezziBloccati(); },
    conta: async function(giro) {
      if (!prezziBloccatiPronti()) return null;
      const c = giro && giro.memo ? await giro.memo('prezzi-bloccati', leggiControlloPrezziBloccati) : await leggiControlloPrezziBloccati();
      if (!c) return null;
      const righe = c.righe || [];
      return { n: righe.length, livello: righe.some(function(r) { return r.sotto_margine; }) ? 'urgente' : undefined };
    }
  });
  registraFonteToccaAMe({
    id: 'lettere-adeguamento', ruoli: ['segreteria'], icona: '📄', priorita: 30,
    titolo: 'Lettere di adeguamento dei prezzi da mandare al cliente',
    vai: function() { apriLettereAdeguamento(); },
    conta: async function() {
      if (!prezziBloccatiPronti()) return null;
      const l = await leggiLettereAdeguamento(null);
      if (!l) return null;
      return l.filter(function(g) { return g.da_fare; }).length;
    }
  });
}
