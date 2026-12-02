// ── F20.12 Avanzamento calcolato e SAL proposto (sql/180) ───────────────
// Scelte di Erika del 02/12:
//   - Una fase del cronoprogramma (js/34) si può COLLEGARE a una lavorazione
//     della commessa: la sua % è posate / previste delle posizioni non tolte
//     di quella lavorazione (checklist di posa, js/125: il calcolo lo fa il
//     database) e non si scrive a mano. Le fasi non collegate restano a mano;
//     scollegando si torna alla % scritta prima (il database non la tocca).
//     Il collegamento si sceglie nella finestra «Fase del cronoprogramma»
//     (capo tecnico e titolare): il sito propone la lavorazione con il nome
//     più simile, non collega mai da solo. Una lavorazione senza punti di
//     checklist attivi non si collega e lo si dice.
//   - La % della commessa resta calcolaAvanzamentoFasi (js/34, ore previste):
//     applicaAvanzamentoPosa mette la % calcolata nelle fasi appena lette,
//     così scheda, pagina Commesse, ore del cantiere (js/35) e chiusura
//     (js/36) usano tutte lo stesso numero.
//   - «💶 SAL proposto» nel cronoprogramma: SOLO titolare (il totale lo
//     dà il database solo a lui). È un numero: non crea né cambia niente.
// Senza sql/180 (avanzamento_calcolato_attivo) tutto come prima.

const AVC = { attivo: null, lavorazioni: [], apertura: 0, sal: null };
const RUOLI_AVC = ['titolare', 'segreteria', 'commerciale', 'capo_tecnico', 'rappresentante'];

async function verificaAvanzamentoCalcolatoDisponibile() {
  if (AVC.attivo !== null) return AVC.attivo;
  if (typeof ROLE === 'undefined' || !ROLE) return false;   // prima dell'accesso non si decide
  if (!RUOLI_AVC.includes(ROLE)) { AVC.attivo = false; return false; }
  try {
    const { data, error } = await db.rpc('avanzamento_calcolato_attivo');
    if (!error) AVC.attivo = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883') AVC.attivo = false;   // sql/180 non c'è
    else { console.warn('Avanzamento calcolato:', error.message); return false; }   // errore passeggero: si riprova
  } catch (e) { return false; }
  return AVC.attivo;
}

// ── % calcolata nelle fasi lette (chiamata da js/34) ──────────────────
// f.percentuale e le date effettive diventano quelle calcolate; i valori
// scritti a mano restano in f.mano. Restituisce false se il calcolo non si è
// potuto leggere (le fasi restano con la % a mano: lo si dice).
async function applicaAvanzamentoPosa(fasi, commessaId) {
  if (!(fasi || []).length) return true;
  if (!(await verificaAvanzamentoCalcolatoDisponibile())) return AVC.attivo === false;   // null = controllo non riuscito
  const { data, error } = await db.rpc('avanzamento_posa_fasi', commessaId ? { p_commessa_id: commessaId } : {});
  if (error) { console.warn('Avanzamento calcolato:', error.message); return false; }
  const perFase = {};
  (data || []).forEach(function(d) { perFase[d.fase_id] = d; });
  fasi.forEach(function(f) {
    if (f.mano) Object.assign(f, f.mano);   // rilettura: si riparte dai valori a mano
    delete f.mano;
    delete f.posa;
    const d = perFase[f.id];
    if (!d) return;
    f.posa = d;
    if (d.percentuale === null || d.percentuale === undefined) return;   // niente da contare: resta a mano
    f.mano = { percentuale: f.percentuale, inizio_effettivo: f.inizio_effettivo || null, fine_effettiva: f.fine_effettiva || null };
    f.percentuale = Number(d.percentuale);
    f.inizio_effettivo = [f.mano.inizio_effettivo, d.inizio].filter(Boolean).sort()[0] || null;
    f.fine_effettiva = d.fine || null;
  });
  return true;
}

// La fase ha la % calcolata (collegata e con posizioni da contare)
function faseCalcolata(fase) {
  return !!(fase && fase.posa && fase.mano);
}

function testoPosateFase(d) {
  return 'posate ' + Number(d.posate) + ' su ' + Number(d.previste);
}

