// =====================================================================
// F22.10 — FUORI CONTRATTO → RICHIESTA AL VENDITORE (Fase 22, Service).
// Database: sql/365 (crea_progetto_da_buono, richiesta_venditore_buono,
// fuori_contratto_venditore_attivo, colonna progetti_tecnici.scheda_lavoro_id).
// Senza sql/365 non compare niente: il buono e i progetti sono come prima.
// Si carica dopo js/42 (buono di lavoro), js/17 (progetti) e js/58 (avvisi).
//
// 1. BUONO DI LAVORO (box ms-buono di js/42, sotto «Lavori fuori contratto»):
//    riquadro «📨 Richiesta al venditore» per titolare, capo tecnico e
//    segreteria quando il buono ha lavori fuori contratto o anomalie del
//    tecnico. «📨 Manda al venditore» apre la finestra: si spuntano i lavori
//    da proporre (spuntati quelli NUOVI: presidi in più, da sostituire o
//    riparare, straordinario, materiale fuori contratto; non spuntati quelli
//    che riguardano solo la fattura di questo intervento: senza contratto,
//    fuori periodo, tipo di intervento, fuori orario), si scrive una nota.
//    Il database crea il progetto in BOZZA per il rappresentante del
//    cliente, con le note del tecnico, e avvisa lui e Acquisti (prezzo).
//    Doppio tocco = una richiesta (il database restituisce quella che c'è).
//    Cliente senza venditore: avviso giallo, niente bottone (nessun blocco
//    nuovo sul buono).
// 2. SCHEDA DEL PROGETTO (js/17, openProgettoDetail): riquadro «🧾 Dal buono
//    di lavoro» con buono, data, anomalie e FOTO del tecnico (schede_foto,
//    bucket foto-interventi: le leggono rappresentante del cliente, Acquisti
//    e titolare con le regole di sempre). Dal buono «📂 Apri il progetto»
//    solo per chi ha la pagina del progetto (titolare); capo tecnico e
//    segreteria vedono lo stato della richiesta. Nell'elenco dei progetti
//    il bollino «🧾 Dal buono».
// =====================================================================

const RUOLI_RICHIESTA_VENDITORE = ['titolare', 'capo_tecnico', 'segreteria'];
// Lavori NUOVI da proporre al cliente (spuntati); gli altri riguardano la fattura dell'intervento
// F22.14: anche gli estintori da revisionare (revisione o sostituzione, js/42)
const CHIAVI_FUORI_DA_PROPORRE = ['presidi', 'stato', 'straordinario', 'ddt', 'revisione'];
const FUORI_VENDITORE = { attivo: null, buoni: {}, inCorso: false };

if (typeof TIPI_AVVISO !== 'undefined' && TIPI_AVVISO) {
  TIPI_AVVISO.fuori_contratto = { icona: '📨', nome: 'Lavoro fuori contratto da proporre' };
  TIPI_AVVISO.fuori_contratto_prezzo = { icona: '💶', nome: 'Prezzo di un lavoro fuori contratto' };
}

// sql/365 eseguito? (fuori_contratto_venditore_attivo; senza, niente di nuovo)
async function verificaFuoriContrattoVenditore() {
  if (FUORI_VENDITORE.attivo !== null) return FUORI_VENDITORE.attivo;
  try {
    const r = await db.rpc('fuori_contratto_venditore_attivo');
    if (!r.error) FUORI_VENDITORE.attivo = r.data === true;
    else if (r.error.code === 'PGRST202' || r.error.code === '42883' || /fuori_contratto_venditore_attivo/.test(r.error.message || '')) FUORI_VENDITORE.attivo = false;
    else return false;
  } catch (e) { return false; }
  return FUORI_VENDITORE.attivo;
}

function nomeStatoProgettoVenditore(stato) {
  return {
    bozza: 'in bozza dal venditore', in_verifica_tecnica: 'in verifica tecnica', da_integrare: 'da integrare',
    pronto_per_preventivo: 'pronto per il preventivo', inviato_a_commerciale: 'da Acquisti per il prezzo',
    in_preventivazione: 'in preventivazione', in_valutazione: 'in valutazione dal cliente', approvato: 'approvato',
    archiviato: 'archiviato'
  }[stato] || String(stato || '—').replace(/_/g, ' ');
}

