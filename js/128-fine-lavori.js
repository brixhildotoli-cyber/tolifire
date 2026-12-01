// ── F20.9 Fine lavori (sql/177) ─────────────────────────────────────────
// Scelte di Erika del 01/12:
//   - «Fine lavori» (finestra «Stato e storico» di js/18i, anche dal bottone
//     «Segna Fine lavori» del cronoprogramma di js/34): NESSUN BLOCCO. Se la
//     checklist di posa (js/125) ha posizioni non posate compare l'elenco e il
//     capo tecnico scrive il motivo (obbligatorio solo in quel caso): il
//     titolare riceve un avviso. Giorni lavorativi stimati contro effettivi:
//     la causa del ritardo si sceglie da una lista SOLO se si è in ritardo.
//     Si salva con segna_fine_lavori (il database ricontrolla motivo e causa);
//     la commessa passa alla segreteria come prima (box «🏁 Fine lavori» di
//     js/36, avviso del passo).
//   - Verbale di consegna: SOLO PDF mandato per email (niente firma su
//     schermo). Lo preparano capo tecnico, segreteria o titolare nel riquadro
//     «📝 Verbale di consegna» (#cmd-verbale-consegna, sotto il box della fine
//     lavori): posizioni posate, non posate con il motivo, differenze dal
//     cantiere (js/127), lavori extra (js/36). Il PDF va nella cartella
//     Chiusura (come la dichiarazione di js/37), si scarica e si apre la mail
//     al referente del cliente (mailto, il PDF si allega a mano). La
//     segreteria registra la risposta: verbale firmato (file nella cartella) o
//     riserve del cliente con le foto → avviso al rappresentante e al capo
//     tecnico (lo manda il database).
//   - Silenzio-assenso SPENTO (regola in Impostazioni > Regole): il verbale
//     resta «da firmare» e dopo 5 giorni lavorativi la segreteria lo trova in
//     «Cosa tocca a me» da sollecitare.
// Senza sql/177 (fine_lavori_attiva) tutto come prima, senza errori.

const FINE = { attiva: null, cambio: null, scheda: null, commessa: null, verbale: null, risposta: null };
const RUOLI_FINE_LAVORI = ['titolare', 'segreteria', 'capo_tecnico', 'rappresentante'];
const CAUSE_RITARDO_FINE = {
  meteo: 'Meteo',
  cliente: 'Cliente (accessi, cantiere non pronto, richieste)',
  materiale: 'Materiale arrivato tardi',
  rilievo: 'Rilievo da rifare o sbagliato',
  nostro: 'Organizzazione nostra',
  altro: 'Altro (scrivi quale)'
};
const STATI_VERBALE_CONSEGNA = {
  da_firmare: { testo: '✉️ Da firmare', classe: 'bwarn' },
  firmato: { testo: '✅ Firmato dal cliente', classe: 'bok' },
  con_riserve: { testo: '⚠️ Firmato con riserve', classe: 'berr' },
  accettato_silenzio: { testo: '✅ Accettato (silenzio-assenso)', classe: 'bok' },
  annullato: { testo: 'Annullato', classe: 'bgray' }
};
const PREFISSO_FILE_VERBALE_CONSEGNA = 'Verbale_consegna_';
// Testo predefinito del verbale, DA CONFERMARE DA TOLI.
const TESTO_VERBALE_CONSEGNA =
  'Il committente prende in consegna le opere sopra elencate, eseguite da TOLI FIRE nell\'ambito della commessa indicata, ' +
  'e dichiara di averle visionate. Eventuali riserve (difetti, opere mancanti o non conformi) vanno scritte nello spazio ' +
  'qui sotto, con foto se utile, e il verbale va restituito firmato.';

async function verificaFineLavoriDisponibile() {
  if (FINE.attiva !== null) return FINE.attiva;
  if (typeof ROLE === 'undefined' || !ROLE) return false;   // prima dell'accesso non si decide
  if (!RUOLI_FINE_LAVORI.includes(ROLE)) { FINE.attiva = false; return false; }
  try {
    const { data, error } = await db.rpc('fine_lavori_attiva');
    if (!error) FINE.attiva = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883') FINE.attiva = false;   // sql/177 non c'è
    else { console.warn('Fine lavori:', error.message); return false; }   // errore passeggero: si riprova
  } catch (e) { return false; }
  return FINE.attiva;
}

if (typeof TIPI_AVVISO !== 'undefined' && TIPI_AVVISO) {
  [['fine_lavori_non_posate', '🏁', 'Fine lavori con posizioni non posate'], ['verbale_riserve', '⚠️', 'Riserve del cliente sul verbale di consegna']].forEach(function(t) {
    if (!TIPI_AVVISO[t[0]]) TIPI_AVVISO[t[0]] = { icona: t[1], nome: t[2] };
  });
}

// ── Piccoli aiuti ─────────────────────────────────────────────────────
function dataFine(ts) {
  return ts ? new Date(ts).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
}
function finestraFine(id) {
  let m = ge(id);
  if (!m) {
    m = document.createElement('div');
    m.className = 'mo';
    m.id = id;
    document.body.appendChild(m);
  }
  return m;
}
function testoPosizioneFine(p) {
  return [p.codice, p.ubicazione].filter(Boolean).join(' · ');
}
async function leggiFineLavori(commessaId) {
  const { data, error } = await db.rpc('fine_lavori_commessa', { p_commessa_id: commessaId });
  if (error) { console.warn('Fine lavori:', error.message); return null; }
  return data;
}

