// =====================================================================
// js/153-costo-arrivato-offerta.js — F16.13: quantità normalizzate e costo
// «arrivato in cantiere» delle offerte dei fornitori. Database:
// sql/313-costo-arrivato-offerta (sopra sql/241 di F16.10). Caricare dopo
// js/148 e js/152 (avvolge le loro funzioni) e prima di js/19.
//
// Cosa fa (solo Acquisti = commerciale e titolare, solo con sql/313):
// - calcolaCostoArrivatoOfferta(testata, righe, opzioni): GEMELLA JS di
//   costo_arrivato_offerta di sql/313, stessi passi e stessi arrotondamenti
//   (stessi totali al centesimo): per riga quantità da comprare (fattore di
//   conversione, confezioni intere, minimo della riga, eccedenza), merce e
//   quota delle spese (solo da leggere); per l'offerta merce, spese,
//   integrazione al minimo d'ordine, aumento (fisso, %, clausola aperta =
//   % prudenziale delle Regole), trasporto non indicato stimato (media delle
//   ultime 5 spese di trasporto del fornitore, se no il valore delle
//   Regole), scarico nostro stimato, cambio e scorporo IVA;
// - nel riquadro di ogni fornitore (riga «📋 Dettaglio per posizione» di
//   js/148) la riga «🚚 Arrivato in cantiere» letta dal database;
// - nella finestra «📋 Dettaglio per posizione» (js/148) e in «📥 Inserisci
//   offerta» (js/152), sotto il totale, il riquadro del costo arrivato che
//   si aggiorna mentre si scrive; in «Altri dati della posizione» di js/148
//   i campi «Contenuto della confezione» e «Quantità minima della riga» e il
//   «Fattore di conversione» (prima «Pezzi per confezione»: ora vale
//   «quante unità richieste in 1 unità offerta», es. 206 kg per fusto).
// Le Regole nuove (gruppo «offerte», solo titolare) le mostra la sezione
// Regole di Impostazioni (js/10) con il nome del gruppo messo qui.
// NIENTE cambia nei flussi: prezzo offerto, stati, salvataggio e avvisi di
// js/148/152 restano quelli; qui solo letture e un riquadro in più.
// Senza sql/313: nessun riquadro, nessun campo, una sola chiamata RPC di
// controllo (404) per Acquisti e titolare.
// =====================================================================

const CA = { attivo: null, media: {}, mediaPer: null };
if (typeof GRUPPI_REGOLE === 'object' && GRUPPI_REGOLE && !GRUPPI_REGOLE.offerte) GRUPPI_REGOLE.offerte = '🚚 Offerte dei fornitori: costo arrivato e tolleranze';
const CA_PREDEFINITI = {
  offerte_aumento_prudenziale_perc: 3, offerte_trasporto_stimato_euro: 90,
  offerte_scarico_interno_euro: 37.5, offerte_validita_predefinita_gg: 30
};
// stessa tabella di unita_offerta_normalizzata (sql/313)
const CA_UNITA = {
  pz: ['pz', 'pezzi', 'pezzo', 'n', 'nr', 'num', 'cad', 'cadauno', 'cadauna', 'pc', 'pcs'],
  kg: ['kg', 'kgs', 'chili', 'chilo', 'chilogrammi', 'chilogrammo'],
  lt: ['lt', 'l', 'ltr', 'litri', 'litro'],
  m2: ['m2', 'mq', 'm²', 'metriquadri', 'metroquadro'],
  ml: ['ml', 'm', 'mt', 'metri', 'metro', 'metrilineari', 'metrolineare'],
  corpo: ['corpo', 'acorpo', 'ac'],
  confezione: ['confezione', 'confezioni', 'conf', 'cf', 'scatola', 'scatole', 'fusto', 'fusti', 'bobina', 'bobine',
    'rotolo', 'rotoli', 'sacco', 'sacchi', 'cartone', 'cartoni', 'latta', 'latte', 'secchio', 'secchi']
};

const puoCostoArrivato = function() { return typeof ROLE !== 'undefined' && (ROLE === 'commerciale' || ROLE === 'titolare'); };

async function verificaCostoArrivatoDisponibile() {
  if (!puoCostoArrivato()) return false;
  if (CA.attivo !== null) return CA.attivo;
  try {
    const { data, error } = await db.rpc('costo_arrivato_offerte_attivo');
    CA.attivo = !error && data === true;
  } catch (e) { CA.attivo = false; }
  return CA.attivo;
}

