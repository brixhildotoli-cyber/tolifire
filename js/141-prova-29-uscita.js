// =====================================================================
// js/141-prova-29-uscita.js — F16.38: prova automatica del 29% sull'uscita
// (piano del titolare; vincoli di Erika del 03-07/12/2026; database:
// sql/116-prova-automatica-29-sull-uscita). Caricare dopo js/140 e prima
// di js/19.
//
// La prova la fa il DATABASE a ogni cambio di una regola dei prezzi (trigger
// di sql/96 → prova_margine_uscita di sql/116): rifà i conti di tante uscite
// finte (km 0-600, pezzi, 1-2 tecnici, voci, provvigioni) e se il margine
// peggiore scende sotto il 29% la regola non si salva. Qui, solo per il
// titolare (anche l'informatico, ROLE titolare):
// - quando "💾 Salva regole" (js/10) riceve il rifiuto della prova, la
//   finestra m-prova-29 mostra il caso che scende (km, pezzi, voce, tecnici,
//   provvigione, margine trovato) e permette di SALVARE LO STESSO scrivendo
//   il motivo (RPC salva_regola_con_motivo: il registro delle regole scrive
//   chi, quando, il margine trovato e il motivo);
// - bottone "🧪 Prova del 29%" nelle Regole: l'esito con le regole salvate
//   o, se il titolare ha scritto valori nuovi non ancora salvati, con quelli
//   (tutti insieme, niente viene salvato).
// Senza sql/116 (regola margine_prova_uscita assente): bottone nascosto,
// nessuna richiesta in più; il salvataggio delle Regole è quello di sempre.
// =====================================================================

var PROVA29_STATO = { daSalvare: [], nota: null };

// sql/116 eseguito? Dalla regola margine_prova_uscita (regole lette al login)
function provaUscita29Pronta() {
  return !!(typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe.margine_prova_uscita);
}