// ── Finestra «Stato e storico»: posizioni non posate e giorni ─────────
function htmlCambioFineLavori(d) {
  const non = d.non_posate || [];
  const g = d.giorni || {};
  const parti = [];
  if (non.length) {
    parti.push('<div class="al2 w" style="margin:0 0 8px"><b>⚠️ ' + (non.length === 1 ? '1 posizione non posata' : non.length + ' posizioni non posate') +
      '</b> (checklist di posa incompleta): ' + non.map(function(p) {
        return esc(testoPosizioneFine(p)) + ' (' + esc(p.fatti) + ' su ' + esc(p.totale) + ')';
      }).join(', ') + '.<br>«Fine lavori» si segna lo stesso: scrivi il motivo, il titolare riceve un avviso.</div>' +
      '<div class="f"><label>Motivo delle posizioni non posate *</label><textarea id="msc-fl-motivo" rows="2" maxlength="1000" ' +
      'placeholder="Es. P-92: il cliente non ha liberato il corridoio, si posa con un nuovo appuntamento" oninput="aggiornaCambioStatoCommessa()"></textarea></div>');
  } else if (Number(d.con_checklist) > 0) {
    parti.push('<div style="font-size:12px;margin:0 0 8px">✅ Checklist di posa completa: ' + esc(d.con_checklist) + ' posizioni posate.</div>');
  }
  if (g.stimati !== null && g.stimati !== undefined) {
    parti.push('<div style="font-size:12px;margin:0 0 6px">📅 Giorni lavorativi: stimati <b>' + esc(g.stimati) + '</b>, effettivi <b>' + esc(g.effettivi) + '</b>' +
      (g.ritardo ? ' <span style="color:var(--r)">(in ritardo di ' + esc(Number(g.effettivi) - Number(g.stimati)) + ')</span>' : ' (in tempo)') + '</div>');
    if (g.ritardo) {
      parti.push('<div class="f"><label>Causa del ritardo *</label><select id="msc-fl-causa" onchange="aggiornaCambioStatoCommessa()">' +
        '<option value="">— scegli —</option>' + Object.keys(CAUSE_RITARDO_FINE).map(function(k) { return '<option value="' + k + '">' + esc(CAUSE_RITARDO_FINE[k]) + '</option>'; }).join('') +
        '</select></div><div class="f" id="msc-fl-altro" style="display:none"><label>Quale? *</label><input id="msc-fl-causa-testo" maxlength="300" oninput="aggiornaCambioStatoCommessa()"></div>');
    }
  } else {
    parti.push('<div style="font-size:12px;color:var(--m);margin:0 0 6px">📅 Date dei lavori non fissate: nessun confronto dei giorni.</div>');
  }
  return parti.join('');
}

// Cosa manca per poter premere «Conferma» (vuoto = si può)
function mancaCambioFineLavori() {
  const d = FINE.cambio;
  if (!d) return '';
  if ((d.non_posate || []).length && (v('msc-fl-motivo') || '').trim().length < 5) return 'Scrivi il motivo delle posizioni non posate (almeno 5 caratteri)';
  if (d.giorni && d.giorni.ritardo) {
    const causa = v('msc-fl-causa');
    if (!causa) return 'Scegli la causa del ritardo';
    if (causa === 'altro' && (v('msc-fl-causa-testo') || '').trim().length < 3) return 'Scrivi la causa del ritardo';
  }
  return '';
}

function fineLavoriScelto() {
  return typeof tipoCambioStatoCommessa === 'function' && tipoCambioStatoCommessa() === 'avanti' && v('msc-stato') === 'fine_lavori';
}

// Chiamata da salvaStatoCommessa (js/18i): con sql/177 «Fine lavori» passa
// da segna_fine_lavori; negli altri casi null (cambia_stato_commessa).
function rpcCambioStatoFineLavori(commessaId, stato, tipo, nota) {
  if (FINE.attiva !== true || stato !== 'fine_lavori' || tipo !== 'avanti' || !FINE.cambio || FINE.cambio.commessa_id !== commessaId || !ge('msc-fine-lavori')) return null;
  const causa = FINE.cambio.giorni && FINE.cambio.giorni.ritardo ? (v('msc-fl-causa') || null) : null;
  return db.rpc('segna_fine_lavori', {
    p_commessa_id: commessaId,
    p_motivo_non_posate: (FINE.cambio.non_posate || []).length ? (v('msc-fl-motivo') || '').trim() : null,
    p_causa_ritardo: causa,
    p_causa_testo: causa === 'altro' ? (v('msc-fl-causa-testo') || '').trim() : null,
    p_nota: nota || null
  }).then(function(r) {
    if (r.error) return r;
    FINE.ultimo = { commessaId: commessaId, esito: r.data };
    return { data: 'fine_lavori', error: null };
  });
}

if (typeof apriStatoCommessa === 'function') {
  const apriStatoCommessaSenzaFine = apriStatoCommessa;
  // eslint-disable-next-line no-global-assign
  apriStatoCommessa = async function(commessaId) {
    FINE.cambio = null;
    const esito = await apriStatoCommessaSenzaFine.apply(this, arguments);
    try {
      const sel = ge('msc-stato');
      const c = typeof commessaStatoAperta !== 'undefined' ? commessaStatoAperta : null;
      if (!sel || !c || c.stato !== 'in_corso' || !Array.from(sel.options).some(function(o) { return o.value === 'fine_lavori'; })) return esito;
      if (!(await verificaFineLavoriDisponibile())) return esito;
      const d = await leggiFineLavori(c.id);
      if (!d || !ge('msc-stato') || commessaStatoAperta !== c) return esito;
      FINE.cambio = d;
      const box = document.createElement('div');
      box.id = 'msc-fine-lavori';
      box.innerHTML = htmlCambioFineLavori(d);
      const dopo = ge('msc-checklist') || ge('msc-spiegazione');
      dopo.parentNode.insertBefore(box, dopo.nextSibling);
      aggiornaCambioStatoCommessa();
    } catch (e) { console.warn('Fine lavori:', e); }
    return esito;
  };
}

if (typeof aggiornaCambioStatoCommessa === 'function') {
  const aggiornaCambioSenzaFine = aggiornaCambioStatoCommessa;
  // eslint-disable-next-line no-global-assign
  aggiornaCambioStatoCommessa = function() {
    const esito = aggiornaCambioSenzaFine.apply(this, arguments);
    const box = ge('msc-fine-lavori');
    if (box) {
      const si = fineLavoriScelto();
      box.style.display = si ? '' : 'none';
      if (ge('msc-fl-altro')) ge('msc-fl-altro').style.display = v('msc-fl-causa') === 'altro' ? '' : 'none';
      const bottone = ge('msc-conferma');
      if (si && bottone && mancaCambioFineLavori()) bottone.disabled = true;
    }
    return esito;
  };
}