// Riga sotto il nome della fase (chiamata da js/34)
function htmlPosaFase(fase) {
  const d = fase && fase.posa;
  if (!d) return '';
  if (!faseCalcolata(fase)) {
    return '<div data-avc-fase style="font-size:12px;color:var(--a);margin-top:2px">🔗 ' + esc(d.lavorazione) + ': ' +
      (Number(d.posizioni) ? 'nessun punto di checklist di posa attivo' : 'nessuna posizione nella commessa') + ', la % è a mano.</div>';
  }
  return '<div data-avc-fase style="font-size:12px;color:var(--m);margin-top:2px">🔗 % calcolata dalle posizioni: ' + esc(d.lavorazione) + ', ' +
    esc(testoPosateFase(d)) + (Number(d.posizioni) > Number(d.previste) ? ' (' + (Number(d.posizioni) - Number(d.previste)) + ' senza checklist)' : '') + '</div>';
}

// «Segna Fine lavori» con tutte le fasi a mano al 100% e solo posizioni da
// posare: il calcolo non deve bloccarla (F20.9: si scrive il motivo).
function htmlFineLavoriPosizioni(s, modifica) {
  const c = s.commessa;
  if (c.stato !== 'in_corso' || !modifica || statiCommessaDisponibili !== true) return '';
  const aperte = s.fasi.filter(function(f) { return (Number(f.percentuale) || 0) < 100; });
  if (!aperte.length || !aperte.every(faseCalcolata)) return '';
  // due fasi sulla stessa lavorazione: le posizioni si contano una volta
  const perLavorazione = {};
  aperte.forEach(function(f) { perLavorazione[f.posa.lavorazione_id] = Number(f.posa.previste) - Number(f.posa.posate); });
  const restano = Object.keys(perLavorazione).reduce(function(t, k) { return t + perLavorazione[k]; }, 0);
  return '<div class="al2 i" data-avc-fine style="margin:0 0 8px">' + (restano === 1 ? 'Resta 1 posizione' : 'Restano ' + restano + ' posizioni') +
    ' da posare. Se il cantiere è finito lo stesso puoi segnare <b>Fine lavori</b> scrivendo il motivo.' +
    '<div style="margin-top:6px"><button class="btn sm" onclick="apriStatoCommessa(\'' + esc(c.id) + '\', \'' + esc(c.preventivo_id || '') + '\')">Segna Fine lavori</button></div></div>';
}

// ── Finestra della fase: collegamento alle posizioni ──────────────────
function paroleNomeLavorazione(testo) {
  const vuote = ['con', 'per', 'del', 'dei', 'della', 'delle', 'degli', 'posa', 'opera', 'fornitura', 'montaggio', 'installazione', 'impianti', 'impianto', 'lavori', 'piano'];
  return String(testo || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/)
    .filter(function(p) { return p.length > 2 && !vuote.includes(p); })
    .map(function(p) { return p.length > 4 ? p.slice(0, -1) : p; });   // singolare e plurale uguali
}

// La lavorazione (con checklist) con il nome più simile; null se nessuna somiglia.
function lavorazionePiuSimile(nomeFase, lavorazioni) {
  const parole = paroleNomeLavorazione(nomeFase);
  let migliore = null;
  let punti = 0;
  (lavorazioni || []).forEach(function(l) {
    if (!(Number(l.previste) > 0)) return;
    const sue = paroleNomeLavorazione(l.nome);
    const n = sue.filter(function(p) { return parole.includes(p); }).length / Math.max(1, sue.length);
    if (n > punti) { punti = n; migliore = l; }
  });
  return migliore;
}

function lavorazioneSceltaFase() {
  const sel = ge('crf-lavorazione');
  if (!sel || !sel.value) return null;
  return AVC.lavorazioni.find(function(l) { return String(l.lavorazione_id) === sel.value; }) || null;
}

