// ── F20.5 Ispezioni, sospensione del CSE e faldone di cantiere (sql/173) ──
// Scelte di Erika del 27/11:
//   - ISPEZIONI: registrano titolare, capo tecnico e segreteria. «🔎 Ispezione»
//     tra le azioni della commessa (finestra m-ispezione, id isp-): ente,
//     data, esito, verbale (PDF o foto nel faldone della commessa),
//     prescrizioni con scadenza. Riquadro «🔎 Ispezioni» nella commessa
//     (cmd-ispezioni) con «✅ Fatta» / «↩️ Riapri» sulle prescrizioni,
//     «📎 Allega verbale» e (titolare) «Annulla». Cosa tocca a me:
//     prescrizioni aperte scadute o entro 7 giorni (finestra m-prescrizioni).
//   - SOSPENSIONE DEL CSE: SOLO AVVISO. Nella finestra «⏸ Sospendi» (js/90)
//     la casella «⛔ Disposta dal CSE» con il verbale; alla ripresa il verbale
//     di ripresa (facoltativo, si chiede conferma senza). Riquadro della
//     sospensione con «del CSE» e i verbali; nel riquadro della squadra
//     l'avviso rosso, e salvare la squadra chiede conferma.
//   - FALDONE DI CANTIERE per il tecnico della squadra del giorno: «🗂️
//     Faldone di cantiere» nel suo giorno (js/33): POS, attestati della
//     squadra, DUVRI della sede, verbali delle ispezioni e prescrizioni
//     aperte. Sul telefono SOLO col bottone «📥 Tieni sul telefono (7
//     giorni)» (cifrati come gli attestati, js/57); senza rete si aprono le
//     copie. Sul giorno del tecnico l'avviso «⛔ Cantiere sospeso».
// Senza sql/173 (ispezioni_cantiere_attive) nessun bottone né riquadro.

const FALDONE_CANT = { attivo: null, sospesi: {}, letti: 0, aperto: null };
const RUOLI_ISPEZIONI = ['titolare', 'segreteria', 'capo_tecnico'];
const ENTI_ISPEZIONE = { asl: 'ASL', ispettorato: 'Ispettorato del lavoro', cse: 'CSE (coordinatore sicurezza)', vigili_fuoco: 'Vigili del fuoco', committente: 'Committente', altro: 'Altro ente' };
const ESITI_ISPEZIONE = { regolare: '✅ Tutto regolare', prescrizioni: '📋 Con prescrizioni', sospensione: '⛔ Sospensione dei lavori' };

async function verificaIspezioniDisponibili() {
  if (FALDONE_CANT.attivo !== null) return FALDONE_CANT.attivo;
  if (typeof ROLE === 'undefined' || !ROLE) return false;   // prima dell'accesso non si decide
  if (!RUOLI_ISPEZIONI.concat(['tecnico']).includes(ROLE)) { FALDONE_CANT.attivo = false; return false; }
  try {
    const { data, error } = await db.rpc('ispezioni_cantiere_attive');
    if (!error) FALDONE_CANT.attivo = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883') FALDONE_CANT.attivo = false;   // sql/173 non c'è
    else return false;   // errore passeggero (o senza rete e mai letto): si riprova
  } catch (e) { return false; }
  return FALDONE_CANT.attivo;
}
(function attendiAccessoIspezioni() {
  const t = setInterval(function() {
    if (typeof ROLE === 'undefined' || !ROLE) return;
    clearInterval(t);
    verificaIspezioniDisponibili().then(function(ok) {
      if (ok && ROLE === 'tecnico' && typeof caricaMieiCantieriDashboard === 'function' && ge('tec-miei-cantieri') && ge('tec-miei-cantieri').innerHTML) caricaMieiCantieriDashboard().catch(function() {});
    }).catch(function() {});
  }, 300);
})();

function nomeEnteIspezione(i) {
  return (ENTI_ISPEZIONE[i.ente] || i.ente) + (i.ente_nome ? ' (' + i.ente_nome + ')' : '');
}

