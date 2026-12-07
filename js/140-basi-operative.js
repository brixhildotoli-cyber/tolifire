// =====================================================================
// js/140-basi-operative.js — F16.37: basi operative e subappaltatori locali
// (piano del titolare, vincoli di Erika del 03-07/12/2026; database:
// sql/115-basi-operative-subappaltatori-locali). Caricare dopo js/139 e
// prima di js/19.
//
// - Calcolatrice «🚐 Diritto di uscita» (js/139): se ci sono basi attive e
//   abilitate al lavoro scelto, si scrivono km e minuti delle mappe DA una o
//   più basi (le mappe automatiche, F16.46, non ci sono) e il conto parte
//   dalla PIÙ VICINA (calcolaUscitaBasi, gemella di calcola_uscita_basi).
//   Base subappaltatrice con il prezzo a corpo: prezzo + coordinamento
//   (Regole, 25 €) + documentazione (Regole, 6 €) + spese di accesso,
//   diviso (1 − 29% − provvigione). Oltre 300 km o senza basi attive: AVVISO
//   giallo «niente contratto ordinario» (mai blocco: vincolo di Erika).
//   Senza basi inserite la calcolatrice resta quella di F16.36.
// - Impostazioni (solo titolare): riquadro «🏠 Basi operative» con elenco,
//   nuova, modifica, non attiva / riattiva (nessuna cancellazione).
// - Scheda del subappaltatore (js/30): le sue basi; il titolare ne aggiunge.
// Solo proposte: nessun preventivo, buono, fattura o prezzo salvato cambia.
// Senza sql/115 (regola documentazione_subappaltatore assente) niente
// riquadri e nessuna richiesta in più.
// =====================================================================

const LAVORI_BASE_OPERATIVA = [
  ['manutenzione_ordinaria', 'Manutenzione ordinaria'],
  ['manutenzione_straordinaria', 'Manutenzione straordinaria e riparazioni'],
  ['installazione', 'Installazioni e cantieri']
];
const REGOLE_BASI_BASE = { coordinamento_subappaltatore: 25, documentazione_subappaltatore: 6 };
const BASI_CACHE_MS = 5 * 60 * 1000;

let basiOperativeStato = { righe: null, lette: 0 };
// Calcolatrice: valori scritti per base { id: { km, min } }
let uscitaBasi = { valori: {} };

// sql/115 eseguito? Dalla regola nuova (regole lette al login)
function basiOperativePronte() {
  return typeof dirittoUscitaPronto === 'function' && dirittoUscitaPronto() &&
    !!REGOLE_STATO.righe.documentazione_subappaltatore;
}
function puoVedereBasiOperative() {
  return basiOperativePronte() && typeof RUOLI_DIRITTO_USCITA !== 'undefined' && RUOLI_DIRITTO_USCITA.includes(ROLE);
}
function puoGestireBasiOperative() {
  return basiOperativePronte() && ROLE === 'titolare';
}
function regolaBasi(chiave) {
  const riga = REGOLE_STATO.righe ? REGOLE_STATO.righe[chiave] : null;
  const v = riga ? numeroRegola(riga.valore) : null;
  return v !== null ? v : REGOLE_BASI_BASE[chiave];
}
function nomeLavoroBase(codice) {
  const l = LAVORI_BASE_OPERATIVA.find(function(x) { return x[0] === codice; });
  return l ? l[1] : codice;
}
function baseAttivaOggi(b, oggi) {
  const g = oggi || dataLocaleISO();
  return !!b && b.attiva !== false && (!b.attiva_dal || b.attiva_dal <= g) && (!b.attiva_al || b.attiva_al >= g);
}
function motivoBaseNonUsabile(b, tipoLavoro, oggi) {
  const g = oggi || dataLocaleISO();
  if (b.attiva === false) return 'non attiva';
  if (b.attiva_dal && b.attiva_dal > g) return 'attiva dal ' + fd(b.attiva_dal);
  if (b.attiva_al && b.attiva_al < g) return 'attiva fino al ' + fd(b.attiva_al);
  if (tipoLavoro && !(b.lavori_abilitati || []).includes(tipoLavoro)) return 'non abilitata a questo lavoro';
  return null;
}

async function caricaBasiOperative(forza) {
  if (!puoVedereBasiOperative()) return null;
  if (!forza && basiOperativeStato.righe && Date.now() - basiOperativeStato.lette < BASI_CACHE_MS) return basiOperativeStato.righe;
  const { data, error } = await db.from('basi_operative').select('*').order('nome');
  if (error) { console.warn('Basi operative:', error.message); return basiOperativeStato.righe; }
  basiOperativeStato = { righe: data || [], lette: Date.now() };
  return basiOperativeStato.righe;
}

