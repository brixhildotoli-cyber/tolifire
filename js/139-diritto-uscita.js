// =====================================================================
// js/139-diritto-uscita.js — F16.36: diritto di uscita e visita minima
// (formula sui km reali; piano del titolare, vincoli di Erika del
// 03-04/12/2026; database: sql/114-diritto-uscita-visita-minima).
// Caricare dopo js/138 e prima di js/19.
//
// UNA CALCOLATRICE, MAI UN PREZZO CAMBIATO DA SOLO:
// - Finestra «🚐 Diritto di uscita» (m-diritto-uscita): km dalla base più
//   vicina e minuti di viaggio delle mappe (solo andata) scritti a mano
//   (sedi_cliente non ha ancora km né durata: F16.17 e F16.46), tecnici,
//   ore di lavoro, provvigione sul lavoro, pedaggi veri, spese di accesso,
//   materiale. Risultato mentre si scrive con calcolaUscita (gemella di
//   calcola_uscita di sql/114, stesse regole): diritto di uscita D, visita
//   minima, giorni di trasferta e il dettaglio del conto.
// - Oltre km_limite_contratti (300 km): avviso GIALLO «niente contratto
//   ordinario, preventivo dedicato con lo sblocco del titolare». Solo
//   avviso (vincolo di Erika): nessun flusso si ferma.
// - Si apre da: editor delle voci del preventivo (riquadro sotto i giorni
//   uomo; «➕ Aggiungi come voce» aggiunge una voce NUOVA Trasporto non
//   salvata finché non si preme 💾 Salva, dopo il calcolo confermato dal
//   database), buono di lavoro (js/42: solo proposta, il buono e la bozza
//   della fattura di js/43 calcolano come prima) e scheda del cliente
//   (bottone in alto).
// Ruoli: commerciale, capo_tecnico, segreteria, titolare, rappresentante
// (il database rifiuta gli altri anche da console).
// Senza sql/114 (regola costo_km_euro assente) niente bottoni né richieste.
// =====================================================================

const RUOLI_DIRITTO_USCITA = ['commerciale', 'capo_tecnico', 'segreteria', 'titolare', 'rappresentante'];
// Chi aggiunge la voce nell'editor del preventivo (chi lo scrive)
const RUOLI_VOCE_USCITA = ['commerciale', 'titolare'];

// Valori di partenza (gli stessi di sql/62, sql/94, sql/96, sql/114)
const REGOLE_USCITA_BASE = {
  costo_operaio_giorno: 150, costo_mezzo_giorno: 30, resa_lavoro_perc: 85, giornata_prezzo_ore: 8,
  margine_minimo_totale: 29, maggiorazione_viaggio_perc: 25, minuti_fissi_intervento: 15,
  attesa_compresa_min: 10, pasto_oltre_ore: 3, costo_pasto: 25, costo_pernotto: 35,
  pratica_ufficio_euro: 6, diritto_uscita_minimo: 35, pedaggio_euro_km: 0.06, pedaggio_oltre_km: 30,
  km_limite_contratti: 300, costo_km_euro: 0.154, trasferta_oltre_ore: 8, visita_minima_minuti: 30
};

// sql/114 eseguito? Dalla regola costo_km_euro (regole lette al login)
function dirittoUscitaPronto() {
  return !!(typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe &&
    REGOLE_STATO.righe.costo_km_euro && REGOLE_STATO.righe.giornata_prezzo_ore);
}
function puoDirittoUscita() {
  return dirittoUscitaPronto() && RUOLI_DIRITTO_USCITA.includes(ROLE);
}

function regolaUscita(chiave) {
  const riga = typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe ? REGOLE_STATO.righe[chiave] : null;
  const v = riga ? numeroRegola(riga.valore) : null;
  return v !== null ? v : REGOLE_USCITA_BASE[chiave];
}

function arrotondaEccesso5(x) {
  return Math.ceil(Number(Number(x).toFixed(6)) / 5) * 5;
}

