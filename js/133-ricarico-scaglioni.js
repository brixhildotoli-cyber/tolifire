// =====================================================================
// js/133-ricarico-scaglioni.js — F16.1: prezzo a scaglioni progressivi sul
// COSTO TOTALE del preventivo, riserva imprevisti 3% e blocco del margine
// 29% dopo la provvigione (decisioni di Toli E4, E3, E12, G1, G2; scelte di
// Erika del 03/12/2026; database: sql/92-ricarico-minimo-41-blocco-margine).
//
// Conti (gli stessi del database, in centesimi esatti):
//   costo totale       = round(Σ quantità × costo di TUTTE le voci, 2)
//   riserva imprevisti = costo × 3% (interna, MAI nel PDF del cliente: è il
//                        budget della squadra di F18.12)
//   ricarico a tranche = 70% sui primi 2.000 € di costo con la riserva, 55%
//                        da 2.000 a 10.000, 45% da 10.000 a 50.000, 41% oltre
//                        (impostazioni.ricarico_scaglioni, solo il titolare)
//   pavimento          = costo con riserva / (1 − 29% − provvigione)
//                        (provvigione del venditore del cliente: 5%
//                        straordinari e forniture, 10% contratti di
//                        manutenzione, 0 senza venditore)
//   prezzo proposto    = il maggiore dei due; "📈 Applica prezzi a scaglioni"
//                        lo ripartisce sulle voci in proporzione al costo
//                        (Acquisti poi può cambiare voce per voce)
//   margine            = (imponibile dopo gli sconti − costo con riserva −
//                        provvigione) / imponibile
// Blocco SOLO sul totale (E3): sotto il minimo "Genera PDF cliente" e
// "Invia a titolare e rappresentante" si fermano (lo rifiuta anche il
// database, trigger di sql/92); il titolare sblocca con il motivo
// (finestra m-sblocco-margine), Acquisti chiede lo sblocco (decisione al
// titolare). Righe sotto il minimo: solo avviso giallo; categorie: F16.48.
// Preventivi GIÀ FATTI prima di sql/92 (controllo false, scelta di Erika del
// 03/12): riquadro e bottone solo come informazione, mai bloccati; i prezzi
// cambiano solo se Acquisti preme lui il bottone.
// Senza sql/92 tutto come prima (nessuna richiesta: il sito lo sa dalla regola
// riserva_imprevisti_perc, letta con le regole al login): ricaricoFornituraDaCosto per la
// proposta (la funzione resta in js/18c finché Toli non dice di toglierla),
// nessun riquadro, nessun blocco.
// Le 3 regole nuove (riserva_imprevisti_perc, provvigione_forniture_perc,
// provvigione_manutenzione_perc) NON sono in REGOLE_PREDEFINITE di js/01:
// senza sql/92 comparirebbero nelle Regole del titolare e salvarle darebbe
// errore; i valori arrivano da parametri_ricarico_scaglioni().
// La sola fornitura dei prodotti con fascia attiva (F16.3, T3) usa le sue
// fasce: js/14 prezziDaCosto, js/42 (DDT), js/134 (sql/94).
// =====================================================================

let ricaricoScaglioniDisponibile = null;   // null = non si sa ancora
let parametriRicaricoScaglioni = null;     // { scaglioni, riserva_perc, margine_minimo, ... }
let ricaricoPreventivoAperto = null;       // riepilogo del database del preventivo nell'editor
let azioneDopoSbloccoMargine = null;       // azione da rifare dopo lo sblocco del titolare

function erroreFunzioneAssente(error) {
  return !!error && ['PGRST202', '42883'].includes(String(error.code || ''));
}

async function verificaRicaricoScaglioniDisponibile() {
  if (ricaricoScaglioniDisponibile !== null) return ricaricoScaglioniDisponibile;
  // Senza chiamate in errore: le regole (lette al login) hanno
  // riserva_imprevisti_perc solo dopo sql/92; senza, niente RPC (nessun 404).
  try {
    if (typeof caricaRegole === 'function') {
      await caricaRegole(false);
      if (REGOLE_STATO.disponibili === true && REGOLE_STATO.righe && !REGOLE_STATO.righe.riserva_imprevisti_perc) {
        ricaricoScaglioniDisponibile = false;
        return false;
      }
    }
  } catch (e) { /* si prova con la RPC */ }
  try {
    const { data, error } = await db.rpc('parametri_ricarico_scaglioni');
    if (error) {
      if (erroreFunzioneAssente(error)) ricaricoScaglioniDisponibile = false;
      return false;
    }
    parametriRicaricoScaglioni = data || null;
    ricaricoScaglioniDisponibile = !!data;
  } catch (e) {
    return false;
  }
  return ricaricoScaglioniDisponibile;
}

