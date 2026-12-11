// ════════════════════════════════════════════════════════════════════
// 162 — F16.23 Voce fuori modello (database: sql/322, con sql/316)
// ════════════════════════════════════════════════════════════════════
// (Il piano diceva sql/108 e i file js/18 e js/46: numeri cambiati, piano
// F16 del 03/12; il primo js libero era 162. Le righe di «Cosa tocca a me»
// sono fonti di js/46 registrate da qui, come fa js/161.)
// Nei preventivi fatti con il modello (voci con origine 'modello', js/160)
// una voce aggiunta a mano è una voce «fuori modello» (origine
// 'fuori_modello', già prevista da sql/316). Il piano chiedeva motivo
// obbligatorio e approvazione che blocca l'invio: con i vincoli di Erika
// (piano F16 del 03/12) è SOLO un'indicazione, mai un blocco, nessun campo
// obbligatorio, nessun passaggio in più per Acquisti.
// - Editor delle voci (Acquisti e titolare): la voce nuova in un preventivo
//   con voci del modello nasce già «Fuori modello (aggiunta)» (si cambia da
//   «🧩 Gruppo, posizione, componente»); sulla voce una riga gialla con il
//   motivo FACOLTATIVO; in testa «🧩 N voci fuori modello da vedere».
//   Il titolare può segnarla vista anche da qui (✅ Vista, va bene).
// - PDF e invii: se ci sono voci fuori modello non ancora viste, una riga
//   nell'avviso che c'è già (voci obbligatorie e noli, js/157-158: un solo
//   messaggio «OK = vado avanti»); se quell'avviso non compare, un solo
//   avviso con le voci. Nessun messaggio se sono tutte viste.
// - «Cosa tocca a me» (js/46) e pagina Decisioni (js/60, che ne legge le
//   fonti): «Voci fuori modello da vedere» all'ingegnere (parte tecnica) e
//   al titolare (prezzo); al titolare anche «Voci fuori modello ripetute:
//   aggiornare il modello?» quando la stessa voce, non ancora vista, è in 2
//   o più preventivi. Finestra m-voci-fuori-modello: ✅ Vista, va bene /
//   ↩ Togli la vista, 🧮 Modelli di preventivo.
// Senza sql/322: nessuna riga, nessun avviso, voci nuove come prima
// (manuale_senza_modello); al più una richiesta per sapere che il file non
// c'è (404 di voci_fuori_modello_attiva, come js/157-161): titolare e
// ingegnere per «Cosa tocca a me», Acquisti solo se apre un preventivo vuoto
// e poi ha voci del modello, o se invia senza aver aperto l'editor (con voci
// già lette la colonna si vede da loro, select *).
// Agganci (avvolte qui): caricaStrutturaPreventivo, disegnaVociPreventivo,
// scriviCampoStrutturaVoce, datiStrutturaVocePreventivo,
// fotografiaStrutturaVoce (js/156), renderCostiPreventivo (js/18e),
// avvisoVociObbligatoriePrimaInvio (js/157-158, dopo js/161).
// ════════════════════════════════════════════════════════════════════

const RUOLI_FUORI_MODELLO_EDITOR = ['commerciale', 'titolare'];
const RUOLI_FUORI_MODELLO_VISTA = ['titolare', 'ingegnere'];
const FUORI_MODELLO_MOTIVO_MAX = 300;

const FUORI_MODELLO = {
  attiva: null,        // null = non si sa ancora (sql/322 eseguito?)
  elenco: null,        // righe di voci_fuori_modello() (titolare, ingegnere)
  letto: 0,
  inCorso: null,
  inVerifica: false,   // richiesta di voci_fuori_modello_attiva in corso
  memo: {}
};

// "Annulla" rimette anche il motivo (js/18c)
if (typeof CAMPI_EDITOR_VOCE_PREVENTIVO !== 'undefined' && CAMPI_EDITOR_VOCE_PREVENTIVO.indexOf('fuori_modello_motivo') < 0) {
  CAMPI_EDITOR_VOCE_PREVENTIVO.push('fuori_modello_motivo');
}

