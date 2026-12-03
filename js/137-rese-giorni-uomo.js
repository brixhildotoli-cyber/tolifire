// =====================================================================
// js/137-rese-giorni-uomo.js — F16.18: rese delle lavorazioni e giorni uomo
// del preventivo (piano del titolare; decisione di Toli E11; vincoli di
// Erika del 03/12/2026; database: sql/104-rese-giorni-uomo). Caricare dopo
// js/136 e prima di js/19.
//
// NULLA DI GIÀ FATTO CAMBIA DA SOLO:
// - Editor delle voci (Acquisti e titolare): riquadro «👷 Giorni squadra e
//   manodopera» sotto i totali; bottone «👷 Calcola dalle rese» → finestra
//   m-giorni-uomo: ogni voce si lega a una resa (proposta dalle parole della
//   descrizione e dall'unità, si cambia a mano), condizioni del cantiere
//   (fattori), giorni squadra = quantità / resa × fattori arrotondati per
//   eccesso al passo della regola giorni_uomo_arrotondamento, giorni uomo =
//   giorni squadra × persone, costo = giorni uomo × costo_operaio_giorno
//   (regola di sql/62, E11: letta, mai scritta qui). Correzione del totale
//   solo con un motivo della lista. La voce di manodopera si AGGIUNGE come
//   voce NUOVA solo premendo «➕ Salva e aggiungi la voce» (le voci già
//   scritte non cambiano mai). Lavorazione senza resa: «➕ Resa
//   provvisoria» con la fonte (bollino «provvisoria»).
// - Invio a titolare e rappresentante (js/18e): senza giorni squadra o tempi
//   di consegna SOLO un avviso con «OK = invia comunque» (mai un blocco),
//   per i preventivi con un progetto o con i giorni già calcolati.
// - Rese e fattori (finestra m-rese): titolare (Impostazioni) e capo tecnico
//   (finestra «Lavorazioni e ore stimate» di js/35) aggiungono, correggono,
//   confermano e spengono; Acquisti le vede e aggiunge solo provvisorie.
// - Commessa (js/35): le lavorazioni con le ore stimate dalle rese del
//   preventivo sono PROPOSTE nella finestra «Lavorazioni e ore stimate»;
//   entrano solo se chi lavora le spunta e salva.
// Senza sql/104 (regola giorni_uomo_arrotondamento assente): niente
// riquadri, bottoni, avvisi né richieste in più; il sito resta com'era.
// =====================================================================

const RUOLI_GIORNI_UOMO_PREVENTIVO = ['titolare', 'commerciale'];
const RUOLI_GESTIONE_RESE = ['titolare', 'capo_tecnico'];

const FONTI_RESA = {
  titolare: 'Titolare',
  capo_tecnico: 'Stima del capo tecnico',
  scheda_fornitore: 'Scheda del fornitore',
  lavoro_simile: 'Lavoro simile',
  giornali: 'Giornali di cantiere'
};
const CONDIZIONI_FATTORE_RESA = {
  altezza: 'Lavoro in altezza',
  accessi: 'Accessi difficili',
  piano_senza_ascensore: 'Piano senza ascensore',
  notturno_festivo: 'Notturno o festivo',
  cantiere_abitato: 'Cantiere abitato'
};
const MOTIVI_CORREZIONE_GIORNI = {
  accesso_difficile: 'Accesso o spazi difficili',
  quantita_rilievo: 'Quantità diverse dal rilievo',
  indicazione_capo_tecnico: 'Indicazione del capo tecnico',
  lavoro_simile: 'Lavoro simile già fatto',
  squadra_diversa: 'Squadra diversa dal solito',
  vincoli_cliente: 'Orari o vincoli del cliente'
};

// sql/104 eseguito? Dalla regola giorni_uomo_arrotondamento (regole lette al
// login), senza richieste in più.
function reseGiorniUomoPronte() {
  return !!(typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe.giorni_uomo_arrotondamento);
}
function puoGiorniUomoPreventivo() {
  return reseGiorniUomoPronte() && RUOLI_GIORNI_UOMO_PREVENTIVO.includes(ROLE);
}
function puoGestireRese() {
  return reseGiorniUomoPronte() && RUOLI_GESTIONE_RESE.includes(ROLE);
}
function puoVedereRese() {
  return puoGestireRese() || puoGiorniUomoPreventivo();
}
function passoGiorniUomo() {
  const r = REGOLE_STATO.righe && REGOLE_STATO.righe.giorni_uomo_arrotondamento;
  const n = r ? Number(r.valore) : NaN;
  return n > 0 ? n : 0.5;
}
function costoGiornoUomo() {
  const n = typeof leggiRegolaSubito === 'function' ? Number(leggiRegolaSubito('costo_operaio_giorno')) : NaN;
  return isFinite(n) ? n : null;
}
function numeroGiorni(n) {
  return (Number(n) || 0).toLocaleString('it-IT', { maximumFractionDigits: 2 });
}

// ── Rese e fattori (lettura) ────────────────────────────────────────────
let reseStato = { rese: [], fattori: [], lavorazioni: [], letto: 0, errore: '' };

async function caricaReseFattori(forza) {
  if (!puoVedereRese()) return reseStato;
  if (!forza && reseStato.letto && Date.now() - reseStato.letto < 60000) return reseStato;
  const [r, f, l] = await Promise.all([
    db.from('rese').select('*').order('lavorazione_codice').order('descrizione', { nullsFirst: true }),
    db.from('fattori_resa').select('*').order('condizione').order('descrizione'),
    db.from('lavorazioni').select('codice,nome,famiglia,attiva').order('nome')
  ]);
  const errore = (r.error || f.error || l.error);
  if (errore) { reseStato.errore = errore.message || 'errore'; return reseStato; }
  const nomi = {};
  (l.data || []).forEach(function(x) { nomi[x.codice] = x.nome; });
  reseStato = {
    rese: (r.data || []).map(function(x) { return Object.assign({}, x, { lavorazione_nome: nomi[x.lavorazione_codice] || x.lavorazione_codice }); })
      .sort(function(a, b) { return String(a.lavorazione_nome).localeCompare(String(b.lavorazione_nome)) || String(a.descrizione || '').localeCompare(String(b.descrizione || '')); }),
    fattori: f.data || [],
    lavorazioni: (l.data || []).filter(function(x) { return x.codice !== 'comune'; }),
    letto: Date.now(),
    errore: ''
  };
  return reseStato;
}