// Riepilogo del database per il preventivo aperto nell'editor (solo Acquisti
// e titolare: leggono i costi). Dà aliquota del venditore, sblocco, margine
// minimo; il resto il sito lo ricalcola dalle voci mentre si scrive.
async function caricaRicaricoScaglioniPreventivo(preventivoId) {
  ricaricoPreventivoAperto = null;
  if (!preventivoId || !['commerciale', 'titolare'].includes(ROLE)) return null;
  if (!(await verificaRicaricoScaglioniDisponibile())) return null;
  const { data, error } = await db.rpc('riepilogo_prezzo_preventivo', { p_preventivo: preventivoId });
  if (error) {
    if (erroreFunzioneAssente(error)) ricaricoScaglioniDisponibile = false;
    else console.warn('Prezzo a scaglioni:', error.message);
    return null;
  }
  ricaricoPreventivoAperto = Object.assign({ preventivoId: preventivoId }, data || {});
  return ricaricoPreventivoAperto;
}

function ricaricoScaglioniAttivoEditor() {
  return !!(ricaricoPreventivoAperto && ricaricoPreventivoAperto.preventivoId === currentPreventivoId &&
    ricaricoPreventivoAperto.scaglioni);
}

// ── Conti in centesimi esatti (come Postgres: metà lontano dallo zero) ──
function divisioneArrotondataBig(a, b) {
  const neg = (a < 0n) !== (b < 0n);
  const aa = a < 0n ? -a : a;
  const bb = b < 0n ? -b : b;
  let q = aa / bb;
  if ((aa % bb) * 2n >= bb) q += 1n;
  return neg ? -q : q;
}
// percentuale (max 2 decimali) in centesimi di percento
function centesimiPercento(perc) {
  return BigInt(Math.round(Number(perc || 0) * 100));
}
// round(centesimi × perc / 100) in centesimi
function centesimiPerPercento(centesimi, perc) {
  return Number(divisioneArrotondataBig(BigInt(centesimi) * centesimiPercento(perc), 10000n));
}

// Ricarico a tranche (centesimi): come ricarico_progressivo di sql/92
function trancheRicaricoScaglioni(costoCent, scaglioni) {
  const righe = [];
  let da = 0;
  let somma = 0n; // centesimi × centesimi di percento
  for (const s of (scaglioni || [])) {
    if (costoCent <= da) break;
    const a = s.fino_a === null || s.fino_a === undefined ? null : Math.round(Number(s.fino_a) * 100);
    const fino = a === null ? costoCent : Math.min(costoCent, a);
    const base = fino - da;
    const parziale = BigInt(base) * centesimiPercento(s.ricarico);
    somma += parziale;
    righe.push({ da: da / 100, a: a === null ? null : a / 100, ricarico_perc: Number(s.ricarico), base: base / 100,
      ricarico: Number(divisioneArrotondataBig(parziale, 10000n)) / 100 });
    if (a === null) break;
    da = a;
  }
  return { righe: righe, ricaricoCent: Number(divisioneArrotondataBig(somma, 10000n)) };
}

// Calcolo completo (twin di calcolo_prezzo_preventivo di sql/92).
// parametri: { scaglioni, riserva_perc, margine_minimo, provvigione_perc, sblocco_fino_a }
function calcoloPrezzoScaglioni(voci, totale, parametri) {
  const p = parametri || {};
  const costoCent = centesimiSommaProdottiPreventivo((voci || []).map(function(v) {
    return [numeroPreventivo(v.quantita), numeroPreventivo(v.costo_unitario)];
  }));
  const riservaCent = centesimiPerPercento(costoCent, p.riserva_perc);
  const crCent = costoCent + riservaCent;
  const t = trancheRicaricoScaglioni(crCent, p.scaglioni);
  const prezzoScaglioniCent = crCent + t.ricaricoCent;
  const m = Number(p.margine_minimo || 0);
  const pr = Number(p.provvigione_perc || 0);
  const resto = 10000n - centesimiPercento(m) - centesimiPercento(pr);
  const pavimentoCent = resto > 0n ? Number(divisioneArrotondataBig(BigInt(crCent) * 10000n, resto)) : null;
  const propostoCent = Math.max(prezzoScaglioniCent, pavimentoCent || 0);
  const totCent = centesimiDiPreventivo(totale);
  const provCent = centesimiPerPercento(totCent, pr);
  const margCent = totCent - crCent - provCent;
  const perc = totCent > 0 ? Number(divisioneArrotondataBig(BigInt(margCent) * 10000n, BigInt(totCent))) / 100 : null;
  const sblocco = p.sblocco_fino_a === null || p.sblocco_fino_a === undefined ? null : Number(p.sblocco_fino_a);
  const soglia = sblocco !== null ? Math.min(sblocco, m) : m;
  return {
    costo: costoCent / 100,
    riserva_perc: Number(p.riserva_perc || 0),
    riserva: riservaCent / 100,
    costo_con_riserva: crCent / 100,
    tranche: t.righe,
    ricarico_scaglioni: t.ricaricoCent / 100,
    ricarico_medio: crCent > 0 ? Math.round(t.ricaricoCent * 10000 / crCent) / 100 : null,
    prezzo_scaglioni: prezzoScaglioniCent / 100,
    margine_minimo: m,
    provvigione_perc: pr,
    pavimento: pavimentoCent === null ? null : pavimentoCent / 100,
    prezzo_proposto: propostoCent / 100,
    comanda: (pavimentoCent || 0) > prezzoScaglioniCent ? 'pavimento' : 'scaglioni',
    totale: totCent / 100,
    provvigione: provCent / 100,
    margine: margCent / 100,
    margine_perc: perc,
    sblocco_fino_a: sblocco,
    soglia: soglia,
    // preventivo fatto prima di sql/92 (controllo false): solo informazione
    bloccato: p.controllo !== false && costoCent > 0 && (perc === null || perc < soglia)
  };
}