async function preparaCollegamentoFase() {
  const m = faseCronoprogrammaAperta;
  const apertura = ++AVC.apertura;
  AVC.lavorazioni = [];
  if (ge('crf-collegamento')) ge('crf-collegamento').remove();
  ge('crf-perc').disabled = false;
  ge('crf-fine-eff').disabled = false;
  ge('crf-inizio-eff').disabled = false;
  document.querySelectorAll('#m-fase-cronoprogramma .crono-rapidi button').forEach(function(b) { b.disabled = false; });
  if (!m) return;
  // date a mano della fase (quelle calcolate non si salvano)
  if (faseCalcolata(m.fase)) {
    ge('crf-inizio-eff').value = m.fase.mano.inizio_effettivo || '';
    ge('crf-fine-eff').value = m.fase.mano.fine_effettiva || '';
    bloccaPercentualeFase(m.fase.posa, m.fase.mano);
  }
  if (!(await verificaAvanzamentoCalcolatoDisponibile())) return;
  const { data, error } = await db.rpc('lavorazioni_posa_commessa', { p_commessa_id: m.commessa.id });
  if (faseCronoprogrammaAperta !== m || apertura !== AVC.apertura) return;
  if (error) { console.warn('Avanzamento calcolato:', error.message); return; }
  AVC.lavorazioni = data || [];
  disegnaCollegamentoFase();
}

function disegnaCollegamentoFase() {
  const m = faseCronoprogrammaAperta;
  const attuale = m.fase && m.fase.posa ? m.fase.posa : null;
  if (!AVC.lavorazioni.length && !attuale) return;   // nessuna posizione nella commessa: come prima
  const opzioni = AVC.lavorazioni.slice();
  if (attuale && !opzioni.some(function(l) { return l.lavorazione_id === attuale.lavorazione_id; })) {
    opzioni.push({ lavorazione_id: attuale.lavorazione_id, nome: attuale.lavorazione, posizioni: 0, previste: 0, posate: 0, percentuale: null });
  }
  AVC.lavorazioni = opzioni;
  const box = document.createElement('div');
  box.className = 'f';
  box.id = 'crf-collegamento';
  box.innerHTML = '<label>🔗 Posizioni della fase</label>' +
    '<select id="crf-lavorazione" onchange="cambiaCollegamentoFase()"><option value="">Non collegata: % a mano</option>' +
    opzioni.map(function(l) {
      const collegata = attuale && l.lavorazione_id === attuale.lavorazione_id;
      const senza = !(Number(l.previste) > 0);
      return '<option value="' + esc(l.lavorazione_id) + '"' + (collegata ? ' selected' : '') + (senza && !collegata ? ' disabled' : '') + '>' + esc(l.nome) + ' (' +
        (senza ? 'senza checklist di posa: % a mano' : testoPosateFase(l)) + ')</option>';
    }).join('') + '</select><div id="crf-collegamento-testo" style="font-size:12px;color:var(--m);margin-top:4px"></div>';
  const prima = document.querySelector('#m-fase-cronoprogramma .crono-rapidi');
  prima.parentNode.insertBefore(box, prima.nextSibling);
  disegnaTestoCollegamento();
}

function disegnaTestoCollegamento() {
  const m = faseCronoprogrammaAperta;
  const box = ge('crf-collegamento-testo');
  if (!m || !box) return;
  const l = lavorazioneSceltaFase();
  const senza = AVC.lavorazioni.filter(function(x) { return !(Number(x.previste) > 0); });
  if (!l) {
    const simile = lavorazionePiuSimile(v('crf-nome'), AVC.lavorazioni);
    box.innerHTML = (simile
      ? '<button type="button" class="btn sm" id="crf-proposta" onclick="proponiCollegamentoFase(\'' + esc(simile.lavorazione_id) + '\')">💡 Collega a «' + esc(simile.nome) + '» (' + esc(testoPosateFase(simile)) + ')</button>'
      : 'Collegando una lavorazione la % la calcola il gestionale dalle posizioni posate.') +
      (senza.length ? '<div style="margin-top:4px">' + esc(senza.map(function(x) { return x.nome; }).join(', ')) + ': senza punti di checklist di posa, la % resta a mano.</div>' : '');
    return;
  }
  if (!(Number(l.previste) > 0)) {
    box.innerHTML = '<span style="color:var(--a)">' + esc(l.nome) + ': ' + (Number(l.posizioni) ? 'nessun punto di checklist di posa attivo' : 'nessuna posizione nella commessa') + ', la % resta a mano.</span>';
    return;
  }
  const altra = (cronoprogrammaAperto && cronoprogrammaAperto.fasi || []).find(function(f) {
    return f.posa && f.posa.lavorazione_id === l.lavorazione_id && (!m.fase || f.id !== m.fase.id);
  });
  box.innerHTML = 'La % la calcola il gestionale: <b>' + esc(testoPosateFase(l)) + ' = ' + esc(l.percentuale) + '%</b> (posizioni con la checklist di posa completa). Per scriverla a mano scegli «Non collegata».' +
    (altra ? '<div style="color:var(--a);margin-top:2px">Anche la fase «' + esc(altra.nome) + '» è collegata a ' + esc(l.nome) + ': le due fasi avranno la stessa %.</div>' : '');
}