function testoResa(r) {
  return r.lavorazione_nome + (r.descrizione ? ' - ' + r.descrizione : '') + ': ' +
    numeroGiorni(r.quantita_giorno) + ' ' + r.unita_misura + ' al giorno con ' + r.persone + (Number(r.persone) === 1 ? ' persona' : ' persone');
}
function bollinoProvvisoria(si) {
  return si ? ' <span class="bx bwarn" title="Resa provvisoria: da confermare">provvisoria</span>' : '';
}

// ── Conti (gemella di calcolo_giorni_uomo di sql/104) ───────────────────
function calcoloGiorniUomo(righe, fattoriScelti, rese, fattori, passo) {
  const perResa = {};
  const ordine = [];
  (righe || []).forEach(function(x) {
    const q = Number(x.quantita) || 0;
    if (!x.resa_id) return;
    if (!perResa[x.resa_id]) { perResa[x.resa_id] = { q: 0, voci: [] }; ordine.push(x.resa_id); }
    perResa[x.resa_id].q += q;
    if (x.voce) perResa[x.resa_id].voci.push(x.voce);
  });
  const scelti = (fattori || []).filter(function(f) { return (fattoriScelti || []).includes(f.id) && f.attivo; });
  const out = { righe: [], giorni_calcolati: 0, giorni_squadra: 0, persone: null, provvisoria: false, passo: passo };
  ordine.forEach(function(id) {
    const r = (rese || []).find(function(x) { return x.id === id && x.attiva; });
    const q = Math.round(perResa[id].q * 1e6) / 1e6;
    if (!r || !(q > 0)) return;
    let f = 1;
    scelti.forEach(function(x) { if (!x.lavorazione_codice || x.lavorazione_codice === r.lavorazione_codice) f *= Number(x.moltiplicatore); });
    f = Math.round(f * 10000) / 10000;
    const gs = Math.ceil(Math.round(q * f / Number(r.quantita_giorno) / passo * 1e6) / 1e6) * passo;
    const gu = Math.round(gs * Number(r.persone) * 100) / 100;
    out.righe.push({ resa: r, quantita: q, fattore: f, giorni_squadra: gs, giorni_uomo: gu, voci: perResa[id].voci });
    out.giorni_calcolati = Math.round((out.giorni_calcolati + gu) * 100) / 100;
    out.giorni_squadra = Math.round((out.giorni_squadra + gs) * 100) / 100;
    out.persone = Math.max(out.persone || 0, Number(r.persone));
    out.provvisoria = out.provvisoria || !!r.provvisoria;
  });
  return out;
}

// Proposta della resa per una voce: stessa unità e parole della descrizione
// in comune con il nome della lavorazione (es. "Porta REI 60" → porte REI).
const PAROLE_VUOTE_RESA = ['forn', 'posa', 'oper', 'comp', 'dell', 'alla', 'tipo', 'come', 'anch', 'lavo', 'mate', 'inst', 'mont', 'serv', 'nuov'];
function paroleChiaveResa(testo) {
  return String(testo || '').toLowerCase().split(/[^a-zà-ù0-9]+/)
    .filter(function(p) { return p.length >= 4 && !/^\d+$/.test(p); })
    .map(function(p) { return p.slice(0, 4); })
    .filter(function(p) { return !PAROLE_VUOTE_RESA.includes(p); });
}
function stessaUnitaResa(a, b) {
  const n = function(x) {
    const m = typeof unitaMisuraMenuVoce === 'function' ? unitaMisuraMenuVoce(x) : null;
    return m || String(x || '').trim().toLowerCase();
  };
  return n(a) && n(a) === n(b);
}
function indovinaResaVoce(voce, rese) {
  if (!voce || voce.categoria === 'manodopera') return '';
  const parole = paroleChiaveResa(voce.descrizione);
  let migliore = '', punti = 0;
  (rese || []).forEach(function(r) {
    if (!r.attiva || !stessaUnitaResa(voce.unita_misura, r.unita_misura)) return;
    const chiavi = paroleChiaveResa(r.lavorazione_nome + ' ' + (r.descrizione || '') + ' ' + String(r.lavorazione_codice).replace(/_/g, ' '));
    const n = chiavi.filter(function(k, i) { return chiavi.indexOf(k) === i && parole.includes(k); }).length;
    if (n > punti) { punti = n; migliore = r.id; }
  });
  return migliore;
}

// ── Editor delle voci: riquadro e lettura ───────────────────────────────
let giorniUomoEditor = { preventivoId: null, riga: null, stato: 'vuoto' };

async function caricaGiorniUomoEditor(id) {
  if (!puoGiorniUomoPreventivo() || !id) return;
  giorniUomoEditor = { preventivoId: id, riga: null, stato: 'carica' };
  aggiornaRiquadroGiorniUomo();
  const { data, error } = await db.from('preventivi_giorni_uomo').select('*').eq('preventivo_id', id).maybeSingle();
  if (giorniUomoEditor.preventivoId !== id) return;
  giorniUomoEditor = { preventivoId: id, riga: error ? null : data, stato: error ? 'errore' : 'ok', errore: error ? error.message : '' };
  aggiornaRiquadroGiorniUomo();
}

function aggiornaRiquadroGiorniUomo() {
  const box = ge('pvv-giorni-uomo');
  if (box) box.innerHTML = htmlGiorniUomoPreventivo();
}

