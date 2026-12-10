// ════════════════════════════════════════════════════════════════════
// 150 — Soluzioni alternative nello stesso preventivo (lavori
// sull'interfaccia, richiesta di Erika del 10/12; database: sql/311)
// ════════════════════════════════════════════════════════════════════
// Nel preventivo per il cliente (editor delle voci, Acquisti e titolare)
// si possono fare fino a 4 SOLUZIONI ALTERNATIVE (es. «Porte REI 60» e
// «Porte REI 120»). Facoltative: il preventivo nasce con una sola soluzione
// e resta identico a oggi (pagina e PDF, nessun titolo in più) finché non si
// preme «+ Aggiungi un'altra soluzione».
// - Una soluzione alla volta (schede in alto): sotto c'è lo stesso editor di
//   sempre (+ Aggiungi voce, catalogo, import del computo, Annulla, totali
//   provvisori, costo e margine, prezzo a scaglioni e margine, Applica prezzi
//   a scaglioni) filtrato sulle voci di quella soluzione: vociPreventivoDati
//   contiene solo le voci della soluzione scelta, le altre aspettano in
//   vociAltreSoluzioniPreventivo. Così ogni modulo che lavora sulle voci
//   (js/133, 75, 135, 137, 138, 139, 144, 76) vale per la soluzione scelta.
// - Le voci nuove (anche dal catalogo, dal computo del cliente, dalle rese,
//   dal diritto di uscita) nascono nella soluzione scelta.
// - Le soluzioni NON si sommano: nel PDF una dopo l'altra, ognuna con il
//   titolo, la tabella e il suo totale (imponibile, IVA, totale), nessun
//   totale generale e la riga «Soluzioni alternative: il totale vale per la
//   soluzione scelta». Una soluzione vuota non blocca nulla e non va nel PDF.
// - Totale salvato del preventivo (preventivi.totale_imponibile): resta la
//   somma di TUTTE le voci come oggi (scelta dichiarata nel rapporto: il
//   database in produzione controlla margine e sconti su tutte le voci).
// - Margine: oltre al controllo di oggi (database, tutte le voci), prima del
//   PDF e dell'invio si controlla ogni soluzione da sola (stessi conti di
//   js/133); sotto il minimo si apre la finestra dello sblocco.
// - Accettazione invariata: solo un avviso nella finestra «Accettato dal
//   cliente» quando il preventivo ha più di una soluzione con voci.
// Senza sql/311 (colonna preventivi_voci.soluzione) nulla cambia: nessun
// bottone, nessuna richiesta alle colonne nuove (la presenza si vede da una
// riga letta con select *, una volta sola).
// Agganci: renderCostiPreventivo, salvataggio e PDF (js/18e), disegno, Annulla
// e fotografie delle voci (js/18c); qui sotto si avvolgono
// disegnaVociPreventivo, aggiornaRiepilogoVociPreventivo,
// controllaMarginePrimaDiPdf (js/133) e apriEsitoPreventivo (js/18h, 88).
// ════════════════════════════════════════════════════════════════════

const MAX_SOLUZIONI_PREVENTIVO = 4;
const TITOLO_SOLUZIONE_MAX = 80;
let soluzioniPreventivoDisponibile = null;   // null = non si sa ancora
let soluzioneAttivaPreventivo = 1;           // soluzione aperta nell'editor
let vociAltreSoluzioniPreventivo = [];       // voci delle altre soluzioni
let titoliSoluzioniPreventivo = {};          // { '1': 'Porte REI 60', '2': ... }
let numeroSoluzioniPreventivo = 1;           // anche quelle ancora vuote
let idPreventivoSoluzioni = null;

