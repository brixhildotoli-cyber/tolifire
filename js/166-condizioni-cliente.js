// ════════════════════════════════════════════════════════════════════
// 166 — F16.39 Condizioni contrattuali del cliente (database: sql/342,
// con sql/308 per le fatture in inversione contabile)
// ════════════════════════════════════════════════════════════════════
// (Il piano diceva sql/117: numero cambiato da Erika, piano F16 del 03/12.)
// - Finestra del cliente (✏️ Modifica, scheda Fatturazione), riquadro
//   «📑 Condizioni contrattuali»: tipo di cliente (privato, azienda, impresa
//   appaltatrice, ente pubblico), anticipo di default (50%, altra %, nessuno:
//   contratto o SAL), codice IPA (ente pubblico), ritenuta a garanzia
//   (impresa appaltatrice): chi già modifica il cliente. Esente dall'anticipo:
//   SOLO il titolare. Cliente affidabile: lo propone la segreteria (o il
//   titolare), lo approva SOLO il titolare. Reverse charge (decisione E5 di
//   Toli) con la natura N6.x: segreteria e titolare, mai insieme allo split
//   payment (la spunta dello split si spegne). Il database rifiuta gli altri
//   ruoli anche da console (trigger di sql/342).
// - Scheda del cliente: riquadro con le condizioni; nelle sedi
//   «🧾 Committente di fatturazione» (contratti di manutenzione: chi paga, e
//   il divieto di contatto commerciale diretto con la sede servita, in rosso).
// - Finestra «Accettato dal cliente» (js/18h): se Acquisti non ha indicato
//   l'anticipo, si propone quello del cliente (ente pubblico, esente o
//   «nessuno» = senza anticipo); riquadro dei dati della gara o dell'appalto
//   (CIG, CUP, determina od ordine MePA, tracciabilità L. 136/2010, DURC;
//   impresa appaltatrice: lavoro pubblico, autorizzazione al subappalto,
//   ritenuta a garanzia) e avvisi gialli (CIG dell'ente pubblico, P.IVA o
//   C.F., codice SDI o PEC, DURC, tracciabilità, subappalto). «Obbligatori» =
//   SOLO AVVISI (decisione di Erika del 03/12): alla conferma una domanda
//   «Accettare lo stesso?», nessun blocco. I dati li salva la RPC
//   salva_condizioni_preventivo prima di accetta_preventivo (che non cambia).
//   P.IVA o C.F. e SDI o PEC mancanti: solo riga gialla, senza domanda.
// - Fatture (js/132, sql/308 già in produzione: natura N6.x, dicitura
//   «inversione contabile» con la norma dell'art. 17 c. 6 nel PDF, divieto
//   N6 + split): la bozza nuova di un cliente in reverse charge parte con la
//   sua natura nel menù «IVA delle righe» (si può cambiare); con
//   l'inversione la spunta split payment non si mette. Fatture d'anticipo e
//   finale (js/44): totale e rate senza IVA (le righe N6 le scrive il
//   database, trigger di sql/342).
// Senza sql/342 (RPC condizioni_contrattuali_attive assente): una sola
// richiesta, nessun riquadro, tutto come prima.
// Agganci (avvolte qui): mostraCampiBancaRiba, datiBancaRibaCliente (js/45 e
// 132), openClienteDetail, preparaAnticipoEsitoPreventivo, salvaEsitoPreventivo
// (js/18h), preparaFiscaliBozza, disegnaFattura (js/132), apriEmissione,
// totaleEmissione, disegnaDatiEmissione, aggiornaEmissione (js/44).
// ════════════════════════════════════════════════════════════════════

const CC = { attivo: null };
const TIPI_CLIENTE = {
  privato: 'Privato',
  azienda: 'Azienda',
  impresa_appaltatrice: 'Impresa appaltatrice (noi subappaltatori)',
  ente_pubblico: 'Ente pubblico'
};
const NATURE_REVERSE = {
  'N6.3': 'N6.3 subappalto nel settore edile',
  'N6.7': 'N6.7 prestazioni del comparto edile e settori connessi',
  'N6.1': 'N6.1 rottami e materiali di recupero',
  'N6.2': 'N6.2 oro e argento',
  'N6.4': 'N6.4 cessione di fabbricati',
  'N6.5': 'N6.5 telefoni cellulari',
  'N6.6': 'N6.6 prodotti elettronici',
  'N6.8': 'N6.8 settore energetico',
  'N6.9': 'N6.9 altri casi'
};
const COLONNE_CONDIZIONI_CLIENTE = 'tipo_cliente,anticipo_default_tipo,anticipo_default_valore,esente_anticipo,esente_anticipo_da_nome,esente_anticipo_il,' +
  'affidabile_proposto,affidabile,affidabile_approvato_da_nome,affidabile_approvato_il,codice_ipa,ritenuta_garanzia_pct,reverse_charge,natura_reverse_charge,split_payment';

async function verificaCondizioniCliente() {
  if (CC.attivo !== null) return CC.attivo;
  if (typeof ROLE === 'undefined' || !ROLE) return false;
  try {
    const { data, error } = await db.rpc('condizioni_contrattuali_attive');
    if (!error) CC.attivo = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883') CC.attivo = false;   // sql/342 non c'è
    else { console.warn('Condizioni del cliente:', error.message); return false; }
  } catch (e) { return false; }
  return CC.attivo;
}

function numeroIt2(n) { return String(Number(n)).replace('.', ','); }