if (typeof salvaStatoCommessa === 'function') {
  const salvaStatoSenzaFine = salvaStatoCommessa;
  // eslint-disable-next-line no-global-assign
  salvaStatoCommessa = async function() {
    const c = typeof commessaStatoAperta !== 'undefined' ? commessaStatoAperta : null;
    if (ge('msc-fine-lavori') && fineLavoriScelto()) {
      const manca = mancaCambioFineLavori();
      if (manca) { toast(manca, 'err'); return; }
    }
    FINE.ultimo = null;
    const esito = await salvaStatoSenzaFine.apply(this, arguments);
    try {
      const u = FINE.ultimo;
      if (u && c && u.commessaId === c.id) {
        if (u.esito && u.esito.non_posate) toast('Fine lavori segnata con ' + u.esito.non_posate + ' posizioni non posate: il titolare è avvisato', 'ok');
        if (typeof commessaApertaId !== 'undefined' && commessaApertaId === c.id && typeof caricaSchedaCommessa === 'function') await caricaSchedaCommessa(c.id);
      }
    } catch (e) { console.warn('Fine lavori:', e); }
    return esito;
  };
}

// ── Riquadro «📝 Verbale di consegna» nella scheda della commessa ─────
function htmlRigaFineLavori(f) {
  if (!f) return '';
  const pezzi = [];
  if (f.giorni_stimati !== null && f.giorni_stimati !== undefined) {
    const causa = f.causa_ritardo ? String(CAUSE_RITARDO_FINE[f.causa_ritardo] || f.causa_ritardo).replace(' (scrivi quale)', '') : '';
    pezzi.push('📅 Giorni lavorativi: stimati ' + esc(f.giorni_stimati) + ', effettivi ' + esc(f.giorni_effettivi) +
      (causa ? ' · ritardo: ' + esc(causa) + (f.causa_testo ? ' (' + esc(f.causa_testo) + ')' : '') : ''));
  }
  if ((f.non_posate || []).length) {
    pezzi.push('<span style="color:var(--a)">⚠️ Posizioni non posate: ' + esc(f.non_posate.join(', ')) + '</span> · motivo: ' + esc(f.motivo_non_posate || ''));
  }
  return pezzi.length ? '<div style="font-size:12px;margin-top:6px">' + pezzi.join('<br>') + '</div>' : '';
}

