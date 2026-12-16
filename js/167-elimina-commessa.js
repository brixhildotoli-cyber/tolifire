// ── ELIMINA COMMESSA (titolare e informatico; sql/343) ──────────────────
// Richiesta di Erika del 16/12:
//   - in fondo alla scheda della commessa, staccato dagli altri, il bottone
//     rosso «🗑️ Elimina commessa» SOLO per il titolare (l'informatico ha
//     ROLE titolare con ruoloDelSito). Il database ricontrolla il ruolo
//     (anteprima_elimina_commessa ed elimina_commessa: gli altri 42501);
//   - la finestra legge prima l'anteprima: cosa verrà cancellato (righe per
//     tipo, file della cartella), il preventivo che resta «Accettato» senza
//     commessa, l'avviso che non si torna indietro e il campo dove scrivere
//     il codice della commessa: il bottone di conferma si accende solo se il
//     codice coincide (il database lo ricontrolla);
//   - fatture emesse collegate (o altri blocchi: ordini con fatture del
//     fornitore, SAL dei subappaltatori): niente conferma, l'elenco dei
//     blocchi e il bottone «✕ Annulla commessa» (finestra Stato e storico,
//     F5.2/F18.25: codice e storico restano);
//   - dopo l'eliminazione il sito toglie i file della cartella della commessa
//     (percorsi restituiti dal database più quelli trovati nella cartella
//     prima di eliminare); un file che non si toglie è solo un avviso.
// Senza sql/343 (RPC elimina_commessa_attiva 404) il bottone non compare.

const ELIMINA_COMMESSA = { attivo: null, anteprima: null, commessaId: null, inCorso: false };

async function verificaEliminaCommessaDisponibile() {
  if (ELIMINA_COMMESSA.attivo !== null) return ELIMINA_COMMESSA.attivo;
  try {
    const { data, error } = await db.rpc('elimina_commessa_attiva');
    ELIMINA_COMMESSA.attivo = !error && data === true;
  } catch (e) { ELIMINA_COMMESSA.attivo = false; }
  return ELIMINA_COMMESSA.attivo;
}

// Il bottone si disegna dopo la scheda (aggancio su caricaSchedaCommessa).
if (typeof caricaSchedaCommessa === 'function') {
  const caricaSchedaCommessaPrimaElimina = caricaSchedaCommessa;
  caricaSchedaCommessa = async function(commessaId) {
    const esito = await caricaSchedaCommessaPrimaElimina.apply(this, arguments);
    try { await disegnaEliminaCommessa(commessaId); } catch (e) { console.warn('Elimina commessa:', e); }
    return esito;
  };
}

async function disegnaEliminaCommessa(commessaId) {
  const box = ge('cmd-elimina');
  if (!box) return;
  box.innerHTML = '';
  if (ROLE !== 'titolare' || !commessaId) return;
  if (!(await verificaEliminaCommessaDisponibile())) return;
  if (typeof commessaApertaId !== 'undefined' && commessaApertaId !== commessaId) return;
  box.innerHTML =
    '<div style="margin-top:28px;padding-top:14px;border-top:2px dashed var(--b,#ddd)">' +
      '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Zona riservata al titolare: eliminare la commessa cancella anche ordini, DDT, documenti, firme e fatture in bozza collegati. Non si torna indietro.</div>' +
      '<button type="button" class="btn" id="cmd-btn-elimina" style="background:#c62828;border-color:#c62828;color:#fff" data-id="' + esc(commessaId) + '" onclick="apriEliminaCommessa(this.dataset.id)">🗑️ Elimina commessa</button>' +
    '</div>';
}