function testoAnticipoCliente(c) {
  if (!c) return '';
  if (c.esente_anticipo) return 'esente dall\'anticipo';
  if (c.tipo_cliente === 'ente_pubblico' && !c.anticipo_default_tipo) return 'nessuno (contratto o SAL: ente pubblico)';
  if (c.anticipo_default_tipo === 'nessuno') return 'nessuno (contratto o SAL)';
  if (c.anticipo_default_tipo === 'percentuale') return numeroIt2(c.anticipo_default_valore) + '% del totale imponibile';
  return '';
}

// ── Finestra del cliente (m-cli, scheda Fatturazione) ───────────────────
function boxCondizioniCliente() {
  let box = ge('mf-condizioni-box');
  if (box) return box;
  const note = ge('mf11');
  const dove = note && note.closest('.f');
  if (!dove || !dove.parentElement) return null;
  box = document.createElement('div');
  box.id = 'mf-condizioni-box';
  box.style.cssText = 'display:none;background:var(--bg);border-radius:var(--rs);padding:10px;margin-bottom:12px';
  dove.parentElement.insertBefore(box, dove);
  return box;
}

function disegnaCondizioniCliente(c) {
  const box = boxCondizioniCliente();
  if (!box) return;
  c = c || {};
  const tit = ROLE === 'titolare';
  const fiscali = ['titolare', 'segreteria'].includes(ROLE);
  const spunta = function(id, acceso, testo, abilitata, aiuto) {
    return '<label style="display:flex;align-items:flex-start;gap:6px;font-size:13px;cursor:' + (abilitata ? 'pointer' : 'default') + ';margin:6px 0' + (abilitata ? '' : ';opacity:.75') + '">' +
      '<input type="checkbox" id="' + id + '" style="width:auto;margin-top:2px"' + (acceso ? ' checked' : '') + (abilitata ? '' : ' disabled') + ' onchange="aggiornaCondizioniCliente()"> <span>' + testo +
      (aiuto ? ' <span style="color:var(--m);font-size:12px">' + aiuto + '</span>' : '') + '</span></label>';
  };
  const anticipo = c.anticipo_default_tipo === 'nessuno' ? 'nessuno'
    : (c.anticipo_default_tipo === 'percentuale' ? (Number(c.anticipo_default_valore) === 50 ? '50' : 'altra') : '');
  let html = '<div style="font-weight:700;font-size:14px;margin-bottom:6px">📑 Condizioni contrattuali</div>' +
    '<div class="fr"><div class="f"><label>Tipo di cliente</label><select id="mf-cc-tipo" onchange="aggiornaCondizioniCliente()">' +
      '<option value="">Non indicato</option>' +
      Object.keys(TIPI_CLIENTE).map(function(k) { return '<option value="' + k + '"' + (c.tipo_cliente === k ? ' selected' : '') + '>' + esc(TIPI_CLIENTE[k]) + '</option>'; }).join('') +
    '</select></div>' +
    '<div class="f"><label>Anticipo di solito</label><select id="mf-cc-anticipo" onchange="aggiornaCondizioniCliente()">' +
      '<option value="">Non indicato</option>' +
      '<option value="50"' + (anticipo === '50' ? ' selected' : '') + '>50% del totale imponibile</option>' +
      '<option value="altra"' + (anticipo === 'altra' ? ' selected' : '') + '>Un\'altra percentuale</option>' +
      '<option value="nessuno"' + (anticipo === 'nessuno' ? ' selected' : '') + '>Nessuno: contratto o SAL</option>' +
    '</select></div></div>' +
    '<div class="f" id="mf-cc-perc-box" style="display:none"><label>Percentuale dell\'anticipo (%)</label><input type="text" id="mf-cc-perc" inputmode="decimal" placeholder="Es. 30" value="' +
      (anticipo === 'altra' ? esc(numeroIt2(c.anticipo_default_valore)) : '') + '"></div>' +
    '<div class="f" id="mf-cc-ipa-box" style="display:none"><label>Codice IPA dell\'ente</label><input type="text" id="mf-cc-ipa" maxlength="20" placeholder="Es. c_g702" value="' + esc(c.codice_ipa || '') + '"></div>' +
    '<div class="f" id="mf-cc-garanzia-box" style="display:none"><label>Ritenuta a garanzia dell\'appaltatore (%)</label><input type="text" id="mf-cc-garanzia" inputmode="decimal" placeholder="Es. 5 (vuota = nessuna)" value="' +
      (c.ritenuta_garanzia_pct ? esc(numeroIt2(c.ritenuta_garanzia_pct)) : '') + '"></div>' +
    '<div id="mf-cc-ente-avviso" class="al2 i" style="display:none;font-size:12px;margin-bottom:6px">Ente pubblico: quando accetta, l\'anticipo proposto è «nessuno» (contratto o SAL) e si chiedono CIG, DURC e tracciabilità.</div>';
  html += spunta('mf-cc-esente', c.esente_anticipo, '<b>Esente dall\'anticipo</b>', tit,
    tit ? '' : '(lo mette solo il titolare)') +
    (c.esente_anticipo && c.esente_anticipo_da_nome ? '<div style="font-size:11px;color:var(--m);margin:-4px 0 4px 22px">Messo da ' + esc(c.esente_anticipo_da_nome) + (c.esente_anticipo_il ? ' il ' + esc(fd(String(c.esente_anticipo_il).slice(0, 10))) : '') + '</div>' : '');
  html += spunta('mf-cc-aff-proposto', c.affidabile_proposto, '<b>Proposto come cliente affidabile</b>: almeno una commessa chiusa e pagata senza insoluti', fiscali,
    fiscali ? '' : '(lo propone la segreteria)') +
    spunta('mf-cc-affidabile', c.affidabile, '<b>✅ Cliente affidabile</b> (approvato)', tit, tit ? '' : '(lo approva solo il titolare)') +
    (c.affidabile && c.affidabile_approvato_da_nome ? '<div style="font-size:11px;color:var(--m);margin:-4px 0 4px 22px">Approvato da ' + esc(c.affidabile_approvato_da_nome) + (c.affidabile_approvato_il ? ' il ' + esc(fd(String(c.affidabile_approvato_il).slice(0, 10))) : '') + '</div>' : '');
  if (fiscali) {
    html += '<div style="border-top:1px solid var(--bo);margin-top:8px;padding-top:8px">' +
      spunta('mf-cc-reverse', c.reverse_charge, '<b>Reverse charge</b> (inversione contabile, art. 17 c. 6 DPR 633/72): le fatture nuove si fanno senza IVA, la versa il cliente', true) +
      '<div class="f" id="mf-cc-natura-box" style="display:none"><label>Natura</label><select id="mf-cc-natura">' +
        Object.keys(NATURE_REVERSE).map(function(k) { return '<option value="' + k + '"' + ((c.natura_reverse_charge || 'N6.7') === k ? ' selected' : '') + '>' + esc(NATURE_REVERSE[k]) + '</option>'; }).join('') +
      '</select></div>' +
      '<div id="mf-cc-reverse-avviso" class="al2 w" style="display:none;font-size:12px">Reverse charge e split payment non vanno insieme: con il reverse charge la spunta dello split payment si toglie.</div>' +
      '</div>';
  } else if (c.reverse_charge) {
    html += '<div style="font-size:12px;margin-top:6px">Reverse charge: <b>' + esc(c.natura_reverse_charge || '') + '</b> (lo cambiano segreteria e titolare)</div>';
  }
  box.innerHTML = html;
  box.dataset.caricato = '1';
  aggiornaCondizioniCliente();
}