function numeroUscita(x) {
  if (x === null || x === undefined) return null;
  const t = String(x).trim().replace(/\s/g, '').replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return isFinite(n) ? n : NaN;
}

// Gemella di calcola_uscita (sql/114; il conto è conto_uscita di sql/115).
// d = { km, durata_min, tecnici, ore_lavoro, p_uscita, p_lavoro
// (percentuali), pedaggi (null = stimati), spese_accesso, materiale }.
// base (facoltativo, F16.37 js/140) = { costo_operaio_giorno,
// costo_mezzo_giorno (base interna, vuoti = Regole), costo_aggiunto (es. il
// coordinamento del subappaltatore) }: senza, i numeri di sql/114.
// Ritorna il conto o { errore }.
function calcolaUscita(d, base) {
  const b = base || {};
  const opGiorno = numeroUscita(b.costo_operaio_giorno), mezzoGiorno = numeroUscita(b.costo_mezzo_giorno);
  const aggiunto = numeroUscita(b.costo_aggiunto) || 0;
  const costiBase = (opGiorno !== null && !isNaN(opGiorno)) || (mezzoGiorno !== null && !isNaN(mezzoGiorno));
  const giornoOp = costiBase && opGiorno !== null && !isNaN(opGiorno) ? opGiorno : regolaUscita('costo_operaio_giorno');
  const giornoMezzo = costiBase && mezzoGiorno !== null && !isNaN(mezzoGiorno) ? mezzoGiorno : regolaUscita('costo_mezzo_giorno');
  const km = numeroUscita(d.km), durata = numeroUscita(d.durata_min);
  const n = Math.round(numeroUscita(d.tecnici) || 1);
  const lavoro = numeroUscita(d.ore_lavoro) || 0;
  const pu = numeroUscita(d.p_uscita) || 0, pl = numeroUscita(d.p_lavoro) || 0;
  const pedDati = numeroUscita(d.pedaggi);
  const spese = numeroUscita(d.spese_accesso) || 0, mat = numeroUscita(d.materiale) || 0;
  // Testo che non è un numero (es. "due"): fermarsi, non contarlo come 0.
  const nonNumero = [['tecnici', 'i tecnici'], ['ore_lavoro', 'le ore di lavoro'], ['p_uscita', 'la provvigione'],
    ['p_lavoro', 'la provvigione'], ['pedaggi', 'i pedaggi'], ['spese_accesso', 'le spese di accesso'], ['materiale', 'il materiale']]
    .find(function (c) { return isNaN(numeroUscita(d[c[0]])); });
  if (nonNumero) return { errore: 'Scrivi ' + nonNumero[1] + ' con un numero (es. 2 o 2,5)' };
  if (km === null || isNaN(km) || km < 0 || km > 5000) return { errore: 'Scrivi i km dalla base più vicina (da 0 a 5000)' };
  if (durata === null || isNaN(durata) || durata < 0 || durata > 6000) return { errore: 'Scrivi i minuti di viaggio delle mappe, solo andata (da 0 a 6000)' };
  if (!(n >= 1 && n <= 20)) return { errore: 'Tecnici: da 1 a 20' };
  if (isNaN(lavoro) || lavoro < 0 || lavoro > 200) return { errore: 'Ore di lavoro: da 0 a 200' };
  if (isNaN(pu) || isNaN(pl) || pu < 0 || pu > 50 || pl < 0 || pl > 50) return { errore: 'Provvigione: da 0 a 50%' };
  if (isNaN(pedDati) || (pedDati !== null && pedDati < 0) || isNaN(spese) || spese < 0 || isNaN(mat) || mat < 0) {
    return { errore: 'Pedaggi, spese di accesso e materiale non possono essere negativi' };
  }
  const margine = regolaUscita('margine_minimo_totale');
  const denU = 1 - margine / 100 - pu / 100, denL = 1 - margine / 100 - pl / 100;
  if (denU <= 0.05 || denL <= 0.05) return { errore: 'Margine minimo più provvigione troppo alti: il prezzo non si può calcolare' };

  const c = !costiBase && typeof costoOrarioRegole === 'function' ? costoOrarioRegole(n, true, false)
    : Math.round((giornoOp * n + giornoMezzo) /
      (Math.max(regolaUscita('giornata_prezzo_ore'), 1) * Math.max(regolaUscita('resa_lavoro_perc'), 1) / 100) * 10000) / 10000;
  const viaggio = 2 * durata * (1 + regolaUscita('maggiorazione_viaggio_perc') / 100) / 60;
  const tempo = viaggio + (regolaUscita('minuti_fissi_intervento') + regolaUscita('attesa_compresa_min')) / 60;
  const stimata = viaggio + lavoro;
  let costoTempo = tempo * c, giorni = 1, notti = 0, pasti = 0;
  const trasferta = regolaUscita('trasferta_oltre_ore');
  if (stimata > trasferta) {
    giorni = Math.ceil(stimata / trasferta);
    notti = giorni - 1;
    pasti = 2 * giorni - 1;
    costoTempo = Math.max(costoTempo, giorni * (giornoOp * n + giornoMezzo));
  } else if (stimata > regolaUscita('pasto_oltre_ore')) {
    pasti = 1;
  }
  const costoKm = 2 * km * regolaUscita('costo_km_euro');
  const pedaggi = pedDati !== null ? pedDati : regolaUscita('pedaggio_euro_km') * 2 * Math.max(km - regolaUscita('pedaggio_oltre_km'), 0);
  const costoPasti = pasti * regolaUscita('costo_pasto') * n;
  const costoNotti = notti * regolaUscita('costo_pernotto') * n;
  const pratica = regolaUscita('pratica_ufficio_euro');
  const costo = costoTempo + costoKm + pedaggi + spese + costoPasti + costoNotti + pratica + aggiunto;
  const dCalc = costo / denU;
  const minimo = regolaUscita('diritto_uscita_minimo');
  const D = Math.max(arrotondaEccesso5(dCalc), minimo);
  const lavoroVisita = (regolaUscita('visita_minima_minuti') / 60 * c + mat) / denL;
  const limite = regolaUscita('km_limite_contratti');
  const r2 = function(x) { return Math.round(x * 100) / 100; };
  return {
    km: km, durata_min: durata, tecnici: n, ore_lavoro: lavoro, costo_orario: c,
    viaggio_prezzo_ore: viaggio, tempo_ore: tempo, uscita_stimata_ore: stimata,
    giorni: giorni, notti: notti, pasti: pasti,
    costo_tempo: r2(costoTempo), costo_km: r2(costoKm), pedaggi: r2(pedaggi), pedaggi_stimati: pedDati === null,
    spese_accesso: r2(spese), costo_pasti: r2(costoPasti), costo_pernotti: r2(costoNotti), pratica: r2(pratica),
    costo_totale: r2(costo), divisore_uscita: denU, divisore_lavoro: denL,
    diritto_uscita_calcolato: r2(dCalc), diritto_uscita: D, minimo_applicato: arrotondaEccesso5(dCalc) < minimo,
    lavoro_visita: r2(lavoroVisita), visita_minima: arrotondaEccesso5(D + lavoroVisita),
    km_limite: limite, oltre_limite: km > limite,
    avviso: km > limite ? 'Sede oltre ' + numeroIt(limite) + ' km dalla base più vicina: niente contratto ordinario, solo un preventivo dedicato con lo sblocco del titolare' : null
  };
}

