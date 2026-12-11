// ════════════════════════════════════════════════════════════════════
// 157 — F16.16 Voci obbligatorie del preventivo (database: sql/317)
// ════════════════════════════════════════════════════════════════════
// Il titolare scrive quali voci non devono mancare in un preventivo, per
// lavorazione, tipo di lavoro e condizione (tabella voci_obbligatorie):
// trasporto del materiale, trasferta della squadra, documentazione
// (corretta posa, DiCo DM 37/08, registro e cartellini degli estintori),
// smaltimento quando si sostituisce, oneri della sicurezza.
// Vincoli di Erika (piano F16 del 03/12): «obbligatorio» e «blocco» del
// piano = SOLO AVVISO GIALLO. Nessun campo o passaggio nuovo per Acquisti,
// nessuna voce o quantità rifiutata (né qui né nel database), prezzi,
// totali, margine e PDF identici.
// - Editor delle voci (Acquisti e titolare): riquadro giallo «📌 Voci
//   obbligatorie» con quelle che mancano, «➕ Aggiungi la voce» (voce
//   nuova a corpo, prezzo 0, si salva con 💾 Salva come sempre) e, solo per
//   il titolare, «🚫 Non serve…» con il motivo (tabella
//   voci_obbligatorie_escluse) e «↩ Rimetti». Le voci che valgono come
//   obbligatorie hanno il segno «📌».
// - Elimina di una voce obbligatoria (l'unica che la copre): un solo
//   messaggio con l'avviso al posto di «Eliminare questa voce?»; quantità
//   portata a 0: avviso in basso. Si elimina e si salva lo stesso.
// - «📄 Genera PDF cliente» e i due invii (js/18e): se manca una voce,
//   avviso «OK = vado avanti lo stesso, Annulla = torno a completarlo».
// - Regole: Impostazioni (titolare: nuova, modifica, non attiva) e pagina
//   Catalogo (segreteria e Acquisti le leggono).
// Senza sql/317 (RPC voci_obbligatorie_attive assente): nessun riquadro,
// nessun avviso, una sola richiesta per sapere che il file non c'è.
// Agganci: renderCostiPreventivo, disegnaVociPreventivo,
// aggiornaCampoVocePreventivo, eliminaVocePreventivo,
// rimuoviNuovaVocePreventivo (avvolte qui), loadImp (js/10), PDF e invii
// (js/18e), loadPaginaCatalogo (avvolta qui).
// ════════════════════════════════════════════════════════════════════

const COMPONENTI_VOCE_OBBL = {
  trasporto: '🚚 Trasporto',
  trasferta: '🚐 Trasferta',
  documentazione: '📄 Documentazione',
  smaltimento: '♻️ Smaltimento',
  oneri_sicurezza: '🦺 Oneri della sicurezza'
};
const CONDIZIONI_VOCE_OBBL = {
  sempre: 'Sempre',
  con_materiale: 'Se nel preventivo c\'è materiale',
  con_posa: 'Se c\'è posa o manodopera',
  sostituzione: 'Se è una sostituzione (scheda di rilievo o voce)'
};
const TIPI_LAVORO_VOCE_OBBL = { '': 'Installazione e manutenzione', installazione: 'Solo installazione', manutenzione: 'Solo manutenzione' };
const CATEGORIE_VOCE_OBBL = { materiale: 'Materiale', manodopera: 'Manodopera', nolo: 'Nolo', trasporto: 'Trasporto', servizio: 'Servizio', altro: 'Altro' };
const RUOLI_VOCI_OBBL_EDITOR = ['commerciale', 'titolare'];
const RUOLI_VOCI_OBBL_LETTURA = ['commerciale', 'titolare', 'segreteria'];
// Lavorazione riconosciuta dal testo (tipologia del progetto o voci) quando
// non c'è una scheda di rilievo: codici del catalogo delle lavorazioni (sql/75)
const LAVORAZIONI_DA_TESTO_OBBL = [
  ['porte_rei', /tagliafuoco|port[ae]\b[^,;.]{0,30}\b(rei|ei)\b|\bportone?\b[^,;.]{0,30}\b(rei|ei)\b/i],
  ['estintori', /estintor/i],
  ['rilevazione_incendi', /rivelazion|rilevazion|rivelator|centrale\s+(antincendio|di\s+rivelazione)/i],
  ['impianti_spegnimento', /sprinkler|idrant|\bnasp|spegniment|pompa\s+antincendio|gruppo\s+(di\s+)?pompaggio/i],
  ['compartimentazione', /compartiment|attraversament|sigillatur|collar[ei]\s+(rei|ei|intumescent)/i],
  ['vernice_intumescente', /vernic[ei][^,;.]{0,20}intumescent|intumescent[ei]?\s+(per|su)\s+(acciaio|strutture)/i],
  ['coppelle', /coppell/i]
];
const MANUTENZIONE_VOCE_OBBL_RE = /manutenzion|controllo\s+(periodic|semestral|annual)|sorveglianz|semestral/i;
const POSA_VOCE_OBBL_RE = /\bposa\b|\bposat|install|montaggi|messa\s+in\s+opera|\bpos[ai]\s+in\s+opera/i;

