// ════════════════════════════════════════════════════════════════════
// 161 — F16.22 Regola di transizione: lavorazione senza modello
// (database: sql/321, con sql/319)
// ════════════════════════════════════════════════════════════════════
// (Il piano diceva js/58 e sql/107: numeri cambiati, piano F16 del 03/12;
// il primo libero era 161.)
// Finché il modello di preventivo di una lavorazione (js/159, sql/319) non
// è ATTIVO, i preventivi di quella lavorazione si scrivono a mano: regola
// TEMPORANEA, non un modo per saltare il modello. Vincoli di Erika (piano
// F16 del 03/12): quello che il piano chiama «obbligatorio» è SOLO un
// avviso; nessun campo, bottone o passaggio nuovo per Acquisti.
// - Editor delle voci (Acquisti e titolare): bollino giallo «🏷️ Senza
//   modello» con le lavorazioni del preventivo (famiglie delle schede di
//   rilievo e tipologia del progetto) che non hanno un modello attivo, chi
//   lo prepara ed entro quando. Le voci nuove nascono già con origine
//   'manuale_senza_modello' (js/156, sql/316).
// - PDF e invii: restano gli avvisi che ci sono (voci obbligatorie di
//   js/157 con trasporto e documentazione, noli di js/158, giorni squadra di
//   js/137; il margine di js/133 è un blocco a parte e non cambia): se uno compare, il messaggio comincia con la
//   riga «🏷️ Preventivo senza modello…». Nessun messaggio in più.
// - Modelli di preventivo (js/159, titolare e ingegnere): riquadro «⏳
//   Lavorazioni senza modello attivo»; il titolare sceglie chi prepara il
//   modello (ingegnere o titolare) e la data entro cui deve essere attivo
//   (lavorazioni.responsabile_modello e modello_entro; il database rifiuta
//   gli altri ruoli, 42501); l'ingegnere li legge.
// - «Cosa tocca a me» (js/46) e pagina Decisioni (js/60, che ne legge le
//   fonti): al titolare «Modelli di preventivo in ritardo» (data passata e
//   modello non attivo, riga rossa) finché il modello non è attivo; a chi
//   prepara il modello (ingegnere o titolare) «Modelli di preventivo da
//   preparare». La riga nel report del venerdì arriverà con F24.2 (il
//   report non c'è ancora).
// Senza sql/321 (RPC lavorazioni_senza_modello_attiva assente): nessun bollino,
// nessuna riga, nessun riquadro; una sola richiesta per sapere che il file
// non c'è (titolare, Acquisti, ingegnere).
// Agganci (avvolte qui): renderCostiPreventivo, disegnaVociPreventivo,
// avvisoVociObbligatoriePrimaInvio (js/157-158), avvisoGiorniSquadraPrimaInvio
// (js/137), disegnaModelliPreventivo (js/159).
// ════════════════════════════════════════════════════════════════════

const RUOLI_SENZA_MODELLO = ['commerciale', 'titolare', 'ingegnere'];
const RUOLI_SENZA_MODELLO_EDITOR = ['commerciale', 'titolare'];
const RESPONSABILI_MODELLO = { ingegnere: 'l\'ingegnere', titolare: 'il titolare' };

const SENZA_MODELLO = {
  attiva: null,       // null = non si sa ancora (sql/321 eseguito?)
  elenco: null,       // [{ lavorazione_id, codice, nome, responsabile_modello, modello_entro }]
  letto: 0,
  inCorso: null,
  prev: null,         // { preventivoId, lavorazioni: [...], letto }
  memo: {}
};

// ── Lettura (RPC di sql/321) ─────────────────────────────────────────────
async function verificaLavorazioniSenzaModelloAttive() {
  if (SENZA_MODELLO.attiva !== null) return SENZA_MODELLO.attiva;
  if (typeof ROLE === 'undefined' || !RUOLI_SENZA_MODELLO.includes(ROLE)) return false;
  try {
    const { data, error } = await db.rpc('lavorazioni_senza_modello_attiva');
    SENZA_MODELLO.attiva = !error && data === true;
  } catch (e) { SENZA_MODELLO.attiva = false; }
  return SENZA_MODELLO.attiva;
}

