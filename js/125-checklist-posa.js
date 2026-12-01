// ── F20.6 Checklist di posa e foto obbligatorie (sql/174) ──────────────
// Scelte di Erika del 01/12:
//   - Per ogni posizione P-xx la checklist della sua lavorazione (catalogo
//     lavorazioni, js/55: «punti di posa», alcuni con la foto obbligatoria;
//     sql/174 scrive quelli di partenza delle porte REI). Sotto ogni
//     posizione del riquadro «📍 Posizioni» (js/122): ufficio nella scheda
//     «🏗️ Cantiere» della commessa (#cmd-posizioni-cantiere di js/32) e
//     tecnico in «📍 Posizioni da posare» del suo giorno (js/33).
//   - Spuntano e caricano le foto il tecnico della squadra del giorno (oggi
//     o ieri, dal telefono) e il capo tecnico (anche dall'ufficio, può
//     correggere con «↩️ Da fare»). Titolare e segreteria vedono soltanto.
//   - Foto: come le foto del giornale (js/35: rimpicciolite nel telefono con
//     ridimensionaFotoGiornale, cartella «cantiere» della commessa nel bucket
//     commesse-documenti), nome posa_<P-xx>_…, registrate da
//     registra_foto_posa (documento della commessa + punto fatto).
//   - «🚫 Non fotografabile»: basta il motivo scritto (almeno 5 caratteri),
//     nessuna approvazione; solo sui punti con la foto obbligatoria.
//   - Posata = checklist completa (lo calcola il database). Incompleta: resta
//     «da completare» qui e nella barra dei documenti finali (js/89: voce
//     «Checklist di posa delle posizioni»); avviso al capo tecnico
//     (posa_incompleta, dal database). NESSUN altro blocco.
// Senza sql/174 (checklist_posa_attiva) non compare niente.

const POSA = { attiva: null, aperta: null, riepilogo: {}, scelta: null };
const RUOLI_POSA_UFFICIO = ['titolare', 'segreteria', 'capo_tecnico'];
const MOTIVI_NON_FOTOGRAFABILE = ['Zona vietata alle foto', 'Segreto industriale del cliente', 'Divieto del cliente o del CSE'];

async function verificaChecklistPosaDisponibile() {
  if (POSA.attiva !== null) return POSA.attiva;
  if (typeof ROLE === 'undefined' || !ROLE) return false;   // prima dell'accesso non si decide
  if (!RUOLI_POSA_UFFICIO.concat(['tecnico', 'commerciale']).includes(ROLE)) { POSA.attiva = false; return false; }
  try {
    const { data, error } = await db.rpc('checklist_posa_attiva');
    if (!error) POSA.attiva = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883') POSA.attiva = false;   // sql/174 non c'è
    else { console.warn('Checklist di posa:', error.message); return false; }   // errore passeggero: si riprova
  } catch (e) { return false; }
  return POSA.attiva;
}

if (typeof TIPI_AVVISO !== 'undefined' && TIPI_AVVISO && !TIPI_AVVISO.posa_incompleta) {
  TIPI_AVVISO.posa_incompleta = { icona: '📍', nome: 'Checklist di posa incompleta' };
}

// ── Disegno ───────────────────────────────────────────────────────────
function htmlBarraPosa(fatte, totale) {
  if (typeof htmlBarraDocumentoFinale === 'function') return htmlBarraDocumentoFinale(fatte, totale);
  return '<div style="font-size:12px">' + fatte + ' su ' + totale + '</div>';
}