const VOB = {
  attive: null,        // null = non si sa ancora
  regole: null, lette: 0,
  lavorazioni: null,   // [{codice, nome}] per la finestra delle regole
  ctx: null,           // { preventivoId, tipo, tipologia, famiglie[], sostituzione, escluse[] }
  memo: {},            // avvisi già confermati (PDF dopo lo sblocco del margine)
  tempo: null
};

function vociObbligatorieEditorAttive() {
  return VOB.attive === true && RUOLI_VOCI_OBBL_EDITOR.includes(ROLE);
}

async function verificaVociObbligatorieAttive() {
  if (VOB.attive !== null) return VOB.attive;
  if (!RUOLI_VOCI_OBBL_LETTURA.includes(ROLE)) return false;
  try {
    const { data, error } = await db.rpc('voci_obbligatorie_attive');
    VOB.attive = !error && data === true;
  } catch (e) { VOB.attive = false; }
  return VOB.attive;
}

async function leggiRegoleVociObbligatorie(forza) {
  if (!forza && VOB.regole && Date.now() - VOB.lette < 5 * 60 * 1000) return VOB.regole;
  const { data, error } = await db.from('voci_obbligatorie').select('*').order('ordine').order('descrizione');
  if (error) { console.warn('Voci obbligatorie:', error.message); return VOB.regole || []; }
  VOB.regole = data || [];
  VOB.lette = Date.now();
  return VOB.regole;
}

// ── Contesto del preventivo: lavorazioni, tipo, sostituzione, escluse ───
async function leggiContestoVociObbligatorie(preventivoId) {
  const ctx = { preventivoId: preventivoId, tipo: '', tipologia: '', famiglie: [], sostituzione: false, escluse: [] };
  try {
    const { data: p } = await db.from('preventivi').select('tipo, progetto_tecnico_id').eq('id', preventivoId).maybeSingle();
    ctx.tipo = (p && p.tipo) || '';
    const richieste = [db.from('voci_obbligatorie_escluse').select('*').eq('preventivo_id', preventivoId)];
    if (p && p.progetto_tecnico_id) {
      richieste.push(db.from('progetti_tecnici').select('tipologia').eq('id', p.progetto_tecnico_id).maybeSingle());
      richieste.push(db.from('progetti_tecnici_schede').select('famiglia, dati').eq('progetto_tecnico_id', p.progetto_tecnico_id));
    }
    const [esc1, prog, schede] = await Promise.all(richieste);
    ctx.escluse = (esc1 && !esc1.error && esc1.data) || [];
    ctx.tipologia = (prog && prog.data && prog.data.tipologia) || '';
    ((schede && !schede.error && schede.data) || []).forEach(function(s) {
      if (s.famiglia && ctx.famiglie.indexOf(s.famiglia) < 0) ctx.famiglie.push(s.famiglia);
      const ti = s.dati && s.dati.tipo_intervento;
      if (ti && /^sostituzion/i.test(String(ti))) ctx.sostituzione = true;
    });
  } catch (e) { console.warn('Voci obbligatorie (contesto):', e); }
  return ctx;
}

function numeroVoceObbl(x) {
  return typeof numeroPreventivo === 'function' ? numeroPreventivo(x) : (Number(x) || 0);
}

function lavorazioniDaTestoObbl(testo, insieme) {
  const t = String(testo || '');
  if (!t) return;
  LAVORAZIONI_DA_TESTO_OBBL.forEach(function(r) { if (r[1].test(t)) insieme[r[0]] = true; });
}

// Cosa dice il preventivo (con le voci date): serve a scegliere le regole
function situazioneVociObbligatorie(voci, ctx) {
  const lav = {};
  (ctx.famiglie || []).forEach(function(f) { lav[f] = true; });
  if (lav.manutenzione_porte_rei) lav.porte_rei = true;
  lavorazioniDaTestoObbl(ctx.tipologia, lav);
  const testi = [];
  let materiale = false, posa = false, sostituzione = !!ctx.sostituzione;
  (voci || []).forEach(function(v) {
    const d = String((v && v.descrizione) || '');
    const q = numeroVoceObbl(v && v.quantita) > 0;
    testi.push(d);
    lavorazioniDaTestoObbl(d, lav);
    if (q && v.categoria === 'materiale') materiale = true;
    if (q && (v.categoria === 'manodopera' || POSA_VOCE_OBBL_RE.test(d))) posa = true;
    if (/sostituzion/i.test(d)) sostituzione = true;
  });
  // Come js/147 (controlloVociManutenzione): i preventivi nascono tutti con
  // tipo «fornitura_e_posa», quindi conta il testo delle voci.
  const manutenzione = /manutenz/i.test(ctx.tipo || '') || !!lav.manutenzione_porte_rei ||
    testi.some(function(t) { return MANUTENZIONE_VOCE_OBBL_RE.test(t); });
  return { lavorazioni: lav, tipoLavoro: manutenzione ? 'manutenzione' : 'installazione', materiale: materiale, posa: posa, sostituzione: sostituzione };
}