async function leggiLavorazioniSenzaModello(forza) {
  if (typeof ROLE === 'undefined' || !RUOLI_SENZA_MODELLO.includes(ROLE)) return null;
  if (!(await verificaLavorazioniSenzaModelloAttive())) return null;
  if (!forza && SENZA_MODELLO.elenco && Date.now() - SENZA_MODELLO.letto < 60 * 1000) return SENZA_MODELLO.elenco;
  if (SENZA_MODELLO.inCorso) return SENZA_MODELLO.inCorso;
  SENZA_MODELLO.inCorso = (async function() {
    try {
      const { data, error } = await db.rpc('lavorazioni_senza_modello');
      if (error) { console.warn('Lavorazioni senza modello:', error.message); return SENZA_MODELLO.elenco; }
      SENZA_MODELLO.elenco = data || [];
      SENZA_MODELLO.letto = Date.now();
      return SENZA_MODELLO.elenco;
    } catch (e) {
      return SENZA_MODELLO.elenco;
    } finally {
      SENZA_MODELLO.inCorso = null;
    }
  })();
  return SENZA_MODELLO.inCorso;
}

function scadutaSenzaModello(l) {
  return !!(l && l.modello_entro && String(l.modello_entro).slice(0, 10) < dataLocaleISO());
}

// «modello entro il 10/01/2027, lo prepara l'ingegnere, in ritardo»
function testoScadenzaSenzaModello(l) {
  const pezzi = [];
  if (l.modello_entro) pezzi.push('modello entro il ' + fd(String(l.modello_entro).slice(0, 10)));
  if (l.responsabile_modello) pezzi.push('lo prepara ' + (RESPONSABILI_MODELLO[l.responsabile_modello] || l.responsabile_modello));
  if (scadutaSenzaModello(l)) pezzi.push('in ritardo');
  return pezzi.join(', ');
}

// Lavorazioni del preventivo senza modello attivo: famiglie delle schede di
// rilievo del progetto e tipologia del progetto (codice o testo, come js/157)
async function lavorazioniSenzaModelloPreventivo(preventivoId, forza) {
  if (!preventivoId || typeof ROLE === 'undefined' || !RUOLI_SENZA_MODELLO_EDITOR.includes(ROLE)) return [];
  const p = SENZA_MODELLO.prev;
  if (!forza && p && p.preventivoId === preventivoId && Date.now() - p.letto < 60 * 1000) return p.lavorazioni;
  const elenco = await leggiLavorazioniSenzaModello(false);
  if (!elenco) return [];
  let lavorazioni = [];
  try {
    const { data: prev } = await db.from('preventivi').select('progetto_tecnico_id').eq('id', preventivoId).maybeSingle();
    const progettoId = prev && prev.progetto_tecnico_id;
    if (progettoId && elenco.length) {
      const [prog, sch] = await Promise.all([
        db.from('progetti_tecnici').select('tipologia').eq('id', progettoId).maybeSingle(),
        db.from('progetti_tecnici_schede').select('famiglia').eq('progetto_tecnico_id', progettoId)
      ]);
      const codici = {};
      ((!sch.error && sch.data) || []).forEach(function(s) { if (s.famiglia) codici[s.famiglia] = true; });
      const tipologia = (prog && !prog.error && prog.data && prog.data.tipologia) || '';
      if (tipologia) {
        codici[tipologia] = true;
        if (typeof lavorazioniDaTestoObbl === 'function') lavorazioniDaTestoObbl(tipologia, codici);
      }
      lavorazioni = elenco.filter(function(l) { return codici[l.codice]; });
    }
  } catch (e) { console.warn('Lavorazioni senza modello (preventivo):', e); }
  SENZA_MODELLO.prev = { preventivoId: preventivoId, lavorazioni: lavorazioni, letto: Date.now() };
  return lavorazioni;
}