// ── Gemella di calcola_uscita_basi (sql/115) ───────────────────────────
// righe = [{ base, km, durata_min }] (base = riga di basi_operative)
function calcolaUscitaBasi(righe, tipoLavoro, d) {
  const oggi = dataLocaleISO();
  const elenco = [];
  let scelta = null;
  for (const r of righe) {
    const km = numeroUscita(r.km), dur = numeroUscita(r.durata_min);
    if (km === null || isNaN(km) || km < 0 || km > 5000) return { errore: 'Scrivi i km dalla base ' + r.base.nome + ' (da 0 a 5000)' };
    if (dur === null || isNaN(dur) || dur < 0 || dur > 6000) return { errore: 'Scrivi i minuti di viaggio delle mappe dalla base ' + r.base.nome + ', solo andata (da 0 a 6000)' };
    const motivo = motivoBaseNonUsabile(r.base, tipoLavoro, oggi);
    elenco.push({ base_id: r.base.id, nome: r.base.nome, tipo: r.base.tipo, km: km, durata_min: dur, usabile: !motivo, motivo: motivo });
    if (!motivo && (!scelta || km < scelta.km || (km === scelta.km && dur < scelta.durata_min))) scelta = { base: r.base, km: km, durata_min: dur };
  }
  const limite = regolaUscita('km_limite_contratti');
  if (!scelta) {
    return { nessuna_base: true, basi: elenco, tipo_lavoro: tipoLavoro, km_limite: limite, oltre_limite: false,
      avviso: 'Nessuna base attiva abilitata a questo lavoro tra quelle con i km: niente contratto ordinario in quest\'area finché non se ne attiva una' };
  }
  const b = scelta.base;
  const dd = Object.assign({}, d, { km: scelta.km, durata_min: scelta.durata_min });
  let conto;
  if (b.tipo === 'subappaltatore' && b.prezzo_uscita_euro !== null && b.prezzo_uscita_euro !== undefined) {
    const base = calcolaUscita(dd);
    if (base.errore) return base;
    const margine = regolaUscita('margine_minimo_totale');
    const pu = numeroUscita(d.p_uscita) || 0, pl = numeroUscita(d.p_lavoro) || 0;
    const denU = 1 - margine / 100 - pu / 100, denL = 1 - margine / 100 - pl / 100;
    const n = base.tecnici;
    const ora = b.prezzo_ora_euro !== null && b.prezzo_ora_euro !== undefined ? Number(b.prezzo_ora_euro) * n : base.costo_orario;
    const coord = regolaBasi('coordinamento_subappaltatore'), doc = regolaBasi('documentazione_subappaltatore');
    const spese = base.spese_accesso, mat = numeroUscita(d.materiale) || 0;
    const costo = Number(b.prezzo_uscita_euro) + coord + doc + spese;
    const dCalc = costo / denU;
    const minimo = regolaUscita('diritto_uscita_minimo');
    const D = Math.max(arrotondaEccesso5(dCalc), minimo);
    const lavoroVisita = (regolaUscita('visita_minima_minuti') / 60 * ora + mat) / denL;
    const r2 = function(x) { return Math.round(x * 100) / 100; };
    const oltre = scelta.km > limite;
    conto = {
      km: scelta.km, durata_min: scelta.durata_min, tecnici: n, ore_lavoro: base.ore_lavoro, costo_orario: Math.round(ora * 10000) / 10000,
      giorni: 1, notti: 0, pasti: 0,
      prezzo_subappaltatore: r2(Number(b.prezzo_uscita_euro)), coordinamento: r2(coord), documentazione: r2(doc), spese_accesso: r2(spese),
      costo_totale: r2(costo), divisore_uscita: denU, divisore_lavoro: denL,
      diritto_uscita_calcolato: r2(dCalc), diritto_uscita: D, minimo_applicato: arrotondaEccesso5(dCalc) < minimo,
      lavoro_visita: r2(lavoroVisita), visita_minima: arrotondaEccesso5(D + lavoroVisita),
      km_limite: limite, oltre_limite: oltre,
      avviso: oltre ? 'Sede oltre ' + numeroIt(limite) + ' km dalla base più vicina: niente contratto ordinario, solo un preventivo dedicato con lo sblocco del titolare' : null,
      modo: 'prezzo_subappaltatore'
    };
  } else if (b.tipo === 'subappaltatore') {
    const coord = regolaBasi('coordinamento_subappaltatore');
    conto = calcolaUscita(dd, { costo_aggiunto: coord });
    if (conto.errore) return conto;
    conto.coordinamento = Math.round(coord * 100) / 100;
    conto.modo = 'km_subappaltatore';
  } else {
    conto = calcolaUscita(dd, { costo_operaio_giorno: b.costo_operaio_giorno, costo_mezzo_giorno: b.costo_mezzo_giorno });
    if (conto.errore) return conto;
    conto.modo = 'km';
  }
  return Object.assign(conto, { nessuna_base: false, base_id: b.id, base_nome: b.nome, base_tipo: b.tipo, tipo_lavoro: tipoLavoro, basi: elenco });
}

