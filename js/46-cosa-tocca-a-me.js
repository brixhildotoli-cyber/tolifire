// =====================================================================
// F12.1 — "COSA TOCCA A ME" in cima a ogni dashboard (Fase 12 della
// roadmap). Un solo riquadro compatto sotto il saluto, con il CONTEGGIO
// di ogni cosa da fare del ruolo; ogni riga porta al box della
// dashboard (scorre e lo evidenzia) o alla pagina giusta. Le righe a zero
// non si mostrano; se non c'è niente: "Niente da fare 🎉".
// Non rifà i box delle fasi precedenti: li riassume.
//
// Nomi dei ruoli (CLAUDE.md, D1 e 26/10): "Commerciale" del documento =
// rappresentante; Acquisti = commerciale; Capo Operativo e Responsabile
// Service = capo_tecnico. Anche ingegnere e contabile hanno il riquadro.
// L'informatico usa quello del titolare (ROLE = 'titolare').
//
// REGISTRO DELLE FONTI (scelta dichiarata). Ogni "cosa da fare" è una
// fonte registrata con registraFonteToccaAMe({...}):
//   id      nome unico (serve solo al codice)
//   ruoli   ruoli che la vedono
//   icona, titolo
//   conta   async (giro) => numero | { n, nota, livello, vai } | null
//           null = fonte non attiva (SQL non eseguito, errore): la riga
//           si salta senza errori. giro.memo(chiave, fn) condivide una
//           lettura tra più righe dello stesso caricamento.
//   vai     dove porta la riga: { box: 'id' } (scorre al box della
//           dashboard; se il box è vuoto o nascosto usa pagina),
//           { pagina: 'id' } (gotoPage) o una funzione
//   livello 'urgente' (numero rosso) o normale (arancione)
//   priorita numero per l'ordine delle righe (più basso = più in alto;
//           senza: 50, a pari priorità vale l'ordine di registrazione)
//   tipo    'info' = dato da sapere, non da fare (in fondo, come
//           etichetta; non conta per "Niente da fare")
// Chi aggiunge un modulo con una cosa da fare aggiunge una fonte (anche
// dal suo file, caricato dopo questo). Le fonti qui sotto riusano le
// funzioni di verifica dei moduli (verifica*Disponibili) e le stesse
// regole dei loro box, ma contano con richieste "count/head" dove si
// può (niente righe scaricate).
//
// Prestazioni: al massimo 4 fonti lette insieme (Promise.allSettled),
// righe disegnate man mano che arrivano; il riquadro parte insieme alla
// dashboard, non dopo. Si aggiorna: con il bottone ↻, tornando alla
// Dashboard dal menu e da solo dopo un'azione che ricarica uno dei box
// riassunti (es. "Cambia stato" di una commessa).
// Nessun SQL nuovo: legge solo tabelle e RPC già usate dai box, con le
// policy RLS che ci sono (ognuno conta solo quello che può leggere).
// F14.7: le stesse fonti (non le 'info') si leggono anche fuori dalla
// dashboard con leggiFontiToccaAMePerPagina e si aprono con
// vaiFonteToccaAMeDaPagina (pagina "⚖️ Decisioni" del titolare, js/60);
// riga 'decisioni-titolare' in cima al riquadro del titolare.
//
// F24.5 — QUATTRO SEZIONI nello stesso riquadro (piano del titolare):
//   📌 Da fare ora        righe delle fonti non in ritardo + avvisi miei e
//                         del mio ruolo (miei_avvisi, sql/65) senza
//                         scadenza o che scadono oggi, per scadenza;
//   🔴 In ritardo         righe rosse delle fonti (livello 'urgente') +
//                         avvisi scaduti, con i giorni di ritardo;
//   ⏳ In attesa di altri le mie cose ferme su un altro (RPC
//                         in_attesa_di_altri, sql/379): con chi e da quanto;
//                         senza sql/379 la sezione non c'è;
//   📅 Scadenze 7 gg      avvisi che scadono nei prossimi 7 giorni (e le
//                         fonti con sezione 'settimana').
// Le fonti si dividono per livello: 'urgente' → In ritardo, le altre → Da
// fare ora. Una fonte (o il suo risultato) può dire la sua sezione con
// sezione: 'ora' | 'ritardo' | 'settimana'; SEZIONE_FONTE_TAM qui sotto
// mette in "Da fare ora" le fonti rosse che non sono un ritardo (es.
// preventivi da controllare). Nessuna riga tolta: le stesse righe, solo
// raggruppate; liste lunghe con listaCorta(…, 5); sezioni vuote non
// disegnate. Gli avvisi aperti oltre i 7 giorni restano contati nella riga
// "🔔 Avvisi aperti" (finestra con tutti).
// =====================================================================

const BOX_TOCCA_A_ME = {
  titolare: 'tam-titolare',
  segreteria: 'tam-segreteria',
  capo_tecnico: 'tam-capo-tecnico',
  commerciale: 'tam-commerciale',
  rappresentante: 'tam-rappresentante',
  tecnico: 'tam-tecnico',
  ingegnere: 'tam-ingegnere',
  contabile: 'tam-contabile'
};
const FONTI_TOCCA_A_ME_INSIEME = 4;    // fonti lette in parallelo

const FONTI_TOCCA_A_ME = [];
let giroToccaAMe = 0;
let risultatiToccaAMe = {};      // id fonte -> { n, nota, livello, vai, testo } | null
let toccaAMeTutteAperte = false;
let toccaAMeInCaricamento = false;
let dashboardInCaricamento = 0;  // >0 mentre loadDash o loadDashRappresentante girano
let timerAggiornaToccaAMe = null;

// F24.5: sezioni del riquadro, nell'ordine del piano del titolare
const SEZIONI_TAM = [
  { id: 'ora', titolo: '📌 Da fare ora' },
  { id: 'ritardo', titolo: '🔴 In ritardo' },
  { id: 'attesa', titolo: '⏳ In attesa di altri' },
  { id: 'settimana', titolo: '📅 Scadenze 7 gg' }
];
const GIORNI_SCADENZE_TAM = 7;
// Fonti rosse che non sono un ritardo (cose da fare subito) e fonti "in
// scadenza": la loro sezione. Le altre seguono il livello.
const SEZIONE_FONTE_TAM = {
  'preventivi-da-controllare': 'ora', 'preventivi-da-rivalidare': 'ora', 'anticipi-segreteria': 'ora',
  'preventivi-da-approvare': 'ora', 'commesse-da-chiudere': 'ora', 'assenze-da-riassegnare': 'ora',
  'assenze-clienti-da-avvisare': 'ora', 'omologazioni-diverse': 'ora', 'anagrafiche-commesse': 'ora',
  'consumabili-noli': 'ora', 'tecnico-buoni-oggi-20': 'ora', 'ordini-liberi-da-approvare': 'ora',
  'resi-da-gestire': 'ora', 'multe-conducente': 'ora', 'diffide-da-decidere': 'ora',
  'gare-in-scadenza': 'settimana'
};
// avvisi (miei_avvisi) e "in attesa di altri" (sql/379) del caricamento in corso
let avvisiTAM = { miei: null, attesa: null };
let inAttesaDiAltriAttiva = null;   // sql/379: null = da chiedere al database
// sezioni con «▾ Mostra tutti» aperto (id sezione → true): restano aperte a
// ogni nuovo disegno (↻, ✓ Fatto, aggiornamento da solo, Indietro di js/47)
// finché l'utente non le richiude; le aggiorna l'evento toggle dei <details>.
const sezioniAperteTAM = {};

function registraFonteToccaAMe(fonte) {
  if (!fonte || !fonte.id || typeof fonte.conta !== 'function' || !Array.isArray(fonte.ruoli)) {
    console.warn('Fonte "Cosa tocca a me" non valida:', fonte && fonte.id);
    return;
  }
  const i = FONTI_TOCCA_A_ME.findIndex(function(f) { return f.id === fonte.id; });
  if (i >= 0) FONTI_TOCCA_A_ME[i] = fonte;
  else FONTI_TOCCA_A_ME.push(fonte);
}

// ── Piccoli aiuti ───────────────────────────────────────────────────
// dataLocaleISO(): ora dataLocaleISO() di js/01 (riordino del 17/11).

function giorniDopoTAM(iso, n) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return dataLocaleISO(d);
}

function funzioneEsiste(nome) {
  return typeof window[nome] === 'function';
}

// Esegue una richiesta "count/head" e restituisce il numero (null se errore).
async function numeroTAM(richiesta, cosa) {
  const { count, error } = await richiesta;
  if (error) {
    // colonna o tabella non ancora nel database: la riga si salta in silenzio
    // (con head:true un errore 400 arriva senza messaggio)
    if (error.message && !['42703', '42P01', 'PGRST204', 'PGRST205'].includes(error.code)) console.warn('Cosa tocca a me (' + cosa + '):', error.message);
    return null;
  }
  return count || 0;
}

function contaTAM(tabella, colonne) {
  return db.from(tabella).select(colonne || 'id', { count: 'exact', head: true });
}

// La commessa è aperta (non chiusa né annullata): filtro sull'embed !inner.
// sql/161 (js/115): per il capo dei rappresentanti solo le sue cose
function filtroMieCapoTAM(q, tipo) {
  return typeof filtroMieCapo === 'function' ? filtroMieCapo(q, tipo) : q;
}

function soloCommesseAperte(q, campo) {
  return q.not((campo || 'commesse') + '.stato', 'in', '(chiusa,annullata)');
}

// Esito di una fonte in forma unica.
function normalizzaToccaAMe(r) {
  if (r === null || r === undefined || r === false) return null;
  if (typeof r === 'number') return isFinite(r) ? { n: r } : null;
  if (typeof r === 'object') {
    if (r.testo === undefined && (r.n === null || r.n === undefined || !isFinite(Number(r.n)))) return null;
    return r;
  }
  return null;
}

// Lettura di più fonti con un limite di richieste contemporanee.
async function eseguiConLimiteTAM(lavori, limite) {
  let prossimo = 0;
  async function operaio() {
    while (prossimo < lavori.length) {
      const i = prossimo++;
      try { await lavori[i](); } catch (e) { console.warn('Cosa tocca a me:', e); }
    }
  }
  const operai = [];
  for (let k = 0; k < Math.min(limite, lavori.length); k++) operai.push(operaio());
  await Promise.allSettled(operai);
}

// ── Caricamento e disegno ───────────────────────────────────────────
function fontiDelRuoloTAM() {
  return FONTI_TOCCA_A_ME
    .map(function(f, i) { return { f: f, i: i }; })
    .filter(function(x) { return x.f.ruoli.includes(ROLE); })
    .sort(function(a, b) { return ((a.f.priorita ?? 50) - (b.f.priorita ?? 50)) || (a.i - b.i); })
    .map(function(x) { return x.f; });
}

async function caricaToccaAMe() {
  const box = ge(BOX_TOCCA_A_ME[ROLE] || '');
  if (!box) return;
  clearTimeout(timerAggiornaToccaAMe);

  const fonti = fontiDelRuoloTAM();
  if (!fonti.length) { box.innerHTML = ''; return; }

  // sql/161: per il capo dei rappresentanti si contano solo le sue cose (js/115)
  if (typeof preparaCapoRappresentanti === 'function') await preparaCapoRappresentanti();
  const mio = ++giroToccaAMe;
  const risultati = {};
  risultatiToccaAMe = risultati;
  toccaAMeInCaricamento = true;
  // F24.5: gli avvisi uno per uno (stessa lettura della riga "🔔 Avvisi
  // aperti" e della campanella) e le cose in attesa di altri (sql/379)
  const avvisi = { miei: null, attesa: null };
  avvisiTAM = avvisi;
  disegnaToccaAMe(box, fonti, risultati, false);
  const letturaAvvisi = Promise.allSettled([
    (funzioneEsiste('leggiMieiAvvisi') ? leggiMieiAvvisi(false) : Promise.resolve(null)).then(function(elenco) {
      if (mio !== giroToccaAMe) return;
      avvisi.miei = elenco || null;
      disegnaToccaAMe(box, fonti, risultati, false);
    }),
    leggiInAttesaDiAltri().then(function(elenco) {
      if (mio !== giroToccaAMe) return;
      avvisi.attesa = elenco || null;
      disegnaToccaAMe(box, fonti, risultati, false);
    })
  ]);

  const memo = {};
  const giro = {
    memo: function(chiave, fn) {
      if (!memo[chiave]) memo[chiave] = Promise.resolve().then(fn).catch(function(e) { console.warn('Cosa tocca a me (' + chiave + '):', e); return null; });
      return memo[chiave];
    }
  };

  await eseguiConLimiteTAM(fonti.map(function(f) {
    return async function() {
      let r = null;
      try { r = normalizzaToccaAMe(await f.conta(giro)); } catch (e) { console.warn('Cosa tocca a me (' + f.id + '):', e); r = null; }
      if (mio !== giroToccaAMe) return;
      risultati[f.id] = r;
      disegnaToccaAMe(box, fonti, risultati, false);
    };
  }), FONTI_TOCCA_A_ME_INSIEME);
  await letturaAvvisi;

  if (mio !== giroToccaAMe) return;
  toccaAMeInCaricamento = false;
  disegnaToccaAMe(box, fonti, risultati, true);
}

