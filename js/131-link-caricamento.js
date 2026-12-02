// ── F20.14 Link di caricamento per il subappaltatore (sql/182) ───────────
// Scelte di Erika del 02/12:
//   - il CAPO TECNICO crea il link per una commessa e un subappaltatore; vale
//     fino a fine lavori (lo chiude il database e non si riapre) e si revoca
//     a mano in ogni momento (capo tecnico o titolare). Il link si vede solo
//     quando si crea: nel database c'è solo l'impronta del codice;
//   - le foto arrivano «da assegnare» (pagina ?carica=<codice> di js/02): il
//     capo tecnico le assegna a una posizione o a un punto con la foto della
//     checklist di posa (regole di sql/174), o le scarta con il motivo. Finché
//     non sono assegnate non sono documenti della commessa e non contano;
//   - avviso 'foto_subappaltatori' al capo tecnico (uno per commessa: lo crea,
//     lo aggiorna e lo chiude il database): si vede negli avvisi e in Cosa
//     tocca a me con la fonte di sempre (js/46 'avvisi-aperti').
// Riquadro «📥 Foto dei subappaltatori» sotto il giornale di cantiere (js/35,
// avvolge caricaGiornaleCantiere). Senza sql/182 (link_caricamento_attivo)
// non compare niente.

const LINKC = { attivo: null, dati: null, commessa: null, scarta: null };
const RUOLI_LINK_CARICAMENTO = ['titolare', 'capo_tecnico'];
const MOTIVI_LINK_CHIUSO = { revocato: 'revocato', sostituito: 'sostituito da un link nuovo', fine_lavori: 'chiuso a fine lavori', chiusa: 'commessa chiusa', annullata: 'commessa annullata' };

if (typeof TIPI_AVVISO !== 'undefined' && TIPI_AVVISO && !TIPI_AVVISO.foto_subappaltatori) {
  TIPI_AVVISO.foto_subappaltatori = { icona: '📥', nome: 'Foto dei subappaltatori da assegnare' };
}

async function verificaLinkCaricamentoDisponibile() {
  if (LINKC.attivo !== null) return LINKC.attivo;
  if (typeof ROLE === 'undefined' || !ROLE) return false;   // prima dell'accesso non si decide
  if (!RUOLI_LINK_CARICAMENTO.includes(ROLE)) { LINKC.attivo = false; return false; }
  try {
    const { data, error } = await db.rpc('link_caricamento_attivo');
    if (!error) LINKC.attivo = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883') LINKC.attivo = false;   // sql/182 non c'è
    else { console.warn('Link di caricamento:', error.message); return false; }           // errore passeggero: si riprova
  } catch (e) { return false; }
  return LINKC.attivo;
}

function boxLinkCaricamento() {
  let box = ge('cmd-foto-subappaltatori');
  if (!box) {
    const giornale = ge('cmd-giornale');
    if (!giornale) return null;
    box = document.createElement('div');
    box.id = 'cmd-foto-subappaltatori';
    giornale.insertAdjacentElement('afterend', box);
  }
  return box;
}

async function caricaLinkCaricamento(commessa) {
  const box = boxLinkCaricamento();
  if (!box) return;
  box.innerHTML = '';
  LINKC.dati = null;
  LINKC.commessa = commessa || null;
  if (!commessa || !(await verificaLinkCaricamentoDisponibile())) return;
  const { data, error } = await db.rpc('link_caricamento_commessa', { p_commessa_id: commessa.id });
  if (LINKC.commessa !== commessa || (typeof commessaApertaId !== 'undefined' && commessaApertaId && commessaApertaId !== commessa.id)) return;
  if (error) { box.innerHTML = '<div class="card gnc-card"><div class="gnc-titolo">📥 Foto dei subappaltatori</div><div class="al2 e" style="margin:0">Errore caricamento: ' + esc(error.message) + '</div></div>'; return; }
  LINKC.dati = data || {};
  disegnaLinkCaricamento();
  const foto = LINKC.dati.foto || [];
  if (foto.length && typeof firmaFileInBlocco === 'function') {
    const url = await firmaFileInBlocco('commesse-documenti', foto.slice(0, 100).map(function(f) { return f.storage_path; }), 3600);
    document.querySelectorAll('#cmd-foto-subappaltatori [data-foto-path]').forEach(function(b) {
      if (url[b.dataset.fotoPath]) b.innerHTML = '<img src="' + esc(url[b.dataset.fotoPath]) + '" alt="Foto del subappaltatore" loading="lazy">';
    });
  }
}

async function ricaricaLinkCaricamento() {
  if (!LINKC.commessa) return;
  await caricaLinkCaricamento(LINKC.commessa);
}

// ── Disegno ───────────────────────────────────────────────────────────
function quandoLinkc(ts) {
  return ts ? new Date(ts).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : '';
}