// ── Calcolatrice (agganci in js/139) ──────────────────────────────────
function basiUsabiliUscita() {
  const tipo = ge('du-lavoro') ? ge('du-lavoro').value : 'manutenzione_ordinaria';
  const oggi = dataLocaleISO();
  return (basiOperativeStato.righe || []).filter(function(b) { return !motivoBaseNonUsabile(b, tipo, oggi); });
}
// In uso = ci sono basi inserite e almeno una usabile per il lavoro scelto
function basiUscitaInUso() {
  return puoVedereBasiOperative() && !!(basiOperativeStato.righe && basiOperativeStato.righe.length) &&
    !!ge('du-basi-riga') && ge('du-basi-riga').style.display !== 'none' && basiUsabiliUscita().length > 0;
}

function mostraCampiKmManuali(si) {
  ['du-km', 'du-durata'].forEach(function(id) {
    const f = ge(id) && ge(id).closest('.f');
    if (f) f.style.display = si ? '' : 'none';
  });
}

async function preparaBasiUscita() {
  uscitaBasi = { valori: {} };
  const riga = ge('du-basi-riga');
  if (!riga) return;
  riga.style.display = 'none';
  mostraCampiKmManuali(true);
  if (!puoVedereBasiOperative()) return;
  const righe = await caricaBasiOperative(false);
  if (!righe || !righe.length) return;
  ge('du-lavoro').value = 'manutenzione_ordinaria';
  riga.style.display = '';
  disegnaBasiUscita();
}

function lavoroUscitaCambiato() {
  disegnaBasiUscita();
  aggiornaDirittoUscita();
}

function disegnaBasiUscita() {
  const box = ge('du-basi');
  if (!box) return;
  const usabili = basiUsabiliUscita();
  mostraCampiKmManuali(!usabili.length);
  if (!usabili.length) {
    box.innerHTML = '<div class="al2 w du-avviso-basi" style="font-size:13px">⚠️ Nessuna base attiva abilitata a «' + esc(nomeLavoroBase(ge('du-lavoro').value)) +
      '»: niente contratto ordinario in quest\'area finché non se ne attiva una. È solo un avviso: puoi continuare scrivendo i km qui sotto.</div>';
    return;
  }
  box.innerHTML = '<div style="font-size:12px;color:var(--m);margin-bottom:4px">Scrivi km e minuti delle mappe (solo andata) da una o più basi: il conto parte dalla più vicina.</div>' +
    '<div class="tw"><table><thead><tr><th>Base</th><th>Km</th><th>Minuti</th></tr></thead><tbody>' +
    usabili.map(function(b) {
      const val = uscitaBasi.valori[b.id] || {};
      return '<tr><td><b>' + esc(b.nome) + '</b>' + (b.citta ? ' <span style="color:var(--m)">(' + esc(b.citta) + ')</span>' : '') +
        '<div style="font-size:11px;color:var(--m)">' + (b.tipo === 'subappaltatore' ? '🏗️ subappaltatore' : '🏢 interna') + '</div></td>' +
        '<td><input type="text" inputmode="decimal" class="du-bkm" data-base="' + esc(b.id) + '" value="' + esc(val.km || '') + '" placeholder="km" autocomplete="off" style="width:80px" oninput="valoreBaseUscita(this,\'km\')"></td>' +
        '<td><input type="text" inputmode="decimal" class="du-bmin" data-base="' + esc(b.id) + '" value="' + esc(val.min || '') + '" placeholder="min" autocomplete="off" style="width:80px" oninput="valoreBaseUscita(this,\'min\')"></td></tr>';
    }).join('') + '</tbody></table></div>';
}

function valoreBaseUscita(el, campo) {
  const id = el.dataset.base;
  uscitaBasi.valori[id] = Object.assign({}, uscitaBasi.valori[id] || {}, { [campo]: el.value });
  aggiornaDirittoUscita();
}

