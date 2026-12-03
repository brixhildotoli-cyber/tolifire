// =====================================================================
// js/134-fasce-prodotti.js — F16.3: fasce dei prodotti del catalogo
// (pavimento per riga con la provvigione; decisione di Toli T3; vincoli di
// Erika del 03/12/2026; database: sql/94-pavimento-riga-provvigione-fasce).
// Caricare dopo js/14 e js/42, prima di js/19.
//
// - Pagina Catalogo: per i prodotti con la FASCIA ATTIVA (i più venduti:
//   l'elenco lo approva Toli, la accende il titolare) una riga sotto la
//   descrizione con "🏷️ Fascia attiva" e, per titolare e Acquisti, il costo
//   usato: ultimo acquisto, voce di servizio o STIMA dal listino (in giallo,
//   solo avviso). Gli altri prodotti si vedono come oggi.
// - Titolare: bottone "🏷️ Fasce" accanto a "Modifica" → finestra
//   m-fasce-prodotto: fascia attiva sì/no, ultimo costo d'acquisto, unità
//   del prezzo, soglia e famiglia delle grandi quantità, voce di servizio
//   (minuti e materiale), provvigione (sì/no, tipo), "sotto il minimo
//   ammesso"; anteprima delle tre fasce con p = 0 e con la provvigione del
//   tipo (5% forniture e lavori, 10% manutenzione: regole di sql/92 se ci
//   sono). Salvando, i 3 prezzi li scrive il database (trigger di sql/94).
// - Conti: prezziDaCosto, costoProdottoFasce, prezziCatalogo in js/14.
// Senza sql/94 (regola fascia_cliente_perc assente, colonne assenti): niente
// bottone, niente riga, nessuna richiesta in più.
// =====================================================================

const RUOLI_COSTI_CATALOGO = ['titolare', 'commerciale'];

function catalogoHaFasce(p) {
  return !!(p && Object.prototype.hasOwnProperty.call(p, 'fascia_attiva') && typeof fascePronte === 'function' && fascePronte());
}