function htmlVerbaleConsegna(vc, d, commessa) {
  const s = STATI_VERBALE_CONSEGNA[vc.stato] || { testo: vc.stato, classe: 'bgray' };
  const puoFile = typeof puoCaricareDocumentiCommessa === 'function' && puoCaricareDocumentiCommessa(commessa);
  const bottoni = [];
  const id = esc(vc.id);
  if (vc.stato === 'da_firmare' || vc.stato === 'accettato_silenzio') {
    if (d.puo_risposta && puoFile) {
      bottoni.push('<button class="btn sm p" data-verbale="' + id + '" onclick="apriRispostaVerbale(this.dataset.verbale, \'firmato\')">✅ Firmato dal cliente</button>');
      bottoni.push('<button class="btn sm" data-verbale="' + id + '" onclick="apriRispostaVerbale(this.dataset.verbale, \'con_riserve\')">⚠️ Riserve del cliente</button>');
    }
  }
  if (vc.stato === 'da_firmare') {
    if (d.puo_risposta) bottoni.push('<button class="btn sm' + (vc.da_sollecitare ? ' p' : '') + '" data-verbale="' + id + '" onclick="sollecitaVerbaleConsegna(this.dataset.verbale)">📣 Sollecita</button>');
    else if (d.puo_verbale) bottoni.push('<button class="btn sm" data-verbale="' + id + '" onclick="mailVerbaleConsegna(this.dataset.verbale, false)">✉️ Rimanda la mail</button>');
    if (d.puo_risposta) bottoni.push('<button class="btn sm" data-verbale="' + id + '" onclick="annullaVerbaleConsegna(this.dataset.verbale)">✕ Annulla</button>');
  }
  const file = function(path, testo) {
    return '<button class="btn sm" style="padding:1px 8px" data-path="' + esc(path) + '" onclick="scaricaDocumentoCommessa(this.dataset.path)">' + testo + '</button>';
  };
  return '<div style="padding:8px 0;border-top:0.5px solid var(--bo)" data-verbale-consegna="' + id + '">' +
    '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><b>Verbale n. ' + esc(vc.numero) + '</b> <span class="bx ' + s.classe + '">' + esc(s.testo) + '</span> ' + file(vc.pdf_path, '📄 PDF') +
      (vc.firmato_path ? ' ' + file(vc.firmato_path, '🖊️ Firmato') : '') + '</div>' +
    '<div style="font-size:12px;color:var(--m);margin-top:2px">Mandato a ' + esc(vc.inviato_a) + ' il ' + esc(dataFine(vc.inviato_il)) +
      (vc.inviato_da_nome ? ' da ' + esc(vc.inviato_da_nome) : '') +
      (vc.stato === 'da_firmare' && vc.scadenza_silenzio ? ' · ' + (vc.silenzio_assenso ? 'mandato con il silenzio-assenso: senza risposta vale dal ' : 'da sollecitare dal ') + esc(dataFine(vc.scadenza_silenzio)) : '') +
      (vc.solleciti ? ' · solleciti: ' + esc(vc.solleciti) + ' (ultimo ' + esc(dataFine(vc.sollecitato_il)) + ')' : '') +
      (vc.risposta_il && vc.stato !== 'da_firmare' && vc.stato !== 'annullato' ? ' · risposta registrata il ' + esc(dataFine(vc.risposta_il)) + (vc.risposta_da_nome ? ' (' + esc(vc.risposta_da_nome) + ')' : '') : '') +
      (vc.stato === 'annullato' && vc.annullato_motivo ? ' · ' + esc(vc.annullato_motivo) : '') + '</div>' +
    (vc.stato === 'da_firmare' && vc.da_sollecitare ? '<div style="font-size:12px;color:var(--a);margin-top:2px">📣 Nessuna risposta: va sollecitato.</div>' : '') +
    (vc.riserve ? '<div class="al2 e" style="margin:6px 0 0">Riserve del cliente: ' + esc(vc.riserve) +
      ((vc.riserve_foto || []).length ? '<div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap">' + vc.riserve_foto.map(function(p, i) { return file(p, '📷 Foto ' + (i + 1)); }).join('') + '</div>' : '') + '</div>' : '') +
    (bottoni.length ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' + bottoni.join('') + '</div>' : '') +
    '</div>';
}

async function caricaVerbaleConsegna(commessa) {
  const box = ge('cmd-verbale-consegna');
  if (!box) return;
  box.innerHTML = '';
  FINE.scheda = null; FINE.commessa = null;
  if (!commessa || !['fine_lavori', 'chiusa'].includes(commessa.stato) || !RUOLI_FINE_LAVORI.includes(ROLE)) return;
  if (!(await verificaFineLavoriDisponibile())) return;
  const d = await leggiFineLavori(commessa.id);
  if (!d || (typeof commessaApertaId !== 'undefined' && commessaApertaId && commessaApertaId !== commessa.id)) return;
  FINE.scheda = d; FINE.commessa = commessa;
  const verbali = d.verbali || [];
  const aperto = verbali.some(function(x) { return x.stato === 'da_firmare'; });
  const puoFile = typeof puoCaricareDocumentiCommessa === 'function' && puoCaricareDocumentiCommessa(commessa);
  const prepara = d.puo_verbale && puoFile && !aperto
    ? '<button class="btn sm' + (verbali.length ? '' : ' p') + '" id="cmd-verbale-prepara" onclick="apriVerbaleConsegna()">📝 ' + (verbali.length ? 'Prepara un nuovo verbale' : 'Prepara il verbale di consegna') + '</button>' : '';
  box.innerHTML = '<div class="card" data-verbale-box>' +
    '<div style="font-size:14px;font-weight:700">📝 Verbale di consegna</div>' +
    '<div style="font-size:12px;color:var(--m);margin-top:2px">PDF con le posizioni posate, le differenze dal cantiere e i lavori extra, mandato al cliente per email. ' +
      (d.silenzio_attivo
        ? 'Silenzio-assenso acceso: senza risposta dopo ' + esc(d.silenzio_gg) + ' giorni lavorativi il verbale vale come accettato.'
        : 'Il silenzio del cliente non vale come accettazione: dopo ' + esc(d.silenzio_gg) + ' giorni lavorativi senza risposta la segreteria sollecita.') + '</div>' +
    htmlRigaFineLavori(d.fine) +
    (verbali.length ? '<div style="margin-top:8px">' + verbali.map(function(x) { return htmlVerbaleConsegna(x, d, commessa); }).join('') + '</div>'
      : '<div style="font-size:13px;margin-top:8px;color:var(--a)">⚠️ Verbale di consegna non ancora mandato al cliente.</div>') +
    (prepara ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">' + prepara + '</div>' : '') +
    '</div>';
}

if (typeof caricaRiepilogoChiusuraCommessa === 'function') {
  const caricaRiepilogoChiusuraSenzaVerbale = caricaRiepilogoChiusuraCommessa;
  // eslint-disable-next-line no-global-assign
  caricaRiepilogoChiusuraCommessa = async function(commessa) {
    if (ge('cmd-verbale-consegna')) ge('cmd-verbale-consegna').innerHTML = '';
    const esito = await caricaRiepilogoChiusuraSenzaVerbale.apply(this, arguments);
    try { await caricaVerbaleConsegna(commessa); } catch (e) { console.warn('Verbale di consegna:', e); }
    return esito;
  };
}
if (typeof caricaSchedaCommessa === 'function') {
  const caricaSchedaCommessaSenzaVerbale = caricaSchedaCommessa;
  // eslint-disable-next-line no-global-assign
  caricaSchedaCommessa = async function() {
    if (ge('cmd-verbale-consegna')) ge('cmd-verbale-consegna').innerHTML = '';
    return caricaSchedaCommessaSenzaVerbale.apply(this, arguments);
  };
}

async function ricaricaVerbaleConsegna() {
  if (FINE.commessa) await caricaVerbaleConsegna(FINE.commessa);
}

// ── Finestra del verbale ──────────────────────────────────────────────
function righeVerbaleConsegna(d) {
  const f = d.fine || {};
  return {
    posate: d.posate || [],
    nonPosate: d.non_posate || [],
    motivo: f.motivo_non_posate || '',
    differenze: (d.differenze || []).filter(function(x) { return x.stato !== 'registrata'; }),
    extra: d.extra || []
  };
}

function testoEsitoDifferenza(x) {
  if (x.decisione && typeof DECISIONI_DIFFERENZA !== 'undefined' && DECISIONI_DIFFERENZA[x.decisione]) return DECISIONI_DIFFERENZA[x.decisione];
  return { da_decidere: 'da decidere', in_variante: 'in variante al cliente', decisa: 'decisa', eseguita: 'fatta' }[x.stato] || x.stato || '';
}
function testoStatoExtra(x) {
  return typeof ETICHETTE_STATO_LAVORO_EXTRA !== 'undefined' && ETICHETTE_STATO_LAVORO_EXTRA[x.stato] ? ETICHETTE_STATO_LAVORO_EXTRA[x.stato] : x.stato;
}

function apriVerbaleConsegna() {
  const d = FINE.scheda, c = FINE.commessa;
  if (!d || !c || !d.puo_verbale) return;
  const r = righeVerbaleConsegna(d);
  const elenco = function(titolo, righe, vuoto) {
    return '<div style="font-size:13px;font-weight:700;margin-top:10px">' + titolo + '</div>' +
      (righe.length ? righe.map(function(x) { return '<div style="font-size:12px;padding:2px 0">' + x + '</div>'; }).join('') : '<div style="font-size:12px;color:var(--m)">' + vuoto + '</div>');
  };
  const m = finestraFine('m-verbale-consegna');
  m.innerHTML = '<div class="modal" style="max-width:640px"><button class="x" onclick="closeM(\'m-verbale-consegna\')">×</button>' +
    '<h3>📝 Verbale di consegna</h3>' +
    '<div style="font-size:12px;color:var(--m)">Commessa ' + esc(c.codice) + (d.cliente ? ' · ' + esc(d.cliente) : '') + '</div>' +
    elenco('✅ Posizioni posate (' + r.posate.length + ')', r.posate.map(function(p) { return esc(testoPosizioneFine(p)) + (p.nome_lavorazione ? ' · ' + esc(p.nome_lavorazione) : ''); }),
      Number(d.con_checklist) > 0 ? 'Nessuna posizione posata.' : 'Nessuna posizione con la checklist di posa: nel PDF «lavori eseguiti come da preventivo».') +
    (r.nonPosate.length ? elenco('⚠️ Posizioni non posate (' + r.nonPosate.length + ')', r.nonPosate.map(function(p) { return esc(testoPosizioneFine(p)); }), '') +
      (r.motivo ? '<div style="font-size:12px;color:var(--m)">Motivo: ' + esc(r.motivo) + '</div>' : '') : '') +
    elenco('📐 Differenze dal cantiere (' + r.differenze.length + ')', r.differenze.map(function(x) { return 'n. ' + esc(x.numero) + ' ' + esc(x.testo) + ' · ' + esc(testoEsitoDifferenza(x)); }), 'Nessuna differenza.') +
    elenco('➕ Lavori extra (' + r.extra.length + ')', r.extra.map(function(x) { return 'n. ' + esc(x.numero) + ' ' + esc(x.descrizione) + ' · ' + esc(testoStatoExtra(x)); }), 'Nessun lavoro extra.') +
    '<div class="f" style="margin-top:10px"><label>Email del cliente *</label><input id="vcf-email" type="email" maxlength="200" value="' + esc(d.referente_email || '') + '" placeholder="referente@cliente.it"></div>' +
    '<div class="f"><label>Referente che firma</label><input id="vcf-referente" maxlength="120" value="' + esc(d.referente_nome || '') + '"></div>' +
    '<div class="f"><label>Note nel verbale</label><textarea id="vcf-note" rows="2" maxlength="1000"></textarea></div>' +
    '<div style="font-size:12px;color:var(--m)">«Salva e manda» mette il PDF nella cartella Chiusura, lo scarica e apre la mail al cliente: <b>allega il PDF appena scaricato</b>.' +
      (d.silenzio_attivo ? ' Nel PDF c\'è la clausola del silenzio-assenso (' + esc(d.silenzio_gg) + ' giorni lavorativi).' : '') + '</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:12px">' +
      '<button class="btn" onclick="closeM(\'m-verbale-consegna\')">Chiudi</button>' +
      '<button class="btn" id="vcf-scarica" onclick="scaricaVerbaleConsegna()">⬇️ Scarica soltanto</button>' +
      '<button class="btn p" id="vcf-salva" onclick="salvaVerbaleConsegna()">💾 Salva e manda per email</button></div></div>';
  openM('m-verbale-consegna');
}

async function creaPdfVerbaleConsegna() {
  const d = FINE.scheda, c = FINE.commessa;
  if (!d || !c) return null;
  if (!(await preparaPDF())) return null;
  const r = righeVerbaleConsegna(d);
  const referente = (v('vcf-referente') || '').trim();
  const note = (v('vcf-note') || '').trim();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const margine = 16, larghezza = 210, destra = larghezza - margine, utile = destra - margine;
  const verde = [8, 80, 65];

  // Intestazione come la dichiarazione di corretta messa in opera (js/37)
  doc.setFillColor(verde[0], verde[1], verde[2]);
  doc.rect(0, 0, larghezza, 34, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.setTextColor(255, 255, 255);
  doc.text('TOLI FIRE', margine, 16);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  doc.text('Via Bellatalla 62, Ospedaletto — 56121 Pisa', margine, 23);
  doc.text('P.IVA: 02490980501 — amministrazione@toli-fire.com', margine, 28);
  doc.setFontSize(10);
  doc.text('Verbale di consegna dei lavori', destra, 16, { align: 'right' });
  doc.text('Commessa ' + c.codice, destra, 22, { align: 'right' });

  let y = 46;
  doc.setTextColor(25, 25, 25); doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
  doc.text('VERBALE DI CONSEGNA DEI LAVORI', larghezza / 2, y, { align: 'center' });
  y += 9;
  function spazio(h) { if (y + h > 272) { doc.addPage(); y = 20; } }
  function titolo(t) {
    spazio(12);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(verde[0], verde[1], verde[2]);
    doc.text(t, margine, y);
    doc.setDrawColor(verde[0], verde[1], verde[2]); doc.line(margine, y + 1.5, destra, y + 1.5);
    doc.setTextColor(25, 25, 25); y += 6;
  }
  function paragrafo(t, dim) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(dim || 9);
    doc.splitTextToSize(t, utile).forEach(function(riga) { spazio(5); doc.text(riga, margine, y); y += 4.4; });
    y += 2;
  }
  function tabella(testa, righe, colonne) {
    doc.autoTable({
      startY: y, margin: { top: 18, right: margine, bottom: 24, left: margine },
      head: [testa], body: righe, theme: 'grid',
      headStyles: { fillColor: verde, textColor: [255, 255, 255], fontStyle: 'bold' },
      styles: { fontSize: 8, cellPadding: 2.5, valign: 'top' }, columnStyles: colonne || {}
    });
    y = doc.lastAutoTable.finalY + 8;
  }

  const sede = typeof testoSedeCommessa === 'function' ? testoSedeCommessa(c.sedi_cliente) : '';
  const fine = d.fine && d.fine.data_fine ? fd(d.fine.data_fine) : '';
  const inizio = d.giorni && d.giorni.inizio ? fd(d.giorni.inizio) : '';
  doc.autoTable({
    startY: y, margin: { top: 18, right: margine, bottom: 24, left: margine },
    body: [
      ['Committente', d.cliente || ''],
      ['Luogo dei lavori', sede || ''],
      ['Commessa', c.codice + (d.preventivo_numero ? ' — preventivo n. ' + d.preventivo_numero : '')],
      ['Lavoro', c.titolo || d.titolo || ''],
      ['Periodo dei lavori', inizio && fine ? 'dal ' + inizio + ' al ' + fine : (fine ? 'ultimati il ' + fine : '')],
      ['Referente del committente', referente]
    ],
    theme: 'grid', styles: { fontSize: 9, cellPadding: 2.5, valign: 'top' },
    columnStyles: { 0: { cellWidth: 44, fontStyle: 'bold', fillColor: [240, 245, 243] }, 1: { cellWidth: utile - 44 } }
  });
  y = doc.lastAutoTable.finalY + 8;

  titolo('POSIZIONI POSATE');
  if (r.posate.length) tabella(['Posizione', 'Ubicazione', 'Lavorazione'], r.posate.map(function(p) { return [p.codice || '', p.ubicazione || '', p.nome_lavorazione || '']; }),
    { 0: { cellWidth: 24 }, 1: { cellWidth: 80 }, 2: { cellWidth: utile - 104 } });
  else paragrafo('Lavori eseguiti come da ' + (d.preventivo_numero ? 'preventivo n. ' + d.preventivo_numero : 'commessa ' + c.codice) + '.');
  if (r.nonPosate.length) {
    titolo('POSIZIONI NON POSATE');
    tabella(['Posizione', 'Ubicazione'], r.nonPosate.map(function(p) { return [p.codice || '', p.ubicazione || '']; }), { 0: { cellWidth: 24 }, 1: { cellWidth: utile - 24 } });
    if (r.motivo) paragrafo('Motivo: ' + r.motivo, 8.5);
  }
  if (r.differenze.length) {
    titolo('DIFFERENZE RISPETTO AL PROGETTO');
    tabella(['N.', 'Differenza', 'Esito'], r.differenze.map(function(x) { return [String(x.numero), x.testo || '', testoEsitoDifferenza(x)]; }),
      { 0: { cellWidth: 12 }, 1: { cellWidth: 110 }, 2: { cellWidth: utile - 122 } });
  }
  if (r.extra.length) {
    titolo('LAVORI EXTRA');
    tabella(['N.', 'Descrizione', 'Stato'], r.extra.map(function(x) { return [String(x.numero), x.descrizione || '', testoStatoExtra(x) + (x.preventivo_numero ? ' (preventivo n. ' + x.preventivo_numero + ')' : '')]; }),
      { 0: { cellWidth: 12 }, 1: { cellWidth: 110 }, 2: { cellWidth: utile - 122 } });
  }
  if (note) { titolo('NOTE'); paragrafo(note); }
  titolo('CONSEGNA');
  paragrafo(TESTO_VERBALE_CONSEGNA);
  if (d.silenzio_attivo) {
    paragrafo('Come previsto dalle condizioni del preventivo, in assenza di risposta entro ' + d.silenzio_gg +
      ' giorni lavorativi dal ricevimento il presente verbale si intende accettato senza riserve.', 8.5);
  }
  spazio(70);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5);
  doc.text('Riserve del committente', margine, y);
  doc.setDrawColor(150, 150, 150); doc.rect(margine, y + 2, utile, 28);
  y += 38;
  doc.setFont('helvetica', 'normal');
  doc.text('Data', margine, y); doc.line(margine + 12, y + 0.8, margine + 60, y + 0.8);
  const xFirma = 112;
  doc.setFont('helvetica', 'bold'); doc.text('Il committente', xFirma, y);
  doc.setFont('helvetica', 'normal'); doc.text(referente || 'Nome e cognome', xFirma, y + 6);
  doc.rect(xFirma, y + 9, destra - xFirma, 18);
  doc.setFontSize(8); doc.setTextColor(120, 120, 120); doc.text('Timbro e firma', xFirma + 2, y + 13); doc.setTextColor(25, 25, 25);
  const pagine = doc.getNumberOfPages();
  for (let p = 1; p <= pagine; p++) {
    doc.setPage(p); doc.setFontSize(8); doc.setTextColor(120, 120, 120);
    doc.text('Verbale di consegna — Commessa ' + c.codice + ' — pagina ' + p + ' di ' + pagine, destra, 290, { align: 'right' });
  }
  const nomeFile = PREFISSO_FILE_VERBALE_CONSEGNA + String(c.codice).replace(/[^0-9A-Za-z]+/g, '-') + '_' +
    (typeof nomeFileSicuroCommessa === 'function' ? nomeFileSicuroCommessa(d.cliente || 'cliente').slice(0, 40) : 'cliente') + '.pdf';
  return { doc: doc, nomeFile: nomeFile };
}

async function scaricaVerbaleConsegna() {
  const b = ge('vcf-scarica');
  if (b) b.disabled = true;
  try { const pdf = await creaPdfVerbaleConsegna(); if (pdf) pdf.doc.save(pdf.nomeFile); }
  finally { if (b) b.disabled = false; }
}

function emailValidaFine(x) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(x || '').trim()); }