// ── Bollino nell'editor delle voci ───────────────────────────────────────
function htmlBollinoSenzaModello(lavorazioni) {
  if (!lavorazioni || !lavorazioni.length) return '';
  const piu = lavorazioni.length > 1;
  return '<div id="pvv-senza-modello" class="al2 w" style="margin:8px 0">' +
    '🏷️ <b>Senza modello</b>: ' + lavorazioni.map(function(l) {
      const t = testoScadenzaSenzaModello(l);
      return '<b>' + esc(l.nome) + '</b>' + (t ? ' (' + esc(t) + ')' : '');
    }).join(', ') +
    '<div style="font-size:12px;margin-top:4px">' + (piu ? 'Queste lavorazioni non hanno' : 'Questa lavorazione non ha') +
    ' ancora un modello di preventivo attivo: le voci si scrivono a mano (regola temporanea), meglio dentro i gruppi delle posizioni. ' +
    'Non devono mancare trasporto, documentazione, giorni squadra e la risposta sui noli: prima del PDF e dell\'invio, se manca qualcosa, compare l\'avviso.</div>' +
  '</div>';
}

function mostraBollinoSenzaModello() {
  const vecchio = ge('pvv-senza-modello');
  if (vecchio) vecchio.remove();
  const p = SENZA_MODELLO.prev;
  if (!p || p.preventivoId !== currentPreventivoId || !p.lavorazioni.length) return;
  if (typeof ROLE === 'undefined' || !RUOLI_SENZA_MODELLO_EDITOR.includes(ROLE)) return;
  const box = ge('pvd-costi-content');
  const avvisi = box && box.querySelector('.pvv-avvisi-modifiche');
  if (avvisi) avvisi.insertAdjacentHTML('afterend', htmlBollinoSenzaModello(p.lavorazioni));
}

// ── PDF e invii: riga in testa agli avvisi che ci sono già ──────────────
async function rigaAvvisoSenzaModello(preventivoId) {
  try {
    const lav = await lavorazioniSenzaModelloPreventivo(preventivoId, false);
    if (!lav.length) return '';
    return '🏷️ Preventivo senza modello (' + lav.map(function(l) { return l.nome; }).join(', ') + '): regola temporanea, voci scritte a mano. ' +
      'Servono trasporto, documentazione, giorni squadra e la risposta sui noli.';
  } catch (e) { return ''; }
}

// Avvolge una funzione di avviso: ogni confirm che chiede mentre lavora
// comincia con la riga «senza modello». Se non chiede nulla, nulla cambia.
function conRigaSenzaModello(funzione) {
  return async function(preventivoId) {
    const riga = await rigaAvvisoSenzaModello(preventivoId);
    if (!riga) return funzione.apply(this, arguments);
    const confermaPrima = window.confirm;
    window.confirm = function(msg) {
      const s = String(msg === undefined ? '' : msg);
      return confermaPrima.call(window, s.indexOf(riga) >= 0 ? s : riga + '\n\n' + s);
    };
    try { return await funzione.apply(this, arguments); }
    finally { window.confirm = confermaPrima; }
  };
}

if (typeof avvisoVociObbligatoriePrimaInvio === 'function') {
  // eslint-disable-next-line no-global-assign
  avvisoVociObbligatoriePrimaInvio = conRigaSenzaModello(avvisoVociObbligatoriePrimaInvio);
}
if (typeof avvisoGiorniSquadraPrimaInvio === 'function') {
  // eslint-disable-next-line no-global-assign
  avvisoGiorniSquadraPrimaInvio = conRigaSenzaModello(avvisoGiorniSquadraPrimaInvio);
}

// ── Modelli di preventivo: chi lo prepara ed entro quando ───────────────
function puoDecidereScadenzaModello() { return SENZA_MODELLO.attiva === true && ROLE === 'titolare'; }