function disegnaToccaAMe(box, fonti, risultati, finito) {
  const righe = [];
  const info = [];
  fonti.forEach(function(f) {
    const r = risultati[f.id];
    if (!r) return;
    if (f.tipo === 'info') {
      info.push({ f: f, r: r });
      return;
    }
    if (!(Number(r.n) > 0)) return;
    righe.push({ f: f, r: r });
  });

  // F24.5: righe nelle 4 sezioni (fonti per livello, avvisi per scadenza)
  const sezioni = { ora: [], ritardo: [], attesa: [], settimana: [] };
  righe.forEach(function(x) { sezioni[sezioneFonteTAM(x.f, x.r)].push(htmlRigaToccaAMe(x.f, x.r)); });
  const avv = dividiAvvisiTAM(avvisiTAM.miei);
  avv.ritardo.forEach(function(a) { sezioni.ritardo.push(htmlAvvisoToccaAMe(a, 'ritardo')); });
  avv.ora.forEach(function(a) { sezioni.ora.push(htmlAvvisoToccaAMe(a, 'ora')); });
  avv.settimana.forEach(function(a) { sezioni.settimana.push(htmlAvvisoToccaAMe(a, 'settimana')); });
  (avvisiTAM.attesa || []).forEach(function(a) { sezioni.attesa.push(htmlAttesaToccaAMe(a)); });
  const daFare = sezioni.ora.length + sezioni.ritardo.length + sezioni.settimana.length;
  // «N cose»: ogni cosa una volta sola. Con gli avvisi elencati uno per uno
  // la riga «🔔 Avvisi aperti» non si conta: si contano gli avvisi aperti
  // (anche quelli oltre i 7 giorni, che stanno solo in quella riga).
  // Lo stesso per «⚖️ Decisioni da prendere» del titolare: le decisioni sono
  // avvisi aperti (js/60, leggiDecisioniAperte), già contati qui sotto.
  const avvisiAperti = Array.isArray(avvisiTAM.miei) ? avvisiTAM.miei.filter(function(a) { return a.stato === 'aperto'; }).length : null;
  const totaleCose = avvisiAperti === null ? righe.length
    : righe.filter(function(x) { return x.f.id !== 'avvisi-aperti' && x.f.id !== 'decisioni-titolare'; }).length + avvisiAperti;
  const attese = fonti.filter(function(f) { return !(f.id in risultati); }).length;

  let corpo = SEZIONI_TAM.filter(function(s) { return sezioni[s.id].length; }).map(function(s) {
    const elenco = sezioni[s.id];
    // id proprio: js/47 (Indietro) riconosce ogni «▾ Mostra tutti» dalla sua sezione
    return '<div class="tam-sez tam-sez-' + s.id + '" id="tam-sez-' + s.id + '" data-sez="' + s.id + '">' +
      '<div class="tam-sez-tit">' + esc(s.titolo) + ' <span class="tam-sez-n">' + elenco.length + '</span></div>' +
      '<div class="tam-righe">' + (toccaAMeTutteAperte ? elenco.join('') : listaCorta(elenco, 5)) + '</div>' +
    '</div>';
  }).join('');
  if (!daFare) {
    corpo = (finito
      ? '<div class="tam-vuoto">Niente da fare 🎉</div>'
      : '<div class="tam-vuoto attesa">⏳ Controllo cosa c\'è da fare…</div>') + corpo;
  }

  const chips = info.length
    ? '<div class="tam-info">' + info.map(function(x) {
      return '<button type="button" class="tam-chip" data-fonte="' + esc(x.f.id) + '" onclick="vaiToccaAMe(this.dataset.fonte)">' +
        esc(x.f.icona || '') + ' ' + esc(x.f.titolo) + ': <b>' + esc(x.r.testo !== undefined ? x.r.testo : String(x.r.n)) + '</b>' +
        (x.r.nota ? ' <span class="tam-chip-nota">(' + esc(x.r.nota) + ')</span>' : '') + '</button>';
    }).join('') + '</div>'
    : '';

  // prima di ridisegnare: lo stato dei «▾ Mostra tutti» ancora sulla pagina
  // (anche quelli riaperti da js/47 tornando indietro, che non danno toggle)
  box.querySelectorAll('.tam-sez[data-sez] > .tam-righe > details[data-lista-resto]').forEach(function(d) {
    sezioniAperteTAM[d.closest('.tam-sez').dataset.sez] = d.open;
  });
  box.innerHTML =
    '<div class="tam-card">' +
      '<div class="tam-head">' +
        '<span class="tam-titolo">📌 Cosa tocca a me</span>' +
        (daFare && totaleCose ? '<span class="tam-totale">' + totaleCose + (totaleCose === 1 ? ' cosa' : ' cose') + '</span>' : '') +
        '<span class="tam-stato">' + (finito ? '' : (attese ? '⏳' : '')) + '</span>' +
        '<button type="button" class="tam-agg" title="Aggiorna" aria-label="Aggiorna" onclick="caricaToccaAMe()">↻</button>' +
      '</div>' +
      corpo + chips +
    '</div>';
  if (!box.dataset.tamToggle) {
    box.dataset.tamToggle = '1';
    // toggle non risale: si ascolta in cattura sul riquadro (che resta)
    box.addEventListener('toggle', function(e) {
      const d = e.target;
      const sez = d && d.matches && d.matches('details[data-lista-resto]') && d.closest('.tam-sez[data-sez]');
      if (sez) sezioniAperteTAM[sez.dataset.sez] = d.open;
    }, true);
  }
  Object.keys(sezioniAperteTAM).forEach(function(id) {
    if (!sezioniAperteTAM[id]) return;
    const d = box.querySelector('.tam-sez[data-sez="' + id + '"] > .tam-righe > details[data-lista-resto]');
    if (d && !d.open) d.open = true;
  });
}

// ── F24.5: sezioni ──────────────────────────────────────────────────
function sezioneFonteTAM(f, r) {
  const s = (r && r.sezione) || f.sezione || SEZIONE_FONTE_TAM[f.id];
  if (s === 'ora' || s === 'ritardo' || s === 'settimana') return s;
  return ((r && r.livello) || f.livello) === 'urgente' ? 'ritardo' : 'ora';
}

// Giorno (YYYY-MM-DD, ora italiana) di una data dell'avviso
function giornoAvvisoTAM(iso) {
  try { return new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }); } catch (e) { return String(iso).slice(0, 10); }
}

// Avvisi aperti → scaduti (in ritardo), senza scadenza o entro oggi (da
// fare ora), entro 7 giorni (scadenze 7 gg). Oltre: solo nella riga "🔔".
function dividiAvvisiTAM(elenco) {
  const out = { ora: [], ritardo: [], settimana: [] };
  if (!Array.isArray(elenco)) return out;
  const oggi = dataLocaleISO();
  const limite = giorniDopoTAM(oggi, GIORNI_SCADENZE_TAM);
  elenco.forEach(function(a) {
    if (a.stato !== 'aperto') return;
    if (a.scadenza && new Date(a.scadenza).getTime() <= Date.now()) { out.ritardo.push(a); return; }
    const g = a.scadenza ? giornoAvvisoTAM(a.scadenza) : null;
    if (!g || g <= oggi) out.ora.push(a);
    else if (g <= limite) out.settimana.push(a);
  });
  const perScadenza = function(x, y) {
    return ((x.scadenza ? new Date(x.scadenza).getTime() : Infinity) - (y.scadenza ? new Date(y.scadenza).getTime() : Infinity)) ||
      ((y.urgente ? 1 : 0) - (x.urgente ? 1 : 0)) || (Number(y.id) - Number(x.id));
  };
  out.ora.sort(perScadenza); out.ritardo.sort(perScadenza); out.settimana.sort(perScadenza);
  return out;
}

function giorniTestoTAM(n) {
  return n === 1 ? '1 giorno' : n + ' giorni';
}

function htmlAvvisoToccaAMe(a, sezione) {
  const tipo = (typeof TIPI_AVVISO !== 'undefined' && TIPI_AVVISO[a.tipo]) || { icona: '🔔' };
  const oggi = dataLocaleISO();
  let etichetta = '';
  let nota = '';
  if (sezione === 'ritardo') {
    const giorni = Math.max(0, giorniTraISO(giornoAvvisoTAM(a.scadenza), oggi));
    etichetta = giorni ? giorniTestoTAM(giorni) : 'oggi';
    nota = giorni ? 'In ritardo di ' + giorniTestoTAM(giorni) : 'Scaduto oggi';
  } else if (a.scadenza) {
    const g = giornoAvvisoTAM(a.scadenza);
    const ora = new Date(a.scadenza).toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });
    etichetta = g === oggi ? 'oggi' : fd(g).slice(0, 5);
    nota = (g === oggi ? 'Entro oggi alle ' : 'Entro il ' + fd(g) + ' alle ') + ora;
  }
  const perche = typeof testoPercheAvviso === 'function' ? testoPercheAvviso(a) : '';
  if (perche) nota = nota ? nota + ' · ' + perche : perche;
  return '<button type="button" class="tam-riga tam-avviso' + (sezione === 'ritardo' || a.urgente ? ' urgente' : '') + '" data-avviso="' + Number(a.id) + '" onclick="apriAvvisoToccaAMe(this.dataset.avviso)">' +
    '<span class="tam-ico">' + esc(tipo.icona || '🔔') + '</span>' +
    '<span class="tam-testo">' + esc(a.testo) + (nota ? '<span class="tam-nota">' + esc(nota) + '</span>' : '') + '</span>' +
    (etichetta ? '<span class="tam-num">' + esc(etichetta) + '</span>' : '') +
    '<span class="tam-chev">›</span>' +
  '</button>';
}

function apriAvvisoToccaAMe(id) {
  if (funzioneEsiste('apriAvvisi')) apriAvvisi(id);
}

// ── F24.5: in attesa di altri (sql/379) ─────────────────────────────
async function inAttesaDiAltriDisponibile() {
  if (inAttesaDiAltriAttiva !== null) return inAttesaDiAltriAttiva;
  try {
    const { data, error } = await db.rpc('in_attesa_di_altri_attivo');
    inAttesaDiAltriAttiva = !error && data === true;
  } catch (e) {
    return false;   // rete: si riprova al prossimo caricamento
  }
  return inAttesaDiAltriAttiva;
}

// Le mie cose (avvisi nati da una mia azione) ferme su un altro; null senza sql/379
async function leggiInAttesaDiAltri() {
  // lavorando "come" un altro senza sql/71 il database risponderebbe per il titolare
  if (typeof ENTRA_COME !== 'undefined' && ENTRA_COME &&
      !(typeof verificaEntraComeDatabase === 'function' && await verificaEntraComeDatabase())) return null;
  if (!(await inAttesaDiAltriDisponibile())) return null;
  const { data, error } = await db.rpc('in_attesa_di_altri');
  if (error) { console.warn('In attesa di altri:', error.message); return null; }
  return data || [];
}

function conChiAttesaTAM(a) {
  const ruolo = a.con_ruolo ? etichettaRuolo(a.con_ruolo) : '';
  if (!a.con_chi || a.con_chi === a.con_ruolo) return ruolo ? 'il ruolo ' + ruolo : '';
  return a.con_chi + (ruolo ? ' (' + ruolo + ')' : '');
}

function htmlAttesaToccaAMe(a) {
  const tipo = (typeof TIPI_AVVISO !== 'undefined' && TIPI_AVVISO[a.tipo]) || { icona: '⏳' };
  const giorni = Math.max(0, Number(a.giorni) || 0);
  const parti = ['Aspetta ' + (conChiAttesaTAM(a) || 'un altro')];
  if (giorni) parti.push('da ' + giorniTestoTAM(giorni));
  if (a.scaduto) parti.push('⏰ scaduto');
  if (a.risalito) parti.push('risalito a ' + etichettaRuolo(a.risalito));
  return '<button type="button" class="tam-riga tam-attesa' + (a.scaduto ? ' urgente' : '') + '" data-attesa="' + Number(a.id) + '" onclick="apriAttesaToccaAMe(this.dataset.attesa)">' +
    '<span class="tam-ico">' + esc(tipo.icona || '⏳') + '</span>' +
    '<span class="tam-testo">' + esc(a.testo) + '<span class="tam-nota">' + esc(parti.join(' · ')) + '</span></span>' +
    '<span class="tam-num">' + esc(giorni ? giorni + ' gg' : 'oggi') + '</span>' +
    '<span class="tam-chev">›</span>' +
  '</button>';
}

// Apre la scheda del record (preventivo, commessa...) se il ruolo la può
// aprire; l'avviso è di un altro: la finestra "🔔 Avvisi" non lo mostra.
function apriAttesaToccaAMe(id) {
  const a = (avvisiTAM.attesa || []).find(function(x) { return String(x.id) === String(id); });
  if (!a) return;
  const rec = typeof schedaRecordAvviso === 'function' ? schedaRecordAvviso(a) : null;
  if (rec && typeof apriRottaScheda === 'function') {
    apriRottaScheda({ tipo: 'rotta', oggetto: rec.oggetto, id: String(a.rif_id), rotta: '/' + rec.oggetto + '/' + a.rif_id });
    return;
  }
  toast('Lo deve chiudere ' + (conChiAttesaTAM(a) || 'un altro') + ': quando lo fa sparisce da qui', 'ok');
}

function htmlRigaToccaAMe(f, r) {
  const livello = r.livello || f.livello || '';
  return '<button type="button" class="tam-riga' + (livello === 'urgente' ? ' urgente' : '') + '" data-fonte="' + esc(f.id) + '" onclick="vaiToccaAMe(this.dataset.fonte)">' +
    '<span class="tam-ico">' + esc(f.icona || '•') + '</span>' +
    '<span class="tam-testo">' + esc(f.titolo) + (r.nota ? '<span class="tam-nota">' + esc(r.nota) + '</span>' : '') + '</span>' +
    '<span class="tam-num">' + esc(String(r.n)) + '</span>' +
    '<span class="tam-chev">›</span>' +
  '</button>';
}

function mostraTutteToccaAMe(si) {
  toccaAMeTutteAperte = !!si;
  const box = ge(BOX_TOCCA_A_ME[ROLE] || '');
  if (box) disegnaToccaAMe(box, fontiDelRuoloTAM(), risultatiToccaAMe, !toccaAMeInCaricamento);
}

// ── Dove porta una riga ─────────────────────────────────────────────
function boxVisibileConContenuto(el) {
  return !!el && el.offsetParent !== null && el.innerHTML.trim() !== '' && el.getBoundingClientRect().height > 0;
}