async function apriEliminaCommessa(commessaId) {
  if (ROLE !== 'titolare') { toast('Solo il titolare elimina una commessa', 'err'); return; }
  ELIMINA_COMMESSA.commessaId = commessaId;
  ELIMINA_COMMESSA.anteprima = null;
  ge('elc-titolo').textContent = '🗑️ Elimina la commessa';
  ge('elc-sottotitolo').textContent = '';
  ge('elc-corpo').innerHTML = '<div class="load">Controllo di cosa è collegato...</div>';
  ge('elc-azioni').innerHTML = '<button class="btn" onclick="closeM(\'m-elimina-commessa\')">Chiudi</button>';
  openM('m-elimina-commessa');

  const { data, error } = await db.rpc('anteprima_elimina_commessa', { p_commessa_id: commessaId });
  if (ELIMINA_COMMESSA.commessaId !== commessaId) return;
  if (error || !data) {
    ge('elc-corpo').innerHTML = '<div class="al2 e">Non riesco a leggere cosa è collegato alla commessa' + (error ? ': ' + esc(error.message) : '') + '.</div>';
    return;
  }
  ELIMINA_COMMESSA.anteprima = data;
  disegnaFinestraEliminaCommessa(data);
}

function disegnaFinestraEliminaCommessa(a) {
  const c = a.commessa || {};
  ge('elc-titolo').textContent = '🗑️ Elimina la commessa ' + (c.codice || '');
  ge('elc-sottotitolo').textContent = [c.cliente, c.titolo].filter(Boolean).join(' · ');
  const blocchi = Array.isArray(a.blocchi) ? a.blocchi : [];
  const p = a.preventivo;

  if (blocchi.length) {
    const fatture = Array.isArray(a.fatture_emesse) ? a.fatture_emesse : [];
    const righeFatture = fatture.map(function(f) {
      return '<li>Fattura <b>' + esc(f.numero || '(senza numero)') + '</b>' +
        (f.data ? ' del ' + esc(fd(f.data)) : '') + ' · ' + esc(f.stato || '') +
        (f.totale !== null && f.totale !== undefined ? ' · ' + esc(euro(f.totale)) : '') + '</li>';
    }).join('');
    const altri = blocchi.filter(function(b) { return b.tipo !== 'fatture_emesse'; })
      .map(function(b) { return '<li>' + esc(b.testo) + '</li>'; }).join('');
    const annullata = c.stato === 'annullata';
    ge('elc-corpo').innerHTML =
      '<div class="al2 e" id="elc-blocchi"><b>Questa commessa non si può eliminare.</b>' +
        (righeFatture ? '<div style="margin-top:6px">Ha fatture emesse collegate, che si conservano per legge:</div><ul style="margin:4px 0 0 18px">' + righeFatture + '</ul>' : '') +
        (altri ? '<ul style="margin:6px 0 0 18px">' + altri + '</ul>' : '') +
      '</div>' +
      '<div style="font-size:13px;margin-top:10px">' + (annullata
        ? 'La commessa è già <b>annullata</b>: codice e storico restano, nessun altro passaggio da fare.'
        : 'Puoi <b>annullarla</b>: la commessa resta con il suo codice e lo storico, ma esce dal lavoro (scelta e motivo nella finestra Stato e storico).') + '</div>';
    ge('elc-azioni').innerHTML = '<button class="btn" onclick="closeM(\'m-elimina-commessa\')">Chiudi</button>' +
      (annullata ? '' : '<button class="btn p" id="elc-btn-annulla" onclick="annullaInveceDiEliminare()">✕ Annulla commessa</button>');
    return;
  }

  const conteggi = (Array.isArray(a.conteggi) ? a.conteggi : []).filter(function(x) { return Number(x.righe) > 0; });
  const file = Array.isArray(a.file) ? a.file.length : 0;
  // bozze di altre commesse (o vendite con righe di più commesse): si tolgono solo le righe dei DDT di questa
  const bozzeAltre = Array.isArray(a.bozze_altre_commesse) ? a.bozze_altre_commesse : [];
  const dettaglioBozze = bozzeAltre.map(function(b) {
    return 'bozza del cliente ' + esc(b.cliente || '—') + (b.commessa ? ', commessa ' + esc(b.commessa) : ', senza commessa') +
      (b.creata ? ' del ' + esc(b.creata) : '') + ': ' + esc(b.righe) + (Number(b.righe) === 1 ? ' riga' : ' righe');
  });
  const righe = conteggi.map(function(x) {
    const extra = (x.tabella === 'fatture_righe' && dettaglioBozze.length)
      ? ' <span id="elc-bozze-altre" style="color:var(--m)">(' + dettaglioBozze.join('; ') + '; la bozza e le sue altre righe restano)</span>' : '';
    return '<li>' + esc(x.etichetta) + ': <b>' + esc(x.righe) + '</b>' + extra + '</li>';
  }).join('');
  const fuori = Number(a.file_fuori_cartella) || 0;
  ge('elc-corpo').innerHTML =
    '<div style="font-size:13px;margin-bottom:6px"><b>Verrà cancellato:</b></div>' +
    '<ul id="elc-conteggi" style="margin:0 0 8px 18px;font-size:13px">' +
      '<li>La commessa <b>' + esc(c.codice || '') + '</b></li>' + righe +
      (file ? '<li>File della cartella della commessa: <b>' + file + '</b></li>' : '') +
    '</ul>' +
    (fuori ? '<div id="elc-file-fuori" style="font-size:13px;margin-bottom:6px">' + fuori + (fuori === 1 ? ' file fuori dalla cartella della commessa resta' : ' file fuori dalla cartella della commessa restano') + ' nello storage.</div>' : '') +
    (p ? '<div style="font-size:13px;margin-bottom:6px">Il preventivo <b>n. ' + esc(p.numero || '') + '</b> resta ' + (p.stato === 'accettato' ? '«Accettato»' : '«' + esc(p.stato || '') + '»') + ' senza commessa.</div>' : '') +
    (Number(a.eventi_sicurezza) > 0 ? '<div style="font-size:13px;margin-bottom:6px">Gli eventi di sicurezza registrati (' + esc(a.eventi_sicurezza) + ') restano, senza il collegamento alla commessa.</div>' : '') +
    '<div style="font-size:13px;margin-bottom:6px">Gli avvisi e le scadenze ancora aperti della commessa si chiudono da soli («Commessa eliminata»).</div>' +
    '<div class="al2 e" style="margin:10px 0"><b>⚠️ Non si torna indietro.</b> I dati cancellati si recuperano solo dal backup del database. Se la commessa va solo fermata, usa «Annulla commessa».</div>' +
    '<div class="f"><label>Per confermare scrivi il codice della commessa: <b>' + esc(c.codice || '') + '</b></label>' +
      '<input type="text" id="elc-conferma" autocomplete="off" placeholder="' + esc(c.codice || '') + '" oninput="controllaConfermaEliminaCommessa()"></div>';
  ge('elc-azioni').innerHTML = '<button class="btn" onclick="closeM(\'m-elimina-commessa\')">Annulla</button>' +
    '<button class="btn" id="elc-btn-elimina" disabled style="background:#c62828;border-color:#c62828;color:#fff;opacity:.5" onclick="confermaEliminaCommessa()">🗑️ Elimina definitivamente</button>';
}