function htmlRigaScadenzaModello(l) {
  const id = esc(String(l.lavorazione_id));
  const ritardo = scadutaSenzaModello(l);
  const testa = '<div style="font-weight:600;overflow-wrap:anywhere">' + esc(l.nome) +
    (ritardo ? ' <span class="bx berr">⏰ In ritardo</span>' : '') + '</div>';
  if (!puoDecidereScadenzaModello()) {
    const t = testoScadenzaSenzaModello(l);
    return '<div class="msm-riga" style="padding:6px 0;border-bottom:1px solid var(--bo)">' + testa +
      '<div style="font-size:12px;color:var(--m)">' + (t ? esc(t.charAt(0).toUpperCase() + t.slice(1)) : 'Nessuna data decisa dal titolare') + '</div></div>';
  }
  const resp = l.responsabile_modello || '';
  return '<div class="msm-riga" data-id="' + id + '" style="padding:6px 0;border-bottom:1px solid var(--bo)">' + testa +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-top:4px">' +
      '<div class="f" style="margin:0;min-width:150px"><label>Chi prepara il modello</label><select class="msm-responsabile">' +
        '<option value=""' + (resp ? '' : ' selected') + '>— Nessuno —</option>' +
        '<option value="ingegnere"' + (resp === 'ingegnere' ? ' selected' : '') + '>Ingegnere</option>' +
        '<option value="titolare"' + (resp === 'titolare' ? ' selected' : '') + '>Titolare</option>' +
      '</select></div>' +
      '<div class="f" style="margin:0;min-width:150px"><label>Modello attivo entro</label><input type="date" class="msm-entro" value="' + esc(l.modello_entro ? String(l.modello_entro).slice(0, 10) : '') + '"></div>' +
      '<button class="btn sm" type="button" data-id="' + id + '" onclick="salvaScadenzaModello(this.dataset.id)">💾 Salva</button>' +
    '</div></div>';
}

async function mostraSenzaModelloNeiModelli() {
  const box = ge('mmp-elenco');
  if (!box || typeof ROLE === 'undefined' || !['titolare', 'ingegnere'].includes(ROLE)) return;
  const elenco = await leggiLavorazioniSenzaModello(true);
  const vecchio = ge('mmp-senza-modello');
  if (vecchio) vecchio.remove();
  if (!elenco || !elenco.length || !ge('mmp-elenco')) return;
  const righe = elenco.slice().sort(function(a, b) {
    return (scadutaSenzaModello(b) - scadutaSenzaModello(a)) || String(a.nome).localeCompare(String(b.nome));
  }).map(htmlRigaScadenzaModello);
  const lista = typeof listaCorta === 'function' ? listaCorta(righe, 5) : righe.join('');
  ge('mmp-elenco').insertAdjacentHTML('afterbegin',
    '<div id="mmp-senza-modello" class="card" style="margin-bottom:12px;padding:10px">' +
      '<div style="font-weight:700">⏳ Lavorazioni senza modello attivo</div>' +
      '<div style="font-size:12px;color:var(--m);margin:4px 0 6px">Finché il modello non è attivo i preventivi si scrivono a mano (regola temporanea). ' +
        (puoDecidereScadenzaModello() ? 'Scegli chi lo prepara e la data entro cui attivarlo: passata la data, senza modello attivo, te lo ricorda la pagina Decisioni.'
          : 'Chi lo prepara e la data li decide il titolare.') + '</div>' +
      lista +
    '</div>');
}