function proponiCollegamentoFase(lavorazioneId) {
  if (!ge('crf-lavorazione')) return;
  ge('crf-lavorazione').value = String(lavorazioneId);
  cambiaCollegamentoFase();
}

// La % non si scrive: cursore fermo sul valore calcolato.
function bloccaPercentualeFase(d, mano) {
  impostaPercentualeFase(Number(d.percentuale) || 0, true);
  ge('crf-perc').disabled = true;
  document.querySelectorAll('#m-fase-cronoprogramma .crono-rapidi button').forEach(function(b) { b.disabled = true; });
  ge('crf-fine-eff').disabled = true;
  ge('crf-inizio-eff').disabled = !!mano.fine_effettiva;   // inizio e fine a mano restano coerenti
}

function cambiaCollegamentoFase() {
  const m = faseCronoprogrammaAperta;
  if (!m) return;
  const l = lavorazioneSceltaFase();
  if (!m.mano) {
    // valori a mano da tenere (e da rimettere scollegando)
    m.mano = faseCalcolata(m.fase) ? Object.assign({}, m.fase.mano)
      : { percentuale: parseInt(v('crf-perc'), 10) || 0, inizio_effettivo: v('crf-inizio-eff') || null, fine_effettiva: v('crf-fine-eff') || null };
  }
  if (l && Number(l.previste) > 0) {
    if (!ge('crf-perc').disabled) {
      m.mano = { percentuale: parseInt(v('crf-perc'), 10) || 0, inizio_effettivo: v('crf-inizio-eff') || null, fine_effettiva: v('crf-fine-eff') || null };
    }
    bloccaPercentualeFase(l, m.mano);
  } else if (ge('crf-perc').disabled) {
    ge('crf-perc').disabled = false;
    ge('crf-fine-eff').disabled = false;
    ge('crf-inizio-eff').disabled = false;
    document.querySelectorAll('#m-fase-cronoprogramma .crono-rapidi button').forEach(function(b) { b.disabled = false; });
    impostaPercentualeFase(Number(m.mano.percentuale) || 0, true);
    if (m.mano.fine_effettiva) ge('crf-fine-eff').value = m.mano.fine_effettiva;
  }
  disegnaTestoCollegamento();
}

// La % e la fine da salvare (chiamata da js/34): con la fase calcolata quelle
// a mano, che non cambiano; null = quelle della finestra, come sempre.
function valoriManoFase(m) {
  if (!ge('crf-perc').disabled) return null;
  return m.mano || (faseCalcolata(m.fase) ? m.fase.mano : null);
}

// Collegamento scelto nella finestra: {cambia, lavorazione} (null = scollega)
function collegamentoDaSalvare(m) {
  const sel = ge('crf-lavorazione');
  if (!sel) return { cambia: false, lavorazione: null };
  const prima = m.fase && m.fase.posa ? String(m.fase.posa.lavorazione_id) : '';
  return { cambia: sel.value !== prima, lavorazione: sel.value ? Number(sel.value) : null };
}

async function salvaCollegamentoFase(faseId, lavorazioneId) {
  const { error } = await db.rpc('collega_fase_lavorazione', { p_fase_id: faseId, p_lavorazione_id: lavorazioneId });
  return error || null;
}

