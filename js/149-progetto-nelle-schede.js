// ════════════════════════════════════════════════════════════════════
// 149 — Progetto tecnico dentro le schede di rilievo (lavori sull'interfaccia,
// richiesta di Erika del 10/12)
// ════════════════════════════════════════════════════════════════════
// Quando l'ingegnere (o chi lavora le schede) apre una scheda di rilievo
// (porte REI, estintori, compartimentazione... e quelle del motore, js/56)
// in cima alla finestra c'è il riquadro «📐 Progetto tecnico» in sola
// lettura: titolo, cliente, tipologia, descrizione, materiali e i file del
// progetto con cos'è ogni file (computo, sopralluogo, piantina... scritto
// dal rappresentante, js/17) e il bottone «Apri».
// - Riquadro chiuso (details): si apre con un tocco, resta aperto o chiuso
//   passando da una scheda all'altra.
// - Si legge una volta per progetto e finestra (PROGETTO_SCHEDE.cache); i
//   permessi sono quelli di sempre: chi non legge i file vede solo i dati.
// - Agganci: htmlBarraSchedeRilievo (js/18a) e il blocco comune di js/56,
//   avvolti qui sotto. Nessun SQL.
// ════════════════════════════════════════════════════════════════════

const PROGETTO_SCHEDE = { cache: {}, aperto: false };

async function leggiProgettoPerSchede(progettoId) {
  const c = PROGETTO_SCHEDE.cache[progettoId];
  if (c && Date.now() - c.letto < 60000) return c;
  let progetto = null;
  const r = await db.from('progetti_tecnici')
    .select('id,titolo,tipologia,descrizione_tecnica,materiali_note,clienti(ragione_sociale)')
    .eq('id', progettoId).maybeSingle();
  if (!r.error) progetto = r.data;
  else {
    const r2 = await db.from('progetti_tecnici')
      .select('id,titolo,tipologia,descrizione_tecnica,materiali_note').eq('id', progettoId).maybeSingle();
    if (!r2.error) progetto = r2.data;
  }
  const ra = await db.from('progetti_tecnici_allegati')
    .select('id,nome_file,storage_path,mime_type,caricato_il')
    .eq('progetto_id', progettoId).order('caricato_il', { ascending: true });
  const dati = { letto: Date.now(), progetto: progetto, allegati: ra.error ? null : (ra.data || []) };
  PROGETTO_SCHEDE.cache[progettoId] = dati;
  return dati;
}

function htmlFileProgettoScheda(a) {
  const parti = typeof partiNomeFileProgetto === 'function' ? partiNomeFileProgetto(a.nome_file) : { descrizione: '', file: a.nome_file };
  const icona = /^image\//.test(a.mime_type || '') ? '🖼️' : (/^video\//.test(a.mime_type || '') ? '🎥' : '📄');
  return '<div style="display:flex;align-items:center;gap:8px;padding:6px 8px;margin-top:5px;background:var(--gl);border-radius:var(--rs);font-size:12px">' +
    '<div style="min-width:0;flex:1;overflow-wrap:anywhere">' + icona + ' ' +
      (parti.descrizione ? '<b>' + esc(parti.descrizione) + '</b><div style="font-size:11px;color:var(--m)">' + esc(parti.file) + '</div>' : esc(a.nome_file)) +
    '</div>' +
    '<button type="button" class="btn sm" style="flex-shrink:0" data-path="' + esc(a.storage_path) + '" onclick="apriFileProgettoScheda(this.dataset.path)">Apri</button>' +
  '</div>';
}

async function apriFileProgettoScheda(path) {
  if (!path) return;
  const { data, error } = await firmaFile('progetti-tecnici', path, 3600);
  if (error || !data || !data.signedUrl) { toast('Impossibile aprire il file: ' + ((error && error.message) || 'file non disponibile'), 'err'); return; }
  window.open(data.signedUrl, '_blank', 'noopener');
}