function testoMailVerbale(c, d, sollecito) {
  const oggetto = (sollecito ? 'Sollecito: ' : '') + 'Verbale di consegna dei lavori — commessa ' + c.codice;
  const corpo = 'Gentile cliente,\n\n' +
    (sollecito ? 'non abbiamo ancora ricevuto il verbale di consegna dei lavori che vi abbiamo mandato' : 'vi mandiamo in allegato il verbale di consegna dei lavori') +
    ' della commessa ' + c.codice + (c.titolo ? ' (' + c.titolo + ')' : '') + '.\n' +
    'Vi chiediamo di restituircelo firmato, indicando nello spazio apposito eventuali riserve (con foto, se utile).\n' +
    (d.silenzio_attivo ? 'Come previsto dalle condizioni del preventivo, in assenza di risposta entro ' + d.silenzio_gg + ' giorni lavorativi il verbale si intende accettato.\n' : '') +
    '\nCordiali saluti\nTOLI FIRE';
  return { oggetto: oggetto, corpo: corpo };
}
function apriMailFine(email, t) {
  window.location.href = 'mailto:' + encodeURIComponent(email) + '?subject=' + encodeURIComponent(t.oggetto) + '&body=' + encodeURIComponent(t.corpo);
}

async function salvaVerbaleConsegna() {
  const d = FINE.scheda, c = FINE.commessa;
  if (!d || !c) return;
  const email = (v('vcf-email') || '').trim();
  if (!emailValidaFine(email)) { toast('Scrivi l\'email del cliente', 'err'); return; }
  const b = ge('vcf-salva');
  if (b) b.disabled = true;
  try {
    const pdf = await creaPdfVerbaleConsegna();
    if (!pdf) return;
    const path = c.id + '/chiusura/' + Date.now() + '_' + pdf.nomeFile;
    const up = await db.storage.from('commesse-documenti').upload(path, pdf.doc.output('blob'), { upsert: false, contentType: 'application/pdf' });
    if (up.error) { toast('Verbale non salvato nella cartella: ' + up.error.message, 'err'); return; }
    const rd = await db.rpc('registra_documento_commessa', { p_commessa_id: c.id, p_cartella: 'chiusura', p_storage_path: path, p_nome_file: pdf.nomeFile,
      p_nota: 'Verbale di consegna dei lavori (generato dal gestionale)' });
    if (rd.error) {
      await db.storage.from('commesse-documenti').remove([path]);
      toast('Verbale non salvato nella cartella: ' + rd.error.message, 'err');
      return;
    }
    const rv = await db.rpc('registra_verbale_consegna', { p_commessa_id: c.id, p_storage_path: path, p_email: email, p_nota: (v('vcf-note') || '').trim() || null });
    if (rv.error) { toast('PDF salvato nella cartella Chiusura, ma il verbale non è registrato: ' + rv.error.message, 'err'); return; }
    pdf.doc.save(pdf.nomeFile);
    closeM('m-verbale-consegna');
    toast('Verbale n. ' + (rv.data && rv.data.numero) + ' salvato nella cartella Chiusura: allega il PDF alla mail', 'ok');
    apriMailFine(email, testoMailVerbale(c, d, false));
    if (typeof commessaApertaId !== 'undefined' && commessaApertaId === c.id && typeof caricaSchedaCommessa === 'function') await caricaSchedaCommessa(c.id);
  } finally { if (b) b.disabled = false; }
}

