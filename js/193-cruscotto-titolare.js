// =====================================================================
// F24.6 — CRUSCOTTO DEL TITOLARE (piano del titolare, Fase 24).
// Un riquadro «🧭 Cruscotto» nella dashboard del titolare (e
// dell'informatico, ROLE 'titolare'), subito sotto «📌 Cosa tocca a me»
// (dove in cima ci sono già le ⚖️ Decisioni, F14.7). Si AGGIUNGE: tessere,
// grafici e riquadri di sempre restano come sono (CLAUDE.md, «NON fatto
// (Erika): le tessere dei numeri del titolare»).
//   1. 🚨 Casi gravi aperti: infortuni, quasi incidenti, danni non chiusi,
//      ispezioni con prescrizioni o sospensione aperte, casi non previsti
//      (RPC casi_gravi_aperti di sql/380). Tocco = la sua scheda.
//   2. 👥 Una riga per ruolo con «da fare» e «in ritardo»: avvisi aperti e
//      scaduti di ogni persona e del ruolo (RPC cruscotto_persone) + le
//      fonti di «Cosa tocca a me» di quel ruolo che contano per il ruolo
//      intero (leggiFontiToccaAMePerRuolo di js/46: stesse regole e stessi
//      numeri del riquadro di quel ruolo) + per i tecnici gli interventi dei
//      giorni scorsi non chiusi. Un tocco sulla riga la apre: le cose in
//      ritardo (avvisi uno per uno, con chi e da quanti giorni), le altre
//      da fare e le persone con «👁️ Entra come» (F14.17). Un tocco su un
//      avviso in ritardo apre la finestra 🔔 Avvisi su quell'avviso (con
//      «Tutti gli avvisi aperti»): da lì Apri la scheda o ✓ Fatto. Così la
//      pratica ferma di un altro si sblocca in 2 tocchi.
//   3. 💶 Pipeline in € per fase (RPC pipeline_euro): progetti → preventivi
//      inviati → accettati → in attesa dell'anticipo → commesse → fine
//      lavori → fatturato da incassare → incassato (30 giorni). Tocco = la
//      pagina della fase.
// Senza sql/380 (cruscotto_titolare_attivo non risponde) il riquadro non
// c'è e la dashboard è quella di prima. Mai «come» un altro: lavorando con
// «Entra come» il riquadro non compare (e il database lo rifiuterebbe).
// Solo lettura: nessun dato scritto da qui.
// =====================================================================

const CRUSCOTTO = { attivo: null, giro: 0, dati: null, aperti: {} };
// Nomi del piano: Commerciale = rappresentante, Acquisti = commerciale,
// Capo Operativo / Resp. Service = capo_tecnico. Niente contabile (non c'è in azienda).
const RUOLI_CRUSCOTTO = ['segreteria', 'capo_tecnico', 'tecnico', 'commerciale', 'rappresentante', 'ingegnere'];
const ICONE_RUOLO_CRUSCOTTO = { segreteria: '🗂', capo_tecnico: '🧰', tecnico: '👷', commerciale: '🛒', rappresentante: '🤝', ingegnere: '📐' };
const PAGINA_FASE_CRUSCOTTO = {
  progetti: 'progetti', preventivi_inviati: 'preventivi-titolare', accettati: 'preventivi-titolare',
  attesa_anticipo: 'preventivi-titolare', commesse: 'commesse', fine_lavori: 'commesse', fatturato: 'fatture', incassato: 'fatture'
};
const ICONE_CASO_CRUSCOTTO = { infortunio: '🩹', quasi_incidente: '⚠️', danno: '💥', ispezione: '🔍', caso_non_previsto: '❓' };

async function cruscottoTitolareDisponibile() {
  if (CRUSCOTTO.attivo !== null) return CRUSCOTTO.attivo;
  try {
    const { data, error } = await db.rpc('cruscotto_titolare_attivo');
    CRUSCOTTO.attivo = !error && data === true;
  } catch (e) {
    return false;   // rete: si riprova al prossimo caricamento
  }
  return CRUSCOTTO.attivo;
}

function cruscottoPerMe() {
  return typeof ROLE !== 'undefined' && ROLE === 'titolare' && !(typeof ENTRA_COME !== 'undefined' && ENTRA_COME);
}

// ── Letture ─────────────────────────────────────────────────────────
async function rpcCruscotto(nome) {
  const { data, error } = await db.rpc(nome);
  if (error) { console.warn('Cruscotto (' + nome + '):', error.message); return null; }
  return data || [];
}