function percentoProva29(n) {
  return Number(n || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
}
function numeroProva29(n) {
  return Number(n || 0).toLocaleString('it-IT', { maximumFractionDigits: 2 });
}

// Un caso peggiore in parole: "200 km, 4 pezzi (controllo porta REI), 2 tecnici, provvigione 0% sul lavoro"
function testoCasoProva29(c) {
  if (!c) return '';
  return esc(numeroProva29(c.km)) + ' km, ' + esc(numeroProva29(c.pezzi)) + ' pezzi (' + esc(c.voce || '') + '), ' +
    esc(String(c.tecnici)) + (Number(c.tecnici) === 1 ? ' tecnico' : ' tecnici') + ', provvigione ' +
    esc(numeroProva29(c.provvigione_lavoro)) + '%' + (Number(c.provvigione_uscita) > 0 ? ' su tutto' : ' sul lavoro') +
    ' · uscita ' + esc(euro(c.diritto_uscita)) + ', incasso ' + esc(euro(c.incasso)) + ', costo vero ' + esc(euro(c.costo_vero));
}

// L'esito in HTML (riquadro delle Regole e finestra del rifiuto)
function htmlEsitoProva29(e) {
  if (!e) return '';
  var soglia = Number(e.soglia || 29);
  var riga = function(titolo, c, decide) {
    if (!c) return '';
    var sotto = Number(c.margine_esatto) < soglia;
    return '<div style="margin:4px 0">' + (decide ? (sotto ? '❌ ' : '✅ ') : 'ℹ️ ') + '<b>' + esc(titolo) + ': ' +
      esc(percentoProva29(c.margine)) + '</b><div style="font-size:11px;color:var(--m)">' + testoCasoProva29(c) + '</div></div>';
  };
  return '<div class="al2 ' + (e.superata ? 'ok' : 'e') + '" style="margin-bottom:6px">' +
    (e.superata ? '✅ Prova superata: il margine peggiore resta almeno al ' : '❌ Prova NON superata: il margine peggiore scende sotto il ') +
    esc(numeroProva29(soglia)) + '%' + (e.coerente_con_calcolatrice === false ? ' (i conti della prova non coincidono con la calcolatrice dell’uscita: avvisa chi cura il gestionale)' : '') + '</div>' +
    riga('Viaggio come le mappe, 0-600 km', e.puntuale, true) +
    riga('Viaggio vero 25% più lungo delle mappe, 0-300 km', e.viaggio_125, true) +
    riga('Viaggio vero 15% più lungo, 0-300 km (solo informazione)', e.viaggio_115, false) +
    '<div style="font-size:11px;color:var(--m)">' + esc(numeroProva29(e.casi)) + ' casi provati in ' +
    esc(numeroProva29((Number(e.millisecondi) || 0) / 1000)) + ' secondi (fascia più bassa, ' +
    esc(numeroProva29(e.fascia_provata_perc)) + '% sul minimo).</div>';
}

// Riquadro nelle Regole (chiamata da mostraRegoleImpostazioni di js/10)
function mostraProvaUscita29() {
  var bt = ge('si-prova29-bt'), box = ge('si-prova29-esito');
  var pronta = typeof ROLE !== 'undefined' && ROLE === 'titolare' && provaUscita29Pronta();
  if (bt) bt.style.display = pronta ? '' : 'none';
  if (box && !pronta) { box.style.display = 'none'; box.innerHTML = ''; }
}

// Valori scritti nelle Regole e non ancora salvati (numeri validi)
function valoriScrittiProva29() {
  var fuori = {};
  var n = 0;
  if (typeof elencoRegoleOrdinato !== 'function') return { valori: fuori, n: 0 };
  elencoRegoleOrdinato().forEach(function(r) {
    var el = ge('reg-' + r.chiave);
    if (!el) return;
    if (String(el.value).trim() === String(el.dataset.iniziale || '')) return;
    var t = testoNumeroRegola(el.value);
    if (t === '') return;
    var x = Number(t);
    if (!isFinite(x) || x === r.valore) return;
    fuori[r.chiave] = x; n++;
  });
  return { valori: fuori, n: n };
}

async function eseguiProvaUscita29() {
  if (ROLE !== 'titolare' || !provaUscita29Pronta()) return;
  var box = ge('si-prova29-esito'), bt = ge('si-prova29-bt');
  if (!box) return;
  var scritti = valoriScrittiProva29();
  box.style.display = 'block';
  box.innerHTML = '<div class="load">Prova in corso (qualche secondo)...</div>';
  if (bt) bt.disabled = true;
  try {
    var r = await db.rpc('prova_margine_uscita_esito', { p_regole: scritti.valori });
    if (r.error) { box.innerHTML = '<div class="al2 e">Prova non riuscita: ' + esc(r.error.message) + '</div>'; return; }
    box.innerHTML = (scritti.n ? '<div style="font-size:12px;margin-bottom:4px">' +
      (scritti.n === 1 ? 'Con <b>1 valore scritto</b> e non ancora salvato' : 'Con i <b>' + scritti.n + ' valori scritti</b> e non ancora salvati') +
      ' (niente è stato salvato):</div>'
      : '<div style="font-size:12px;margin-bottom:4px">Con le regole salvate:</div>') + htmlEsitoProva29(r.data);
  } finally { if (bt) bt.disabled = false; }
}

// Rifiuto della prova al salvataggio (chiamata da salvaRegoleImpostazioni di
// js/10): finestra con il caso e il motivo per salvare lo stesso.
// daSalvare = le modifiche non ancora salvate [{r, n}], dalla prima rifiutata.
function apriProvaUscita29(errore, daSalvare, nota) {
  PROVA29_STATO.daSalvare = Array.isArray(daSalvare) ? daSalvare.slice() : [];
  PROVA29_STATO.nota = nota || null;
  var esito = null;
  try { esito = errore && errore.details ? JSON.parse(errore.details) : null; } catch (e) { esito = null; }
  var primo = PROVA29_STATO.daSalvare[0];
  var t = ge('mp29-testo');
  if (t) {
    t.innerHTML = '<div class="al2 e" style="margin-bottom:8px">' + esc(errore && errore.message ? errore.message : 'Prova del 29% non superata') + '</div>' +
      (primo ? '<div style="font-size:13px;margin-bottom:6px">Regola rifiutata: <b>' + esc(primo.r.descrizione || primo.r.chiave) +
        '</b> → ' + esc(primo.n === null ? 'vuota' : numeroCampoRegola(primo.n)) + '</div>' : '') +
      (PROVA29_STATO.daSalvare.length > 1 ? '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Con il motivo si salvano anche le altre ' +
        (PROVA29_STATO.daSalvare.length - 1) + ' regole cambiate (' + PROVA29_STATO.daSalvare.slice(1).map(function(m) { return esc(m.r.descrizione || m.r.chiave); }).join('; ') +
        '): la prova si rifà per ognuna.</div>' : '') +
      (esito ? '<details style="font-size:12px;margin-bottom:6px"><summary>Dettaglio della prova</summary>' + htmlEsitoProva29(esito) + '</details>' : '');
  }
  var mo = ge('mp29-motivo'); if (mo) mo.value = '';
  openM('m-prova-29');
}

async function salvaRegoleConMotivo29() {
  if (ROLE !== 'titolare') { toast('Solo il titolare può modificare le regole', 'err'); return; }
  var motivo = String(v('mp29-motivo') || '').trim();
  if (motivo.length < 10) { toast('Scrivi il motivo (almeno 10 caratteri)', 'err'); var el = ge('mp29-motivo'); if (el) el.focus(); return; }
  var lista = PROVA29_STATO.daSalvare || [];
  if (!lista.length) { closeM('m-prova-29'); return; }
  var bt = ge('mp29-salva'); if (bt) bt.disabled = true;
  var salvate = 0, forzate = 0, chiavi = [];
  try {
    for (var i = 0; i < lista.length; i++) {
      var m = lista[i];
      var r = await db.rpc('salva_regola_con_motivo', { p_chiave: m.r.chiave, p_valore: m.n, p_motivo: motivo.slice(0, 300), p_nota: PROVA29_STATO.nota });
      if (r.error) { toast('“' + (m.r.descrizione || m.r.chiave) + '”: ' + r.error.message, 'err'); break; }
      salvate++; chiavi.push(m.r.chiave);
      if (r.data && r.data.forzata) forzate++;
    }
  } finally { if (bt) bt.disabled = false; }
  if (salvate) {
    var dopo = typeof testoDopoRegolePrezzi === 'function' ? testoDopoRegolePrezzi(chiavi) : '';
    toast((salvate === 1 ? '1 regola salvata ✓' : salvate + ' regole salvate ✓') +
      (forzate ? ' · prova del 29% forzata con il motivo (nel registro)' : '') + dopo, 'ok');
    var mo = ge('si-regole-motivo'); if (mo) mo.value = '';
  }
  PROVA29_STATO.daSalvare = [];
  closeM('m-prova-29');
  svuotaCacheRegole();
  await loadImp();
}