function aggiornaCondizioniCliente() {
  const tipo = v('mf-cc-tipo');
  const ant = v('mf-cc-anticipo');
  const mostra = function(id, si) { const el = ge(id); if (el) el.style.display = si ? '' : 'none'; };
  mostra('mf-cc-perc-box', ant === 'altra');
  mostra('mf-cc-ipa-box', tipo === 'ente_pubblico');
  mostra('mf-cc-ente-avviso', tipo === 'ente_pubblico');
  mostra('mf-cc-garanzia-box', tipo === 'impresa_appaltatrice');
  const rc = ge('mf-cc-reverse');
  const split = ge('mf-split');
  if (rc) {
    mostra('mf-cc-natura-box', rc.checked);
    // reverse charge e split payment non insieme: la spunta dello split si spegne
    if (split) {
      if (rc.checked && split.checked) { split.checked = false; mostra('mf-cc-reverse-avviso', true); }
      split.disabled = rc.checked;
    }
  }
}

const mostraCampiBancaRibaPrimaCondizioni = mostraCampiBancaRiba;
mostraCampiBancaRiba = async function(c) {
  const r = await mostraCampiBancaRibaPrimaCondizioni.apply(this, arguments);
  try {
    const box = boxCondizioniCliente();
    if (!box) return r;
    box.style.display = 'none';
    box.innerHTML = '';
    box.dataset.caricato = '';
    const split = ge('mf-split');
    if (split) split.disabled = false;
    if (!(await verificaCondizioniCliente())) return r;
    let dati = {};
    if (c && c.id) {
      const { data, error } = await db.from('clienti').select(COLONNE_CONDIZIONI_CLIENTE).eq('id', c.id).maybeSingle();
      if (error || !data) { console.warn('Condizioni del cliente non lette:', error && error.message); return r; }
      dati = data;
    }
    disegnaCondizioniCliente(dati);
    box.style.display = '';
  } catch (e) { console.warn('Condizioni del cliente:', e); }
  return r;
};

const datiBancaRibaClientePrimaCondizioni = datiBancaRibaCliente;
datiBancaRibaCliente = function() {
  const r = datiBancaRibaClientePrimaCondizioni.apply(this, arguments);
  if (r === null) return null;
  const box = ge('mf-condizioni-box');
  if (!box || box.style.display === 'none' || box.dataset.caricato !== '1') return r;
  const out = {};
  out.tipo_cliente = v('mf-cc-tipo') || null;
  const ant = v('mf-cc-anticipo');
  if (ant === '50') { out.anticipo_default_tipo = 'percentuale'; out.anticipo_default_valore = 50; }
  else if (ant === 'altra') {
    const n = numeroDaCampo(v('mf-cc-perc'));
    if (isNaN(n) || n <= 0 || n > 100) { apriTabCliente('mct-fat'); toast('Scrivi la percentuale dell\'anticipo (da 1 a 100)', 'err'); return null; }
    out.anticipo_default_tipo = 'percentuale'; out.anticipo_default_valore = arrotonda2(n);
  } else if (ant === 'nessuno') { out.anticipo_default_tipo = 'nessuno'; out.anticipo_default_valore = null; }
  else { out.anticipo_default_tipo = null; out.anticipo_default_valore = null; }
  out.codice_ipa = out.tipo_cliente === 'ente_pubblico' ? ((v('mf-cc-ipa') || '').trim() || null) : null;
  if (out.codice_ipa && out.codice_ipa.length < 2) { apriTabCliente('mct-fat'); toast('Il codice IPA ha almeno 2 caratteri', 'err'); return null; }
  if (out.tipo_cliente === 'impresa_appaltatrice') {
    const g = numeroDaCampo(v('mf-cc-garanzia'));
    if (!isNaN(g) && (g <= 0 || g > 100)) { apriTabCliente('mct-fat'); toast('La ritenuta a garanzia va da 0 a 100 (vuota = nessuna)', 'err'); return null; }
    out.ritenuta_garanzia_pct = isNaN(g) ? null : arrotonda2(g);
  } else out.ritenuta_garanzia_pct = null;
  // Solo i campi che il ruolo può cambiare (il database rifiuta gli altri)
  if (ROLE === 'titolare') {
    out.esente_anticipo = !!(ge('mf-cc-esente') || {}).checked;
    out.affidabile = !!(ge('mf-cc-affidabile') || {}).checked;
  }
  if (['titolare', 'segreteria'].includes(ROLE)) {
    out.affidabile_proposto = !!(ge('mf-cc-aff-proposto') || {}).checked;
    const rc = ge('mf-cc-reverse');
    if (rc) {
      out.reverse_charge = !!rc.checked;
      out.natura_reverse_charge = rc.checked ? (v('mf-cc-natura') || null) : null;
      if (rc.checked && r.split_payment) { apriTabCliente('mct-fat'); toast('Reverse charge e split payment non vanno insieme: togli una delle due spunte', 'err'); return null; }
    }
  }
  return Object.assign({}, r, out);
};