async function verificaVociFuoriModelloAttive() {
  if (FUORI_MODELLO.attiva !== null) return FUORI_MODELLO.attiva;
  if (typeof ROLE === 'undefined' || !(RUOLI_FUORI_MODELLO_EDITOR.includes(ROLE) || RUOLI_FUORI_MODELLO_VISTA.includes(ROLE))) return false;
  try {
    const { data, error } = await db.rpc('voci_fuori_modello_attiva');
    FUORI_MODELLO.attiva = !error && data === true;
  } catch (e) { FUORI_MODELLO.attiva = false; }
  return FUORI_MODELLO.attiva;
}

function fuoriModelloEditorAttivo() {
  return FUORI_MODELLO.attiva === true && typeof ROLE !== 'undefined' && RUOLI_FUORI_MODELLO_EDITOR.includes(ROLE) &&
    typeof vociStrutturateAttive === 'function' && vociStrutturateAttive();
}

function testoMotivoFuoriModello(t) {
  return String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, FUORI_MODELLO_MOTIVO_MAX);
}

function voceFuoriModelloDaVedere(v) {
  return !!v && v.origine === 'fuori_modello' && !v.approvata_il;
}

// Preventivo «fatto con il modello»: almeno una voce generata dal modello
function preventivoConVociModello() {
  return (vociPreventivoDati || []).some(function(v) { return v.origine === 'modello'; });
}

// Voce nuova scritta a mano in un preventivo con il modello: fuori modello
// (una volta sola: se Acquisti cambia l'origine, resta la sua scelta). I
// noli hanno la loro domanda (js/158): restano come prima.
function proponiFuoriModelloVociNuove() {
  if (!fuoriModelloEditorAttivo() || !preventivoConVociModello()) return;
  vociPreventivoDati.forEach(function(v) {
    if (v.id || v.origine || v._fuoriModelloProposta || v.categoria === 'nolo') return;
    v._fuoriModelloProposta = true;
    v.origine = 'fuori_modello';
  });
}

// ── Editor: riga sulla voce e riquadro in testa ─────────────────────────
function htmlRigaFuoriModelloVoce(voce, indice) {
  if (!fuoriModelloEditorAttivo() || !voce || voce.origine !== 'fuori_modello') return '';
  const bloccate = typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate;
  const vista = !!voce.approvata_il;
  const testa = vista
    ? '✅ <b>Voce fuori modello vista</b>' + (voce.approvata_da_nome ? ' da ' + esc(voce.approvata_da_nome) : '') +
      ' il ' + esc(fd(String(voce.approvata_il).slice(0, 10))) + '.'
    : '🧩 <b>Voce fuori modello</b>: non è nel modello di preventivo. La vede l\'ingegnere o il titolare; non blocca nulla.';
  const bottone = ROLE === 'titolare' && voce.id && !bloccate
    ? '<button type="button" class="btn sm" style="margin-top:6px" data-id="' + esc(voce.id) + '" onclick="vistaVoceFuoriModelloEditor(this.dataset.id, ' + (vista ? 'false' : 'true') + ')">' +
      (vista ? '↩ Togli la vista' : '✅ Vista, va bene') + '</button>' : '';
  return '<div class="al2 ' + (vista ? 'i' : 'w') + ' pvv-fuori-modello" id="pvv-fm-' + indice + '" style="margin:0 0 10px">' + testa +
    '<input type="text" class="pvv-fm-motivo" maxlength="' + FUORI_MODELLO_MOTIVO_MAX + '" autocomplete="off" style="margin-top:6px;width:100%"' +
    ' placeholder="Perché? (facoltativo, es. richiesta del cliente)" value="' + esc(voce.fuori_modello_motivo || '') + '"' +
    (bloccate ? ' disabled' : '') + ' onchange="scriviMotivoFuoriModello(' + indice + ', this.value)">' + bottone + '</div>';
}