function codiceEliminaCoincide() {
  const a = ELIMINA_COMMESSA.anteprima;
  const scritto = ((ge('elc-conferma') || {}).value || '').trim().toUpperCase();
  return !!(a && a.commessa && a.commessa.codice && scritto === String(a.commessa.codice).toUpperCase());
}

function controllaConfermaEliminaCommessa() {
  const b = ge('elc-btn-elimina');
  if (!b) return;
  const ok = codiceEliminaCoincide() && !ELIMINA_COMMESSA.inCorso;
  b.disabled = !ok;
  b.style.opacity = ok ? '1' : '.5';
}

function annullaInveceDiEliminare() {
  const a = ELIMINA_COMMESSA.anteprima || {};
  const id = ELIMINA_COMMESSA.commessaId;
  closeM('m-elimina-commessa');
  if (typeof apriStatoCommessa === 'function') apriStatoCommessa(id, a.preventivo ? a.preventivo.id : null);
  else toast('Apri «Stato e storico» della commessa per annullarla', 'err');
}

// File nella cartella della commessa prima di eliminarla (anche quelli senza
// una riga nel database). Errori ignorati: restano i percorsi del database.
async function fileCartellaCommessa(commessaId) {
  const trovati = [];
  const cartelle = (typeof CARTELLE_DOCUMENTI_COMMESSA !== 'undefined' ? CARTELLE_DOCUMENTI_COMMESSA.map(function(x) { return x.id; }) : [])
    .concat(['ordini', 'ddt', 'faldone', 'cantiere', 'certificati', 'chiusura', 'altro', 'elaborati']);
  const viste = {};
  for (const cartella of cartelle) {
    if (viste[cartella]) continue;
    viste[cartella] = true;
    try {
      const { data, error } = await db.storage.from('commesse-documenti').list(commessaId + '/' + cartella, { limit: 1000 });
      if (error || !Array.isArray(data)) continue;
      data.forEach(function(f) { if (f && f.name && f.id) trovati.push(commessaId + '/' + cartella + '/' + f.name); });
    } catch (e) { /* solo un aiuto in più */ }
  }
  return trovati;
}