function htmlGiorniUomoPreventivo() {
  if (!puoGiorniUomoPreventivo() || typeof currentPreventivoId === 'undefined' || giorniUomoEditor.preventivoId !== currentPreventivoId) return '';
  const s = giorniUomoEditor;
  const bloccato = typeof vociPreventivoBloccate !== 'undefined' && vociPreventivoBloccate;
  let corpo = '';
  if (s.stato === 'carica') corpo = '<div style="font-size:12px;color:var(--m)">Caricamento giorni uomo...</div>';
  else if (s.stato === 'errore') corpo = '<div class="al2 w" style="font-size:13px">Giorni uomo non letti: ' + esc(s.errore || '') + '</div>';
  else {
    const g = s.riga;
    const manca = [];
    if (!g || !(Number(g.giorni_uomo) > 0)) manca.push('i giorni squadra');
    if (!g || !g.tempi_consegna) manca.push('i tempi di consegna');
    if (g && Number(g.giorni_uomo) > 0) {
      const righe = (g.righe || []).map(function(r) {
        return '<div style="font-size:13px">• ' + esc(r.lavorazione_nome + (r.descrizione ? ' - ' + r.descrizione : '')) + ': ' +
          esc(numeroGiorni(r.quantita) + ' ' + r.unita_misura) + ' → <b>' + esc(numeroGiorni(r.giorni_squadra)) + ' gg × ' + esc(r.persone) + ' persone</b>' +
          (Number(r.fattore) !== 1 ? ' <span style="color:var(--m)">(fattori × ' + esc(numeroGiorni(r.fattore)) + ')</span>' : '') + bollinoProvvisoria(r.provvisoria) + '</div>';
      }).join('');
      corpo += righe +
        '<div style="font-size:13px;margin-top:6px">Totale: <b class="gu-totale">' + esc(numeroGiorni(g.giorni_uomo)) + ' giorni uomo</b> (' + esc(numeroGiorni(g.giorni_squadra)) + ' giorni squadra)' +
        ' · costo <b>' + esc(euro(g.costo_manodopera)) + '</b> (' + esc(euro(g.costo_giorno)) + ' al giorno per persona)' + bollinoProvvisoria(g.provvisoria) + '</div>' +
        (g.motivo_correzione ? '<div style="font-size:12px;color:var(--m)">Corretti da ' + esc(numeroGiorni(g.giorni_calcolati)) + ' a ' + esc(numeroGiorni(g.giorni_uomo)) + ': ' + esc(MOTIVI_CORREZIONE_GIORNI[g.motivo_correzione] || g.motivo_correzione) + '</div>' : '');
    }
    if (g && g.tempi_consegna) corpo += '<div style="font-size:13px;margin-top:4px">🚚 Tempi di consegna: <b>' + esc(g.tempi_consegna) + '</b></div>';
    if (manca.length) corpo += '<div class="al2 w gu-avviso" style="margin-top:8px;font-size:13px">⚠️ Mancano ' + esc(manca.join(' e ')) + ': all\'invio comparirà un avviso (puoi inviare lo stesso).</div>';
  }
  return '<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--b)">' +
    '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:6px">' +
    '<div style="font-size:14px;font-weight:700">👷 Giorni squadra e manodopera</div>' +
    (bloccato ? '' : '<button class="btn sm" type="button" id="pvv-giorni-uomo-apri" onclick="apriGiorniUomoPreventivo()">👷 Calcola dalle rese</button>') +
    '</div>' + corpo + '</div>';
}

if (typeof renderCostiPreventivo === 'function') {
  const renderCostiPreventivoSenzaGiorni = renderCostiPreventivo;
  // eslint-disable-next-line no-global-assign
  renderCostiPreventivo = async function() {
    const esito = await renderCostiPreventivoSenzaGiorni.apply(this, arguments);
    try { await caricaGiorniUomoEditor(currentPreventivoId); } catch (e) { console.warn('Giorni uomo del preventivo:', e); }
    return esito;
  };
}

// ── Finestra «👷 Giorni uomo dalle rese» ────────────────────────────────
let giorniUomoModulo = null;

async function apriGiorniUomoPreventivo() {
  if (!puoGiorniUomoPreventivo() || !currentPreventivoId) return;
  ge('gu-contenuto').innerHTML = '<div class="load">Caricamento rese...</div>';
  ge('gu-avviso').innerHTML = '';
  openM('m-giorni-uomo');
  const st = await caricaReseFattori(true);
  if (st.errore) { ge('gu-contenuto').innerHTML = '<div class="al2 e">Rese non lette: ' + esc(st.errore) + '</div>'; return; }
  const g = giorniUomoEditor.preventivoId === currentPreventivoId ? giorniUomoEditor.riga : null;
  const resaSalvata = function(voce) {
    if (!g) return '';
    const t = String(voce.descrizione || '').trim().slice(0, 200);
    const r = (g.righe || []).find(function(x) { return (x.voci || []).includes(t); });
    return r && st.rese.some(function(y) { return y.id === r.resa_id && y.attiva; }) ? r.resa_id : '';
  };
  giorniUomoModulo = {
    preventivoId: currentPreventivoId,
    voci: (vociPreventivoDati || []).map(function(voce, i) {
      return { indice: i, descrizione: String(voce.descrizione || '').trim(), unita_misura: voce.unita_misura, categoria: voce.categoria,
        quantita: typeof numeroPreventivo === 'function' ? numeroPreventivo(voce.quantita) : Number(voce.quantita) || 0,
        resa_id: g ? resaSalvata(voce) : indovinaResaVoce(voce, st.rese) };
    }).filter(function(x) { return x.descrizione && x.quantita > 0 && x.categoria !== 'manodopera'; }),
    fattori: g ? (g.fattori || []).map(function(f) { return f.id; }) : [],
    giorniCorretti: g && g.motivo_correzione ? Number(g.giorni_uomo) : '',
    motivo: g && g.motivo_correzione ? g.motivo_correzione : '',
    tempi: g && g.tempi_consegna ? g.tempi_consegna : ''
  };
  disegnaGiorniUomoModulo();
}

function calcoloModuloGiorniUomo() {
  const m = giorniUomoModulo;
  return calcoloGiorniUomo(m.voci.filter(function(x) { return x.resa_id; }).map(function(x) { return { resa_id: x.resa_id, quantita: x.quantita, voce: x.descrizione.slice(0, 200) }; }),
    m.fattori, reseStato.rese, reseStato.fattori, passoGiorniUomo());
}