// Senza errori: si guarda una voce letta con select * (o, senza voci
// leggibili, un preventivo letto con select *).
async function verificaSoluzioniPreventivoDisponibile(righeLette) {
  if (soluzioniPreventivoDisponibile !== null) return soluzioniPreventivoDisponibile;
  const riga = (righeLette || [])[0] || null;
  if (riga) {
    soluzioniPreventivoDisponibile = Object.prototype.hasOwnProperty.call(riga, 'soluzione');
    return soluzioniPreventivoDisponibile;
  }
  try {
    const voci = await db.from('preventivi_voci').select('*').limit(1);
    if (!voci.error && voci.data && voci.data.length) {
      soluzioniPreventivoDisponibile = Object.prototype.hasOwnProperty.call(voci.data[0], 'soluzione');
      return soluzioniPreventivoDisponibile;
    }
    const prev = await db.from('preventivi').select('*').limit(1);
    if (!prev.error && prev.data && prev.data.length) {
      soluzioniPreventivoDisponibile = Object.prototype.hasOwnProperty.call(prev.data[0], 'soluzioni_titoli');
      return soluzioniPreventivoDisponibile;
    }
  } catch (e) { /* non si sa: come senza sql/311 */ }
  return false;
}

function soluzioniAttiveEditor() {
  return soluzioniPreventivoDisponibile === true;
}

function soluzioneVocePreventivo(voce) {
  const n = Math.floor(Number(voce && voce.soluzione));
  return n >= 1 && n <= MAX_SOLUZIONI_PREVENTIVO ? n : 1;
}

function testoTitoloSoluzione(testo) {
  return String(testo == null ? '' : testo).replace(/[\r\n]+/g, ' ').trim().slice(0, TITOLO_SOLUZIONE_MAX);
}

function titoliSoluzioniDaDatabase(valore) {
  const out = {};
  if (valore && typeof valore === 'object' && !Array.isArray(valore)) {
    Object.keys(valore).forEach(function(k) {
      if (/^[1-4]$/.test(k)) out[k] = testoTitoloSoluzione(valore[k]);
    });
  }
  return out;
}

// "Soluzione 2 – Porte REI 120" (senza titolo: "Soluzione 2")
function nomeSoluzionePreventivo(numero, titolo) {
  const t = testoTitoloSoluzione(titolo);
  return 'Soluzione ' + numero + (t ? ' – ' + t : '');
}

function ordinaVociPerSoluzione(voci) {
  return voci.map(function(v, i) { return { v: v, i: i }; })
    .sort(function(a, b) { return (soluzioneVocePreventivo(a.v) - soluzioneVocePreventivo(b.v)) || (a.i - b.i); })
    .map(function(x) { return x.v; });
}

// Tutte le voci del preventivo (soluzione scelta + altre), in ordine di
// soluzione: le usano salvataggio, "Annulla" e i controlli delle modifiche.
// Le voci nuove senza soluzione prendono quella scelta.
function tutteLeVociPreventivo() {
  if (!soluzioniAttiveEditor()) return vociPreventivoDati.slice();
  vociPreventivoDati.forEach(function(v) {
    if (v.soluzione === undefined || v.soluzione === null) v.soluzione = soluzioneAttivaPreventivo;
  });
  return ordinaVociPerSoluzione(vociPreventivoDati.concat(vociAltreSoluzioniPreventivo));
}

function vociDellaSoluzionePreventivo(numero) {
  return tutteLeVociPreventivo().filter(function(v) { return soluzioneVocePreventivo(v) === numero; });
}

function piuSoluzioniPreventivo() {
  return soluzioniAttiveEditor() && numeroSoluzioniPreventivo > 1;
}

// Preventivo (ri)aperto (renderCostiPreventivo, prima delle fotografie):
// titoli, numero di soluzioni e voci in ordine di soluzione.
async function caricaSoluzioniPreventivo(voci) {
  const stesso = idPreventivoSoluzioni === currentPreventivoId;
  idPreventivoSoluzioni = currentPreventivoId;
  vociAltreSoluzioniPreventivo = [];
  titoliSoluzioniPreventivo = {};
  numeroSoluzioniPreventivo = 1;
  if (!(await verificaSoluzioniPreventivoDisponibile(voci))) {
    soluzioneAttivaPreventivo = 1;
    return;
  }
  try {
    const { data } = await db.from('preventivi').select('soluzioni_titoli').eq('id', currentPreventivoId).maybeSingle();
    titoliSoluzioniPreventivo = titoliSoluzioniDaDatabase(data && data.soluzioni_titoli);
  } catch (e) { titoliSoluzioniPreventivo = {}; }
  let massimo = 1;
  (voci || []).forEach(function(v) { massimo = Math.max(massimo, soluzioneVocePreventivo(v)); });
  Object.keys(titoliSoluzioniPreventivo).forEach(function(k) { massimo = Math.max(massimo, Number(k)); });
  numeroSoluzioniPreventivo = Math.min(massimo, MAX_SOLUZIONI_PREVENTIVO);
  if (voci && voci.length) {
    const ordinate = ordinaVociPerSoluzione(voci);
    voci.splice.apply(voci, [0, voci.length].concat(ordinate));
  }
  soluzioneAttivaPreventivo = stesso ? Math.min(Math.max(soluzioneAttivaPreventivo, 1), numeroSoluzioniPreventivo) : 1;
}