// Righe con km o minuti scritti (tra le basi usabili). null = niente scritto.
function righeBasiUscita() {
  const usabili = basiUsabiliUscita();
  const righe = [];
  for (const b of usabili) {
    const val = uscitaBasi.valori[b.id] || {};
    const km = String(val.km || '').trim(), min = String(val.min || '').trim();
    if (!km && !min) continue;
    righe.push({ base: b, km: km, durata_min: min });
  }
  return righe;
}

function aggiornaUscitaBasi(box) {
  const righe = righeBasiUscita();
  if (!righe.length) {
    box.innerHTML = '<div style="font-size:13px;color:var(--m)">Scrivi i km e i minuti da almeno una base: il conto compare qui.</div>';
    return;
  }
  const r = calcolaUscitaBasi(righe, ge('du-lavoro').value, datiModuloUscita());
  box.innerHTML = htmlRisultatoUscitaBasi(r);
}

function htmlRisultatoUscitaBasi(r) {
  if (r.errore) return '<div class="al2 e" style="font-size:13px">' + esc(r.errore) + '</div>';
  if (r.nessuna_base) return '<div class="al2 w du-avviso-limite" style="font-size:13px">⚠️ ' + esc(r.avviso) + '. È solo un avviso.</div>';
  const altre = (r.basi || []).filter(function(x) { return x.base_id !== r.base_id; });
  const testa = '<div class="du-base-scelta" style="font-size:13px;margin-bottom:8px">📍 Base più vicina: <b>' + esc(r.base_nome) + '</b> ' +
    (r.base_tipo === 'subappaltatore' ? '(subappaltatore)' : '(interna)') + ', ' + numeroIt(r.km) + ' km' +
    (altre.length ? '<div style="font-size:11px;color:var(--m)">Le altre: ' + altre.map(function(x) { return esc(x.nome) + ' ' + numeroIt(x.km) + ' km'; }).join(' · ') + '</div>' : '') + '</div>';
  if (r.modo !== 'prezzo_subappaltatore') {
    return testa + (r.modo === 'km_subappaltatore'
      ? '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Il subappaltatore non ha un prezzo a corpo dell\'uscita: conto dei km più ' + euro(r.coordinamento) + ' di coordinamento (nel costo).</div>' : '') +
      htmlRisultatoUscita(r);
  }
  const righe = [
    ['Prezzo a corpo del subappaltatore', euro(r.prezzo_subappaltatore)],
    ['Coordinamento (Regole)', euro(r.coordinamento)],
    ['Documentazione (Regole)', euro(r.documentazione)],
    ['Spese di accesso (ZTL, parcheggio)', euro(r.spese_accesso)],
    ['<b>Costo dell\'uscita</b>', '<b>' + euro(r.costo_totale) + '</b>']
  ];
  return testa +
    (r.oltre_limite ? '<div class="al2 w du-avviso-limite" style="font-size:13px;margin-bottom:8px">⚠️ ' + esc(r.avviso) + '. È solo un avviso: puoi continuare.</div>' : '') +
    '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px">' +
      '<div class="card" style="flex:1;min-width:150px;margin:0;padding:10px"><div style="font-size:12px;color:var(--m)">🚐 Diritto di uscita</div>' +
        '<div class="du-d" style="font-size:22px;font-weight:700">' + euro(r.diritto_uscita) + '</div>' +
        '<div style="font-size:11px;color:var(--m)">' + (r.minimo_applicato ? 'minimo delle Regole' : 'calcolato ' + euro(r.diritto_uscita_calcolato) + ', per eccesso a 5 €') + '</div></div>' +
      '<div class="card" style="flex:1;min-width:150px;margin:0;padding:10px"><div style="font-size:12px;color:var(--m)">🔧 Visita minima</div>' +
        '<div class="du-v" style="font-size:22px;font-weight:700">' + euro(r.visita_minima) + '</div>' +
        '<div style="font-size:11px;color:var(--m)">uscita + ' + numeroIt(regolaUscita('visita_minima_minuti')) + ' min di lavoro (' + euro(r.lavoro_visita) + ')</div></div>' +
    '</div>' +
    '<details><summary style="font-size:12px;cursor:pointer">Come si arriva al prezzo</summary>' +
      '<div style="font-size:12px;margin-top:6px">' + righe.map(function(x) {
        return '<div style="display:flex;justify-content:space-between;gap:8px;padding:2px 0;border-top:0.5px solid var(--bo)"><span>' + x[0] + '</span><span style="white-space:nowrap">' + x[1] + '</span></div>';
      }).join('') +
      '<div style="margin-top:4px;color:var(--m)">Prezzo = costo ÷ ' + numeroIt(Math.round(r.divisore_uscita * 100) / 100) + ' (margine minimo ' + numeroIt(regolaUscita('margine_minimo_totale')) +
        '% dopo la provvigione), per eccesso a 5 €, mai sotto ' + euro(regolaUscita('diritto_uscita_minimo')) + '. La mezz\'ora della visita minima vale ' +
        euroOraUscita(r.costo_orario) + '.</div></div></details>';
}