function finestraIspezioni(id, larghezza) {
  let el = ge(id);
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = id;
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:' + (larghezza || 620) + 'px"><button class="x" onclick="closeM(\'' + id + '\')">×</button><div data-corpo></div></div>';
  return el.querySelector('[data-corpo]');
}

// Carica un file nel faldone della commessa: id del documento (null se errore)
async function caricaVerbaleFaldone(commessaId, file, nota) {
  if (!file) return null;
  if (file.size > 20 * 1024 * 1024) { toast('Il verbale è troppo grande (al massimo 20 MB)', 'err'); return undefined; }
  const nome = String(file.name || 'verbale').replace(/[^0-9A-Za-z._-]+/g, '-').slice(-120) || 'verbale';
  const path = commessaId + '/faldone/' + Date.now() + '_' + nome;
  const up = await db.storage.from('commesse-documenti').upload(path, file, { upsert: false, contentType: file.type || 'application/octet-stream' });
  if (up.error) { toast('Verbale non caricato: ' + up.error.message, 'err'); return undefined; }
  const rd = await db.rpc('registra_documento_commessa', { p_commessa_id: commessaId, p_cartella: 'faldone', p_storage_path: path, p_nome_file: nome, p_nota: nota || null });
  if (rd.error) { await db.storage.from('commesse-documenti').remove([path]); toast('Verbale non salvato nel faldone: ' + rd.error.message, 'err'); return undefined; }
  return rd.data;
}

// ── Ispezione: registrazione ───────────────────────────────────────────
function apriNuovaIspezione(commessaId, codice) {
  const corpo = finestraIspezioni('m-ispezione', 640);
  corpo.innerHTML = '<h3>🔎 Ispezione in cantiere</h3>' +
    '<div style="font-size:13px;color:var(--m);margin-bottom:8px">Commessa ' + esc(codice || '') + '</div>' +
    '<input type="hidden" id="isp-commessa" value="' + esc(commessaId) + '">' +
    '<div class="fg"><label>Chi ha fatto l\'ispezione</label><select id="isp-ente">' +
      Object.keys(ENTI_ISPEZIONE).map(function(k) { return '<option value="' + k + '">' + esc(ENTI_ISPEZIONE[k]) + '</option>'; }).join('') + '</select></div>' +
    '<div class="fg"><label>Nome dell\'ufficio o dell\'ispettore (facoltativo; obbligatorio con «Altro ente»)</label><input type="text" id="isp-ente-nome" maxlength="200"></div>' +
    '<div class="fg"><label>Data</label><input type="date" id="isp-data" value="' + dataLocaleISO(new Date()) + '" max="' + dataLocaleISO(new Date()) + '"></div>' +
    '<div class="fg"><label>Esito</label><select id="isp-esito" onchange="mostraPrescrizioniIspezione()">' +
      Object.keys(ESITI_ISPEZIONE).map(function(k) { return '<option value="' + k + '">' + esc(ESITI_ISPEZIONE[k]) + '</option>'; }).join('') + '</select></div>' +
    '<div id="isp-sospensione-nota" class="al2 w" style="display:none;margin:6px 0">Se i lavori sono sospesi, segna anche «⏸ Sospendi» sulla commessa con la casella «⛔ Disposta dal CSE» o dall\'ente.</div>' +
    '<div id="isp-prescrizioni-box" style="display:none"><label style="font-size:13px;font-weight:700">Prescrizioni</label><div id="isp-prescrizioni"></div>' +
      '<button type="button" class="btn sm" onclick="aggiungiPrescrizioneIspezione()">+ Prescrizione</button></div>' +
    '<div class="fg" style="margin-top:8px"><label>Note (facoltative)</label><textarea id="isp-nota" maxlength="2000" rows="2"></textarea></div>' +
    '<div class="fg"><label>Verbale (PDF o foto, facoltativo: si può allegare dopo)</label><input type="file" id="isp-verbale" accept="application/pdf,image/*"></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button class="btn" onclick="closeM(\'m-ispezione\')">Annulla</button>' +
    '<button class="btn p" id="isp-salva" onclick="salvaNuovaIspezione()">Salva l\'ispezione</button></div>';
  openM('m-ispezione');
}

function mostraPrescrizioniIspezione() {
  const esito = v('isp-esito');
  ge('isp-prescrizioni-box').style.display = esito === 'regolare' ? 'none' : '';
  ge('isp-sospensione-nota').style.display = esito === 'sospensione' ? '' : 'none';
  if (esito === 'prescrizioni' && !document.querySelectorAll('#isp-prescrizioni [data-prescrizione]').length) aggiungiPrescrizioneIspezione();
}

function aggiungiPrescrizioneIspezione() {
  ge('isp-prescrizioni').insertAdjacentHTML('beforeend', '<div data-prescrizione style="display:flex;gap:6px;margin-bottom:6px;flex-wrap:wrap">' +
    '<input type="text" maxlength="1000" placeholder="Cosa va fatto" style="flex:1;min-width:180px" data-testo>' +
    '<input type="date" title="Entro il" data-scadenza min="' + dataLocaleISO(new Date()) + '">' +
    '<button type="button" class="btn sm" onclick="this.parentElement.remove()" title="Togli">×</button></div>');
}

async function salvaNuovaIspezione() {
  const commessaId = v('isp-commessa');
  const esito = v('isp-esito');
  const prescrizioni = esito === 'regolare' ? [] : Array.from(document.querySelectorAll('#isp-prescrizioni [data-prescrizione]')).map(function(r) {
    return { testo: (r.querySelector('[data-testo]').value || '').trim(), scadenza: r.querySelector('[data-scadenza]').value || null };
  }).filter(function(p) { return p.testo; });
  if (esito === 'prescrizioni' && !prescrizioni.length) { toast('Scrivi almeno una prescrizione', 'err'); return; }
  if (v('isp-ente') === 'altro' && (v('isp-ente-nome') || '').trim().length < 2) { toast('Scrivi quale ente', 'err'); return; }
  const btn = ge('isp-salva');
  if (btn) btn.disabled = true;
  try {
    const file = ge('isp-verbale').files[0];
    const doc = await caricaVerbaleFaldone(commessaId, file, 'Verbale di ispezione ' + (ENTI_ISPEZIONE[v('isp-ente')] || '') + ' del ' + fd(v('isp-data')));
    if (doc === undefined) return;
    const { error } = await db.rpc('registra_ispezione_cantiere', {
      p_commessa_id: commessaId, p_ente: v('isp-ente'), p_ente_nome: (v('isp-ente-nome') || '').trim() || null,
      p_data: v('isp-data') || null, p_esito: esito, p_nota: (v('isp-nota') || '').trim() || null,
      p_verbale_documento_id: doc || null, p_prescrizioni: prescrizioni
    });
    if (error) { toast('Ispezione non salvata: ' + error.message, 'err'); return; }
    closeM('m-ispezione');
    toast('Ispezione salvata' + (prescrizioni.length ? ': ' + prescrizioni.length + (prescrizioni.length === 1 ? ' prescrizione al capo tecnico' : ' prescrizioni al capo tecnico') : ''), 'ok');
    await caricaIspezioniCommessa(commessaId);
  } finally { if (btn) btn.disabled = false; }
}

// ── Riquadro nella commessa ─────────────────────────────────────────────
function htmlPrescrizioneIspezione(p, conBottoni) {
  const oggi = dataLocaleISO(new Date());
  const scaduta = !p.fatta_il && p.scadenza && p.scadenza < oggi;
  return '<div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;padding:4px 0;border-top:1px dashed var(--b, #e5e7eb)" data-prescrizione-id="' + esc(p.id || '') + '">' +
    '<div style="font-size:13px">' + (p.fatta_il ? '✅ <s>' + esc(p.testo) + '</s>' : '📋 ' + esc(p.testo)) +
      (p.scadenza ? ' · <span' + (scaduta ? ' style="color:var(--r, #dc2626);font-weight:700"' : '') + '>entro il ' + esc(fd(p.scadenza)) + (scaduta ? ' (scaduta)' : '') + '</span>' : '') +
      (p.fatta_il ? '<div style="font-size:11px;color:var(--m)">Fatta il ' + esc(new Date(p.fatta_il).toLocaleDateString('it-IT')) + (p.fatta_da_nome ? ' da ' + esc(p.fatta_da_nome) : '') + (p.nota ? ': ' + esc(p.nota) : '') + '</div>' : '') + '</div>' +
    (conBottoni ? (p.fatta_il
      ? '<button class="btn sm" onclick="segnaPrescrizioneIspezione(\'' + esc(p.id) + '\', false)">↩️ Riapri</button>'
      : '<button class="btn sm p" onclick="segnaPrescrizioneIspezione(\'' + esc(p.id) + '\', true)">✅ Fatta</button>') : '') + '</div>';
}

async function caricaIspezioniCommessa(commessaId) {
  let box = ge('cmd-ispezioni');
  if (!box) {
    const dopo = ge('cmd-eventi');
    if (!dopo) return;
    dopo.insertAdjacentHTML('afterend', '<div id="cmd-ispezioni"></div>');
    box = ge('cmd-ispezioni');
  }
  box.innerHTML = '';
  if (!RUOLI_ISPEZIONI.includes(ROLE) || !(await verificaIspezioniDisponibili())) return;
  const { data, error } = await db.from('ispezioni_cantiere')
    .select('id, ente, ente_nome, ispezione_il, esito, nota, registrata_da_nome, annullata_il, annullata_nota, verbale:commesse_documenti(nome_file, storage_path), ispezioni_prescrizioni(id, testo, scadenza, fatta_il, fatta_da_nome, nota)')
    .eq('commessa_id', commessaId).order('ispezione_il', { ascending: false });
  if (commessaApertaId && commessaApertaId !== commessaId) return;
  if (error) { box.innerHTML = '<div class="al2 e">Ispezioni non caricate: ' + esc(error.message) + '</div>'; return; }
  if (!(data || []).length) return;
  box.innerHTML = '<div class="card"><div style="font-size:14px;font-weight:700">🔎 Ispezioni (' + data.length + ')</div>' + data.map(function(i) {
    const prescr = (i.ispezioni_prescrizioni || []).slice().sort(function(a, b) { return String(a.scadenza || '9').localeCompare(String(b.scadenza || '9')); });
    const aperte = prescr.filter(function(p) { return !p.fatta_il; }).length;
    return '<div style="padding:8px 0;border-top:1px solid var(--b, #e5e7eb)' + (i.annullata_il ? ';opacity:.6' : '') + '" data-ispezione="' + esc(i.id) + '">' +
      '<div style="font-size:13px"><b>' + esc(nomeEnteIspezione(i)) + '</b> · ' + esc(fd(i.ispezione_il)) + ' · ' + esc(ESITI_ISPEZIONE[i.esito] || i.esito) +
        (aperte && !i.annullata_il ? ' · <span class="bx bwarn">' + aperte + (aperte === 1 ? ' prescrizione aperta' : ' prescrizioni aperte') + '</span>' : '') +
        (i.annullata_il ? ' · <span class="bx bgray">Annullata' + (i.annullata_nota ? ': ' + esc(i.annullata_nota) : '') + '</span>' : '') + '</div>' +
      (i.nota ? '<div style="font-size:12px;white-space:pre-wrap">' + esc(i.nota) + '</div>' : '') +
      '<div style="font-size:12px;color:var(--m)">Registrata da ' + esc(i.registrata_da_nome || '—') + '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin:4px 0">' +
        (i.verbale ? '<button class="btn sm" data-path="' + esc(i.verbale.storage_path) + '" onclick="apriFileCantiere(\'commesse-documenti\', this.dataset.path)">📄 Verbale</button>'
          : (!i.annullata_il ? '<button class="btn sm" onclick="allegaVerbaleIspezione(\'' + esc(i.id) + '\', \'' + esc(commessaId) + '\')">📎 Allega verbale</button>' : '')) +
        (ROLE === 'titolare' && !i.annullata_il ? '<button class="btn sm" onclick="annullaIspezione(\'' + esc(i.id) + '\', \'' + esc(commessaId) + '\')">Annulla</button>' : '') + '</div>' +
      prescr.map(function(p) { return htmlPrescrizioneIspezione(p, !i.annullata_il); }).join('') + '</div>';
  }).join('') + '</div>';
}

async function segnaPrescrizioneIspezione(id, fatta) {
  let nota = null;
  if (fatta) {
    nota = prompt('Prescrizione fatta. Nota (facoltativa, es. cosa è stato fatto):', '');
    if (nota === null) return;
  } else if (!confirm('Riaprire la prescrizione? Torna l\'avviso al capo tecnico.')) return;
  const { error } = await db.rpc('segna_prescrizione_ispezione', { p_prescrizione_id: id, p_fatta: fatta, p_nota: nota || null });
  if (error) { toast('Non salvato: ' + error.message, 'err'); return; }
  toast(fatta ? 'Prescrizione fatta' : 'Prescrizione riaperta', 'ok');
  if (commessaApertaId) await caricaIspezioniCommessa(commessaApertaId);
  if (ge('m-prescrizioni') && ge('m-prescrizioni').classList.contains('on')) await apriPrescrizioniAperte();
}

function allegaVerbaleIspezione(ispezioneId, commessaId) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/pdf,image/*';
  input.onchange = async function() {
    const doc = await caricaVerbaleFaldone(commessaId, input.files[0], 'Verbale di ispezione');
    if (!doc) return;
    const { error } = await db.rpc('allega_verbale_ispezione', { p_ispezione_id: ispezioneId, p_documento_id: doc });
    if (error) { toast('Verbale non allegato: ' + error.message, 'err'); return; }
    toast('Verbale allegato', 'ok');
    await caricaIspezioniCommessa(commessaId);
  };
  input.click();
}

async function annullaIspezione(ispezioneId, commessaId) {
  const nota = prompt('Annullare l\'ispezione? Resta nel registro, si chiudono i suoi avvisi.\nPerché (obbligatorio):', '');
  if (nota === null) return;
  if (nota.trim().length < 3) { toast('Scrivi perché la annulli', 'err'); return; }
  const { error } = await db.rpc('annulla_ispezione_cantiere', { p_ispezione_id: ispezioneId, p_nota: nota.trim() });
  if (error) { toast('Non annullata: ' + error.message, 'err'); return; }
  toast('Ispezione annullata', 'ok');
  await caricaIspezioniCommessa(commessaId);
}

if (typeof registraAzioneScheda === 'function') {
  registraAzioneScheda('commessa', {
    codice: 'ispezione', etichetta: '🔎 Ispezione', ruoli: RUOLI_ISPEZIONI,
    quando: function(c) { return FALDONE_CANT.attivo === true && c.stato !== 'annullata'; },
    esegui: function(c) { return apriNuovaIspezione(c.id, c.codice); }
  });
}

if (typeof caricaSchedaCommessa === 'function') {
  const caricaSchedaCommessaSenzaIspezioni = caricaSchedaCommessa;
  // eslint-disable-next-line no-global-assign
  caricaSchedaCommessa = async function(commessaId) {
    try { await verificaIspezioniDisponibili(); } catch (e) { /* senza */ }
    const esito = await caricaSchedaCommessaSenzaIspezioni.apply(this, arguments);
    try { await caricaIspezioniCommessa(commessaId); } catch (e) { console.warn('Ispezioni:', e); }
    try { await segnaSospensioneCse(commessaId); } catch (e) { console.warn('Sospensione del CSE:', e); }
    return esito;
  };
}