function verbaleDaId(id) {
  return ((FINE.scheda && FINE.scheda.verbali) || []).find(function(x) { return x.id === id; }) || null;
}

function mailVerbaleConsegna(id, sollecito) {
  const vc = verbaleDaId(id);
  if (!vc || !FINE.commessa) return;
  apriMailFine(vc.inviato_a, testoMailVerbale(FINE.commessa, FINE.scheda, sollecito));
}

async function sollecitaVerbaleConsegna(id, daElenco) {
  const vc = daElenco || verbaleDaId(id);
  if (!vc) return;
  const nota = prompt('Sollecito del verbale n. ' + vc.numero + ' a ' + vc.inviato_a + '.\nNota (facoltativa, es. «richiamato il referente»):', '');
  if (nota === null) return;
  const { error } = await db.rpc('sollecita_verbale_consegna', { p_verbale_id: vc.id, p_nota: nota.trim() || null });
  if (error) { toast('Sollecito non registrato: ' + error.message, 'err'); return; }
  toast('Sollecito registrato: manda la mail', 'ok');
  const c = FINE.commessa && FINE.commessa.id === vc.commessa_id ? FINE.commessa : { codice: vc.codice, titolo: '' };
  apriMailFine(vc.inviato_a, testoMailVerbale(c, FINE.scheda || { silenzio_attivo: false }, true));
  if (daElenco) await disegnaVerbaliDaSollecitare(); else await ricaricaVerbaleConsegna();
}