function disegnaGiorniUomoModulo() {
  const m = giorniUomoModulo;
  if (!m) return;
  const attive = reseStato.rese.filter(function(r) { return r.attiva; });
  const opzioni = function(scelta) {
    return '<option value="">— nessuna (non è un lavoro di posa) —</option>' + attive.map(function(r) {
      return '<option value="' + esc(r.id) + '"' + (r.id === scelta ? ' selected' : '') + '>' + esc(testoResa(r) + (r.provvisoria ? ' (provvisoria)' : '')) + '</option>';
    }).join('');
  };
  const voci = m.voci.length ? m.voci.map(function(x, i) {
    return '<div class="gu-voce" style="padding:6px 0;border-bottom:1px solid var(--b)">' +
      '<div style="font-size:13px;overflow-wrap:anywhere">' + esc(x.descrizione) + ' <b style="white-space:nowrap">' + esc(numeroGiorni(x.quantita) + ' ' + (x.unita_misura || '')) + '</b></div>' +
      '<select class="gu-resa" data-indice="' + i + '" style="width:100%;margin-top:4px" onchange="giorniUomoModulo.voci[' + i + '].resa_id = this.value; disegnaGiorniUomoModulo()">' + opzioni(x.resa_id) + '</select></div>';
  }).join('') : '<div class="empty" style="padding:8px">Nessuna voce con quantità: aggiungi le voci, poi calcola.</div>';
  const fattoriAttivi = reseStato.fattori.filter(function(f) { return f.attivo; });
  const fattori = fattoriAttivi.length ? fattoriAttivi.map(function(f) {
    const on = m.fattori.includes(f.id);
    const lav = f.lavorazione_codice ? (reseStato.lavorazioni.find(function(l) { return l.codice === f.lavorazione_codice; }) || {}).nome || f.lavorazione_codice : 'tutte le lavorazioni';
    return '<label class="sq-scelta' + (on ? ' on' : '') + '"><input type="checkbox" class="gu-fattore" value="' + esc(f.id) + '"' + (on ? ' checked' : '') + ' onchange="scegliFattoreGiorniUomo(this)">' +
      '<span>' + esc(CONDIZIONI_FATTORE_RESA[f.condizione] || f.condizione) + ': ' + esc(f.descrizione) + ' <b>× ' + esc(numeroGiorni(f.moltiplicatore)) + '</b> <span style="color:var(--m)">(' + esc(lav) + ')</span></span></label>';
  }).join('') : '<div style="font-size:12px;color:var(--m)">Nessun fattore: li aggiungono titolare e capo tecnico da 📏 Rese.</div>';

  const c = calcoloModuloGiorniUomo();
  const costo = costoGiornoUomo();
  const totaleUsato = m.giorniCorretti !== '' && m.giorniCorretti !== null ? Number(m.giorniCorretti) : c.giorni_calcolati;
  const risultato = c.righe.length ? c.righe.map(function(r) {
    return '<div style="font-size:13px">• ' + esc(r.resa.lavorazione_nome + (r.resa.descrizione ? ' - ' + r.resa.descrizione : '')) + ': ' + esc(numeroGiorni(r.quantita) + ' ' + r.resa.unita_misura) +
      ' / ' + esc(numeroGiorni(r.resa.quantita_giorno)) + ' al giorno' + (r.fattore !== 1 ? ' × ' + esc(numeroGiorni(r.fattore)) : '') +
      ' → <b>' + esc(numeroGiorni(r.giorni_squadra)) + ' gg × ' + esc(r.resa.persone) + ' persone = ' + esc(numeroGiorni(r.giorni_uomo)) + ' giorni uomo</b>' + bollinoProvvisoria(r.resa.provvisoria) + '</div>';
  }).join('') +
    '<div id="gu-totale" style="font-size:14px;font-weight:700;margin-top:6px">Calcolati: ' + esc(numeroGiorni(c.giorni_calcolati)) + ' giorni uomo (' + esc(numeroGiorni(c.giorni_squadra)) + ' giorni squadra)' + bollinoProvvisoria(c.provvisoria) + '</div>'
    : '<div style="font-size:13px;color:var(--m)">Scegli la resa per le voci di posa.</div>';
  const anteprimaVoce = totaleUsato > 0 && costo !== null
    ? '<div class="al2 i" id="gu-anteprima-voce" style="font-size:13px;margin-top:8px">Voce proposta: <b>Manodopera</b> · ' + esc(numeroGiorni(totaleUsato)) + ' giorni × ' + esc(euro(costo)) + ' = <b>' + esc(euro(Math.round(totaleUsato * costo * 100) / 100)) + '</b> di costo (costo giorno uomo dalle Regole). Il prezzo al cliente lo metti tu o con 📈.</div>'
    : '';
  const haManodopera = (vociPreventivoDati || []).some(function(x) { return x.categoria === 'manodopera'; });
  const lavorazioniSenza = reseStato.lavorazioni.filter(function(l) { return l.attiva && !attive.some(function(r) { return r.lavorazione_codice === l.codice; }); });

  ge('gu-contenuto').innerHTML =
    '<div class="sq-gruppo">Voci del preventivo e resa</div>' + voci +
    (lavorazioniSenza.length ? '<div style="font-size:12px;color:var(--m);margin-top:6px">Senza resa: ' + esc(lavorazioniSenza.map(function(l) { return l.nome; }).join(', ')) + '.</div>' : '') +
    '<button type="button" class="btn sm" style="margin-top:6px" onclick="apriFormResa(null, true)">➕ Resa provvisoria</button> ' +
    '<button type="button" class="btn sm" style="margin-top:6px" onclick="apriReseFattori()">📏 Rese</button>' +
    '<div class="sq-gruppo" style="margin-top:12px">Condizioni del cantiere</div>' + fattori +
    '<div class="sq-gruppo" style="margin-top:12px">Giorni uomo</div>' + risultato +
    '<div class="fr" style="margin-top:8px">' +
      '<div class="f"><label>Correggi il totale (giorni uomo)</label><input type="text" inputmode="decimal" id="gu-corretti" placeholder="' + esc(numeroGiorni(c.giorni_calcolati)) + '" value="' + esc(m.giorniCorretti === '' ? '' : numeroGiorni(m.giorniCorretti)) + '" onchange="scriviCorrezioneGiorniUomo(this.value)"></div>' +
      '<div class="f"><label>Motivo della correzione</label><select id="gu-motivo" onchange="giorniUomoModulo.motivo = this.value"><option value="">—</option>' +
        Object.keys(MOTIVI_CORREZIONE_GIORNI).map(function(k) { return '<option value="' + k + '"' + (m.motivo === k ? ' selected' : '') + '>' + esc(MOTIVI_CORREZIONE_GIORNI[k]) + '</option>'; }).join('') + '</select></div>' +
    '</div>' +
    '<div class="f"><label>🚚 Tempi di consegna</label><input type="text" id="gu-tempi" maxlength="200" placeholder="es. 4 settimane dall\'ordine" value="' + esc(m.tempi) + '" oninput="giorniUomoModulo.tempi = this.value"></div>' +
    anteprimaVoce +
    (haManodopera ? '<div class="al2 w" style="font-size:12px;margin-top:6px">C\'è già una voce di manodopera: se aggiungi quella proposta controlla di non contare i giorni due volte.</div>' : '');
}