// ── Scheda del cliente: condizioni e committente delle sedi ─────────────
const openClienteDetailPrimaCondizioni = openClienteDetail;
openClienteDetail = async function(id) {
  const r = await openClienteDetailPrimaCondizioni.apply(this, arguments);
  try {
    if (!(await verificaCondizioniCliente())) return r;
    const cont = ge('cd-info-content');
    if (!cont || cont.querySelector('.cd-condizioni-cliente')) return r;
    const { data: c } = await db.from('clienti').select('id,' + COLONNE_CONDIZIONI_CLIENTE).eq('id', id).maybeSingle();
    if (!c || ge('cd-info-content') !== cont) return r;
    const righe = [];
    if (c.tipo_cliente) righe.push('Tipo: <b>' + esc(TIPI_CLIENTE[c.tipo_cliente] || c.tipo_cliente) + '</b>');
    const ant = testoAnticipoCliente(c);
    if (ant) righe.push('Anticipo: <b>' + esc(ant) + '</b>' + (c.esente_anticipo && c.esente_anticipo_da_nome ? ' <span style="color:var(--m)">(' + esc(c.esente_anticipo_da_nome) + ')</span>' : ''));
    if (c.affidabile) righe.push('✅ <b>Cliente affidabile</b>' + (c.affidabile_approvato_da_nome ? ' <span style="color:var(--m)">(approvato da ' + esc(c.affidabile_approvato_da_nome) + ')</span>' : ''));
    else if (c.affidabile_proposto) righe.push('⏳ Proposto come cliente affidabile: lo approva il titolare');
    if (c.codice_ipa) righe.push('Codice IPA: <b>' + esc(c.codice_ipa) + '</b>');
    if (c.ritenuta_garanzia_pct) righe.push('Ritenuta a garanzia dell\'appaltatore: <b>' + esc(numeroIt2(c.ritenuta_garanzia_pct)) + '%</b>');
    if (c.reverse_charge) righe.push('🔁 <b>Reverse charge ' + esc(c.natura_reverse_charge || '') + '</b>: fatture in inversione contabile, senza IVA');
    const sedi = typeof sediSchedaCliente !== 'undefined' ? sediSchedaCliente : [];
    const vietate = sedi.filter(function(s) { return s.divieto_contatto_diretto; });
    if (vietate.length) {
      const div = document.createElement('div');
      div.className = 'al2 e cd-condizioni-divieto';
      div.style.cssText = 'margin:12px 0;font-size:13px';
      div.innerHTML = '🚫 <b>Niente contatto commerciale diretto</b> con ' + (vietate.length === 1 ? 'la sede ' : 'le sedi ') +
        vietate.map(function(s) { return '<b>' + esc(s.nome || s.citta || s.tipo || 'sede') + '</b>'; }).join(', ') +
        ': lo vieta il contratto con il committente di fatturazione.';
      cont.insertBefore(div, cont.firstChild);
    }
    if (righe.length) {
      const div = document.createElement('div');
      div.className = 'cd-condizioni-cliente al2 i';
      div.style.cssText = 'margin:12px 0;font-size:13px;line-height:1.6';
      div.innerHTML = '<b>📑 Condizioni contrattuali</b><br>' + righe.join('<br>') +
        (puoModificareClienti() ? '<div style="font-size:11px;color:var(--m);margin-top:4px">Si cambiano da ✏️ Modifica, scheda Fatturazione.</div>' : '');
      cont.appendChild(div);
    }
    disegnaCommittentiSedi(sedi);
  } catch (e) { console.warn('Condizioni scheda cliente:', e); }
  return r;
};

function disegnaCommittentiSedi(sedi) {
  const posti = Array.from(document.querySelectorAll('#cd-info-content [data-dati-sede]'));
  const nomi = {};
  (typeof CLIS !== 'undefined' ? CLIS : []).forEach(function(c) { nomi[c.id] = c.ragione_sociale; });
  posti.forEach(function(el) {
    const s = sedi.find(function(x) { return x.id === el.dataset.datiSede; });
    if (!s || !('committente_fatturazione_id' in s) || !el.parentElement || el.parentElement.querySelector('[data-committente-sede]')) return;
    const div = document.createElement('div');
    div.setAttribute('data-committente-sede', s.id);
    div.style.cssText = 'font-size:12px;margin-top:6px;display:flex;gap:8px;align-items:center;flex-wrap:wrap';
    let testo = '';
    if (s.committente_fatturazione_id) testo += '🧾 Paga: <b>' + esc(nomi[s.committente_fatturazione_id] || 'committente di fatturazione') + '</b>';
    if (s.divieto_contatto_diretto) testo += (testo ? ' · ' : '') + '<span style="color:var(--r)">🚫 niente contatto commerciale diretto</span>';
    div.innerHTML = (testo ? '<span>' + testo + '</span>' : '') +
      (puoModificareClienti() ? '<button type="button" class="btn sm" data-sede="' + esc(s.id) + '" onclick="apriCommittenteSede(this.dataset.sede)">🧾 Committente di fatturazione</button>' : '');
    if (!div.innerHTML) return;
    el.parentElement.insertBefore(div, el.nextSibling);
  });
}

