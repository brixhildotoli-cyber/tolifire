// =====================================================================
// F23.5 — CONSUNTIVO E MARGINE REALE DELLA COMMESSA (con sql/374).
// Caricare dopo js/26 (scheda commessa) e prima di 19-init.js.
// Riquadro «📊 Consuntivo e margine reale» (#cmd-consuntivo, scheda
// «Commessa e documenti») SOLO per il titolare (e l'informatico, che ha
// ROLE 'titolare'): prezzi d'acquisto e margini mai a capo tecnico,
// tecnico, rappresentante, ingegnere (MD2); anche il database rifiuta gli
// altri ruoli (consuntivo_commessa: 42501, «Entra come» compreso).
// Previsto (preventivo + lavori extra accettati) contro reale: ordini ai
// fornitori non annullati, consumabili e noli, ore dei dipendenti dal
// giornale × costo giorno uomo delle Regole (costo_operaio_giorno /
// ore della giornata), SAL dei subappaltatori. Margine previsto e reale,
// scostamento per area e CAUSALI scritte qui dalle aree (sopra
// SOGLIA_CAUSALE_* lo scostamento diventa una riga). Le fatture dei
// fornitori collegate (sql/373, abbinamento CA.26) si vedono solo come
// controllo: il costo è già nell'ordine e nel SAL.
// Solo lettura, nessun bottone nuovo nei flussi, nessun blocco: margine
// reale sotto la regola margine_minimo_totale = avviso giallo.
// Senza sql/374 (consuntivo_commessa_attivo assente) il riquadro non c'è.
// =====================================================================

let consuntivoCommessaAttivo = null;   // null = da verificare (sql/374)

const SOGLIA_CAUSALE_EURO = 50;      // scostamento minimo per scrivere la causale
const SOGLIA_CAUSALE_PERC = 5;       // ... e almeno questa % del previsto
const NOMI_AREA_CONSUNTIVO = {
  materiali: '📦 Materiali (ordini ai fornitori)',
  consumabili_noli: '🧰 Consumabili e noli',
  manodopera: '👷 Manodopera (squadra e subappalti)'
};

async function verificaConsuntivoCommessaDisponibile() {
  if (consuntivoCommessaAttivo !== null) return consuntivoCommessaAttivo;
  try {
    const { data, error } = await db.rpc('consuntivo_commessa_attivo');
    consuntivoCommessaAttivo = !error && data === true;
  } catch (e) {
    consuntivoCommessaAttivo = false;
  }
  return consuntivoCommessaAttivo;
}

async function caricaConsuntivoCommessa(commessa) {
  const box = ge('cmd-consuntivo');
  if (!box) return;
  box.innerHTML = '';
  if (!commessa || ROLE !== 'titolare' || !(await verificaConsuntivoCommessaDisponibile())) return;
  box.innerHTML = '<div class="card"><div class="load">Caricamento del consuntivo...</div></div>';
  const { data, error } = await db.rpc('consuntivo_commessa', { p_commessa_id: commessa.id });
  if (typeof commessaApertaId !== 'undefined' && commessaApertaId && commessaApertaId !== commessa.id) return;
  if (error) {
    // 42501: ruolo cambiato con «Entra come»: il riquadro non si mostra
    box.innerHTML = error.code === '42501' ? '' :
      '<div class="card"><div class="al2 e">Errore del consuntivo: ' + esc(error.message) + '</div></div>';
    return;
  }
  box.innerHTML = htmlConsuntivoCommessa(commessa, data || {});
}

function percConsuntivo(p) {
  return p === null || p === undefined ? '—' : String(Number(p).toFixed(1)).replace('.', ',') + '%';
}

function numeroConsuntivo(n, dec) {
  return (Number(n) || 0).toLocaleString('it-IT', { maximumFractionDigits: dec === undefined ? 1 : dec });
}

function scostamentoConsuntivo(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) < 0.005) return '<span style="color:var(--m)">0</span>';
  // costo reale sopra il previsto = rosso (il margine scende), sotto = verde
  return '<span style="color:' + (v > 0 ? 'var(--r)' : 'var(--g)') + ';font-weight:600">' + (v > 0 ? '+' : '−') + esc(euro(Math.abs(v))) + '</span>';
}

