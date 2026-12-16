// ── F20.15 — VARIANTI IN CANTIERE: NUOVA REVISIONE DEL PREVENTIVO (sql/344) ──
// Decisioni di Toli E6 (variante = nuova revisione dello STESSO preventivo,
// firmata dal cliente) e D14 (soglia 3.000 € del rappresentante, nel database
// sulla differenza); scelte di Erika del 03/12: i lavori extra RESTANO
// («Registra lavoro extra» non si tocca, qui si propone in più la variante);
// le voci nuove sono «NON eseguire» fino alla firma; si firma SOLO con il PDF
// firmato allegato all'accettazione (accetta_preventivo come oggi); si apre
// dalla commessa e dalle differenze dal cantiere (F20.8).
// Chi: crea la revisione Acquisti (commerciale) e titolare; capo tecnico,
// rappresentante e titolare la chiedono ad Acquisti (avviso). Il motivo è
// facoltativo: senza, solo una conferma. Firmata: stessa commessa, importo e
// versione (v2) della revisione, il preventivo di prima superato (database).
// Dove: «Cosa puoi fare» della commessa (🔁 Variante), riquadro «🔁 Varianti»
// nella scheda Cantiere (js/32 #cmd-varianti) con l'avviso rosso in cima
// (#cmd-varianti-avviso), in breve in «Commessa e documenti»
// (#cmd-varianti-compatto), bollino v2 nelle lavorazioni (js/32), proposta nel
// box Lavori extra (js/36), bottone sulle differenze (js/127), riquadro nella
// scheda del preventivo. Senza sql/344 nulla di nuovo (una RPC 404).

const VARIANTI = { attivo: null, dati: null, commessaId: null, apertura: null };
const RUOLI_VARIANTI_CREANO = ['commerciale', 'titolare'];
const RUOLI_VARIANTI_CHIEDONO = ['capo_tecnico', 'rappresentante', 'titolare'];
const RUOLI_VARIANTI_LEGGONO = ['titolare', 'segreteria', 'capo_tecnico', 'commerciale', 'ingegnere', 'rappresentante'];
const SOGLIA_VARIANTE_RAPPRESENTANTE = 3000; // D14: fissa nel database (sql/344)

async function verificaVariantiDisponibili() {
  if (VARIANTI.attivo !== null) return VARIANTI.attivo;
  try {
    const { data, error } = await db.rpc('varianti_preventivo_attive');
    if (!error) VARIANTI.attivo = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883' || /varianti_preventivo_attive/i.test(error.message || '')) VARIANTI.attivo = false;
    else return false; // errore passeggero: si riprova
  } catch (e) { return false; }
  return VARIANTI.attivo;
}

function puoAprireVariante() {
  return RUOLI_VARIANTI_CREANO.includes(ROLE) || RUOLI_VARIANTI_CHIEDONO.includes(ROLE);
}

if (typeof TIPI_AVVISO !== 'undefined' && TIPI_AVVISO) {
  [['variante_in_corso', '🔁', 'Variante in preparazione: NON eseguire'], ['variante_chiesta', '🔁', 'Variante chiesta: prepara la revisione'],
   ['variante_firmata', '✅', 'Variante firmata dal cliente'], ['variante_rifiutata', '⛔', 'Variante non firmata dal cliente']].forEach(function(t) {
    if (!TIPI_AVVISO[t[0]]) TIPI_AVVISO[t[0]] = { icona: t[1], nome: t[2] };
  });
}

if (typeof registraAzioneScheda === 'function') {
  registraAzioneScheda('commessa', {
    codice: 'variante', etichetta: '🔁 Variante (nuova revisione del preventivo)',
    ruoli: ['commerciale', 'titolare', 'capo_tecnico', 'rappresentante'],
    quando: function(c) { return VARIANTI.attivo === true && commessaAperta(c) && !!c.preventivo_id; },
    esegui: function(c) { return apriVarianteCommessa(c.id); }
  });
}