function parametriEditorScaglioni() {
  const r = ricaricoPreventivoAperto || {};
  return {
    scaglioni: r.scaglioni, riserva_perc: r.riserva_perc, margine_minimo: r.margine_minimo,
    provvigione_perc: r.provvigione_perc, sblocco_fino_a: r.sblocco_fino_a, controllo: r.controllo
  };
}

// Imponibile del preventivo nell'editor, dopo tutti gli sconti (sql/258, 309)
function imponibileEditorScaglioni() {
  const somma = totaleVociClientePreventivo(vociPreventivoDati);
  return typeof imponibileConScontiPreventivo === 'function'
    ? imponibileConScontiPreventivo(somma, vociPreventivoDati, scontoPreventivoEditor)
    : somma;
}

function calcoloEditorScaglioni() {
  if (!ricaricoScaglioniAttivoEditor()) return null;
  return calcoloPrezzoScaglioni(vociPreventivoDati, imponibileEditorScaglioni(), parametriEditorScaglioni());
}

function percTestoScaglioni(n, decimali) {
  if (n === null || n === undefined || !isFinite(n)) return '—';
  return Number(n).toLocaleString('it-IT', { minimumFractionDigits: 0, maximumFractionDigits: decimali === undefined ? 2 : decimali }) + '%';
}

// ── Proposta: il prezzo del totale ripartito sulle voci ───────────────
// Le voci con costo 0 restano come sono. Prezzi unitari al centesimo; la
// differenza di arrotondamento va sulla voce più costosa con quantità 1
// (altrimenti si arrotonda in su: mai sotto il prezzo proposto).
function applicaPrezziScaglioniPreventivo() {
  const c = calcoloEditorScaglioni();
  if (!c) return applicaRicaricoFornitura();
  if (!(c.costo > 0)) {
    toast('Inserisci prima i costi delle voci', 'err');
    return;
  }
  registraStatoUndoPreventivo('scaglioni-' + Date.now());
  const conCosto = vociPreventivoDati.filter(function(v) { return numeroPreventivo(v.costo_unitario) > 0 && numeroPreventivo(v.quantita) > 0; });
  const fattore = c.prezzo_proposto / c.costo;
  conCosto.forEach(function(v) {
    v.prezzo_unitario = centesimiDiPreventivo(numeroPreventivo(v.costo_unitario) * fattore) / 100;
  });
  const sommaCent = function() {
    return centesimiSommaProdottiPreventivo(conCosto.map(function(v) { return [numeroPreventivo(v.quantita), v.prezzo_unitario]; }));
  };
  const obiettivo = Math.round(c.prezzo_proposto * 100);
  let differenza = obiettivo - sommaCent();
  if (differenza !== 0 && conCosto.length) {
    const ordinate = conCosto.slice().sort(function(a, b) {
      return numeroPreventivo(b.quantita) * numeroPreventivo(b.costo_unitario) - numeroPreventivo(a.quantita) * numeroPreventivo(a.costo_unitario);
    });
    const unoSolo = ordinate.find(function(v) { return numeroPreventivo(v.quantita) === 1; });
    if (unoSolo && Math.round(unoSolo.prezzo_unitario * 100) + differenza >= 0) {
      unoSolo.prezzo_unitario = (Math.round(unoSolo.prezzo_unitario * 100) + differenza) / 100;
    } else if (differenza > 0) {
      const v = ordinate[0];
      v.prezzo_unitario = (Math.round(v.prezzo_unitario * 100) + Math.ceil(differenza / numeroPreventivo(v.quantita))) / 100;
    }
  }
  disegnaVociPreventivo();
  toast('Prezzi a scaglioni: costo ' + euroPreventivo(c.costo) + ' + riserva ' + euroPreventivo(c.riserva) +
    ' → prezzo proposto ' + euroPreventivo(c.prezzo_proposto) +
    (c.comanda === 'pavimento' ? ' (pavimento del margine)' : ' (ricarico medio ' + percTestoScaglioni(c.ricarico_medio, 1) + ')') +
    '. Salva il preventivo per confermare.', 'ok');
}