// ── Prescrizioni aperte (Cosa tocca a me) ─────────────────────────────
function limitePrescrizioni() { const d = new Date(); d.setDate(d.getDate() + 7); return dataLocaleISO(d); }

async function apriPrescrizioniAperte() {
  const corpo = finestraIspezioni('m-prescrizioni', 680);
  corpo.innerHTML = '<h3>📋 Prescrizioni delle ispezioni aperte</h3><div style="font-size:13px;color:var(--m)">Caricamento…</div>';
  openM('m-prescrizioni');
  const { data, error } = await db.from('ispezioni_prescrizioni')
    .select('id, testo, scadenza, fatta_il, ispezioni_cantiere!inner(ente, ente_nome, ispezione_il, annullata_il, commessa_id, commesse(codice, titolo))')
    .is('fatta_il', null).is('ispezioni_cantiere.annullata_il', null).order('scadenza', { ascending: true, nullsFirst: false });
  if (error) { corpo.innerHTML = '<h3>📋 Prescrizioni delle ispezioni aperte</h3><div class="al2 e">' + esc(error.message) + '</div>'; return; }
  corpo.innerHTML = '<h3>📋 Prescrizioni delle ispezioni aperte</h3>' + ((data || []).length ? data.map(function(p) {
    const i = p.ispezioni_cantiere || {};
    const c = i.commesse || {};
    return '<div style="padding:6px 0;border-top:1px solid var(--b, #e5e7eb)"><div style="font-size:12px;color:var(--m)">Commessa <a href="#" onclick="event.preventDefault();closeM(\'m-prescrizioni\');openCommessaDetail(\'' + esc(i.commessa_id) + '\')">' + esc(c.codice || '') + '</a>' +
      (c.titolo ? ' · ' + esc(c.titolo) : '') + ' · ' + esc(nomeEnteIspezione(i)) + ' del ' + esc(fd(i.ispezione_il)) + '</div>' + htmlPrescrizioneIspezione(p, true) + '</div>';
  }).join('') : '<div class="al2 i">Nessuna prescrizione aperta.</div>');
}