function evidenziaBoxTAM(el) {
  el.style.scrollMarginTop = '64px';
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.classList.remove('tam-evidenza');
  void el.offsetWidth;
  el.classList.add('tam-evidenza');
  setTimeout(function() { el.classList.remove('tam-evidenza'); }, 1800);
}

function vaiToccaAMe(id) {
  const f = FONTI_TOCCA_A_ME.find(function(x) { return x.id === id; });
  if (!f) return;
  const r = risultatiToccaAMe[id] || {};
  const vai = r.vai || f.vai;
  if (typeof vai === 'function') { vai(); return; }
  if (!vai) return;

  const nomeBox = typeof vai.box === 'function' ? vai.box() : vai.box;
  const el = nomeBox ? ge(nomeBox) : null;
  if (boxVisibileConContenuto(el)) { evidenziaBoxTAM(el); return; }
  if (vai.pagina && canAccessPage(vai.pagina)) { gotoPage(vai.pagina); return; }
  if (el && el.offsetParent !== null) { evidenziaBoxTAM(el); return; }
  toast('Apri la sezione dal menu', 'ok');
}

// ── F14.7: le stesse fonti per la pagina "⚖️ Decisioni" (js/60) ──────
// Legge le fonti "da fare" del ruolo (non i dati 'info', non quelle in
// escludi) con le stesse regole del riquadro; restituisce solo quelle con
// qualcosa da fare: [{ f, r }].
async function leggiFontiToccaAMePerPagina(escludi) {
  const fonti = fontiDelRuoloTAM().filter(function(f) { return f.tipo !== 'info' && !(escludi || []).includes(f.id); });
  if (typeof preparaCapoRappresentanti === 'function') await preparaCapoRappresentanti();
  const memo = {};
  const giro = {
    memo: function(chiave, fn) {
      if (!memo[chiave]) memo[chiave] = Promise.resolve().then(fn).catch(function(e) { console.warn('Cosa tocca a me (' + chiave + '):', e); return null; });
      return memo[chiave];
    }
  };
  const esiti = {};
  await eseguiConLimiteTAM(fonti.map(function(f) {
    return async function() {
      try { esiti[f.id] = normalizzaToccaAMe(await f.conta(giro)); } catch (e) { esiti[f.id] = null; }
    };
  }), FONTI_TOCCA_A_ME_INSIEME);
  return fonti.filter(function(f) { const r = esiti[f.id]; return r && Number(r.n) > 0; })
    .map(function(f) { return { f: f, r: esiti[f.id] }; });
}

// ── F24.6: le fonti degli altri ruoli per il cruscotto del titolare ────
// (js/193). Il titolare legge tutto (RLS): qui solo le fonti che contano
// per il ruolo intero, senza ME.id e senza ROLE nel conteggio (quelle della
// singola persona, es. i preventivi del rappresentante, restano fuori: per
// la persona valgono gli avvisi e «👁️ Entra come»). Niente fonti con un
// effetto (nc-grave-giorno-dopo scrive un avviso). Stesse regole, stessi
// numeri del riquadro di quel ruolo; una fonte di più ruoli si conta in
// ognuno.
const FONTI_CRUSCOTTO_RUOLO = {
  segreteria: ['anticipi-segreteria', 'sede-cantiere', 'faldoni', 'commesse-da-chiudere', 'appuntamenti',
    'assenze-clienti-da-avvisare', 'schede-da-approvare', 'schede-da-fatturare', 'fatture-bozze', 'anagrafiche-commesse',
    'anagrafiche', 'riba-da-presentare', 'distinte-da-portare', 'esiti-riba', 'insoluti-da-sollecitare',
    'scadute-non-sollecitate', 'documenti-scadenza'],
  capo_tecnico: ['chiamate-urgenti', 'assenze-da-riassegnare', 'da-pianificare', 'in-ritardo', 'richieste-modifica',
    'commesse-da-esaminare', 'cantieri-da-avviare', 'giornale', 'materiali-ritardo', 'pronte-ritardo', 'materiali-in-arrivo',
    'audit-presidi', 'ripartenza', 'periodici-mese', 'reclami-senza-risposta', 'nc-grave-senza-presa-visione',
    'documenti-scadenza'],
  tecnico: ['nc-grave-senza-presa-visione'],
  commerciale: ['progetti-da-preventivare', 'costi-cambiati', 'preventivi-da-rivalidare', 'commesse-da-ordinare',
    'omologazioni-diverse', 'documenti-fornitori', 'offerte-fornitori', 'consumabili-noli', 'ordini-ritardo'],
  rappresentante: ['anticipi-rappresentante', 'commesse-da-ordinare', 'sede-cantiere', 'materiali-ritardo'],
  ingegnere: ['verifiche-tecniche', 'certificati-nuovi']
};

// Un giro di lettura condiviso tra più ruoli (le letture uguali una volta).
function nuovoGiroToccaAMe() {
  const memo = {};
  return {
    memo: function(chiave, fn) {
      if (!memo[chiave]) memo[chiave] = Promise.resolve().then(fn).catch(function(e) { console.warn('Cosa tocca a me (' + chiave + '):', e); return null; });
      return memo[chiave];
    }
  };
}

// Fonti di un altro ruolo contate dal titolare: [{ f, r, sezione }] solo
// quelle con qualcosa (sezione 'ora' | 'ritardo' | 'settimana' come il
// riquadro di quel ruolo). Solo per il titolare reale: «come» un altro null.
async function leggiFontiToccaAMePerRuolo(ruolo, giro) {
  if (ROLE !== 'titolare' || (typeof ENTRA_COME !== 'undefined' && ENTRA_COME)) return null;
  const ids = FONTI_CRUSCOTTO_RUOLO[ruolo] || [];
  const fonti = ids.map(function(id) { return FONTI_TOCCA_A_ME.find(function(f) { return f.id === id && f.ruoli.includes(ruolo); }); })
    .filter(Boolean);
  const g = giro || nuovoGiroToccaAMe();
  const esiti = {};
  await eseguiConLimiteTAM(fonti.map(function(f) {
    return async function() {
      try { esiti[f.id] = normalizzaToccaAMe(await g.memo('fonte:' + f.id, function() { return f.conta(g); })); } catch (e) { esiti[f.id] = null; }
    };
  }), FONTI_TOCCA_A_ME_INSIEME);
  return fonti.filter(function(f) { const r = esiti[f.id]; return r && f.tipo !== 'info' && Number(r.n) > 0; })
    .map(function(f) { return { f: f, r: esiti[f.id], sezione: sezioneFonteTAM(f, esiti[f.id]) }; });
}

// "Apri" di una fonte fuori dalla dashboard: funzione o pagina come il
// riquadro; un box della dashboard si apre andando sulla dashboard e
// aspettando che il box si riempia.
async function vaiFonteToccaAMeDaPagina(f, r) {
  const vai = (r && r.vai) || f.vai;
  if (typeof vai === 'function') { vai(); return; }
  if (!vai) return;
  const nomeBox = typeof vai.box === 'function' ? vai.box() : vai.box;
  if (nomeBox && canAccessPage('dashboard')) {
    gotoPage('dashboard');
    for (let t = 0; t < 40; t++) {
      const el = ge(nomeBox);
      if (boxVisibileConContenuto(el)) { evidenziaBoxTAM(el); return; }
      await new Promise(function(ok) { setTimeout(ok, 250); });
    }
  }
  if (vai.pagina && canAccessPage(vai.pagina)) { gotoPage(vai.pagina); return; }
  toast('Apri la sezione dal menu', 'ok');
}

// ── Aggancio alle dashboard ─────────────────────────────────────────
// Parte insieme alla dashboard (non la aspetta).
function avviaToccaAMe() {
  clearTimeout(timerAggiornaToccaAMe);
  caricaToccaAMe().catch(function(e) { console.warn('Cosa tocca a me:', e); });
}

// Chiamate da loadDash (js/03) e loadDashRappresentante (js/13).
function iniziaDashboardToccaAMe(conToccaAMe) {
  dashboardInCaricamento++;
  if (conToccaAMe) avviaToccaAMe();
}

function finisciDashboardToccaAMe() {
  dashboardInCaricamento--;
}

// Dopo un'azione che ricarica un box riassunto, il riquadro si aggiorna
// da solo (una volta, poco dopo). Durante il caricamento della dashboard
// no: il riquadro è già partito.
function aggiornaToccaAMePiuTardi() {
  if (dashboardInCaricamento > 0) return;
  clearTimeout(timerAggiornaToccaAMe);
  timerAggiornaToccaAMe = setTimeout(function() {
    const box = ge(BOX_TOCCA_A_ME[ROLE] || '');
    if (box && box.offsetParent !== null) caricaToccaAMe().catch(function(e) { console.warn('Cosa tocca a me:', e); });
  }, 1200);
}

[
  'caricaCommesseToccaAMe', 'loadAnticipiDaFatturare', 'caricaAppuntamentiDaFissare',
  'caricaAuditPresidiDashboard', 'caricaContrattiInScadenzaDashboard', 'caricaLavoriExtraDashboard',
  'caricaRichiesteIntegrazioneDashboard', 'caricaMaterialiInRitardoDashboard',
  'caricaControlliDaRipianificareDashboard', 'caricaDocumentiInScadenzaDashboard',
  'caricaRibaSollecitiDashboard', 'caricaKpiIncassi', 'caricaInsolutiRappresentante',
  'caricaPromemoriaAnticipiRappresentante', 'loadRichiesteModifica', 'ctLoadListaDaPianificare',
  'loadDashCapoTecnico', 'caricaAssenzePersonaleDashboard'
].forEach(function(nome) {
  const originale = window[nome];
  if (typeof originale !== 'function') return;
  window[nome] = function() {
    const r = originale.apply(this, arguments);
    aggiornaToccaAMePiuTardi();
    return r;
  };
});

// Tornando alla Dashboard dal menu i numeri si rileggono.
const gotoPagePrimaToccaAMe = gotoPage;
gotoPage = function(id) {
  const r = gotoPagePrimaToccaAMe.apply(this, arguments);
  if (id === 'dashboard' && ROLE !== 'rappresentante' && dashboardInCaricamento === 0) {
    const pg = ge('pg-dashboard');
    if (pg && pg.classList.contains('on')) aggiornaToccaAMePiuTardi();
  }
  return r;
};

// =====================================================================
// FONTI (in ordine di importanza dentro ogni ruolo)
// =====================================================================

// ── Lettura condivisa: commesse aperte (stato e sede) ───────────────
function commesseAperteTAM(giro) {
  return giro.memo('commesse-aperte', async function() {
    if (!funzioneEsiste('verificaCommesseDisponibili') || !(await verificaCommesseDisponibili())) return null;
    const { data, error } = await filtroMieCapoTAM(db.from('commesse').select('id, stato, sede_id').not('stato', 'in', '(chiusa,annullata)'), 'commessa').limit(2000);
    if (error) { console.warn('Cosa tocca a me (commesse):', error.message); return null; }
    return data || [];
  });
}

// Commesse ferme in uno stato il cui passo successivo è del ruolo (sql/28).
async function contaCommesseInStatoTAM(giro, stato) {
  if (!funzioneEsiste('verificaStatiCommessaDisponibili') || !(await verificaStatiCommessaDisponibili())) return null;
  const elenco = await commesseAperteTAM(giro);
  if (!elenco) return null;
  const mie = elenco.filter(function(c) { return c.stato === stato; });
  return {
    n: mie.length,
    vai: mie.length === 1 && canAccessPage('commessa-detail') ? function() { openCommessaDetail(mie[0].id); } : null
  };
}

function boxCommesseTAM() {
  return (typeof BOX_COMMESSE_TOCCA_A_ME !== 'undefined' && BOX_COMMESSE_TOCCA_A_ME[ROLE]) || '';
}

// ── Titolare ────────────────────────────────────────────────────────
registraFonteToccaAMe({
  id: 'preventivi-da-controllare', ruoli: ['titolare'], icona: '🧾',
  titolo: 'Preventivi di Acquisti da controllare', livello: 'urgente',
  vai: { box: 'tit-avviso-preventivi', pagina: 'preventivi-titolare' },
  conta: function() {
    return numeroTAM(contaTAM('preventivi').not('inviato_a_titolare_il', 'is', null)
      .is('letto_titolare_il', null).not('preventivo_cliente_pdf_path', 'is', null)
      // sql/355 (decisione di Erika del 18/12): il PDF importato al titolare solo come avviso
      .or('pdf_esterno_titolare_path.is.null,pdf_esterno_titolare_path.not.like.*/pdf-esterno/*'), 'preventivi da controllare');
  }
});

registraFonteToccaAMe({
  id: 'lead-sito', ruoli: ['titolare'], icona: '📥',
  titolo: 'Nuove lead dal sito',
  vai: { box: 'tit-avviso-lead-sito', pagina: 'trattative' },
  conta: function() {
    return numeroTAM(contaTAM('lead_sito').in('stato_commerciale', ['da_qualificare', 'contattato'])
      .is('letto_titolare_il', null), 'lead dal sito');
  }
});

// ── Costi del catalogo (F16.4, js/135, sql/95) ─────────────────────
// Acquisti (commerciale) e titolare. Senza sql/95 le due righe non ci sono
// (contaCostiCambiatiTAM e contaPreventiviDaRivalidareTAM danno null).
registraFonteToccaAMe({
  id: 'costi-cambiati', ruoli: ['commerciale', 'titolare'], icona: '📈',
  titolo: 'Costi dei prodotti cambiati oltre la soglia',
  vai: function() { if (funzioneEsiste('apriCostiCambiati')) apriCostiCambiati(); },
  conta: function(giro) {
    return funzioneEsiste('contaCostiCambiatiTAM') ? contaCostiCambiatiTAM(giro) : null;
  }
});