// Prezzo di una voce nuova (quotazione del fornitore, js/18b) con il
// fattore del preventivo intero; null = scaglioni non attivi.
function prezzoVoceScaglioni(costoAggiunto) {
  if (!ricaricoScaglioniAttivoEditor()) return null;
  const voci = vociPreventivoDati.concat([{ quantita: 1, costo_unitario: numeroPreventivo(costoAggiunto) }]);
  const c = calcoloPrezzoScaglioni(voci, 0, parametriEditorScaglioni());
  if (!(c.costo > 0)) return null;
  return Math.ceil(numeroPreventivo(costoAggiunto) * c.prezzo_proposto / c.costo * 100 - 1e-6) / 100;
}

function etichettaBottoneRicaricoPreventivo() {
  const c = calcoloEditorScaglioni();
  if (c) return '📈 Applica prezzi a scaglioni' + (c.costo > 0 ? ' (' + euroPreventivo(c.prezzo_proposto) + ')' : '');
  return null;
}

// ── Avviso sulla riga (E3: solo avviso) ────────────────────────────────
function htmlAvvisoRigaScaglioni(voce) {
  const r = ricaricoScaglioniAttivoEditor() ? ricaricoPreventivoAperto : null;
  if (!r) return '';
  const costo = totaleVocePreventivo(voce, 'costo');
  const vendita = totaleVocePreventivo(voce, 'vendita');
  if (!(costo > 0)) return '';
  const costoConRiserva = costo * (1 + Number(r.riserva_perc || 0) / 100);
  const marg = vendita > 0 ? (vendita - costoConRiserva - vendita * Number(r.provvigione_perc || 0) / 100) / vendita * 100 : null;
  if (marg !== null && marg >= Number(r.margine_minimo || 0)) return '';
  return '<div class="pvv-avviso-riga-scaglioni" style="font-size:12px;color:#854F0B;background:#FEF3C7;border-radius:6px;padding:4px 8px;margin-top:6px">' +
    '⚠️ Riga sotto il ' + percTestoScaglioni(r.margine_minimo) + ' (con riserva e provvigione: ' + percTestoScaglioni(marg, 1) +
    '): è solo un avviso, conta il margine del totale.</div>';
}