// Avvisi aperti già scaduti (tutti: il titolare li legge tutti, RLS di sql/65)
async function avvisiInRitardoCruscotto() {
  const { data, error } = await db.from('avvisi')
    .select('id, tipo, testo, destinatario_id, destinatario_ruolo, destinatario_nome, scadenza, urgente, prova, risalito_responsabile_il, risalito_titolare_il')
    .eq('stato', 'aperto').not('scadenza', 'is', null).lte('scadenza', new Date().toISOString())
    .order('scadenza', { ascending: true }).limit(500);
  if (error) { console.warn('Cruscotto (avvisi in ritardo):', error.message); return null; }
  return data || [];
}

// Interventi dei giorni scorsi ancora pianificati, per tecnico (come la
// riga «Interventi dei giorni scorsi non ancora chiusi» del tecnico, js/46)
async function arretratiTecniciCruscotto() {
  const { data, error } = await db.from('ordini_lavoro').select('tecnico_id')
    .is('eliminato_il', null).eq('stato', 'pianificato').lt('data_pianificata', dataLocaleISO())
    .not('tecnico_id', 'is', null).limit(2000);
  if (error) { console.warn('Cruscotto (interventi non chiusi):', error.message); return null; }
  const per = {};
  (data || []).forEach(function(o) { per[o.tecnico_id] = (per[o.tecnico_id] || 0) + 1; });
  return per;
}

async function caricaCruscottoTitolare() {
  const box = ge('tit-cruscotto');
  if (!box) return;
  if (!cruscottoPerMe() || !(await cruscottoTitolareDisponibile())) { box.innerHTML = ''; return; }
  const mio = ++CRUSCOTTO.giro;
  const dati = { pipeline: null, casi: null, persone: null, ritardi: null, arretrati: null, fonti: {}, finito: false };
  CRUSCOTTO.dati = dati;
  disegnaCruscottoTitolare();
  const [pipe, casi, persone, ritardi, arretrati] = await Promise.all([
    rpcCruscotto('pipeline_euro'), rpcCruscotto('casi_gravi_aperti'), rpcCruscotto('cruscotto_persone'),
    avvisiInRitardoCruscotto(), arretratiTecniciCruscotto()
  ]);
  if (mio !== CRUSCOTTO.giro) return;
  Object.assign(dati, { pipeline: pipe, casi: casi, persone: persone, ritardi: ritardi, arretrati: arretrati });
  disegnaCruscottoTitolare();
  // fonti di «Cosa tocca a me» ruolo per ruolo (una lettura per fonte, condivisa)
  if (typeof leggiFontiToccaAMePerRuolo === 'function') {
    const giro = typeof nuovoGiroToccaAMe === 'function' ? nuovoGiroToccaAMe() : null;
    for (const ruolo of RUOLI_CRUSCOTTO) {
      let r = null;
      try { r = await leggiFontiToccaAMePerRuolo(ruolo, giro); } catch (e) { console.warn('Cruscotto (fonti ' + ruolo + '):', e); }
      if (mio !== CRUSCOTTO.giro) return;
      dati.fonti[ruolo] = r || [];
      disegnaCruscottoTitolare();
    }
  }
  dati.finito = true;
  disegnaCruscottoTitolare();
}

// ── Conti per ruolo ─────────────────────────────────────────────────
function ruoloAvvisoCruscotto(a, persone) {
  if (a.destinatario_id) {
    const p = (persone || []).find(function(x) { return x.utente_id === a.destinatario_id; });
    if (p) return p.ruolo;
  }
  return a.destinatario_ruolo === 'informatico' ? 'titolare' : a.destinatario_ruolo;
}