async function apriCommittenteSede(sedeId) {
  if (!puoModificareClienti() || !(await verificaCondizioniCliente())) return;
  const { data: s, error } = await db.from('sedi_cliente').select('id,cliente_id,tipo,nome,via,citta,committente_fatturazione_id,divieto_contatto_diretto').eq('id', sedeId).maybeSingle();
  if (error || !s) { toast('Sede non letta: ' + ((error && error.message) || 'non trovata'), 'err'); return; }
  const { data: clienti } = await db.from('clienti').select('id,ragione_sociale').is('eliminato_il', null).neq('id', s.cliente_id).order('ragione_sociale').limit(2000);
  let el = ge('m-committente-sede');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-committente-sede';
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:520px">' +
    '<button class="x" onclick="closeM(\'m-committente-sede\')">×</button>' +
    '<h3>🧾 Committente di fatturazione</h3>' +
    '<div style="font-size:13px;margin-bottom:8px"><b>' + esc((s.tipo || 'sede').toUpperCase() + (s.nome ? ' — ' + s.nome : '')) + '</b><br>' + esc([s.via, s.citta].filter(Boolean).join(', ') || '—') + '</div>' +
    '<div class="al2 i" style="font-size:12px;margin-bottom:8px">Nei contratti di manutenzione chi paga può essere diverso dalla sede servita (es. il gestore o l\'impresa che ha l\'appalto). Il committente deve essere già tra i clienti.</div>' +
    '<div class="f"><label for="mcs-committente">Chi paga il servizio di questa sede</label><select id="mcs-committente"><option value="">Il cliente della sede (come sempre)</option>' +
      (clienti || []).map(function(c) { return '<option value="' + esc(c.id) + '"' + (s.committente_fatturazione_id === c.id ? ' selected' : '') + '>' + esc(c.ragione_sociale) + '</option>'; }).join('') +
    '</select></div>' +
    '<label style="display:flex;gap:8px;align-items:flex-start;font-size:13px;margin:6px 0;cursor:pointer"><input type="checkbox" id="mcs-divieto" style="width:auto;margin-top:2px"' + (s.divieto_contatto_diretto ? ' checked' : '') + '> <span><b>Il contratto vieta il contatto commerciale diretto</b> con la sede servita (si vede in rosso nella scheda del cliente)</span></label>' +
    '<div style="display:flex;gap:8px;margin-top:12px"><button class="btn" type="button" onclick="closeM(\'m-committente-sede\')">Annulla</button>' +
    '<button class="btn p" type="button" id="mcs-salva" data-sede="' + esc(s.id) + '" data-cliente="' + esc(s.cliente_id) + '" onclick="salvaCommittenteSede(this.dataset.sede, this.dataset.cliente)">💾 Salva</button></div></div>';
  openM('m-committente-sede');
}

async function salvaCommittenteSede(sedeId, clienteId) {
  const btn = ge('mcs-salva');
  if (btn) btn.disabled = true;
  const { data, error } = await db.from('sedi_cliente')
    .update({ committente_fatturazione_id: v('mcs-committente') || null, divieto_contatto_diretto: !!(ge('mcs-divieto') || {}).checked })
    .eq('id', sedeId).select('id');
  if (error || !data || !data.length) {
    if (btn) btn.disabled = false;
    toast('Non salvato: ' + ((error && error.message) || 'permesso mancante'), 'err');
    return;
  }
  closeM('m-committente-sede');
  toast('Committente di fatturazione salvato ✓', 'ok');
  if (clienteId && ge('pg-cliente-detail') && ge('pg-cliente-detail').classList.contains('on')) await openClienteDetail(clienteId);
}

// ── Finestra «Accettato dal cliente» ────────────────────────────────────
let condizioniEsito = null;   // { preventivoId, cliente, preventivo }

function boxCondizioniEsito() {
  let box = ge('mep-box-condizioni-cliente');
  if (box) return box;
  const acc = ge('mep-box-accettazione');
  if (!acc) return null;
  box = document.createElement('div');
  box.id = 'mep-box-condizioni-cliente';
  box.style.cssText = 'display:none;margin-top:10px;padding-top:12px;border-top:1px solid var(--bo)';
  acc.appendChild(box);
  return box;
}

const preparaAnticipoEsitoPreventivoPrimaCondizioni = preparaAnticipoEsitoPreventivo;
preparaAnticipoEsitoPreventivo = async function(preventivoId, accetta) {
  const r = await preparaAnticipoEsitoPreventivoPrimaCondizioni.apply(this, arguments);
  condizioniEsito = null;
  const box = boxCondizioniEsito();
  if (box) { box.style.display = 'none'; box.innerHTML = ''; }
  try {
    if (!accetta || !box || !(await verificaCondizioniCliente())) return r;
    const { data: p, error } = await db.from('preventivi')
      .select('id,cliente_id,anticipo_richiesto,cig,cup,determina_estremi,tracciabilita_ok,durc_ok,lavoro_pubblico,subappalto_autorizzato,ritenuta_garanzia_pct')
      .eq('id', preventivoId).maybeSingle();
    if (error || !p || v('mep-preventivo-id') !== preventivoId) return r;
    const { data: c } = await db.from('clienti')
      .select('id,ragione_sociale,piva,codice_fiscale,codice_sdi,pec,' + COLONNE_CONDIZIONI_CLIENTE).eq('id', p.cliente_id).maybeSingle();
    if (v('mep-preventivo-id') !== preventivoId) return r;
    condizioniEsito = { preventivoId: preventivoId, preventivo: p, cliente: c || {} };
    proponiAnticipoDalCliente(p, c || {});
    disegnaCondizioniEsito();
  } catch (e) { console.warn('Condizioni del cliente (accettazione):', e); }
  return r;
};

