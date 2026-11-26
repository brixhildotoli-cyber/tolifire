// ── F19.12 (parte Service) — DUVRI del cliente per sede (sql/169) ─────────
// Scelte di Erika del 26/11: vale il DUVRI o l'informativa sui rischi della
// sede (art. 26), scadenza facoltativa; se manca o è scaduto SOLO AVVISO;
// il tecnico apre solo quello della sede dei suoi interventi; lo caricano
// segreteria, titolare e capo tecnico (lo toglie chi toglie i documenti del
// cliente: titolare e segreteria).
//   - Scheda del cliente, riquadro di ogni sede (js/09 loadSediDetail mette
//     data-duvri-sede): «🛡️ DUVRI: ✅ fino al … / ⚠️ manca», 📄 Apri,
//     ⬆️ Carica (finestra m-duvri-sede), 🗑️.
//   - Ordine di lavoro (m-odl) e intervento del tecnico: calcolaPresidiSede
//     (js/12) avvolta: sopra i presidi il riquadro del DUVRI della sede
//     (duvri_sede_corrente: senza sede l'unica del cliente o la principale).
// File nel bucket documenti-clienti, cartella <cliente>/duvri/.
// Senza sql/169 (duvri_sedi_attivo) non compare niente.

let duvriSediVerificato = null;
const RUOLI_CARICA_DUVRI = ['titolare', 'segreteria', 'capo_tecnico'];
const NOMI_TIPO_DUVRI = { duvri: 'DUVRI', informativa_rischi: 'Informativa rischi' };
const DUVRI_GIORNI_AVVISO = 30;

async function verificaDuvriSediDisponibile() {
  if (duvriSediVerificato !== null) return duvriSediVerificato;
  try {
    const { data, error } = await db.rpc('duvri_sedi_attivo');
    duvriSediVerificato = !error && data === true;
  } catch (e) { duvriSediVerificato = false; }
  return duvriSediVerificato;
}

// { livello: 'ok'|'scade'|'scaduto'|'manca', testo }
function statoDuvri(doc) {
  if (!doc) return { livello: 'manca', testo: '⚠️ Manca il DUVRI (o l\'informativa rischi) della sede' };
  const nome = NOMI_TIPO_DUVRI[doc.tipo] || 'DUVRI';
  const oggi = dataLocaleISO();
  if (doc.data_scadenza && doc.data_scadenza < oggi) return { livello: 'scaduto', testo: '⚠️ ' + nome + ' della sede scaduto il ' + fd(doc.data_scadenza) };
  if (doc.data_scadenza && doc.data_scadenza <= aggiungiGiorniISO(oggi, DUVRI_GIORNI_AVVISO)) return { livello: 'scade', testo: '⏳ ' + nome + ' della sede: scade il ' + fd(doc.data_scadenza) };
  return { livello: 'ok', testo: '✅ ' + nome + ' della sede' + (doc.data_scadenza ? ' fino al ' + fd(doc.data_scadenza) : (doc.data_documento ? ' del ' + fd(doc.data_documento) : '')) };
}

function coloreDuvri(livello) {
  return livello === 'ok' ? 'var(--g)' : (livello === 'scade' ? 'var(--a)' : 'var(--r)');
}

async function apriFileDuvri(path) {
  if (!path) return;
  const { data, error } = await db.storage.from('documenti-clienti').createSignedUrl(path, 3600);
  if (error || !data || !data.signedUrl) { toast('DUVRI non disponibile: ' + ((error && error.message) || 'file non trovato'), 'err'); return; }
  window.open(data.signedUrl, '_blank', 'noopener');
}