function righeRuoloCruscotto(ruolo) {
  const d = CRUSCOTTO.dati || {};
  const persone = (d.persone || []).filter(function(p) { return p.ruolo === ruolo && p.utente_id; });
  const delRuolo = (d.persone || []).find(function(p) { return p.ruolo === ruolo && !p.utente_id; }) || null;
  const ritardi = (d.ritardi || []).filter(function(a) { return ruoloAvvisoCruscotto(a, d.persone) === ruolo; });
  const fonti = (d.fonti[ruolo] || []).slice();
  if (ruolo === 'tecnico' && d.arretrati) {
    const n = persone.reduce(function(s, p) { return s + (d.arretrati[p.utente_id] || 0); }, 0);
    if (n) fonti.unshift({
      f: { id: 'cru-tecnici-arretrati', icona: '⏰', titolo: 'Interventi dei giorni scorsi non ancora chiusi', vai: { pagina: 'interventi' } },
      r: { n: n, nota: persone.filter(function(p) { return d.arretrati[p.utente_id]; }).map(function(p) { return p.nome + ' ' + d.arretrati[p.utente_id]; }).join(' · ') },
      sezione: 'ritardo'
    });
  }
  let daFare = 0, inRitardo = 0;
  persone.concat(delRuolo ? [delRuolo] : []).forEach(function(p) { daFare += Math.max(0, p.da_fare - p.in_ritardo); inRitardo += p.in_ritardo; });
  fonti.forEach(function(x) { if (x.sezione === 'ritardo') inRitardo += Number(x.r.n) || 0; else daFare += Number(x.r.n) || 0; });
  return { persone: persone, delRuolo: delRuolo, ritardi: ritardi, fonti: fonti, daFare: daFare, inRitardo: inRitardo };
}

// ── Disegno ─────────────────────────────────────────────────────────
function giorniCruscotto(n) { return n === 1 ? '1 giorno' : n + ' giorni'; }

function htmlAvvisoRitardoCruscotto(a) {
  const tipo = (typeof TIPI_AVVISO !== 'undefined' && TIPI_AVVISO[a.tipo]) || { icona: '🔔' };
  const giorno = (function() { try { return new Date(a.scadenza).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }); } catch (e) { return String(a.scadenza).slice(0, 10); } })();
  const gg = Math.max(0, giorniTraISO(giorno, dataLocaleISO()));
  const chi = a.destinatario_id ? (a.destinatario_nome || 'persona') : 'tutto il ruolo ' + etichettaRuolo(a.destinatario_ruolo);
  const pezzi = [chi, gg ? 'in ritardo di ' + giorniCruscotto(gg) : 'scaduto oggi'];
  if (a.risalito_titolare_il) pezzi.push('risalito a te');
  else if (a.risalito_responsabile_il) pezzi.push('risalito al responsabile');
  return '<button type="button" class="tam-riga urgente cru-avviso" data-avviso="' + Number(a.id) + '" onclick="apriAvvisoCruscotto(this.dataset.avviso)">' +
    '<span class="tam-ico">' + esc(tipo.icona || '🔔') + '</span>' +
    '<span class="tam-testo">' + esc(a.testo) + (a.prova ? ' <span class="dec-etichetta">🧪 prova</span>' : '') +
      '<span class="tam-nota">' + esc(pezzi.join(' · ')) + '</span></span>' +
    '<span class="tam-num">' + esc(gg ? gg + ' gg' : 'oggi') + '</span><span class="tam-chev">›</span>' +
  '</button>';
}

function htmlFonteCruscotto(ruolo, x) {
  return '<button type="button" class="tam-riga' + (x.sezione === 'ritardo' ? ' urgente' : '') + '" data-ruolo="' + esc(ruolo) + '" data-fonte="' + esc(x.f.id) + '" onclick="vaiFonteCruscotto(this.dataset.ruolo, this.dataset.fonte)">' +
    '<span class="tam-ico">' + esc(x.f.icona || '•') + '</span>' +
    '<span class="tam-testo">' + esc(x.f.titolo) + (x.r.nota ? '<span class="tam-nota">' + esc(x.r.nota) + '</span>' : '') + '</span>' +
    '<span class="tam-num">' + esc(String(x.r.n)) + '</span><span class="tam-chev">›</span>' +
  '</button>';
}

function htmlPersonaCruscotto(p) {
  const d = CRUSCOTTO.dati || {};
  const arr = d.arretrati && d.arretrati[p.utente_id];
  const pezzi = [];
  if (p.in_ritardo) pezzi.push('<span class="cru-rosso">' + p.in_ritardo + ' in ritardo' + (p.giorni_ritardo ? ' (da ' + giorniCruscotto(p.giorni_ritardo) + ')' : '') + '</span>');
  if (p.da_fare - p.in_ritardo > 0) pezzi.push((p.da_fare - p.in_ritardo) + ' da fare');
  if (arr) pezzi.push('<span class="cru-rosso">⏰ ' + arr + (arr === 1 ? ' intervento non chiuso' : ' interventi non chiusi') + '</span>');
  if (!pezzi.length) pezzi.push('nessun avviso aperto');
  const u = { id: p.utente_id, ruolo: p.ruolo, attivo: p.attivo };
  const entra = typeof entraCome === 'function' && typeof utenteImpersonabile === 'function' && typeof ME_REALE !== 'undefined' &&
    ROLE_REALE === 'titolare' && utenteImpersonabile(ME_REALE, u);
  return '<div class="cru-persona">' +
    '<span class="cru-persona-nome">' + esc(p.nome || 'Persona') + '</span>' +
    '<span class="cru-persona-num">' + pezzi.join(' · ') + '</span>' +
    (entra ? '<button type="button" class="btn sm" data-id="' + esc(p.utente_id) + '" title="Vedi il gestionale come lo vede questa persona e lavora al suo posto" onclick="entraCome(this.dataset.id)">👁️ Entra come</button>' : '') +
  '</div>';
}