function oreMinutiUscita(ore) {
  const m = Math.round(Number(ore || 0) * 60);
  return Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min';
}

// ── Finestra «🚐 Diritto di uscita» ─────────────────────────────────────
let uscitaModulo = { origine: null, clienteId: null, sedi: [], verificato: null };

async function apriDirittoUscita(opzioni) {
  if (typeof caricaRegole === 'function') await caricaRegole(false);
  if (!puoDirittoUscita()) return;
  const o = opzioni || {};
  uscitaModulo = { origine: o.origine || 'cliente', clienteId: o.clienteId || null, sedi: [], verificato: null };
  ['du-km', 'du-durata', 'du-pedaggi'].forEach(function(id) { ge(id).value = ''; });
  ge('du-tecnici').value = String(o.tecnici || 1);
  ge('du-ore').value = o.ore ? String(o.ore).replace('.', ',') : '0';
  ge('du-provv').value = '0';
  ge('du-spese').value = '0';
  ge('du-materiale').value = '0';
  ge('du-sede-riga').style.display = 'none';
  ge('du-sede').innerHTML = '';
  ge('du-esito-db').innerHTML = '';
  const aggiungi = ge('du-aggiungi');
  const puoVoce = uscitaModulo.origine === 'preventivo' && RUOLI_VOCE_USCITA.includes(ROLE) &&
    !(typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate);
  aggiungi.style.display = puoVoce ? '' : 'none';
  ge('du-nota-origine').innerHTML = uscitaModulo.origine === 'buono'
    ? 'Solo una proposta: il buono e la bozza della fattura restano come sono. Se serve, il diritto di uscita si scrive a mano in fattura o nel preventivo.'
    : (uscitaModulo.origine === 'preventivo'
      ? 'Niente cambia da solo: con <b>➕ Aggiungi come voce</b> la voce si aggiunge in fondo all\'elenco e si salva con 💾 Salva.'
      : 'Solo calcolo: nessun prezzo salvato cambia.');
  // F16.37 (js/140): basi operative, solo con sql/115 (nessuna richiesta senza)
  if (typeof preparaBasiUscita === 'function') await preparaBasiUscita();
  aggiornaDirittoUscita();
  openM('m-diritto-uscita');
  if (uscitaModulo.clienteId) {
    try {
      const { data } = await db.from('sedi_cliente').select('*').eq('cliente_id', uscitaModulo.clienteId).order('tipo');
      uscitaModulo.sedi = data || [];
      if (uscitaModulo.sedi.length) {
        ge('du-sede').innerHTML = '<option value="">—</option>' + uscitaModulo.sedi.map(function(s) {
          return '<option value="' + esc(s.id) + '">' + esc((s.tipo || 'sede').toUpperCase() + (s.nome ? ' — ' + s.nome : '') +
            ': ' + [s.via, s.civico].filter(Boolean).join(' ') + (s.citta ? ' (' + s.citta + ')' : '')) + '</option>';
        }).join('');
        if (o.sedeId) ge('du-sede').value = o.sedeId;
        ge('du-sede-riga').style.display = '';
        sedeDirittoUscitaScelta();
      }
    } catch (e) { console.warn('Sedi per il diritto di uscita:', e); }
  }
}

