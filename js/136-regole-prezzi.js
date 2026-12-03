// =====================================================================
// js/136-regole-prezzi.js — F16.5: regole dei prezzi (chiavi del piano dei
// prezzi; decisioni di Toli E11, E12, E4; vincoli di Erika del 03/12/2026;
// database: sql/96-regole-prezzi). Caricare dopo js/135 e prima di js/19.
//
// Le chiavi stanno nella tabella regole di sql/62 (Impostazioni > Regole,
// le cambia solo il titolare, registro delle modifiche): qui solo i CONTI
// che ne derivano, mostrati al titolare.
// - Riquadro "🧮 Conti delle regole dei prezzi" in cima alle Regole
//   (si-regole-conti): costo orario di una persona = costo_operaio_giorno /
//   (giornata_prezzo_ore × resa) (UNA sola chiave del costo, E11), con il
//   mezzo, con 2 tecnici, prezzo minimo di un'ora al margine minimo, tariffa
//   fatturata di Soglie e tariffe, esempio delle fasce di una voce di
//   servizio (solo con sql/94). Si aggiorna mentre il titolare scrive, prima
//   di salvare (es. resa da 85 a 75: 22,06 → 25,00 €/ora).
// - Sotto "Tariffa oraria standard" in Soglie e tariffe: il costo orario
//   calcolato, SOLO COME INFORMAZIONE. La tariffa fatturata (35 €, la usano
//   js/43 e le bozze di fattura) resta quella scritta: il calcolo non torna
//   35 (vincolo di Erika: le bozze danno gli stessi importi di oggi).
// - Dopo "💾 Salva regole" (js/10): testo in più nel messaggio quando le
//   fasce dei prodotti accesi si sono ricalcolate (lo fa il database,
//   trigger di sql/96). La prova automatica del 29% (F16.38, non ancora
//   fatta) la lancia il database a ogni modifica: se rifiuta, js/10 mostra
//   il suo messaggio e la regola non si salva.
// Senza sql/96 (regola giornata_prezzo_ore assente): riquadro e riga
// nascosti, nessuna richiesta in più; il sito resta com'era.
// =====================================================================

// Valori di partenza (gli stessi di sql/62, sql/94 e sql/96)
var REGOLE_PREZZI_BASE = {
  costo_operaio_giorno: 150, costo_mezzo_giorno: 30, resa_lavoro_perc: 85, giornata_prezzo_ore: 8,
  margine_minimo_totale: 29, fascia_grandi_quantita_perc: 3, fascia_cliente_perc: 15,
  fascia_non_cliente_perc: 30, prezzo_minimo_voce: 3
};
// Regole che entrano nel conto delle fasce dei prodotti accesi (stesse del
// trigger trg_regole_prezzi_dopo_modifica di sql/96)
var REGOLE_FASCE_RICALCOLO = ['costo_operaio_giorno', 'costo_mezzo_giorno', 'resa_lavoro_perc', 'tecnici_voce_servizio',
  'giornata_prezzo_ore', 'sconto_listino_fornitore_perc', 'margine_minimo_totale', 'prezzo_minimo_voce',
  'fascia_grandi_quantita_perc', 'fascia_cliente_perc', 'fascia_non_cliente_perc'];
var MINUTI_ESEMPIO_SERVIZIO = 10;

// sql/96 eseguito? Dalla regola giornata_prezzo_ore (regole lette al login)
function regolePrezziPronte() {
  return !!(typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe.giornata_prezzo_ore);
}

// Valore per i conti: dal campo della pagina Regole se il titolare lo sta
// cambiando (e il numero è valido), altrimenti la regola salvata, altrimenti
// il valore di partenza.
function valoreRegolaPrezzi(chiave, daiCampi) {
  if (daiCampi) {
    var el = ge('reg-' + chiave);
    if (el) {
      var t = testoNumeroRegola(el.value);
      if (t !== '') { var n = Number(t); if (isFinite(n)) return n; }
    }
  }
  var riga = typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe ? REGOLE_STATO.righe[chiave] : null;
  var v = riga ? numeroRegola(riga.valore) : null;
  return v !== null ? v : REGOLE_PREZZI_BASE[chiave];
}