// Prima di ogni disegno: nell'editor solo le voci della soluzione scelta.
function dividiSoluzioniPreventivo() {
  if (!soluzioniAttiveEditor()) return;
  const tutte = tutteLeVociPreventivo();
  tutte.forEach(function(v) {
    numeroSoluzioniPreventivo = Math.max(numeroSoluzioniPreventivo, soluzioneVocePreventivo(v));
  });
  numeroSoluzioniPreventivo = Math.min(Math.max(numeroSoluzioniPreventivo, 1), MAX_SOLUZIONI_PREVENTIVO);
  if (soluzioneAttivaPreventivo > numeroSoluzioniPreventivo) soluzioneAttivaPreventivo = numeroSoluzioniPreventivo;
  if (soluzioneAttivaPreventivo < 1) soluzioneAttivaPreventivo = 1;
  vociPreventivoDati = tutte.filter(function(v) { return soluzioneVocePreventivo(v) === soluzioneAttivaPreventivo; });
  vociAltreSoluzioniPreventivo = tutte.filter(function(v) { return soluzioneVocePreventivo(v) !== soluzioneAttivaPreventivo; });
}

// Valore di preventivi.soluzioni_titoli da salvare (undefined = colonna
// assente: non si manda; null = una sola soluzione, come oggi)
function valoreSoluzioniTitoliPreventivo() {
  if (!soluzioniAttiveEditor()) return undefined;
  if (numeroSoluzioniPreventivo < 2) return null;
  const out = {};
  for (let k = 1; k <= numeroSoluzioniPreventivo; k++) out[String(k)] = testoTitoloSoluzione(titoliSoluzioniPreventivo[k]);
  return out;
}

// " (Soluzione 2)" nei messaggi del salvataggio, solo con più soluzioni
function testoSoluzioneVocePreventivo(voce) {
  return piuSoluzioniPreventivo() ? ' (Soluzione ' + soluzioneVocePreventivo(voce) + ')' : '';
}

// ── "Annulla" (js/18c): anche soluzioni e titoli tornano indietro ─────
function fotografiaSoluzioniPreventivo() {
  if (!soluzioniAttiveEditor()) return null;
  return { attiva: soluzioneAttivaPreventivo, numero: numeroSoluzioniPreventivo, titoli: Object.assign({}, titoliSoluzioniPreventivo) };
}

// Prima che "Annulla" rimetta TUTTE le voci del punto in vociPreventivoDati
function ripristinaSoluzioniPreventivo(foto) {
  vociAltreSoluzioniPreventivo = [];
  if (!foto || !soluzioniAttiveEditor()) return;
  numeroSoluzioniPreventivo = foto.numero || 1;
  soluzioneAttivaPreventivo = foto.attiva || 1;
  titoliSoluzioniPreventivo = Object.assign({}, foto.titoli || {});
}

// ── Pezzi dell'editor (agganci in js/18c) ───────────────────────────
function suffissoTotaliSoluzionePreventivo() {
  if (!piuSoluzioniPreventivo()) return '';
  return ' · ' + esc(nomeSoluzionePreventivo(soluzioneAttivaPreventivo, titoliSoluzioniPreventivo[soluzioneAttivaPreventivo]));
}

function htmlSpostaVoceSoluzionePreventivo(voce, indice) {
  if (!piuSoluzioniPreventivo() || vociPreventivoBloccate) return '';
  const opzioni = [];
  for (let k = 1; k <= numeroSoluzioniPreventivo; k++) {
    if (k === soluzioneAttivaPreventivo) continue;
    opzioni.push('<option value="' + k + '">' + esc(nomeSoluzionePreventivo(k, titoliSoluzioniPreventivo[k])) + '</option>');
  }
  return '<select class="pvv-sposta-soluzione" title="Sposta la voce in un\'altra soluzione" ' +
    'style="width:auto;max-width:170px;margin-left:auto;font-size:12px;padding:4px 6px" ' +
    'onchange="spostaVoceSoluzionePreventivo(' + indice + ', this.value)">' +
    '<option value="">↔ Sposta in…</option>' + opzioni.join('') + '</select>';
}