// Sede scelta: se un giorno la sede avrà km e durata (F16.17, F16.46) si
// propongono; oggi si scrivono a mano.
function sedeDirittoUscitaScelta() {
  const s = uscitaModulo.sedi.find(function(x) { return x.id === ge('du-sede').value; });
  const info = ge('du-sede-info');
  if (!s) { info.textContent = ''; return; }
  const haKm = s.km_base !== undefined && s.km_base !== null;
  const haDurata = s.durata_base_min !== undefined && s.durata_base_min !== null;
  if (haKm && !ge('du-km').value) ge('du-km').value = String(s.km_base).replace('.', ',');
  if (haDurata && !ge('du-durata').value) ge('du-durata').value = String(s.durata_base_min).replace('.', ',');
  info.textContent = haKm || haDurata ? 'Km e minuti proposti dalla sede: controllali.'
    : 'La sede non ha ancora km e minuti salvati: scrivili dalle mappe.';
  aggiornaDirittoUscita();
}

function datiModuloUscita() {
  return {
    km: ge('du-km').value, durata_min: ge('du-durata').value, tecnici: ge('du-tecnici').value,
    ore_lavoro: ge('du-ore').value, p_uscita: 0, p_lavoro: ge('du-provv').value,
    pedaggi: ge('du-pedaggi').value, spese_accesso: ge('du-spese').value, materiale: ge('du-materiale').value
  };
}