function htmlTestaFuoriModello() {
  if (!fuoriModelloEditorAttivo()) return '';
  const da = vociPreventivoDati.filter(voceFuoriModelloDaVedere).length;
  if (!da) return '';
  return '<div id="pvv-fuori-modello-testa" class="al2 w" style="margin:8px 0">🧩 <b>' + da +
    (da === 1 ? ' voce fuori modello' : ' voci fuori modello') + ' da vedere</b> (ingegnere o titolare). ' +
    'Non bloccano: prima del PDF e dell\'invio compare solo un avviso. Il motivo, se vuoi, lo scrivi sulla voce.</div>';
}

function mostraFuoriModelloEditor() {
  const box = ge('pvd-costi-content');
  if (!box) return;
  box.querySelectorAll('.pvv-fuori-modello, #pvv-fuori-modello-testa').forEach(function(el) { el.remove(); });
  if (!fuoriModelloEditorAttivo()) return;
  vociPreventivoDati.forEach(function(voce, i) {
    const html = htmlRigaFuoriModelloVoce(voce, i);
    const card = html && ge('pvv-voce-' + i);
    if (!card) return;
    const det = card.querySelector('.pvv-struttura');
    if (det) det.insertAdjacentHTML('beforebegin', html);
    else card.insertAdjacentHTML('beforeend', html);
  });
  const testa = htmlTestaFuoriModello();
  if (!testa) return;
  const dopo = ge('pvv-senza-modello') || box.querySelector('.pvv-avvisi-modifiche');
  if (dopo) dopo.insertAdjacentHTML('afterend', testa);
}

function scriviMotivoFuoriModello(indice, valore) {
  const voce = vociPreventivoDati[indice];
  if (!voce || !fuoriModelloEditorAttivo()) return;
  if (typeof strutturaModificabile === 'function' && !strutturaModificabile()) return;
  if (typeof registraStatoUndoPreventivo === 'function') registraStatoUndoPreventivo('motivo-fm-' + indice);
  voce.fuori_modello_motivo = testoMotivoFuoriModello(valore) || null;
  if (typeof aggiornaAvvisiModificheVociPreventivo === 'function') aggiornaAvvisiModificheVociPreventivo();
}

// ── Vista (titolare dall'editor, titolare e ingegnere dalla finestra) ───
async function segnaVistaVoceFuoriModello(voceId, vista) {
  if (!RUOLI_FUORI_MODELLO_VISTA.includes(ROLE) || !(await verificaVociFuoriModelloAttive())) return null;
  const { data, error } = await db.rpc('voce_fuori_modello_vista', { p_voce_id: voceId, p_vista: vista !== false });
  if (error) { toast('Errore: ' + error.message, 'err'); return null; }
  const riga = (data || [])[0] || { approvata_da_nome: null, approvata_il: null };
  FUORI_MODELLO.letto = 0;
  FUORI_MODELLO.memo = {};
  toast(vista !== false ? 'Voce fuori modello segnata vista' : 'Vista tolta: la voce torna da vedere', 'ok');
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
  return riga;
}

async function vistaVoceFuoriModelloEditor(voceId, vista) {
  if (ROLE !== 'titolare') return;
  const riga = await segnaVistaVoceFuoriModello(voceId, vista);
  if (!riga) return;
  const voce = vociPreventivoDati.find(function(v) { return v.id === voceId; });
  if (voce) { voce.approvata_il = riga.approvata_il; voce.approvata_da_nome = riga.approvata_da_nome; }
  mostraFuoriModelloEditor();
}

// ── PDF e invii: riga nell'avviso che c'è già ───────────────────────────
async function vociFuoriModelloDaVederePreventivo(preventivoId) {
  if (!preventivoId || typeof ROLE === 'undefined' || !RUOLI_FUORI_MODELLO_EDITOR.includes(ROLE)) return [];
  if (!(await verificaVociFuoriModelloAttive())) return [];
  try {
    const { data, error } = await db.from('preventivi_voci').select('id, descrizione')
      .eq('preventivo_id', preventivoId).eq('origine', 'fuori_modello').is('approvata_il', null).order('ordinamento');
    return error ? [] : (data || []);
  } catch (e) { return []; }
}