if (typeof registraFonteToccaAMe === 'function') {
  registraFonteToccaAMe({
    id: 'prescrizioni-ispezioni', ruoli: ['titolare', 'capo_tecnico'], icona: '📋', priorita: 6,
    titolo: 'Prescrizioni delle ispezioni scadute o in scadenza (7 giorni)',
    vai: function() { apriPrescrizioniAperte(); },
    conta: async function() {
      if (!(await verificaIspezioniDisponibili())) return null;
      const { count, error } = await db.from('ispezioni_prescrizioni').select('id, ispezioni_cantiere!inner(annullata_il)', { count: 'exact', head: true })
        .is('fatta_il', null).is('ispezioni_cantiere.annullata_il', null).lte('scadenza', limitePrescrizioni());
      return error ? null : (count || 0);
    }
  });
}

if (typeof registraAzioneRapidaAvviso === 'function') {
  registraAzioneRapidaAvviso('prescrizione_ispezione', {
    etichetta: '✅ Fatta',
    puo: function(a) { return !!a.rif_id && RUOLI_ISPEZIONI.includes(ROLE); },
    fai: function(a) { closeM('m-avvisi'); return segnaPrescrizioneIspezione(a.rif_id, true); }
  });
  registraAzioneRapidaAvviso('ispezione_cantiere', {
    etichetta: '🔎 Apri le prescrizioni',
    puo: function(a) { return RUOLI_ISPEZIONI.includes(ROLE); },
    fai: function() { closeM('m-avvisi'); return apriPrescrizioniAperte(); }
  });
}