registraFonteToccaAMe({
  id: 'preventivi-da-rivalidare', ruoli: ['commerciale', 'titolare'], icona: '🔁',
  titolo: 'Preventivi inviati da rivalidare (costo salito)', livello: 'urgente',
  vai: function() { if (funzioneEsiste('apriCostiCambiati')) apriCostiCambiati(); },
  conta: function(giro) {
    return funzioneEsiste('contaPreventiviDaRivalidareTAM') ? contaPreventiviDaRivalidareTAM(giro) : null;
  }
});

// ── Anticipi (passo 6) ──────────────────────────────────────────────
async function contaAnticipiTAM() {
  if (!funzioneEsiste('verificaAnticipoPreventivoDisponibile') || !(await verificaAnticipoPreventivoDisponibile())) return null;
  // Il rappresentante conta solo i suoi (policy preventivi_lettura, sql/10).
  return numeroTAM(filtroMieCapoTAM(contaTAM('preventivi').eq('stato', 'in_attesa_anticipo'), 'preventivo'), 'anticipi');
}

// F23.1: quante fatture d'anticipo sono ancora da emettere e quante oltre
// la regola fattura_anticipo_entro_gg (1 giorno lavorativo dall'accettazione).
// Emessa = numero registrato a mano (sql/25) o fattura d'anticipo emessa dal
// gestionale (js/44). Se la lettura non riesce resta il solo conteggio.
async function contaAnticipiSegreteriaTAM() {
  const n = await contaAnticipiTAM();
  if (n === null || !n) return n;
  try {
    const conNumero = funzioneEsiste('verificaFatturaAnticipoDisponibile') && (await verificaFatturaAnticipoDisponibile());
    const { data, error } = await db.from('preventivi').select('id, esito_registrato_il' + (conNumero ? ', anticipo_fattura_numero' : ''))
      .eq('stato', 'in_attesa_anticipo').limit(2000);
    if (error) return n;
    let righe = (data || []).filter(function(p) { return !p.anticipo_fattura_numero; });
    if (righe.length && funzioneEsiste('verificaFattureEmissione') && (await verificaFattureEmissione())) {
      const { data: ff, error: ef } = await db.from('fatture').select('preventivo_id').eq('origine', 'anticipo').eq('tipo_documento', 'fattura')
        .eq('stato', 'emessa').is('eliminato_il', null).in('preventivo_id', righe.map(function(p) { return p.id; }));
      if (!ef) { const emesse = new Set((ff || []).map(function(f) { return f.preventivo_id; })); righe = righe.filter(function(p) { return !emesse.has(p.id); }); }
    }
    if (!righe.length) return { n: n, nota: 'fatture d\'anticipo emesse: verifica gli accrediti' };
    let entro = 1;
    try { const x = funzioneEsiste('leggiRegola') ? await leggiRegola('fattura_anticipo_entro_gg') : null; if (x !== null && x !== undefined && isFinite(x)) entro = Number(x); } catch (e) { entro = 1; }
    const oggi = dataLocaleISO();
    const oltre = righe.filter(function(p) {
      if (!p.esito_registrato_il || !funzioneEsiste('giorniLavorativiTra')) return false;
      const gg = giorniLavorativiTra(dataLocaleISO(new Date(p.esito_registrato_il)), oggi);
      return gg !== null && gg > entro;
    }).length;
    const gl = entro === 1 ? '1 giorno lavorativo' : String(entro).replace('.', ',') + ' giorni lavorativi';
    return { n: n, nota: righe.length + (righe.length === 1 ? ' fattura d\'anticipo da emettere' : ' fatture d\'anticipo da emettere') + ' entro ' + gl +
      (oltre ? ' · ' + oltre + ' in ritardo' : '') };
  } catch (e) { console.warn('Cosa tocca a me (fatture d\'anticipo):', e.message || e); return n; }
}

registraFonteToccaAMe({
  id: 'anticipi-segreteria', ruoli: ['segreteria'], icona: '💶',
  titolo: 'Anticipi da fatturare o da verificare l\'accredito', livello: 'urgente',
  vai: { box: 'seg-anticipi-sezione' },
  conta: contaAnticipiSegreteriaTAM
});

registraFonteToccaAMe({
  id: 'anticipi-titolare', ruoli: ['titolare'], icona: '💶',
  titolo: 'Anticipi non ancora accreditati',
  vai: { pagina: 'preventivi-titolare' },
  conta: contaAnticipiTAM
});

// ── Rappresentante ("Commerciale" del flusso) ───────────────────────
registraFonteToccaAMe({
  id: 'preventivi-da-approvare', ruoli: ['rappresentante'], icona: '🧾',
  titolo: 'Preventivi da far approvare al cliente', livello: 'urgente',
  vai: { pagina: 'preventivi-rapp' },
  conta: function() {
    return numeroTAM(contaTAM('preventivi', 'id, clienti!inner(rappresentante_id)')
      .eq('stato', 'inviato_a_rappresentante').eq('clienti.rappresentante_id', ME.id)
      // come la pagina I miei preventivi (js/13): solo quelli con il PDF per il cliente
      .or('preventivo_cliente_pdf_path.not.is.null,pdf_esterno_titolare_path.not.is.null'), 'preventivi da far approvare');
  }
});

// F18.3 (sql/132, js/105): richiami a 7 e 15 giorni o alla data scelta
registraFonteToccaAMe({
  id: 'preventivi-da-richiamare', ruoli: ['rappresentante'], icona: '📞',
  titolo: 'Preventivi da richiamare: senti il cliente e registra il richiamo',
  vai: { pagina: 'preventivi-rapp' },
  conta: async function() {
    if (!funzioneEsiste('preventiviDaRichiamare')) return null;
    try { const righe = await preventiviDaRichiamare(); return righe === null ? null : { n: righe.length }; }
    catch (e) { console.warn('Cosa tocca a me (richiami):', e.message || e); return null; }
  }
});

registraFonteToccaAMe({
  id: 'condizioni-diverse', ruoli: ['titolare'], icona: '🤝',
  titolo: 'Preventivi accettati con condizioni diverse: dai l\'OK',
  vai: function() { apriCondizioniDiverseTitolare(); },
  conta: async function() {
    if (!funzioneEsiste('condizioniDiverseDaVedere')) return null;
    try { const righe = await condizioniDiverseDaVedere(); return righe === null ? null : { n: righe.length }; }
    catch (e) { console.warn('Cosa tocca a me (condizioni diverse):', e.message || e); return null; }
  }
});

// F18.1 "solo avviso" (18/11): validità entro 5 giorni o già passata
// (scadenzaPreventivo di js/18); lo stato non cambia, l'esito si dà come oggi.
registraFonteToccaAMe({
  id: 'preventivi-in-scadenza', ruoli: ['rappresentante'], icona: '⏰',
  titolo: 'Preventivi in scadenza o scaduti: chiedi l\'esito al cliente',
  vai: { pagina: 'preventivi-rapp' },
  conta: async function() {
    const limite = aggiungiGiorniISO(dataLocaleISO(), GIORNI_AVVISO_SCADENZA_PREVENTIVO);
    const { data, error } = await db.from('preventivi')
      .select('id, stato, data_scadenza, sostituito_da, clienti!inner(rappresentante_id)')
      .eq('stato', 'inviato_a_rappresentante').eq('clienti.rappresentante_id', ME.id)
      // come la pagina I miei preventivi (js/13): solo quelli con il PDF per il cliente
      .or('preventivo_cliente_pdf_path.not.is.null,pdf_esterno_titolare_path.not.is.null')
      .not('data_scadenza', 'is', null).lte('data_scadenza', limite).limit(2000);
    if (error) { console.warn('Cosa tocca a me (preventivi in scadenza):', error.message); return null; }
    const righe = (data || []).map(scadenzaPreventivo).filter(Boolean);
    const scaduti = righe.filter(function(r) { return r.codice === 'scaduto'; }).length;
    return { n: righe.length, nota: scaduti ? scaduti + (scaduti === 1 ? ' già scaduto' : ' già scaduti') : '', livello: scaduti ? 'urgente' : '' };
  }
});

registraFonteToccaAMe({
  id: 'anticipi-rappresentante', ruoli: ['rappresentante'], icona: '⏳',
  titolo: 'Anticipi da ricordare al cliente',
  vai: { box: 'rap-promemoria-anticipi', pagina: 'preventivi-rapp' },
  conta: contaAnticipiTAM
});

registraFonteToccaAMe({
  // F17.14 (sql/227): ordina Acquisti; il rappresentante segna ancora "Materiali ordinati"
  id: 'commesse-da-ordinare', ruoli: ['rappresentante', 'commerciale'], icona: '🛒',
  titolo: 'Commesse da ordinare (passo 7)',
  vai: { box: boxCommesseTAM, pagina: 'commesse' },
  conta: function(giro) { return contaCommesseInStatoTAM(giro, 'approvata'); }
});

registraFonteToccaAMe({
  id: 'lead-assegnate', ruoli: ['rappresentante'], icona: '🎯',
  titolo: 'Nuove lead da contattare',
  vai: { box: 'rap-lead-assegnate', pagina: 'trattative' },
  conta: function() {
    return numeroTAM(contaTAM('pipeline_crm').eq('rappresentante_id', ME.id).eq('fonte_lead', 'sito_web')
      .eq('fase', 'primo_contatto').is('letto_rappresentante_il', null), 'lead assegnate');
  }
});

// F15.18: promemoria e avviso al titolare delle integrazioni. Li scrive il
// motore delle scadenze (sql/64, riga "Integrazione chiesta al venditore":
// promemoria al rappresentante dopo integrazione_venditore_gg, 2 giorni
// lavorativi; risalita al titolare dopo integrazione_avviso_titolare_gg,
// 7 giorni lavorativi con sql/88). Qui si leggono le scadenze aperte già
// superate dei progetti ANCORA da integrare (una scadenza si chiude al
// controllo orario: un progetto appena rimandato non conta più). Senza
// sql/64 o con un errore: null, la riga resta come prima.
async function integrazioniOltreTAM(colonna, destinatarioId) {
  let q = db.from('scadenze').select('oggetto_id')
    .eq('regola_codice', 'integrazione_venditore').eq('stato', 'aperta').eq('prova', false)
    .lt(colonna, new Date().toISOString()).limit(1000);
  if (destinatarioId) q = q.eq('destinatario_id', destinatarioId);
  const { data, error } = await q;
  if (error || !Array.isArray(data)) return null;
  const ids = [...new Set(data.map(function(r) { return r.oggetto_id; }).filter(Boolean))];
  if (!ids.length) return { n: 0, ids: [] };
  const { data: prog, error: e2 } = await db.from('progetti_tecnici').select('id').eq('stato', 'da_integrare').in('id', ids);
  if (e2 || !Array.isArray(prog)) return null;
  return { n: prog.length, ids: prog.map(function(p) { return p.id; }) };
}

// "2 giorni lavorativi" dal valore e dall'unità delle Regole (sql/62).
function tempoRegolaTAM(chiave) {
  const v = typeof leggiRegolaSubito === 'function' ? leggiRegolaSubito(chiave) : null;
  if (v === null || v === undefined) return '';
  const riga = typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe[chiave];
  const pred = typeof regolaPredefinita === 'function' ? regolaPredefinita(chiave) : null;
  const unita = (riga && riga.unita) || (pred && pred.unita) || '';
  const nomi = { giorni_lav: v === 1 ? 'giorno lavorativo' : 'giorni lavorativi', giorni: v === 1 ? 'giorno' : 'giorni',
                 ore: v === 1 ? 'ora' : 'ore', ore_lav: v === 1 ? 'ora lavorativa' : 'ore lavorative' };
  return String(v).replace('.', ',') + ' ' + (nomi[unita] || (typeof UNITA_REGOLE !== 'undefined' && UNITA_REGOLE[unita]) || unita);
}

registraFonteToccaAMe({
  id: 'progetti-da-integrare', ruoli: ['rappresentante'], icona: '🔧',
  titolo: 'Progetti da integrare',
  vai: { box: 'rap-progetti-da-integrare', pagina: 'progetti' },
  conta: async function() {
    const n = await numeroTAM(contaTAM('progetti_tecnici').eq('stato', 'da_integrare').eq('rappresentante_id', ME.id), 'progetti da integrare');
    if (!n) return n;
    // F15.18: quelli oltre il tempo per rispondere (promemoria del motore)
    let oltre = null;
    try { oltre = await integrazioniOltreTAM('scade_il', ME.id); } catch (e) { oltre = null; }
    if (!oltre || !oltre.n) return n;
    const tempo = tempoRegolaTAM('integrazione_venditore_gg');
    return {
      n: n,
      nota: 'di cui ' + oltre.n + ' da più di ' + (tempo || 'il tempo previsto') + ': rimandali al più presto',
      livello: 'urgente'
    };
  }
});

// F15.18: avviso al titolare, integrazioni ferme dal rappresentante oltre
// la risalita (7 giorni lavorativi con sql/88). Con un solo progetto apre
// la sua scheda, altrimenti la pagina Progetti (gruppo "Da integrare").
registraFonteToccaAMe({
  id: 'integrazioni-ferme-titolare', ruoli: ['titolare'], icona: '⏰',
  titolo: 'Integrazioni ferme dal rappresentante', livello: 'urgente',
  vai: { pagina: 'progetti' },
  conta: async function() {
    const oltre = await integrazioniOltreTAM('risale_il', null);
    if (!oltre) return null;
    if (!oltre.n) return 0;
    const tempo = tempoRegolaTAM('integrazione_avviso_titolare_gg');
    const r = { n: oltre.n, nota: 'progetti da integrare da più di ' + (tempo || 'il tempo previsto') + ': senti il rappresentante' };
    if (oltre.n === 1 && funzioneEsiste('openProgettoDetail')) {
      const id = oltre.ids[0];
      r.vai = function() { openProgettoDetail(id); };
    }
    return r;
  }
});