function aggiornaDirittoUscita() {
  uscitaModulo.verificato = null;
  if (ge('du-esito-db')) ge('du-esito-db').innerHTML = '';
  const box = ge('du-risultato');
  if (!box) return;
  // F16.37 (js/140): con le basi operative il conto parte dalla più vicina
  if (typeof basiUscitaInUso === 'function' && basiUscitaInUso()) { aggiornaUscitaBasi(box); return; }
  const d = datiModuloUscita();
  if (!String(d.km).trim() || !String(d.durata_min).trim()) {
    box.innerHTML = '<div style="font-size:13px;color:var(--m)">Scrivi i km e i minuti di viaggio: il conto compare qui.</div>';
    return;
  }
  const r = calcolaUscita(d);
  box.innerHTML = htmlRisultatoUscita(r);
}

function htmlRisultatoUscita(r) {
  if (r.errore) return '<div class="al2 e" style="font-size:13px">' + esc(r.errore) + '</div>';
  const righe = [
    ['Viaggio di prezzo A/R (mappe + ' + numeroIt(regolaUscita('maggiorazione_viaggio_perc')) + '%)', oreMinutiUscita(r.viaggio_prezzo_ore)],
    ['Tempo pagato (viaggio + ' + numeroIt(regolaUscita('minuti_fissi_intervento')) + ' min fissi + ' + numeroIt(regolaUscita('attesa_compresa_min')) + ' min di attesa)',
      oreMinutiUscita(r.tempo_ore) + ' × ' + euroOraUscita(r.costo_orario) + ' = ' + euro(r.costo_tempo)],
    ['Km A/R ' + numeroIt(2 * r.km) + ' × ' + numeroIt(regolaUscita('costo_km_euro')) + ' €/km', euro(r.costo_km)],
    ['Pedaggi' + (r.pedaggi_stimati ? ' (stimati)' : ''), euro(r.pedaggi)],
    ['Spese di accesso (ZTL, parcheggio)', euro(r.spese_accesso)],
    ['Pasti (' + r.pasti + ' × ' + r.tecnici + ' persone)', euro(r.costo_pasti)],
    ['Notti (' + r.notti + ' × ' + r.tecnici + ' persone)', euro(r.costo_pernotti)],
    ['Gestione del buono', euro(r.pratica)],
    ['<b>Costo dell\'uscita</b>', '<b>' + euro(r.costo_totale) + '</b>']
  ];
  return (r.oltre_limite ? '<div class="al2 w du-avviso-limite" style="font-size:13px;margin-bottom:8px">⚠️ ' + esc(r.avviso) + '. È solo un avviso: puoi continuare.</div>' : '') +
    '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px">' +
      '<div class="card" style="flex:1;min-width:150px;margin:0;padding:10px"><div style="font-size:12px;color:var(--m)">🚐 Diritto di uscita</div>' +
        '<div class="du-d" style="font-size:22px;font-weight:700">' + euro(r.diritto_uscita) + '</div>' +
        '<div style="font-size:11px;color:var(--m)">' + (r.minimo_applicato ? 'minimo delle Regole' : 'calcolato ' + euro(r.diritto_uscita_calcolato) + ', per eccesso a 5 €') + '</div></div>' +
      '<div class="card" style="flex:1;min-width:150px;margin:0;padding:10px"><div style="font-size:12px;color:var(--m)">🔧 Visita minima</div>' +
        '<div class="du-v" style="font-size:22px;font-weight:700">' + euro(r.visita_minima) + '</div>' +
        '<div style="font-size:11px;color:var(--m)">uscita + ' + numeroIt(regolaUscita('visita_minima_minuti')) + ' min di lavoro (' + euro(r.lavoro_visita) + ')</div></div>' +
    '</div>' +
    '<div style="font-size:13px;margin-bottom:6px">Uscita stimata (viaggio + lavoro): <b>' + oreMinutiUscita(r.uscita_stimata_ore) + '</b>' +
      (r.giorni > 1 ? ' → <b class="du-giorni">trasferta di ' + r.giorni + ' giorni</b> (' + r.notti + (r.notti === 1 ? ' notte' : ' notti') + ', ' + r.pasti + ' pasti; tempo almeno ' + r.giorni + ' giornate)' : '') + '</div>' +
    '<details><summary style="font-size:12px;cursor:pointer">Come si arriva al prezzo</summary>' +
      '<div style="font-size:12px;margin-top:6px">' + righe.map(function(x) {
        return '<div style="display:flex;justify-content:space-between;gap:8px;padding:2px 0;border-top:0.5px solid var(--bo)"><span>' + x[0] + '</span><span style="white-space:nowrap">' + x[1] + '</span></div>';
      }).join('') +
      '<div style="margin-top:4px;color:var(--m)">Prezzo = costo ÷ ' + numeroIt(Math.round(r.divisore_uscita * 100) / 100) + ' (margine minimo ' + numeroIt(regolaUscita('margine_minimo_totale')) +
        '%; il diritto di uscita non paga provvigione), per eccesso a 5 €, mai sotto ' + euro(regolaUscita('diritto_uscita_minimo')) + '.</div></div></details>';
}