async function disegnaProgettoNellaScheda() {
  const box = ge('mrt-progetto-scheda');
  const s = typeof schedaRilievoAperta !== 'undefined' ? schedaRilievoAperta : null;
  const progettoId = (s && s.progettoId) || (typeof currentRilievoProgettoId !== 'undefined' ? currentRilievoProgettoId : null);
  if (!box || !progettoId) { if (box) box.remove(); return; }
  let d;
  try { d = await leggiProgettoPerSchede(progettoId); } catch (e) { box.remove(); return; }
  if (!ge('mrt-progetto-scheda')) return; // la scheda è cambiata nel frattempo
  const p = d.progetto;
  if (!p) { box.remove(); return; }
  const materiali = String(p.materiali_note || '').split('\n').map(function(x) { return x.trim(); }).filter(Boolean);
  const allegati = d.allegati;
  box.innerHTML =
    '<details id="mrt-progetto-dettagli"' + (PROGETTO_SCHEDE.aperto ? ' open' : '') + ' ontoggle="PROGETTO_SCHEDE.aperto=this.open">' +
      '<summary style="cursor:pointer;font-weight:700;font-size:13px">📐 Progetto tecnico: ' + esc(p.titolo || '') +
        (allegati && allegati.length ? ' <span style="font-weight:400;color:var(--m)">· ' + allegati.length + ' file</span>' : '') + '</summary>' +
      '<div style="font-size:12px;color:var(--m);margin-top:6px">' +
        esc((p.clienti && p.clienti.ragione_sociale) || '') + ((p.clienti && p.clienti.ragione_sociale) && p.tipologia ? ' · ' : '') + esc(p.tipologia || '') + '</div>' +
      '<div style="font-size:12px;font-weight:600;margin:8px 0 4px">Descrizione / studio tecnico</div>' +
      '<div style="font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere">' + esc(p.descrizione_tecnica || 'Nessuna descrizione inserita.') + '</div>' +
      (materiali.length ? '<div style="font-size:12px;font-weight:600;margin:8px 0 4px">Materiali necessari</div>' +
        '<div style="font-size:13px">' + materiali.map(function(m) { return '<div style="overflow-wrap:anywhere">• ' + esc(m) + '</div>'; }).join('') + '</div>' : '') +
      '<div style="font-size:12px;font-weight:600;margin:8px 0 2px">File del progetto</div>' +
      (allegati === null ? '<div style="font-size:12px;color:var(--m)">File non leggibili da qui: aprili dalla scheda del progetto.</div>'
        : (allegati.length ? allegati.map(htmlFileProgettoScheda).join('') : '<div style="font-size:12px;color:var(--m)">Nessun file.</div>')) +
      '<div style="font-size:11px;color:var(--m);margin-top:6px">Solo lettura: il progetto si modifica dalla sua scheda.</div>' +
    '</details>';
  box.style.display = '';
}

function htmlSegnapostoProgettoScheda() {
  setTimeout(disegnaProgettoNellaScheda, 0);
  return '<div class="card" id="mrt-progetto-scheda" style="margin-bottom:12px;display:none"></div>';
}

// Aggancio 1: barra comune delle schede di js/18a (tutte le schede con il progetto)
if (typeof htmlBarraSchedeRilievo === 'function') {
  const htmlBarraSenzaProgetto = htmlBarraSchedeRilievo;
  // eslint-disable-next-line no-global-assign
  htmlBarraSchedeRilievo = function() {
    const barra = htmlBarraSenzaProgetto.apply(this, arguments);
    if (!barra) return barra;
    try { return htmlSegnapostoProgettoScheda() + barra; } catch (e) { return barra; }
  };
}

// Aggancio 2: il blocco comune del motore (js/56) non ha la barra
if (typeof disegnaSchedaMotore === 'function') {
  const disegnaSchedaMotoreSenzaProgetto = disegnaSchedaMotore;
  // eslint-disable-next-line no-global-assign
  disegnaSchedaMotore = async function() {
    const r = await disegnaSchedaMotoreSenzaProgetto.apply(this, arguments);
    try {
      const box = ge('mrt-content');
      if (box && !ge('mrt-progetto-scheda') && typeof MOTORE_SCHEDE !== 'undefined' && MOTORE_SCHEDE.famiglia === FAMIGLIA_COMUNE) {
        box.insertAdjacentHTML('afterbegin', htmlSegnapostoProgettoScheda());
      }
    } catch (e) { /* niente */ }
    return r;
  };
}

// Un file caricato nel progetto (verifica tecnica, finestra del progetto,
// foto delle schede, coda offline) fa rileggere il riquadro alla prossima scheda
if (typeof caricaFileNelProgetto === 'function') {
  const caricaFileSenzaRilettura = caricaFileNelProgetto;
  // eslint-disable-next-line no-global-assign
  caricaFileNelProgetto = async function(progettoId) {
    const r = await caricaFileSenzaRilettura.apply(this, arguments);
    try { delete PROGETTO_SCHEDE.cache[progettoId]; } catch (e) { /* niente */ }
    return r;
  };
}