function euroFasce(n) {
  return (Number(n) || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}

function testoCostoFasce(c, prod) {
  if (!c) return '';
  if (c.fonte === 'servizio') {
    return 'Costo ' + euroFasce(c.costo) + ' (voce di servizio: ' + String(Number(prod.minuti_lavoro) || 0).replace('.', ',') + ' min' +
      (Number(prod.materiale_costo) ? ' + materiale ' + euroFasce(prod.materiale_costo) : '') + ')';
  }
  if (c.fonte === 'ultimo') {
    return 'Costo ' + euroFasce(c.costo) + ' (ultimo acquisto' + (prod.costo_ultimo_il ? ' del ' + fd(String(prod.costo_ultimo_il).slice(0, 10)) : '') + ')';
  }
  return '⚠️ Costo stimato ' + euroFasce(c.costo) + ' (listino meno ' + String(scontoListinoCatalogo()).replace('.', ',') + '%): manca l\'ultimo costo d\'acquisto';
}

// Riga sotto la descrizione nella pagina Catalogo (js/14 loadPaginaCatalogo)
function htmlFasciaProdotto(p) {
  if (!catalogoHaFasce(p) || !p.fascia_attiva) return '';
  let h = '<div style="margin-top:3px;display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:11px">' +
    '<span class="bx bblue" style="font-size:10px">🏷️ Fascia attiva</span>';
  if (Number(p.soglia_gq) > 0) {
    h += '<span style="color:var(--m)">grandi quantità da ' + esc(String(Number(p.soglia_gq)).replace('.', ',')) + ' ' + esc(p.unita_prezzo || p.um || 'pz') +
      (p.famiglia_gq ? ' (famiglia ' + esc(p.famiglia_gq) + ')' : '') + '</span>';
  }
  if (RUOLI_COSTI_CATALOGO.includes(ROLE)) {
    const c = p.costo_fasce !== null && p.costo_fasce !== undefined
      ? { costo: Number(p.costo_fasce), fonte: p.costo_fasce_fonte || costoProdottoFasce(p).fonte }
      : costoProdottoFasce(p);
    h += '<span style="color:' + (c.fonte === 'listino' ? 'var(--a)' : 'var(--m)') + '">' + esc(testoCostoFasce(c, p)) + '</span>';
  }
  return h + '</div>';
}

function bottoneFasceProdotto(p) {
  if (ROLE !== 'titolare' || !catalogoHaFasce(p)) return '';
  return ' <button class="btn sm" type="button" data-id="' + esc(p.id) + '" onclick="apriFasceProdotto(this.dataset.id)">🏷️ Fasce</button>';
}

// ── Finestra del titolare ────────────────────────────────────────────────
let fasceProdottoAperto = null;

function apriFasceProdotto(id) {
  if (ROLE !== 'titolare') { toast('Le fasce dei prodotti le decide il titolare', 'err'); return; }
  const p = (_catalogo || []).find(function(x) { return x.id === id; });
  if (!p || !catalogoHaFasce(p)) return;
  fasceProdottoAperto = p;
  ge('fp-titolo').textContent = p.codice + ' — ' + p.articolo;
  ge('fp-listino').textContent = euroFasce(p.listino_base);
  ge('fp-fascia').checked = !!p.fascia_attiva;
  ge('fp-costo-ultimo').value = p.costo_ultimo !== null && p.costo_ultimo !== undefined ? String(p.costo_ultimo).replace('.', ',') : '';
  ge('fp-unita').value = p.unita_prezzo || '';
  ge('fp-soglia').value = p.soglia_gq !== null && p.soglia_gq !== undefined ? String(p.soglia_gq).replace('.', ',') : '';
  ge('fp-famiglia').value = p.famiglia_gq || '';
  ge('fp-minuti').value = p.minuti_lavoro !== null && p.minuti_lavoro !== undefined ? String(p.minuti_lavoro).replace('.', ',') : '';
  ge('fp-materiale').value = p.materiale_costo !== null && p.materiale_costo !== undefined ? String(p.materiale_costo).replace('.', ',') : '';
  ge('fp-provvigionabile').checked = p.provvigionabile !== false;
  ge('fp-tipo-provvigione').value = p.tipo_provvigione || '';
  ge('fp-sotto-minimo').checked = !!p.sotto_minimo_ammesso;
  anteprimaFasceProdotto();
  openM('m-fasce-prodotto');
}

// numero dal campo (virgola o punto); '' = null; NaN = non valido
function numeroCampoFasce(id) {
  const t = String(v(id) || '').trim().replace(/\s/g, '').replace(',', '.');
  if (!t) return null;
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

function datiFasceProdotto() {
  const p = fasceProdottoAperto || {};
  return Object.assign({}, p, {
    fascia_attiva: ge('fp-fascia').checked,
    costo_ultimo: numeroCampoFasce('fp-costo-ultimo'),
    unita_prezzo: String(v('fp-unita') || '').trim() || null,
    soglia_gq: numeroCampoFasce('fp-soglia'),
    famiglia_gq: String(v('fp-famiglia') || '').trim() || null,
    minuti_lavoro: numeroCampoFasce('fp-minuti'),
    materiale_costo: numeroCampoFasce('fp-materiale'),
    provvigionabile: ge('fp-provvigionabile').checked,
    tipo_provvigione: v('fp-tipo-provvigione') || null,
    sotto_minimo_ammesso: ge('fp-sotto-minimo').checked
  });
}

function provvigioneTipoFasce(d) {
  if (!d.provvigionabile) return 0;
  const chiave = d.tipo_provvigione === 'manutenzione' ? 'provvigione_manutenzione_perc' : 'provvigione_forniture_perc';
  return parametroFasce(chiave) / 100;
}

function anteprimaFasceProdotto() {
  const box = ge('fp-anteprima');
  if (!box) return;
  const d = datiFasceProdotto();
  const errati = ['costo_ultimo', 'soglia_gq', 'minuti_lavoro', 'materiale_costo'].filter(function(k) { return Number.isNaN(d[k]); });
  if (errati.length) { box.innerHTML = '<div class="al2 w">Scrivi i numeri con la virgola, es. 12,50.</div>'; return; }
  const c = costoProdottoFasce(d);
  const f0 = prezziDaCosto(c.costo, 0, { sottoMinimo: d.sotto_minimo_ammesso });
  const pp = provvigioneTipoFasce(d);
  const fp = pp > 0 ? prezziDaCosto(c.costo, pp, { sottoMinimo: d.sotto_minimo_ammesso }) : null;
  const riga = function(t, f) {
    return '<tr><td>' + esc(t) + '</td><td style="text-align:right;white-space:nowrap">' + euroFasce(f.pavimento) + '</td><td style="text-align:right;white-space:nowrap">' + euroFasce(f.grandi_quantita) +
      '</td><td style="text-align:right;white-space:nowrap">' + euroFasce(f.cliente) + '</td><td style="text-align:right;white-space:nowrap">' + euroFasce(f.non_cliente) + '</td></tr>';
  };
  let h = '<div style="font-size:12px;margin-bottom:6px;color:' + (c.fonte === 'listino' ? 'var(--a)' : 'var(--m)') + '">' + esc(testoCostoFasce(c, d)) + '</div>';
  if (c.fonte === 'servizio') {
    h += '<div style="font-size:11px;color:var(--m);margin-bottom:6px">Costo orario della squadra ' + euroFasce(costoOrarioServizio()) +
      ' = (costo giorno × tecnici + mezzo) / (8 ore × resa), dalle Regole.</div>';
  }
  if (!f0) { box.innerHTML = h + '<div class="al2 w">Margine e provvigione troppo alti: controlla le Regole.</div>'; return; }
  h += '<div class="tw"><table style="font-size:12px"><thead><tr><th></th><th style="text-align:right">Prezzo minimo</th><th style="text-align:right">Grandi q.</th>' +
    '<th style="text-align:right">Cliente</th><th style="text-align:right">Non cliente</th></tr></thead><tbody>' +
    riga('Senza provvigione (salvati)', f0) + (fp ? riga('Con provvigione ' + String(Math.round(pp * 1000) / 10).replace('.', ',') + '% (esempio)', fp) : '') +
    '</tbody></table></div>';
  if (!d.fascia_attiva) {
    h += '<div class="al2 i" style="margin-top:6px;font-size:12px">Fascia spenta: i prezzi restano quelli di oggi (cliente ' + euroFasce(d.prezzo_cliente) +
      ', non cliente ' + euroFasce(d.prezzo_non_cliente) + ', grandi q. ' + euroFasce(d.prezzo_grandi_quantita) + ').</div>';
  } else if (Number(d.prezzo_cliente) && Math.abs(Number(d.prezzo_cliente) - f0.cliente) >= 0.005) {
    h += '<div class="al2 w" style="margin-top:6px;font-size:12px">Oggi il prezzo cliente è ' + euroFasce(d.prezzo_cliente) +
      ': salvando diventa ' + euroFasce(f0.cliente) + ' (i DDT e le fatture già fatti non cambiano).</div>';
  }
  box.innerHTML = h;
}

async function salvaFasceProdotto() {
  if (ROLE !== 'titolare') { toast('Le fasce dei prodotti le decide il titolare', 'err'); return; }
  const p = fasceProdottoAperto;
  if (!p) return;
  const d = datiFasceProdotto();
  const nomi = { costo_ultimo: 'Ultimo costo d\'acquisto', soglia_gq: 'Soglia grandi quantità', minuti_lavoro: 'Minuti di lavoro', materiale_costo: 'Costo del materiale' };
  for (const k of Object.keys(nomi)) {
    if (Number.isNaN(d[k])) { toast(nomi[k] + ': scrivi un numero, es. 12,50', 'err'); return; }
  }
  if (d.soglia_gq !== null && !(d.soglia_gq > 0)) { toast('Soglia grandi quantità: lascia vuoto o scrivi un numero sopra 0', 'err'); return; }
  if (d.provvigionabile && !d.tipo_provvigione) { toast('Scegli il tipo di provvigione (o togli la spunta "Si paga la provvigione")', 'err'); return; }
  const payload = {
    fascia_attiva: d.fascia_attiva, costo_ultimo: d.costo_ultimo, unita_prezzo: d.unita_prezzo, soglia_gq: d.soglia_gq,
    famiglia_gq: d.famiglia_gq, minuti_lavoro: d.minuti_lavoro, materiale_costo: d.materiale_costo,
    provvigionabile: d.provvigionabile, tipo_provvigione: d.tipo_provvigione, sotto_minimo_ammesso: d.sotto_minimo_ammesso,
    aggiornato_il: new Date().toISOString()
  };
  const btn = ge('fp-salva');
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.from('prodotti_catalogo').update(payload).eq('id', p.id)
      .select('id,prezzo_cliente,prezzo_non_cliente,prezzo_grandi_quantita,fascia_attiva');
    if (error) { toast('Errore: ' + error.message, 'err'); return; }
    const r = (data || [])[0];
    if (!r) { toast('Il prodotto non è stato salvato (solo il titolare cambia il catalogo)', 'err'); return; }
    closeM('m-fasce-prodotto');
    // F16.4 (js/135, sql/95): costo cambiato oltre la soglia = messaggio con i preventivi da rivalidare
    if (typeof avvisoDopoCambioCosto === 'function') setTimeout(function() { avvisoDopoCambioCosto(p, d.costo_ultimo).catch(function(e) { console.warn(e); }); }, 2500);
    toast(r.fascia_attiva
      ? 'Fasce salvate: grandi q. ' + euroFasce(r.prezzo_grandi_quantita) + ', cliente ' + euroFasce(r.prezzo_cliente) + ', non cliente ' + euroFasce(r.prezzo_non_cliente)
      : 'Salvato: fascia spenta, prezzi invariati', 'ok');
    _catalogo = [];
    loadPaginaCatalogo();
  } finally {
    if (btn) btn.disabled = false;
  }
}