function scegliFattoreGiorniUomo(casella) {
  const m = giorniUomoModulo;
  if (!m) return;
  m.fattori = m.fattori.filter(function(x) { return x !== casella.value; });
  if (casella.checked) m.fattori.push(casella.value);
  disegnaGiorniUomoModulo();
}

function scriviCorrezioneGiorniUomo(valore) {
  const m = giorniUomoModulo;
  if (!m) return;
  const t = String(valore || '').replace(/\./g, '').replace(',', '.').trim();
  m.giorniCorretti = t === '' ? '' : Number(t);
  disegnaGiorniUomoModulo();
}

async function salvaGiorniUomoPreventivo(conVoce) {
  const m = giorniUomoModulo;
  if (!m) return;
  const errore = function(t) { ge('gu-avviso').innerHTML = '<div class="al2 e" style="margin-top:8px">' + esc(t) + '</div>'; };
  const c = calcoloModuloGiorniUomo();
  const passo = passoGiorniUomo();
  let corretti = null;
  if (m.giorniCorretti !== '' && m.giorniCorretti !== null) {
    corretti = Number(m.giorniCorretti);
    if (!(corretti >= 0) || Math.abs(Math.round(corretti / passo) * passo - corretti) > 1e-9) return errore('Giorni corretti: un numero multiplo di ' + numeroGiorni(passo) + '.');
    if (corretti === c.giorni_calcolati) corretti = null;
    else if (!m.motivo) return errore('Per correggere i giorni scegli il motivo dalla lista.');
  }
  const totale = corretti === null ? c.giorni_calcolati : corretti;
  if (conVoce && !(totale > 0)) return errore('Nessun giorno uomo: scegli la resa per le voci di posa.');
  const righe = m.voci.filter(function(x) { return x.resa_id; }).map(function(x) { return { resa_id: x.resa_id, quantita: x.quantita, voce: x.descrizione.slice(0, 200) }; });
  const bottoni = document.querySelectorAll('#m-giorni-uomo .ma button');
  bottoni.forEach(function(b) { b.disabled = true; });
  const { data, error } = await db.rpc('salva_giorni_uomo_preventivo', {
    p_preventivo: m.preventivoId, p_righe: righe, p_fattori: m.fattori.length ? m.fattori : null,
    p_giorni_uomo: corretti, p_motivo: corretti === null ? null : m.motivo, p_tempi_consegna: String(m.tempi || '').trim() || null
  });
  bottoni.forEach(function(b) { b.disabled = false; });
  if (error) return errore('Giorni uomo non salvati: ' + (error.message || 'errore'));
  giorniUomoEditor = { preventivoId: m.preventivoId, riga: data, stato: 'ok' };
  closeM('m-giorni-uomo');
  if (conVoce && currentPreventivoId === m.preventivoId) {
    aggiungiVoceManodoperaDaRese(data);
    toast('Giorni uomo salvati e voce di manodopera aggiunta: metti il prezzo e salva il preventivo', 'ok');
  } else {
    aggiornaRiquadroGiorniUomo();
    toast('Giorni uomo e tempi di consegna salvati', 'ok');
  }
}

// Voce NUOVA nell'editor (non salvata finché non si preme 💾 Salva): mai
// cambiata una voce già scritta.
function aggiungiVoceManodoperaDaRese(g) {
  if (!g || !(Number(g.giorni_uomo) > 0)) return;
  const dettaglio = (g.righe || []).map(function(r) {
    return r.lavorazione_nome + ' ' + numeroGiorni(r.giorni_squadra) + ' gg × ' + r.persone + ' persone';
  }).join('; ');
  registraStatoUndoPreventivo('manodopera-rese-' + Date.now());
  vociPreventivoDati.push({
    id: null,
    _chiave: 'nuova-' + Date.now() + '-' + Math.random().toString(36).slice(2),
    categoria: 'manodopera',
    descrizione: 'Manodopera per posa in opera' + (dettaglio ? ' (' + dettaglio + ')' : ''),
    unita_misura: 'giorni',
    quantita: Number(g.giorni_uomo),
    quantita_um: '',
    costo_unitario: Number(g.costo_giorno) || 0,
    prezzo_unitario: 0,
    ...(typeof scontoAcquistiEditorDisponibile !== 'undefined' && scontoAcquistiEditorDisponibile ? { sconto_acquisti_perc: 0 } : {})
  });
  disegnaVociPreventivo();
  if (typeof restaSuiBottoniFondoPreventivo === 'function') restaSuiBottoniFondoPreventivo();
}

// ── Avviso all'invio (mai blocco) ───────────────────────────────────────
async function avvisoGiorniSquadraPrimaInvio(preventivoId) {
  if (!puoGiorniUomoPreventivo() || !preventivoId) return true;
  const [p, g] = await Promise.all([
    db.from('preventivi').select('progetto_tecnico_id').eq('id', preventivoId).maybeSingle(),
    db.from('preventivi_giorni_uomo').select('giorni_uomo,tempi_consegna').eq('preventivo_id', preventivoId).maybeSingle()
  ]);
  if (p.error || g.error) return true; // non letti: come prima
  if (!g.data && !(p.data && p.data.progetto_tecnico_id)) return true;
  const manca = [];
  if (!g.data || !(Number(g.data.giorni_uomo) > 0)) manca.push('i giorni squadra (👷 Calcola dalle rese)');
  if (!g.data || !g.data.tempi_consegna) manca.push('i tempi di consegna');
  if (!manca.length) return true;
  return confirm('⚠️ Avviso: in questo preventivo mancano ' + manca.join(' e ') + '.\n\nNon è un blocco: OK = invia comunque, Annulla = torno a completarli.');
}