// Acquisti non ha indicato l'anticipo: si propone quello del cliente.
function proponiAnticipoDalCliente(p, c) {
  if (typeof anticipoEsitoAttivo === 'undefined' || !anticipoEsitoAttivo) return;
  if (p.anticipo_richiesto === true || p.anticipo_richiesto === false) return;
  let scelta = null;
  if (c.esente_anticipo || c.anticipo_default_tipo === 'nessuno' || (c.tipo_cliente === 'ente_pubblico' && c.anticipo_default_tipo !== 'percentuale')) scelta = 'no';
  else if (c.anticipo_default_tipo === 'percentuale' && Number(c.anticipo_default_valore) > 0) scelta = 'si';
  if (!scelta) return;
  const radio = document.querySelector('input[name="mep-anticipo"][value="' + scelta + '"]');
  if (radio) radio.checked = true;
  if (scelta === 'si') {
    ge('mep-anticipo-tipo').value = 'percentuale';
    ge('mep-anticipo-valore').value = String(Number(c.anticipo_default_valore));
  }
  if (typeof aggiornaAnticipoEsitoPreventivo === 'function') aggiornaAnticipoEsitoPreventivo();
}

function disegnaCondizioniEsito() {
  const box = boxCondizioniEsito();
  const x = condizioniEsito;
  if (!box || !x) return;
  const p = x.preventivo, c = x.cliente;
  const ente = c.tipo_cliente === 'ente_pubblico';
  const impresa = c.tipo_cliente === 'impresa_appaltatrice';
  const campo = function(id, etichetta, valore, extra) {
    return '<div class="f"><label for="' + id + '">' + etichetta + '</label><input type="text" id="' + id + '" value="' + esc(valore || '') + '" oninput="aggiornaAvvisiCondizioniEsito()"' + (extra || '') + '></div>';
  };
  const spunta = function(id, acceso, testo) {
    return '<label style="display:flex;gap:8px;align-items:flex-start;font-size:13px;margin:6px 0;cursor:pointer;font-weight:400"><input type="checkbox" id="' + id + '" style="width:auto;margin-top:2px"' + (acceso ? ' checked' : '') + ' onchange="aggiornaAvvisiCondizioniEsito()"> <span>' + testo + '</span></label>';
  };
  const ant = testoAnticipoCliente(c);
  let html = '<div style="font-size:14px;font-weight:700;margin-bottom:6px">📑 Condizioni del cliente</div>';
  const info = [];
  if (c.tipo_cliente) info.push(TIPI_CLIENTE[c.tipo_cliente]);
  if (ant) info.push('anticipo: ' + ant);
  if (c.affidabile) info.push('✅ cliente affidabile');
  if (c.reverse_charge) info.push('reverse charge ' + (c.natura_reverse_charge || ''));
  if (c.split_payment) info.push('split payment');
  html += '<div style="font-size:12px;color:var(--m);margin-bottom:6px">' + (info.length ? esc(info.join(' · ')) : 'Nessuna condizione segnata nel cliente.') + '</div>';
  if (ente || p.cig || p.cup || p.determina_estremi) {
    html += '<div class="fr">' + campo('mep-cc-cig', 'CIG' + (ente ? ' *' : ''), p.cig, ' maxlength="12" placeholder="10 caratteri" style="text-transform:uppercase"') +
      campo('mep-cc-cup', 'CUP (se c\'è)', p.cup, ' maxlength="17" placeholder="15 caratteri" style="text-transform:uppercase"') + '</div>' +
      campo('mep-cc-determina', 'Estremi della determina od ordine MePA', p.determina_estremi, ' maxlength="500" placeholder="Es. Determina n. 125 del 02/12/2026 (il documento va come allegato)"') +
      spunta('mep-cc-tracciabilita', p.tracciabilita_ok, 'Conto dedicato comunicato e <b>dichiarazione di tracciabilità</b> (L. 136/2010) fatta') +
      spunta('mep-cc-durc', p.durc_ok, '<b>DURC</b> allegato o consegnato');
  }
  if (impresa) {
    const rit = p.ritenuta_garanzia_pct !== null && p.ritenuta_garanzia_pct !== undefined ? p.ritenuta_garanzia_pct : c.ritenuta_garanzia_pct;
    html += spunta('mep-cc-pubblico', p.lavoro_pubblico, 'È un <b>lavoro pubblico</b> (serve l\'autorizzazione del committente al subappalto)') +
      spunta('mep-cc-subappalto', p.subappalto_autorizzato, '<b>Autorizzazione al subappalto</b> del committente ricevuta') +
      campo('mep-cc-garanzia', 'Ritenuta a garanzia dell\'appaltatore (%)', rit ? numeroIt2(rit) : '', ' inputmode="decimal" placeholder="vuota = nessuna"');
  }
  html += '<div id="mep-cc-avvisi"></div>';
  box.innerHTML = html;
  box.style.display = '';
  aggiornaAvvisiCondizioniEsito();
}