// ── Lettura e disegno nella commessa (chiamata da js/26) ─────────────────
async function caricaVariantiCommessa(commessa) {
  ['cmd-varianti', 'cmd-varianti-avviso', 'cmd-varianti-compatto'].forEach(function(id) { if (ge(id)) ge(id).innerHTML = ''; });
  if (!commessa) return;
  if (VARIANTI.commessaId !== commessa.id) VARIANTI.dati = null;
  VARIANTI.commessaId = commessa.id;
  if (!(await verificaVariantiDisponibili()) || !RUOLI_VARIANTI_LEGGONO.includes(ROLE)) return;
  const { data, error } = await db.rpc('varianti_commessa', { p_commessa_id: commessa.id });
  if (typeof commessaApertaId !== 'undefined' && commessaApertaId && commessaApertaId !== commessa.id) return;
  if (error) { console.warn('Varianti della commessa:', error.message); return; }
  VARIANTI.dati = data;
  VARIANTI.dati._commessa = commessa;
  disegnaVariantiCommessa();
}

function etichettaStatoVariante(x) {
  if (x.firmata) return '<span class="bx bok">Firmata dal cliente</span>';
  if (x.stato === 'rifiutato') return '<span class="bx berr">Non firmata</span>';
  if (x.stato === 'scaduto') return '<span class="bx bgray">Scaduta</span>';
  if (x.stato === 'bozza') return '<span class="bx bwarn">In preparazione da Acquisti</span>';
  if (x.stato === 'inviato_a_rappresentante') return '<span class="bx bblue">Dal rappresentante, da far firmare</span>';
  if (x.stato === 'inviato') return '<span class="bx bblue">Inviata al cliente</span>';
  if (x.stato === 'in_attesa_anticipo') return '<span class="bx bblue">Firmata, in attesa dell\'anticipo</span>';
  return '<span class="bx bwarn">' + esc(String(x.stato || '')) + '</span>';
}

function htmlVociVariante(voci, segno) {
  if (!voci || !voci.length) return '';
  return voci.map(function(v) {
    const q = typeof quantitaLavorazione === 'function' ? quantitaLavorazione(v).trim() : (String(v.quantita ?? '') + ' ' + (v.unita_misura || '')).trim();
    return '<div class="lex-voce"><div style="min-width:0;flex:1;overflow-wrap:anywhere">' + segno + ' ' + esc(v.descrizione || '') + '</div>' +
      '<div class="lex-quantita">' + esc(q) + '</div></div>';
  }).join('');
}

function differenzaVarianteTesto(x) {
  if (x.differenza === null || x.differenza === undefined) return '';
  const n = Number(x.differenza);
  const testo = (n > 0 ? '+' : '') + (typeof euroPreventivo === 'function' ? euroPreventivo(n) : n.toFixed(2) + ' €');
  return 'Differenza ' + testo + ' (imponibile)' +
    (Math.abs(n) > SOGLIA_VARIANTE_RAPPRESENTANTE ? ' · sopra la soglia dei 3.000 € del rappresentante' : '');
}