async function confermaEliminaCommessa() {
  const a = ELIMINA_COMMESSA.anteprima;
  const id = ELIMINA_COMMESSA.commessaId;
  if (!a || !id || ELIMINA_COMMESSA.inCorso) return;
  if (!codiceEliminaCoincide()) { toast('Scrivi il codice della commessa per confermare', 'err'); return; }
  const scritto = ge('elc-conferma').value.trim();
  ELIMINA_COMMESSA.inCorso = true;
  controllaConfermaEliminaCommessa();
  ge('elc-btn-elimina').textContent = 'Eliminazione in corso...';

  const dallaCartella = await fileCartellaCommessa(id);
  const { data, error } = await db.rpc('elimina_commessa', { p_commessa_id: id, p_conferma: scritto });
  ELIMINA_COMMESSA.inCorso = false;
  if (error || !data || !data.eliminata) {
    ge('elc-btn-elimina').textContent = '🗑️ Elimina definitivamente';
    controllaConfermaEliminaCommessa();
    toast('Commessa non eliminata: ' + (error ? error.message : 'risposta vuota'), 'err');
    return;
  }

  // File: dopo il successo (la commessa resta eliminata anche se qualcuno non si toglie)
  const bucket = (data.file && data.file.bucket) || 'commesse-documenti';
  const percorsi = Array.from(new Set([].concat((data.file && data.file.percorsi) || [], dallaCartella)))
    .filter(function(x) { return typeof x === 'string' && x.indexOf(id + '/') === 0; });
  let nonTolti = 0;
  for (let i = 0; i < percorsi.length; i += 100) {
    const gruppo = percorsi.slice(i, i + 100);
    try {
      const { data: tolti, error: errFile } = await db.storage.from(bucket).remove(gruppo);
      if (errFile) nonTolti += gruppo.length;
      else if (Array.isArray(tolti) && tolti.length < gruppo.length) nonTolti += gruppo.length - tolti.length;
    } catch (e) { nonTolti += gruppo.length; }
  }

  closeM('m-elimina-commessa');
  ELIMINA_COMMESSA.anteprima = null;
  toast('Commessa ' + (data.codice || '') + ' eliminata', 'ok');
  if (nonTolti > 0) toast('Commessa eliminata, ma ' + nonTolti + ' file della cartella non si sono tolti: avvisa l\'informatico', 'err');
  if (typeof commessaApertaId !== 'undefined' && commessaApertaId === id && typeof tornaDaCommessa === 'function') tornaDaCommessa();
  if (typeof aggiornaPagineCommesse === 'function') aggiornaPagineCommesse().catch(function() {});
}