// ── Sospensione del CSE (finestre di js/90) ─────────────────────────────
if (typeof apriSospendiCommessa === 'function') {
  const apriSospendiCommessaSenzaCse = apriSospendiCommessa;
  // eslint-disable-next-line no-global-assign
  apriSospendiCommessa = function(id) {
    const esito = apriSospendiCommessaSenzaCse.apply(this, arguments);
    const vecchio = ge('sco-cse-box');
    if (vecchio) vecchio.remove();
    const motivo = ge('sco-motivo');
    if (FALDONE_CANT.attivo === true && motivo) {
      const fg = motivo.closest('.fg') || motivo.parentElement;
      fg.insertAdjacentHTML('afterend', '<div id="sco-cse-box" class="fg">' +
        '<label style="display:flex;gap:6px;align-items:center;font-weight:700"><input type="checkbox" id="sco-cse" onchange="ge(\'sco-cse-file\').style.display=this.checked?\'\':\'none\'"> ⛔ Disposta dal CSE (o da un ente di controllo)</label>' +
        '<div id="sco-cse-file" style="display:none;margin-top:4px"><div style="font-size:12px;color:var(--m)">Verbale di sospensione (PDF o foto, facoltativo). Avviso urgente a titolare, capo tecnico e alle squadre già organizzate.</div>' +
        '<input type="file" id="sco-cse-verbale" accept="application/pdf,image/*"></div></div>');
    }
    return esito;
  };
}

if (typeof salvaSospendiCommessa === 'function') {
  const salvaSospendiCommessaSenzaCse = salvaSospendiCommessa;
  // eslint-disable-next-line no-global-assign
  salvaSospendiCommessa = async function() {
    if (!ge('sco-cse') || !ge('sco-cse').checked) return salvaSospendiCommessaSenzaCse.apply(this, arguments);
    const id = ge('sco-id').value;
    const motivo = (ge('sco-motivo').value || '').trim();
    if (motivo.length < 3) { toast('Scrivi il motivo della sospensione', 'err'); return; }
    const doc = await caricaVerbaleFaldone(id, ge('sco-cse-verbale').files[0], 'Verbale di sospensione del CSE');
    if (doc === undefined) return;
    const { error } = await db.rpc('sospendi_commessa_cse', { p_commessa_id: id, p_motivo: motivo, p_ripresa_prevista: ge('sco-ripresa').value || null, p_verbale_documento_id: doc || null });
    if (error) { toast('Commessa non sospesa: ' + error.message, 'err'); return; }
    closeM('m-sospendi-commessa');
    if (typeof SOSP !== 'undefined') SOSP.letto = 0;
    toast('Commessa sospesa dal CSE: avviso urgente inviato', 'ok');
    if (typeof caricaSchedaCommessa === 'function' && commessaApertaId === id) await caricaSchedaCommessa(id);
  };
}

if (typeof riprendiCommessa === 'function') {
  const riprendiCommessaSenzaCse = riprendiCommessa;
  // eslint-disable-next-line no-global-assign
  riprendiCommessa = async function(id, codice) {
    const s = typeof SOSP !== 'undefined' ? SOSP.corrente : null;
    if (!s || !s.cse || FALDONE_CANT.attivo !== true) return riprendiCommessaSenzaCse.apply(this, arguments);
    const corpo = finestraIspezioni('m-ripresa-cse', 520);
    corpo.innerHTML = '<h3>▶️ Riprendi la commessa ' + esc(codice || '') + '</h3>' +
      '<div class="al2 w" style="margin:6px 0">La sospensione è del CSE: allega il <b>verbale di ripresa</b>.</div>' +
      '<div class="fg"><label>Verbale di ripresa (PDF o foto)</label><input type="file" id="rcse-verbale" accept="application/pdf,image/*"></div>' +
      '<div class="fg"><label>Nota (facoltativa)</label><input type="text" id="rcse-nota" maxlength="500"></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn" onclick="closeM(\'m-ripresa-cse\')">Annulla</button>' +
      '<button class="btn p" id="rcse-salva" data-id="' + esc(id) + '" data-sosp="' + esc(s.id) + '" onclick="salvaRipresaCse(this)">Riprendi</button></div>';
    openM('m-ripresa-cse');
  };
}

async function salvaRipresaCse(btn) {
  const id = btn.dataset.id;
  const file = ge('rcse-verbale').files[0];
  if (!file && !confirm('Riprendere senza il verbale di ripresa del CSE?\nSi può allegare dopo dal riquadro della sospensione… ma solo finché è aperta: meglio allegarlo ora.')) return;
  btn.disabled = true;
  try {
    let doc = null;
    if (file) { doc = await caricaVerbaleFaldone(id, file, 'Verbale di ripresa del CSE'); if (doc === undefined) return; }
    const { error } = await db.rpc('riprendi_commessa', { p_commessa_id: id, p_nota: (v('rcse-nota') || '').trim() || null });
    if (error) { toast('Commessa non ripresa: ' + error.message, 'err'); return; }
    if (doc) {
      const r = await db.rpc('allega_verbale_sospensione', { p_sospensione_id: btn.dataset.sosp, p_ripresa: true, p_documento_id: doc });
      if (r.error) toast('Commessa ripresa, ma il verbale non è stato collegato: ' + r.error.message, 'warn');
    }
    closeM('m-ripresa-cse');
    if (typeof SOSP !== 'undefined') SOSP.letto = 0;
    toast('Commessa ripresa', 'ok');
    if (typeof caricaSchedaCommessa === 'function' && commessaApertaId === id) await caricaSchedaCommessa(id);
  } finally { btn.disabled = false; }
}