// Causali degli scostamenti, in parole, dalle aree e dai conteggi.
function causaliConsuntivo(d) {
  const p = d.previsto || {}, r = d.reale || {}, par = d.parametri || {};
  const out = [];
  (d.aree || []).forEach(function(a) {
    const s = Number(a.scostamento) || 0, prev = Number(a.previsto) || 0;
    if (Math.abs(s) < SOGLIA_CAUSALE_EURO || (prev > 0 && Math.abs(s) / prev * 100 < SOGLIA_CAUSALE_PERC)) return;
    const piu = s > 0;
    let perche = '';
    if (a.area === 'materiali') {
      perche = prev === 0 ? 'nel preventivo non c\'erano materiali' :
        piu ? 'ordinato più del previsto (prezzi d\'acquisto o quantità diversi, materiale aggiunto)' : 'ordinato meno del previsto (prezzi migliori o materiale non ancora ordinato)';
    } else if (a.area === 'consumabili_noli') {
      perche = prev === 0 ? 'consumabili e noli chiesti dal cantiere non previsti nel preventivo' :
        piu ? 'più consumabili o noli del previsto (anche proroghe dei noli)' : 'meno consumabili e noli del previsto';
    } else if (a.area === 'manodopera') {
      const gg = Number(r.giorni_uomo) || 0, ggStima = (Number(p.ore_stimate) || 0) / (Number(par.giornata_ore) || 8);
      perche = (gg ? numeroConsuntivo(gg, 2) + ' giorni uomo' + (ggStima ? ' contro ' + numeroConsuntivo(ggStima, 2) + ' stimati' : '') : 'nessuna ora dei dipendenti') +
        (Number(r.subappalti_sal) ? ', subappalti ' + euro(r.subappalti_sal) : '') +
        (prev === 0 ? ' (nel preventivo non c\'era manodopera)' : '');
    }
    out.push('<b>' + esc(NOMI_AREA_CONSUNTIVO[a.area] || a.area) + '</b>: ' + (piu ? '+' : '−') + esc(euro(Math.abs(s))) + ' rispetto al previsto. ' + esc(perche.charAt(0).toUpperCase() + perche.slice(1)) + '.');
  });
  const oreStima = Number(p.ore_stimate) || 0, ore = Number(r.ore) || 0;
  if (oreStima > 0 && ore > oreStima * 1.1) out.push('⏱️ Ore dei dipendenti oltre la stima delle lavorazioni: ' + esc(numeroConsuntivo(ore)) + ' contro ' + esc(numeroConsuntivo(oreStima)) + '.');
  if (Number(p.n_extra) > 0) out.push('➕ ' + esc(String(p.n_extra)) + ' lavor' + (Number(p.n_extra) === 1 ? 'o extra accettato' : 'i extra accettati') + ' (' + esc(euro(p.ricavo_extra)) + ' di ricavo): già nel previsto.');
  return out;
}