// ── 1. Riquadro nel buono di lavoro (chiamato da caricaBuonoLavoroScheda di js/42) ──
async function htmlRichiestaVenditoreBuono(s, d) {
  if (!s || !RUOLI_RICHIESTA_VENDITORE.includes(ROLE)) return '';
  const fuori = (d && d.fuori) || [];
  const anomalie = String(s.anomalie_rilevate || '').trim();
  const necessario = String(s.descrizione_intervento_necessario || '').trim();
  if (!fuori.length && !anomalie && !necessario) return '';
  if (!(await verificaFuoriContrattoVenditore())) return '';
  const { data: info, error } = await db.rpc('richiesta_venditore_buono', { p_scheda_id: s.id });
  if (error || !info) { if (error) console.warn('Richiesta al venditore:', error.message); return ''; }
  FUORI_VENDITORE.buoni[s.id] = { scheda: s, fuori: fuori, info: info };

  let html = '<div id="ms-buono-venditore" style="background:var(--bg);border-radius:var(--rs);padding:8px 10px;margin-top:8px;font-size:12px">' +
    '<div style="font-weight:600;margin-bottom:4px">📨 Richiesta al venditore</div>';
  const aperte = (info.richieste || []).filter(function(r) { return r.stato !== 'archiviato'; });
  if (aperte.length) {
    const r = aperte[0];
    const puoAprire = typeof canAccessPage === 'function' && canAccessPage('progetto-detail'); // titolare (la segreteria non ha la pagina dei progetti)
    html += '<div>✅ Mandata a <b>' + esc(r.rappresentante || 'il venditore') + '</b> il ' + esc(r.creato_il ? fd(dataLocaleISO(new Date(r.creato_il))) : '—') +
      ': progetto «' + esc(r.titolo || '') + '», ' + esc(nomeStatoProgettoVenditore(r.stato)) + '.</div>' +
      (puoAprire ? '<div style="margin-top:6px"><button class="btn sm" data-id="' + esc(r.id) + '" onclick="apriProgettoDaBuono(this.dataset.id)">📂 Apri il progetto</button></div>' : '');
  } else if (!info.rappresentante_id || !info.rappresentante_attivo) {
    html += '<div class="al2 w" style="margin:4px 0 0">⚠️ ' + (info.rappresentante_id
      ? 'Il venditore del cliente (' + esc(info.rappresentante || '—') + ') non è più attivo'
      : 'Il cliente non ha un venditore (rappresentante)') +
      ': indicalo nella scheda del cliente o avvisa il titolare, poi potrai mandargli la richiesta.</div>';
  } else {
    html += '<div style="color:var(--m)">Il venditore del cliente, <b style="color:var(--t)">' + esc(info.rappresentante) + '</b>, riceve un progetto in bozza con i lavori, le note' +
      (Number(info.foto) ? ' e le ' + Number(info.foto) + ' foto del tecnico' : ' del tecnico') + '. Acquisti riceve l\'avviso per il prezzo.</div>' +
      '<div style="margin-top:6px"><button class="btn sm p" id="ms-buono-venditore-btn" data-id="' + esc(s.id) + '" onclick="apriRichiestaVenditore(this.dataset.id)">📨 Manda al venditore</button></div>';
  }
  return html + '</div>';
}

function apriProgettoDaBuono(id) {
  closeM('m-scheda');
  if (typeof openProgettoDetail === 'function') openProgettoDetail(id);
}