// il segno «del CSE» si legge insieme alla sospensione aperta (prima della squadra)
if (typeof leggiSospensioneCommessa === 'function') {
  const leggiSospensioneCommessaSenzaCse = leggiSospensioneCommessa;
  // eslint-disable-next-line no-global-assign
  leggiSospensioneCommessa = async function(commessaId) {
    const s = await leggiSospensioneCommessaSenzaCse.apply(this, arguments);
    if (!s || FALDONE_CANT.attivo !== true) return s;
    try {
      const { data } = await db.from('commesse_sospensioni')
        .select('cse, verbale:commesse_documenti!commesse_sospensioni_verbale_documento_id_fkey(nome_file, storage_path)')
        .eq('id', s.id).maybeSingle();
      if (data && SOSP.corrente === s) { s.cse = !!data.cse; s.verbale = data.verbale || null; }
    } catch (e) { /* senza il segno */ }
    return s;
  };
}

// riquadro della sospensione (js/90): «del CSE» e il verbale
async function segnaSospensioneCse(commessaId) {
  if (typeof SOSP === 'undefined' || !SOSP.corrente || SOSP.commessaId !== commessaId || !SOSP.corrente.cse) return;
  const sp = SOSP.corrente;
  const riquadro = document.querySelector('#cmd-sospensione [data-sospensione]');
  if (!riquadro || riquadro.querySelector('[data-cse]')) return;
  riquadro.classList.remove('w'); riquadro.classList.add('e');
  riquadro.insertAdjacentHTML('afterbegin', '<div data-cse style="font-weight:700">⛔ Sospensione disposta dal CSE: prima di tornare in cantiere serve il verbale di ripresa.</div>');
  riquadro.insertAdjacentHTML('beforeend', '<div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap">' + (sp.verbale
    ? '<button class="btn sm" data-path="' + esc(sp.verbale.storage_path) + '" onclick="apriFileCantiere(\'commesse-documenti\', this.dataset.path)">📄 Verbale di sospensione</button>'
    : (['titolare', 'capo_tecnico'].includes(ROLE) ? '<button class="btn sm" onclick="allegaVerbaleSospensione(\'' + esc(sp.id) + '\', \'' + esc(commessaId) + '\')">📎 Allega il verbale di sospensione</button>' : '')) + '</div>');
}

function allegaVerbaleSospensione(sospensioneId, commessaId) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/pdf,image/*';
  input.onchange = async function() {
    const doc = await caricaVerbaleFaldone(commessaId, input.files[0], 'Verbale di sospensione del CSE');
    if (!doc) return;
    const { error } = await db.rpc('allega_verbale_sospensione', { p_sospensione_id: sospensioneId, p_ripresa: false, p_documento_id: doc });
    if (error) { toast('Verbale non allegato: ' + error.message, 'err'); return; }
    toast('Verbale allegato', 'ok');
    if (typeof caricaSchedaCommessa === 'function' && commessaApertaId === commessaId) await caricaSchedaCommessa(commessaId);
  };
  input.click();
}

// Squadra: avviso sulla commessa sospesa (solo avviso, si salva con conferma)
function sospensioneSquadraAperta(commessa) {
  return typeof SOSP !== 'undefined' && commessa && SOSP.corrente && SOSP.commessaId === commessa.id && !['chiusa', 'annullata'].includes(commessa.stato) ? SOSP.corrente : null;
}
if (typeof htmlGiornoSquadra === 'function') {
  const htmlGiornoSquadraSenzaSospensione = htmlGiornoSquadra;
  // eslint-disable-next-line no-global-assign
  htmlGiornoSquadra = function(s, g) {
    const html = htmlGiornoSquadraSenzaSospensione.apply(this, arguments);
    const sp = sospensioneSquadraAperta(s && s.commessa);
    if (!sp || !g || g.data < dataLocaleISO(new Date())) return html;
    return '<div class="al2 ' + (sp.cse ? 'e' : 'w') + '" style="margin:6px 0 2px" data-sq-sospesa>' + (sp.cse ? '⛔ <b>Sospesa dal CSE</b>: in cantiere solo dopo il verbale di ripresa.' : '⏸ <b>Commessa sospesa</b>.') +
      ' Motivo: ' + esc(sp.motivo) + '</div>' + html;
  };
}
if (typeof salvaGiornoSquadra === 'function') {
  const salvaGiornoSquadraSenzaSospensione = salvaGiornoSquadra;
  // eslint-disable-next-line no-global-assign
  salvaGiornoSquadra = async function() {
    const sp = sospensioneSquadraAperta(typeof squadraAperta !== 'undefined' && squadraAperta ? squadraAperta.commessa : null);
    if (sp && sp.cse && !confirm('La commessa è sospesa dal CSE (' + sp.motivo + ').\nIn cantiere si torna solo dopo il verbale di ripresa.\n\nOrganizzare la squadra lo stesso?')) return;
    return salvaGiornoSquadraSenzaSospensione.apply(this, arguments);
  };
}

// ── Tecnico: cantieri sospesi e faldone di cantiere ─────────────────────
async function leggiMieSospensioniCantiere() {
  if (ROLE !== 'tecnico' || FALDONE_CANT.attivo !== true) return;
  if (FALDONE_CANT.letti && Date.now() - FALDONE_CANT.letti < 120000) return;
  try {
    const { data, error } = await db.rpc('mie_sospensioni_cantiere');
    if (error) return;
    const m = {};
    (data || []).forEach(function(x) { if (x.codice) m[x.codice] = x; });
    FALDONE_CANT.sospesi = m;
    FALDONE_CANT.letti = Date.now();
  } catch (e) { /* niente */ }
}
if (typeof leggiMieiGiorniCantiere === 'function') {
  const leggiMieiGiorniCantiereSenzaSospesi = leggiMieiGiorniCantiere;
  // eslint-disable-next-line no-global-assign
  leggiMieiGiorniCantiere = async function() {
    const r = await leggiMieiGiorniCantiereSenzaSospesi.apply(this, arguments);
    try { await leggiMieSospensioniCantiere(); } catch (e) { /* senza */ }
    return r;
  };
}
// chiamata da js/33 (htmlGiornoCantiereTecnico)
function htmlSospensioneGiornoTecnico(codice) {
  const sp = codice && FALDONE_CANT.sospesi[codice];
  if (!sp) return '';
  return '<div class="al2 ' + (sp.cse ? 'e' : 'w') + '" style="margin:4px 0" data-tec-sospeso>' + (sp.cse ? '⛔ <b>Cantiere sospeso dal CSE</b>: non andare finché il capo tecnico non conferma la ripresa.' : '⏸ <b>Commessa sospesa</b>: senti il capo tecnico prima di andare.') +
    ' Motivo: ' + esc(sp.motivo) + '</div>';
}