// ── Riquadro del riepilogo nell'editor ─────────────────────────────────
function htmlRiepilogoRicaricoScaglioni() {
  const c = calcoloEditorScaglioni();
  if (!c) return '';
  const r = ricaricoPreventivoAperto;
  const riga = function(etichetta, valore, stile) {
    return '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:3px 0;font-size:13px;' + (stile || '') + '">' +
      '<span>' + etichetta + '</span><span>' + valore + '</span></div>';
  };
  const tranche = c.tranche.map(function(t) {
    const tratto = t.a === null
      ? 'oltre ' + euroPreventivo(t.da)
      : (t.da > 0 ? 'da ' + euroPreventivo(t.da) + ' a ' + euroPreventivo(t.a) : 'fino a ' + euroPreventivo(t.a));
    return riga('&nbsp;&nbsp;· ' + tratto + ' al ' + percTestoScaglioni(t.ricarico_perc) +
      ' <span style="color:var(--m)">(su ' + euroPreventivo(t.base) + ')</span>', euroPreventivo(t.ricarico), 'color:var(--m)');
  }).join('');
  const venditore = c.provvigione_perc > 0
    ? 'Provvigione del venditore ' + percTestoScaglioni(c.provvigione_perc)
    : 'Provvigione (nessun venditore sul cliente)';
  let stato = '';
  const diPrima = r.controllo === false;
  if (diPrima) {
    stato = '<div class="al2 i" style="margin-top:8px;font-size:12px">ℹ️ Preventivo fatto prima delle nuove regole del margine: questi conti sono solo un\'informazione, nessun blocco' +
      (c.costo > 0 && c.margine_perc !== null && c.margine_perc < c.margine_minimo ? ' (oggi sarebbe sotto il minimo del ' + percTestoScaglioni(c.margine_minimo) + ')' : '') + '.</div>';
  } else if (r.pdf_esterno) {
    stato = '<div class="al2 i" style="margin-top:8px;font-size:12px">PDF esterno del titolare: i prezzi sono quelli del suo file, nessun blocco.</div>';
  } else if (c.costo > 0 && c.bloccato) {
    stato = '<div class="al2 e" style="margin-top:8px;font-size:13px">🔒 Margine ' + percTestoScaglioni(c.margine_perc) +
      ' sotto il minimo del ' + percTestoScaglioni(c.soglia) + ' (dopo la provvigione): <b>📄 Genera PDF cliente</b> e <b>📤 Invia</b> sono bloccati. ' +
      'Alza i prezzi (anche con <b>📈 Applica prezzi a scaglioni</b>) o ' + (r.puo_sbloccare ? 'sblocca il margine con il motivo.' : 'chiedi lo sblocco al titolare.') + '</div>';
  } else if (c.costo > 0) {
    stato = '<div style="margin-top:6px;font-size:12px;color:var(--g,#15803d)">✅ Sopra il minimo del ' + percTestoScaglioni(c.soglia) + ' dopo la provvigione</div>';
  }
  let sblocco = '';
  if (r.sblocco_fino_a !== null && r.sblocco_fino_a !== undefined) {
    sblocco = '<div class="al2 w" style="margin-top:8px;font-size:12px">🔓 Sblocco del titolare: margine ammesso fino al <b>' +
      percTestoScaglioni(r.sblocco_fino_a) + '</b>' +
      (r.sblocco_da_nome ? ' · da ' + esc(r.sblocco_da_nome) : '') +
      (r.sblocco_il ? ' il ' + esc(new Date(r.sblocco_il).toLocaleString('it-IT')) : '') +
      (r.sblocco_motivo ? '<br>Motivo: ' + esc(r.sblocco_motivo) : '') +
      '<br>Vale finché il margine resta sopra questo valore.</div>';
  }
  const bottoni = [];
  if (diPrima) {
    // nessuno sblocco: il preventivo non si blocca
  } else if (r.puo_sbloccare && c.costo > 0 && !r.pdf_esterno) {
    bottoni.push('<button class="btn sm" type="button" onclick="apriSbloccoMargine()">🔓 ' +
      (r.sblocco_fino_a !== null && r.sblocco_fino_a !== undefined ? 'Cambia o togli lo sblocco' : 'Sblocca il margine') + '</button>');
  } else if (ROLE === 'commerciale' && c.bloccato && !r.pdf_esterno) {
    bottoni.push('<button class="btn sm" type="button" onclick="apriSbloccoMargine()">🙋 Chiedi lo sblocco al titolare</button>');
  }
  return '<div style="margin-top:12px;padding:10px 12px;border:1px solid var(--bo);border-radius:8px">' +
    '<div style="font-size:13px;font-weight:700;margin-bottom:6px">💶 Prezzo a scaglioni e margine <span style="font-weight:400;color:var(--m)">(interno: il cliente vede solo i prezzi delle voci)</span></div>' +
    riga('Costo totale delle voci', euroPreventivo(c.costo)) +
    riga('Riserva imprevisti ' + percTestoScaglioni(c.riserva_perc) + ' <span style="color:var(--m)">(budget della squadra, mai nel PDF)</span>', euroPreventivo(c.riserva)) +
    riga('<b>Costo con la riserva</b>', '<b>' + euroPreventivo(c.costo_con_riserva) + '</b>') +
    riga('Ricarico a scaglioni (medio ' + percTestoScaglioni(c.ricarico_medio, 1) + ')', euroPreventivo(c.ricarico_scaglioni)) +
    tranche +
    riga('Prezzo a scaglioni', euroPreventivo(c.prezzo_scaglioni)) +
    riga('Pavimento: margine ' + percTestoScaglioni(c.margine_minimo) + ' dopo la provvigione del ' + percTestoScaglioni(c.provvigione_perc), c.pavimento === null ? '—' : euroPreventivo(c.pavimento)) +
    riga('<b>Prezzo proposto</b> <span style="color:var(--m)">(' + (c.comanda === 'pavimento' ? 'comanda il pavimento' : 'comandano gli scaglioni') + ')</span>', '<b>' + euroPreventivo(c.prezzo_proposto) + '</b>', 'border-top:1px solid var(--bo);margin-top:4px;padding-top:6px') +
    riga('Imponibile attuale' + (haScontiPreventivoEditor() ? ' (dopo gli sconti)' : ''), euroPreventivo(c.totale)) +
    riga(venditore, '− ' + euroPreventivo(c.provvigione)) +
    riga('<b>Margine dopo la provvigione</b>', '<b>' + euroPreventivo(c.margine) + ' (' + percTestoScaglioni(c.margine_perc) + ')</b>',
      c.bloccato ? 'color:var(--r)' : '') +
    stato + sblocco +
    (bottoni.length ? '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">' + bottoni.join('') + '</div>' : '') +
    '</div>';
}