// ── Commesse: sede del cantiere da indicare (segreteria, rappresentante) ──
registraFonteToccaAMe({
  id: 'sede-cantiere', ruoli: ['segreteria', 'rappresentante'], icona: '📍',
  titolo: 'Commesse senza la sede del cantiere',
  vai: { pagina: 'commesse' },
  conta: async function(giro) {
    const elenco = await commesseAperteTAM(giro);
    if (!elenco) return null;
    const senza = elenco.filter(function(c) { return !c.sede_id; });
    return {
      n: senza.length,
      vai: senza.length === 1 && canAccessPage('commessa-detail') ? function() { openCommessaDetail(senza[0].id); } : null
    };
  }
});

// ── Segreteria: passi 10 e 12 della commessa ────────────────────────
registraFonteToccaAMe({
  id: 'faldoni', ruoli: ['segreteria'], icona: '🗂',
  titolo: 'Faldoni da preparare (commesse in preparazione, passo 10)',
  vai: { box: boxCommesseTAM, pagina: 'commesse' },
  conta: function(giro) { return contaCommesseInStatoTAM(giro, 'in_preparazione'); }
});

registraFonteToccaAMe({
  id: 'commesse-da-chiudere', ruoli: ['segreteria'], icona: '🏁',
  titolo: 'Commesse da chiudere (fine lavori, passo 12)', livello: 'urgente',
  vai: { box: boxCommesseTAM, pagina: 'commesse' },
  conta: function(giro) { return contaCommesseInStatoTAM(giro, 'fine_lavori'); }
});

// ── Appuntamenti con i clienti (js/41, sql/43) ──────────────────────
registraFonteToccaAMe({
  id: 'appuntamenti', ruoli: ['segreteria', 'titolare'], icona: '📞',
  titolo: 'Appuntamenti da fissare con i clienti',
  vai: { box: function() { return (typeof BOX_APPUNTAMENTI !== 'undefined' && BOX_APPUNTAMENTI[ROLE]) || ''; } },
  conta: async function() {
    if (!funzioneEsiste('verificaAppuntamentiDisponibile') || !(await verificaAppuntamentiDisponibile())) return null;
    return numeroTAM(contaTAM('ordini_lavoro').is('eliminato_il', null).eq('appuntamento_richiesto', true)
      .eq('appuntamento_fissato', false).in('stato', ['da_pianificare', 'pianificato'])
      .not('data_pianificata', 'is', null), 'appuntamenti');
  }
});

// ── Capo tecnico (Responsabile Service): interventi ─────────────────
registraFonteToccaAMe({
  id: 'da-pianificare', ruoli: ['capo_tecnico'], icona: '📋',
  titolo: 'Interventi da pianificare',
  vai: { box: 'ct-list-content' },
  conta: async function() {
    const [tutti, rip] = await Promise.all([
      numeroTAM(contaTAM('ordini_lavoro').is('eliminato_il', null).eq('stato', 'da_pianificare'), 'da pianificare'),
      // F2.2: tornati in coda perché il tecnico non ha potuto completarli
      numeroTAM(contaTAM('ordini_lavoro', 'id, schede_lavoro!inner(id)').is('eliminato_il', null).eq('stato', 'da_pianificare')
        .eq('schede_lavoro.impossibilitato', true).is('schede_lavoro.eliminato_il', null), 'da riprogrammare')
    ]);
    if (tutti === null) return null;
    // F22.1: contatore per motivo degli ultimi 7 giorni (solo con sql/357)
    const sett = rip && funzioneEsiste('testoContatoreRiprogrammati') ? await testoContatoreRiprogrammati(7) : null;
    return { n: tutti, nota: rip ? 'di cui ' + rip + ' da riprogrammare (non completati dal tecnico)' + (sett ? ' · ultimi 7 giorni: ' + sett : '') : '', livello: rip ? 'urgente' : '' };
  }
});

// F22.1 — Titolare: interventi con il cliente assente all'appuntamento
// fissato dalla segreteria. La proposta la mette il database (sql/357), il
// titolare decide se addebitare l'uscita a vuoto (finestra di js/11).
registraFonteToccaAMe({
  id: 'uscite-vuoto-interventi', ruoli: ['titolare'], icona: '💶', priorita: 22,
  titolo: 'Interventi a vuoto (cliente assente all\'appuntamento): decidere l\'addebito',
  vai: function() { if (funzioneEsiste('apriUsciteAVuoto')) apriUsciteAVuoto(); },
  conta: async function() {
    if (!funzioneEsiste('verificaRiprogrammareDisponibile') || !(await verificaRiprogrammareDisponibile())) return null;
    return numeroTAM(contaTAM('schede_lavoro').eq('uscita_vuoto', 'da_decidere').is('eliminato_il', null), 'uscite a vuoto');
  }
});

// ── F14.14: tecnico assente (sql/69, js/05) ─────────────────────────
// Capo tecnico e titolare: gli interventi di OGGI ancora assegnati a un
// tecnico segnato assente, da riassegnare entro le 9:00. Segreteria: i
// clienti di quegli interventi da avvisare (senza quelli già segnati
// "✓ Avvisato"). Portano al box "Assenze" della dashboard. Senza sql/69
// (o senza il file -VINCOLO) le righe non ci sono. Nessun sostituto per
// ruolo (decisione di Toli D13).
registraFonteToccaAMe({
  id: 'assenze-da-riassegnare', ruoli: ['capo_tecnico', 'titolare'], icona: '🚫', priorita: 5,
  titolo: 'Interventi di oggi del tecnico assente', livello: 'urgente',
  vai: { box: function() { return ROLE === 'titolare' ? 'tit-assenze' : 'ct-assenze'; } },
  conta: async function() {
    if (!funzioneEsiste('contaInterventiTecniciAssentiOggi')) return null;
    const n = await contaInterventiTecniciAssentiOggi(false);
    if (n === null) return null;
    return { n: n, nota: n ? 'da riassegnare entro le 9:00' : '' };
  }
});

registraFonteToccaAMe({
  id: 'assenze-clienti-da-avvisare', ruoli: ['segreteria'], icona: '📞', priorita: 5,
  titolo: 'Clienti da avvisare: tecnico assente oggi', livello: 'urgente',
  vai: { box: 'seg-assenze' },
  conta: async function() {
    if (!funzioneEsiste('contaInterventiTecniciAssentiOggi')) return null;
    return await contaInterventiTecniciAssentiOggi(true);
  }
});

registraFonteToccaAMe({
  id: 'in-ritardo', ruoli: ['capo_tecnico', 'titolare'], icona: '⏰',
  titolo: 'Interventi in ritardo', livello: 'urgente',
  // titolare: il box "Interventi in ritardo" della sua dashboard; capo
  // tecnico: la sua dashboard non ha un elenco dei ritardi, si apre la
  // pagina Interventi (non ha un filtro "in ritardo")
  vai: function() {
    const el = ROLE === 'titolare' ? ge('tit-ritardo-lista') : null;
    if (boxVisibileConContenuto(el)) evidenziaBoxTAM(el);
    else gotoPage('interventi');
  },
  // stessa regola del KPI "In ritardo" delle dashboard (js/03)
  conta: function() {
    return numeroTAM(contaTAM('ordini_lavoro').is('eliminato_il', null).not('in_ritardo_il', 'is', null), 'in ritardo');
  }
});

registraFonteToccaAMe({
  id: 'richieste-modifica', ruoli: ['capo_tecnico'], icona: '✏️',
  titolo: 'Richieste di modifica dai tecnici',
  vai: { box: 'ct-richieste-modifica' },
  conta: function() {
    return numeroTAM(contaTAM('richieste_modifica_odl').eq('stato', 'in_attesa'), 'richieste modifica');
  }
});

// ── Capo tecnico (Capo Operativo): commesse, passi 8 e 11 ───────────
registraFonteToccaAMe({
  id: 'commesse-da-esaminare', ruoli: ['capo_tecnico'], icona: '📁',
  titolo: 'Commesse da esaminare: documenti, consumabili e noli (passo 8)',
  vai: { box: boxCommesseTAM, pagina: 'commesse' },
  conta: function(giro) { return contaCommesseInStatoTAM(giro, 'materiali_ordinati'); }
});

registraFonteToccaAMe({
  id: 'cantieri-da-avviare', ruoli: ['capo_tecnico'], icona: '🚧',
  titolo: 'Cantieri pronti da avviare',
  vai: { box: boxCommesseTAM, pagina: 'commesse' },
  conta: function(giro) { return contaCommesseInStatoTAM(giro, 'pronta'); }
});

registraFonteToccaAMe({
  id: 'cantieri-in-corso', ruoli: ['capo_tecnico'], icona: '🏗️',
  titolo: 'Cantieri in corso',
  vai: { box: boxCommesseTAM, pagina: 'commesse' },
  conta: function(giro) { return contaCommesseInStatoTAM(giro, 'in_corso'); }
});

// Giornale di cantiere (js/35, sql/37): giorni di cantiere degli ultimi 7
// giorni (squadra di js/33, sql/35) senza giornale. Oggi non conta.
registraFonteToccaAMe({
  id: 'giornale', ruoli: ['capo_tecnico'], icona: '📓',
  titolo: 'Giornale di cantiere da compilare',
  vai: { pagina: 'commesse' },
  conta: async function() {
    if (!funzioneEsiste('verificaGiornaleDisponibile') || !funzioneEsiste('verificaSquadraDisponibile')) return null;
    const [g, s] = await Promise.all([verificaGiornaleDisponibile(), verificaSquadraDisponibile()]);
    if (!g || !s) return null;
    const oggi = dataLocaleISO();
    const dal = giorniDopoTAM(oggi, -7);
    const [rs, rg] = await Promise.all([
      soloCommesseAperte(db.from('commesse_squadra_giorni').select('commessa_id, data, commesse!inner(stato)')
        .gte('data', dal).lt('data', oggi)).limit(1000),
      db.from('commesse_giornale').select('commessa_id, giorno').gte('giorno', dal).lt('giorno', oggi).limit(1000)
    ]);
    if (rs.error || rg.error) { console.warn('Cosa tocca a me (giornale):', (rs.error || rg.error).message); return null; }
    const fatti = {};
    (rg.data || []).forEach(function(x) { fatti[x.commessa_id + '|' + x.giorno] = true; });
    const mancanti = (rs.data || []).filter(function(x) { return !fatti[x.commessa_id + '|' + x.data]; });
    const commesse = Array.from(new Set(mancanti.map(function(x) { return x.commessa_id; })));
    return {
      n: mancanti.length,
      nota: mancanti.length ? 'giorni di cantiere degli ultimi 7 giorni' + (commesse.length > 1 ? ', ' + commesse.length + ' commesse' : '') : '',
      vai: commesse.length === 1 ? function() { openCommessaDetail(commesse[0]); } : null
    };
  }
});

// Materiali (js/29): ordini ai fornitori (sql/30) e consumabili/noli (sql/31)
async function contaMaterialiTAM(dal, al, soloOrdini) {
  const [ordiniAttivi, richiesteAttive] = await Promise.all([
    funzioneEsiste('verificaOrdiniFornitoriDisponibili') ? verificaOrdiniFornitoriDisponibili() : false,
    !soloOrdini && funzioneEsiste('verificaRichiesteIntegrazioneDisponibili') ? verificaRichiesteIntegrazioneDisponibili() : false
  ]);
  if (!ordiniAttivi && !richiesteAttive) return null;
  function periodo(q) {
    if (dal) q = q.gte('arrivo_previsto', dal);
    return al ? q.lte('arrivo_previsto', al) : q;
  }
  const [o, r] = await Promise.all([
    ordiniAttivi
      ? numeroTAM(filtroMieCapoTAM(periodo(soloCommesseAperte(contaTAM('ordini_fornitori', 'id, commesse!inner(stato, cliente_id)')
        .in('stato', ['ordinato', 'confermato']))), 'commessa_collegata'), 'ordini')
      : 0,
    richiesteAttive
      ? numeroTAM(filtroMieCapoTAM(periodo(soloCommesseAperte(contaTAM('commesse_richieste_integrazione', 'id, commesse!inner(stato, cliente_id)')
        .eq('stato', 'evasa'))), 'commessa_collegata'), 'consumabili e noli')
      : 0
  ]);
  if (o === null && r === null) return null;
  return { n: (o || 0) + (r || 0), ordini: o || 0, richieste: r || 0 };
}

registraFonteToccaAMe({
  id: 'materiali-ritardo', ruoli: ['capo_tecnico', 'rappresentante', 'titolare'], icona: '⚠️',
  titolo: 'Materiali in ritardo', livello: 'urgente',
  vai: { box: function() { return (typeof BOX_MATERIALI_RITARDO !== 'undefined' && BOX_MATERIALI_RITARDO[ROLE]) || ''; }, pagina: 'commesse' },
  conta: async function() {
    const oggi = dataLocaleISO();
    const r = await contaMaterialiTAM(null, giorniDopoTAM(oggi, -1), false);
    if (!r) return null;
    return { n: r.n, nota: r.n && r.ordini && r.richieste ? r.ordini + ' ordini, ' + r.richieste + ' consumabili e noli' : '' };
  }
});

// F18.18 (sql/145, js/110): documenti dei fornitori e omologazioni diverse
registraFonteToccaAMe({
  id: 'documenti-fornitori', ruoli: ['commerciale'], icona: '📑',
  titolo: 'Documenti dei fornitori da sollecitare (DoP mancanti da 2 giorni lavorativi)',
  vai: function() { apriDocumentiDaSollecitare(); },
  conta: async function() {
    if (!funzioneEsiste('ordiniDocumentiDaSollecitare')) return null;
    try { const r = await ordiniDocumentiDaSollecitare(); return r === null ? null : { n: r.length }; }
    catch (e) { console.warn('Cosa tocca a me (documenti fornitori):', e.message || e); return null; }
  }
});

registraFonteToccaAMe({
  id: 'omologazioni-diverse', ruoli: ['commerciale', 'titolare'], icona: '⚠️', livello: 'urgente',
  titolo: 'Omologazioni o classi diverse all\'arrivo: da vedere',
  vai: function() { apriOmologazioniDaVedere(); },
  conta: async function() {
    if (!funzioneEsiste('omologazioniDaVedere')) return null;
    try { const r = await omologazioniDaVedere(); return r === null ? null : { n: r.length }; }
    catch (e) { console.warn('Cosa tocca a me (omologazioni):', e.message || e); return null; }
  }
});