function htmlLinkCaricamento(l) {
  const aperto = !l.chiuso_il;
  return '<div data-link="' + esc(l.id) + '" style="display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:6px 0;border-top:0.5px dashed var(--bo)">' +
    '<div style="font-size:13px;min-width:0">' + (aperto ? '🔗 ' : '🔒 ') + '<b>' + esc(l.subappaltatore) + '</b> ' +
      (aperto ? '<span class="bx bok">attivo fino a fine lavori</span>' : '<span class="bx bgray">' + esc(MOTIVI_LINK_CHIUSO[l.chiuso_motivo] || 'chiuso') + '</span>') +
      '<div style="font-size:11px;color:var(--m)">creato da ' + esc(l.creato_da_nome || '—') + ' il ' + esc(quandoLinkc(l.creato_il)) +
      (aperto ? '' : ' · chiuso il ' + esc(quandoLinkc(l.chiuso_il)) + (l.chiuso_da_nome ? ' da ' + esc(l.chiuso_da_nome) : '')) +
      ' · ' + Number(l.foto) + ' foto arrivate</div></div>' +
    (aperto ? '<button type="button" class="btn sm" style="color:var(--r)" data-id="' + esc(l.id) + '" data-nome="' + esc(l.subappaltatore) + '" onclick="revocaLinkCaricamento(this)">🔒 Revoca</button>' : '') +
    '</div>';
}

function htmlFotoLink(f, d) {
  const scelte = (d.posizioni || []).map(function(p) {
    return '<option value="' + esc(p.id) + '"' + (p.id === f.posizione_id ? ' selected' : '') + '>' + esc(p.codice + (p.ubicazione ? ' · ' + p.ubicazione : '')) + '</option>';
  }).join('');
  return '<div data-foto-link="' + esc(f.id) + '" style="display:flex;gap:10px;padding:8px 0;border-top:0.5px dashed var(--bo)">' +
    '<button type="button" class="gnc-foto-apri" style="flex:none" data-foto-path="' + esc(f.storage_path) + '" aria-label="Apri la foto" onclick="scaricaDocumentoCommessa(this.dataset.fotoPath)">📷</button>' +
    '<div style="flex:1;min-width:0"><div style="font-size:11px;color:var(--m)">' + esc(f.subappaltatore) + ' · ' + esc(quandoLinkc(f.caricata_il)) + '</div>' +
    (d.puo_assegnare ?
      '<select data-linkc-posizione style="width:100%;margin-top:4px" onchange="puntiFotoLink(this)"><option value="">Scegli la posizione…</option>' + scelte + '</select>' +
      '<select data-linkc-punto style="width:100%;margin-top:4px">' + opzioniPuntiLink(f.posizione_id) + '</select>' : '') +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
      (d.puo_assegnare ? '<button type="button" class="btn sm p" onclick="assegnaFotoLink(this)">✅ Assegna</button>' : '') +
      (d.puo_scartare ? '<button type="button" class="btn sm" onclick="apriScartaFotoLink(this)">🗑️ Scarta</button>' : '') +
    '</div></div></div>';
}

function opzioniPuntiLink(posizioneId) {
  const p = ((LINKC.dati && LINKC.dati.posizioni) || []).find(function(x) { return x.id === posizioneId; });
  return '<option value="">Solo nella posizione (non vale come foto di posa)</option>' + ((p && p.punti) || []).map(function(k) {
    return '<option value="' + esc(String(k.id)) + '">Checklist: ' + esc(k.punto) + (k.fatto ? ' (c\'è già, la sostituisce)' : '') + '</option>';
  }).join('');
}

function puntiFotoLink(sel) {
  const punto = sel.closest('[data-foto-link]').querySelector('[data-linkc-punto]');
  if (punto) punto.innerHTML = opzioniPuntiLink(sel.value);
}