// ── Finestra «📏 Rese e fattori» ────────────────────────────────────────
// m-rese si apre anche sopra altre finestre (Lavorazioni e ore stimate,
// Giorni uomo): in fondo alla pagina, così resta davanti.
function portaSopraFinestraRese() {
  const el = ge('m-rese');
  if (el && el.parentNode === document.body && document.body.lastElementChild !== el) document.body.appendChild(el);
}

async function apriReseFattori() {
  if (!puoVedereRese()) return;
  ge('rs-contenuto').innerHTML = '<div class="load">Caricamento...</div>';
  ge('rs-form').innerHTML = '';
  portaSopraFinestraRese();
  openM('m-rese');
  await caricaReseFattori(true);
  disegnaReseFattori();
}

function disegnaReseFattori() {
  const st = reseStato;
  const box = ge('rs-contenuto');
  if (!box) return;
  if (st.errore) { box.innerHTML = '<div class="al2 e">Rese non lette: ' + esc(st.errore) + '</div>'; return; }
  const gestisce = puoGestireRese();
  const rese = st.rese.length ? st.rese.map(function(r) {
    return '<div class="rs-riga" style="padding:6px 0;border-bottom:1px solid var(--b);' + (r.attiva ? '' : 'opacity:.55') + '">' +
      '<div style="font-size:13px"><b>' + esc(testoResa(r)) + '</b>' + bollinoProvvisoria(r.provvisoria) + (r.attiva ? '' : ' <span class="bx bgray">spenta</span>') + '</div>' +
      '<div style="font-size:12px;color:var(--m)">Fonte: ' + esc(FONTI_RESA[r.fonte] || r.fonte) + (r.fonte_nota ? ' (' + esc(r.fonte_nota) + ')' : '') + ' · versione ' + esc(r.versione) +
        (r.aggiornata_da_nome ? ' · ' + esc(r.aggiornata_da_nome) : '') + '</div>' +
      (gestisce ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">' +
        '<button class="btn sm" type="button" data-id="' + esc(r.id) + '" onclick="apriFormResa(this.dataset.id)">✏️ Modifica</button>' +
        (r.provvisoria && r.attiva ? '<button class="btn sm" type="button" data-id="' + esc(r.id) + '" onclick="cambiaResa(this.dataset.id, {provvisoria:false})">✅ Conferma</button>' : '') +
        '<button class="btn sm" type="button" data-id="' + esc(r.id) + '" onclick="cambiaResa(this.dataset.id, {attiva:' + (r.attiva ? 'false' : 'true') + '})">' + (r.attiva ? '⏸ Spegni' : '▶️ Riaccendi') + '</button></div>' : '') +
      '</div>';
  }).join('') : '<div class="empty" style="padding:8px">Nessuna resa.</div>';
  const fattori = st.fattori.length ? st.fattori.map(function(f) {
    const lav = f.lavorazione_codice ? (st.lavorazioni.find(function(l) { return l.codice === f.lavorazione_codice; }) || {}).nome || f.lavorazione_codice : 'tutte';
    return '<div style="padding:6px 0;border-bottom:1px solid var(--b);' + (f.attivo ? '' : 'opacity:.55') + '"><div style="font-size:13px"><b>' +
      esc(CONDIZIONI_FATTORE_RESA[f.condizione] || f.condizione) + '</b>: ' + esc(f.descrizione) + ' <b>× ' + esc(numeroGiorni(f.moltiplicatore)) + '</b> (' + esc(lav) + ')' +
      (f.attivo ? '' : ' <span class="bx bgray">spento</span>') + '</div>' +
      (gestisce ? '<div style="display:flex;gap:6px;margin-top:4px"><button class="btn sm" type="button" data-id="' + esc(f.id) + '" onclick="apriFormFattore(this.dataset.id)">✏️ Modifica</button>' +
        '<button class="btn sm" type="button" data-id="' + esc(f.id) + '" onclick="cambiaFattore(this.dataset.id, {attivo:' + (f.attivo ? 'false' : 'true') + '})">' + (f.attivo ? '⏸ Spegni' : '▶️ Riaccendi') + '</button></div>' : '') + '</div>';
  }).join('') : '<div class="empty" style="padding:8px">Nessun fattore.</div>';
  const senza = st.lavorazioni.filter(function(l) { return l.attiva && !st.rese.some(function(r) { return r.attiva && r.lavorazione_codice === l.codice; }); });
  box.innerHTML =
    (senza.length ? '<div class="al2 w" style="font-size:12px;margin-bottom:8px">Lavorazioni attive senza resa: ' + esc(senza.map(function(l) { return l.nome; }).join(', ')) + '.</div>' : '') +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">' +
      (gestisce ? '<button class="btn sm p" type="button" onclick="apriFormResa(null, false)">➕ Resa</button>' : '') +
      '<button class="btn sm" type="button" onclick="apriFormResa(null, true)">➕ Resa provvisoria</button>' +
      (gestisce ? '<button class="btn sm" type="button" onclick="apriFormFattore(null)">➕ Fattore</button>' : '') +
    '</div>' +
    '<div class="sq-gruppo">Rese</div>' + rese +
    '<div class="sq-gruppo" style="margin-top:12px">Fattori (condizioni del cantiere)</div>' + fattori;
}