function unitaOffertaNormalizzata(u) {
  const t = String(u === null || u === undefined ? '' : u).trim().replace(/[ .']/g, '').toLowerCase();
  if (t === '') return null;
  for (const k of Object.keys(CA_UNITA)) if (CA_UNITA[k].indexOf(t) >= 0) return k;
  return t;
}
// round() di Postgres (metà lontano dallo zero), senza gli errori dei decimali binari
function arrotCA(n, d) {
  if (n === null || n === undefined || typeof n !== 'number' || !isFinite(n)) return null;
  const s = n < 0 ? -1 : 1;
  const a = Math.abs(n);
  return s * Number(Math.round(Number(a.toFixed(Math.min(d + 6, 20)) + 'e' + d)) + 'e-' + d);
}
function numCA(x) {
  if (x === null || x === undefined || x === '') return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
}
function nettoCA(r) {
  const listino = numCA(r.prezzo_listino);
  if (listino !== null && !r.netto_diretto) {
    const f = typeof fattoreScontoOfferta === 'function' ? fattoreScontoOfferta(r.sconto_testo) : 1;
    return f === null ? null : arrotCA(listino * f, 4);
  }
  return numCA(r.prezzo_netto);
}

// Gemella di costo_arrivato_offerta (sql/313). opz: { parametri: {
// aumento_prudenziale_perc, trasporto_stimato, scarico_interno, validita_gg },
// media_trasporto (null = nessuno storico), righeScelte (id, null = tutte),
// oggi ('AAAA-MM-GG') }
function calcolaCostoArrivatoOfferta(t, righe, opz) {
  t = t || {}; opz = opz || {};
  const par = Object.assign({ aumento_prudenziale_perc: 3, trasporto_stimato: 90, scarico_interno: 37.5, validita_gg: 30 }, opz.parametri || {});
  const scelte = Array.isArray(opz.righeScelte) ? opz.righeScelte : null;
  const valuta = String(t.valuta || 'EUR').toUpperCase();
  const div = t.prezzi_iva ? 1 + (numCA(t.aliquota_iva) || 0) / 100 : 1;
  const cam = valuta !== 'EUR' ? numCA(t.cambio) : 1;
  const conv = function(x) { return cam === null ? null : arrotCA(x / div * cam, 2); };
  const aCorpo = t.tipo_prezzo === 'a_corpo';
  const calc = [];
  const avvisi = [];
  let merce = null, completa = true, confrontabile = true;
  const nonConfr = [], senzaPrezzo = [], qDiversa = [], eccedenze = [];
  (righe || []).forEach(function(r) {
    const inclusa = scelte === null ? (r.quotata !== false && !r.in_piu) : scelte.indexOf(r.id) >= 0;
    const ru = unitaOffertaNormalizzata(r.richiesta_unita), uo = unitaOffertaNormalizzata(r.unita);
    const stessa = ru === null || uo === null || ru === uo;
    const rq = numCA(r.richiesta_quantita), qo = numCA(r.quantita), netto = nettoCA(r);
    const cont = numCA(r.confezione_contenuto), qmin = numCA(r.quantita_minima);
    let f = null, fabb = null, c = null, qta = null, merceRiga = null, stato = 'ok';
    if (!inclusa) {
      stato = scelte !== null ? 'non_scelta' : (r.quotata === false ? 'non_quotata' : 'in_piu');
    } else if (aCorpo) {
      stato = 'a_corpo';
    } else {
      f = stessa ? 1 : numCA(r.fattore_conversione);
      if (rq !== null && f !== null) fabb = arrotCA(rq / f, 6);
      else if (qo !== null) fabb = qo;
      if (fabb !== null) {
        c = cont !== null && cont > 0 ? cont : (uo === 'confezione' ? 1 : null);
        if (c !== null) qta = Math.ceil(arrotCA(fabb / c, 6)) * c;
        else if (uo === 'pz' || uo === 'corpo') qta = Math.ceil(arrotCA(fabb, 6));
        else qta = arrotCA(fabb, 3);
        if ((qmin || 0) > qta) {
          qta = qmin;
          if (c !== null) qta = Math.ceil(arrotCA(qta / c, 6)) * c;
        }
        qta = arrotCA(qta, 3);
        if (netto !== null) merceRiga = arrotCA(netto * qta, 2);
      }
      if (fabb === null) stato = 'senza_quantita';
      else if (f === null && rq !== null) stato = 'non_confrontabile';
      else if (netto === null) stato = 'senza_prezzo';
      if (fabb === null || netto === null) completa = false;
      if (netto === null) senzaPrezzo.push(r.codice_posizione);
      if (f === null && rq !== null) { confrontabile = false; nonConfr.push(r.codice_posizione); }
      if (merceRiga !== null) merce = (merce || 0) + merceRiga;
    }
    calc.push({
      id: r.id || null, codice_posizione: r.codice_posizione, inclusa: inclusa, stato: stato,
      unita: uo, unita_richiesta: ru, quantita_richiesta: rq, quantita_offerta: qo,
      fattore: f, confezione: r.confezione || null, confezione_contenuto: c, quantita_minima: qmin,
      fabbisogno: fabb, quantita_acquisto: qta,
      numero_confezioni: c !== null && qta !== null ? arrotCA(qta / c, 3) : null,
      quantita_richiesta_equivalente: f !== null && qta !== null ? arrotCA(qta * f, 3) : null,
      eccedenza: qta !== null ? arrotCA(qta - fabb, 3) : null,
      eccedenza_richiesta: f !== null && qta !== null && rq !== null ? arrotCA(qta * f - rq, 3) : null,
      quantita_diversa: qta !== null && qo !== null && Math.abs(qo - qta) > 0.0005 && Math.abs(qo - fabb) > 0.0005,
      prezzo_netto: netto,
      merce_valuta: merceRiga
    });
    if (qta !== null && qo !== null && Math.abs(qo - qta) > 0.0005 && Math.abs(qo - fabb) > 0.0005) qDiversa.push(r.codice_posizione);
    if (qta !== null && fabb !== null && arrotCA(qta - fabb, 3) > 0) eccedenze.push(r.codice_posizione);
  });
  if (merce !== null) merce = arrotCA(merce, 2);
  if (aCorpo) {
    merce = numCA(t.importo_a_corpo);
    if (merce === null) completa = false;
    if (scelte !== null) avvisi.push('Offerta a corpo: entra solo intera (le righe scelte non cambiano il costo).');
  }
  if (merce === null) completa = false;

  // spese
  let trasporto = 0, traspStimato = 0, traspFonte, media = null, scarico = 0, scarStimato = 0;
  const tt = t.trasporto_tipo || 'non_indicato';
  const ti = numCA(t.trasporto_importo);
  if (tt === 'incluso') traspFonte = 'incluso';
  else if ((tt === 'a_parte' || tt === 'franco_partenza') && ti !== null) { trasporto = ti; traspFonte = 'offerta'; }
  else {
    media = numCA(opz.media_trasporto);
    traspStimato = media !== null ? media : (numCA(par.trasporto_stimato) || 0);
    traspFonte = media !== null ? 'media_fornitore' : 'predefinito';
  }
  const imballo = numCA(t.imballo_importo) || 0, sponda = numCA(t.sponda_importo) || 0, altre = numCA(t.altre_spese_importo) || 0;
  const si = numCA(t.scarico_importo);
  if (t.scarico_incluso !== true && si !== null) scarico = si;
  else if (t.scarico_incluso === false && sponda === 0) scarStimato = numCA(par.scarico_interno) || 0;
  let integr = 0, aumento = 0, aumStimato = false;
  const minimo = numCA(t.minimo_ordine_importo);
  if ((minimo || 0) > 0 && merce !== null) integr = Math.max(0, arrotCA(minimo - merce, 2));
  const av = numCA(t.aumento_valore) || 0;
  if (t.aumento_tipo === 'fisso') aumento = av;
  else if (t.aumento_tipo === 'percentuale') aumento = arrotCA((merce || 0) * av / 100, 2);
  else if (t.aumento_tipo === 'clausola_aperta') { aumento = arrotCA((merce || 0) * (numCA(par.aumento_prudenziale_perc) || 0) / 100, 2); aumStimato = true; }

  // euro, IVA esclusa
  const merceEur = conv(merce || 0);
  const vTrasp = conv(trasporto), vImb = conv(imballo), vSp = conv(sponda), vSc = conv(scarico), vAl = conv(altre);
  const speseEur = cam === null ? null : arrotCA(vTrasp + vImb + vSp + vSc + vAl, 2);
  const integrEur = conv(integr), aumentoEur = conv(aumento);
  const totale = cam === null ? null : arrotCA(merceEur + speseEur + integrEur + aumentoEur + traspStimato + scarStimato, 2);
  const stime = arrotCA(traspStimato + scarStimato + (aumStimato && aumentoEur !== null ? aumentoEur : 0), 2);

  // quota spese per riga (solo da leggere)
  const out = calc.map(function(x) {
    const m = x.merce_valuta;
    let quota = null;
    if (m !== null && (merce || 0) > 0 && totale !== null) quota = arrotCA((totale - merceEur) * m / merce, 2);
    const me = m !== null ? conv(m) : null;
    const costo = me !== null && quota !== null ? arrotCA(me + quota, 2) : null;
    return Object.assign(x, {
      merce: me, quota_spese: quota, costo_arrivato: costo,
      costo_unitario: costo !== null && (x.quantita_richiesta || 0) > 0 && x.fattore !== null ? arrotCA(costo / x.quantita_richiesta, 4) : null
    });
  });

  // validità e avvisi
  let validita = t.validita_fino || null;
  let presunta = !!t.validita_presunta;
  if (!validita && t.data_offerta && numCA(par.validita_gg) !== null) {
    validita = aggiungiGiorniISO(t.data_offerta, Math.trunc(numCA(par.validita_gg)));
    presunta = true;
  }
  const oggi = opz.oggi || dataLocaleISO();
  if (nonConfr.length) avvisi.push('Non confrontabile: ' + nonConfr.join(', ') + ' (unità diversa dalla richiesta senza fattore di conversione).');
  if (senzaPrezzo.length) avvisi.push('Senza prezzo: ' + senzaPrezzo.join(', ') + '.');
  if (eccedenze.length) avvisi.push('Si compra più del richiesto (confezioni o minimi): ' + eccedenze.join(', ') + '.');
  if (qDiversa.length) avvisi.push('Quantità offerta diversa da quella da comprare: ' + qDiversa.join(', ') + ' (conferma col fornitore).');
  if (traspStimato > 0) avvisi.push(traspFonte === 'media_fornitore' ? 'Trasporto stimato: media delle ultime spese di trasporto del fornitore.' : 'Trasporto stimato: valore predefinito delle Regole.');
  if (scarStimato > 0) avvisi.push('Scarico stimato: scarico a parte senza sponda, lo facciamo noi.');
  if (aumStimato) avvisi.push('Clausola di aumento aperta: aumento prudenziale stimato.');
  if (integr > 0) avvisi.push('Sotto il minimo d\'ordine: si paga l\'integrazione.');
  if (t.prezzi_iva) avvisi.push('Prezzi IVA inclusa: IVA scorporata.');
  if (valuta !== 'EUR') avvisi.push('Valuta ' + valuta + ': importi convertiti in euro col cambio dell\'offerta.');
  if (validita && validita < oggi) avvisi.push('Offerta scaduta.');

  return {
    versione: 'js/153', offerta_id: t.id || null, tipo_prezzo: t.tipo_prezzo || 'per_posizione',
    valuta: valuta, cambio: valuta !== 'EUR' ? cam : null, prezzi_iva: !!t.prezzi_iva, aliquota_iva: numCA(t.aliquota_iva),
    merce_valuta: merce, merce: merceEur, spese: speseEur,
    trasporto: vTrasp, imballo: vImb, sponda: vSp, scarico: vSc, altre_spese: vAl,
    integrazione: integrEur, aumento: aumentoEur, aumento_stimato: aumStimato,
    trasporto_stimato: traspStimato, trasporto_fonte: traspFonte, media_trasporto: media,
    scarico_stimato: scarStimato, stime: stime, stimato: stime > 0,
    totale: totale, totale_senza_stime: totale === null ? null : arrotCA(totale - stime, 2),
    completa: completa, confrontabile: confrontabile,
    validita_fino: validita, validita_presunta: presunta, scaduta: !!(validita && validita < oggi),
    parametri: { aumento_prudenziale_perc: numCA(par.aumento_prudenziale_perc), trasporto_stimato: numCA(par.trasporto_stimato),
      scarico_interno: numCA(par.scarico_interno), validita_gg: numCA(par.validita_gg) },
    righe: out, avvisi: avvisi
  };
}

// Regole (cache di js/01; senza la riga valgono i predefiniti O5)
async function parametriCostoArrivato() {
  try { if (typeof caricaRegole === 'function') await caricaRegole(false); } catch (e) { /* predefiniti */ }
  const v = function(k) {
    const r = typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe[k];
    const n = r ? numCA(r.valore) : null;
    return n === null ? CA_PREDEFINITI[k] : n;
  };
  return {
    aumento_prudenziale_perc: v('offerte_aumento_prudenziale_perc'), trasporto_stimato: v('offerte_trasporto_stimato_euro'),
    scarico_interno: v('offerte_scarico_interno_euro'), validita_gg: v('offerte_validita_predefinita_gg')
  };
}
async function mediaTrasportoCA(fornitoreId, offertaId) {
  if (!fornitoreId) return null;
  try {
    const { data, error } = await db.rpc('media_trasporto_fornitore', { p_fornitore: fornitoreId, p_escludi_offerta: offertaId || null });
    return error ? null : numCA(data);
  } catch (e) { return null; }
}
async function preparaCostoArrivato(fornitoreId, offertaId) {
  CA.parametri = await parametriCostoArrivato();
  CA.mediaPer = fornitoreId || null;
  CA.media[fornitoreId] = await mediaTrasportoCA(fornitoreId, offertaId);
}

// Testi -------------------------------------------------------------------------
function numeroCA(n, dec) {
  if (n === null || n === undefined) return '—';
  return Number(n).toLocaleString('it-IT', { maximumFractionDigits: dec === undefined ? 3 : dec });
}
function bollinoCA(testo, tipo) { return '<span class="ca-bollino ' + (tipo || '') + '">' + esc(testo) + '</span>'; }
function testoRigaCA(x) {
  const u = x.unita || '', ur = x.unita_richiesta || u;
  if (!x.inclusa) return '';
  let q = '';
  if (x.quantita_acquisto !== null) {
    q = (x.quantita_richiesta !== null ? 'richiesti ' + numeroCA(x.quantita_richiesta) + ' ' + ur + ' → ' : '') +
      'compri ' + numeroCA(x.quantita_acquisto) + ' ' + u +
      (x.numero_confezioni !== null && u !== 'confezione' ? ' (' + numeroCA(x.numero_confezioni) + ' conf.)' : '') +
      (x.quantita_richiesta_equivalente !== null && ur !== u ? ' = ' + numeroCA(x.quantita_richiesta_equivalente) + ' ' + ur : '') +
      (x.eccedenza_richiesta !== null && x.eccedenza_richiesta > 0 ? ', <b>+' + numeroCA(x.eccedenza_richiesta) + ' ' + ur + ' in più</b>'
        : (x.eccedenza !== null && x.eccedenza > 0 ? ', <b>+' + numeroCA(x.eccedenza) + ' ' + u + ' in più</b>' : ''));
  }
  return q;
}
function htmlCostoArrivato(c, compatto) {
  if (!c) return '';
  const bollini = [];
  if (c.stimato) bollini.push(bollinoCA('stimato', 'w'));
  if (!c.confrontabile) bollini.push(bollinoCA('non confrontabile', 'g'));
  if (!c.completa) bollini.push(bollinoCA('incompleta', 'g'));
  if (c.scaduta) bollini.push(bollinoCA('scaduta il ' + fd(c.validita_fino), 'e'));
  else if (c.validita_presunta && c.validita_fino) bollini.push(bollinoCA('validità presunta fino al ' + fd(c.validita_fino), ''));
  if (compatto) {
    return '<div class="ca-compatto" data-ca-totale="' + esc(String(c.totale)) + '">🚚 Arrivato in cantiere: <b>' + esc(euro(c.totale)) + '</b>' +
      (c.stimato ? ' <span style="color:var(--m)">(senza stime ' + esc(euro(c.totale_senza_stime)) + ')</span>' : '') + ' ' + bollini.join(' ') + '</div>';
  }
  const pezzi = [];
  pezzi.push('Merce ' + euro(c.merce));
  [['trasporto', 'trasporto'], ['imballo', 'imballo'], ['sponda', 'sponda'], ['scarico', 'scarico'], ['altre_spese', 'altre spese']].forEach(function(p) {
    if (c[p[0]]) pezzi.push(p[1] + ' ' + euro(c[p[0]]));
  });
  if (c.integrazione) pezzi.push('integrazione al minimo d\'ordine ' + euro(c.integrazione));
  if (c.aumento) pezzi.push((c.aumento_stimato ? 'aumento prudenziale ' + numeroCA(c.parametri.aumento_prudenziale_perc, 2) + '% (stimato) ' : 'aumento ') + euro(c.aumento));
  if (c.trasporto_stimato) pezzi.push('trasporto stimato ' + euro(c.trasporto_stimato) + (c.trasporto_fonte === 'media_fornitore' ? ' (media del fornitore)' : ' (predefinito)'));
  if (c.scarico_stimato) pezzi.push('scarico nostro stimato ' + euro(c.scarico_stimato));
  const righe = (c.righe || []).filter(function(x) { return x.inclusa && c.tipo_prezzo !== 'a_corpo'; }).map(function(x) {
    const testo = testoRigaCA(x);
    let coda;
    if (x.stato === 'non_confrontabile') coda = bollinoCA('non confrontabile: scrivi il fattore di conversione', 'g') + (x.merce !== null ? ' merce ' + esc(euro(x.merce)) : '');
    else if (x.stato === 'senza_prezzo') coda = bollinoCA('senza prezzo', 'g');
    else if (x.stato === 'senza_quantita') coda = bollinoCA('senza quantità', 'g');
    else coda = 'merce ' + esc(euro(x.merce)) + (x.costo_arrivato !== null ? ' · arrivato <b>' + esc(euro(x.costo_arrivato)) + '</b>' : '') +
      (x.costo_unitario !== null ? ' (' + esc(numeroCA(x.costo_unitario, 4)) + ' €/' + esc(x.unita_richiesta || x.unita || 'u') + ')' : '');
    return '<div class="ca-riga" data-ca-riga="' + esc(x.codice_posizione || '') + '"><b>' + esc(x.codice_posizione || '?') + '</b> ' + testo + ' · ' + coda +
      (x.quantita_diversa ? ' ' + bollinoCA('quantità diversa dall\'offerta', 'w') : '') + '</div>';
  }).join('');
  return '<div class="ca-box" id="ca-box">' +
    '<div class="ca-titolo">🚚 Costo arrivato in cantiere <span style="font-weight:400;color:var(--m)">(euro, IVA esclusa)</span> ' + bollini.join(' ') + '</div>' +
    '<div>' + esc(pezzi.join(' + ')) + ' = <b data-ca-totale="' + esc(String(c.totale)) + '">' + esc(euro(c.totale)) + '</b></div>' +
    (c.stimato ? '<div style="font-size:12px;color:var(--m)">Senza le stime: ' + esc(euro(c.totale_senza_stime)) + ' (le stime si correggono scrivendo il dato vero del fornitore)</div>' : '') +
    (righe ? '<details style="margin-top:6px"><summary style="font-size:12px;cursor:pointer">Quantità da comprare e costo per posizione</summary>' + righe +
      '<div style="font-size:11px;color:var(--m);margin-top:4px">La quota delle spese per posizione serve solo a leggere: nel confronto le spese contano intere per fornitore.</div></details>' : '') +
    (c.avvisi && c.avvisi.length ? '<ul class="ca-avvisi">' + c.avvisi.map(function(a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul>' : '') +
    '</div>';
}
function mostraCostoArrivatoSotto(idSotto, idBox, testata, righe, fornitoreId) {
  const sotto = ge(idSotto);
  if (!sotto) return;
  let box = ge(idBox);
  if (!box) { box = document.createElement('div'); box.id = idBox; sotto.insertAdjacentElement('afterend', box); }
  try {
    const c = calcolaCostoArrivatoOfferta(testata, righe, { parametri: CA.parametri, media_trasporto: CA.media[fornitoreId] === undefined ? null : CA.media[fornitoreId] });
    CA.ultimo = c;
    box.innerHTML = htmlCostoArrivato(c, false);
  } catch (e) { console.warn('Costo arrivato:', e); box.innerHTML = ''; }
}

// Finestra «📋 Dettaglio per posizione» (js/148) ---------------------------------
if (typeof apriOffertaStrutturata === 'function') {
  const apriOffertaStrutturataSenzaCosto = apriOffertaStrutturata;
  // eslint-disable-next-line no-global-assign
  apriOffertaStrutturata = async function() {
    const attivo = await verificaCostoArrivatoDisponibile();
    const esito = await apriOffertaStrutturataSenzaCosto.apply(this, arguments);
    if (attivo && typeof OFF_STR !== 'undefined' && OFF_STR.pf && ge('m-offerta-strutturata')) {
      await preparaCostoArrivato(OFF_STR.pf.fornitore_id, OFF_STR.offerta ? OFF_STR.offerta.id : null);
      if (typeof aggiornaTotaleOfferta === 'function') aggiornaTotaleOfferta();
    }
    return esito;
  };
}
if (typeof disegnaRigheOfferta === 'function') {
  const disegnaRigheOffertaSenzaConfezioni = disegnaRigheOfferta;
  // eslint-disable-next-line no-global-assign
  disegnaRigheOfferta = function() {
    const esito = disegnaRigheOffertaSenzaConfezioni.apply(this, arguments);
    if (CA.attivo && typeof OFF_STR !== 'undefined') {
      const ro = typeof solaLetturaOfferta === 'function' && solaLetturaOfferta();
      OFF_STR.righe.forEach(function(r, i) {
        const fat = ge('ofr-fattore-' + i);
        if (!fat || ge('ofr-conf-cont-' + i)) return;
        const et = document.querySelector('label[for="ofr-fattore-' + i + '"]');
        if (et) { et.textContent = 'Fattore di conversione'; et.title = 'Quante unità richieste stanno in 1 unità offerta: kg per litro 1,03; kg per fusto 206; pezzi per scatola 12'; }
        fat.placeholder = 'Es. 206 kg per fusto';
        const fila = fat.closest('.fr');
        if (!fila) return;
        const campo = function(id, etichetta, valore, segnaposto) {
          return '<div class="f" style="margin-bottom:6px"><label for="' + id + '">' + etichetta + '</label><input id="' + id + '" type="text" inputmode="decimal" value="' +
            esc(valore) + '" placeholder="' + esc(segnaposto) + '"' + (ro ? ' disabled' : '') + ' oninput="aggiornaTotaleOfferta()"></div>';
        };
        fila.insertAdjacentHTML('afterend', '<div class="fr fr3" data-ca-confezioni="' + i + '">' +
          campo('ofr-conf-cont-' + i, 'Contenuto della confezione (unità offerte)', numeroCampoOfferta(r.confezione_contenuto, 4), 'Es. 206 (kg per fusto)') +
          campo('ofr-qmin-' + i, 'Quantità minima della riga', numeroCampoOfferta(r.quantita_minima, 3), 'Es. 10') +
          '<div class="f" style="margin-bottom:6px;font-size:11px;color:var(--m);align-self:end">Servono per il costo arrivato: si compra a confezioni intere e almeno il minimo.</div>' +
          '</div>');
      });
      if (typeof aggiornaTotaleOfferta === 'function') aggiornaTotaleOfferta();
    }
    return esito;
  };
}
if (typeof leggiRigaOfferta === 'function') {
  const leggiRigaOffertaSenzaConfezioni = leggiRigaOfferta;
  // eslint-disable-next-line no-global-assign
  leggiRigaOfferta = function(i) {
    const r = leggiRigaOffertaSenzaConfezioni.apply(this, arguments);
    if (!CA.attivo) return r;
    const prima = (typeof OFF_STR !== 'undefined' && OFF_STR.righe[i]) || {};
    const cc = ge('ofr-conf-cont-' + i), qm = ge('ofr-qmin-' + i);
    r.confezione_contenuto = cc ? numeroOfferta(cc.value.trim()) : (prima.confezione_contenuto === undefined ? null : prima.confezione_contenuto);
    r.quantita_minima = qm ? numeroOfferta(qm.value.trim()) : (prima.quantita_minima === undefined ? null : prima.quantita_minima);
    // Testo non numerico, contenuto 0 o negativo, minimo negativo: non si
    // salvano (il database li rifiuterebbe con un messaggio tecnico); avviso chiaro
    const scartati = [];
    if (Number.isNaN(r.confezione_contenuto) || (r.confezione_contenuto !== null && r.confezione_contenuto <= 0)) { if (cc && cc.value.trim()) scartati.push('contenuto della confezione'); r.confezione_contenuto = null; }
    if (Number.isNaN(r.quantita_minima) || (r.quantita_minima !== null && r.quantita_minima < 0)) { if (qm && qm.value.trim()) scartati.push('quantità minima'); r.quantita_minima = null; }
    if (scartati.length && typeof toast === 'function') toast('Riga ' + (i + 1) + ': ' + scartati.join(' e ') + ' non valido (serve un numero maggiore di zero): lasciato vuoto', 'err');
    return r;
  };
}
if (typeof aggiornaTotaleOfferta === 'function') {
  const aggiornaTotaleOffertaSenzaCosto = aggiornaTotaleOfferta;
  // eslint-disable-next-line no-global-assign
  aggiornaTotaleOfferta = function() {
    const esito = aggiornaTotaleOffertaSenzaCosto.apply(this, arguments);
    if (CA.attivo && ge('ofs-totale') && typeof OFF_STR !== 'undefined' && OFF_STR.pf && CA.mediaPer === OFF_STR.pf.fornitore_id) {
      const t = Object.assign({}, OFF_STR.offerta || {}, leggiTestataOfferta());
      mostraCostoArrivatoSotto('ofs-totale', 'ofs-costo-arrivato', t, leggiRigheOfferta(), OFF_STR.pf.fornitore_id);
    }
    return esito;
  };
}

// Finestra «📥 Inserisci offerta» (js/152) ----------------------------------------
if (typeof apriOffertaRapida === 'function') {
  const apriOffertaRapidaSenzaCosto = apriOffertaRapida;
  // eslint-disable-next-line no-global-assign
  apriOffertaRapida = async function() {
    const attivo = await verificaCostoArrivatoDisponibile();
    const esito = await apriOffertaRapidaSenzaCosto.apply(this, arguments);
    if (attivo && typeof OFV !== 'undefined' && OFV.pf && ge('m-offerta-fornitore')) {
      await preparaCostoArrivato(OFV.pf.fornitore_id, OFV.offerta ? OFV.offerta.id : null);
      if (typeof aggiornaOffertaRapida === 'function') aggiornaOffertaRapida();
    }
    return esito;
  };
}
if (typeof aggiornaOffertaRapida === 'function') {
  const aggiornaOffertaRapidaSenzaCosto = aggiornaOffertaRapida;
  // eslint-disable-next-line no-global-assign
  aggiornaOffertaRapida = function() {
    const esito = aggiornaOffertaRapidaSenzaCosto.apply(this, arguments);
    if (CA.attivo && ge('ofv-totale') && typeof OFV !== 'undefined' && OFV.pf && CA.mediaPer === OFV.pf.fornitore_id) {
      const t = testataPerSalvareOfv(leggiTestataOffertaRapida());
      mostraCostoArrivatoSotto('ofv-totale', 'ofv-costo-arrivato', t, leggiRigheOffertaRapida(), OFV.pf.fornitore_id);
    }
    return esito;
  };
}

// Riquadro del fornitore: «🚚 Arrivato in cantiere» dal database -----------------
if (typeof renderFornitoriPreventivo === 'function') {
  const renderFornitoriPreventivoSenzaCosto = renderFornitoriPreventivo;
  // eslint-disable-next-line no-global-assign
  renderFornitoriPreventivo = async function() {
    const esito = await renderFornitoriPreventivoSenzaCosto.apply(this, arguments);
    try {
      const box = ge('pvd-fornitori-content');
      if (!box || !puoCostoArrivato()) return esito;
      const righe = Array.from(box.querySelectorAll('[data-off-str]'));
      if (!righe.length || !(await verificaCostoArrivatoDisponibile())) return esito;
      const ids = righe.map(function(x) { return x.getAttribute('data-off-str'); });
      const { data: offerte, error } = await db.from('preventivi_fornitori_offerte')
        .select('id,preventivo_fornitore_id').in('preventivo_fornitore_id', ids).eq('stato', 'in_vigore');
      if (error || !offerte || !offerte.length) return esito;
      await Promise.all(offerte.map(async function(o) {
        const el = box.querySelector('[data-off-str="' + o.preventivo_fornitore_id + '"]');
        if (!el || el.querySelector('.ca-compatto')) return;
        const { data: c, error: e2 } = await db.rpc('costo_arrivato_offerta', { p_offerta_id: o.id });
        if (e2 || !c) return;
        const dove = el.querySelector('div[style*="min-width:0"]') || el;
        if (!el.querySelector('.ca-compatto')) dove.insertAdjacentHTML('beforeend', htmlCostoArrivato(c, true));
      }));
    } catch (e) { console.warn('Costo arrivato nel riquadro:', e); }
    return esito;
  };
}