function disegnaLinkCaricamento() {
  const box = boxLinkCaricamento();
  const d = LINKC.dati;
  if (!box || !d) return;
  const link = d.link || [], foto = d.foto || [], decise = d.decise || [];
  if (!d.puo_creare && !link.length) { box.innerHTML = ''; return; }
  const attivi = link.filter(function(l) { return !l.chiuso_il; });
  const chiusi = link.filter(function(l) { return l.chiuso_il; });
  const gruppi = [];
  foto.forEach(function(f) {
    const nome = f.posizione || '';
    let g = gruppi.find(function(x) { return x.nome === nome; });
    if (!g) { g = { nome: nome, foto: [] }; gruppi.push(g); }
    g.foto.push(f);
  });
  const ubicazione = function(codice) {
    const p = (d.posizioni || []).find(function(x) { return x.codice === codice; });
    return p && p.ubicazione ? ' · ' + p.ubicazione : '';
  };
  const righeFoto = gruppi.map(function(g) {
    return '<div data-linkc-gruppo="' + esc(g.nome) + '" style="margin-top:8px"><div style="font-size:13px;font-weight:700">' +
      (g.nome ? '📍 ' + esc(g.nome + ubicazione(g.nome)) : '📍 Posizione non indicata') +
      ' <span class="bx bwarn">' + g.foto.length + ' da assegnare</span></div>' +
      g.foto.map(function(f) { return htmlFotoLink(f, d); }).join('') + '</div>';
  }).join('');
  const opzioni = (d.subappaltatori || []).map(function(s) { return '<option value="' + esc(s.id) + '">' + esc(s.nome) + '</option>'; }).join('');
  box.innerHTML = '<div class="card gnc-card"><div class="gnc-titolo">📥 Foto dei subappaltatori' + (foto.length ? ' <span class="bx bwarn">' + foto.length + ' da assegnare</span>' : '') + '</div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Il subappaltatore carica le foto da un link, senza password. Finché non sono assegnate non valgono come foto di posa.</div>' +
    (d.puo_creare
      ? (opzioni
        ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px"><select id="linkc-subappaltatore" style="flex:1;min-width:160px">' + opzioni + '</select>' +
          '<button type="button" class="btn p" id="linkc-crea" onclick="creaLinkCaricamento()">🔗 Crea il link</button></div>'
        : '<div class="al2 i" style="margin:0 0 8px">Per creare il link metti il subappaltatore nella squadra del giorno (o fai il suo ordine).</div>')
      : '') +
    righeFoto +
    (attivi.length ? '<div style="margin-top:10px">' + attivi.map(htmlLinkCaricamento).join('') + '</div>' : '') +
    (chiusi.length ? '<details style="margin-top:8px"><summary style="font-size:13px;cursor:pointer;color:var(--m)">Link chiusi (' + chiusi.length + ')</summary>' + chiusi.map(htmlLinkCaricamento).join('') + '</details>' : '') +
    (decise.length ? '<details style="margin-top:8px"><summary style="font-size:13px;cursor:pointer;color:var(--m)">Foto già viste (' + decise.length + ')</summary>' + decise.map(function(x) {
      return '<div style="font-size:12px;padding:5px 0;border-top:0.5px dashed var(--bo)">' + (x.stato === 'assegnata' ? '✅ ' + esc((x.posizione || 'posizione tolta') + (x.punto ? ': ' + x.punto : '')) : '🗑️ Scartata: ' + esc(x.motivo || '')) +
        ' <button type="button" class="btn sm" data-path="' + esc(x.storage_path) + '" onclick="scaricaDocumentoCommessa(this.dataset.path)">📷 Apri</button>' +
        '<div style="font-size:11px;color:var(--m)">' + esc(x.subappaltatore) + ' · ' + esc(x.deciso_da_nome || '') + ' ' + esc(quandoLinkc(x.deciso_il)) + '</div></div>';
    }).join('') + '</details>' : '') +
    '</div>';
}

// ── Link ──────────────────────────────────────────────────────────────
async function creaLinkCaricamento() {
  const sub = v('linkc-subappaltatore');
  const c = LINKC.commessa;
  if (!c || !sub) return;
  const gia = ((LINKC.dati && LINKC.dati.link) || []).find(function(l) { return !l.chiuso_il && l.subappaltatore_id === sub; });
  if (gia && !confirm('C\'è già un link attivo per ' + gia.subappaltatore + '. Con uno nuovo quello di prima smette di funzionare. Continuo?')) return;
  const b = ge('linkc-crea');
  if (b) b.disabled = true;
  const { data, error } = await db.rpc('crea_link_caricamento', { p_commessa_id: c.id, p_subappaltatore_id: sub });
  if (b) b.disabled = false;
  if (error || !data) { toast('Link non creato: ' + (error ? error.message : 'codice non generato'), 'err'); return; }
  const url = window.location.origin + window.location.pathname + '?carica=' + encodeURIComponent(data);
  finestraSubappalto('m-link-caricamento', '<h3>🔗 Link per le foto</h3>' +
    '<div class="al2 w">Copialo adesso e mandalo al subappaltatore: dopo non si vede più (se si perde, se ne crea uno nuovo).</div>' +
    '<textarea id="linkc-url" rows="4" readonly style="width:100%;box-sizing:border-box;overflow-wrap:anywhere" onclick="this.select()"></textarea>' +
    '<div style="font-size:12px;color:var(--m);margin-top:6px">Vale fino a fine lavori. Chi ha il link vede solo il codice della commessa e le posizioni, e può caricare foto.</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:12px"><button class="btn" onclick="closeM(\'m-link-caricamento\')">Chiudi</button>' +
    '<button class="btn p" onclick="copiaLinkCaricamento()">📋 Copia il link</button></div>', 520);
  ge('linkc-url').value = url;
  await ricaricaLinkCaricamento();
}