function regolaApplicabileObbl(r, sit) {
  if (!r || r.attiva === false) return false;
  if (r.lavorazione && !sit.lavorazioni[r.lavorazione]) return false;
  if (r.tipo_lavoro && r.tipo_lavoro !== sit.tipoLavoro) return false;
  if (r.condizione === 'con_materiale') return sit.materiale;
  if (r.condizione === 'con_posa') return sit.posa;
  if (r.condizione === 'sostituzione') return sit.sostituzione;
  return true;
}

function paroleRegolaObbl(r) {
  return String((r && r.riconosci) || '').split(',').map(function(x) { return x.trim().toLowerCase(); }).filter(Boolean);
}

// La voce copre la regola: una delle parole all'inizio di una parola della
// descrizione («dico» non vale dentro «periodico») e quantità sopra 0. Il
// prezzo può essere 0 (franco cantiere con la dicitura).
function voceCopreRegolaObbl(voce, r) {
  if (!voce || numeroVoceObbl(voce.quantita) <= 0) return false;
  const d = String(voce.descrizione || '').toLowerCase();
  if (!d) return false;
  return paroleRegolaObbl(r).some(function(p) {
    const re = new RegExp('(^|[^a-z0-9àèéìòù])' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return re.test(d);
  });
}

// Regole applicabili raggruppate per voce (la stessa «Dichiarazione di
// corretta posa» per porte e compartimentazione = una riga sola)
function gruppiVociObbligatorie(voci, ctx) {
  const sit = situazioneVociObbligatorie(voci, ctx);
  const gruppi = [];
  (VOB.regole || []).forEach(function(r) {
    if (!regolaApplicabileObbl(r, sit)) return;
    const chiave = r.componente + '|' + String(r.descrizione || '').toLowerCase();
    let g = gruppi.find(function(x) { return x.chiave === chiave; });
    if (!g) { g = { chiave: chiave, regole: [], componente: r.componente, descrizione: r.descrizione, nota: r.nota, categoria: r.categoria_voce }; gruppi.push(g); }
    g.regole.push(r);
  });
  gruppi.forEach(function(g) {
    g.ids = g.regole.map(function(r) { return r.id; });
    g.esclusa = (ctx.escluse || []).find(function(e) { return g.ids.indexOf(e.voce_obbligatoria_id) >= 0; }) || null;
    g.voci = (voci || []).filter(function(v) { return g.regole.some(function(r) { return voceCopreRegolaObbl(v, r); }); });
    g.manca = !g.voci.length && !g.esclusa;
  });
  return gruppi;
}

function vociEditorObbl() {
  return typeof tutteLeVociPreventivo === 'function' ? tutteLeVociPreventivo() : (vociPreventivoDati || []).slice();
}

function contestoEditorObbl() {
  return VOB.ctx && VOB.ctx.preventivoId === currentPreventivoId ? VOB.ctx : null;
}

function nomeComponenteObbl(c) { return COMPONENTI_VOCE_OBBL[c] || c; }

// ── Riquadro nell'editor ─────────────────────────────────────────────
function htmlVociObbligatorieEditor() {
  if (!vociObbligatorieEditorAttive() || !VOB.regole) return '';
  const ctx = contestoEditorObbl();
  if (!ctx) return '';
  const gruppi = gruppiVociObbligatorie(vociEditorObbl(), ctx);
  if (!gruppi.length) return '';
  const bloccate = typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate;
  const titolare = ROLE === 'titolare';
  const mancano = gruppi.filter(function(g) { return g.manca; });
  const presenti = gruppi.filter(function(g) { return g.voci.length; });
  const tolte = gruppi.filter(function(g) { return !g.voci.length && g.esclusa; });
  const riga = function(g) {
    return '<div class="vob-riga">' +
      '<div style="min-width:0"><b>' + esc(nomeComponenteObbl(g.componente)) + '</b>: ' + esc(g.descrizione) +
        (g.nota ? '<div class="vob-nota">' + esc(g.nota) + '</div>' : '') + '</div>' +
      (bloccate ? '' : '<div class="vob-bottoni">' +
        '<button class="btn sm" type="button" onclick="aggiungiVoceObbligatoriaPreventivo(' + esc(JSON.stringify(g.chiave)) + ')">➕ Aggiungi la voce</button>' +
        (titolare ? '<button class="btn sm" type="button" onclick="apriEscludiVoceObbligatoria(' + esc(JSON.stringify(g.chiave)) + ')">🚫 Non serve…</button>' : '') +
      '</div>') +
    '</div>';
  };
  let html = '<div id="pvv-voci-obbl" class="vob-box">';
  if (mancano.length) {
    html += '<div class="al2 w" style="margin:0 0 8px">📌 <b>Voci obbligatorie: ' +
      (mancano.length === 1 ? 'ne manca 1' : 'ne mancano ' + mancano.length) + '.</b> ' +
      'È solo un avviso: il preventivo si salva, si fa il PDF e si invia lo stesso.' +
      mancano.map(riga).join('') + '</div>';
  }
  if (presenti.length || tolte.length) {
    html += '<div class="vob-presenti">' +
      (presenti.length ? '📌 Presenti: ' + presenti.map(function(g) { return esc(nomeComponenteObbl(g.componente)); }).join(', ') + '.' : '') +
      tolte.map(function(g) {
        const e = g.esclusa;
        return '<div>🚫 Tolta dal titolare: <b>' + esc(g.descrizione) + '</b> — «' + esc(e.motivo) + '» (' +
          esc(e.escluso_da_nome || '—') + (e.escluso_il ? ', ' + esc(fd(String(e.escluso_il).slice(0, 10))) : '') + ')' +
          (titolare && !bloccate ? ' <button class="btn sm" type="button" onclick="rimettiVoceObbligatoria(' + esc(JSON.stringify(e.id)) + ')">↩ Rimetti</button>' : '') +
          '</div>';
      }).join('') +
    '</div>';
  }
  return html + '</div>';
}

function aggiornaVociObbligatorieEditor() {
  const box = ge('pvd-costi-content');
  if (!box) return;
  const vecchio = ge('pvv-voci-obbl');
  const html = htmlVociObbligatorieEditor();
  if (vecchio) {
    if (html) vecchio.outerHTML = html; else vecchio.remove();
  } else if (html) {
    const avvisi = box.querySelector('.pvv-avvisi-modifiche');
    if (avvisi) avvisi.insertAdjacentHTML('afterend', html);
  }
  segnaVociObbligatorieEditor();
}

// Segno «📌» accanto a «Voce N» per le voci che valgono come obbligatorie
function segnaVociObbligatorieEditor() {
  document.querySelectorAll('.vob-segno').forEach(function(el) { el.remove(); });
  if (!vociObbligatorieEditorAttive() || !VOB.regole) return;
  const ctx = contestoEditorObbl();
  if (!ctx) return;
  const gruppi = gruppiVociObbligatorie(vociEditorObbl(), ctx);
  (vociPreventivoDati || []).forEach(function(voce, i) {
    const g = gruppi.find(function(x) { return x.voci.indexOf(voce) >= 0; });
    const card = ge('pvv-voce-' + i);
    const titolo = card && card.firstElementChild && card.firstElementChild.firstElementChild;
    if (!g || !titolo) return;
    titolo.insertAdjacentHTML('beforeend', '<span class="vob-segno" title="Voce obbligatoria: senza, prima del PDF e dell\'invio compare un avviso">📌 ' +
      esc(nomeComponenteObbl(g.componente).replace(/^\S+\s/, '')) + '</span>');
  });
}

function programmaAggiornaVociObbligatorie() {
  clearTimeout(VOB.tempo);
  VOB.tempo = setTimeout(function() {
    try { aggiornaVociObbligatorieEditor(); } catch (e) { console.warn('Voci obbligatorie:', e); }
  }, 350);
}

// ➕ Aggiungi la voce: voce nuova a corpo, prezzo 0 (lo scrive Acquisti)
function aggiungiVoceObbligatoriaPreventivo(chiave) {
  if (typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate) return;
  const ctx = contestoEditorObbl();
  const g = ctx && gruppiVociObbligatorie(vociEditorObbl(), ctx).find(function(x) { return x.chiave === chiave; });
  if (!g) return;
  const prima = vociPreventivoDati.length;
  aggiungiVocePreventivo();
  const voce = vociPreventivoDati[vociPreventivoDati.length - 1];
  if (vociPreventivoDati.length !== prima + 1 || !voce || voce.id) return;
  voce.categoria = g.categoria || 'servizio';
  voce.descrizione = g.descrizione;
  voce.unita_misura = 'a corpo';
  voce.quantita = 1;
  if (typeof vociStrutturateAttive === 'function' && vociStrutturateAttive()) voce.origine = 'obbligatoria';
  disegnaVociPreventivo();
  if (typeof aggiornaAvvisiModificheVociPreventivo === 'function') aggiornaAvvisiModificheVociPreventivo();
  const card = ge('pvv-voce-' + vociPreventivoDati.indexOf(voce));
  if (card && card.scrollIntoView) card.scrollIntoView({ block: 'center' });
  toast('Voce aggiunta: scrivi il prezzo (anche 0 con la dicitura) e premi 💾 Salva preventivo', 'ok');
}

// Gruppi che restano scoperti togliendo la voce (o portandola a 0)
function gruppiScopertiSenzaVoceObbl(voce) {
  if (!vociObbligatorieEditorAttive() || !VOB.regole || !voce) return [];
  const ctx = contestoEditorObbl();
  if (!ctx) return [];
  const tutte = vociEditorObbl();
  const prima = gruppiVociObbligatorie(tutte, ctx).filter(function(g) { return !g.manca; }).map(function(g) { return g.chiave; });
  const dopo = gruppiVociObbligatorie(tutte.filter(function(v) { return v !== voce; }), ctx);
  return dopo.filter(function(g) { return g.manca && prima.indexOf(g.chiave) >= 0; });
}

function testoAvvisoVoceObbl(gruppi) {
  return gruppi.map(function(g) { return nomeComponenteObbl(g.componente).replace(/^\S+\s/, '') + ' («' + g.descrizione + '»)'; }).join(', ');
}

// ── Titolare: «🚫 Non serve…» con il motivo, «↩ Rimetti» ───────────────
function apriEscludiVoceObbligatoria(chiave) {
  if (ROLE !== 'titolare') return;
  const ctx = contestoEditorObbl();
  const g = ctx && gruppiVociObbligatorie(vociEditorObbl(), ctx).find(function(x) { return x.chiave === chiave; });
  if (!g) return;
  ge('mvob-chiave').value = chiave;
  ge('mvob-voce').textContent = nomeComponenteObbl(g.componente) + ': ' + g.descrizione;
  ge('mvob-motivo').value = '';
  openM('m-vob-escludi');
  setTimeout(function() { const m = ge('mvob-motivo'); if (m) m.focus(); }, 50);
}

async function salvaEscludiVoceObbligatoria() {
  if (ROLE !== 'titolare') return;
  const ctx = contestoEditorObbl();
  const chiave = v('mvob-chiave');
  const motivo = v('mvob-motivo').replace(/\s+/g, ' ').trim();
  const g = ctx && gruppiVociObbligatorie(vociEditorObbl(), ctx).find(function(x) { return x.chiave === chiave; });
  if (!g) { closeM('m-vob-escludi'); return; }
  if (motivo.length < 5) { toast('Scrivi il motivo (almeno 5 caratteri)', 'err'); return; }
  const righe = g.ids.map(function(id) { return { preventivo_id: ctx.preventivoId, voce_obbligatoria_id: id, motivo: motivo }; });
  const { error } = await db.from('voci_obbligatorie_escluse').upsert(righe, { onConflict: 'preventivo_id,voce_obbligatoria_id' });
  if (error) { toast('Errore: ' + error.message, 'err'); return; }
  closeM('m-vob-escludi');
  await ricaricaEscluseVociObbligatorie();
  toast('Voce obbligatoria tolta da questo preventivo, con il motivo', 'ok');
}

async function rimettiVoceObbligatoria(id) {
  if (ROLE !== 'titolare') return;
  const ctx = contestoEditorObbl();
  const e = ctx && (ctx.escluse || []).find(function(x) { return x.id === id; });
  if (!e) return;
  if (!confirm('Rimettere la voce obbligatoria? L\'avviso tornerà finché la voce non c\'è.')) return;
  // tutte le righe della stessa voce (porte e compartimentazione insieme)
  const g = gruppiVociObbligatorie(vociEditorObbl(), ctx).find(function(x) { return x.esclusa && x.esclusa.id === id; });
  const ids = (ctx.escluse || []).filter(function(x) { return g && g.ids.indexOf(x.voce_obbligatoria_id) >= 0; }).map(function(x) { return x.id; });
  const { error } = await db.from('voci_obbligatorie_escluse').delete().in('id', ids.length ? ids : [id]);
  if (error) { toast('Errore: ' + error.message, 'err'); return; }
  await ricaricaEscluseVociObbligatorie();
  toast('Voce obbligatoria rimessa', 'ok');
}

async function ricaricaEscluseVociObbligatorie() {
  const ctx = contestoEditorObbl();
  if (!ctx) return;
  const { data, error } = await db.from('voci_obbligatorie_escluse').select('*').eq('preventivo_id', ctx.preventivoId);
  if (!error) ctx.escluse = data || [];
  aggiornaVociObbligatorieEditor();
}

// ── PDF e invio: SOLO AVVISO (true = si va avanti) ─────────────────────
async function avvisoVociObbligatoriePrimaInvio(preventivoId, azione) {
  if (!preventivoId || !RUOLI_VOCI_OBBL_EDITOR.includes(ROLE)) return true;
  if (!(await verificaVociObbligatorieAttive())) return true;
  try {
    await leggiRegoleVociObbligatorie(false);
    const [ctx, vociRes] = await Promise.all([
      leggiContestoVociObbligatorie(preventivoId),
      db.from('preventivi_voci').select('descrizione, quantita, categoria').eq('preventivo_id', preventivoId)
    ]);
    if (vociRes.error) return true;   // non lette: come prima
    const voci = vociRes.data || [];
    let mancano = gruppiVociObbligatorie(voci, ctx).filter(function(g) { return g.manca; });
    // Manutenzione: diritto di uscita, registro e cartellini li avvisa già
    // js/147 (F16.46): qui non si ripetono.
    if (typeof controlloVociManutenzione === 'function' && typeof datiSedePronti === 'function' && datiSedePronti() &&
        controlloVociManutenzione(voci, ctx.tipo).length) {
      mancano = mancano.filter(function(g) {
        return !g.regole.some(function(r) { return paroleRegolaObbl(r).some(function(p) { return /registr|cartellin|diritto di uscita/.test(p); }); });
      });
    }
    if (!mancano.length) return true;
    const memo = preventivoId + '|' + (azione || 'invio') + '|' + mancano.map(function(g) { return g.chiave; }).join(',');
    if (VOB.memo[memo] && Date.now() - VOB.memo[memo] < 60 * 1000) return true;
    const ok = confirm('⚠️ Avviso: mancano voci obbligatorie del preventivo:\n' +
      mancano.map(function(g) { return '• ' + nomeComponenteObbl(g.componente).replace(/^\S+\s/, '') + ': ' + g.descrizione; }).join('\n') +
      '\n\nNon è un blocco: OK = ' + (azione === 'pdf' ? 'genero il PDF' : 'invio') + ' lo stesso, Annulla = torno a completarlo (➕ Aggiungi la voce nel riquadro 📌 dell\'editor).');
    if (ok) VOB.memo[memo] = Date.now();
    return ok;
  } catch (e) { return true; }
}

// ── Regole: finestra (Impostazioni del titolare, Catalogo) ─────────────
function puoGestireVociObbligatorie() { return VOB.attive === true && ROLE === 'titolare'; }

async function leggiLavorazioniVociObbligatorie() {
  if (VOB.lavorazioni) return VOB.lavorazioni;
  const { data, error } = await db.from('lavorazioni').select('codice, nome').order('nome');
  VOB.lavorazioni = error ? [] : (data || []);
  return VOB.lavorazioni;
}

function nomeLavorazioneObbl(codice) {
  if (!codice) return 'Qualsiasi lavorazione';
  const l = (VOB.lavorazioni || []).find(function(x) { return x.codice === codice; });
  return l ? l.nome : codice;
}

async function apriVociObbligatorie() {
  if (!(await verificaVociObbligatorieAttive())) { toast('Le voci obbligatorie non sono ancora attive', 'err'); return; }
  ge('mvo-elenco').innerHTML = '<div class="load">Caricamento...</div>';
  ge('mvo-nuova').style.display = puoGestireVociObbligatorie() ? '' : 'none';
  ge('mvo-sola-lettura').style.display = puoGestireVociObbligatorie() ? 'none' : '';
  openM('m-voci-obbligatorie');
  await Promise.all([leggiRegoleVociObbligatorie(true), leggiLavorazioniVociObbligatorie()]);
  disegnaVociObbligatorie();
}

function disegnaVociObbligatorie() {
  const box = ge('mvo-elenco');
  if (!box) return;
  const regole = VOB.regole || [];
  const gestisce = puoGestireVociObbligatorie();
  box.innerHTML = regole.length ? regole.map(function(r) {
    const dettagli = [nomeLavorazioneObbl(r.lavorazione), TIPI_LAVORO_VOCE_OBBL[r.tipo_lavoro || ''], CONDIZIONI_VOCE_OBBL[r.condizione] || r.condizione];
    return '<div class="card" style="margin-bottom:8px;padding:10px' + (r.attiva === false ? ';opacity:.6' : '') + '">' +
      '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:flex-start">' +
        '<div style="min-width:0"><div style="font-weight:700">' + esc(nomeComponenteObbl(r.componente)) + ': ' + esc(r.descrizione) +
          (r.attiva === false ? ' <span class="bx bgray">Non attiva</span>' : '') + '</div>' +
          '<div style="font-size:12px">' + esc(dettagli.join(' · ')) + '</div>' +
          '<div style="font-size:12px;color:var(--m)">Si riconosce da: ' + esc(r.riconosci) + '</div>' +
          (r.nota ? '<div style="font-size:12px;color:var(--m)">' + esc(r.nota) + '</div>' : '') + '</div>' +
        (gestisce ? '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button class="btn sm" type="button" onclick="apriVoceObbligatoria(\'' + esc(r.id) + '\')">✏️ Modifica</button>' +
          '<button class="btn sm" type="button" onclick="cambiaAttivaVoceObbligatoria(\'' + esc(r.id) + '\',' + (r.attiva === false ? 'true' : 'false') + ')">' +
            (r.attiva === false ? '▶️ Riattiva' : '⏸️ Non attiva') + '</button></div>' : '') +
      '</div></div>';
  }).join('') : '<div class="empty">Nessuna voce obbligatoria: nel preventivo non compare nessun avviso.</div>';
}

function opzioniVoceObbl(mappa, scelto) {
  return Object.keys(mappa).map(function(k) {
    return '<option value="' + esc(k) + '"' + (k === (scelto || '') ? ' selected' : '') + '>' + esc(mappa[k]) + '</option>';
  }).join('');
}

async function apriVoceObbligatoria(id) {
  if (!puoGestireVociObbligatorie()) return;
  await leggiLavorazioniVociObbligatorie();
  const r = id ? (VOB.regole || []).find(function(x) { return x.id === id; }) : null;
  ge('mvo1-titolo').textContent = r ? '📌 Modifica voce obbligatoria' : '📌 Nuova voce obbligatoria';
  ge('mvo1-id').value = r ? r.id : '';
  ge('mvo1-componente').innerHTML = opzioniVoceObbl(COMPONENTI_VOCE_OBBL, r ? r.componente : 'trasporto');
  const lav = { '': 'Qualsiasi lavorazione' };
  (VOB.lavorazioni || []).forEach(function(l) { lav[l.codice] = l.nome; });
  if (r && r.lavorazione && !lav[r.lavorazione]) lav[r.lavorazione] = r.lavorazione;
  ge('mvo1-lavorazione').innerHTML = opzioniVoceObbl(lav, r ? r.lavorazione : '');
  ge('mvo1-tipo').innerHTML = opzioniVoceObbl(TIPI_LAVORO_VOCE_OBBL, r ? r.tipo_lavoro : '');
  ge('mvo1-condizione').innerHTML = opzioniVoceObbl(CONDIZIONI_VOCE_OBBL, r ? r.condizione : 'sempre');
  ge('mvo1-categoria').innerHTML = opzioniVoceObbl(CATEGORIE_VOCE_OBBL, r ? r.categoria_voce : 'servizio');
  ge('mvo1-descrizione').value = r ? r.descrizione : '';
  ge('mvo1-riconosci').value = r ? r.riconosci : '';
  ge('mvo1-nota').value = r ? (r.nota || '') : '';
  ge('mvo1-ordine').value = r ? r.ordine : 100;
  openM('m-voce-obbligatoria');
}

async function salvaVoceObbligatoria() {
  if (!puoGestireVociObbligatorie()) return;
  const id = v('mvo1-id');
  const riga = {
    componente: v('mvo1-componente'),
    lavorazione: v('mvo1-lavorazione') || null,
    tipo_lavoro: v('mvo1-tipo') || null,
    condizione: v('mvo1-condizione'),
    categoria_voce: v('mvo1-categoria'),
    descrizione: v('mvo1-descrizione').trim(),
    riconosci: v('mvo1-riconosci').trim(),
    nota: v('mvo1-nota').trim() || null,
    ordine: parseInt(v('mvo1-ordine'), 10) || 100
  };
  if (riga.descrizione.length < 3) { toast('Scrivi la descrizione della voce', 'err'); return; }
  if (!riga.riconosci.replace(/[\s,]/g, '')) { toast('Scrivi almeno una parola per riconoscere la voce', 'err'); return; }
  const r = id ? await db.from('voci_obbligatorie').update(riga).eq('id', id) : await db.from('voci_obbligatorie').insert(riga);
  if (r.error) { toast('Errore: ' + r.error.message, 'err'); return; }
  closeM('m-voce-obbligatoria');
  await leggiRegoleVociObbligatorie(true);
  disegnaVociObbligatorie();
  toast('Voce obbligatoria salvata', 'ok');
}

async function cambiaAttivaVoceObbligatoria(id, attiva) {
  if (!puoGestireVociObbligatorie()) return;
  const { error } = await db.from('voci_obbligatorie').update({ attiva: attiva }).eq('id', id);
  if (error) { toast('Errore: ' + error.message, 'err'); return; }
  await leggiRegoleVociObbligatorie(true);
  disegnaVociObbligatorie();
  toast(attiva ? 'Voce obbligatoria riattivata' : 'Voce obbligatoria non attiva: nessun avviso nei preventivi', 'ok');
}

// Impostazioni (loadImp, js/10): riquadro solo del titolare
async function mostraVociObbligatorieImpostazioni() {
  const card = ge('si-voci-obbl-card');
  if (!card) return;
  card.style.display = 'none';
  if (ROLE !== 'titolare') return;
  card.style.display = (await verificaVociObbligatorieAttive()) ? '' : 'none';
}

// ── Agganci ───────────────────────────────────────────────────────────
if (typeof renderCostiPreventivo === 'function') {
  const renderCostiPreventivoSenzaObbl = renderCostiPreventivo;
  // eslint-disable-next-line no-global-assign
  renderCostiPreventivo = async function() {
    const risultato = await renderCostiPreventivoSenzaObbl.apply(this, arguments);
    try {
      const id = currentPreventivoId;
      if (id && RUOLI_VOCI_OBBL_EDITOR.includes(ROLE) && await verificaVociObbligatorieAttive()) {
        const [ctx] = await Promise.all([leggiContestoVociObbligatorie(id), leggiRegoleVociObbligatorie(false)]);
        if (currentPreventivoId === id) { VOB.ctx = ctx; aggiornaVociObbligatorieEditor(); }
      }
    } catch (e) { console.warn('Voci obbligatorie:', e); }
    return risultato;
  };
}

if (typeof disegnaVociPreventivo === 'function') {
  const disegnaVociPreventivoSenzaObbl = disegnaVociPreventivo;
  // eslint-disable-next-line no-global-assign
  disegnaVociPreventivo = function() {
    const risultato = disegnaVociPreventivoSenzaObbl.apply(this, arguments);
    try { aggiornaVociObbligatorieEditor(); } catch (e) { console.warn('Voci obbligatorie:', e); }
    return risultato;
  };
}

if (typeof aggiornaCampoVocePreventivo === 'function') {
  const aggiornaCampoVocePreventivoSenzaObbl = aggiornaCampoVocePreventivo;
  // eslint-disable-next-line no-global-assign
  aggiornaCampoVocePreventivo = function(indice, campo, valore) {
    const voce = vociPreventivoDati[indice];
    const avvisare = campo === 'quantita' && vociObbligatorieEditorAttive() && voce && numeroVoceObbl(voce.quantita) > 0
      ? gruppiScopertiSenzaVoceObbl(voce) : [];
    const risultato = aggiornaCampoVocePreventivoSenzaObbl.apply(this, arguments);
    if (vociObbligatorieEditorAttive() && ['quantita', 'descrizione', 'categoria'].indexOf(campo) >= 0) {
      if (avvisare.length && voce && numeroVoceObbl(voce.quantita) <= 0) {
        toast('Avviso: con quantità 0 manca la voce obbligatoria ' + testoAvvisoVoceObbl(avvisare) + ' (si salva lo stesso)', 'warn');
      }
      programmaAggiornaVociObbligatorie();
    }
    return risultato;
  };
}

// Elimina: un solo messaggio, con l'avviso se è l'unica voce obbligatoria
if (typeof eliminaVocePreventivo === 'function') {
  const eliminaVocePreventivoSenzaObbl = eliminaVocePreventivo;
  // eslint-disable-next-line no-global-assign
  eliminaVocePreventivo = function(voceId) {
    const voce = (vociPreventivoDati || []).find(function(x) { return x.id === voceId; });
    const scoperti = voce ? gruppiScopertiSenzaVoceObbl(voce) : [];
    if (!scoperti.length) return eliminaVocePreventivoSenzaObbl.apply(this, arguments);
    if (!confirm('⚠️ Avviso: è la voce obbligatoria ' + testoAvvisoVoceObbl(scoperti) + '.\n' +
      'Senza, prima del PDF e dell\'invio comparirà un avviso' + (ROLE === 'titolare' ? ' (se non serve, usa «🚫 Non serve…» con il motivo)' : '') + '.\n\n' +
      'Non è un blocco: OK = elimino la voce, Annulla = la tengo.')) return;
    // la domanda «Eliminare questa voce?» è già fatta qui sopra
    const confermaOriginale = window.confirm;
    window.confirm = function() { return true; };
    try { return eliminaVocePreventivoSenzaObbl.apply(this, arguments); }
    finally { window.confirm = confermaOriginale; }
  };
}

if (typeof rimuoviNuovaVocePreventivo === 'function') {
  const rimuoviNuovaVocePreventivoSenzaObbl = rimuoviNuovaVocePreventivo;
  // eslint-disable-next-line no-global-assign
  rimuoviNuovaVocePreventivo = function(indice) {
    const scoperti = gruppiScopertiSenzaVoceObbl(vociPreventivoDati[indice]);
    if (scoperti.length && !confirm('⚠️ Avviso: è la voce obbligatoria ' + testoAvvisoVoceObbl(scoperti) + '.\n\n' +
      'Non è un blocco: OK = la tolgo, Annulla = la tengo.')) return;
    return rimuoviNuovaVocePreventivoSenzaObbl.apply(this, arguments);
  };
}

// Pagina Catalogo: bottone delle regole per segreteria, Acquisti e titolare
if (typeof loadPaginaCatalogo === 'function') {
  const loadPaginaCatalogoSenzaObbl = loadPaginaCatalogo;
  // eslint-disable-next-line no-global-assign
  loadPaginaCatalogo = async function() {
    const b = ge('btn-voci-obbl-catalogo');
    if (b) b.style.display = 'none';
    const risultato = await loadPaginaCatalogoSenzaObbl.apply(this, arguments);
    try {
      if (b && RUOLI_VOCI_OBBL_LETTURA.includes(ROLE) && await verificaVociObbligatorieAttive()) b.style.display = '';
    } catch (e) { /* come prima */ }
    return risultato;
  };
}