if (typeof apriFaseCronoprogramma === 'function') {
  const apriFaseSenzaPosa = apriFaseCronoprogramma;
  // eslint-disable-next-line no-global-assign
  apriFaseCronoprogramma = function() {
    const esito = apriFaseSenzaPosa.apply(this, arguments);
    if (ge('m-fase-cronoprogramma') && faseCronoprogrammaAperta) preparaCollegamentoFase().catch(function(e) { console.warn('Avanzamento calcolato:', e); });
    return esito;
  };
}

// Il nome cambia: cambia la proposta
if (ge('crf-nome')) ge('crf-nome').addEventListener('input', function() { if (ge('crf-collegamento') && !lavorazioneSceltaFase()) disegnaTestoCollegamento(); });

// Un punto della checklist segnato in ufficio (js/125): si aggiorna la %
if (typeof ricaricaChecklistPosa === 'function') {
  const ricaricaChecklistSenzaAvc = ricaricaChecklistPosa;
  // eslint-disable-next-line no-global-assign
  ricaricaChecklistPosa = async function() {
    const esito = await ricaricaChecklistSenzaAvc.apply(this, arguments);
    const s = cronoprogrammaAperto;
    if (s && s.fasi.some(function(f) { return f.posa; }) && commessaChecklistPosa() === s.commessa.id) {
      const ok = await applicaAvanzamentoPosa(s.fasi, s.commessa.id);
      if (cronoprogrammaAperto === s) { s.erroreCalcolo = !ok; disegnaCronoprogramma(); }
    }
    return esito;
  };
}

// ── SAL proposto (solo titolare) ──────────────────────────────────────
if (typeof disegnaCronoprogramma === 'function') {
  const disegnaCronoprogrammaSenzaSal = disegnaCronoprogramma;
  // eslint-disable-next-line no-global-assign
  disegnaCronoprogramma = function() {
    const esito = disegnaCronoprogrammaSenzaSal.apply(this, arguments);
    if (ROLE === 'titolare' && cronoprogrammaAperto) disegnaSalProposto().catch(function(e) { console.warn('SAL proposto:', e); });
    return esito;
  };
}

async function disegnaSalProposto() {
  const s = cronoprogrammaAperto;
  if (!s || ROLE !== 'titolare' || s.commessa.stato === 'annullata') return;
  const r = calcolaAvanzamentoFasi(s.fasi);
  if (r.percentuale === null || !(await verificaAvanzamentoCalcolatoDisponibile())) return;
  if (!AVC.sal || AVC.sal.per !== s) {
    const { data, error } = await db.rpc('sal_base_commessa', { p_commessa_id: s.commessa.id });
    if (error) { console.warn('SAL proposto:', error.message); return; }
    AVC.sal = { per: s, dati: data };
  }
  const box = ge('cmd-cronoprogramma');
  const testa = box && box.querySelector('[data-avc-sal]');
  if (cronoprogrammaAperto !== s || !testa) return;
  testa.innerHTML = htmlSalProposto(AVC.sal.dati, calcolaAvanzamentoFasi(s.fasi).percentuale, s.erroreCalcolo);
}

function htmlSalProposto(d, percentuale, errore) {
  if (errore) return '';
  const totale = Number(d.totale) || 0;
  const sal = Math.round(totale * percentuale) / 100;
  const extra = Number(d.totale_extra) || 0;
  return '<div style="border:0.5px solid var(--bo);border-radius:8px;padding:8px 10px;margin:0 0 8px">' +
    '<div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><b style="font-size:13px">💶 SAL proposto</b><b>' + esc(euro(sal)) + '</b></div>' +
    '<div style="font-size:12px;color:var(--m);margin-top:2px">' + esc(percentuale) + '% di ' + esc(euro(totale)) + ' (IVA esclusa): preventivo' +
      (d.preventivo_numero ? ' n. ' + esc(d.preventivo_numero) : '') + ' ' + esc(euro(d.totale_preventivo)) +
      (extra ? ' + lavori extra accettati ' + esc(euro(extra)) : '') + '.' +
      (Number(d.anticipi) > 0 ? ' Anticipi già fatturati, non scalati: ' + esc(euro(d.anticipi)) + '.' : '') +
      ' È solo una proposta: non crea fatture. Lo vedi solo tu.</div></div>';
}