function testoAvvisoFuoriModello(voci) {
  return '🧩 Voci fuori modello non ancora viste dall\'ingegnere o dal titolare:\n' + voci.slice(0, 8).map(function(v) {
    return '• ' + String(v.descrizione || 'voce').slice(0, 80);
  }).join('\n') + (voci.length > 8 ? '\n• … e altre ' + (voci.length - 8) : '');
}

(function agganciaAvvisoFuoriModello() {
  if (typeof avvisoVociObbligatoriePrimaInvio !== 'function') return;
  const avvisoSenzaFuoriModello = avvisoVociObbligatoriePrimaInvio;
  // eslint-disable-next-line no-global-assign
  avvisoVociObbligatoriePrimaInvio = async function(preventivoId, azione) {
    const voci = await vociFuoriModelloDaVederePreventivo(preventivoId);
    if (!voci.length) return avvisoSenzaFuoriModello.apply(this, arguments);
    const memo = preventivoId + '|' + (azione || 'invio') + '|' + voci.map(function(v) { return v.id; }).join(',');
    const giaDetto = FUORI_MODELLO.memo[memo] && Date.now() - FUORI_MODELLO.memo[memo] < 60 * 1000;
    const testo = testoAvvisoFuoriModello(voci);
    // Un solo messaggio: le voci fuori modello entrano nell'avviso delle
    // voci obbligatorie e dei noli, se compare.
    let chiesto = false;
    const confermaOriginale = window.confirm;
    window.confirm = function(msg) {
      window.confirm = confermaOriginale;
      chiesto = true;
      const s = String(msg || '');
      const i = s.indexOf('\n\nNon è un blocco');
      return confermaOriginale.call(window, i >= 0 ? s.slice(0, i) + '\n\n' + testo + s.slice(i) : s + '\n\n' + testo);
    };
    let ok;
    try { ok = await avvisoSenzaFuoriModello.apply(this, arguments); }
    finally { if (!chiesto) window.confirm = confermaOriginale; }
    if (!ok) return false;
    if (chiesto) { FUORI_MODELLO.memo[memo] = Date.now(); return true; }
    if (giaDetto) return true;
    const riga = typeof rigaAvvisoSenzaModello === 'function' ? await rigaAvvisoSenzaModello(preventivoId) : '';
    const conferma = confirm((riga ? riga + '\n\n' : '') + '⚠️ Avviso: ' + testo.replace(/^🧩 /, '') +
      '\n\nNon è un blocco: OK = ' + (azione === 'pdf' ? 'genero il PDF' : 'invio') + ' lo stesso, Annulla = torno al preventivo (il motivo, se vuoi, si scrive sulla voce).');
    if (conferma) FUORI_MODELLO.memo[memo] = Date.now();
    return conferma;
  };
})();

// ── Elenco per titolare e ingegnere (RPC di sql/322) ────────────────────
async function leggiVociFuoriModello(forza) {
  if (typeof ROLE === 'undefined' || !RUOLI_FUORI_MODELLO_VISTA.includes(ROLE)) return null;
  if (!(await verificaVociFuoriModelloAttive())) return null;
  if (!forza && FUORI_MODELLO.elenco && Date.now() - FUORI_MODELLO.letto < 60 * 1000) return FUORI_MODELLO.elenco;
  if (FUORI_MODELLO.inCorso) return FUORI_MODELLO.inCorso;
  FUORI_MODELLO.inCorso = (async function() {
    try {
      const { data, error } = await db.rpc('voci_fuori_modello');
      if (error) { console.warn('Voci fuori modello:', error.message); return FUORI_MODELLO.elenco; }
      FUORI_MODELLO.elenco = data || [];
      FUORI_MODELLO.letto = Date.now();
      return FUORI_MODELLO.elenco;
    } catch (e) {
      return FUORI_MODELLO.elenco;
    } finally {
      FUORI_MODELLO.inCorso = null;
    }
  })();
  return FUORI_MODELLO.inCorso;
}