function aggiornaRiepilogoRicaricoScaglioni() {
  const box = ge('pvv-ricarico-scaglioni');
  if (box) box.innerHTML = htmlRiepilogoRicaricoScaglioni();
  const etichetta = etichettaBottoneRicaricoPreventivo();
  if (etichetta) {
    document.querySelectorAll('.pvv-bottone-ricarico').forEach(function(b) { b.textContent = etichetta; });
  }
}

// ── Controllo prima del PDF e dell'invio (js/18e) ─────────────────────
// true = si può andare avanti (o sql/92 non c'è); false = fermo, con la
// finestra dello sblocco aperta. "azione" = funzione da rifare dopo lo
// sblocco del titolare.
async function controllaMarginePrimaDiPdf(preventivoId, cosa, azione) {
  if (!preventivoId || !['commerciale', 'titolare'].includes(ROLE)) return true;
  if (!(await verificaRicaricoScaglioniDisponibile())) return true;
  const dati = await caricaRicaricoScaglioniPreventivo(preventivoId);
  if (!dati) return true; // non letto: decide il database (trigger)
  if (dati.pdf_esterno || !dati.bloccato) return true;
  aggiornaRiepilogoRicaricoScaglioni();
  azioneDopoSbloccoMargine = typeof azione === 'function' ? azione : null;
  apriSbloccoMargine(cosa === 'invio'
    ? 'Invio fermato: il margine è sotto il minimo.'
    : 'PDF per il cliente non generato: il margine è sotto il minimo.');
  return false;
}

// ── Finestra dello sblocco (titolare) / richiesta (Acquisti) ──────────
function apriSbloccoMargine(motivoApertura) {
  const r = ricaricoPreventivoAperto;
  if (!r || !ge('m-sblocco-margine')) return;
  const c = calcoloEditorScaglioni() || r;
  const salvato = r; // il database decide sui valori salvati
  const titolare = !!r.puo_sbloccare;
  ge('sbm-titolo').textContent = titolare ? '🔓 Sblocco del margine' : '🙋 Chiedi lo sblocco del margine';
  ge('sbm-spiegazione').innerHTML =
    (motivoApertura ? '<b>' + esc(motivoApertura) + '</b><br>' : '') +
    'Margine del preventivo salvato: <b>' + percTestoScaglioni(salvato.margine_perc) + '</b> dopo la provvigione del ' +
    percTestoScaglioni(salvato.provvigione_perc) + ' (imponibile ' + euroPreventivo(salvato.totale) + ', costo con la riserva ' +
    euroPreventivo(salvato.costo_con_riserva) + '). Minimo: <b>' + percTestoScaglioni(salvato.margine_minimo) + '</b>.' +
    (c !== r && c.margine_perc !== salvato.margine_perc ? '<br><span style="color:var(--m)">Nell\'editor ci sono modifiche non salvate (margine ' + percTestoScaglioni(c.margine_perc) + '): conta quello salvato.</span>' : '');
  ge('sbm-campo-fino').style.display = titolare ? '' : 'none';
  ge('sbm-togli').style.display = titolare && r.sblocco_fino_a !== null && r.sblocco_fino_a !== undefined ? '' : 'none';
  ge('sbm-conferma').textContent = titolare ? (azioneDopoSbloccoMargine ? '🔓 Sblocca e continua' : '🔓 Sblocca') : '🙋 Manda la richiesta al titolare';
  // Proposta solo se il margine salvato è già sotto il minimo: sopra (es.
  // prima dello sconto del rappresentante) il campo resta vuoto, altrimenti
  // il numero proposto verrebbe rifiutato (sblocco solo sotto il minimo).
  const sottoMinimo = salvato.margine_perc !== null && salvato.margine_perc !== undefined &&
    Number(salvato.margine_perc) < Number(salvato.margine_minimo);
  const proposta = sottoMinimo ? Math.floor(Number(salvato.margine_perc) * 100) / 100 : '';
  ge('sbm-fino').value = proposta === '' ? '' : String(proposta).replace('.', ',');
  if (titolare && !sottoMinimo) {
    ge('sbm-spiegazione').innerHTML += '<br>Il margine oggi è sopra il minimo: scrivi sotto fino a che margine accetti di scendere ' +
      '(es. per lo sconto che chiede il rappresentante).';
  }
  ge('sbm-motivo').value = '';
  ge('sbm-motivo').placeholder = titolare ? 'Es. cliente storico, gara con prezzo di riferimento' : 'Perché serve: es. concorrenza, cliente che porta altri lavori';
  openM('m-sblocco-margine');
}