async function annullaVerbaleConsegna(id) {
  const vc = verbaleDaId(id);
  if (!vc) return;
  const motivo = prompt('Annulla il verbale n. ' + vc.numero + '. Motivo (almeno 5 caratteri):', '');
  if (motivo === null) return;
  if (motivo.trim().length < 5) { toast('Scrivi il motivo (almeno 5 caratteri)', 'err'); return; }
  const { error } = await db.rpc('annulla_verbale_consegna', { p_verbale_id: id, p_motivo: motivo.trim() });
  if (error) { toast('Verbale non annullato: ' + error.message, 'err'); return; }
  toast('Verbale annullato', 'ok');
  await ricaricaVerbaleConsegna();
}

// ── Risposta del cliente: firmato o riserve ───────────────────────────
function apriRispostaVerbale(id, esito) {
  const vc = verbaleDaId(id);
  if (!vc) return;
  FINE.risposta = { verbale: vc, esito: esito };
  const riserve = esito === 'con_riserve';
  const m = finestraFine('m-risposta-verbale');
  m.innerHTML = '<div class="modal" style="max-width:520px"><button class="x" onclick="closeM(\'m-risposta-verbale\')">×</button>' +
    '<h3>' + (riserve ? '⚠️ Riserve del cliente' : '✅ Verbale firmato dal cliente') + ' · n. ' + esc(vc.numero) + '</h3>' +
    (riserve
      ? '<div class="f"><label>Riserve scritte dal cliente *</label><textarea id="rvf-riserve" rows="3" maxlength="2000" placeholder="Es. P-92: porta rigata sul battente"></textarea></div>' +
        '<div class="f"><label>Foto delle riserve</label><input type="file" id="rvf-foto" accept="image/*" multiple></div>' +
        '<div class="f"><label>Verbale firmato con le riserve (se c\'è)</label><input type="file" id="rvf-file" accept="application/pdf,image/*"></div>' +
        '<div style="font-size:12px;color:var(--m)">Il rappresentante del cliente e il capo tecnico ricevono un avviso.</div>'
      : '<div class="f"><label>Verbale firmato (PDF o foto) *</label><input type="file" id="rvf-file" accept="application/pdf,image/*"></div>') +
    '<div style="font-size:12px;color:var(--m)">I file vanno nella cartella Chiusura della commessa.</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeM(\'m-risposta-verbale\')">Indietro</button>' +
    '<button class="btn p" id="rvf-salva" onclick="salvaRispostaVerbale()">Registra</button></div></div>';
  openM('m-risposta-verbale');
}