// Conferma del database (RPC calcola_uscita_basi)
async function calcoloUscitaBasiDatabase() {
  const righe = righeBasiUscita();
  const esito = ge('du-esito-db');
  if (!righe.length) { toast('Scrivi i km e i minuti da almeno una base', 'err'); return null; }
  const d = datiModuloUscita();
  const r = calcolaUscitaBasi(righe, ge('du-lavoro').value, d);
  if (r.errore) { toast(r.errore, 'err'); return null; }
  const pedaggi = numeroUscita(d.pedaggi);
  const { data, error } = await db.rpc('calcola_uscita_basi', {
    p_distanze: righe.map(function(x) { return { base_id: x.base.id, km: numeroUscita(x.km), durata_min: numeroUscita(x.durata_min) }; }),
    p_tipo_lavoro: ge('du-lavoro').value, p_sede_id: ge('du-sede').value || null,
    p_tecnici: Math.round(numeroUscita(d.tecnici) || 1), p_ore_lavoro: numeroUscita(d.ore_lavoro) || 0, p_uscita: 0,
    p_lavoro: numeroUscita(d.p_lavoro) || 0, p_pedaggi: pedaggi, p_spese_accesso: numeroUscita(d.spese_accesso) || 0,
    p_materiale: numeroUscita(d.materiale) || 0
  });
  if (error) {
    if (esito) esito.innerHTML = '<div class="al2 e" style="font-size:13px">Calcolo non riuscito: ' + esc(error.message) + '</div>';
    return null;
  }
  if (data.nessuna_base) {
    if (esito) esito.innerHTML = '<div class="al2 w" style="font-size:13px">⚠️ ' + esc(data.avviso) + '.</div>';
    return null;
  }
  const uguale = Number(data.diritto_uscita) === r.diritto_uscita && Number(data.visita_minima) === r.visita_minima && data.base_id === r.base_id;
  if (esito) {
    esito.innerHTML = uguale
      ? '<div class="al2 ok" style="font-size:13px">✓ Calcolo confermato dal database (base ' + esc(data.base_nome) + '): ' + euro(data.diritto_uscita) + ' di uscita, ' + euro(data.visita_minima) + ' di visita minima.</div>'
      : '<div class="al2 w" style="font-size:13px">Il database calcola ' + euro(data.diritto_uscita) + ' (visita minima ' + euro(data.visita_minima) + ', base ' + esc(data.base_nome) + '): le Regole o le basi sono appena cambiate? Vale quello del database.</div>';
  }
  if (!uguale && ge('du-risultato')) ge('du-risultato').innerHTML = htmlRisultatoUscitaBasi(Object.assign({}, r, data));
  uscitaModulo.verificato = data;
  return data;
}

// ── Impostazioni: riquadro del titolare ─────────────────────────────────
async function mostraBasiImpostazioni() {
  const card = ge('si-basi-card');
  if (!card) return;
  card.style.display = 'none';
  if (ROLE !== 'titolare') return;
  if (typeof caricaRegole === 'function') await caricaRegole(false);
  card.style.display = puoGestireBasiOperative() ? '' : 'none';
}

let basiSubappaltatoriElenco = [];

async function apriBasiOperative() {
  if (!puoGestireBasiOperative()) return;
  ge('mbo-elenco').innerHTML = '<div class="load">Caricamento...</div>';
  openM('m-basi-operative');
  await caricaBasiOperative(true);
  disegnaBasiOperative();
}