async function confermaSbloccoMargine(togli) {
  const r = ricaricoPreventivoAperto;
  if (!r) return;
  const motivo = String(ge('sbm-motivo').value || '').trim();
  const bottone = ge('sbm-conferma');
  if (r.puo_sbloccare) {
    let fino = null;
    if (!togli) {
      fino = Number(String(ge('sbm-fino').value || '').replace(/\s/g, '').replace(',', '.'));
      if (!isFinite(fino) || String(ge('sbm-fino').value || '').trim() === '') { toast('Scrivi fino a che margine (%) vale lo sblocco', 'err'); return; }
      if (fino >= Number(r.margine_minimo)) { toast('Scrivi un margine sotto il ' + percTestoScaglioni(r.margine_minimo) + ' (es. ' + Math.max(0, Math.floor(Number(r.margine_minimo)) - 5) + '): fin lì lo sblocco vale', 'err'); return; }
      if (motivo.length < 3) { toast('Scrivi il motivo dello sblocco', 'err'); return; }
    } else if (!confirm('Togliere lo sblocco del margine? Sotto il minimo PDF e invio si fermeranno di nuovo.')) {
      return;
    }
    bottone.disabled = true;
    const { data, error } = await db.rpc('sblocca_margine_preventivo', { p_preventivo: r.preventivoId, p_fino_a: togli ? null : fino, p_motivo: togli ? null : motivo });
    bottone.disabled = false;
    if (error) { toast('Sblocco non riuscito: ' + error.message, 'err'); return; }
    ricaricoPreventivoAperto = Object.assign({ preventivoId: r.preventivoId }, data || {});
    closeM('m-sblocco-margine');
    aggiornaRiepilogoRicaricoScaglioni();
    toast(togli ? 'Sblocco tolto' : 'Margine sbloccato fino al ' + percTestoScaglioni(fino), 'ok');
    const azione = azioneDopoSbloccoMargine;
    azioneDopoSbloccoMargine = null;
    if (!togli && azione) await azione();
    return;
  }
  if (motivo.length < 3) { toast('Scrivi perché serve lo sblocco', 'err'); return; }
  bottone.disabled = true;
  const { error } = await db.rpc('chiedi_sblocco_margine_preventivo', { p_preventivo: r.preventivoId, p_motivo: motivo });
  bottone.disabled = false;
  if (error) { toast('Richiesta non mandata: ' + error.message, 'err'); return; }
  azioneDopoSbloccoMargine = null;
  closeM('m-sblocco-margine');
  toast('Richiesta di sblocco mandata al titolare: quando sblocca, rifai 📄 Genera PDF cliente', 'ok');
}

// ── Impostazioni: scaglioni del ricarico (solo il titolare) ───────────
let scaglioniImpostazioniBozza = null;

async function mostraRicaricoScaglioniImpostazioni() {
  const card = ge('si-ricarico-card');
  if (!card) return;
  if (ROLE !== 'titolare') { card.style.display = 'none'; return; }
  ricaricoScaglioniDisponibile = null;
  if (!(await verificaRicaricoScaglioniDisponibile())) { card.style.display = 'none'; return; }
  card.style.display = '';
  scaglioniImpostazioniBozza = JSON.parse(JSON.stringify(parametriRicaricoScaglioni.scaglioni || []));
  disegnaScaglioniImpostazioni();
}