function htmlRuoloCruscotto(ruolo) {
  const x = righeRuoloCruscotto(ruolo);
  const d = CRUSCOTTO.dati || {};
  if (!x.persone.length && !x.delRuolo && !x.fonti.length) return '';
  const inAttesa = !(ruolo in d.fonti) && !d.finito;
  const ritardo = x.ritardi.map(htmlAvvisoRitardoCruscotto)
    .concat(x.fonti.filter(function(f) { return f.sezione === 'ritardo'; }).map(function(f) { return htmlFonteCruscotto(ruolo, f); }));
  const daFare = x.fonti.filter(function(f) { return f.sezione !== 'ritardo'; }).map(function(f) { return htmlFonteCruscotto(ruolo, f); });
  if (x.delRuolo && x.delRuolo.da_fare - x.delRuolo.in_ritardo > 0) {
    const n = x.delRuolo.da_fare - x.delRuolo.in_ritardo;
    daFare.unshift('<div class="cru-nota-ruolo">🔔 ' + n + (n === 1 ? ' avviso aperto' : ' avvisi aperti') + ' a tutto il ruolo, non ancora scadut' + (n === 1 ? 'o' : 'i') + '</div>');
  }
  const persone = x.persone.slice().sort(function(a, b) {
    return (b.in_ritardo - a.in_ritardo) || (b.da_fare - a.da_fare) || String(a.nome).localeCompare(String(b.nome));
  });
  const corpo =
    (ritardo.length ? '<div class="tam-sez tam-sez-ritardo"><div class="tam-sez-tit">🔴 In ritardo <span class="tam-sez-n">' + ritardo.length + '</span></div><div class="tam-righe">' + listaCorta(ritardo, 5) + '</div></div>' : '') +
    (daFare.length ? '<div class="tam-sez"><div class="tam-sez-tit">📌 Da fare <span class="tam-sez-n">' + daFare.length + '</span></div><div class="tam-righe">' + listaCorta(daFare, 5) + '</div></div>' : '') +
    (!ritardo.length && !daFare.length ? '<div class="tam-vuoto">' + (inAttesa ? '⏳ Conto le cose da fare…' : 'Niente in ritardo né da fare 🎉') + '</div>' : '') +
    (persone.length ? '<div class="tam-sez"><div class="tam-sez-tit">👤 Persone <span class="tam-sez-n">' + persone.length + '</span></div>' +
      '<div class="cru-persone">' + persone.map(htmlPersonaCruscotto).join('') + '</div></div>' : '');
  return '<details class="cru-ruolo' + (x.inRitardo ? ' con-ritardo' : '') + '" data-ruolo="' + esc(ruolo) + '"' + (CRUSCOTTO.aperti[ruolo] ? ' open' : '') + '>' +
    '<summary class="cru-ruolo-riga">' +
      '<span class="tam-ico">' + esc(ICONE_RUOLO_CRUSCOTTO[ruolo] || '•') + '</span>' +
      '<span class="cru-ruolo-nome">' + esc(etichettaRuolo(ruolo)) + '</span>' +
      '<span class="cru-chip">' + x.daFare + ' da fare' + (inAttesa ? '…' : '') + '</span>' +
      '<span class="cru-chip' + (x.inRitardo ? ' rosso' : '') + '">' + x.inRitardo + ' in ritardo</span>' +
      '<span class="tam-chev">›</span>' +
    '</summary>' +
    '<div class="cru-ruolo-corpo">' + corpo + '</div>' +
  '</details>';
}