// Avvisi del riquadro: { testo, conferma }. conferma = true solo per le
// condizioni nuove (ente pubblico, impresa appaltatrice): solo quelle fanno
// uscire «Accettare lo stesso?». P.IVA/C.F. e SDI/PEC valgono per tutti i
// clienti: riga gialla e basta (controllo del 16/12: l'accettazione di un
// cliente senza tipo resta come oggi, nessuna domanda in più).
function avvisiCondizioniEsito() {
  const x = condizioniEsito;
  if (!x) return [];
  const c = x.cliente;
  const vuoto = function(s) { return !String(s || '').trim(); };
  const avvisi = [];
  const ente = c.tipo_cliente === 'ente_pubblico';
  const aggiungi = function(testo, conferma) { avvisi.push({ testo: testo, conferma: conferma }); };
  if (vuoto(c.piva) && vuoto(c.codice_fiscale)) aggiungi('mancano partita IVA e codice fiscale del cliente', false);
  if (vuoto(c.codice_sdi) && vuoto(c.pec)) aggiungi('mancano codice SDI e PEC del cliente', false);
  if (ente) {
    if (vuoto(v('mep-cc-cig'))) aggiungi('ente pubblico senza CIG', true);
    if (ge('mep-cc-durc') && !ge('mep-cc-durc').checked) aggiungi('DURC non ancora allegato', true);
    if (ge('mep-cc-tracciabilita') && !ge('mep-cc-tracciabilita').checked) aggiungi('dichiarazione di tracciabilità (L. 136/2010) non ancora fatta', true);
  }
  if (c.tipo_cliente === 'impresa_appaltatrice' && ge('mep-cc-pubblico') && ge('mep-cc-pubblico').checked &&
      !(ge('mep-cc-subappalto') || {}).checked) aggiungi('lavoro pubblico senza l\'autorizzazione del committente al subappalto', true);
  return avvisi;
}

function aggiornaAvvisiCondizioniEsito() {
  const el = ge('mep-cc-avvisi');
  if (!el) return;
  const avvisi = avvisiCondizioniEsito();
  const conConferma = avvisi.some(function(a) { return a.conferma; });
  el.innerHTML = avvisi.length
    ? '<div class="al2 w" style="font-size:12px;margin-top:6px">⚠️ ' + (conConferma ? 'Prima di accettare: ' : 'Da completare: ') +
      esc(avvisi.map(function(a) { return a.testo; }).join('; ')) + '.' + (conConferma ? ' Puoi accettare lo stesso (ti chiede conferma).' : '') + '</div>'
    : '';
}

function datiCondizioniEsito() {
  const out = {};
  if (ge('mep-cc-cig')) {
    out.cig = (v('mep-cc-cig') || '').replace(/\s/g, '').toUpperCase();
    out.cup = (v('mep-cc-cup') || '').replace(/\s/g, '').toUpperCase();
    out.determina_estremi = (v('mep-cc-determina') || '').trim();
    out.tracciabilita_ok = !!(ge('mep-cc-tracciabilita') || {}).checked;
    out.durc_ok = !!(ge('mep-cc-durc') || {}).checked;
    if (out.cig && !/^[A-Z0-9]{10}$/.test(out.cig)) return { errore: 'Il CIG ha 10 caratteri (lettere e numeri)' };
    if (out.cup && !/^[A-Z0-9]{15}$/.test(out.cup)) return { errore: 'Il CUP ha 15 caratteri (lettere e numeri)' };
    if (out.determina_estremi && out.determina_estremi.length < 3) return { errore: 'Estremi della determina: almeno 3 caratteri' };
  }
  if (ge('mep-cc-pubblico')) {
    out.lavoro_pubblico = !!ge('mep-cc-pubblico').checked;
    out.subappalto_autorizzato = !!(ge('mep-cc-subappalto') || {}).checked;
    const g = numeroDaCampo(v('mep-cc-garanzia'));
    if (!isNaN(g) && (g <= 0 || g > 100)) return { errore: 'La ritenuta a garanzia va da 0 a 100 (vuota = nessuna)' };
    out.ritenuta_garanzia_pct = isNaN(g) ? '' : String(arrotonda2(g));
  }
  return out;
}

function condizioniEsitoCambiate(dati) {
  const p = condizioniEsito && condizioniEsito.preventivo;
  if (!p) return false;
  return Object.keys(dati).some(function(k) {
    const prima = p[k] === null || p[k] === undefined ? '' : p[k];
    const dopo = dati[k] === null || dati[k] === undefined ? '' : dati[k];
    if (typeof dopo === 'boolean') return !!prima !== dopo;
    if (k === 'ritenuta_garanzia_pct') return (prima === '' ? '' : String(Number(prima))) !== (dopo === '' ? '' : String(Number(dopo)));
    return String(prima) !== String(dopo);
  });
}

const salvaEsitoPreventivoPrimaCondizioni = salvaEsitoPreventivo;
salvaEsitoPreventivo = async function() {
  const x = condizioniEsito;
  if (v('mep-esito') === 'accettato' && x && x.preventivoId === v('mep-preventivo-id') && CC.attivo) {
    const dati = datiCondizioniEsito();
    if (dati.errore) { toast(dati.errore, 'err'); return; }
    const avvisi = avvisiCondizioniEsito().filter(function(a) { return a.conferma; }).map(function(a) { return a.testo; });
    if (avvisi.length && !confirm('Prima di accettare:\n- ' + avvisi.join('\n- ') + '\n\nAccettare lo stesso? (si possono completare dopo)')) return;
    if (condizioniEsitoCambiate(dati)) {
      const bottone = ge('mep-conferma');
      if (bottone) bottone.disabled = true;
      const { data, error } = await db.rpc('salva_condizioni_preventivo', { p_preventivo_id: x.preventivoId, p_dati: dati });
      if (bottone) bottone.disabled = false;
      if (error) { toast('Dati della gara non salvati: ' + (error.message || 'errore'), 'err'); return; }
      if (data) Object.assign(x.preventivo, data);
    }
  }
  return salvaEsitoPreventivoPrimaCondizioni.apply(this, arguments);
};