function htmlPuntoPosa(pos, pu, puoSegnare) {
  const quando = pu.segnato_il ? new Date(pu.segnato_il).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : '';
  let stato = '';
  if (pu.esito === 'non_fotografabile') stato = '<div style="font-size:12px;color:var(--a)">🚫 Non fotografabile: ' + esc(pu.motivo || '') + '</div>';
  else if (pu.foto_path) stato = '<button type="button" class="btn sm" style="margin-top:3px" data-path="' + esc(pu.foto_path) + '" onclick="apriFotoPosa(this.dataset.path)">📷 ' + esc(pu.nome_file || 'Foto') + '</button>';
  else if (pu.foto_di_posa && pu.esito === 'fatto') stato = '<div style="font-size:12px;color:var(--r)">La foto non c\'è più: caricala di nuovo</div>';
  const azioni = [];
  if (puoSegnare) {
    const dati = ' data-pos="' + esc(pos.posizione_id) + '" data-punto="' + esc(String(pu.punto_id)) + '" data-codice="' + esc(pos.codice) + '"';
    if (pu.foto_di_posa) {
      azioni.push('<button type="button" class="btn sm' + (pu.completo ? '' : ' p') + '"' + dati + ' onclick="scegliFotoPosa(this)">📷 ' + (pu.foto_path ? 'Rifai la foto' : 'Foto') + '</button>');
      if (pu.esito !== 'non_fotografabile') azioni.push('<button type="button" class="btn sm"' + dati + ' onclick="apriNonFotografabile(this)">🚫 Non fotografabile</button>');
    } else if (pu.esito !== 'fatto') {
      azioni.push('<button type="button" class="btn sm p"' + dati + ' onclick="segnaPuntoPosa(this, \'fatto\')">✔️ Fatto</button>');
    }
    if (pu.esito !== 'da_fare') azioni.push('<button type="button" class="btn sm"' + dati + ' onclick="segnaPuntoPosa(this, \'da_fare\')">↩️ Da fare</button>');
  }
  return '<div data-posa-punto="' + esc(String(pu.punto_id)) + '" style="padding:5px 0;border-top:0.5px dashed var(--bo)">' +
    '<div style="font-size:13px">' + (pu.completo ? '✅' : '⬜') + ' ' + esc(pu.punto) +
      (pu.foto_di_posa ? ' <span class="bx bblue">📷 foto obbligatoria</span>' : '') + '</div>' +
    stato +
    (quando && pu.esito !== 'da_fare' ? '<div style="font-size:11px;color:var(--m)">' + esc(pu.segnato_da_nome || '') + ' · ' + esc(quando) + '</div>' : '') +
    (azioni.length ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">' + azioni.join('') + '</div>' : '') +
    '</div>';
}

function htmlChecklistPosizione(pos, puoSegnare) {
  return '<div data-posa style="margin-top:6px;padding:6px 8px;border-radius:8px;background:var(--b2, #f3f4f6)">' +
    '<div style="font-size:13px;font-weight:700">📋 Checklist di posa ' +
      (pos.posata ? '<span class="bx bok">✅ Posata</span>' : '<span class="bx bwarn">Da completare · ' + Number(pos.fatti) + ' su ' + Number(pos.totale) + '</span>') + '</div>' +
    (pos.punti || []).map(function(pu) { return htmlPuntoPosa(pos, pu, puoSegnare); }).join('') +
    '</div>';
}

function disegnaChecklistPosa() {
  const a = POSA.aperta;
  if (!a || !a.dati) return;
  const box = document.querySelector(a.contenitore);
  if (!box) return;
  const d = a.dati;
  const puo = d.puo_segnare === true;
  let testa = box.querySelector('[data-posa-riepilogo]');
  if (!testa) {
    testa = document.createElement('div');
    testa.setAttribute('data-posa-riepilogo', '');
    const primo = box.querySelector('[data-posizione-cantiere]');
    const dove = primo ? (primo.closest('details') || primo) : null;
    if (dove && dove.parentNode) dove.parentNode.insertBefore(testa, dove); else box.appendChild(testa);
  }
  testa.innerHTML = Number(d.con_checklist) > 0
    ? '<div style="font-size:13px;margin:6px 0 0">📋 <b>Posate ' + Number(d.posate) + ' su ' + Number(d.con_checklist) + '</b> posizioni con la checklist di posa' +
      (puo ? '' : (ROLE === 'tecnico' ? ' <span style="color:var(--m)">(si segna nel giorno di cantiere)</span>' : '')) + '</div>' + htmlBarraPosa(Number(d.posate), Number(d.con_checklist))
    : '';
  (d.posizioni || []).forEach(function(pos) {
    const riga = box.querySelector('[data-posizione-cantiere="' + String(pos.codice).replace(/"/g, '') + '"]');
    if (!riga) return;
    const vecchia = riga.querySelector('[data-posa]');
    if (vecchia) vecchia.remove();
    riga.insertAdjacentHTML('beforeend', htmlChecklistPosizione(pos, puo));
  });
}

// ── Letture ───────────────────────────────────────────────────────────
async function caricaChecklistPosa(tipo, id, contenitore) {
  if (!(await verificaChecklistPosaDisponibile())) return;
  const r = tipo === 'giorno'
    ? await db.rpc('checklist_posa_giorno', { p_giorno_id: id })
    : await db.rpc('checklist_posa_commessa', { p_commessa_id: id });
  if (r.error) { toast('Checklist di posa non caricata: ' + r.error.message, 'err'); return; }
  if (tipo === 'commessa' && typeof commessaApertaId !== 'undefined' && commessaApertaId && commessaApertaId !== id) return;
  POSA.aperta = { tipo: tipo, id: id, contenitore: contenitore, dati: r.data || {} };
  disegnaChecklistPosa();
}

async function ricaricaChecklistPosa() {
  const a = POSA.aperta;
  if (!a) return;
  await caricaChecklistPosa(a.tipo, a.id, a.contenitore);
  // ufficio: si ricalcolano cartella documenti e barra dei documenti finali
  if (a.tipo === 'commessa' && typeof cantiereAperto !== 'undefined' && cantiereAperto && cantiereAperto.commessa &&
      cantiereAperto.commessa.id === a.id && typeof caricaDocumentiCommessa === 'function' && ge('cmd-documenti-finali')) {
    caricaDocumentiCommessa(cantiereAperto.commessa).catch(function() {});
  }
}

function commessaChecklistPosa() {
  return POSA.aperta && POSA.aperta.dati ? POSA.aperta.dati.commessa_id : null;
}

// ── Scritture ─────────────────────────────────────────────────────────
async function segnaPuntoPosa(el, esito, motivo) {
  const commessa = commessaChecklistPosa();
  if (!commessa || !el) return false;
  el.disabled = true;
  const { error } = await db.rpc('segna_punto_posa', {
    p_commessa_id: commessa, p_posizione_id: el.dataset.pos, p_punto_id: Number(el.dataset.punto),
    p_esito: esito, p_motivo: motivo || null, p_nota: null
  });
  el.disabled = false;
  if (error) { toast('Non salvato: ' + error.message, 'err'); return false; }
  toast(esito === 'da_fare' ? 'Punto rimesso da fare' : 'Punto segnato ✓', 'ok');
  await ricaricaChecklistPosa();
  return true;
}

function scegliFotoPosa(el) {
  POSA.scelta = { pos: el.dataset.pos, punto: el.dataset.punto, codice: el.dataset.codice, commessa: commessaChecklistPosa() };
  let input = ge('posa-foto-input');
  if (!input) {
    input = document.createElement('input');
    input.type = 'file';
    input.id = 'posa-foto-input';
    input.accept = 'image/*';
    input.setAttribute('capture', 'environment');
    input.style.display = 'none';
    input.onchange = function() { caricaFotoPosa(this); };
    document.body.appendChild(input);
  }
  input.value = '';
  input.click();
}

async function caricaFotoPosa(input) {
  const s = POSA.scelta;
  const originale = input && input.files && input.files[0];
  if (input) input.value = '';
  if (!s || !s.commessa || !originale) return;
  const limite = typeof LIMITE_FILE_COMMESSA !== 'undefined' ? LIMITE_FILE_COMMESSA : 50 * 1024 * 1024;
  if (originale.size > limite) { toast('Foto troppo grande (oltre 50 MB)', 'err'); return; }
  toast('Caricamento della foto...', 'ok');
  const file = typeof ridimensionaFotoGiornale === 'function' ? await ridimensionaFotoGiornale(originale) : originale;
  const nome = typeof nomeFileSicuroCommessa === 'function' ? nomeFileSicuroCommessa(file.name || 'foto.jpg') : String(file.name || 'foto.jpg').replace(/[^0-9A-Za-z._-]+/g, '-');
  const path = s.commessa + '/cantiere/posa_' + String(s.codice || 'P').replace(/[^0-9A-Za-z-]/g, '') + '_' + Date.now() + '_' + nome;
  const up = await db.storage.from('commesse-documenti').upload(path, file, { upsert: false, contentType: file.type || 'image/jpeg' });
  if (up.error) { toast('Foto non caricata: ' + up.error.message, 'err'); return; }
  const { error } = await db.rpc('registra_foto_posa', {
    p_commessa_id: s.commessa, p_posizione_id: s.pos, p_punto_id: Number(s.punto), p_storage_path: path, p_nome_file: originale.name || nome
  });
  if (error) {
    try { await db.storage.from('commesse-documenti').remove([path]); } catch (e) { /* resta il file non registrato */ }
    toast('Foto non registrata: ' + error.message, 'err');
    return;
  }
  POSA.scelta = null;
  toast('Foto caricata ✓', 'ok');
  await ricaricaChecklistPosa();
}

async function apriFotoPosa(path) {
  if (!path) return;
  if (typeof scaricaDocumentoCommessa === 'function') return scaricaDocumentoCommessa(path);
  const { data, error } = await db.storage.from('commesse-documenti').createSignedUrl(path, 600);
  if (error || !data || !data.signedUrl) { toast('Foto non disponibile' + (error ? ': ' + error.message : ''), 'err'); return; }
  window.open(data.signedUrl, '_blank', 'noopener');
}

function apriNonFotografabile(el) {
  POSA.scelta = { pos: el.dataset.pos, punto: el.dataset.punto, codice: el.dataset.codice, commessa: commessaChecklistPosa() };
  let m = ge('m-posa-nonfoto');
  if (!m) {
    m = document.createElement('div');
    m.className = 'mbg';
    m.id = 'm-posa-nonfoto';
    document.body.appendChild(m);
  }
  m.innerHTML = '<div class="modal" style="max-width:480px"><button class="x" onclick="closeM(\'m-posa-nonfoto\')">×</button>' +
    '<h3>🚫 Non fotografabile · ' + esc(el.dataset.codice || '') + '</h3>' +
    '<div style="font-size:13px;color:var(--m);margin-bottom:8px">Scrivi perché qui non si può fare la foto: il motivo resta nella checklist e conta come fatto.</div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">' + MOTIVI_NON_FOTOGRAFABILE.map(function(t) {
      return '<button type="button" class="btn sm" data-motivo="' + esc(t) + '" onclick="ge(\'posa-nonfoto-motivo\').value = this.dataset.motivo">' + esc(t) + '</button>';
    }).join('') + '</div>' +
    '<textarea id="posa-nonfoto-motivo" rows="3" maxlength="500" style="width:100%" placeholder="Motivo (almeno 5 caratteri)"></textarea>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeM(\'m-posa-nonfoto\')">Annulla</button>' +
    '<button class="btn p" id="posa-nonfoto-salva" onclick="salvaNonFotografabile()">Salva</button></div></div>';
  openM('m-posa-nonfoto');
}

async function salvaNonFotografabile() {
  const s = POSA.scelta;
  const motivo = String((ge('posa-nonfoto-motivo') || {}).value || '').trim();
  if (!s) return;
  if (motivo.length < 5) { toast('Scrivi il motivo (almeno 5 caratteri)', 'err'); return; }
  const finto = { dataset: { pos: s.pos, punto: s.punto }, disabled: false };
  if (await segnaPuntoPosa(finto, 'non_fotografabile', motivo)) closeM('m-posa-nonfoto');
}

// ── Aggancio ai riquadri delle posizioni (js/122) ─────────────────────
if (typeof caricaPosizioniCantiere === 'function') {
  const caricaPosizioniCantiereSenzaPosa = caricaPosizioniCantiere;
  // eslint-disable-next-line no-global-assign
  caricaPosizioniCantiere = async function(commessa) {
    const esito = await caricaPosizioniCantiereSenzaPosa.apply(this, arguments);
    try {
      if (commessa && RUOLI_POSA_UFFICIO.includes(ROLE) && document.querySelector('#cmd-posizioni-cantiere [data-posizione-cantiere]')) {
        await caricaChecklistPosa('commessa', commessa.id, '#cmd-posizioni-cantiere');
      }
    } catch (e) { console.warn('Checklist di posa:', e); }
    return esito;
  };
}
if (typeof apriPosizioniGiornoCantiere === 'function') {
  const apriPosizioniGiornoSenzaPosa = apriPosizioniGiornoCantiere;
  // eslint-disable-next-line no-global-assign
  apriPosizioniGiornoCantiere = async function(giornoId) {
    const esito = await apriPosizioniGiornoSenzaPosa.apply(this, arguments);
    try {
      if (giornoId && document.querySelector('#mpc-corpo [data-posizione-cantiere]')) await caricaChecklistPosa('giorno', giornoId, '#mpc-corpo');
    } catch (e) { console.warn('Checklist di posa:', e); }
    return esito;
  };
}

// ── Barra dei documenti finali (js/89) ────────────────────────────────
if (typeof caricaDocumentiFinaliCommessa === 'function') {
  const caricaDocumentiFinaliSenzaPosa = caricaDocumentiFinaliCommessa;
  // eslint-disable-next-line no-global-assign
  caricaDocumentiFinaliCommessa = async function(commessa) {
    try {
      if (commessa && typeof RUOLI_DOCUMENTI_FINALI !== 'undefined' && RUOLI_DOCUMENTI_FINALI.includes(ROLE) &&
          typeof STATI_DOCUMENTI_FINALI !== 'undefined' && STATI_DOCUMENTI_FINALI.includes(commessa.stato) &&
          ge('cmd-documenti-finali') && (await verificaChecklistPosaDisponibile())) {
        const { data, error } = await db.rpc('posa_riepilogo_commessa', { p_commessa_id: commessa.id });
        if (!error) POSA.riepilogo[commessa.id] = data || null;
      }
    } catch (e) { console.warn('Checklist di posa (documenti finali):', e); }
    return caricaDocumentiFinaliSenzaPosa.apply(this, arguments);
  };
}
if (typeof vociDocumentoFinale === 'function') {
  const vociDocumentoFinaleSenzaPosa = vociDocumentoFinale;
  // eslint-disable-next-line no-global-assign
  vociDocumentoFinale = function(tipo) {
    const voci = vociDocumentoFinaleSenzaPosa.apply(this, arguments);
    const r = typeof DOC_FINALI !== 'undefined' && DOC_FINALI.commessaId ? POSA.riepilogo[DOC_FINALI.commessaId] : null;
    if (!r || !r.famiglie) return voci;
    const famiglie = (DOC_FINALI.lavorazioni || []).filter(function(l) { return l.documento_finale === tipo; }).map(function(l) { return l.codice; });
    let totale = 0, posate = 0, mancano = [];
    famiglie.forEach(function(f) {
      const x = r.famiglie[f];
      if (!x) return;
      totale += Number(x.con_checklist) || 0;
      posate += Number(x.posate) || 0;
      mancano = mancano.concat(x.da_completare || []);
    });
    if (!totale) return voci;
    voci.push({
      testo: 'Checklist di posa delle posizioni', ok: posate === totale, chi: 'capo_tecnico',
      dettaglio: posate === totale ? esc(posate + ' su ' + totale + ' posizioni posate')
        : esc(posate + ' su ' + totale + ' posate; da completare ' + mancano.slice(0, 10).join(', ') + (mancano.length > 10 ? '…' : '') + ', dalla scheda Cantiere')
    });
    return voci;
  };
}