function htmlCasoCruscotto(c, i) {
  const quando = c.quando ? fd(String(c.quando).slice(0, 10)) : '';
  const nota = [c.commessa_codice ? 'Commessa ' + c.commessa_codice : '', quando ? 'dal ' + quando : '', c.dettaglio || ''].filter(Boolean).join(' · ');
  return '<button type="button" class="tam-riga urgente cru-caso" data-i="' + i + '" onclick="apriCasoCruscotto(Number(this.dataset.i))">' +
    '<span class="tam-ico">' + esc(ICONE_CASO_CRUSCOTTO[c.tipo] || '🚨') + '</span>' +
    '<span class="tam-testo">' + esc(c.titolo) + '<span class="tam-nota">' + esc(nota) + '</span></span>' +
    '<span class="tam-num">' + esc(c.giorni ? c.giorni + ' gg' : 'oggi') + '</span><span class="tam-chev">›</span>' +
  '</button>';
}

function htmlPipelineCruscotto(righe) {
  return '<div class="cru-pipe">' + righe.map(function(f, i) {
    const extra = Number(f.senza_importo) > 0 ? ' · ' + f.senza_importo + ' senza importo' : '';
    return (i ? '<span class="cru-freccia" aria-hidden="true">→</span>' : '') +
      '<button type="button" class="cru-fase" data-fase="' + esc(f.fase) + '" title="' + esc(f.nota || '') + '" onclick="vaiFaseCruscotto(this.dataset.fase)">' +
        '<span class="cru-fase-tit">' + esc(f.titolo) + '</span>' +
        '<span class="cru-fase-eur">' + esc(euro(Number(f.importo) || 0)) + '</span>' +
        '<span class="cru-fase-n">' + f.n + (f.n === 1 ? ' pratica' : ' pratiche') + esc(extra) + '</span>' +
      '</button>';
  }).join('') + '</div>' +
  '<div class="cru-nota">Ogni euro sta in una sola fase: dalle commesse si toglie quello già fatturato (anticipo compreso). Fasi 1-6 in imponibile; fatturato (rate non pagate) e incassato (ultimi 30 giorni) IVA compresa.</div>';
}

function disegnaCruscottoTitolare() {
  const box = ge('tit-cruscotto');
  const d = CRUSCOTTO.dati;
  if (!box || !d) return;
  // prima di ridisegnare: le righe aperte restano aperte
  box.querySelectorAll('details.cru-ruolo[data-ruolo]').forEach(function(el) { CRUSCOTTO.aperti[el.dataset.ruolo] = el.open; });
  const caricando = d.persone === null && d.pipeline === null;
  let corpo = '';
  if (caricando) {
    corpo = '<div class="tam-vuoto attesa">⏳ Carico il cruscotto…</div>';
  } else {
    const casi = d.casi || [];
    if (casi.length) {
      corpo += '<div class="tam-sez tam-sez-ritardo cru-gravi"><div class="tam-sez-tit">🚨 Casi gravi aperti <span class="tam-sez-n">' + casi.length + '</span></div>' +
        '<div class="tam-righe">' + listaCorta(casi.map(htmlCasoCruscotto), 5) + '</div></div>';
    }
    const ruoli = RUOLI_CRUSCOTTO.map(htmlRuoloCruscotto).filter(Boolean);
    corpo += '<div class="tam-sez cru-ruoli"><div class="tam-sez-tit">👥 Ogni ruolo: da fare e in ritardo</div>' +
      (d.persone === null ? '<div class="al2 w">Persone e avvisi non letti: riprova con ↻.</div>' : ruoli.join('')) + '</div>';
    if (d.pipeline && d.pipeline.length) {
      corpo += '<div class="tam-sez cru-pipeline"><div class="tam-sez-tit">💶 Pipeline in €</div>' + htmlPipelineCruscotto(d.pipeline) + '</div>';
    }
  }
  box.innerHTML =
    '<div class="tam-card cru-card">' +
      '<div class="tam-head">' +
        '<span class="tam-titolo">🧭 Cruscotto</span>' +
        '<span class="tam-stato">' + (d.finito || caricando ? '' : '⏳') + '</span>' +
        '<button type="button" class="tam-agg" title="Aggiorna" aria-label="Aggiorna il cruscotto" onclick="caricaCruscottoTitolare()">↻</button>' +
      '</div>' + corpo +
    '</div>';
  if (!box.dataset.cruToggle) {
    box.dataset.cruToggle = '1';
    box.addEventListener('toggle', function(e) {
      const el = e.target;
      if (el && el.matches && el.matches('details.cru-ruolo[data-ruolo]')) CRUSCOTTO.aperti[el.dataset.ruolo] = el.open;
    }, true);
  }
}