function htmlRigaBaseOperativa(b, conBottoni) {
  const attiva = baseAttivaOggi(b);
  const dettagli = b.tipo === 'subappaltatore'
    ? [b.prezzo_uscita_euro !== null && b.prezzo_uscita_euro !== undefined ? 'uscita a corpo ' + euro(b.prezzo_uscita_euro) : 'senza prezzo a corpo dell\'uscita',
       b.prezzo_ora_euro !== null && b.prezzo_ora_euro !== undefined ? euro(b.prezzo_ora_euro) + '/ora' : '',
       (b.prezzi_voci || []).length ? (b.prezzi_voci || []).length + (b.prezzi_voci.length === 1 ? ' voce' : ' voci') + ' a corpo' : ''].filter(Boolean)
    : [b.costo_operaio_giorno !== null && b.costo_operaio_giorno !== undefined ? 'tecnico ' + euro(b.costo_operaio_giorno) + '/giorno' : 'tecnico dalle Regole',
       b.costo_mezzo_giorno !== null && b.costo_mezzo_giorno !== undefined ? 'mezzo ' + euro(b.costo_mezzo_giorno) + '/giorno' : 'mezzo dalle Regole'];
  return '<div class="card" style="margin-bottom:8px;padding:10px">' +
    '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:flex-start">' +
      '<div style="min-width:0"><div style="font-weight:700">' + (b.tipo === 'subappaltatore' ? '🏗️ ' : '🏢 ') + esc(b.nome) +
        ' <span class="bx ' + (attiva ? 'bgreen' : 'bgray') + '">' + (attiva ? 'Attiva' : (b.attiva === false ? 'Non attiva' : 'Fuori dalle date: cambiale con ✏️ Modifica')) + '</span></div>' +
        '<div style="font-size:12px;color:var(--m)">' + esc([b.indirizzo, b.citta].filter(Boolean).join(', ') || 'indirizzo non indicato') + '</div>' +
        '<div style="font-size:12px">' + (b.lavori_abilitati || []).map(nomeLavoroBase).map(esc).join(' · ') + '</div>' +
        '<div style="font-size:12px;color:var(--m)">' + esc(dettagli.join(' · ')) +
          ' · dal ' + esc(fd(b.attiva_dal)) + (b.attiva_al ? ' al ' + esc(fd(b.attiva_al)) : '') + '</div></div>' +
      (conBottoni ? '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<button class="btn sm" type="button" onclick="apriBaseOperativa(\'' + esc(b.id) + '\')">✏️ Modifica</button>' +
        // Fuori dalle date (ma non messa «non attiva»): il bottone non serve, si cambiano le date
        (b.attiva !== false && !attiva ? '' :
        '<button class="btn sm" type="button" onclick="cambiaAttivaBaseOperativa(\'' + esc(b.id) + '\',' + (b.attiva === false ? 'true' : 'false') + ')">' +
          (b.attiva === false ? '▶️ Riattiva' : '⏸️ Non attiva') + '</button>') + '</div>' : '') +
    '</div></div>';
}

function disegnaBasiOperative() {
  const box = ge('mbo-elenco');
  if (!box) return;
  const righe = basiOperativeStato.righe || [];
  box.innerHTML = righe.length ? righe.map(function(b) { return htmlRigaBaseOperativa(b, true); }).join('')
    : '<div class="empty">Nessuna base inserita: la calcolatrice dell\'uscita chiede i km a mano, come prima.</div>';
}

async function caricaSubappaltatoriBasi() {
  const { data, error } = await db.from('subappaltatori').select('id, ragione_sociale, indirizzo, attivo').order('ragione_sociale');
  basiSubappaltatoriElenco = error ? [] : (data || []);
}