// ── Fatture: bozza nuova del cliente in reverse charge ───────────────────
const preparaFiscaliBozzaPrimaCondizioni = preparaFiscaliBozza;
preparaFiscaliBozza = async function() {
  const r = await preparaFiscaliBozzaPrimaCondizioni.apply(this, arguments);
  try {
    const b = fatBozza;
    if (!b || !b.fiscaliPronti || !(await verificaCondizioniCliente()) || fatBozza !== b) return r;
    const { data: c } = await db.from('clienti').select('reverse_charge,natura_reverse_charge').eq('id', b.clienteId).maybeSingle();
    if (fatBozza !== b || !c) return r;
    b.reverseCliente = c.reverse_charge ? c.natura_reverse_charge : null;
    // Bozza nuova (dalla scheda): si propone la natura del cliente, come lo split payment
    if (!b.id && b.reverseCliente && !b.inversione && !b.split) {
      b.inversione = b.reverseCliente;
      disegnaFattura();
    }
  } catch (e) { console.warn('Reverse charge del cliente (bozza):', e); }
  return r;
};

const disegnaFatturaPrimaCondizioni = disegnaFattura;
disegnaFattura = function() {
  const r = disegnaFatturaPrimaCondizioni.apply(this, arguments);
  try {
    const b = fatBozza;
    const split = ge('mfat-split');
    if (!b || !split || !CC.attivo || !b.modificabile) return r;
    // con l'inversione contabile la spunta split payment non si mette
    split.disabled = !!b.inversione;
    split.title = b.inversione ? 'Con l\'inversione contabile non c\'è lo split payment' : '';
    const box = ge('mfat-fiscali');
    if (box && b.reverseCliente && !box.querySelector('.mfat-cc-reverse')) {
      const d = document.createElement('div');
      d.className = 'mfat-cc-reverse al2 i';
      d.style.cssText = 'margin-top:6px;font-size:12px';
      d.textContent = 'Cliente in reverse charge ' + b.reverseCliente + ': ' + (b.inversione === b.reverseCliente
        ? 'la fattura è in inversione contabile, senza IVA (la dicitura dell\'art. 17 c. 6 va nel PDF).'
        : 'nella scheda del cliente c\'è l\'inversione contabile, qui no: controlla in «IVA delle righe».');
      box.appendChild(d);
    }
  } catch (e) { console.warn('Reverse charge (bozza):', e); }
  return r;
};

// ── Emissione della fattura d'anticipo e finale (js/44) ──────────────────
const apriEmissionePrimaCondizioni = apriEmissione;
apriEmissione = async function(conf) {
  try {
    if (conf && (conf.modo === 'anticipo' || conf.modo === 'finale') && !conf.split && conf.clienteId && (await verificaCondizioniCliente())) {
      const { data: c } = await db.from('clienti').select('reverse_charge,natura_reverse_charge').eq('id', conf.clienteId).maybeSingle();
      if (c && c.reverse_charge && c.natura_reverse_charge) conf.inversione = c.natura_reverse_charge;
    }
  } catch (e) { console.warn('Reverse charge (emissione):', e); }
  return apriEmissionePrimaCondizioni.call(this, conf);
};

const totaleEmissionePrimaCondizioni = totaleEmissione;
totaleEmissione = function() {
  const e = emissione;
  if (e && e.inversione && e.modo !== 'bozza') return arrotonda2(e.importo);   // senza IVA: la versa il cliente
  return totaleEmissionePrimaCondizioni.apply(this, arguments);
};

const disegnaDatiEmissionePrimaCondizioni = disegnaDatiEmissione;
disegnaDatiEmissione = function() {
  const r = disegnaDatiEmissionePrimaCondizioni.apply(this, arguments);
  try {
    const e = emissione;
    const el = ge('mef-dati');
    const inv = e && (e.inversione || (e.modo === 'bozza' && fatBozza && fatBozza.inversione));
    if (!e || !el || !inv) return r;
    const d = document.createElement('div');
    d.className = 'al2 i';
    d.style.cssText = 'margin-bottom:8px;font-size:12px';
    d.innerHTML = 'Cliente in <b>reverse charge ' + esc(inv) + '</b> (inversione contabile, art. 17 c. 6 DPR 633/72): la fattura è senza IVA, la versa il cliente; le rate sono senza IVA.';
    el.insertBefore(d, el.firstChild);
    Array.from(el.querySelectorAll('label')).forEach(function(l) {
      if (/^Totale con IVA/.test(l.textContent)) l.textContent = 'Totale (inversione contabile, senza IVA)';
    });
    const calc = ge('mef-totale-calc');
    if (calc) calc.textContent = euroBuono(totaleEmissione());
  } catch (x) { console.warn('Reverse charge (emissione):', x); }
  return r;
};

// Somma delle rate (js/44 aggiornaEmissione): «(IVA compresa)» non vale con
// l'inversione contabile.
const aggiornaEmissionePrimaCondizioni = aggiornaEmissione;
aggiornaEmissione = function() {
  const r = aggiornaEmissionePrimaCondizioni.apply(this, arguments);
  try {
    const e = emissione;
    const el = ge('mef-somma');
    const inv = e && (e.inversione || (e.modo === 'bozza' && fatBozza && fatBozza.inversione));
    if (inv && el) el.innerHTML = el.innerHTML.replace('(IVA compresa)', '(senza IVA: inversione contabile)');
  } catch (x) { console.warn('Reverse charge (somma delle rate):', x); }
  return r;
};