function preparaFinestraRichiestaVenditore() {
  if (ge('m-fuori-venditore')) return;
  document.body.insertAdjacentHTML('beforeend',
    '<div class="mbg" id="m-fuori-venditore"><div class="modal" style="max-width:560px">' +
      '<div class="mh"><span>📨 Manda al venditore</span><button class="mx" onclick="closeM(\'m-fuori-venditore\')">✕</button></div>' +
      '<input type="hidden" id="fv-scheda">' +
      '<div id="fv-chi" class="al2 i" style="margin-bottom:10px"></div>' +
      '<div style="font-size:12px;font-weight:600;margin-bottom:4px">Lavori da proporre al cliente</div>' +
      '<div id="fv-lavori" style="font-size:12px;margin-bottom:10px"></div>' +
      '<div id="fv-tecnico" style="font-size:12px;margin-bottom:10px"></div>' +
      '<div class="fg"><label for="fv-note">Note per il venditore (facoltative)</label>' +
        '<textarea id="fv-note" rows="3" maxlength="2000" placeholder="Es. il cliente chiede il prezzo entro venerdì; parlare con il responsabile della sicurezza"></textarea></div>' +
      '<div class="ma"><button class="btn" onclick="closeM(\'m-fuori-venditore\')">Annulla</button>' +
        '<button class="btn p" id="fv-manda" onclick="confermaRichiestaVenditore()">📨 Manda al venditore</button></div>' +
    '</div></div>');
}

function apriRichiestaVenditore(schedaId) {
  const b = FUORI_VENDITORE.buoni[schedaId];
  if (!b) { toast('Riapri il buono e riprova', 'err'); return; }
  preparaFinestraRichiestaVenditore();
  ge('fv-scheda').value = schedaId;
  ge('fv-note').value = '';
  ge('fv-chi').innerHTML = 'Nasce un <b>progetto in bozza</b> per <b>' + esc(b.info.rappresentante || 'il venditore') + '</b>: lo trova tra i suoi progetti, lo completa e lo manda avanti come sempre. ' +
    'Acquisti riceve l\'avviso per il prezzo.' + (Number(b.info.foto) ? ' Il venditore vede le ' + Number(b.info.foto) + ' foto del tecnico nella scheda del progetto.' : '');
  ge('fv-lavori').innerHTML = b.fuori.length
    ? b.fuori.map(function(f, i) {
        return '<label style="display:flex;gap:8px;align-items:flex-start;padding:3px 0;cursor:pointer">' +
          '<input type="checkbox" class="fv-voce" data-i="' + i + '"' + (CHIAVI_FUORI_DA_PROPORRE.includes(f.chiave) ? ' checked' : '') + ' style="margin-top:2px">' +
          '<span>' + esc(f.testo) + '</span></label>';
      }).join('') +
      '<div style="font-size:11px;color:var(--m);margin-top:2px">Non spuntati: riguardano la fattura di questo intervento.</div>'
    : '<div style="color:var(--m)">Nessun lavoro fuori contratto nel buono: scrivi nella nota cosa proporre.</div>';
  const s = b.scheda;
  const righeTec = [];
  if (String(s.anomalie_rilevate || '').trim()) righeTec.push('<div><b>Anomalie rilevate dal tecnico:</b> ' + esc(s.anomalie_rilevate) + '</div>');
  if (String(s.descrizione_intervento_necessario || '').trim()) righeTec.push('<div><b>Intervento necessario:</b> ' + esc(s.descrizione_intervento_necessario) + '</div>');
  ge('fv-tecnico').innerHTML = righeTec.length ? righeTec.join('') + '<div style="font-size:11px;color:var(--m)">Vanno nel progetto da sole.</div>' : '';
  ge('fv-manda').disabled = false;
  openM('m-fuori-venditore');
}

async function confermaRichiestaVenditore() {
  if (FUORI_VENDITORE.inCorso) return;
  const schedaId = ge('fv-scheda').value;
  const b = FUORI_VENDITORE.buoni[schedaId];
  if (!b) return;
  const lavori = Array.from(document.querySelectorAll('#fv-lavori .fv-voce:checked'))
    .map(function(c) { const f = b.fuori[Number(c.dataset.i)]; return f ? '- ' + f.testo : ''; })
    .filter(Boolean).join('\n');
  const note = v('fv-note').trim();
  if (!lavori && !note && !String(b.scheda.anomalie_rilevate || '').trim() && !String(b.scheda.descrizione_intervento_necessario || '').trim()) {
    toast('Spunta almeno un lavoro o scrivi una nota: il venditore deve sapere cosa proporre', 'err');
    return;
  }
  FUORI_VENDITORE.inCorso = true;
  const btn = ge('fv-manda');
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.rpc('crea_progetto_da_buono', { p_scheda_id: schedaId, p_lavori: lavori || null, p_note: note || null });
    if (error) { toast('Richiesta non mandata: ' + error.message, 'err'); return; }
    closeM('m-fuori-venditore');
    toast(data && data.gia_creato
      ? 'La richiesta al venditore c\'era già: nessun doppione'
      : 'Richiesta mandata a ' + ((data && data.rappresentante) || 'il venditore') + ': trova il progetto in bozza tra i suoi progetti', 'ok');
    if (typeof caricaBuonoLavoroScheda === 'function' && ge('m-scheda') && ge('m-scheda').classList.contains('on')) await caricaBuonoLavoroScheda(schedaId);
  } finally {
    FUORI_VENDITORE.inCorso = false;
    if (btn) btn.disabled = false;
  }
}