let formResaId = null;
async function apriFormResa(id, provvisoria) {
  if (!puoVedereRese()) return;
  if (!reseStato.letto) await caricaReseFattori(true);
  const r = id ? reseStato.rese.find(function(x) { return x.id === id; }) : null;
  if (id && (!r || !puoGestireRese())) return;
  formResaId = id || null;
  const soloProvvisoria = !puoGestireRese();
  const prov = r ? r.provvisoria : (soloProvvisoria || !!provvisoria);
  const unita = typeof UNITA_MISURA_VOCI_PREVENTIVO !== 'undefined' ? UNITA_MISURA_VOCI_PREVENTIVO.filter(function(u) { return !['ore', 'giorni', 'a corpo'].includes(u); }) : ['pz', 'm²', 'ml', 'm³', 'kg', 'l'];
  if (r && !unita.includes(r.unita_misura)) unita.push(r.unita_misura);
  const html = '<div class="card" style="margin-top:10px">' +
    '<div style="font-size:14px;font-weight:700;margin-bottom:6px">' + (r ? '✏️ Modifica resa' : (prov ? '➕ Resa provvisoria' : '➕ Resa')) + '</div>' +
    (prov && !r ? '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Per una lavorazione che non ha ancora la resa: la fonte è obbligatoria; il preventivo avrà il bollino «provvisoria» finché titolare o capo tecnico non la confermano.</div>' : '') +
    '<div class="f"><label>Lavorazione *</label><select id="rsf-lav"' + (r ? ' disabled' : '') + '>' + reseStato.lavorazioni.filter(function(l) { return l.attiva || (r && l.codice === r.lavorazione_codice); }).map(function(l) {
      return '<option value="' + esc(l.codice) + '"' + (r && r.lavorazione_codice === l.codice ? ' selected' : '') + '>' + esc(l.nome) + '</option>';
    }).join('') + '</select></div>' +
    '<div class="f"><label>Dettaglio (facoltativo)</label><input type="text" id="rsf-desc" maxlength="120" placeholder="es. porta a una anta" value="' + esc(r ? r.descrizione || '' : '') + '"></div>' +
    '<div class="fr fr3">' +
      '<div class="f"><label>Unità *</label><select id="rsf-um">' + unita.map(function(u) { return '<option' + (r && r.unita_misura === u ? ' selected' : '') + '>' + esc(u) + '</option>'; }).join('') + '</select></div>' +
      '<div class="f"><label>Quantità al giorno *</label><input type="text" inputmode="decimal" id="rsf-qg" value="' + esc(r ? numeroGiorni(r.quantita_giorno) : '') + '"></div>' +
      '<div class="f"><label>Persone *</label><input type="number" min="1" max="30" step="1" id="rsf-pers" value="' + esc(r ? r.persone : 2) + '"></div>' +
    '</div>' +
    '<div class="fr"><div class="f"><label>Fonte *</label><select id="rsf-fonte"><option value="">Scegli…</option>' + Object.keys(FONTI_RESA).map(function(k) {
      return '<option value="' + k + '"' + (r && r.fonte === k ? ' selected' : '') + '>' + esc(FONTI_RESA[k]) + '</option>';
    }).join('') + '</select></div>' +
    '<div class="f"><label>Nota sulla fonte</label><input type="text" id="rsf-nota" maxlength="500" placeholder="es. scheda tecnica del fornitore" value="' + esc(r ? r.fonte_nota || '' : '') + '"></div></div>' +
    '<label style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" id="rsf-prov"' + (prov ? ' checked' : '') + (soloProvvisoria ? ' disabled' : '') + '> Provvisoria</label>' +
    '<div id="rsf-avviso"></div>' +
    '<div class="ma"><button class="btn" type="button" onclick="chiudiFormResa()">Annulla</button><button class="btn p" type="button" id="rsf-salva" onclick="salvaFormResa()">💾 Salva resa</button></div></div>';
  const inGiorni = ge('m-giorni-uomo') && ge('m-giorni-uomo').classList.contains('on') && !(ge('m-rese') && ge('m-rese').classList.contains('on'));
  if (inGiorni) ge('gu-form').innerHTML = html;
  else { if (!(ge('m-rese') && ge('m-rese').classList.contains('on'))) { portaSopraFinestraRese(); openM('m-rese'); disegnaReseFattori(); } ge('rs-form').innerHTML = html; }
  const campo = ge('rsf-qg');
  if (campo) setTimeout(function() { campo.scrollIntoView({ block: 'center' }); }, 30);
}

function chiudiFormResa() {
  formResaId = null;
  if (ge('rs-form')) ge('rs-form').innerHTML = '';
  if (ge('gu-form')) ge('gu-form').innerHTML = '';
}

async function salvaFormResa() {
  const errore = function(t) { ge('rsf-avviso').innerHTML = '<div class="al2 e" style="margin-top:6px">' + esc(t) + '</div>'; };
  const qg = Number(String(v('rsf-qg') || '').replace(/\./g, '').replace(',', '.'));
  const pers = Number(v('rsf-pers'));
  const fonte = v('rsf-fonte');
  if (!(qg > 0)) return errore('Scrivi la quantità al giorno (maggiore di 0).');
  if (!(pers >= 1 && pers <= 30 && Math.round(pers) === pers)) return errore('Persone: un numero intero da 1 a 30.');
  if (!fonte) return errore('Scegli la fonte della resa.');
  const dati = {
    unita_misura: v('rsf-um'), quantita_giorno: Math.round(qg * 100) / 100, persone: pers, fonte: fonte,
    fonte_nota: String(v('rsf-nota') || '').trim() || null, descrizione: String(v('rsf-desc') || '').trim() || null,
    provvisoria: puoGestireRese() ? !!ge('rsf-prov').checked : true
  };
  ge('rsf-salva').disabled = true;
  const r = formResaId
    ? await db.from('rese').update(dati).eq('id', formResaId).select('id')
    : await db.from('rese').insert(Object.assign({ lavorazione_codice: v('rsf-lav') }, dati)).select('id');
  if (ge('rsf-salva')) ge('rsf-salva').disabled = false;
  if (r.error) return errore('Resa non salvata: ' + (/rese_una_attiva|duplicate/.test(r.error.message) ? 'c\'è già una resa attiva uguale (stessa lavorazione, unità e dettaglio)' : r.error.message));
  if (!r.data || !r.data.length) return errore('Resa non salvata: non hai il permesso.');
  const nuovaId = r.data[0].id;
  chiudiFormResa();
  await caricaReseFattori(true);
  toast('Resa salvata', 'ok');
  if (ge('m-rese') && ge('m-rese').classList.contains('on')) disegnaReseFattori();
  if (giorniUomoModulo && ge('m-giorni-uomo').classList.contains('on')) {
    const resa = reseStato.rese.find(function(x) { return x.id === nuovaId; });
    giorniUomoModulo.voci.forEach(function(x) { if (!x.resa_id && resa && stessaUnitaResa(x.unita_misura, resa.unita_misura) && indovinaResaVoce(x, [resa])) x.resa_id = resa.id; });
    disegnaGiorniUomoModulo();
  }
}