async function salvaScadenzaModello(id) {
  if (!puoDecidereScadenzaModello()) return;
  const riga = document.querySelector('#mmp-senza-modello .msm-riga[data-id="' + String(id).replace(/"/g, '') + '"]');
  if (!riga) return;
  const responsabile = riga.querySelector('.msm-responsabile').value || null;
  const entro = riga.querySelector('.msm-entro').value || null;
  if (entro && entro < dataLocaleISO() && !confirm('La data è già passata: il titolare vedrà subito l\'avviso del ritardo. Salvo lo stesso?')) return;
  const { data, error } = await db.from('lavorazioni')
    .update({ responsabile_modello: responsabile, modello_entro: entro }).eq('id', Number(id)).select('id');
  if (error || !data || !data.length) { toast('Errore: ' + (error ? error.message : 'lavorazione non salvata'), 'err'); return; }
  toast(entro || responsabile ? 'Salvato: chi prepara il modello ed entro quando' : 'Tolti responsabile e data', 'ok');
  SENZA_MODELLO.prev = null;
  await mostraSenzaModelloNeiModelli();
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}

// ── «Cosa tocca a me» (js/46) e pagina Decisioni (js/60) ───────────────
function apriModelliDaToccaAMe() {
  if (typeof apriModelliPreventivo === 'function') apriModelliPreventivo();
}

function notaLavorazioniSenzaModello(elenco) {
  const nomi = elenco.slice(0, 3).map(function(l) { return l.nome + (l.modello_entro ? ' entro il ' + fd(String(l.modello_entro).slice(0, 10)) : ''); });
  return nomi.join(', ') + (elenco.length > 3 ? ' e altre ' + (elenco.length - 3) : '');
}

if (typeof registraFonteToccaAMe === 'function') {
  registraFonteToccaAMe({
    id: 'modelli-in-ritardo', ruoli: ['titolare'], icona: '🧮', priorita: 25,
    titolo: 'Modelli di preventivo in ritardo (data passata, preventivi ancora a mano)',
    vai: apriModelliDaToccaAMe,
    conta: async function(giro) {
      const elenco = await (giro && giro.memo ? giro.memo('lavorazioni-senza-modello', function() { return leggiLavorazioniSenzaModello(false); }) : leggiLavorazioniSenzaModello(false));
      if (!elenco) return null;
      const scadute = elenco.filter(scadutaSenzaModello);
      return { n: scadute.length, nota: scadute.length ? notaLavorazioniSenzaModello(scadute) : '', livello: 'urgente' };
    }
  });
  registraFonteToccaAMe({
    id: 'modelli-da-preparare', ruoli: ['ingegnere', 'titolare'], icona: '🧮', priorita: 45,
    titolo: 'Modelli di preventivo da preparare',
    vai: apriModelliDaToccaAMe,
    conta: async function(giro) {
      const elenco = await (giro && giro.memo ? giro.memo('lavorazioni-senza-modello', function() { return leggiLavorazioniSenzaModello(false); }) : leggiLavorazioniSenzaModello(false));
      if (!elenco) return null;
      // al titolare quelle in ritardo le dice già la riga rossa qui sopra
      const mie = elenco.filter(function(l) {
        return l.responsabile_modello === ROLE && l.modello_entro && !(ROLE === 'titolare' && scadutaSenzaModello(l));
      }).sort(function(a, b) { return String(a.modello_entro).localeCompare(String(b.modello_entro)); });
      const ritardo = mie.some(scadutaSenzaModello);
      return { n: mie.length, nota: mie.length ? notaLavorazioniSenzaModello(mie) : '', livello: ritardo ? 'urgente' : '' };
    }
  });
}

// ── Agganci dell'editor e dei modelli ───────────────────────────────────
if (typeof renderCostiPreventivo === 'function') {
  const renderCostiPreventivoSenzaBollino = renderCostiPreventivo;
  // eslint-disable-next-line no-global-assign
  renderCostiPreventivo = async function() {
    const risultato = await renderCostiPreventivoSenzaBollino.apply(this, arguments);
    try {
      const id = currentPreventivoId;
      if (id && typeof ROLE !== 'undefined' && RUOLI_SENZA_MODELLO_EDITOR.includes(ROLE)) {
        await lavorazioniSenzaModelloPreventivo(id, true);
        if (currentPreventivoId === id) mostraBollinoSenzaModello();
      }
    } catch (e) { console.warn('Lavorazioni senza modello:', e); }
    return risultato;
  };
}

if (typeof disegnaVociPreventivo === 'function') {
  const disegnaVociPreventivoSenzaBollino = disegnaVociPreventivo;
  // eslint-disable-next-line no-global-assign
  disegnaVociPreventivo = function() {
    const risultato = disegnaVociPreventivoSenzaBollino.apply(this, arguments);
    try { if (SENZA_MODELLO.prev) mostraBollinoSenzaModello(); } catch (e) { console.warn('Lavorazioni senza modello:', e); }
    return risultato;
  };
}

if (typeof disegnaModelliPreventivo === 'function') {
  const disegnaModelliPreventivoSenzaScadenze = disegnaModelliPreventivo;
  // eslint-disable-next-line no-global-assign
  disegnaModelliPreventivo = function() {
    const risultato = disegnaModelliPreventivoSenzaScadenze.apply(this, arguments);
    mostraSenzaModelloNeiModelli().catch(function(e) { console.warn('Lavorazioni senza modello:', e); });
    return risultato;
  };
}