function disegnaScaglioniImpostazioni() {
  const box = ge('si-ricarico');
  if (!box) return;
  const s = scaglioniImpostazioniBozza || [];
  const p = parametriRicaricoScaglioni || {};
  const numero = function(x) { return x === null || x === undefined ? '' : String(x).replace('.', ','); };
  const righe = s.map(function(sc, i) {
    const ultima = i === s.length - 1;
    const da = i === 0 ? 0 : s[i - 1].fino_a;
    return '<div class="si-scaglione" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid var(--bo)">' +
      '<span style="min-width:150px;font-size:13px">' + (ultima ? 'oltre ' + euroPreventivo(da) : 'da ' + euroPreventivo(da) + ' fino a') + '</span>' +
      (ultima ? '' : '<input type="text" inputmode="decimal" style="width:110px" value="' + esc(numero(sc.fino_a)) + '" oninput="scaglioniImpostazioniBozza[' + i + '].fino_a = leggiImportoPreventivo(this.value)" onblur="disegnaScaglioniImpostazioni()"> €') +
      '<span style="font-size:13px">ricarico</span><input type="text" inputmode="decimal" style="width:80px" value="' + esc(numero(sc.ricarico)) + '" oninput="scaglioniImpostazioniBozza[' + i + '].ricarico = leggiImportoPreventivo(this.value)" onblur="disegnaScaglioniImpostazioni()"> %' +
      (s.length > 1 && !ultima ? '<button class="btn sm" type="button" style="color:var(--r)" onclick="togliScaglioneImpostazioni(' + i + ')">✖</button>' : '') +
      '</div>';
  }).join('');
  const esempi = [2000, 10300, 20000, 60000].map(function(costo) {
    const t = trancheRicaricoScaglioni(Math.round(costo * 100), s);
    const ric = t.ricaricoCent / 100;
    return '<li>costo con la riserva ' + euroPreventivo(costo) + ' → prezzo a scaglioni ' + euroPreventivo(costo + ric) +
      ' (ricarico medio ' + percTestoScaglioni(Math.round(ric * 10000 / costo) / 100, 1) + ')</li>';
  }).join('');
  box.innerHTML = righe +
    '<div style="margin-top:8px"><button class="btn sm" type="button" onclick="aggiungiScaglioneImpostazioni()">+ Aggiungi uno scaglione</button></div>' +
    '<div style="font-size:12px;color:var(--m);margin-top:10px">Esempi con questi scaglioni:<ul style="margin:4px 0 0 18px">' + esempi + '</ul></div>' +
    '<div class="al2 i" style="margin-top:10px;font-size:12px">Riserva imprevisti <b>' + percTestoScaglioni(p.riserva_perc) + '</b>, margine minimo <b>' +
    percTestoScaglioni(p.margine_minimo) + '</b> dopo la provvigione (venditore <b>' + percTestoScaglioni(p.provvigione_forniture_perc) +
    '</b> su straordinari e forniture, <b>' + percTestoScaglioni(p.provvigione_manutenzione_perc) + '</b> sui contratti di manutenzione): si cambiano in <b>📏 Regole</b> qui sotto (gruppo Margini).</div>';
}

function aggiungiScaglioneImpostazioni() {
  const s = scaglioniImpostazioniBozza || [];
  const penultimo = s.length > 1 ? Number(s[s.length - 2].fino_a) : 0;
  s.splice(Math.max(s.length - 1, 0), 0, { fino_a: (penultimo || 0) + 10000, ricarico: s.length ? Number(s[s.length - 1].ricarico) : 40 });
  disegnaScaglioniImpostazioni();
}

function togliScaglioneImpostazioni(i) {
  (scaglioniImpostazioniBozza || []).splice(i, 1);
  disegnaScaglioniImpostazioni();
}

async function salvaRicaricoScaglioniImpostazioni() {
  if (ROLE !== 'titolare') { toast('Gli scaglioni li cambia solo il titolare', 'err'); return; }
  const s = (scaglioniImpostazioniBozza || []).map(function(sc, i, tutti) {
    return { fino_a: i === tutti.length - 1 ? null : Number(sc.fino_a), ricarico: Number(sc.ricarico) };
  });
  let prima = 0;
  for (let i = 0; i < s.length; i++) {
    if (!(isFinite(s[i].ricarico) && s[i].ricarico >= 0 && s[i].ricarico <= 500)) { toast('Scaglione ' + (i + 1) + ': ricarico da 0 a 500%', 'err'); return; }
    if (i < s.length - 1) {
      if (!(isFinite(s[i].fino_a) && s[i].fino_a > prima)) { toast('Scaglione ' + (i + 1) + ': "fino a" deve essere più grande del precedente', 'err'); return; }
      prima = s[i].fino_a;
    }
  }
  if (!s.length) { toast('Serve almeno uno scaglione', 'err'); return; }
  if (!confirm('Salvare i nuovi scaglioni? Valgono per le prossime proposte di prezzo di tutti i preventivi.')) return;
  const { data, error } = await db.from('impostazioni').update({ ricarico_scaglioni: s }).eq('id', 1).select('ricarico_scaglioni');
  if (error) { toast('Scaglioni non salvati: ' + error.message, 'err'); return; }
  if (!data || !data.length) { toast('Scaglioni non salvati: permesso negato', 'err'); return; }
  ricaricoScaglioniDisponibile = null;
  await mostraRicaricoScaglioniImpostazioni();
  toast('Scaglioni del ricarico salvati', 'ok');
}