function euroOraUscita(n) {
  return Number(n || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €/h';
}

// Calcolo del database (stesse regole): conferma e rifiuto dei ruoli non ammessi
async function calcoloUscitaDatabase() {
  if (typeof basiUscitaInUso === 'function' && basiUscitaInUso()) return calcoloUscitaBasiDatabase();
  const d = datiModuloUscita();
  const r = calcolaUscita(d);
  if (r.errore) { toast(r.errore, 'err'); return null; }
  const sede = ge('du-sede').value || null;
  const { data, error } = await db.rpc('calcola_uscita', {
    p_sede_id: sede, p_tecnici: r.tecnici, p_ore_lavoro: r.ore_lavoro, p_uscita: 0, p_lavoro: numeroUscita(d.p_lavoro) || 0,
    p_km: r.km, p_durata_min: r.durata_min, p_pedaggi: r.pedaggi_stimati ? null : r.pedaggi,
    p_spese_accesso: r.spese_accesso, p_materiale: numeroUscita(d.materiale) || 0
  });
  const esito = ge('du-esito-db');
  if (error) {
    if (esito) esito.innerHTML = '<div class="al2 e" style="font-size:13px">Calcolo non riuscito: ' + esc(error.message) + '</div>';
    return null;
  }
  const uguale = Number(data.diritto_uscita) === r.diritto_uscita && Number(data.visita_minima) === r.visita_minima;
  if (esito) {
    esito.innerHTML = uguale
      ? '<div class="al2 ok" style="font-size:13px">✓ Calcolo confermato dal database: ' + euro(data.diritto_uscita) + ' di uscita, ' + euro(data.visita_minima) + ' di visita minima.</div>'
      : '<div class="al2 w" style="font-size:13px">Il database calcola ' + euro(data.diritto_uscita) + ' (visita minima ' + euro(data.visita_minima) + '): le Regole sono appena cambiate? Vale quello del database.</div>';
  }
  if (!uguale && ge('du-risultato')) ge('du-risultato').innerHTML = htmlRisultatoUscita(Object.assign({}, r, data));
  uscitaModulo.verificato = data;
  return data;
}

// Voce NUOVA nell'editor del preventivo (non salvata finché non si preme
// 💾 Salva): mai cambiata una voce già scritta.
async function aggiungiVoceDirittoUscita() {
  if (uscitaModulo.origine !== 'preventivo' || !RUOLI_VOCE_USCITA.includes(ROLE) ||
      (typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate) ||
      typeof vociPreventivoDati === 'undefined') return;
  const r = await calcoloUscitaDatabase();
  if (!r) return;
  const dettaglio = numeroIt(r.km) + ' km dalla base' + (r.base_nome ? ' ' + r.base_nome : '') + ', ' + r.tecnici + (Number(r.tecnici) === 1 ? ' tecnico' : ' tecnici') +
    (Number(r.giorni) > 1 ? ', trasferta di ' + r.giorni + ' giorni' : '');
  if (typeof registraStatoUndoPreventivo === 'function') registraStatoUndoPreventivo('diritto-uscita-' + Date.now());
  vociPreventivoDati.push({
    id: null,
    _chiave: 'nuova-' + Date.now() + '-' + Math.random().toString(36).slice(2),
    categoria: 'trasporto',
    descrizione: 'Diritto di uscita (' + dettaglio + ')',
    unita_misura: 'a corpo',
    quantita: 1,
    quantita_um: '',
    costo_unitario: Number(r.costo_totale) || 0,
    prezzo_unitario: Number(r.diritto_uscita) || 0,
    ...(typeof scontoAcquistiEditorDisponibile !== 'undefined' && scontoAcquistiEditorDisponibile ? { sconto_acquisti_perc: 0 } : {})
  });
  closeM('m-diritto-uscita');
  disegnaVociPreventivo();
  if (typeof restaSuiBottoniFondoPreventivo === 'function') restaSuiBottoniFondoPreventivo();
  toast('Voce «Diritto di uscita» aggiunta: premi 💾 Salva per tenerla', 'ok');
}

// ── Dove si apre ────────────────────────────────────────────────────────
// Editor delle voci del preventivo (js/18c, sotto i giorni uomo)
function htmlDirittoUscitaPreventivo() {
  if (!puoDirittoUscita() || !RUOLI_VOCE_USCITA.includes(ROLE)) return '';
  const voci = typeof vociPreventivoDati !== 'undefined' ? vociPreventivoDati : [];
  const presente = voci.some(function(v) { return /^diritto di uscita/i.test(String(v.descrizione || '').trim()); });
  return '<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--b)">' +
    '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:4px">' +
    '<div style="font-size:14px;font-weight:700">🚐 Diritto di uscita</div>' +
    '<button class="btn sm" type="button" id="pvv-diritto-uscita-apri" onclick="apriDirittoUscita({origine:\'preventivo\'})">🚐 Calcola uscita</button>' +
    '</div><div style="font-size:12px;color:var(--m)">' +
    (presente ? 'C\'è già una voce «Diritto di uscita» nell\'elenco.' : 'Dai km veri dalla base e dai minuti delle mappe: diritto di uscita e visita minima. La voce si aggiunge solo se lo scegli.') +
    '</div></div>';
}

// Buono di lavoro (js/42): solo proposta
function htmlDirittoUscitaBuono(s) {
  if (!puoDirittoUscita() || !s) return '';
  return '<div style="font-size:12px;margin-top:8px">🚐 <b>Diritto di uscita</b>: proposta dai km e dai minuti delle mappe (il buono non cambia). ' +
    '<button class="btn sm" type="button" data-cli="' + esc(s.cliente_id || '') + '" data-ore="' + esc(s.ore_lavorate || '') + '" ' +
    'onclick="apriDirittoUscita({origine:\'buono\',clienteId:this.dataset.cli||null,ore:Number(this.dataset.ore)||0})">🚐 Calcola uscita</button></div>';
}

// Scheda del cliente: bottone in alto
if (typeof openClienteDetail === 'function') {
  const openClienteDetailPrimaUscita = openClienteDetail;
  // eslint-disable-next-line no-global-assign
  openClienteDetail = async function() {
    const r = await openClienteDetailPrimaUscita.apply(this, arguments);
    try {
      const b = ge('cli-det-uscita');
      if (b) b.style.display = puoDirittoUscita() ? '' : 'none';
    } catch (e) { console.warn('Diritto di uscita nella scheda del cliente:', e); }
    return r;
  };
}