function htmlConsuntivoCommessa(commessa, d) {
  const p = d.previsto || {}, r = d.reale || {}, par = d.parametri || {}, ff = d.fatture_fornitori || {};
  const chiusa = ['fine_lavori', 'chiusa'].includes(commessa.stato);
  const aree = (d.aree || []).map(function(a) {
    return '<tr style="border-top:0.5px solid var(--bo)"><td>' + esc(NOMI_AREA_CONSUNTIVO[a.area] || a.area) + '</td>' +
      '<td style="text-align:right">' + esc(euro(a.previsto)) + '</td><td style="text-align:right">' + esc(euro(a.reale)) + '</td>' +
      '<td style="text-align:right">' + scostamentoConsuntivo(a.scostamento) + '</td></tr>';
  }).join('');
  const dettagli = [
    '📦 ' + esc(String(r.n_ordini || 0)) + ' ordini ai fornitori non annullati: ' + esc(euro(r.ordini)) +
      (Number(r.n_ordini_da_approvare) ? ' (di cui ' + esc(String(r.n_ordini_da_approvare)) + ' da approvare)' : ''),
    '🧰 ' + esc(String(r.n_spese || 0)) + ' consumabili e noli: ' + esc(euro(r.spese)),
    '👷 ' + esc(numeroConsuntivo(r.ore)) + ' ore dei dipendenti = ' + esc(numeroConsuntivo(r.giorni_uomo, 2)) + ' giorni uomo × ' +
      esc(euro(par.costo_operaio_giorno)) + ' (giornata di ' + esc(numeroConsuntivo(par.giornata_ore)) + ' ore, Regole) = ' + esc(euro(r.costo_ore)),
    '🤝 Subappalti: SAL maturati ' + esc(euro(r.subappalti_sal)) + ' su ' + esc(euro(r.subappalti_ordinato)) + ' ordinati' +
      (Number(r.ore_subappaltatori) ? ' · ' + esc(numeroConsuntivo(r.ore_subappaltatori)) + ' ore dei subappaltatori nel giornale (pagate con il SAL)' : ''),
    '💶 Fatturato al cliente finora: ' + esc(euro(d.fatturato_cliente)) + ' (imponibile, note di credito tolte)'
  ];
  if (ff.disponibili) {
    dettagli.push('🧾 Fatture dei fornitori collegate: ' + esc(String(ff.n || 0)) + ' — sugli ordini ' + esc(euro(ff.ordini)) +
      ', dei subappaltatori ' + esc(euro(ff.subappalti)) + ' (controllo: il costo è già negli ordini e nei SAL)');
  }
  const avvisi = [];
  if (Number(r.ore_da_confermare)) avvisi.push(esc(numeroConsuntivo(r.ore_da_confermare)) + ' ore del giornale ancora da confermare: non sono contate.');
  if (Number(r.n_spese_senza_costo)) avvisi.push(esc(String(r.n_spese_senza_costo)) + ' consumabili o noli senza costo: contati a 0 € finché Acquisti non scrive il costo.');
  if (Number(r.subappalti_ordinato) > Number(r.subappalti_sal) + 0.005) avvisi.push('Ai subappaltatori restano ' + esc(euro(Number(r.subappalti_ordinato) - Number(r.subappalti_sal))) + ' ordinati non ancora a SAL: il costo reale crescerà.');
  if (ff.disponibili && Number(ff.ordini) > Number(r.ordini) + 0.005) avvisi.push('Le fatture dei fornitori sugli ordini superano l\'ordinato: controlla i prezzi.');
  if (ff.disponibili && Number(ff.subappalti) > Number(r.subappalti_sal) + 0.005) avvisi.push('Le fatture dei subappaltatori superano i SAL registrati.');
  const minimo = typeof leggiRegolaSubito === 'function' ? Number(leggiRegolaSubito('margine_minimo_totale')) : NaN;
  const sottoMinimo = isFinite(minimo) && r.margine_perc !== null && r.margine_perc !== undefined && Number(r.margine_perc) < minimo;
  const causali = causaliConsuntivo(d);
  const riga = function(titolo, x) {
    const m = Number(x.margine) || 0;
    return '<div style="flex:1;min-width:150px;padding:8px;border:0.5px solid var(--bo);border-radius:8px">' +
      '<div style="font-size:12px;color:var(--m)">' + titolo + '</div>' +
      '<div style="font-size:18px;font-weight:700;color:' + (m < 0 ? 'var(--r)' : 'inherit') + '">' + esc(euro(m)) + ' <span style="font-size:13px">(' + esc(percConsuntivo(x.margine_perc)) + ')</span></div>' +
      '<div style="font-size:12px">Ricavo ' + esc(euro(x.ricavo)) + ' · Costo ' + esc(euro(x.costo)) + '</div></div>';
  };
  return '<div class="card">' +
    '<div style="font-size:14px;font-weight:700;margin-bottom:4px">📊 Consuntivo e margine reale</div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">' + (chiusa
      ? 'Costi reali della commessa contro il preventivo. Lo vedi solo tu.'
      : 'Costi reali FINO A OGGI contro il preventivo (la commessa è in corso). Lo vedi solo tu.') + '</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap">' + riga('Margine previsto', p) + riga(chiusa ? 'Margine reale' : 'Margine reale finora', r) + '</div>' +
    (sottoMinimo ? '<div class="al2 w" style="margin-top:8px">Margine reale sotto il minimo delle Regole (' + esc(percConsuntivo(minimo)) + ').</div>' : '') +
    '<div style="overflow-x:auto;margin-top:8px"><table style="width:100%;font-size:12px;border-collapse:collapse">' +
      '<tr style="color:var(--m);text-align:left"><th>Area</th><th style="text-align:right">Previsto</th><th style="text-align:right">Reale</th><th style="text-align:right">Scostamento</th></tr>' +
      aree +
      '<tr style="border-top:0.5px solid var(--bo);font-weight:700"><td>Totale costi</td><td style="text-align:right">' + esc(euro(p.costo)) + '</td>' +
      '<td style="text-align:right">' + esc(euro(r.costo)) + '</td><td style="text-align:right">' + scostamentoConsuntivo((Number(r.costo) || 0) - (Number(p.costo) || 0)) + '</td></tr>' +
    '</table></div>' +
    '<div style="margin-top:8px;font-size:13px"><b>Causali degli scostamenti</b>' +
      (causali.length ? '<ul style="margin:4px 0 0 18px;padding:0">' + causali.map(function(c) { return '<li style="font-size:12px">' + c + '</li>'; }).join('') + '</ul>'
        : '<div style="font-size:12px;color:var(--m)">Nessuno scostamento importante (sotto ' + esc(euro(SOGLIA_CAUSALE_EURO)) + ' o il ' + SOGLIA_CAUSALE_PERC + '% del previsto).</div>') +
    '</div>' +
    (avvisi.length ? '<div class="al2 w" style="margin-top:8px">' + avvisi.join('<br>') + '</div>' : '') +
    '<details style="margin-top:8px"><summary style="font-size:12px;cursor:pointer">▾ Da dove vengono i numeri</summary>' +
      '<div style="font-size:12px;margin-top:4px">' + dettagli.map(function(x) { return '<div>' + x + '</div>'; }).join('') +
      '<div style="color:var(--m);margin-top:4px">Previsto: costo delle voci del preventivo (quantità × costo) e dei lavori extra accettati; ricavo = imponibile della commessa + extra accettati.</div></div>' +
    '</details>' +
  '</div>';
}