function copiaLinkCaricamento() {
  const url = v('linkc-url');
  const aMano = function() { ge('linkc-url').select(); toast('Tieni premuto sul link e scegli Copia', 'err'); };
  if (!navigator.clipboard) return aMano();
  navigator.clipboard.writeText(url).then(function() { toast('Link copiato ✓ Mandalo al subappaltatore', 'ok'); }, aMano);
}

async function revocaLinkCaricamento(el) {
  if (!confirm('Revocare il link di ' + (el.dataset.nome || 'questo subappaltatore') + '? Smette subito di funzionare e non si riapre. Le foto già arrivate restano.')) return;
  el.disabled = true;
  const { error } = await db.rpc('revoca_link_caricamento', { p_link_id: el.dataset.id });
  el.disabled = false;
  if (error) { toast('Link non revocato: ' + error.message, 'err'); return; }
  toast('Link revocato ✓', 'ok');
  await ricaricaLinkCaricamento();
}

// ── Foto ──────────────────────────────────────────────────────────────
async function assegnaFotoLink(el) {
  const riga = el.closest('[data-foto-link]');
  const posizione = riga.querySelector('[data-linkc-posizione]').value;
  const punto = riga.querySelector('[data-linkc-punto]').value;
  if (!posizione) { toast('Scegli la posizione', 'err'); return; }
  el.disabled = true;
  const { data, error } = await db.rpc('assegna_foto_link', { p_foto_id: riga.dataset.fotoLink, p_posizione_id: posizione, p_punto_id: punto ? Number(punto) : null });
  el.disabled = false;
  if (error) { toast('Foto non assegnata: ' + error.message, 'err'); return; }
  toast('Foto assegnata a ' + ((data && data.posizione) || 'la posizione') + ' ✓', 'ok');
  aggiornaAvvisoFotoLink();
  const c = LINKC.commessa;
  await ricaricaLinkCaricamento();
  if (punto && typeof ricaricaChecklistPosa === 'function') await ricaricaChecklistPosa();
  else if (c && typeof caricaDocumentiCommessa === 'function' && ge('cmd-documenti-finali')) caricaDocumentiCommessa(c).catch(function() {});
}

// Il numero dell'avviso è cambiato (o l'avviso si è chiuso): campanella aggiornata
function aggiornaAvvisoFotoLink() {
  if (typeof ricaricaDopoAzioneAvviso === 'function') ricaricaDopoAzioneAvviso().catch(function() {});
}

function apriScartaFotoLink(el) {
  LINKC.scarta = el.closest('[data-foto-link]').dataset.fotoLink;
  finestraSubappalto('m-scarta-foto-link', '<h3>🗑️ Scarta la foto</h3>' +
    '<div class="f"><label for="linkc-motivo">Motivo (almeno 5 caratteri)</label><textarea id="linkc-motivo" rows="3" maxlength="500" style="width:100%" placeholder="Es. foto mossa, porta sbagliata"></textarea></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeM(\'m-scarta-foto-link\')">Annulla</button>' +
    '<button class="btn p" id="linkc-scarta" onclick="scartaFotoLink()">Scarta</button></div>', 460);
}

async function scartaFotoLink() {
  const motivo = v('linkc-motivo').trim();
  if (!LINKC.scarta) return;
  if (motivo.length < 5) { toast('Scrivi il motivo (almeno 5 caratteri)', 'err'); return; }
  ge('linkc-scarta').disabled = true;
  const { error } = await db.rpc('scarta_foto_link', { p_foto_id: LINKC.scarta, p_motivo: motivo });
  ge('linkc-scarta').disabled = false;
  if (error) { toast('Foto non scartata: ' + error.message, 'err'); return; }
  LINKC.scarta = null;
  closeM('m-scarta-foto-link');
  toast('Foto scartata ✓', 'ok');
  aggiornaAvvisoFotoLink();
  await ricaricaLinkCaricamento();
}

// ── Aggancio al giornale di cantiere (js/35) ──────────────────────────
if (typeof caricaGiornaleCantiere === 'function') {
  const caricaGiornaleCantiereSenzaLink = caricaGiornaleCantiere;
  // eslint-disable-next-line no-global-assign
  caricaGiornaleCantiere = async function(commessa) {
    const box = ge('cmd-foto-subappaltatori');
    if (box) box.innerHTML = '';
    const esito = await caricaGiornaleCantiereSenzaLink.apply(this, arguments);
    try { if (commessa && RUOLI_LINK_CARICAMENTO.includes(ROLE)) await caricaLinkCaricamento(commessa); }
    catch (e) { console.warn('Link di caricamento:', e); }
    return esito;
  };
}