// F18.20 (D5): commesse Pronte con materiali in ritardo (js/107)
registraFonteToccaAMe({
  id: 'pronte-ritardo', ruoli: ['capo_tecnico', 'titolare'], icona: '↩️', livello: 'urgente',
  titolo: 'Commesse pronte con materiali in ritardo: proposta di riportarle a Presa in carico',
  vai: function() { apriCommessePronteConRitardo(); },
  conta: async function() {
    if (!funzioneEsiste('commessePronteConRitardo')) return null;
    try { return { n: (await commessePronteConRitardo()).length }; }
    catch (e) { console.warn('Cosa tocca a me (pronte in ritardo):', e.message || e); return null; }
  }
});

registraFonteToccaAMe({
  id: 'materiali-in-arrivo', ruoli: ['capo_tecnico'], icona: '🚚',
  titolo: 'Materiali in arrivo nei prossimi 7 giorni',
  vai: { box: 'ct-richieste-integrazione', pagina: 'commesse' },
  conta: async function() {
    const oggi = dataLocaleISO();
    const r = await contaMaterialiTAM(oggi, giorniDopoTAM(oggi, 7), false);
    if (!r) return null;
    return { n: r.n, nota: r.n && r.ordini && r.richieste ? r.ordini + ' ordini, ' + r.richieste + ' consumabili e noli' : '' };
  }
});

// ── Lavori extra (js/36, sql/38): come i box delle dashboard ────────
registraFonteToccaAMe({
  id: 'lavori-extra', ruoli: ['commerciale', 'rappresentante', 'capo_tecnico'], icona: '➕',
  titolo: 'Lavori extra',
  vai: { box: function() { return (typeof BOX_LAVORI_EXTRA_DASHBOARD !== 'undefined' && BOX_LAVORI_EXTRA_DASHBOARD[ROLE]) || ''; }, pagina: 'commesse' },
  conta: async function() {
    if (!funzioneEsiste('verificaLavoriExtraDisponibili') || !(await verificaLavoriExtraDisponibili())) return null;
    const stati = ROLE === 'capo_tecnico' ? ['richiesto', 'in_preventivo', 'accettato'] : ['richiesto', 'in_preventivo'];
    const { data, error } = await filtroMieCapoTAM(soloCommesseAperte(db.from('commesse_lavori_extra').select('id, stato, commesse!inner(stato, cliente_id)')
      .in('stato', stati)), 'commessa_collegata').limit(1000);
    if (error) { console.warn('Cosa tocca a me (lavori extra):', error.message); return null; }
    let lavori = data || [];
    // Capo tecnico: gli accettati solo finché il cantiere è aperto (come il box)
    if (ROLE === 'capo_tecnico') lavori = lavori.filter(function(r) { return r.stato !== 'accettato' || r.commesse.stato !== 'fine_lavori'; });
    const daEseguire = lavori.filter(function(r) { return r.stato === 'accettato'; }).length;
    const testi = {
      commerciale: 'da preparare il preventivo integrativo',
      rappresentante: 'preventivo integrativo da far approvare',
      capo_tecnico: daEseguire ? daEseguire + ' accettati da eseguire, gli altri non si eseguono ancora' : 'in attesa del preventivo integrativo: non eseguire'
    };
    return { n: lavori.length, nota: lavori.length ? testi[ROLE] : '' };
  }
});

// ── Audit dei presidi (js/40, sql/41) ───────────────────────────────
registraFonteToccaAMe({
  id: 'audit-presidi', ruoli: ['titolare', 'capo_tecnico', 'rappresentante'], icona: '🔎',
  titolo: 'Audit presidi: differenze con il contratto',
  vai: { box: function() { return (typeof BOX_AUDIT_PRESIDI !== 'undefined' && BOX_AUDIT_PRESIDI[ROLE]) || ''; } },
  conta: async function() {
    if (!funzioneEsiste('verificaAuditPresidiDisponibile') || !(await verificaAuditPresidiDisponibile())) return null;
    const { data, error } = await db.rpc('audit_presidi_da_esaminare');
    if (error) { console.warn('Cosa tocca a me (audit):', error.message); return null; }
    return Array.isArray(data) ? data.length : 0;
  }
});

// ── Contratti di manutenzione in scadenza (js/39, sql/40) ───────────
registraFonteToccaAMe({
  id: 'contratti-scadenza', ruoli: ['rappresentante', 'titolare'], icona: '📄',
  titolo: 'Contratti di manutenzione da rinnovare',
  vai: { box: function() { return (typeof BOX_CONTRATTI_SCADENZA !== 'undefined' && BOX_CONTRATTI_SCADENZA[ROLE]) || ''; } },
  conta: async function() {
    if (!funzioneEsiste('verificaContrattoRinnovoDisponibile') || !(await verificaContrattoRinnovoDisponibile())) return null;
    const preavviso = funzioneEsiste('giorniPreavvisoRinnovo') ? giorniPreavvisoRinnovo() : 60;
    let q = contaTAM('clienti_periodicita', 'id, clienti!inner(eliminato_il, rappresentante_id)')
      .eq('contratto_stato', 'attivo').not('data_fine_contratto', 'is', null)
      .lte('data_fine_contratto', giorniDopoTAM(dataLocaleISO(), preavviso)).is('clienti.eliminato_il', null);
    if (ROLE === 'rappresentante') q = q.eq('clienti.rappresentante_id', ME.id);
    const n = await numeroTAM(q, 'contratti');
    return n === null ? null : { n: n, nota: n ? 'scaduti o in scadenza entro ' + preavviso + ' giorni' : '' };
  }
});

// ── Capo tecnico: piano dei controlli periodici ─────────────────────
registraFonteToccaAMe({
  id: 'ripartenza', ruoli: ['capo_tecnico'], icona: '🔁',
  titolo: 'Controlli scaduti da ripianificare (clienti)', livello: 'urgente',
  vai: { box: 'ct-ripartenza' },
  conta: async function() {
    if (!funzioneEsiste('controlliDaRipianificare')) return null;
    const ris = await controlliDaRipianificare();
    if (!ris || ris.errore) return null;
    return ris.lista.length;
  }
});

registraFonteToccaAMe({
  id: 'periodici-mese', ruoli: ['capo_tecnico'], icona: '📅',
  titolo: 'Interventi periodici del mese da schedulare (clienti)',
  vai: { box: 'ct-cicli-mese', pagina: 'piano-mensile' },
  conta: async function() {
    const mese = dataLocaleISO().slice(0, 7);
    const { data, error } = await db.from('cicli_pianificati').select('cliente_id')
      .eq('mese_anno', mese).eq('stato', 'pianificato').is('odl_id', null).limit(5000);
    if (error) { console.warn('Cosa tocca a me (periodici):', error.message); return null; }
    return new Set((data || []).map(function(c) { return c.cliente_id; })).size;
  }
});

// ── Richieste dei clienti (ticket) ──────────────────────────────────
registraFonteToccaAMe({
  id: 'ticket', ruoli: ['capo_tecnico', 'segreteria'], icona: '🎫',
  titolo: 'Richieste dei clienti aperte',
  vai: { box: function() { return ROLE === 'segreteria' ? 'seg-ticket-lista' : 'ct-ticket-lista'; } },
  conta: function() {
    // come i box: segreteria solo "aperto" assegnati a lei; capo tecnico i non chiusi suoi
    let q = contaTAM('ticket_clienti').is('eliminato_il', null);
    q = ROLE === 'segreteria'
      ? q.eq('stato', 'aperto').eq('assegnato_a', 'segreteria')
      : q.neq('stato', 'chiuso').eq('assegnato_a', 'capo_tecnico');
    return numeroTAM(q, 'ticket');
  }
});

// F22.7 — Chiamate (guasti) urgenti o in scadenza ancora senza intervento
// (js/05: urgente = in giornata, alta = 1 giorno lavorativo, normale = 3).
// Anche le segnalazioni assegnate alla segreteria: il guasto lo pianifica il
// capo tecnico. Nessun SQL: legge le colonne che ci sono già.
registraFonteToccaAMe({
  id: 'chiamate-urgenti', ruoli: ['capo_tecnico'], icona: '🔴', priorita: 4,
  titolo: 'Chiamate urgenti o in scadenza da pianificare',
  vai: function() { if (funzioneEsiste('apriElencoChiamate')) apriElencoChiamate(); },
  conta: async function(giro) {
    if (!funzioneEsiste('leggiChiamateDaPianificare')) return null;
    const lista = await giro.memo('chiamate-urgenti', leggiChiamateDaPianificare);
    if (lista === null) return null;
    const oggi = dataLocaleISO();
    const tardi = lista.filter(function(t) { const e = scadenzaChiamata(t); return e && e < oggi; }).length;
    const urgenti = lista.filter(function(t) { return t.priorita === 'urgente'; }).length;
    return { n: lista.length, livello: (tardi || urgenti) ? 'urgente' : '',
             nota: [urgenti ? urgenti + ' urgenti (in giornata)' : '', tardi ? tardi + ' in ritardo' : ''].filter(Boolean).join(', ') || 'da fare oggi' };
  }
});

// F22.2 — Reclami (js/05, sql/358): arrivano al capo tecnico; prima risposta
// al cliente entro 2 giorni lavorativi, poi (senza risposta) al titolare.
registraFonteToccaAMe({
  id: 'reclami-senza-risposta', ruoli: ['capo_tecnico'], icona: '⚠️', priorita: 20,
  titolo: 'Reclami dei clienti senza prima risposta',
  vai: function() { if (funzioneEsiste('apriElencoReclami')) apriElencoReclami(''); },
  conta: async function() {
    if (!funzioneEsiste('verificaReclamiDisponibili') || !(await verificaReclamiDisponibili())) return null;
    const [tutti, tardi] = await Promise.all([
      numeroTAM(queryReclamiSenzaRisposta(contaTAM('ticket_clienti'), ''), 'reclami'),
      numeroTAM(queryReclamiSenzaRisposta(contaTAM('ticket_clienti'), 'ritardo').eq('assegnato_a', 'capo_tecnico'), 'reclami in ritardo')
    ]);
    if (tutti === null) return null;
    return { n: tutti, nota: tardi ? tardi + ' oltre i 2 giorni lavorativi: li vede anche il titolare' : 'rispondi al cliente entro 2 giorni lavorativi',
             livello: tardi ? 'urgente' : '' };
  }
});

registraFonteToccaAMe({
  id: 'reclami-in-ritardo', ruoli: ['titolare'], icona: '⏰', priorita: 20, livello: 'urgente',
  titolo: 'Reclami senza prima risposta da oltre 2 giorni lavorativi',
  vai: function() { if (funzioneEsiste('apriElencoReclami')) apriElencoReclami('ritardo'); },
  conta: async function() {
    if (!funzioneEsiste('verificaReclamiDisponibili') || !(await verificaReclamiDisponibili())) return null;
    return numeroTAM(queryReclamiSenzaRisposta(contaTAM('ticket_clienti'), 'ritardo'), 'reclami in ritardo');
  }
});

// F22.4 — Non conformità gravi (js/11, sql/360) senza la presa visione del
// responsabile dell'attività: il tecnico le sue, il rappresentante quelle dei
// suoi clienti (le regole del database), capo tecnico e titolare tutte. La
// segreteria dal giorno dopo (con l'avviso urgente del database).
registraFonteToccaAMe({
  id: 'nc-grave-senza-presa-visione', ruoli: ['capo_tecnico', 'rappresentante', 'tecnico', 'titolare'], icona: '🚨', priorita: 15,
  livello: 'urgente',
  titolo: 'Non conformità gravi senza presa visione del responsabile',
  vai: function() { if (funzioneEsiste('apriElencoNcGrave')) apriElencoNcGrave(); },
  conta: async function() {
    if (!funzioneEsiste('verificaNcGraveDisponibile') || !(await verificaNcGraveDisponibile())) return null;
    return numeroTAM(contaTAM('schede_lavoro').eq('nc_grave', true).is('nc_grave_presa_visione', null).is('eliminato_il', null),
      'non conformità gravi');
  }
});

registraFonteToccaAMe({
  id: 'nc-grave-giorno-dopo', ruoli: ['segreteria'], icona: '🚨', priorita: 15, livello: 'urgente',
  titolo: 'Non conformità gravi senza presa visione da ieri o prima: chiedila al responsabile',
  vai: function() { if (funzioneEsiste('apriElencoNcGrave')) apriElencoNcGrave(); },
  conta: async function() {
    if (!funzioneEsiste('verificaNcGraveDisponibile') || !(await verificaNcGraveDisponibile())) return null;
    if (funzioneEsiste('avvisaNcGraveGiornoDopo')) avvisaNcGraveGiornoDopo();
    const oggi = new Date(dataLocaleISO() + 'T00:00:00').toISOString();
    return numeroTAM(contaTAM('schede_lavoro').eq('nc_grave', true).is('nc_grave_presa_visione', null).is('eliminato_il', null)
      .lt('creato_il', oggi), 'non conformità gravi del giorno dopo');
  }
});

// ── Schede di lavoro e fatturazione ─────────────────────────────────
registraFonteToccaAMe({
  id: 'schede-da-approvare', ruoli: ['segreteria', 'titolare'], icona: '✍️',
  titolo: 'Schede di lavoro firmate da approvare',
  vai: { pagina: 'workflow' },
  conta: function() {
    return numeroTAM(contaTAM('schede_lavoro').is('eliminato_il', null).eq('stato', 'firmata')
      .not('impossibilitato', 'is', true), 'schede da approvare');
  }
});