function totaleClienteSoluzionePreventivo(numero) {
  return vociDellaSoluzionePreventivo(numero).reduce(function(t, v) { return t + totaleVocePreventivo(v, 'vendita'); }, 0);
}

function htmlBarraSoluzioniPreventivo() {
  const bloccate = !!vociPreventivoBloccate;
  const schede = [];
  for (let k = 1; k <= numeroSoluzioniPreventivo; k++) {
    const attiva = k === soluzioneAttivaPreventivo;
    const titolo = testoTitoloSoluzione(titoliSoluzioniPreventivo[k]);
    const n = vociDellaSoluzionePreventivo(k).length;
    schede.push('<button type="button" class="btn sm' + (attiva ? ' p' : '') + ' pvv-sol-scheda" data-sol="' + k + '" ' +
      'style="display:flex;flex-direction:column;align-items:flex-start;justify-content:flex-start;text-align:left;line-height:1.25;flex:1 1 140px;min-width:0;white-space:normal" onclick="scegliSoluzionePreventivo(' + k + ')">' +
      '<b>Soluzione ' + k + '</b>' + (titolo ? '<span class="pvv-sol-titolo-scheda" style="display:block;max-width:100%;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(titolo) + '</span>' : '<span class="pvv-sol-titolo-scheda" style="display:block;font-size:12px"></span>') +
      '<span style="display:block;font-size:11px;opacity:.85">' + n + (n === 1 ? ' voce' : ' voci') + ' · <span class="pvv-sol-importo" data-sol="' + k + '">' + euroPreventivo(totaleClienteSoluzionePreventivo(k)) + '</span></span>' +
      '</button>');
  }
  const azioni = [];
  if (!bloccate) {
    if (numeroSoluzioniPreventivo < MAX_SOLUZIONI_PREVENTIVO) {
      azioni.push('<button type="button" class="btn sm" id="pvv-sol-aggiungi" onclick="aggiungiSoluzionePreventivo()">+ Aggiungi un\'altra soluzione</button>');
      azioni.push('<button type="button" class="btn sm" id="pvv-sol-duplica" onclick="duplicaSoluzionePreventivo()">⧉ Duplica soluzione</button>');
    }
    azioni.push('<button type="button" class="btn sm" id="pvv-sol-togli" style="color:var(--r)" onclick="togliSoluzionePreventivo()">🗑️ Togli questa soluzione</button>');
  }
  const titoloAttiva = testoTitoloSoluzione(titoliSoluzioniPreventivo[soluzioneAttivaPreventivo]);
  return '<div class="card pvv-soluzioni" id="pvv-soluzioni" style="margin-bottom:14px;border:2px solid var(--p,#085041)">' +
    '<div style="font-size:14px;font-weight:700;margin-bottom:4px">🔀 Soluzioni alternative (' + numeroSoluzioniPreventivo + ')</div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:10px">Il cliente ne sceglie una: i totali <b>non si sommano</b>. ' +
    'Sotto vedi e cambi solo le voci della soluzione scelta qui; nel PDF vanno tutte, una dopo l\'altra, ognuna con il suo totale.</div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap">' + schede.join('') + '</div>' +
    (bloccate
      ? (titoloAttiva ? '<div style="font-size:13px;margin-top:8px">Titolo: <b>' + esc(titoloAttiva) + '</b></div>' : '')
      : '<div class="f" style="margin:10px 0 0">' +
        '<label>Titolo della Soluzione ' + soluzioneAttivaPreventivo + ' (va nel PDF, facoltativo)</label>' +
        '<input type="text" id="pvv-sol-titolo" maxlength="' + TITOLO_SOLUZIONE_MAX + '" autocomplete="off" value="' + esc(titoloAttiva) + '" ' +
        'placeholder="Es. Porte REI 120" oninput="scriviTitoloSoluzionePreventivo(this.value)"></div>') +
    (azioni.length ? '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">' + azioni.join('') + '</div>' : '') +
    '</div>';
}

// Dopo il disegno dell'editor: barra delle soluzioni (più soluzioni) o il
// solo bottone «+ Aggiungi un'altra soluzione» accanto agli altri (una).
function mostraBarraSoluzioniPreventivo() {
  const box = ge('pvd-costi-content');
  if (!box || !soluzioniAttiveEditor() || !['commerciale', 'titolare'].includes(ROLE)) return;
  if (numeroSoluzioniPreventivo > 1) {
    box.insertAdjacentHTML('afterbegin', htmlBarraSoluzioniPreventivo());
    return;
  }
  if (vociPreventivoBloccate) return;
  const annulla = box.querySelector('button[onclick="annullaUltimaModificaPreventivo()"]');
  if (!annulla || !annulla.parentElement) return;
  annulla.parentElement.insertAdjacentHTML('beforeend',
    '<button type="button" class="btn sm" id="pvv-sol-aggiungi" onclick="aggiungiSoluzionePreventivo()" ' +
    'title="Facoltativo: una seconda proposta (es. REI 120 invece di REI 60) nello stesso PDF, con il suo totale">+ Aggiungi un\'altra soluzione</button>');
}

function aggiornaImportiSchedeSoluzioni() {
  if (!piuSoluzioniPreventivo()) return;
  const el = document.querySelector('.pvv-sol-importo[data-sol="' + soluzioneAttivaPreventivo + '"]');
  if (el) el.textContent = euroPreventivo(totaleClienteSoluzionePreventivo(soluzioneAttivaPreventivo));
}

function scorriAllaBarraSoluzioni() {
  setTimeout(function() {
    const b = ge('pvv-soluzioni');
    if (b && b.scrollIntoView) b.scrollIntoView({ block: 'start' });
  }, 30);
}

function soluzioniModificabiliEditor() {
  if (vociPreventivoBloccate) {
    toast('Il cliente ha già dato l\'esito: le voci non si cambiano più', 'err');
    return false;
  }
  return soluzioniAttiveEditor();
}

// ── Azioni ───────────────────────────────────────────────────────────
function scegliSoluzionePreventivo(numero) {
  numero = Number(numero);
  if (!soluzioniAttiveEditor() || !(numero >= 1 && numero <= numeroSoluzioniPreventivo)) return;
  if (numero === soluzioneAttivaPreventivo) return;
  dividiSoluzioniPreventivo();
  soluzioneAttivaPreventivo = numero;
  disegnaVociPreventivo();
  scorriAllaBarraSoluzioni();
}

function aggiungiSoluzionePreventivo() {
  if (!soluzioniModificabiliEditor()) return;
  dividiSoluzioniPreventivo();
  if (numeroSoluzioniPreventivo >= MAX_SOLUZIONI_PREVENTIVO) {
    toast('Al massimo ' + MAX_SOLUZIONI_PREVENTIVO + ' soluzioni alternative', 'err');
    return;
  }
  registraStatoUndoPreventivo('soluzione-' + Date.now());
  numeroSoluzioniPreventivo += 1;
  titoliSoluzioniPreventivo[numeroSoluzioniPreventivo] = '';
  soluzioneAttivaPreventivo = numeroSoluzioniPreventivo;
  disegnaVociPreventivo();
  scorriAllaBarraSoluzioni();
  toast('Soluzione ' + numeroSoluzioniPreventivo + ' aggiunta: scrivi il titolo e le voci (o ⧉ Duplica soluzione per partire da una copia), poi 💾 Salva preventivo', 'ok');
}

function duplicaSoluzionePreventivo() {
  if (!soluzioniModificabiliEditor()) return;
  dividiSoluzioniPreventivo();
  if (numeroSoluzioniPreventivo >= MAX_SOLUZIONI_PREVENTIVO) {
    toast('Al massimo ' + MAX_SOLUZIONI_PREVENTIVO + ' soluzioni alternative', 'err');
    return;
  }
  registraStatoUndoPreventivo('duplica-' + Date.now());
  const da = soluzioneAttivaPreventivo;
  const nuova = numeroSoluzioniPreventivo + 1;
  const copie = vociPreventivoDati.map(function(voce) {
    const copia = JSON.parse(JSON.stringify(voce));
    ['id', 'preventivo_id', 'creato_il', 'aggiornato_il', 'ordinamento'].forEach(function(campo) { delete copia[campo]; });
    copia.id = null;
    copia._chiave = 'nuova-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    copia.soluzione = nuova;
    // lo sconto del rappresentante non si copia (la voce nuova nasce senza)
    if ('sconto_perc' in copia) copia.sconto_perc = 0;
    return copia;
  });
  vociAltreSoluzioniPreventivo = vociAltreSoluzioniPreventivo.concat(copie);
  numeroSoluzioniPreventivo = nuova;
  const titolo = testoTitoloSoluzione(titoliSoluzioniPreventivo[da]);
  titoliSoluzioniPreventivo[nuova] = titolo ? testoTitoloSoluzione('Copia di ' + titolo) : '';
  soluzioneAttivaPreventivo = nuova;
  disegnaVociPreventivo();
  scorriAllaBarraSoluzioni();
  toast('Soluzione ' + da + ' copiata nella Soluzione ' + nuova + ' (' + copie.length + (copie.length === 1 ? ' voce' : ' voci') +
    '): cambia titolo, voci e prezzi, poi 💾 Salva preventivo', 'ok');
}

function togliSoluzionePreventivo() {
  if (!soluzioniModificabiliEditor()) return;
  dividiSoluzioniPreventivo();
  const k = soluzioneAttivaPreventivo;
  if (numeroSoluzioniPreventivo < 2) return;
  if (vociPreventivoDati.length) {
    toast('La Soluzione ' + k + ' ha ' + vociPreventivoDati.length + (vociPreventivoDati.length === 1 ? ' voce' : ' voci') +
      ': prima spostala in un\'altra soluzione (↔ Sposta in…) o eliminala, poi togli la soluzione', 'err');
    return;
  }
  registraStatoUndoPreventivo('togli-soluzione-' + Date.now());
  const tutte = tutteLeVociPreventivo();
  tutte.forEach(function(v) {
    const s = soluzioneVocePreventivo(v);
    if (s > k) v.soluzione = s - 1;
  });
  const titoli = {};
  for (let i = 1; i <= numeroSoluzioniPreventivo; i++) {
    if (i < k) titoli[i] = titoliSoluzioniPreventivo[i] || '';
    if (i > k) titoli[i - 1] = titoliSoluzioniPreventivo[i] || '';
  }
  titoliSoluzioniPreventivo = titoli;
  numeroSoluzioniPreventivo -= 1;
  soluzioneAttivaPreventivo = Math.min(k, numeroSoluzioniPreventivo);
  vociPreventivoDati = tutte;
  vociAltreSoluzioniPreventivo = [];
  disegnaVociPreventivo();
  toast(numeroSoluzioniPreventivo > 1
    ? 'Soluzione ' + k + ' tolta: le altre sono state rinumerate. Premi 💾 Salva preventivo'
    : 'Soluzione tolta: il preventivo ha di nuovo una sola soluzione (pagina e PDF come sempre). Premi 💾 Salva preventivo', 'ok');
}

function spostaVoceSoluzionePreventivo(indice, valore) {
  const k = Number(valore);
  const voce = vociPreventivoDati[indice];
  if (!voce || !(k >= 1 && k <= numeroSoluzioniPreventivo) || k === soluzioneAttivaPreventivo) return;
  if (!soluzioniModificabiliEditor()) return;
  registraStatoUndoPreventivo('sposta-' + Date.now());
  voce.soluzione = k;
  vociPreventivoDati.splice(indice, 1);
  vociAltreSoluzioniPreventivo.push(voce);
  disegnaVociPreventivo();
  toast('Voce «' + String(voce.descrizione || '').slice(0, 40) + '» spostata nella Soluzione ' + k + '. Premi 💾 Salva preventivo', 'ok');
}

function scriviTitoloSoluzionePreventivo(testo) {
  if (!soluzioniAttiveEditor() || vociPreventivoBloccate) return;
  registraStatoUndoPreventivo('titolo-soluzione-' + soluzioneAttivaPreventivo);
  titoliSoluzioniPreventivo[soluzioneAttivaPreventivo] = String(testo || '').replace(/[\r\n]+/g, ' ').slice(0, TITOLO_SOLUZIONE_MAX);
  const scheda = document.querySelector('.pvv-sol-scheda[data-sol="' + soluzioneAttivaPreventivo + '"] .pvv-sol-titolo-scheda');
  if (scheda) scheda.textContent = testoTitoloSoluzione(testo);
}

// ── PDF del cliente (js/18e): voci raggruppate per soluzione ─────────
// null = una sola soluzione con voci (PDF come oggi). Le soluzioni vuote
// non vanno nel PDF; i numeri nel PDF seguono l'ordine (1, 2, 3...).
function gruppiSoluzioniPdfPreventivo(voci, preventivo) {
  if (!(voci || []).some(function(v) { return v && Object.prototype.hasOwnProperty.call(v, 'soluzione'); })) return null;
  const titoli = titoliSoluzioniDaDatabase(preventivo && preventivo.soluzioni_titoli);
  const mappa = {};
  voci.forEach(function(v) {
    const k = soluzioneVocePreventivo(v);
    (mappa[k] = mappa[k] || []).push(v);
  });
  const chiavi = Object.keys(mappa).map(Number).sort(function(a, b) { return a - b; });
  if (chiavi.length < 2) return null;
  return chiavi.map(function(k, i) {
    return { numero: i + 1, titolo: nomeSoluzionePreventivo(i + 1, titoli[k]), voci: mappa[k] };
  });
}

// ── Margine di ogni soluzione prima del PDF e dell'invio (js/133) ─────
function soluzioniSottoMarginePreventivo(preventivoId) {
  if (!piuSoluzioniPreventivo() || preventivoId !== currentPreventivoId) return [];
  if (typeof ricaricoScaglioniAttivoEditor !== 'function' || !ricaricoScaglioniAttivoEditor()) return [];
  const r = ricaricoPreventivoAperto || {};
  if (r.controllo === false || r.pdf_esterno) return [];
  const sotto = [];
  for (let k = 1; k <= numeroSoluzioniPreventivo; k++) {
    const voci = vociDellaSoluzionePreventivo(k);
    if (!voci.length) continue;
    const somma = totaleVociClientePreventivo(voci);
    const imponibile = typeof imponibileConScontiPreventivo === 'function'
      ? imponibileConScontiPreventivo(somma, voci, scontoPreventivoEditor) : somma;
    const c = calcoloPrezzoScaglioni(voci, imponibile, parametriEditorScaglioni());
    if (c.bloccato) sotto.push({ numero: k, perc: c.margine_perc, soglia: c.soglia });
  }
  return sotto;
}

if (typeof controllaMarginePrimaDiPdf === 'function') {
  const controllaMarginePrimaDiPdfSenzaSoluzioni = controllaMarginePrimaDiPdf;
  // eslint-disable-next-line no-global-assign
  controllaMarginePrimaDiPdf = async function(preventivoId, cosa, azione) {
    const ok = await controllaMarginePrimaDiPdfSenzaSoluzioni.apply(this, arguments);
    if (!ok) return false;
    try {
      const sotto = soluzioniSottoMarginePreventivo(preventivoId);
      if (!sotto.length) return true;
      aggiornaRiepilogoRicaricoScaglioni();
      azioneDopoSbloccoMargine = typeof azione === 'function' ? azione : null;
      const elenco = sotto.map(function(s) {
        return 'Soluzione ' + s.numero + ' ' + percTestoScaglioni(s.perc);
      }).join(', ');
      apriSbloccoMargine((cosa === 'invio' ? 'Invio fermato' : 'PDF per il cliente non generato') +
        ': margine sotto il minimo del ' + percTestoScaglioni(sotto[0].soglia) + ' dopo la provvigione in ' + elenco +
        ' (ogni soluzione si controlla da sola). Alza i prezzi di quella soluzione o sblocca il margine.');
      return false;
    } catch (e) {
      console.warn('Margine delle soluzioni:', e);
      return true;
    }
  };
}

// ── Disegno dell'editor e riepilogo ──────────────────────────────────
if (typeof disegnaVociPreventivo === 'function') {
  const disegnaVociPreventivoSenzaSoluzioni = disegnaVociPreventivo;
  // eslint-disable-next-line no-global-assign
  disegnaVociPreventivo = function() {
    try { dividiSoluzioniPreventivo(); } catch (e) { console.warn('Soluzioni del preventivo:', e); }
    const esito = disegnaVociPreventivoSenzaSoluzioni.apply(this, arguments);
    try { mostraBarraSoluzioniPreventivo(); } catch (e) { console.warn('Soluzioni del preventivo:', e); }
    return esito;
  };
}

if (typeof aggiornaRiepilogoVociPreventivo === 'function') {
  const aggiornaRiepilogoVociSenzaSoluzioni = aggiornaRiepilogoVociPreventivo;
  // eslint-disable-next-line no-global-assign
  aggiornaRiepilogoVociPreventivo = function() {
    const esito = aggiornaRiepilogoVociSenzaSoluzioni.apply(this, arguments);
    try { aggiornaImportiSchedeSoluzioni(); } catch (e) { console.warn('Soluzioni del preventivo:', e); }
    return esito;
  };
}

// ── Accettazione: solo un avviso (il flusso resta quello di oggi) ─────
async function contaSoluzioniConVociPreventivo(preventivoId) {
  if (soluzioniPreventivoDisponibile === false) return 1;
  const contaDaVoci = function(voci) {
    const s = {};
    (voci || []).forEach(function(v) { if (v && Object.prototype.hasOwnProperty.call(v, 'soluzione')) s[soluzioneVocePreventivo(v)] = true; });
    return Object.keys(s).length || 1;
  };
  if (['commerciale', 'titolare'].includes(ROLE)) {
    const { data, error } = await db.from('preventivi_voci').select('*').eq('preventivo_id', preventivoId);
    if (!error && data) {
      if (data.length) soluzioniPreventivoDisponibile = Object.prototype.hasOwnProperty.call(data[0], 'soluzione');
      return contaDaVoci(data);
    }
  }
  // rappresentante: voci senza costi dalla funzione del PDF
  try {
    const { data, error } = await db.rpc('dati_pdf_preventivo_cliente', { p_preventivo: preventivoId });
    if (!error && data && data.voci) return contaDaVoci(data.voci);
  } catch (e) { /* si guarda il preventivo */ }
  const { data: p, error: e2 } = await db.from('preventivi').select('*').eq('id', preventivoId).maybeSingle();
  if (e2 || !p || !Object.prototype.hasOwnProperty.call(p, 'soluzioni_titoli')) return 1;
  return Math.max(1, Object.keys(titoliSoluzioniDaDatabase(p.soluzioni_titoli)).length);
}

async function avvisoSoluzioniEsitoPreventivo(preventivoId, accetta) {
  const box = ge('mep-box-accettazione');
  const vecchio = ge('mep-avviso-soluzioni');
  if (vecchio) vecchio.remove();
  if (!box || !accetta || !preventivoId || soluzioniPreventivoDisponibile === false) return;
  const n = await contaSoluzioniConVociPreventivo(preventivoId);
  if (!(n > 1) || v('mep-preventivo-id') !== preventivoId) return;
  box.insertAdjacentHTML('afterbegin',
    '<div class="al2 w" id="mep-avviso-soluzioni" style="margin-bottom:12px">⚠️ Questo preventivo ha <b>' + n +
    ' soluzioni alternative</b>: la commessa per ora prende <b>tutte le voci</b> di tutte le soluzioni. ' +
    'Prima di accettare fate togliere ad Acquisti le voci delle soluzioni che il cliente non ha scelto ' +
    '(e rifare il PDF), poi registrate l\'accettazione.</div>');
}

if (typeof apriEsitoPreventivo === 'function') {
  const apriEsitoPreventivoSenzaSoluzioni = apriEsitoPreventivo;
  // eslint-disable-next-line no-global-assign
  apriEsitoPreventivo = async function(preventivoId, esito) {
    const risultato = await apriEsitoPreventivoSenzaSoluzioni.apply(this, arguments);
    try { await avvisoSoluzioniEsitoPreventivo(preventivoId, esito === 'accettato'); } catch (e) { console.warn('Soluzioni del preventivo:', e); }
    return risultato;
  };
}