// ── 2. Scheda del progetto: buono di origine e foto del tecnico (chiamato da js/17) ──
async function mostraBuonoOrigineProgetto(progetto) {
  const box = ge('pd-buono-origine');
  if (!box) return;
  box.innerHTML = '';
  if (!progetto || !progetto.scheda_lavoro_id) return;
  const idProgetto = progetto.id;
  const { data: s, error } = await db.from('schede_lavoro')
    .select('id,numero,data_intervento,odl_id,anomalie_rilevate,descrizione_intervento_necessario')
    .eq('id', progetto.scheda_lavoro_id).maybeSingle();
  if (error || !s) return;
  let q = db.from('schede_foto').select('id,storage_path,nome_file,didascalia,tipo,caricato_il');
  q = s.odl_id ? q.or('scheda_id.eq.' + s.id + ',odl_id.eq.' + s.odl_id) : q.eq('scheda_id', s.id);
  const { data: foto } = await q.order('caricato_il', { ascending: true });
  const elenco = foto || [];
  const link = elenco.length && typeof firmaFileInBlocco === 'function'
    ? await firmaFileInBlocco('foto-interventi', elenco.map(function(f) { return f.storage_path; }), 3600).catch(function() { return {}; })
    : {};
  if (currentProgettoTecnicoId !== idProgetto || !ge('pd-buono-origine')) return;
  const fotoHtml = elenco.length
    ? '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">' + elenco.map(function(f) {
        const url = link[f.storage_path];
        const etichetta = esc(f.didascalia || f.nome_file || 'Foto');
        const anteprima = f.tipo === 'foto' && url
          ? '<img src="' + esc(url) + '" alt="' + etichetta + '" loading="lazy" style="width:88px;height:88px;object-fit:cover;border-radius:8px;display:block">'
          : '<div style="width:88px;height:88px;border-radius:8px;background:var(--bg);display:flex;align-items:center;justify-content:center;font-size:28px">' + (f.tipo === 'video' ? '🎥' : '📄') + '</div>';
        return '<div class="fv-foto" style="width:88px;text-align:center;font-size:10px;overflow-wrap:anywhere">' +
          (url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + anteprima + '</a>' : anteprima) +
          '<div style="margin-top:3px;color:var(--m)">' + etichetta + '</div></div>';
      }).join('') + '</div>'
    : '<div style="font-size:12px;color:var(--m);margin-top:4px">Il tecnico non ha fatto foto in questo intervento.</div>';
  box.innerHTML = '<div class="card" style="margin-bottom:16px">' +
    '<div style="font-size:13px;font-weight:700">🧾 Dal buono di lavoro n. ' + esc(s.numero || '—') + ' del ' + esc(fd(s.data_intervento)) + '</div>' +
    '<div style="font-size:12px;color:var(--m);margin-top:3px">Lavoro fuori contratto segnalato dall\'ufficio: completa il progetto e mandalo avanti come sempre.</div>' +
    (String(s.anomalie_rilevate || '').trim() ? '<div style="font-size:12px;margin-top:6px"><b>Anomalie rilevate dal tecnico:</b> ' + esc(s.anomalie_rilevate) + '</div>' : '') +
    (String(s.descrizione_intervento_necessario || '').trim() ? '<div style="font-size:12px;margin-top:3px"><b>Intervento necessario:</b> ' + esc(s.descrizione_intervento_necessario) + '</div>' : '') +
    '<div style="font-size:12px;font-weight:600;margin-top:8px">📷 Foto del tecnico (' + elenco.length + ')</div>' + fotoHtml + '</div>';
}