// Buoni (schede) da fatturare. Con sql/45 (js/43) le schede fatturabili
// senza una fattura o bozza; prima, le schede "da fatturare".
registraFonteToccaAMe({
  id: 'schede-da-fatturare', ruoli: ['segreteria', 'contabile'], icona: '💜',
  titolo: 'Buoni di lavoro da fatturare',
  vai: function() {
    if (fattureBozzeAttiveTAM() && canAccessPage('fatture')) {
      gotoPage('fatture');
      setTimeout(function() { const b = ge('fat-schede-box'); if (b) evidenziaBoxTAM(b); }, 900);
    } else {
      gotoPage('workflow');
    }
  },
  conta: async function() {
    const bozze = funzioneEsiste('verificaFattureBozze') ? await verificaFattureBozze() : false;
    if (!bozze || !funzioneEsiste('fattureAttivePerScheda')) {
      const n = await numeroTAM(contaTAM('schede_lavoro').is('eliminato_il', null).eq('stato', 'da_fatturare')
        .not('impossibilitato', 'is', true), 'schede da fatturare');
      // F22.3: le schede in garanzia non si fatturano
      return n && funzioneEsiste('contaSchedeGaranziaDaFatturare') ? Math.max(0, n - (await contaSchedeGaranziaDaFatturare())) : n;
    }
    const { data, error } = await db.from('schede_lavoro').select('id,ordini_lavoro(tipo)')
      .in('stato', STATI_SCHEDA_FATTURABILE).not('impossibilitato', 'is', true).is('eliminato_il', null).limit(300);
    if (error) { console.warn('Cosa tocca a me (schede da fatturare):', error.message); return null; }
    const gia = await fattureAttivePerScheda((data || []).map(function(s) { return s.id; }));
    if (!gia) return null;
    return (data || []).filter(function(s) { return !gia[s.id] && !schedaInGaranzia(s); }).length; // F22.3
  }
});

function fattureBozzeAttiveTAM() {
  return typeof fattureBozzeAttive !== 'undefined' && fattureBozzeAttive === true;
}

registraFonteToccaAMe({
  id: 'fatture-bozze', ruoli: ['segreteria', 'contabile', 'titolare'], icona: '🧾',
  titolo: 'Bozze di fattura da emettere',
  vai: { pagina: 'fatture' },
  conta: async function() {
    if (!funzioneEsiste('verificaFattureBozze') || !(await verificaFattureBozze())) return null;
    return numeroTAM(contaTAM('fatture').is('eliminato_il', null).eq('stato', 'bozza'), 'bozze di fattura');
  }
});

// 19/11 (Erika): prima i clienti la cui commessa parte (js/03).
registraFonteToccaAMe({
  id: 'anagrafiche-commesse', ruoli: ['segreteria'], icona: '🚀', livello: 'urgente',
  titolo: 'Commesse che partono: dati di fatturazione del cliente da completare',
  vai: { box: 'seg-anag-lista' },
  conta: async function() {
    if (!funzioneEsiste('clientiCommessaPartonoDaCompletare')) return null;
    try { return { n: (await clientiCommessaPartonoDaCompletare()).length }; }
    catch (e) { console.warn('Cosa tocca a me (commesse che partono):', e.message || e); return null; }
  }
});

registraFonteToccaAMe({
  id: 'anagrafiche', ruoli: ['segreteria'], icona: '📝',
  titolo: 'Clienti con i dati di fatturazione da completare',
  vai: { box: 'seg-anag-lista' },
  conta: function() {
    return numeroTAM(contaTAM('clienti').is('eliminato_il', null).eq('stato', 'attivo')
      .or('indirizzo_fattura.is.null,codice_sdi.is.null,modalita_pagamento.is.null'), 'anagrafiche');
  }
});

// ── RIBA, insoluti e solleciti (js/45, sql/47) ──────────────────────
function datiRibaTAM(giro) {
  return giro.memo('riba', async function() {
    if (!funzioneEsiste('verificaFattureRiba') || !funzioneEsiste('datiRibaSolleciti') || !(await verificaFattureRiba())) return null;
    return datiRibaSolleciti();
  });
}

function vaiRibaTAM() {
  if (funzioneEsiste('vaiARibaFatture') && canAccessPage('fatture')) vaiARibaFatture();
  else { const b = ge(ROLE === 'contabile' ? 'dash-riba-solleciti' : 'seg-riba-solleciti'); if (b) evidenziaBoxTAM(b); }
}

registraFonteToccaAMe({
  id: 'riba-da-presentare', ruoli: ['segreteria', 'contabile'], icona: '🏦',
  titolo: 'RIBA da presentare entro 60 giorni',
  vai: vaiRibaTAM,
  conta: async function(giro) {
    const k = await datiRibaTAM(giro);
    if (!k) return null;
    return { n: k.daPresentare.n, nota: k.daPresentare.n && funzioneEsiste('euroBuono') ? euroBuono(k.daPresentare.importo) : '' };
  }
});

registraFonteToccaAMe({
  id: 'distinte-da-portare', ruoli: ['segreteria', 'contabile'], icona: '📤',
  titolo: 'Distinte RIBA preparate da portare in banca',
  vai: vaiRibaTAM,
  conta: async function(giro) {
    const k = await datiRibaTAM(giro);
    return k ? k.distinteDaInviare : null;
  }
});

registraFonteToccaAMe({
  id: 'esiti-riba', ruoli: ['segreteria', 'contabile'], icona: '📥',
  titolo: 'Esiti RIBA da registrare',
  vai: vaiRibaTAM,
  conta: async function(giro) {
    const k = await datiRibaTAM(giro);
    if (!k) return null;
    return { n: k.esiti, nota: k.esitiScaduti ? k.esitiScaduti + ' già scaduti' : '', livello: k.esitiScaduti ? 'urgente' : '' };
  }
});

registraFonteToccaAMe({
  id: 'insoluti-da-sollecitare', ruoli: ['segreteria'], icona: '💔',
  titolo: 'Insoluti da sollecitare', livello: 'urgente',
  vai: function() { if (funzioneEsiste('vaiASollecitiFatture')) vaiASollecitiFatture('insolute'); },
  conta: async function(giro) {
    const k = await datiRibaTAM(giro);
    if (!k) return null;
    return { n: k.insolute.n, nota: k.insolute.n && funzioneEsiste('euroBuono') ? euroBuono(k.insolute.importo) : '' };
  }
});

registraFonteToccaAMe({
  id: 'scadute-non-sollecitate', ruoli: ['segreteria'], icona: '⏰',
  titolo: 'Rate scadute non ancora sollecitate',
  vai: function() { if (funzioneEsiste('vaiASollecitiFatture')) vaiASollecitiFatture('scadute'); },
  conta: async function(giro) {
    const k = await datiRibaTAM(giro);
    if (!k) return null;
    return { n: k.scadute.n, nota: k.scadute.n && funzioneEsiste('euroBuono') ? euroBuono(k.scadute.importo) : '' };
  }
});

// Contabile: rate scadute da incassare (js/44, sql/46), senza solleciti
registraFonteToccaAMe({
  id: 'rate-scadute', ruoli: ['contabile'], icona: '⏰',
  titolo: 'Rate scadute da incassare',
  vai: { box: 'dash-incassi' },
  conta: async function() {
    if (!funzioneEsiste('verificaFattureEmissione') || !funzioneEsiste('datiKpiIncassi') || !(await verificaFattureEmissione())) return null;
    const k = await datiKpiIncassi();
    if (!k) return null;
    return { n: k.nScadute, nota: k.nScadute && funzioneEsiste('euroBuono') ? euroBuono(k.scaduto) : '' };
  }
});

// Rappresentante: insoluti dei suoi clienti (come caricaInsolutiRappresentante)
registraFonteToccaAMe({
  id: 'insoluti-rappresentante', ruoli: ['rappresentante'], icona: '💔',
  titolo: 'Insoluti dei tuoi clienti',
  vai: { box: 'rap-insoluti-box' },
  conta: async function() {
    if (!funzioneEsiste('verificaFattureRiba') || !(await verificaFattureRiba())) return null;
    const { data, error } = await db.from('fatture_scadenze')
      .select('id, importo, importo_pagato, fatture!inner(stato, eliminato_il, clienti!inner(rappresentante_id))')
      .in('stato', ['insoluta', 'sollecitata']).eq('fatture.stato', 'emessa').is('fatture.eliminato_il', null)
      .eq('fatture.clienti.rappresentante_id', ME.id).limit(2000);
    if (error) { console.warn('Cosa tocca a me (insoluti):', error.message); return null; }
    return (data || []).filter(function(s) { return funzioneEsiste('residuoRata') ? residuoRata(s) > 0 : true; }).length;
  }
});

// Titolare: insoluti e fatturato del mese (js/45, sql/47)
function datiFatturatoTAM(giro) {
  return giro.memo('fatturato', async function() {
    if (!funzioneEsiste('verificaFattureRiba') || !funzioneEsiste('datiKpiFatturato') || !(await verificaFattureRiba())) return null;
    return datiKpiFatturato();
  });
}

registraFonteToccaAMe({
  id: 'insoluti-titolare', ruoli: ['titolare'], icona: '💔',
  titolo: 'Rate insolute', livello: 'urgente',
  vai: function() { if (funzioneEsiste('vaiASollecitiFatture')) vaiASollecitiFatture('insolute'); },
  conta: async function(giro) {
    const k = await datiFatturatoTAM(giro);
    if (!k) return null;
    return {
      n: k.nInsoluti,
      nota: k.nInsoluti ? (funzioneEsiste('euroBuono') ? euroBuono(k.insoluti) + ', ' : '') + k.clientiInsoluti + (k.clientiInsoluti === 1 ? ' cliente' : ' clienti') : ''
    };
  }
});

// ── Documenti di team e subappalti (js/30, sql/32) ──────────────────
registraFonteToccaAMe({
  id: 'documenti-scadenza', ruoli: ['segreteria', 'capo_tecnico', 'titolare'], icona: '🪪',
  titolo: 'Documenti di team e subappalti scaduti o in scadenza',
  vai: { box: function() { return ROLE === 'segreteria' ? 'seg-documenti-scadenza' : (ROLE === 'capo_tecnico' ? 'ct-documenti-scadenza' : ''); }, pagina: 'team-subappalti' },
  conta: async function() {
    if (!funzioneEsiste('verificaTeamSubappaltiDisponibili') || !funzioneEsiste('documentiDaSegnalareTS') || !(await verificaTeamSubappaltiDisponibili())) return null;
    const limite = giorniDopoTAM(dataLocaleISO(), funzioneEsiste('giorniPreavvisoDocumenti') ? giorniPreavvisoDocumenti() : 30);
    const [d, u, s] = await Promise.all([
      db.from('documenti_team_subappalti').select(COLONNE_DOCUMENTO_TS)
        .is('sostituito_da', null).not('data_scadenza', 'is', null).lte('data_scadenza', limite),
      db.from('utenti').select('id, attivo'),
      db.from('subappaltatori').select('id, attivo')
    ]);
    const errore = d.error || u.error || s.error;
    if (errore) { console.warn('Cosa tocca a me (documenti):', errore.message); return null; }
    const righe = documentiDaSegnalareTS(d.data, u.data, s.data);
    const scaduti = righe.filter(function(r) { return statoDocumentoTeamSubappalti(r.documento).codice === 'scaduto'; }).length;
    return { n: righe.length, nota: scaduti ? scaduti + (scaduti === 1 ? ' già scaduto' : ' già scaduti') : '', livello: scaduti ? 'urgente' : '' };
  }
});

// ── Acquisti ──────────────────────────────────────────
registraFonteToccaAMe({
  id: 'progetti-da-preventivare', ruoli: ['commerciale'], priorita: 10, icona: '📐',
  titolo: 'Progetti da preventivare',
  vai: { pagina: 'progetti-da-preventivare' },
  // stesse regole della lista "Da preventivare" (js/17): un progetto con
  // preventivo esce, tranne se il preventivo è in bozza e il progetto è
  // stato rimandato al commerciale (inviato o pronto)
  // F15.13: con lo smistamento (js/67) anche i progetti ancora dall'ingegnere con schede verdi
  conta: async function() {
    const smistamento = typeof verificaRegoleSmistamentoDisponibili === 'function' && await verificaRegoleSmistamentoDisponibili();
    const stati = ['inviato_a_commerciale', 'pronto_per_preventivo', 'in_preventivazione'];
    if (smistamento) stati.push('in_verifica_tecnica');
    const { data, error } = await db.from('progetti_tecnici').select('id, stato')
      .in('stato', stati).limit(2000);
    if (error) { console.warn('Cosa tocca a me (progetti da preventivare):', error.message); return null; }
    let progetti = data || [];
    const inVerifica = progetti.filter(function(p) { return p.stato === 'in_verifica_tecnica'; }).map(function(p) { return p.id; });
    if (inVerifica.length) {
      const conVerdi = {};
      for (let i = 0; i < inVerifica.length; i += 100) {
        const r = await db.from('progetti_tecnici_schede').select('progetto_tecnico_id')
          .in('progetto_tecnico_id', inVerifica.slice(i, i + 100)).in('stato_smistamento', ['acquisti', 'verificata']);
        if (r.error) { console.warn('Cosa tocca a me (progetti da preventivare):', r.error.message); return null; }
        (r.data || []).forEach(function(x) { conVerdi[x.progetto_tecnico_id] = true; });
      }
      progetti = progetti.filter(function(p) { return p.stato !== 'in_verifica_tecnica' || conVerdi[p.id]; });
    }
    if (!progetti.length) return 0;
    const ids = progetti.map(function(p) { return p.id; });
    const preventivi = {};
    for (let i = 0; i < ids.length; i += 100) {
      const r = await db.from('preventivi').select('stato, progetto_tecnico_id').in('progetto_tecnico_id', ids.slice(i, i + 100));
      if (r.error) { console.warn('Cosa tocca a me (progetti da preventivare):', r.error.message); return null; }
      (r.data || []).forEach(function(pr) { if (pr.progetto_tecnico_id) preventivi[pr.progetto_tecnico_id] = pr; });
    }
    return progetti.filter(function(p) {
      const pr = preventivi[p.id];
      if (!pr) return true;
      return pr.stato === 'bozza' && ['inviato_a_commerciale', 'pronto_per_preventivo', 'in_verifica_tecnica'].includes(p.stato);
    }).length;
  }
});