// ── Tocchi ──────────────────────────────────────────────────────────
// Avviso in ritardo di un altro: finestra 🔔 Avvisi con «Tutti gli avvisi
// aperti» acceso, sull'avviso (Apri la scheda, ✓ Fatto, ✖ Annulla).
function apriAvvisoCruscotto(id) {
  if (typeof apriAvvisi !== 'function') return;
  if (typeof AVVISI !== 'undefined') AVVISI.tutti = true;
  apriAvvisi(id);
}

function vaiFonteCruscotto(ruolo, id) {
  const x = righeRuoloCruscotto(ruolo).fonti.find(function(f) { return f.f.id === id; });
  if (!x) return;
  const vai = x.r.vai || x.f.vai;
  if (typeof vai === 'function') { vai(); return; }
  if (vai && vai.pagina && canAccessPage(vai.pagina)) { gotoPage(vai.pagina); return; }
  const nomeBox = vai && (typeof vai.box === 'function' ? vai.box() : vai.box);
  const el = nomeBox ? ge(nomeBox) : null;
  if (el && typeof boxVisibileConContenuto === 'function' && boxVisibileConContenuto(el)) { evidenziaBoxTAM(el); return; }
  toast('Si apre dalla dashboard di ' + etichettaRuolo(ruolo) + ': usa «👁️ Entra come» su una persona qui sotto', 'ok');
}

function vaiFaseCruscotto(fase) {
  const pagina = PAGINA_FASE_CRUSCOTTO[fase];
  if (pagina && canAccessPage(pagina)) gotoPage(pagina);
  else toast('Apri la sezione dal menu', 'ok');
}

function apriCasoCruscotto(i) {
  const c = ((CRUSCOTTO.dati && CRUSCOTTO.dati.casi) || [])[i];
  if (!c) return;
  if (['infortunio', 'quasi_incidente', 'danno'].includes(c.tipo) && typeof apriDettaglioEventoSicurezza === 'function') { apriDettaglioEventoSicurezza(c.rif_id); return; }
  if (c.tipo === 'caso_non_previsto' && !/^s/.test(String(c.rif_id)) && typeof apriDifferenzeDaDecidere === 'function') { apriDifferenzeDaDecidere(); return; }
  if (c.commessa_id && typeof openCommessaDetail === 'function' && canAccessPage('commessa-detail')) { openCommessaDetail(c.commessa_id); return; }
  if (c.tipo === 'ispezione' && typeof apriPrescrizioniAperte === 'function') { apriPrescrizioniAperte(); return; }
  toast('Apri la sezione dal menu', 'ok');
}

// Dopo ✓ Fatto / ✖ Annulla di un avviso (js/58) si rileggono SOLO le persone
// (cruscotto_persone) e gli avvisi in ritardo, non le fonti dei 6 ruoli: una
// volta, 1,5 secondi dopo l'ultima azione (più azioni di fila = una lettura).
let timerAvvisiCruscotto = null;
async function aggiornaAvvisiCruscotto() {
  const d = CRUSCOTTO.dati;
  const box = ge('tit-cruscotto');
  if (!d || !box || box.offsetParent === null || !cruscottoPerMe()) return;
  const mio = CRUSCOTTO.giro;
  const [persone, ritardi] = await Promise.all([rpcCruscotto('cruscotto_persone'), avvisiInRitardoCruscotto()]);
  if (mio !== CRUSCOTTO.giro || CRUSCOTTO.dati !== d) return;   // nel frattempo un caricamento intero
  if (persone) d.persone = persone;
  if (ritardi) d.ritardi = ritardi;
  disegnaCruscottoTitolare();
}
function aggiornaAvvisiCruscottoPiuTardi() {
  clearTimeout(timerAvvisiCruscotto);
  timerAvvisiCruscotto = setTimeout(function() { aggiornaAvvisiCruscotto().catch(function(e) { console.warn('Cruscotto:', e); }); }, 1500);
}
if (typeof ricaricaDopoAzioneAvviso === 'function') {
  const ricaricaDopoAzioneAvvisoPrimaCruscotto = ricaricaDopoAzioneAvviso;
  ricaricaDopoAzioneAvviso = async function() {
    const r = await ricaricaDopoAzioneAvvisoPrimaCruscotto.apply(this, arguments);
    if (cruscottoPerMe()) aggiornaAvvisiCruscottoPiuTardi();
    return r;
  };
}