async function apriBaseOperativa(id, subappaltatoreId) {
  if (!puoGestireBasiOperative()) return;
  await caricaSubappaltatoriBasi();
  const b = id ? (basiOperativeStato.righe || []).find(function(x) { return x.id === id; }) : null;
  ge('mbo1-id').value = b ? b.id : '';
  ge('mbo1-titolo').textContent = b ? '🏠 Modifica base operativa' : '🏠 Nuova base operativa';
  const sub = !b && subappaltatoreId ? basiSubappaltatoriElenco.find(function(s) { return s.id === subappaltatoreId; }) : null;
  ge('mbo1-nome').value = b ? b.nome : (sub ? sub.ragione_sociale : '');
  ge('mbo1-indirizzo').value = b ? (b.indirizzo || '') : (sub ? (sub.indirizzo || '') : '');
  ge('mbo1-citta').value = b ? (b.citta || '') : '';
  ge('mbo1-tipo').value = b ? b.tipo : (subappaltatoreId ? 'subappaltatore' : 'interna');
  ge('mbo1-sub').innerHTML = '<option value="">— scegli —</option>' + basiSubappaltatoriElenco
    .filter(function(s) { return s.attivo !== false || (b && b.subappaltatore_id === s.id); })
    .map(function(s) { return '<option value="' + esc(s.id) + '">' + esc(s.ragione_sociale) + '</option>'; }).join('');
  ge('mbo1-sub').value = b ? (b.subappaltatore_id || '') : (subappaltatoreId || '');
  const lavori = b ? (b.lavori_abilitati || []) : ['manutenzione_ordinaria'];
  document.querySelectorAll('#m-base-operativa .mbo1-lavoro').forEach(function(c) { c.checked = lavori.includes(c.value); });
  const num = function(x) { return x === null || x === undefined ? '' : String(x).replace('.', ','); };
  ge('mbo1-costo-tecnico').value = b ? num(b.costo_operaio_giorno) : '';
  ge('mbo1-costo-mezzo').value = b ? num(b.costo_mezzo_giorno) : '';
  ge('mbo1-prezzo-uscita').value = b ? num(b.prezzo_uscita_euro) : '';
  ge('mbo1-prezzo-ora').value = b ? num(b.prezzo_ora_euro) : '';
  ge('mbo1-voci').value = b ? (b.prezzi_voci || []).map(function(x) { return x.voce + ' = ' + num(x.prezzo); }).join('\n') : '';
  ge('mbo1-dal').value = b ? (b.attiva_dal || '') : dataLocaleISO();
  ge('mbo1-al').value = b ? (b.attiva_al || '') : '';
  ge('mbo1-note').value = b ? (b.note || '') : '';
  tipoBaseOperativaCambiato();
  openM('m-base-operativa');
}

function tipoBaseOperativaCambiato() {
  const sub = ge('mbo1-tipo').value === 'subappaltatore';
  ge('mbo1-riga-sub').style.display = sub ? '' : 'none';
  ge('mbo1-interna').style.display = sub ? 'none' : '';
  ge('mbo1-subappalto').style.display = sub ? '' : 'none';
}

function leggiVociBaseOperativa(testo) {
  const voci = [];
  const righe = String(testo || '').split('\n').map(function(r) { return r.trim(); }).filter(Boolean);
  for (const r of righe) {
    const m = /^(.+?)\s*[=;:]\s*([0-9.,\s]+)\s*€?$/.exec(r);
    // «1.234,50» o «9,50» o «9.50»
    const cifre = m ? m[2].replace(/\s/g, '') : '';
    const prezzo = m ? numeroUscita(cifre.indexOf(',') >= 0 ? cifre.replace(/\./g, '') : cifre) : null;
    if (!m || prezzo === null || isNaN(prezzo) || prezzo < 0) return { errore: 'Listino: scrivi una voce per riga come «Revisione estintore = 9,50» (riga: ' + r + ')' };
    voci.push({ voce: m[1].trim().slice(0, 200), prezzo: Math.round(prezzo * 100) / 100 });
  }
  if (voci.length > 100) return { errore: 'Listino: al massimo 100 voci' };
  return { voci: voci };
}