registraFonteToccaAMe({
  id: 'offerte-fornitori', ruoli: ['commerciale'], priorita: 30, icona: '🏭',
  titolo: 'Richieste ai fornitori in attesa di risposta',
  vai: { pagina: 'preventivi' },
  conta: function() {
    return numeroTAM(contaTAM('preventivi_fornitori').eq('stato', 'richiesta_inviata'), 'offerte fornitori');
  }
});

registraFonteToccaAMe({
  id: 'consumabili-noli', ruoli: ['commerciale'], priorita: 20, icona: '🧰',
  titolo: 'Consumabili e noli da procurare (passo 9)', livello: 'urgente',
  vai: { box: 'com-richieste-integrazione', pagina: 'commesse' },
  conta: async function() {
    if (!funzioneEsiste('verificaRichiesteIntegrazioneDisponibili') || !(await verificaRichiesteIntegrazioneDisponibili())) return null;
    return numeroTAM(soloCommesseAperte(contaTAM('commesse_richieste_integrazione', 'id, commesse!inner(stato)').eq('stato', 'aperta')), 'consumabili e noli');
  }
});

registraFonteToccaAMe({
  id: 'ordini-ritardo', ruoli: ['commerciale'], priorita: 40, icona: '⚠️',
  titolo: 'Ordini ai fornitori in ritardo', livello: 'urgente',
  vai: { pagina: 'commesse' },
  conta: async function() {
    const r = await contaMaterialiTAM(null, giorniDopoTAM(dataLocaleISO(), -1), true);
    return r ? r.n : null;
  }
});

// ── Ingegnere ───────────────────────────────────────────────────────
registraFonteToccaAMe({
  id: 'verifiche-tecniche', ruoli: ['ingegnere'], icona: '🔧',
  titolo: 'Verifiche tecniche aperte',
  vai: { pagina: 'verifiche-tecniche' },
  conta: async function() {
    const n = await numeroTAM(contaTAM('progetti_tecnici').eq('stato', 'in_verifica_tecnica'), 'verifiche tecniche');
    if (!n || !funzioneEsiste('progettiVerificaInAttesa')) return n;
    // F15.19: solo un'informazione in più (nessun obbligo nuovo)
    let elenco = null;
    try { elenco = await progettiVerificaInAttesa(); } catch (e) { elenco = null; }
    if (!elenco) return n;
    const oltre = elenco.filter(function(p) { return attesaVerificaOltre(p.giorni); }).length;
    const urgenti = elenco.filter(function(p) { return p.urgente; }).length;
    const note = [];
    if (oltre) note.push('di cui ' + oltre + ' da più di ' + ATTESA_VERIFICA_LIMITE_GG + ' giorno lavorativo');
    if (urgenti) note.push('🚨 ' + urgenti + (urgenti === 1 ? ' urgente' : ' urgenti'));
    return note.length ? { n: n, nota: note.join(' · ') } : n;
  }
});

// F15.19: avviso al titolare, progetti in verifica tecnica da più di 1
// giorno lavorativo (ingresso dalla cronologia del progetto, js/16). SCELTA
// DICHIARATA: una riga di Cosa tocca a me calcolata nel sito (come le
// integrazioni ferme di F15.18), non una riga del motore delle scadenze:
// nessuna fonte nuova nel database, vale anche senza sql/89. Con un solo
// progetto apre la sua scheda, altrimenti la pagina Verifiche tecniche
// (urgenti e più vecchi in alto).
registraFonteToccaAMe({
  id: 'verifiche-ferme-titolare', ruoli: ['titolare'], icona: '⏳', priorita: 6,
  titolo: 'Progetti fermi dall’ingegnere', livello: 'urgente',
  vai: { pagina: 'verifiche-tecniche' },
  conta: async function() {
    if (!funzioneEsiste('progettiVerificaInAttesa')) return null;
    const elenco = await progettiVerificaInAttesa();
    if (!elenco) return null;
    const fermi = elenco.filter(function(p) { return attesaVerificaOltre(p.giorni); });
    if (!fermi.length) return 0;
    const urgenti = fermi.filter(function(p) { return p.urgente; }).length;
    const r = {
      n: fermi.length,
      nota: 'in verifica tecnica da più di ' + ATTESA_VERIFICA_LIMITE_GG + ' giorno lavorativo' +
        (urgenti ? ' (🚨 ' + urgenti + (urgenti === 1 ? ' urgente' : ' urgenti') + ')' : '') + ': senti l’ingegnere'
    };
    if (fermi.length === 1 && funzioneEsiste('openProgettoDetail')) {
      const id = fermi[0].id;
      r.vai = function() { openProgettoDetail(id); };
    }
    return r;
  }
});

registraFonteToccaAMe({
  id: 'certificati-nuovi', ruoli: ['ingegnere'], icona: '📜',
  titolo: 'Certificati nuovi da guardare',
  vai: { pagina: 'certificati-ingegnere' },
  conta: function() {
    return numeroTAM(contaTAM('preventivi_certificati').not('inviato_il', 'is', null).is('letto_ingegnere_il', null), 'certificati');
  }
});

registraFonteToccaAMe({
  id: 'scadenze-ingegnere', ruoli: ['ingegnere'], icona: '⏰',
  titolo: 'Scadenze nei prossimi 7 giorni',
  vai: { pagina: 'calendario-ingegnere' },
  conta: function() {
    const oggi = dataLocaleISO();
    return numeroTAM(contaTAM('calendario_personale').eq('utente_id', ME.id).eq('tipo', 'scadenza')
      .gte('data', oggi).lte('data', giorniDopoTAM(oggi, 7)), 'scadenze');
  }
});

// ── Tecnico ─────────────────────────────────────────────────────────
// Riordino del 17/11 (decisione di Erika): tolte le righe "Interventi di
// oggi", "Interventi nei prossimi 6 giorni" e "Giorni di cantiere": la
// dashboard del tecnico li mostra già subito sotto (📋 Oggi, 📅 Questa
// settimana, I miei cantieri). Restano arretrati, documenti e avvisi.

registraFonteToccaAMe({
  id: 'tecnico-arretrati', ruoli: ['tecnico'], icona: '⏰',
  titolo: 'Interventi dei giorni scorsi non ancora chiusi', livello: 'urgente',
  vai: { pagina: 'calendario-tec' },
  conta: function() {
    return numeroTAM(contaTAM('ordini_lavoro').is('eliminato_il', null).eq('tecnico_id', ME.id)
      .eq('stato', 'pianificato').lt('data_pianificata', dataLocaleISO()), 'interventi passati');
  }
});

registraFonteToccaAMe({
  id: 'tecnico-documenti', ruoli: ['tecnico'], icona: '🪪',
  titolo: 'I miei documenti scaduti o in scadenza',
  vai: { box: 'tec-miei-documenti' },
  conta: async function() {
    if (!funzioneEsiste('verificaTeamSubappaltiDisponibili') || !(await verificaTeamSubappaltiDisponibili())) return null;
    const limite = giorniDopoTAM(dataLocaleISO(), funzioneEsiste('giorniPreavvisoDocumenti') ? giorniPreavvisoDocumenti() : 30);
    return numeroTAM(contaTAM('documenti_team_subappalti').eq('utente_id', ME.id).is('sostituito_da', null)
      .not('data_scadenza', 'is', null).lte('data_scadenza', limite), 'i miei documenti');
  }
});

// ── F14.5: avvisi aperti (sql/65, js/58) — per tutti i ruoli ─────────
// Gli avvisi persistenti creati dal database (scadenze del motore, passi
// della commessa, prove): suoi, del suo ruolo e risaliti a lui. Porta alla
// finestra "🔔 Avvisi" (Apri, azioni rapide, ✓ Fatto). Senza sql/65 la
// riga non c'è. Le fonti calcolate qui sopra restano com'erano.
registraFonteToccaAMe({
  id: 'avvisi-aperti',
  ruoli: ['titolare', 'segreteria', 'capo_tecnico', 'commerciale', 'rappresentante', 'tecnico', 'ingegnere', 'contabile'],
  icona: '🔔', titolo: 'Avvisi aperti', priorita: 1,
  vai: function() { if (funzioneEsiste('apriAvvisi')) apriAvvisi(); },
  conta: async function() {
    if (!funzioneEsiste('leggiMieiAvvisi')) return null;
    const elenco = await leggiMieiAvvisi(false);
    if (!elenco) return null;
    const aperti = elenco.filter(function(a) { return a.stato === 'aperto'; });
    const scaduti = aperti.filter(function(a) { return avvisoScaduto(a); }).length;
    const risaliti = aperti.filter(function(a) { return avvisoRisalitoAMe(a); }).length;
    const urgenti = aperti.filter(function(a) { return a.urgente; }).length;
    const nota = [scaduti ? scaduti + ' scadut' + (scaduti === 1 ? 'o' : 'i') : '',
      risaliti ? risaliti + ' risalit' + (risaliti === 1 ? 'o' : 'i') + ' a te' : ''].filter(Boolean).join(' · ');
    // F24.5: in "In ritardo" solo con avvisi scaduti (urgenti non scaduti: Da fare ora, in rosso)
    return { n: aperti.length, nota: nota, livello: (scaduti || urgenti) ? 'urgente' : '', sezione: scaduti ? 'ritardo' : 'ora' };
  }
});

// ── F14.15: domande nel gestionale (js/62, sql/70) ──────────────────
// Domande per me (o per il mio ruolo) senza risposta e risposte arrivate
// alle mie domande non ancora chiuse; il titolare anche le domande di
// tutti scadute senza risposta. Rossa se ce n'è una scaduta. Apre la
// finestra "❓ Domande per me". Senza sql/70 la riga non c'è.
registraFonteToccaAMe({
  id: 'domande-per-me',
  ruoli: ['titolare', 'segreteria', 'capo_tecnico', 'commerciale', 'rappresentante', 'tecnico', 'ingegnere', 'contabile'],
  icona: '❓', titolo: 'Domande per me', priorita: 2,
  vai: function() { if (funzioneEsiste('apriElencoDomande')) apriElencoDomande(); },
  conta: async function() {
    if (!funzioneEsiste('contaDomandePerMe')) return null;
    return await contaDomandePerMe();
  }
});

// ── F14.7: decisioni del titolare (js/60, avvisi di sql/65) ─────────
// In cima al riquadro: quante decisioni aspettano il titolare; rossa se
// una aspetta da almeno 1 giorno lavorativo (promemoria). Porta alla
// pagina "⚖️ Decisioni". Senza sql/65 la riga non c'è.
registraFonteToccaAMe({
  id: 'decisioni-titolare', ruoli: ['titolare'], icona: '⚖️', titolo: 'Decisioni da prendere', priorita: 0,
  vai: { pagina: 'decisioni' },
  conta: async function() {
    if (!funzioneEsiste('leggiDecisioniAperte')) return null;
    const elenco = await leggiDecisioniAperte(false);
    if (!elenco) return null;
    const vecchie = elenco.filter(function(a) { return attesaDecisione(a).promemoria; }).length;
    return {
      n: elenco.length,
      nota: vecchie ? '⏰ ' + vecchie + ' in attesa da più di 1 giorno lavorativo' : '',
      livello: (vecchie || elenco.some(function(a) { return a.urgente; })) ? 'urgente' : '',
      sezione: vecchie ? 'ritardo' : 'ora'   // F24.5
    };
  }
});

// ── F24.2: il venerdì, in fondo al riquadro del titolare, l'etichetta
// "📊 Report del venerdì" porta alla pagina del report (js/190). Gli
// altri giorni non c'è (il report resta nel menu).
// F24.11: un clic apre il report completo (metriche della settimana di
// js/196); dalla pagina «📄 Scarica PDF».
registraFonteToccaAMe({
  id: 'report-venerdi', ruoli: ['titolare'], icona: '📊', tipo: 'info',
  titolo: 'Report del venerdì',
  vai: { pagina: 'report-venerdi' },
  conta: function() {
    if (new Date().getDay() !== 5 || !funzioneEsiste('loadReportVenerdi')) return null;
    return { testo: funzioneEsiste('scaricaPdfReportVenerdi') ? 'aprilo per la riunione o scaricalo in PDF' : 'aprilo per la riunione' };
  }
});

// ── Titolare: dati da sapere (in fondo al riquadro, non "da fare") ──
registraFonteToccaAMe({
  id: 'commesse-per-stato', ruoli: ['titolare'], icona: '📁', tipo: 'info',
  titolo: 'Commesse aperte',
  vai: { pagina: 'commesse' },
  conta: async function(giro) {
    const elenco = await commesseAperteTAM(giro);
    if (!elenco) return null;
    const perStato = {};
    elenco.forEach(function(c) { perStato[c.stato] = (perStato[c.stato] || 0) + 1; });
    const ordine = typeof ORDINE_STATI_COMMESSA !== 'undefined' ? ORDINE_STATI_COMMESSA : Object.keys(perStato);
    const nota = ordine.filter(function(s) { return perStato[s]; }).map(function(s) {
      return perStato[s] + ' ' + ((typeof ETICHETTE_STATO_COMMESSA !== 'undefined' && ETICHETTE_STATO_COMMESSA[s]) || s).toLowerCase();
    }).join(' · ');
    return { n: elenco.length, nota: nota };
  }
});

registraFonteToccaAMe({
  id: 'fatturato-mese', ruoli: ['titolare'], icona: '📈', tipo: 'info',
  titolo: 'Fatturato del mese',
  vai: { box: 'tit-fatturato', pagina: 'fatture' },
  conta: async function(giro) {
    const k = await datiFatturatoTAM(giro);
    if (!k || !funzioneEsiste('euroBuono')) return null;
    return { testo: euroBuono(k.mese) };
  }
});