// Gemella di costo_orario_regole di sql/96 (4 decimali):
// (costo operaio × tecnici [+ mezzo]) / (giornata × resa)
function costoOrarioRegole(tecnici, conMezzo, daiCampi) {
  var t = Math.max(Number(tecnici) || 1, 1);
  var giorno = valoreRegolaPrezzi('costo_operaio_giorno', daiCampi);
  var mezzo = conMezzo === false ? 0 : valoreRegolaPrezzi('costo_mezzo_giorno', daiCampi);
  var ore = Math.max(valoreRegolaPrezzi('giornata_prezzo_ore', daiCampi), 1);
  var resa = Math.max(valoreRegolaPrezzi('resa_lavoro_perc', daiCampi), 1);
  return Math.round((giorno * t + mezzo) / (ore * resa / 100) * 10000) / 10000;
}

// numeroIt è quella di js/122
function euroOra(n) {
  return Number(n || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €/ora';
}

// Tutti i conti in un oggetto (daiCampi = valori scritti nella pagina)
function contiRegolePrezzi(daiCampi) {
  var margine = valoreRegolaPrezzi('margine_minimo_totale', daiCampi);
  var c = {
    giorno: valoreRegolaPrezzi('costo_operaio_giorno', daiCampi),
    mezzo: valoreRegolaPrezzi('costo_mezzo_giorno', daiCampi),
    ore: valoreRegolaPrezzi('giornata_prezzo_ore', daiCampi),
    resa: valoreRegolaPrezzi('resa_lavoro_perc', daiCampi),
    margine: margine,
    orario: costoOrarioRegole(1, false, daiCampi),
    orarioMezzo: costoOrarioRegole(1, true, daiCampi),
    orario2: costoOrarioRegole(2, true, daiCampi),
    minimoOra: null,
    tariffa: (typeof IMPOSTAZIONI !== 'undefined' && IMPOSTAZIONI && IMPOSTAZIONI.tariffa_oraria_standard !== null && IMPOSTAZIONI.tariffa_oraria_standard !== undefined)
      ? Number(IMPOSTAZIONI.tariffa_oraria_standard) : null,
    servizio: null
  };
  var den = 1 - margine / 100;
  if (den > 0.05) c.minimoOra = Math.round(c.orarioMezzo / den * 100) / 100;
  // Esempio delle fasce (stessa formula di fasce_prodotto di sql/94, p = 0)
  if (typeof fascePronte === 'function' && fascePronte() && den > 0.05 && typeof arrotondaEccesso10Cent === 'function') {
    var costo = Math.round(MINUTI_ESEMPIO_SERVIZIO / 60 * c.orarioMezzo * 10000) / 10000;
    var pav = Number((costo / den).toFixed(6));
    var minimo = valoreRegolaPrezzi('prezzo_minimo_voce', daiCampi);
    var fascia = function(k) { return Math.max(arrotondaEccesso10Cent(pav * (1 + valoreRegolaPrezzi(k, daiCampi) / 100)), minimo); };
    c.servizio = {
      costo: costo,
      grandi_quantita: fascia('fascia_grandi_quantita_perc'),
      cliente: fascia('fascia_cliente_perc'),
      non_cliente: fascia('fascia_non_cliente_perc')
    };
  }
  return c;
}

var FASCE_ACCESE_CONTEGGIO = { n: null, letto: 0 };
async function contaProdottiFasciaAttiva() {
  if (!(typeof fascePronte === 'function' && fascePronte())) return null;
  if (FASCE_ACCESE_CONTEGGIO.n !== null && Date.now() - FASCE_ACCESE_CONTEGGIO.letto < 60000) return FASCE_ACCESE_CONTEGGIO.n;
  try {
    var r = await db.from('prodotti_catalogo').select('id', { count: 'exact', head: true }).eq('fascia_attiva', true);
    if (r.error) return null;
    FASCE_ACCESE_CONTEGGIO.n = r.count || 0;
    FASCE_ACCESE_CONTEGGIO.letto = Date.now();
    return FASCE_ACCESE_CONTEGGIO.n;
  } catch (e) { return null; }
}

// Disegna il riquadro (e la riga di Soglie e tariffe) con i valori scritti
function disegnaContiRegolePrezzi() {
  var box = ge('si-regole-conti');
  var riga = ge('si-tariffa-calcolata');
  if (!regolePrezziPronte() || ROLE !== 'titolare') {
    if (box) { box.style.display = 'none'; box.innerHTML = ''; }
    if (riga) { riga.style.display = 'none'; riga.innerHTML = ''; }
    return;
  }
  var c = contiRegolePrezzi(true);
  var sotto = c.tariffa !== null && c.minimoOra !== null && c.tariffa < c.minimoOra;
  if (riga) {
    riga.style.display = 'block';
    riga.innerHTML = 'Costo orario calcolato dalle Regole: <b>' + esc(euroOra(c.orario)) + '</b> a persona, ' + esc(euroOra(c.orarioMezzo)) +
      ' con il mezzo. Solo informazione: la tariffa scritta qui è quella che va in fattura e non cambia da sola.';
  }
  if (!box) return;
  var html = '<div style="font-weight:600;margin-bottom:4px">🧮 Conti delle regole dei prezzi</div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Si aggiornano mentre scrivi, prima di salvare.</div>' +
    '<div>👷 Costo orario di una persona: <b>' + esc(euroOra(c.orario)) + '</b> = ' + esc(numeroIt(c.giorno)) + ' € / (' +
      esc(numeroIt(c.ore)) + ' h × ' + esc(numeroIt(c.resa)) + '%)</div>' +
    '<div>🚐 Con il mezzo (' + esc(numeroIt(c.mezzo)) + ' €/giorno): <b>' + esc(euroOra(c.orarioMezzo)) + '</b> · 2 tecnici con il mezzo: ' + esc(euroOra(c.orario2)) + '</div>' +
    (c.minimoOra !== null ? '<div>📏 Prezzo minimo di un\'ora con il mezzo (margine ' + esc(numeroIt(c.margine)) + '%): <b>' + esc(euroOra(c.minimoOra)) + '</b></div>' : '') +
    (c.tariffa !== null ? '<div>🧾 Tariffa oraria fatturata (Soglie e tariffe, bozze di fattura): <b>' + esc(euroOra(c.tariffa)) + '</b>, resta quella scritta</div>' : '') +
    (sotto ? '<div class="al2 w" style="margin-top:6px">La tariffa fatturata è sotto il prezzo minimo calcolato: decidi tu se cambiarla in Soglie e tariffe.</div>' : '');
  if (c.servizio) {
    html += '<div>🏷️ Voce di servizio da ' + MINUTI_ESEMPIO_SERVIZIO + ' minuti (costo ' + esc(euro(c.servizio.costo)) + '): grandi quantità <b>' +
      esc(euro(c.servizio.grandi_quantita)) + '</b> · cliente <b>' + esc(euro(c.servizio.cliente)) + '</b> · non cliente <b>' +
      esc(euro(c.servizio.non_cliente)) + '</b></div>' +
      '<div id="si-regole-conti-fasce" style="font-size:12px;color:var(--m)"></div>';
  }
  html += '<div style="font-size:12px;color:var(--m);margin-top:6px">Il diritto di uscita e le visite useranno questi stessi numeri. Ogni salvataggio delle regole dei prezzi rifà da solo i conti che ne dipendono.</div>';
  box.className = 'al2 i';
  box.style.display = 'block';
  box.innerHTML = html;
  if (c.servizio) {
    contaProdottiFasciaAttiva().then(function(n) {
      var el = ge('si-regole-conti-fasce');
      if (el && n !== null) el.textContent = n === 0
        ? 'Nessun prodotto del catalogo ha la fascia attiva: oggi questi prezzi non si applicano a niente.'
        : (n === 1 ? '1 prodotto ha' : n + ' prodotti hanno') + ' la fascia attiva: i loro prezzi si ricalcolano da soli quando salvi.';
    });
  }
}

// Chiamata da mostraRegoleImpostazioni (js/10) dopo aver disegnato le regole
function mostraContiRegolePrezzi() {
  var lista = ge('si-regole');
  if (lista && !lista.dataset.contiPrezzi) {
    lista.dataset.contiPrezzi = '1';
    lista.addEventListener('input', function(ev) {
      if (ev.target && ev.target.id && ev.target.id.indexOf('reg-') === 0) disegnaContiRegolePrezzi();
    });
  }
  disegnaContiRegolePrezzi();
}

// Chiamata da salvaRegoleImpostazioni (js/10): testo in più del messaggio
function testoDopoRegolePrezzi(chiaviSalvate) {
  if (!regolePrezziPronte() || !Array.isArray(chiaviSalvate)) return '';
  if (!(typeof fascePronte === 'function' && fascePronte())) return '';
  var tocca = chiaviSalvate.some(function(k) { return REGOLE_FASCE_RICALCOLO.indexOf(k) >= 0; });
  if (!tocca) return '';
  FASCE_ACCESE_CONTEGGIO.n = null;
  return ' · fasce dei prodotti accesi ricalcolate';
}