// ── Scheda del cliente: riquadro di ogni sede ─────────────────────────
async function caricaDuvriSediCliente(clienteId) {
  const posti = Array.from(document.querySelectorAll('[data-duvri-sede]'));
  if (!posti.length || !clienteId || !(await verificaDuvriSediDisponibile())) return;
  const { data, error } = await db.from('duvri_sedi').select('id, sede_id, tipo, nome_file, storage_path, data_documento, data_scadenza, nota, caricato_da_nome, caricato_il')
    .eq('cliente_id', clienteId).order('caricato_il', { ascending: false });
  if (error) return;   // ruolo che non legge i DUVRI: niente
  const perSede = {};
  (data || []).forEach(function(d) { if (!perSede[d.sede_id]) perSede[d.sede_id] = d; });
  const carica = RUOLI_CARICA_DUVRI.includes(ROLE);
  const togli = ['titolare', 'segreteria'].includes(ROLE);
  posti.forEach(function(el) {
    const doc = perSede[el.dataset.duvriSede] || null;
    const st = statoDuvri(doc);
    el.innerHTML = '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px;font-size:12px" data-duvri-stato="' + st.livello + '">' +
      '<span style="color:' + coloreDuvri(st.livello) + '">🛡️ ' + esc(st.testo.replace(/^\S+\s/, '')) + '</span>' +
      (doc ? '<button type="button" class="btn sm" data-path="' + esc(doc.storage_path) + '" onclick="apriFileDuvri(this.dataset.path)">📄 Apri</button>' : '') +
      (carica ? '<button type="button" class="btn sm" data-sede="' + esc(el.dataset.duvriSede) + '" data-cliente="' + esc(clienteId) + '" onclick="apriCaricaDuvri(this.dataset.cliente, this.dataset.sede)">⬆️ ' + (doc ? 'Nuovo' : 'Carica') + '</button>' : '') +
      (doc && togli ? '<button type="button" class="btn sm" style="color:var(--r)" title="Togli questo documento" data-id="' + esc(doc.id) + '" data-cliente="' + esc(clienteId) + '" onclick="togliDuvriSede(this.dataset.id, this.dataset.cliente)">🗑️</button>' : '') +
      '</div>' +
      (doc ? '<div style="font-size:11px;color:var(--m)">' + esc(doc.nome_file) + ' · caricato da ' + esc(doc.caricato_da_nome || '—') + ' il ' + esc(new Date(doc.caricato_il).toLocaleDateString('it-IT')) + (doc.nota ? ' · ' + esc(doc.nota) : '') + '</div>' : '');
  });
}

function apriCaricaDuvri(clienteId, sedeId) {
  let el = ge('m-duvri-sede');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-duvri-sede';
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:460px">' +
    '<button class="x" onclick="closeM(\'m-duvri-sede\')">×</button>' +
    '<h3>🛡️ DUVRI della sede</h3>' +
    '<div class="f"><label>Documento *</label><select id="mds-tipo"><option value="duvri">DUVRI del cliente</option><option value="informativa_rischi">Informativa sui rischi della sede (art. 26)</option></select></div>' +
    '<div class="f"><label>File (PDF) *</label><input type="file" id="mds-file" accept="application/pdf,.pdf,image/*"></div>' +
    '<div class="fr"><div class="f"><label>Data del documento</label><input type="date" id="mds-data"></div>' +
    '<div class="f"><label>Scade il</label><input type="date" id="mds-scadenza"></div></div>' +
    '<div class="f"><label>Nota</label><input type="text" id="mds-nota" maxlength="500" placeholder="Es. firmato dal RSPP del cliente"></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeM(\'m-duvri-sede\')">Annulla</button>' +
    '<button class="btn p" id="mds-salva" data-cliente="' + esc(clienteId) + '" data-sede="' + esc(sedeId) + '" onclick="salvaDuvriSede(this.dataset.cliente, this.dataset.sede)">⬆️ Carica</button></div></div>';
  openM('m-duvri-sede');
}

async function salvaDuvriSede(clienteId, sedeId) {
  const input = ge('mds-file');
  const file = input && input.files && input.files[0];
  if (!file) { toast('Scegli il file del DUVRI', 'err'); return; }
  if (file.size > 15 * 1024 * 1024) { toast('Il file supera 15 MB', 'err'); return; }
  const btn = ge('mds-salva');
  if (btn) { btn.disabled = true; btn.textContent = 'Caricamento…'; }
  const path = clienteId + '/duvri/' + Date.now() + '_' + String(file.name).replace(/[^a-zA-Z0-9._-]/g, '_');
  const up = await db.storage.from('documenti-clienti').upload(path, file, { upsert: false, contentType: file.type || 'application/pdf' });
  if (up.error) { if (btn) { btn.disabled = false; btn.textContent = '⬆️ Carica'; } toast('File non caricato: ' + up.error.message, 'err'); return; }
  const { error } = await db.rpc('registra_duvri_sede', {
    p_sede_id: sedeId, p_tipo: v('mds-tipo'), p_storage_path: path, p_nome_file: file.name,
    p_data_documento: v('mds-data') || null, p_data_scadenza: v('mds-scadenza') || null, p_nota: (v('mds-nota') || '').trim() || null
  });
  if (error) {
    await db.storage.from('documenti-clienti').remove([path]);
    if (btn) { btn.disabled = false; btn.textContent = '⬆️ Carica'; }
    toast('DUVRI non salvato: ' + error.message, 'err');
    return;
  }
  closeM('m-duvri-sede');
  toast('DUVRI della sede caricato ✓', 'ok');
  await caricaDuvriSediCliente(clienteId);
}