async function salvaBaseOperativa() {
  if (!puoGestireBasiOperative()) return;
  const id = v('mbo1-id');
  const tipo = v('mbo1-tipo');
  const nome = (v('mbo1-nome') || '').trim();
  if (!nome) { toast('Scrivi il nome della base', 'err'); ge('mbo1-nome').focus(); return; }
  const lavori = Array.from(document.querySelectorAll('#m-base-operativa .mbo1-lavoro:checked')).map(function(c) { return c.value; });
  if (!lavori.length) { toast('Scegli almeno un lavoro abilitato', 'err'); return; }
  const soldi = function(campo, nomeCampo) {
    const n = numeroUscita(v(campo));
    if (n !== null && (isNaN(n) || n < 0)) throw new Error(nomeCampo + ': scrivi un numero (es. 40 o 40,50)');
    return n;
  };
  const record = {
    nome: nome, tipo: tipo, indirizzo: (v('mbo1-indirizzo') || '').trim() || null, citta: (v('mbo1-citta') || '').trim() || null,
    lavori_abilitati: lavori, attiva_dal: v('mbo1-dal') || dataLocaleISO(), attiva_al: v('mbo1-al') || null,
    note: (v('mbo1-note') || '').trim() || null,
    subappaltatore_id: null, costo_operaio_giorno: null, costo_mezzo_giorno: null,
    prezzo_uscita_euro: null, prezzo_ora_euro: null, prezzi_voci: []
  };
  try {
    if (tipo === 'subappaltatore') {
      record.subappaltatore_id = v('mbo1-sub') || null;
      if (!record.subappaltatore_id) { toast('Scegli il subappaltatore della base', 'err'); return; }
      record.prezzo_uscita_euro = soldi('mbo1-prezzo-uscita', 'Prezzo a corpo dell\'uscita');
      record.prezzo_ora_euro = soldi('mbo1-prezzo-ora', 'Prezzo orario');
      const voci = leggiVociBaseOperativa(v('mbo1-voci'));
      if (voci.errore) { toast(voci.errore, 'err'); return; }
      record.prezzi_voci = voci.voci;
    } else {
      record.costo_operaio_giorno = soldi('mbo1-costo-tecnico', 'Costo di un tecnico al giorno');
      record.costo_mezzo_giorno = soldi('mbo1-costo-mezzo', 'Costo del mezzo al giorno');
    }
  } catch (e) { toast(e.message, 'err'); return; }
  if (record.attiva_al && record.attiva_al < record.attiva_dal) { toast('«Attiva fino al» non può venire prima di «Attiva dal»', 'err'); return; }
  const bottone = ge('mbo1-salva');
  if (bottone) bottone.disabled = true;
  const risposta = id
    ? await db.from('basi_operative').update(record).eq('id', id).select('id')
    : await db.from('basi_operative').insert(record).select('id');
  if (bottone) bottone.disabled = false;
  if (risposta.error) {
    toast(risposta.error.code === '23505' ? 'Esiste già una base con questo nome' : 'Non salvata: ' + risposta.error.message, 'err');
    return;
  }
  if (!risposta.data || !risposta.data.length) { toast('Non salvata: permesso negato', 'err'); return; }
  toast(id ? 'Base aggiornata' : 'Base inserita', 'ok');
  closeM('m-base-operativa');
  await caricaBasiOperative(true);
  disegnaBasiOperative();
  if (typeof schedaDocumentiAperta !== 'undefined' && schedaDocumentiAperta && schedaDocumentiAperta.tipo === 'subappaltatore' && schedaDocumentiAperta.dati) {
    mostraBasiSubappaltatore(schedaDocumentiAperta.dati);
  }
}

async function cambiaAttivaBaseOperativa(id, attiva) {
  if (!puoGestireBasiOperative()) return;
  if (!confirm(attiva ? 'Riattivare la base?' : 'Segnare la base come non attiva? Resta nell\'elenco, ma la calcolatrice dell\'uscita non la propone più.')) return;
  const { data, error } = await db.from('basi_operative').update({ attiva: attiva }).eq('id', id).select('id');
  if (error || !data || !data.length) { toast('Non salvato: ' + (error ? error.message : 'permesso negato'), 'err'); return; }
  toast(attiva ? 'Base riattivata' : 'Base non attiva', 'ok');
  await caricaBasiOperative(true);
  disegnaBasiOperative();
  if (typeof schedaDocumentiAperta !== 'undefined' && schedaDocumentiAperta && schedaDocumentiAperta.tipo === 'subappaltatore' && schedaDocumentiAperta.dati) {
    mostraBasiSubappaltatore(schedaDocumentiAperta.dati);
  }
}

// ── Scheda del subappaltatore (js/30): le sue basi ──────────────────────
async function mostraBasiSubappaltatore(s) {
  const anagrafica = ge('sdoc-anagrafica');
  if (!anagrafica || !s || !puoVedereBasiOperative()) return;
  let box = ge('sdoc-basi');
  if (!box) {
    box = document.createElement('div');
    box.id = 'sdoc-basi';
    box.className = 'card';
    box.style.marginTop = '12px';
    anagrafica.appendChild(box);
  }
  box.innerHTML = '<div class="load">Caricamento...</div>';
  const righe = await caricaBasiOperative(false);
  if (!ge('sdoc-basi')) return;
  const sue = (righe || []).filter(function(b) { return b.subappaltatore_id === s.id; });
  box.innerHTML = '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px">' +
      '<div style="font-size:14px;font-weight:700">🏠 Basi operative</div>' +
      (puoGestireBasiOperative() ? '<button class="btn sm" type="button" onclick="apriBaseOperativa(null,\'' + esc(s.id) + '\')">➕ Base operativa</button>' : '') +
    '</div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Da qui partono le sue uscite: la calcolatrice del diritto di uscita propone la base più vicina alla sede del cliente.</div>' +
    (sue.length ? sue.map(function(b) { return htmlRigaBaseOperativa(b, puoGestireBasiOperative()); }).join('')
      : '<div class="empty">Nessuna base operativa per questo subappaltatore.</div>');
}