// file del faldone: chiave sul telefono (gli attestati come in js/57)
function chiaveFaldone(bucket, path) { return bucket === BUCKET_TEAM_SUBAPPALTI ? path : bucket + ':' + path; }

function voceFaldone(bucket, path, nome, dettaglio) {
  if (!path) return '<div class="sq-tec-campo" style="font-size:13px">🔒 ' + esc(nome) + (dettaglio ? ' <span style="color:var(--m)">· ' + esc(dettaglio) + '</span>' : '') + ' <span style="font-size:11px;color:var(--m)">(riservato: lo ha l\'ufficio)</span></div>';
  return '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;padding:3px 0">' +
    '<div style="font-size:13px">' + esc(nome) + (dettaglio ? ' <span style="color:var(--m)">· ' + esc(dettaglio) + '</span>' : '') + '</div>' +
    '<button class="btn sm" data-faldone-file data-bucket="' + esc(bucket) + '" data-path="' + esc(path) + '" data-nome="' + esc(nome) + '" onclick="apriFileFaldone(this)">Apri</button></div>';
}

function htmlFaldoneCantiere(d) {
  const sez = function(titolo, corpo) { return '<div style="margin-top:10px"><div style="font-size:14px;font-weight:700;margin-bottom:2px">' + titolo + '</div>' + corpo + '</div>'; };
  const vuoto = function(t) { return '<div style="font-size:13px;color:var(--m)">' + t + '</div>'; };
  let html = '';
  if (d.sospensione) {
    html += '<div class="al2 ' + (d.sospensione.cse ? 'e' : 'w') + '" style="margin:6px 0">' + (d.sospensione.cse ? '⛔ <b>Cantiere sospeso dal CSE</b>' : '⏸ <b>Commessa sospesa</b>') + ': ' + esc(d.sospensione.motivo) +
      (d.sospensione.ripresa_prevista ? '. Ripresa prevista il ' + esc(fd(d.sospensione.ripresa_prevista)) : '') + '.</div>' +
      (d.sospensione.verbale_path ? voceFaldone('commesse-documenti', d.sospensione.verbale_path, '📄 Verbale di sospensione') : '');
  }
  html += sez('🦺 POS', d.pos ? voceFaldone('commesse-documenti', d.pos.storage_path, '📄 POS revisione ' + d.pos.revisione, d.pos.inviato_il ? 'inviato il ' + fd(d.pos.inviato_il) : 'non ancora inviato') : vuoto('POS non ancora fatto: chiedi al capo tecnico.'));
  html += sez('🪪 Attestati della squadra', (d.attestati || []).length ? d.attestati.map(function(a) {
    const nome = a.persona + ' – ' + (typeof nomeDocumentoTS === 'function' ? nomeDocumentoTS(a) : String(a.tipo || '').replace(/_/g, ' ') + (a.descrizione ? ' (' + a.descrizione + ')' : ''));
    return voceFaldone(BUCKET_TEAM_SUBAPPALTI, a.storage_path, nome, a.data_scadenza ? 'fino al ' + fd(a.data_scadenza) : '');
  }).join('') : vuoto('Nessun attestato con il file.'));
  html += sez('🛡️ DUVRI della sede', d.duvri ? voceFaldone('documenti-clienti', d.duvri.storage_path, '📄 ' + (d.duvri.tipo === 'informativa_rischi' ? 'Informativa rischi' : 'DUVRI'), d.duvri.data_scadenza ? 'fino al ' + fd(d.duvri.data_scadenza) : '') : vuoto('Nessun DUVRI per questa sede.'));
  html += sez('🔎 Ispezioni', (d.ispezioni || []).length ? d.ispezioni.map(function(i) {
    return '<div style="padding:4px 0;border-top:1px dashed var(--b, #e5e7eb)"><div style="font-size:13px"><b>' + esc(nomeEnteIspezione(i)) + '</b> · ' + esc(fd(i.ispezione_il)) + ' · ' + esc(ESITI_ISPEZIONE[i.esito] || i.esito) + '</div>' +
      (i.verbale_path ? voceFaldone('commesse-documenti', i.verbale_path, '📄 Verbale') : '') +
      (i.prescrizioni_aperte || []).map(function(p) { return '<div style="font-size:12px">📋 ' + esc(p.testo) + (p.scadenza ? ' · entro il ' + esc(fd(p.scadenza)) : '') + '</div>'; }).join('') + '</div>';
  }).join('') : vuoto('Nessuna ispezione.'));
  return html;
}