function htmlVariante(d, x) {
  const bottoni = [];
  if (canAccessPage('preventivo-detail') && ['commerciale', 'titolare'].includes(ROLE)) {
    bottoni.push('<button class="btn sm' + (x.stato === 'bozza' && ROLE === 'commerciale' ? ' p' : '') + '" data-id="' + esc(x.id) + '" onclick="openPreventivoDetail(this.dataset.id)">🧾 ' +
      (x.stato === 'bozza' ? 'Prepara la revisione' : 'Preventivo n. ' + esc(String(x.numero))) + '</button>');
  }
  if (ROLE === 'rappresentante' && ['inviato_a_rappresentante', 'inviato'].includes(x.stato) && canAccessPage('preventivi-rapp')) {
    bottoni.push('<button class="btn sm p" onclick="gotoPage(\'preventivi-rapp\')">🧾 I miei preventivi: falla firmare</button>');
  }
  let esecuzione = '';
  if (x.in_attesa) esecuzione = '<div class="lex-stop">⛔ NON eseguire le lavorazioni della variante: aspetta la firma del cliente</div>';
  else if (x.firmata) esecuzione = '<div class="lex-via">✅ Firmata' + (x.esito_il ? ' il ' + esc(new Date(x.esito_il).toLocaleDateString('it-IT')) : '') + ': si esegue (lavorazioni della commessa aggiornate)</div>';
  else esecuzione = '<div class="lex-stop">✕ Il cliente non l\'ha firmata: non si esegue' + (x.motivo_rifiuto ? ' (' + esc(x.motivo_rifiuto) + ')' : '') + '</div>';
  const nuove = htmlVociVariante(x.voci_nuove, '➕');
  const tolte = htmlVociVariante(x.voci_tolte, '➖');
  return '<div class="lex-riga"' + (!x.in_attesa && !x.firmata ? ' style="opacity:.7"' : '') + '>' +
    '<div style="font-weight:700;overflow-wrap:anywhere">Variante n. ' + esc(String(x.revisione)) + ' ' + etichettaStatoVariante(x) + '</div>' +
    (x.motivo ? '<div style="font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:2px">' + esc(x.motivo) + '</div>' : '') +
    (d.prezzi && x.differenza !== null && x.differenza !== undefined ? '<div style="font-size:12px;color:var(--m);margin-top:2px">' + esc(differenzaVarianteTesto(x)) + '</div>' : '') +
    esecuzione +
    (nuove || tolte ? '<div style="margin-top:4px">' + (nuove ? '<div style="font-size:12px;color:var(--m)">Nuove o cambiate:</div>' + nuove : '') +
      (tolte ? '<div style="font-size:12px;color:var(--m);margin-top:2px">Tolte:</div>' + tolte : '') + '</div>'
      : '<div style="font-size:12px;color:var(--m);margin-top:2px">Voci uguali al preventivo della commessa' + (x.stato === 'bozza' ? ' (Acquisti le sta preparando)' : '') + '</div>') +
    (bottoni.length ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' + bottoni.join('') + '</div>' : '') +
    '</div>';
}

function disegnaVariantiCommessa() {
  const d = VARIANTI.dati;
  if (!d || d.commessa_id !== VARIANTI.commessaId) return;
  const commessa = d._commessa || {};
  const varianti = (d.varianti || []).slice().reverse();
  const inAttesa = varianti.filter(function(x) { return x.in_attesa; });
  const versione = Number(d.versione) || 1;
  const bollino = versione > 1 ? '<span class="bx bblue" title="Versione della commessa dopo le varianti firmate">v' + versione + '</span>' : '';
  document.querySelectorAll('[data-versione-commessa]').forEach(function(el) { el.innerHTML = bollino; });

  const avviso = ge('cmd-varianti-avviso');
  if (avviso) {
    avviso.innerHTML = inAttesa.map(function(x) {
      const voci = (x.voci_nuove || []).map(function(v) { return esc(v.descrizione || ''); }).slice(0, 6).join(' · ');
      return '<div class="al2 e lex-avviso">⛔ <b>Variante n. ' + esc(String(x.revisione)) + ': NON eseguire</b> le lavorazioni nuove finché il cliente non firma.' +
        (voci ? '<div style="font-size:12px;margin-top:2px">' + voci + '</div>' : '') +
        '<button class="btn sm" style="margin-top:6px" onclick="ge(\'cmd-varianti\')?.scrollIntoView({behavior:\'smooth\',block:\'start\'})">Vedi la variante</button></div>';
    }).join('');
  }

  const puoNuova = commessaAperta(commessa) && (d.puo_creare || d.puo_chiedere) && !inAttesa.length;
  const box = ge('cmd-varianti');
  if (box) {
    if (!varianti.length && !puoNuova) box.innerHTML = '';
    else box.innerHTML = '<div class="card lex-card">' +
      '<div class="cant-titolo">🔁 Varianti (' + varianti.length + ') ' + bollino + '</div>' +
      '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Il cliente cambia i lavori del preventivo: nuova revisione dello stesso preventivo, ' +
        '<b>firmata dal cliente</b>. Le lavorazioni nuove si eseguono solo dopo la firma; firmata, la commessa resta la stessa e passa alla versione successiva.</div>' +
      (puoNuova ? '<button class="btn p cant-azione lex-azione" onclick="apriVarianteCommessa(VARIANTI.commessaId)">🔁 ' +
        (d.puo_creare ? 'Nuova variante (revisione del preventivo)' : 'Chiedi una variante ad Acquisti') + '</button>' : '') +
      (inAttesa.length && (d.puo_creare || d.puo_chiedere) ? '<div class="al2 i" style="margin:6px 0">C\'è già una variante in corso: prima va firmata o rifiutata.</div>' : '') +
      (varianti.length ? varianti.map(function(x) { return htmlVariante(d, x); }).join('') : '<div class="empty">Nessuna variante per questa commessa.</div>') +
      '</div>';
  }

  const compatto = ge('cmd-varianti-compatto');
  if (compatto) {
    compatto.innerHTML = varianti.length || versione > 1 ? '<div class="card lex-card">' +
      '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap">' +
        '<div style="font-size:14px;font-weight:700">🔁 Varianti (' + varianti.length + ') ' + bollino + '</div>' +
        '<button class="btn sm" onclick="vaiAlleVarianti()">Apri</button></div>' +
      '<div style="font-size:12px;margin-top:4px">Commessa alla versione <b>v' + versione + '</b>' +
        (d.preventivo_numero ? ' · preventivo n. ' + esc(String(d.preventivo_numero)) + (d.preventivo_revisione ? ' (R' + esc(String(d.preventivo_revisione)) + ')' : '') : '') +
        (d.prezzi && d.totale !== null && d.totale !== undefined && typeof euroPreventivo === 'function' ? ' · ' + esc(euroPreventivo(d.totale)) : '') +
        (inAttesa.length ? ' · <span style="color:var(--r);font-weight:600">variante n. ' + esc(String(inAttesa[0].revisione)) + ' da firmare: NON eseguire</span>' : '') +
      '</div></div>' : '';
  }
}

function vaiAlleVarianti() {
  if (typeof mostraTabCommessa === 'function') mostraTabCommessa('cantiere');
  setTimeout(function() { ge('cmd-varianti')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50);
}

// ── Proposta nel box Lavori extra (js/36) ────────────────────────────────
function htmlPropostaVarianteLavoriExtra(commessa) {
  if (VARIANTI.attivo !== true || !commessa || !commessaAperta(commessa) || !puoAprireVariante() || !commessa.preventivo_id) return '';
  return '<div class="al2 i" style="margin:6px 0">Il cliente cambia i lavori del preventivo (porte in più o in meno, misure, materiali)? ' +
    '<b>Variante = nuova revisione del preventivo</b>, firmata dal cliente. ' +
    '<button class="btn sm" style="margin-top:4px" data-commessa="' + esc(commessa.id) + '" onclick="closeM(\'m-lavoro-extra\'); apriVarianteCommessa(this.dataset.commessa)">🔁 Variante</button></div>';
}

// ── Finestra «🔁 Variante» ───────────────────────────────────────────────
async function apriVarianteCommessa(commessaId, opz) {
  opz = opz || {};
  if (!(await verificaVariantiDisponibili())) { toast('Le varianti non sono ancora attive', 'err'); return; }
  if (!puoAprireVariante()) { toast('La variante la preparano Acquisti o il titolare', 'err'); return; }
  let d = VARIANTI.dati && VARIANTI.dati.commessa_id === commessaId ? VARIANTI.dati : null;
  if (!d) {
    const r = await db.rpc('varianti_commessa', { p_commessa_id: commessaId });
    if (r.error) { toast('Commessa non disponibile: ' + r.error.message, 'err'); return; }
    d = r.data;
  }
  const aperta = (d.varianti || []).find(function(x) { return x.in_attesa; });
  if (aperta) {
    toast('C\'è già la variante n. ' + aperta.revisione + ' in corso: prima va firmata o rifiutata', 'err');
    if (['commerciale', 'titolare'].includes(ROLE) && canAccessPage('preventivo-detail')) openPreventivoDetail(aperta.id);
    return;
  }
  const crea = !!d.puo_creare;
  VARIANTI.apertura = { commessaId: commessaId, crea: crea, differenzaId: opz.differenzaId || null };
  const prossima = Math.max(Number(d.preventivo_revisione) || 0, ...(d.varianti || []).map(function(x) { return Number(x.revisione) || 0; })) + 1;
  const versione = Number(d.versione) || 1;
  ge('mvar-sottotitolo').textContent = 'Commessa ' + (d.codice || '') + (d.preventivo_numero ? ' · preventivo accettato n. ' + d.preventivo_numero : '') + ' · oggi v' + versione;
  ge('mvar-spiega').innerHTML = crea
    ? 'Nasce la <b>revisione R' + prossima + '</b> dello stesso preventivo, in bozza, con le stesse voci: cambia o aggiungi le voci, rifai il PDF e mandala al rappresentante, che la fa <b>firmare al cliente</b> (PDF firmato in «Accettato dal cliente»).<br>' +
      'Fino alla firma il cantiere lavora sulla <b>v' + versione + '</b> e vede «Variante n. ' + prossima + ': NON eseguire». Firmata: stessa commessa, importo della revisione, <b>v' + (versione + 1) + '</b>.'
    : 'Acquisti riceve l\'avviso e prepara la <b>nuova revisione del preventivo</b>; il rappresentante la fa <b>firmare al cliente</b>.<br>Fino alla firma <b>NON eseguire</b> i lavori della variante.';
  ge('mvar-motivo').value = opz.motivo || '';
  ge('mvar-avviso').innerHTML = '';
  ge('mvar-conferma').textContent = crea ? '🔁 Crea la revisione R' + prossima : '🔁 Chiedi ad Acquisti';
  ge('mvar-conferma').disabled = false;
  openM('m-variante');
  setTimeout(function() { ge('mvar-motivo')?.focus(); }, 50);
}

async function confermaVariante() {
  const a = VARIANTI.apertura;
  if (!a) return;
  const motivo = v('mvar-motivo').trim();
  if (!motivo) {
    ge('mvar-avviso').innerHTML = '<div class="al2 w" style="margin:6px 0">⚠️ Non hai scritto cosa cambia: chi prepara il prezzo e il cliente non sapranno perché.</div>';
    if (!confirm('Non hai scritto cosa cambia e perché.\n\nContinuare lo stesso?')) return;
  }
  ge('mvar-conferma').disabled = true;
  const r = a.crea
    ? await db.rpc('nuova_variante_preventivo', { p_commessa_id: a.commessaId, p_motivo: motivo || null, p_differenza_id: a.differenzaId })
    : await db.rpc('chiedi_variante_preventivo', { p_commessa_id: a.commessaId, p_motivo: motivo || null, p_differenza_id: a.differenzaId });
  ge('mvar-conferma').disabled = false;
  if (r.error) { toast((a.crea ? 'Variante non creata: ' : 'Richiesta non inviata: ') + r.error.message, 'err'); return; }
  closeM('m-variante');
  VARIANTI.apertura = null;
  VARIANTI.dati = null;
  if (a.crea) {
    toast('Variante creata in bozza: prepara le voci e mandala al rappresentante ✓', 'ok');
    if (canAccessPage('preventivo-detail') && r.data) { await openPreventivoDetail(r.data); return; }
  } else {
    toast('Variante chiesta ad Acquisti ✓: non eseguire i lavori nuovi prima della firma', 'ok');
  }
  if (typeof commessaApertaId !== 'undefined' && commessaApertaId === a.commessaId && typeof caricaSchedaCommessa === 'function') await caricaSchedaCommessa(a.commessaId);
}

// ── Differenze dal cantiere (js/127): «🔁 Variante» sulle differenze di tipo variante ──
function differenzaDiTipoVariante(d) {
  return d && !['eseguita', 'annullata'].includes(d.stato) &&
    (d.decisione === 'variante_cliente' || (d.tipo === 'extra' && d.stato === 'da_decidere'));
}

if (typeof htmlDifferenza === 'function') {
  const htmlDifferenzaSenzaVarianti = htmlDifferenza;
  // eslint-disable-next-line no-global-assign
  htmlDifferenza = function(d) {
    const html = htmlDifferenzaSenzaVarianti.apply(this, arguments);
    try {
      if (VARIANTI.attivo !== true || !differenzaDiTipoVariante(d) || !puoAprireVariante()) return html;
      const fine = '</div></div>';
      if (html.slice(-fine.length) !== fine) return html;
      const bottone = '<button type="button" class="btn sm" data-id="' + esc(d.id) + '" data-commessa="' + esc(d.commessa_id) + '" onclick="apriVarianteDaDifferenza(this)">🔁 ' +
        (RUOLI_VARIANTI_CREANO.includes(ROLE) ? 'Variante: revisione del preventivo' : 'Chiedi la variante ad Acquisti') + '</button>';
      return html.slice(0, -fine.length) + bottone + fine;
    } catch (e) { return html; }
  };
}

function apriVarianteDaDifferenza(el) {
  const d = typeof trovaDifferenza === 'function' ? trovaDifferenza(el.dataset.id) : null;
  const dett = d && typeof testoDifferenza === 'function' ? testoDifferenza(d) : '';
  const motivo = d ? ('Differenza dal cantiere n. ' + d.numero + (d.posizione_codice ? ' (' + d.posizione_codice + ')' : '') + ': ' +
    [dett, d.motivo].filter(Boolean).join(' · ')).slice(0, 1000) : '';
  if (ge('m-differenze-da-decidere')) closeM('m-differenze-da-decidere');
  return apriVarianteCommessa(el.dataset.commessa, { motivo: motivo, differenzaId: el.dataset.id });
}

// ── Scheda del preventivo: riquadro della variante ───────────────────────
if (typeof openPreventivoDetail === 'function') {
  const openPreventivoDetailSenzaVarianti = openPreventivoDetail;
  // eslint-disable-next-line no-global-assign
  openPreventivoDetail = async function(preventivoId) {
    const esito = await openPreventivoDetailSenzaVarianti.apply(this, arguments);
    try {
      const vecchio = ge('pvd-variante');
      if (vecchio) vecchio.remove();
      if (!(await verificaVariantiDisponibili())) return esito;
      const { data: p } = await db.from('preventivi').select('id, revisione, stato, variante_commessa_id, variante_motivo, sostituito_da').eq('id', preventivoId).maybeSingle();
      if (p && p.sostituito_da) await segnaSuperatoDaVariante(p);
      if (!p || !p.variante_commessa_id) return esito;
      let d = null;
      const r = await db.rpc('varianti_commessa', { p_commessa_id: p.variante_commessa_id });
      if (!r.error) d = r.data;
      const x = d ? (d.varianti || []).find(function(y) { return y.id === p.id; }) : null;
      const attesa = !['accettato', 'rifiutato', 'scaduto'].includes(p.stato);
      const html = '<div id="pvd-variante" class="al2 ' + (attesa ? 'w' : 'i') + '" style="margin:0 0 8px">🔁 <b>Variante n. ' + esc(String(p.revisione)) + '</b>' +
        (d ? ' della commessa ' + esc(d.codice || '') : '') + (p.variante_motivo ? ': ' + esc(p.variante_motivo) : '') +
        (x && x.differenza !== null && x.differenza !== undefined ? '<div style="font-size:12px;margin-top:2px">' + esc(differenzaVarianteTesto(x)) + '</div>' : '') +
        (attesa ? '<div style="font-size:12px;margin-top:2px">Si firma come ogni preventivo: PDF firmato dal cliente in «Accettato dal cliente». Firmata, la commessa resta la stessa e passa a questa revisione (importo e versione).</div>' : '') +
        (d && canAccessPage('commessa-detail') ? ' <button class="btn sm" data-commessa="' + esc(p.variante_commessa_id) + '" onclick="openCommessaDetail(this.dataset.commessa)">📁 Commessa</button>' : '') +
        '</div>';
      const dove = ge('pvd-revisione') || ge('pvd-scheda-oggetto');
      if (dove) dove.insertAdjacentHTML('beforebegin', html);
    } catch (e) { console.warn('Variante del preventivo:', e); }
    return esito;
  };
}

// ── Preventivo superato da una variante firmata ──────────────────────────
// La commessa è passata alla revisione: sulla scheda del preventivo di prima
// «Superato dalla variante n. N: commessa …» al posto di «l'esito si registra
// sulla revisione» (js/88) e di «Nessuna commessa collegata» (js/18i).
async function variantiCheSuperano(preventivi) {
  const con = (preventivi || []).filter(function(p) { return p && p.sostituito_da; });
  if (!con.length || !(await verificaVariantiDisponibili())) return {};
  const { data: succ, error } = await db.from('preventivi').select('id, numero, revisione, variante_commessa_id')
    .in('id', con.map(function(p) { return p.sostituito_da; })).not('variante_commessa_id', 'is', null);
  if (error || !succ || !succ.length) return {};
  const { data: comm } = await db.from('commesse').select('id, codice, stato')
    .in('id', succ.map(function(x) { return x.variante_commessa_id; }));
  const mappa = {};
  con.forEach(function(p) {
    const x = succ.find(function(y) { return y.id === p.sostituito_da; });
    if (!x) return;
    mappa[p.id] = { id: x.id, numero: x.numero, revisione: x.revisione,
      commessa: (comm || []).find(function(c) { return c.id === x.variante_commessa_id; }) || null };
  });
  return mappa;
}

function htmlSuperatoDaVariante(v) {
  return '🔁 <b>Superato dalla variante n. ' + esc(String(v.revisione)) + '</b> (preventivo n. ' + esc(String(v.numero)) + ')' +
    (v.commessa ? ': commessa ' + esc(v.commessa.codice || '') + ' ora su questa revisione' : '') +
    '. Questo preventivo resta com\'è (versione firmata prima della variante).' +
    ' <button class="btn sm" data-id="' + esc(v.id) + '" onclick="openPreventivoDetail(this.dataset.id)">Apri la variante</button>' +
    (v.commessa && canAccessPage('commessa-detail') ? ' <button class="btn sm" data-commessa="' + esc(v.commessa.id) + '" onclick="openCommessaDetail(this.dataset.commessa)">📁 Commessa</button>' : '');
}

async function segnaSuperatoDaVariante(p) {
  const v = (await variantiCheSuperano([p]))[p.id];
  if (!v) return;
  const riquadro = ge('pvd-revisione');
  const primo = riquadro ? riquadro.querySelector('.al2') : null;
  if (primo && /Sostituito dalla revisione/.test(primo.innerText)) primo.innerHTML = htmlSuperatoDaVariante(v);
}

if (typeof aggiungiCommessaAiPreventivi === 'function') {
  const aggiungiCommessaAiPreventiviSenzaVarianti = aggiungiCommessaAiPreventivi;
  // eslint-disable-next-line no-global-assign
  aggiungiCommessaAiPreventivi = async function(preventivi) {
    const esito = await aggiungiCommessaAiPreventiviSenzaVarianti.apply(this, arguments);
    try {
      const senza = (preventivi || []).filter(function(p) { return p && p.stato === 'accettato' && ('_commessa' in p) && !p._commessa && !p._lavoroExtra; });
      if (senza.length) {
        let conSostituto = senza.filter(function(p) { return 'sostituito_da' in p; });
        const daLeggere = senza.filter(function(p) { return !('sostituito_da' in p); });
        if (daLeggere.length && (await verificaVariantiDisponibili())) {
          const { data } = await db.from('preventivi').select('id, sostituito_da').in('id', daLeggere.map(function(p) { return p.id; })).not('sostituito_da', 'is', null);
          (data || []).forEach(function(r) { conSostituto.push({ id: r.id, sostituito_da: r.sostituito_da }); });
        }
        const mappa = await variantiCheSuperano(conSostituto);
        senza.forEach(function(p) { if (mappa[p.id]) p._superatoDaVariante = mappa[p.id]; });
      }
    } catch (e) { console.warn('Preventivi superati da una variante:', e); }
    return esito;
  };
}

if (typeof htmlCommessaPreventivo === 'function') {
  const htmlCommessaPreventivoSenzaVarianti = htmlCommessaPreventivo;
  // eslint-disable-next-line no-global-assign
  htmlCommessaPreventivo = function(preventivo) {
    if (preventivo && preventivo._superatoDaVariante && !preventivo._commessa) {
      return '<div class="al2 i" style="margin-top:8px">' + htmlSuperatoDaVariante(preventivo._superatoDaVariante) + '</div>';
    }
    return htmlCommessaPreventivoSenzaVarianti.apply(this, arguments);
  };
}