async function cambiaResa(id, dati) {
  if (!puoGestireRese()) return;
  const { data, error } = await db.from('rese').update(dati).eq('id', id).select('id');
  if (error || !data || !data.length) { toast('Resa non cambiata: ' + (error ? error.message : 'non hai il permesso'), 'err'); return; }
  await caricaReseFattori(true);
  disegnaReseFattori();
  toast(dati.provvisoria === false ? 'Resa confermata' : 'Resa aggiornata', 'ok');
}

let formFattoreId = null;
function apriFormFattore(id) {
  if (!puoGestireRese()) return;
  const f = id ? reseStato.fattori.find(function(x) { return x.id === id; }) : null;
  formFattoreId = id || null;
  ge('rs-form').innerHTML = '<div class="card" style="margin-top:10px">' +
    '<div style="font-size:14px;font-weight:700;margin-bottom:6px">' + (f ? '✏️ Modifica fattore' : '➕ Fattore') + '</div>' +
    '<div class="fr"><div class="f"><label>Condizione *</label><select id="rff-cond">' + Object.keys(CONDIZIONI_FATTORE_RESA).map(function(k) {
      return '<option value="' + k + '"' + (f && f.condizione === k ? ' selected' : '') + '>' + esc(CONDIZIONI_FATTORE_RESA[k]) + '</option>';
    }).join('') + '</select></div>' +
    '<div class="f"><label>Moltiplicatore * (es. 1,2)</label><input type="text" inputmode="decimal" id="rff-molt" value="' + esc(f ? numeroGiorni(f.moltiplicatore) : '') + '"></div></div>' +
    '<div class="f"><label>Descrizione *</label><input type="text" id="rff-desc" maxlength="200" placeholder="es. Lavoro oltre 3 m (trabattello)" value="' + esc(f ? f.descrizione : '') + '"></div>' +
    '<div class="f"><label>Vale per</label><select id="rff-lav"><option value="">Tutte le lavorazioni</option>' + reseStato.lavorazioni.map(function(l) {
      return '<option value="' + esc(l.codice) + '"' + (f && f.lavorazione_codice === l.codice ? ' selected' : '') + '>' + esc(l.nome) + '</option>';
    }).join('') + '</select></div>' +
    '<div id="rff-avviso"></div>' +
    '<div class="ma"><button class="btn" type="button" onclick="chiudiFormResa()">Annulla</button><button class="btn p" type="button" id="rff-salva" onclick="salvaFormFattore()">💾 Salva fattore</button></div></div>';
}

async function salvaFormFattore() {
  const errore = function(t) { ge('rff-avviso').innerHTML = '<div class="al2 e" style="margin-top:6px">' + esc(t) + '</div>'; };
  const molt = Number(String(v('rff-molt') || '').replace(',', '.'));
  const desc = String(v('rff-desc') || '').trim();
  if (!(molt >= 0.5 && molt <= 5)) return errore('Moltiplicatore da 0,5 a 5 (es. 1,2 = 20% in più).');
  if (desc.length < 3) return errore('Scrivi la descrizione (almeno 3 caratteri).');
  const dati = { condizione: v('rff-cond'), moltiplicatore: Math.round(molt * 100) / 100, descrizione: desc, lavorazione_codice: v('rff-lav') || null };
  const r = formFattoreId
    ? await db.from('fattori_resa').update(dati).eq('id', formFattoreId).select('id')
    : await db.from('fattori_resa').insert(dati).select('id');
  if (r.error || !r.data || !r.data.length) return errore('Fattore non salvato: ' + (r.error ? r.error.message : 'non hai il permesso'));
  formFattoreId = null;
  chiudiFormResa();
  await caricaReseFattori(true);
  disegnaReseFattori();
  toast('Fattore salvato', 'ok');
}

async function cambiaFattore(id, dati) {
  if (!puoGestireRese()) return;
  const { data, error } = await db.from('fattori_resa').update(dati).eq('id', id).select('id');
  if (error || !data || !data.length) { toast('Fattore non cambiato: ' + (error ? error.message : 'non hai il permesso'), 'err'); return; }
  await caricaReseFattori(true);
  disegnaReseFattori();
}

// ── Impostazioni (titolare) ─────────────────────────────────────────────
// loadImp gira insieme alla lettura delle regole al login: prima si aspetta
// quella (cache di js/01, nessuna richiesta in più se già letta).
async function mostraReseImpostazioni() {
  const card = ge('si-rese-card');
  if (!card) return;
  card.style.display = 'none';
  if (ROLE !== 'titolare') return;
  if (typeof caricaRegole === 'function') await caricaRegole(false);
  card.style.display = reseGiorniUomoPronte() ? '' : 'none';
}

// ── Commessa (js/35): proposte con le ore stimate dalle rese ────────────
async function proposteLavorazioniDalleRese(commessaId) {
  if (!puoGestireRese() || !commessaId) return [];
  const { data, error } = await db.rpc('giorni_uomo_commessa', { p_commessa: commessaId });
  if (error || !data || !Array.isArray(data.righe)) return [];
  return data.righe.map(function(r) {
    return {
      nome: String(r.nome || '').trim().slice(0, 200),
      unita_misura: r.unita_misura || null,
      quantita: r.quantita === null || r.quantita === undefined ? null : Number(r.quantita),
      ore_stimate: Number(r.ore_stimate) >= 0 ? Number(r.ore_stimate) : '',
      categoria: 'resa',
      provvisoria: !!r.provvisoria,
      dettaglioResa: numeroGiorni(r.giorni_squadra) + ' gg × ' + r.persone + ' persone',
      spuntata: true
    };
  }).filter(function(p) { return p.nome; });
}