async function apriFaldoneCantiere(giornoId) {
  if (!giornoId || !(await verificaIspezioniDisponibili())) return;
  const corpo = finestraIspezioni('m-faldone-cantiere', 620);
  corpo.innerHTML = '<h3>🗂️ Faldone di cantiere</h3><div style="font-size:13px;color:var(--m)">Caricamento…</div>';
  openM('m-faldone-cantiere');
  const { data, error } = await db.rpc('faldone_cantiere_giorno', { p_giorno_id: giornoId });
  if (error || !data) {
    corpo.innerHTML = '<h3>🗂️ Faldone di cantiere</h3><div class="al2 e">' + (typeof senzaRete === 'function' && senzaRete()
      ? 'Senza rete: il faldone di questo giorno non è sul telefono. Aprilo una volta con la rete e tocca «📥 Tieni sul telefono».'
      : 'Faldone non disponibile: ' + esc((error && error.message) || '')) + '</div>';
    return;
  }
  FALDONE_CANT.aperto = data;
  corpo.innerHTML = '<h3>🗂️ Faldone di cantiere</h3><div style="font-size:13px;color:var(--m)">Commessa ' + esc(data.codice || '') + (data.titolo ? ' · ' + esc(data.titolo) : '') + ' · ' + esc(fd(data.data)) + '</div>' +
    '<div id="mfc-corpo">' + htmlFaldoneCantiere(data) + '</div>' +
    (typeof lettureTelefonoPossibili === 'function' && lettureTelefonoPossibili()
      ? '<div style="margin-top:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="btn p" id="mfc-telefono" onclick="tieniFaldoneSulTelefono()">📥 Tieni sul telefono (7 giorni)</button>' +
        '<span style="font-size:12px;color:var(--m)">Così POS, attestati, DUVRI e verbali si aprono anche senza rete.</span></div>'
      : '');
  decoraFaldoneTelefono();
}

async function decoraFaldoneTelefono() {
  if (typeof attestatoSulTelefono !== 'function') return;
  for (const b of Array.from(document.querySelectorAll('#mfc-corpo [data-faldone-file]'))) {
    try {
      const rec = await attestatoSulTelefono(chiaveFaldone(b.dataset.bucket, b.dataset.path));
      if (rec && Date.now() - rec.salvato_il <= LETTURE_VALIDE_MS && !/📱/.test(b.textContent)) b.textContent = '📱 Apri';
    } catch (e) { /* niente */ }
  }
}

async function apriFileFaldone(btn) {
  const bucket = btn.dataset.bucket, path = btn.dataset.path;
  const chiave = chiaveFaldone(bucket, path);
  const telefono = typeof apriAttestatoDalTelefono === 'function' && typeof lettureTelefonoPossibili === 'function' && lettureTelefonoPossibili();
  if (telefono && typeof senzaRete === 'function' && senzaRete()) {
    const esito = await apriAttestatoDalTelefono(chiave, false);
    if (esito === 'scaduto') toast('La copia sul telefono è di più di 7 giorni fa: aprilo con la rete', 'err');
    else if (esito === 'manca') toast('Senza rete: questo file non è sul telefono (usa «📥 Tieni sul telefono» con la rete)', 'err');
    return;
  }
  const { data, error } = await firmaFile(bucket, path, 3600);
  if (error || !data || !data.signedUrl) {
    if (telefono && error && typeof erroreDiRete === 'function' && erroreDiRete(error) && (await apriAttestatoDalTelefono(chiave, false)) === 'aperto') return;
    toast('Impossibile aprire il file: ' + ((error && error.message) || 'file non disponibile'), 'err');
    return;
  }
  window.open(data.signedUrl, '_blank', 'noopener');
}

async function tieniFaldoneSulTelefono() {
  if (typeof tieniAttestatoSulTelefono !== 'function') return;
  if (typeof senzaRete === 'function' && senzaRete()) { toast('Senza rete: si fa con la rete', 'warn'); return; }
  const btn = ge('mfc-telefono');
  const voci = Array.from(document.querySelectorAll('#mfc-corpo [data-faldone-file]'));
  if (!voci.length) { toast('Nessun file da tenere', 'warn'); return; }
  if (btn) btn.disabled = true;
  let tenuti = 0;
  try {
    for (const b of voci) {
      const { data } = await firmaFile(b.dataset.bucket, b.dataset.path, 600);
      if (data && data.signedUrl && (await tieniAttestatoSulTelefono(chiaveFaldone(b.dataset.bucket, b.dataset.path), b.dataset.nome, data.signedUrl))) tenuti++;
    }
  } finally { if (btn) btn.disabled = false; }
  toast(tenuti === voci.length ? '📥 ' + tenuti + (tenuti === 1 ? ' file sul telefono' : ' file sul telefono') + ': si aprono anche senza rete per 7 giorni'
    : '📥 ' + tenuti + ' di ' + voci.length + ' sul telefono (gli altri non si aprono o sono troppo grandi)', tenuti === voci.length ? 'ok' : 'warn');
  decoraFaldoneTelefono();
}