function chiaveVoceFuoriModello(v) {
  return String(v.descrizione || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

// Stessa voce (descrizione) fuori modello, non vista, in 2 o più preventivi
function vociFuoriModelloRipetute(elenco) {
  const gruppi = {};
  (elenco || []).forEach(function(v) {
    if (v.approvata_il || !(Number(v.uguali) >= 2)) return;
    const k = chiaveVoceFuoriModello(v);
    if (!k) return;
    if (!gruppi[k]) gruppi[k] = { descrizione: v.descrizione, preventivi: {} };
    gruppi[k].preventivi[v.preventivo_id] = v.numero;
  });
  return Object.keys(gruppi).map(function(k) {
    const g = gruppi[k];
    return { descrizione: g.descrizione, numeri: Object.keys(g.preventivi).map(function(id) { return g.preventivi[id]; }) };
  }).filter(function(g) { return g.numeri.length >= 2; })
    .sort(function(a, b) { return b.numeri.length - a.numeri.length || String(a.descrizione).localeCompare(String(b.descrizione)); });
}

function numeroPreventivoFuoriModello(v) {
  return 'n. ' + (v.numero == null ? '—' : v.numero) + (Number(v.revisione) > 0 ? ' rev. ' + v.revisione : '');
}

// ── Finestra «🧩 Voci fuori modello» ────────────────────────────────────
function preparaFinestraFuoriModello() {
  if (ge('m-voci-fuori-modello')) return;
  document.body.insertAdjacentHTML('beforeend',
    '<div class="mbg" id="m-voci-fuori-modello"><div class="modal" style="max-width:720px">' +
      '<button class="x" onclick="closeM(\'m-voci-fuori-modello\')">×</button>' +
      '<h3>🧩 Voci fuori modello</h3>' +
      '<div style="font-size:13px;color:var(--m);margin-bottom:10px">Voci aggiunte a mano nei preventivi fatti con il modello. ' +
        'Non bloccano nulla: «Vista» dice ad Acquisti che le hai controllate (ingegnere: parte tecnica; titolare: prezzo).</div>' +
      '<div id="mfm-elenco"><div class="load">Caricamento...</div></div>' +
      '<div class="ma"><button class="btn" type="button" onclick="closeM(\'m-voci-fuori-modello\')">Chiudi</button></div>' +
    '</div></div>');
  const m = ge('m-voci-fuori-modello');
  m.addEventListener('click', function(e) { if (e.target === m) m.classList.remove('on'); });
}

async function apriVociFuoriModello() {
  if (!RUOLI_FUORI_MODELLO_VISTA.includes(ROLE)) return;
  if (!(await verificaVociFuoriModelloAttive())) { toast('Le voci fuori modello non sono ancora attive', 'err'); return; }
  preparaFinestraFuoriModello();
  ge('mfm-elenco').innerHTML = '<div class="load">Caricamento...</div>';
  openM('m-voci-fuori-modello');
  await leggiVociFuoriModello(true);
  disegnaVociFuoriModello();
}

function htmlRigaVoceFuoriModello(v) {
  const vista = !!v.approvata_il;
  const qta = v.quantita == null ? '' : (typeof numeroQuantitaTesto === 'function' ? numeroQuantitaTesto(v.quantita) : String(v.quantita)) + ' ' + (v.unita_misura || '');
  const prezzo = ROLE === 'titolare' && v.prezzo_unitario != null
    ? ' · prezzo ' + esc(euro(v.prezzo_unitario)) + (v.costo_unitario != null ? ' (costo ' + esc(euro(v.costo_unitario)) + ')' : '') : '';
  const apri = ROLE === 'titolare' && typeof openPreventivoDetail === 'function'
    ? '<button class="btn sm" type="button" data-id="' + esc(v.preventivo_id) + '" onclick="closeM(\'m-voci-fuori-modello\'); openPreventivoDetail(this.dataset.id)">📄 Apri il preventivo</button>' : '';
  return '<div class="mfm-riga" data-id="' + esc(v.voce_id) + '" style="padding:8px 0;border-bottom:1px solid var(--bo)">' +
    '<div style="font-weight:600;overflow-wrap:anywhere">' + esc(v.descrizione || 'Voce senza descrizione') +
      (!vista && Number(v.uguali) >= 2 ? ' <span class="bx bwarn">in ' + esc(String(v.uguali)) + ' preventivi</span>' : '') + '</div>' +
    '<div style="font-size:12px;color:var(--m)">Preventivo ' + esc(numeroPreventivoFuoriModello(v)) +
      (v.cliente ? ' · ' + esc(v.cliente) : '') + (v.preparato_da ? ' · preparato da ' + esc(v.preparato_da) : '') +
      (v.gruppo ? ' · 📂 ' + esc(v.gruppo) : '') + (qta ? ' · ' + esc(qta.trim()) : '') + prezzo + '</div>' +
    '<div style="font-size:12px;margin-top:2px">' + (v.motivo ? 'Motivo: ' + esc(v.motivo) : '<span style="color:var(--m)">Motivo non scritto</span>') + '</div>' +
    (vista ? '<div style="font-size:12px;margin-top:2px">✅ Vista' + (v.approvata_da_nome ? ' da ' + esc(v.approvata_da_nome) : '') + ' il ' + esc(fd(String(v.approvata_il).slice(0, 10))) + '</div>' : '') +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
      '<button class="btn sm' + (vista ? '' : ' p') + '" type="button" data-id="' + esc(v.voce_id) + '" onclick="vistaVoceFuoriModelloFinestra(this.dataset.id, ' + (vista ? 'false' : 'true') + ')">' +
        (vista ? '↩ Togli la vista' : '✅ Vista, va bene') + '</button>' + apri +
    '</div></div>';
}

function disegnaVociFuoriModello() {
  const box = ge('mfm-elenco');
  if (!box) return;
  const elenco = FUORI_MODELLO.elenco || [];
  const daVedere = elenco.filter(function(v) { return !v.approvata_il; });
  const viste = elenco.filter(function(v) { return !!v.approvata_il; });
  const ripetute = vociFuoriModelloRipetute(elenco);
  const lista = function(righe) { return typeof listaCorta === 'function' ? listaCorta(righe, 5) : righe.join(''); };
  let html = '';
  if (ripetute.length) {
    html += '<div class="al2 w" id="mfm-ripetute" style="margin-bottom:10px">⚠️ <b>Voci ripetute: aggiornare il modello?</b> ' +
      'La stessa voce è stata aggiunta fuori modello in più preventivi:<ul style="margin:6px 0 6px 18px">' +
      ripetute.slice(0, 10).map(function(g) {
        return '<li>«' + esc(g.descrizione) + '» in ' + g.numeri.length + ' preventivi (n. ' + esc(g.numeri.join(', ')) + ')</li>';
      }).join('') + '</ul>' +
      (typeof apriModelliPreventivo === 'function'
        ? '<button class="btn sm" type="button" onclick="closeM(\'m-voci-fuori-modello\'); apriModelliPreventivo()">🧮 Modelli di preventivo</button>' : '') +
      '</div>';
  }
  html += '<div style="font-weight:700;margin:4px 0">Da vedere (' + daVedere.length + ')</div>' +
    (daVedere.length ? lista(daVedere.map(htmlRigaVoceFuoriModello)) : '<div class="empty">Nessuna voce fuori modello da vedere 🎉</div>');
  if (viste.length) {
    html += '<details style="margin-top:10px"><summary>Viste negli ultimi 30 giorni (' + viste.length + ')</summary>' +
      viste.map(htmlRigaVoceFuoriModello).join('') + '</details>';
  }
  box.innerHTML = html;
}

async function vistaVoceFuoriModelloFinestra(voceId, vista) {
  const elenco = FUORI_MODELLO.elenco || [];
  const voce = elenco.find(function(v) { return v.voce_id === voceId; });
  const riga = await segnaVistaVoceFuoriModello(voceId, vista);
  if (!riga) return;
  if (vista !== false && voce && Number(voce.uguali) >= 2) {
    toast('Vista. Questa voce è fuori modello in ' + voce.uguali + ' preventivi: valuta di aggiungerla al modello', 'ok');
  }
  await leggiVociFuoriModello(true);
  disegnaVociFuoriModello();
}

// ── «Cosa tocca a me» (js/46) e pagina Decisioni (js/60) ───────────────
function notaVociFuoriModello(voci) {
  const nomi = voci.slice(0, 3).map(function(v) {
    return String(v.descrizione || 'voce').slice(0, 40) + ' (prev. ' + numeroPreventivoFuoriModello(v) + ')';
  });
  return nomi.join(', ') + (voci.length > 3 ? ' e altre ' + (voci.length - 3) : '');
}

if (typeof registraFonteToccaAMe === 'function') {
  const leggiPerGiro = function(giro) {
    return giro && giro.memo ? giro.memo('voci-fuori-modello', function() { return leggiVociFuoriModello(false); }) : leggiVociFuoriModello(false);
  };
  registraFonteToccaAMe({
    id: 'voci-fuori-modello', ruoli: ['ingegnere', 'titolare'], icona: '🧩', priorita: 40,
    titolo: 'Voci fuori modello da vedere (non bloccano i preventivi)',
    vai: apriVociFuoriModello,
    conta: async function(giro) {
      const elenco = await leggiPerGiro(giro);
      if (!elenco) return null;
      const da = elenco.filter(function(v) { return !v.approvata_il; });
      return { n: da.length, nota: da.length ? notaVociFuoriModello(da) : '' };
    }
  });
  registraFonteToccaAMe({
    id: 'modelli-da-aggiornare', ruoli: ['titolare'], icona: '🧮', priorita: 46,
    titolo: 'Voci fuori modello ripetute: aggiornare il modello?',
    vai: apriVociFuoriModello,
    conta: async function(giro) {
      const elenco = await leggiPerGiro(giro);
      if (!elenco) return null;
      const rip = vociFuoriModelloRipetute(elenco);
      return { n: rip.length, nota: rip.slice(0, 3).map(function(g) { return '«' + String(g.descrizione).slice(0, 40) + '» in ' + g.numeri.length + ' preventivi'; }).join(', ') };
    }
  });
}

// ── Agganci dell'editor ──────────────────────────────────────────────────
// Se le voci lette all'apertura ci sono, la colonna approvata_il si vede da
// loro (select *: nessuna richiesta in più). Se il preventivo era vuoto
// (es. bozza nuova, poi «🧮 Genera voci dal modello» → Applica), al primo
// disegno con voci del modello si chiede UNA volta all'RPC
// voci_fuori_modello_attiva (404 senza sql/322, come js/157-161); anche un
// invio senza aver aperto l'editor fa quella sola richiesta.
function verificaFuoriModelloDopoDisegno() {
  if (FUORI_MODELLO.attiva !== null || FUORI_MODELLO.inVerifica) return;
  if (typeof ROLE === 'undefined' || !RUOLI_FUORI_MODELLO_EDITOR.includes(ROLE)) return;
  if (typeof vociStrutturateAttive !== 'function' || !vociStrutturateAttive() || !preventivoConVociModello()) return;
  FUORI_MODELLO.inVerifica = true;
  verificaVociFuoriModelloAttive().then(function(ok) {
    FUORI_MODELLO.inVerifica = false;
    if (!ok) return;
    proponiFuoriModelloVociNuove();
    mostraFuoriModelloEditor();
  }).catch(function(e) { FUORI_MODELLO.inVerifica = false; console.warn('Voci fuori modello:', e); });
}

// Voci non ancora salvate (copia di una soluzione, js/150, o rimesse da
// «Annulla»): la vista è della voce salvata, la copia nasce senza.
function togliVistaVociNonSalvate() {
  const elenchi = [vociPreventivoDati || []];
  if (typeof vociAltreSoluzioniPreventivo !== 'undefined' && Array.isArray(vociAltreSoluzioniPreventivo)) elenchi.push(vociAltreSoluzioniPreventivo);
  elenchi.forEach(function(elenco) {
    elenco.forEach(function(v) {
      if (!v || v.id) return;
      if (v.approvata_il || v.approvata_da || v.approvata_da_nome) { v.approvata_il = null; v.approvata_da = null; v.approvata_da_nome = null; }
    });
  });
}

if (typeof caricaStrutturaPreventivo === 'function') {
  const caricaStrutturaSenzaFuoriModello = caricaStrutturaPreventivo;
  // eslint-disable-next-line no-global-assign
  caricaStrutturaPreventivo = async function(voci) {
    const risultato = await caricaStrutturaSenzaFuoriModello.apply(this, arguments);
    try {
      const riga = (voci || [])[0];
      if (riga && FUORI_MODELLO.attiva === null && typeof ROLE !== 'undefined' && RUOLI_FUORI_MODELLO_EDITOR.includes(ROLE)) {
        FUORI_MODELLO.attiva = Object.prototype.hasOwnProperty.call(riga, 'approvata_il');
      }
    } catch (e) { console.warn('Voci fuori modello:', e); }
    return risultato;
  };
}

if (typeof disegnaVociPreventivo === 'function') {
  const disegnaVociPreventivoSenzaFuoriModello = disegnaVociPreventivo;
  // eslint-disable-next-line no-global-assign
  disegnaVociPreventivo = function() {
    try { togliVistaVociNonSalvate(); proponiFuoriModelloVociNuove(); } catch (e) { console.warn('Voci fuori modello:', e); }
    const risultato = disegnaVociPreventivoSenzaFuoriModello.apply(this, arguments);
    try { mostraFuoriModelloEditor(); verificaFuoriModelloDopoDisegno(); } catch (e) { console.warn('Voci fuori modello:', e); }
    return risultato;
  };
}

// Il bollino «senza modello» (js/161) arriva dopo il disegno: la riga in
// testa va sotto di lui
if (typeof renderCostiPreventivo === 'function') {
  const renderCostiPreventivoSenzaFuoriModello = renderCostiPreventivo;
  // eslint-disable-next-line no-global-assign
  renderCostiPreventivo = async function() {
    const risultato = await renderCostiPreventivoSenzaFuoriModello.apply(this, arguments);
    try { if (fuoriModelloEditorAttivo()) mostraFuoriModelloEditor(); } catch (e) { console.warn('Voci fuori modello:', e); }
    return risultato;
  };
}

if (typeof scriviCampoStrutturaVoce === 'function') {
  const scriviCampoStrutturaSenzaFuoriModello = scriviCampoStrutturaVoce;
  // eslint-disable-next-line no-global-assign
  scriviCampoStrutturaVoce = function(indice, campo) {
    const risultato = scriviCampoStrutturaSenzaFuoriModello.apply(this, arguments);
    try { if (campo === 'origine' && fuoriModelloEditorAttivo()) mostraFuoriModelloEditor(); } catch (e) { console.warn('Voci fuori modello:', e); }
    return risultato;
  };
}

if (typeof datiStrutturaVocePreventivo === 'function') {
  const datiStrutturaSenzaFuoriModello = datiStrutturaVocePreventivo;
  // eslint-disable-next-line no-global-assign
  datiStrutturaVocePreventivo = function(voce) {
    const out = datiStrutturaSenzaFuoriModello.apply(this, arguments);
    if (fuoriModelloEditorAttivo() && out && Object.prototype.hasOwnProperty.call(out, 'origine')) {
      out.fuori_modello_motivo = testoMotivoFuoriModello(voce && voce.fuori_modello_motivo) || null;
    }
    return out;
  };
}

if (typeof fotografiaStrutturaVoce === 'function') {
  const fotografiaStrutturaSenzaFuoriModello = fotografiaStrutturaVoce;
  // eslint-disable-next-line no-global-assign
  fotografiaStrutturaVoce = function(voce) {
    const out = fotografiaStrutturaSenzaFuoriModello.apply(this, arguments);
    if (!fuoriModelloEditorAttivo()) return out;
    return out.concat([testoMotivoFuoriModello(voce && voce.fuori_modello_motivo)]);
  };
}