async function togliDuvriSede(id, clienteId) {
  if (!confirm('Togliere questo documento della sede? (se è stato caricato per sbaglio)')) return;
  const { data, error } = await db.rpc('togli_duvri_sede', { p_id: id });
  if (error) { toast('Non tolto: ' + error.message, 'err'); return; }
  if (data) await db.storage.from('documenti-clienti').remove([data]);
  toast('Documento tolto', 'ok');
  await caricaDuvriSediCliente(clienteId);
}

// ── Ordine di lavoro e intervento del tecnico ─────────────────────────
async function mostraDuvriIntervento(cliId, sedeId, containerId) {
  const contenitore = ge(containerId);
  if (!contenitore || !(await verificaDuvriSediDisponibile())) return;
  let box = ge(containerId + '-duvri');
  if (!box) {
    box = document.createElement('div');
    box.id = containerId + '-duvri';
    contenitore.insertAdjacentElement('beforebegin', box);
  }
  box.innerHTML = '';
  if (!cliId) return;
  const chiave = cliId + '|' + (sedeId || '');
  box.dataset.chiave = chiave;
  const { data, error } = await db.rpc('duvri_sede_corrente', { p_cliente_id: cliId, p_sede_id: sedeId || null });
  if (box.dataset.chiave !== chiave || error || !data) return;
  if (data.sede_da_scegliere) {
    box.innerHTML = '<div class="al2 i" style="font-size:12px;margin:0 0 8px">🛡️ Il cliente ha più sedi: scegli la sede per vedere il suo DUVRI.</div>';
    return;
  }
  const st = statoDuvri(data.documento);
  const tecnico = ROLE === 'tecnico';
  box.innerHTML = '<div class="al2 ' + (st.livello === 'ok' ? 'ok' : (st.livello === 'scade' ? 'w' : 'e')) + '" style="font-size:12px;margin:0 0 8px;display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap" data-duvri-intervento="' + st.livello + '">' +
    '<span>🛡️ ' + esc(st.testo.replace(/^\S+\s/, '')) + (data.sede_nome ? ' <span style="color:var(--m)">(' + esc(data.sede_nome) + ')</span>' : '') +
      (st.livello === 'manca' || st.livello === 'scaduto' ? '<br><span style="font-size:11px">' + (tecnico ? 'Chiedi all\'ufficio: in cantiere segui le indicazioni del referente del cliente.' : 'È un avviso: l\'intervento si fa lo stesso. Chiedilo al cliente e caricalo nella scheda del cliente, sede.') + '</span>' : '') + '</span>' +
    (data.documento ? '<button type="button" class="btn sm" data-path="' + esc(data.documento.storage_path) + '" onclick="apriFileDuvri(this.dataset.path)">📄 Apri il ' + esc(NOMI_TIPO_DUVRI[data.documento.tipo] || 'DUVRI') + '</button>' : '') +
    '</div>';
}

if (typeof calcolaPresidiSede === 'function') {
  const calcolaPresidiSedeSenzaDuvri = calcolaPresidiSede;
  // eslint-disable-next-line no-global-assign
  calcolaPresidiSede = async function(cliId, sedeId, containerId) {
    const r = await calcolaPresidiSedeSenzaDuvri.apply(this, arguments);
    try { await mostraDuvriIntervento(cliId, sedeId, containerId); } catch (e) { console.warn('DUVRI della sede:', e); }
    return r;
  };
}