async function caricaFileChiusuraFine(commessaId, file, prefisso, nota) {
  if (typeof LIMITE_FILE_COMMESSA !== 'undefined' && file.size > LIMITE_FILE_COMMESSA) throw new Error(file.name + ': oltre 50 MB');
  const path = commessaId + '/chiusura/' + Date.now() + '_' + prefisso + nomeFileSicuroCommessa(file.name);
  const up = await db.storage.from('commesse-documenti').upload(path, file, { upsert: false, contentType: file.type || 'application/octet-stream' });
  if (up.error) throw new Error(file.name + ': ' + up.error.message);
  const rd = await db.rpc('registra_documento_commessa', { p_commessa_id: commessaId, p_cartella: 'chiusura', p_storage_path: path, p_nome_file: file.name, p_nota: nota });
  if (rd.error) { await db.storage.from('commesse-documenti').remove([path]); throw new Error(file.name + ': ' + rd.error.message); }
  return path;
}

async function salvaRispostaVerbale() {
  const r = FINE.risposta;
  if (!r) return;
  const vc = r.verbale, riserve = r.esito === 'con_riserve';
  const testoRiserve = riserve ? (v('rvf-riserve') || '').trim() : '';
  const file = ge('rvf-file') && ge('rvf-file').files[0];
  const foto = riserve && ge('rvf-foto') ? Array.from(ge('rvf-foto').files || []) : [];
  if (riserve && testoRiserve.length < 5) { toast('Scrivi le riserve del cliente (almeno 5 caratteri)', 'err'); return; }
  if (!riserve && !file) { toast('Allega il verbale firmato dal cliente', 'err'); return; }
  if (foto.length > 20) { toast('Al massimo 20 foto', 'err'); return; }
  const b = ge('rvf-salva');
  if (b) b.disabled = true;
  try {
    let path = null;
    const percorsiFoto = [];
    try {
      if (file) path = await caricaFileChiusuraFine(vc.commessa_id, file, 'verbale_firmato_', 'Verbale di consegna n. ' + vc.numero + ' firmato dal cliente');
      for (let i = 0; i < foto.length; i++) {
        percorsiFoto.push(await caricaFileChiusuraFine(vc.commessa_id, foto[i], 'riserva_' + i + '_', 'Riserve del cliente, verbale di consegna n. ' + vc.numero));
      }
    } catch (e) { toast('File non caricato: ' + e.message, 'err'); return; }
    const { error } = await db.rpc('registra_risposta_verbale', { p_verbale_id: vc.id, p_esito: r.esito, p_storage_path: path, p_riserve: riserve ? testoRiserve : null, p_foto: percorsiFoto });
    if (error) { toast('Risposta non registrata (i file restano nella cartella Chiusura): ' + error.message, 'err'); return; }
    closeM('m-risposta-verbale');
    toast(riserve ? 'Riserve registrate: avvisati il rappresentante e il capo tecnico' : 'Verbale firmato registrato', 'ok');
    if (typeof commessaApertaId !== 'undefined' && commessaApertaId === vc.commessa_id && typeof caricaSchedaCommessa === 'function') await caricaSchedaCommessa(vc.commessa_id);
    else await ricaricaVerbaleConsegna();
  } finally { if (b) b.disabled = false; }
}

// ── Cosa tocca a me: verbali da sollecitare (segreteria, titolare) ────
async function leggiVerbaliDaSollecitare() {
  if (!['titolare', 'segreteria'].includes(ROLE) || !(await verificaFineLavoriDisponibile())) return null;
  const { data, error } = await db.rpc('verbali_da_sollecitare');
  if (error) { console.warn('Verbali da sollecitare:', error.message); return null; }
  FINE.daSollecitare = data || [];
  return FINE.daSollecitare;
}

async function apriVerbaliDaSollecitare() {
  const m = finestraFine('m-verbali-sollecito');
  m.innerHTML = '<div class="modal" style="max-width:600px"><button class="x" onclick="closeM(\'m-verbali-sollecito\')">×</button>' +
    '<h3>📣 Verbali di consegna da sollecitare</h3><div id="vsf-elenco"><div class="load">Caricamento...</div></div>' +
    '<div class="ma"><button class="btn" onclick="closeM(\'m-verbali-sollecito\')">Chiudi</button></div></div>';
  openM('m-verbali-sollecito');
  await disegnaVerbaliDaSollecitare();
}

async function disegnaVerbaliDaSollecitare() {
  const box = ge('vsf-elenco');
  if (!box) return;
  const elenco = await leggiVerbaliDaSollecitare();
  if (elenco === null) { box.innerHTML = '<div class="al2 e">Verbali non disponibili.</div>'; return; }
  box.innerHTML = '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Verbali mandati e senza risposta dopo i giorni lavorativi della regola: il silenzio del cliente non vale come accettazione. ' +
    'Sollecita il cliente; quando risponde registra «Firmato» o «Riserve» nella scheda della commessa.</div>' +
    (elenco.length ? elenco.map(function(x, i) {
      return '<div style="padding:8px 0;border-top:0.5px solid var(--bo)"><b>' + esc(x.codice) + '</b>' + (x.cliente ? ' · ' + esc(x.cliente) : '') +
        '<div style="font-size:12px;color:var(--m)">Verbale n. ' + esc(x.numero) + ' mandato a ' + esc(x.inviato_a) + ' il ' + esc(dataFine(x.inviato_il)) +
        (x.solleciti ? ' · solleciti: ' + esc(x.solleciti) : '') + '</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px"><button class="btn sm p" onclick="sollecitaVerbaleConsegna(null, FINE.daSollecitare[' + i + '])">📣 Sollecita</button>' +
        (typeof openCommessaDetail === 'function' ? '<button class="btn sm" data-id="' + esc(x.commessa_id) + '" onclick="closeM(\'m-verbali-sollecito\');openCommessaDetail(this.dataset.id)">Apri la commessa</button>' : '') +
        '</div></div>';
    }).join('') : '<div class="empty">Nessun verbale da sollecitare 🎉</div>');
}

if (typeof registraFonteToccaAMe === 'function') {
  registraFonteToccaAMe({
    id: 'verbali_da_sollecitare', ruoli: ['titolare', 'segreteria'], icona: '📣',
    titolo: 'Verbali di consegna da sollecitare',
    conta: async function() {
      const elenco = await leggiVerbaliDaSollecitare();
      if (elenco === null) return null;
      return { n: elenco.length, nota: elenco.length ? 'senza risposta del cliente' : '', vai: function() { apriVerbaliDaSollecitare(); } };
    }
  });
}
