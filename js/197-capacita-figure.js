// =====================================================================
// F25.2 — CRUSCOTTO CAPACITÀ E PUNTO DI PAREGGIO DELLE FIGURE (piano del
// titolare, Fase 25). Un riquadro «📊 Carico e capacità delle figure»
// nella dashboard del titolare (e dell'informatico, ROLE 'titolare'),
// sotto il «🧭 Cruscotto» (js/193). Si AGGIUNGE: tessere e riquadri di
// sempre restano come sono.
//   - Per figura (Segreteria, Acquisti, Commerciale, Ingegnere, Service,
//     Squadre di posa) e per mese, negli ultimi 6 mesi chiusi: ore di
//     carico contro la capacità (145 ore utili per persona, part-time in
//     proporzione) e la saturazione in %, con la media e il mese di punta
//     (80° percentile); a parte il mese in corso «fin qui».
//   - Avviso se una figura resta oltre l'85% per 2 mesi: la figura in più,
//     l'alternativa senza assunzioni e, per le figure d'ufficio (Segreteria
//     e Acquisti), il punto di pareggio (costo ÷ 29%) contro la crescita del
//     fatturato degli ultimi 3 mesi; per tecnici e squadre (costo già nei
//     prezzi) nessuna condizione di fatturato. Anche in «Cosa tocca a me».
//   - «👥 Persone e costi»: figura e part-time di ogni persona, costo
//     annuo della figura in più (DA CONFERMARE CON TOLI finché il titolare
//     non lo salva). I minuti per attività sono in Impostazioni > Regole.
// Tutti i conti li fa il database (RPC carico_ruoli di sql/385, solo
// titolare: 42501 a tutti gli altri, anche da console). Senza sql/385
// (carico_ruoli_attivo non risponde) il riquadro non c'è e la dashboard è
// quella di prima. Lavorando «Entra come» il riquadro non compare.
// =====================================================================

const CAPACITA = { attivo: null, dati: null, letto: 0, inCorso: null };
const CAPACITA_CACHE_MS = 60 * 1000;
const ICONE_FIGURA_CAP = { segreteria: '🗂', acquisti: '🛒', commerciale: '🤝', ingegnere: '📐', service: '🔧', posa: '👷' };
const NOMI_FIGURA_CAP = {
  segreteria: 'Segreteria', acquisti: 'Acquisti', commerciale: 'Commerciale', ingegnere: 'Ingegnere',
  service: 'Service (tecnici manutentori)', posa: 'Squadre di posa', nessuna: 'Non conta'
};
const NOMI_RUOLO_CAP = {
  segreteria: 'Segreteria', commerciale: 'Acquisti', rappresentante: 'Rappresentante', ingegnere: 'Ingegnere',
  tecnico: 'Tecnico', capo_tecnico: 'Capo tecnico'
};
const MESI_CAP = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

async function capacitaFigureDisponibile() {
  if (CAPACITA.attivo !== null) return CAPACITA.attivo;
  try {
    const { data, error } = await db.rpc('carico_ruoli_attivo');
    CAPACITA.attivo = !error && data === true;
  } catch (e) {
    return false;   // rete: si riprova al prossimo caricamento
  }
  return CAPACITA.attivo;
}

function capacitaPerMe() {
  return typeof ROLE !== 'undefined' && ROLE === 'titolare' && !(typeof ENTRA_COME !== 'undefined' && ENTRA_COME);
}

// Una lettura condivisa (riquadro e Cosa tocca a me) per un minuto
async function leggiCaricoRuoli(forza) {
  if (!forza && CAPACITA.dati && Date.now() - CAPACITA.letto < CAPACITA_CACHE_MS) return CAPACITA.dati;
  if (!forza && CAPACITA.inCorso) return CAPACITA.inCorso;
  CAPACITA.inCorso = (async function() {
    const { data, error } = await db.rpc('carico_ruoli', { p_mese: null });
    if (error) { console.warn('Carico delle figure:', error.message); return { errore: error.message || 'errore' }; }
    CAPACITA.dati = data || {};
    CAPACITA.letto = Date.now();
    return CAPACITA.dati;
  })();
  try { return await CAPACITA.inCorso; } finally { CAPACITA.inCorso = null; }
}

// ── Formati ─────────────────────────────────────────────────────────
function oreCap(n) {
  return (Number(n) || 0).toLocaleString('it-IT', { maximumFractionDigits: 1 });
}
function percCap(n) {
  return (n === null || n === undefined) ? '—' : (Number(n) || 0).toLocaleString('it-IT', { maximumFractionDigits: 0 }) + '%';
}
function meseCap(ym, lungo) {
  const p = String(ym || '').split('-');
  const i = Number(p[1]) - 1;
  if (!(i >= 0 && i < 12)) return ym || '';
  return lungo ? MESI_CAP[i] + ' ' + p[0] : MESI_CAP[i];
}
function coloreSatCap(s, soglia) {
  if (s === null || s === undefined) return 'var(--m)';
  if (s > soglia) return 'var(--r)';
  if (s > soglia - 15) return 'var(--a)';
  return 'var(--g)';
}

// ── Riquadro della dashboard ────────────────────────────────────────
async function caricaCapacitaFigure(forza) {
  const box = ge('tit-capacita');
  if (!box) return;
  if (!capacitaPerMe() || !(await capacitaFigureDisponibile())) { box.innerHTML = ''; return; }
  if (!CAPACITA.dati) box.innerHTML = '<div class="tit-section" style="margin-top:14px">📊 Carico e capacità delle figure</div>' +
    '<div class="rap-list-card" style="margin-bottom:14px;font-size:13px;color:var(--m)">Calcolo del carico…</div>';
  const d = await leggiCaricoRuoli(!!forza);
  if (!capacitaPerMe()) { box.innerHTML = ''; return; }
  disegnaCapacitaFigure(d);
}

function cellaMeseCap(m, soglia, inCorso) {
  if (!m) return '<td></td>';
  const s = m.saturazione;
  const titolo = oreCap(m.carico) + ' h di carico su ' + oreCap(m.capacita) + ' h di capacità' + (inCorso ? ' (fin qui)' : '');
  const val = s === null || s === undefined
    ? (Number(m.carico) > 0 ? '<span style="color:var(--a)" title="Nessuna persona in questa figura">senza persone</span>' : '<span style="color:var(--m)">—</span>')
    : '<b style="color:' + coloreSatCap(s, soglia) + '">' + esc(percCap(s)) + '</b>';
  return '<td style="text-align:center;padding:4px 6px;white-space:nowrap' + (inCorso ? ';background:var(--gyl)' : '') + '" title="' + esc(titolo) + '">' +
    val + '<div style="font-size:10px;color:var(--m)">' + esc(oreCap(m.carico)) + '/' + esc(oreCap(m.capacita)) + ' h</div></td>';
}

function testoAvvisoCap(f, d) {
  const par = d.parametri || {};
  const fat = d.fatturato || {};
  const ultimi = (f.mesi || []).slice(-(Number(par.mesi_avviso) || 2)).map(function(m) { return meseCap(m.mese) + ' ' + percCap(m.saturazione); }).join(', ');
  let html = '<div class="al2 e cap-avviso" data-figura="' + esc(f.figura) + '" style="margin:8px 0 0">' +
    '<b>' + esc((ICONE_FIGURA_CAP[f.figura] || '') + ' ' + f.nome) + ' oltre la soglia (' + esc(percCap(par.soglia)) + ') da ' + esc(String(f.mesi_oltre)) + ' mesi</b> (' + esc(ultimi) + ').<br>' +
    'Prima di assumere, l\'alternativa: ' + esc(f.alternativa) + '.<br>' +
    'Se non basta: ' + esc(f.figura_in_piu) + '.';
  if (f.ufficio) {
    if (f.pareggio_mese !== null && f.pareggio_mese !== undefined) {
      const cresc = Number(fat.crescita_mese) || 0;
      html += '<br><b>Punto di pareggio:</b> ' + esc(euro(f.costo_annuo)) + ' l\'anno ÷ ' + esc(String(par.margine).replace('.', ',')) + '% = ' +
        esc(euro(f.pareggio_anno)) + ' di fatturato in più all\'anno (' + esc(euro(f.pareggio_mese)) + ' al mese). ' +
        'Crescita del fatturato degli ultimi 3 mesi: ' + (cresc >= 0 ? '+' : '−') + esc(euro(Math.abs(cresc))) + ' al mese → ' +
        (f.pareggio_coperto ? '<b>la crescita la paga</b>.' : '<b>non ancora</b>: prima l\'alternativa.') +
        (f.costo_da_confermare ? ' <i>(costo di partenza da confermare: «👥 Persone e costi»)</i>' : '');
    } else {
      html += '<br><b>Punto di pareggio:</b> manca il costo della figura in più: scrivilo in «👥 Persone e costi».';
    }
  } else {
    html += '<br>Il costo di tecnici e squadre è già dentro i prezzi: conta solo la saturazione, nessuna condizione di fatturato.';
  }
  return html + '</div>';
}

function dettaglioFiguraCap(f, d) {
  const par = d.parametri || {};
  const righe = (d.mesi || []).map(function(m) {
    const c = m.conteggi || {};
    let t;
    switch (f.figura) {
      case 'segreteria':
        t = c.fatture + ' fatture × ' + par.fattura_segreteria_min + ' min, ' + c.appuntamenti + ' appuntamenti × ' + par.appuntamento_segreteria_min +
          ' min, ' + c.commesse + ' commesse × ' + par.commessa_segreteria_min + ' min, ' + c.fatture_passive + ' fatture passive × ' + par.fattura_passiva_segreteria_min + ' min';
        break;
      case 'acquisti':
        t = c.preventivi + ' preventivi × ' + par.preventivo_acquisti_min + ' min, ' + c.commesse + ' commesse × ' + par.commessa_acquisti_min + ' min';
        break;
      case 'commerciale':
        t = c.preventivi + ' preventivi × ' + par.preventivo_commerciale_min + ' min';
        break;
      case 'ingegnere':
        t = par.preventivo_ingegnere_perc + '% di ' + c.preventivi + ' preventivi × ' + par.preventivo_ingegnere_min + ' min, ' + c.commesse + ' commesse × ' + par.commessa_ingegnere_min + ' min';
        break;
      case 'service':
        t = c.buoni + ' buoni' + (c.buoni_senza_orari ? ' (' + c.buoni_senza_orari + ' senza orari: ' + par.buono_service_min + ' min l\'uno)' : '');
        break;
      default:
        t = c.giorni_squadra + ' giorni-squadra';
    }
    return '<li>' + esc(meseCap(m.mese, true) + (m.in_corso ? ' (fin qui)' : '') + ': ' + oreCap((m.carico || {})[f.figura]) + ' h — ' + t) + '</li>';
  }).join('');
  const persone = (f.persone || []).map(function(p) {
    return esc((p.nome || '—') + (Number(p.percentuale) < 100 ? ' ' + oreCap(p.percentuale) + '%' : ''));
  }).join(', ');
  return '<details class="cap-dettaglio" style="margin-top:4px"><summary style="cursor:pointer;font-size:12px;color:var(--m)">Come si calcola</summary>' +
    '<div style="font-size:12px;margin:4px 0 6px">Persone: ' + (persone || 'nessuna') + ' · capacità ' + esc(oreCap(f.capacita_oggi)) + ' h al mese</div>' +
    '<ul style="font-size:12px;margin:0 0 6px 18px;padding:0">' + righe + '</ul></details>';
}

function disegnaCapacitaFigure(d) {
  const box = ge('tit-capacita');
  if (!box) return;
  const testa = '<div class="tit-section" style="margin-top:14px">📊 Carico e capacità delle figure</div>';
  const bottoni = '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">' +
    '<button class="btn sm" type="button" onclick="apriPersoneCostiCapacita()">👥 Persone e costi</button>' +
    '<button class="btn sm" type="button" title="Ricalcola" onclick="caricaCapacitaFigure(true)">↻ Aggiorna</button></div>';
  if (!d || d.errore) {
    box.innerHTML = testa + '<div class="rap-list-card" style="margin-bottom:14px;font-size:13px">Carico delle figure non letto. Riprova con ↻.' + bottoni + '</div>';
    return;
  }
  const par = d.parametri || {};
  const soglia = Number(par.soglia) || 85;
  const figure = d.figure || [];
  const mesi = (figure[0] && figure[0].mesi) || [];
  const inCorso = figure[0] && figure[0].in_corso;
  let tab = '<div style="overflow-x:auto"><table class="cap-tabella" style="border-collapse:collapse;width:100%;font-size:12px">' +
    '<thead><tr><th style="text-align:left;padding:4px 6px">Figura</th>' +
    mesi.map(function(m) { return '<th style="padding:4px 6px">' + esc(meseCap(m.mese)) + '</th>'; }).join('') +
    (inCorso ? '<th style="padding:4px 6px;background:var(--gyl)">' + esc(meseCap(inCorso.mese)) + '<div style="font-size:10px;font-weight:400">fin qui</div></th>' : '') +
    '<th style="padding:4px 6px">Media</th><th style="padding:4px 6px">Punta</th></tr></thead><tbody>';
  figure.forEach(function(f) {
    tab += '<tr class="cap-riga" data-figura="' + esc(f.figura) + '" style="border-top:1px solid var(--bo)">' +
      '<td style="padding:4px 6px;min-width:130px"><b>' + esc((ICONE_FIGURA_CAP[f.figura] || '') + ' ' + f.nome) + '</b>' +
      '<div style="font-size:11px;color:var(--m)">' + esc(String((f.persone || []).length)) + ' pers. · ' + esc(oreCap(f.capacita_oggi)) + ' h</div>' +
      dettaglioFiguraCap(f, d) + '</td>' +
      (f.mesi || []).map(function(m) { return cellaMeseCap(m, soglia, false); }).join('') +
      (inCorso ? cellaMeseCap(f.in_corso, soglia, true) : '') +
      '<td style="text-align:center;padding:4px 6px"><b style="color:' + coloreSatCap(f.media, soglia) + '">' + esc(percCap(f.media)) + '</b><div style="font-size:10px;color:var(--m)">' + esc(oreCap(f.media_ore)) + ' h</div></td>' +
      '<td style="text-align:center;padding:4px 6px"><b style="color:' + coloreSatCap(f.punta, soglia) + '">' + esc(percCap(f.punta)) + '</b><div style="font-size:10px;color:var(--m)">' + esc(oreCap(f.punta_ore)) + ' h</div></td>' +
      '</tr>';
  });
  tab += '</tbody></table></div>';
  const avvisi = figure.filter(function(f) { return f.avviso; });
  const fat = d.fatturato || {};
  const nota = '<div style="font-size:11px;color:var(--m);margin-top:6px">Saturazione = ore di carico ÷ ' + esc(oreCap(par.ore_mese)) +
    ' h utili per persona (part-time in proporzione), da ' + esc(meseCap(d.dal, true)) + ' a ' + esc(meseCap(d.al, true)) +
    '. Punta = 80° percentile dei mesi. Rosso oltre la soglia (' + esc(percCap(soglia)) + '). Fatturato al mese: ultimi 3 mesi ' +
    esc(euro(fat.media_ultimi_3)) + ', 3 mesi prima ' + esc(euro(fat.media_3_prima)) + '. I minuti per attività sono in Impostazioni › Regole.</div>';
  box.innerHTML = testa + '<div class="rap-list-card" style="margin-bottom:14px;font-size:13px">' +
    (avvisi.length ? avvisi.map(function(f) { return testoAvvisoCap(f, d); }).join('') + '<div style="height:8px"></div>' : '') +
    tab + nota + bottoni + '</div>';
}

// ── Persone e costi (finestra) ──────────────────────────────────────
async function apriPersoneCostiCapacita() {
  if (!capacitaPerMe()) return;
  openM('m-capacita-figure');
  const box = ge('capf-contenuto');
  if (box) box.innerHTML = '<div style="font-size:13px;color:var(--m)">Lettura…</div>';
  const d = await leggiCaricoRuoli(false);
  disegnaPersoneCostiCapacita(d);
}

function disegnaPersoneCostiCapacita(d) {
  const box = ge('capf-contenuto');
  if (!box) return;
  if (!d || d.errore) { box.innerHTML = '<div class="al2 e">Dati non letti: chiudi e riprova.</div>'; return; }
  const ufficio = (d.figure || []).filter(function(f) { return f.ufficio; });
  let html = '<h4 style="margin:0 0 6px">💶 Costo della figura in più (solo figure d\'ufficio)</h4>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Serve al punto di pareggio: costo all\'anno ÷ ' + esc(String((d.parametri || {}).margine).replace('.', ',')) +
    '% = fatturato in più che serve. Per tecnici e squadre il costo è già dentro i prezzi.</div>';
  ufficio.forEach(function(f) {
    html += '<div class="capf-costo" data-figura="' + esc(f.figura) + '" style="display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--bo)">' +
      '<div style="flex:1 1 220px"><b>' + esc((ICONE_FIGURA_CAP[f.figura] || '') + ' ' + f.figura_in_piu) + '</b>' +
      (f.costo_da_confermare ? '<div style="font-size:11px;color:var(--a);font-weight:700">DA CONFERMARE CON TOLI (valore di partenza)</div>' : '') + '</div>' +
      '<input type="text" inputmode="decimal" id="capf-costo-' + esc(f.figura) + '" value="' + esc(f.costo_annuo === null || f.costo_annuo === undefined ? '' : String(f.costo_annuo).replace('.', ',')) + '" placeholder="€ l\'anno" style="width:120px">' +
      '<span style="font-size:12px">€/anno</span>' +
      '<button class="btn sm" type="button" onclick="salvaCostoFiguraCap(\'' + esc(f.figura) + '\')">💾 Salva</button></div>';
  });
  const persone = d.persone || [];
  html += '<h4 style="margin:16px 0 6px">👥 Persone: figura e ore</h4>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Ogni persona attiva conta ' + esc(oreCap((d.parametri || {}).ore_mese)) +
    ' h al mese nella figura del suo ruolo. Per un part-time scrivi la percentuale (50 = metà delle ore); per contare un tecnico nel Service o nella posa, o il capo tecnico, scegli la figura.</div>';
  const opzioni = ['segreteria', 'acquisti', 'commerciale', 'ingegnere', 'service', 'posa', 'nessuna'];
  persone.forEach(function(p) {
    const sel = '<select id="capf-figura-' + esc(p.utente_id) + '" style="max-width:190px">' +
      '<option value="">Del ruolo: ' + esc(NOMI_FIGURA_CAP[p.predefinita] || p.predefinita) + '</option>' +
      opzioni.map(function(o) { return '<option value="' + o + '"' + (p.scelta === o ? ' selected' : '') + '>' + esc(NOMI_FIGURA_CAP[o]) + '</option>'; }).join('') +
      '</select>';
    html += '<div class="capf-persona" data-utente="' + esc(p.utente_id) + '" style="display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--bo)">' +
      '<div style="flex:1 1 180px"><b>' + esc(p.nome || '—') + '</b><div style="font-size:11px;color:var(--m)">' + esc(NOMI_RUOLO_CAP[p.ruolo] || p.ruolo) +
      (p.ruolo === 'tecnico' ? ' · 6 mesi: ' + esc(oreCap(p.ore_buoni)) + ' h nei buoni, ' + esc(oreCap(p.ore_giornale)) + ' h in cantiere' : '') + '</div></div>' +
      sel +
      '<input type="text" inputmode="decimal" id="capf-perc-' + esc(p.utente_id) + '" value="' + esc(String(p.percentuale).replace('.', ',')) + '" style="width:60px"><span style="font-size:12px">%</span>' +
      '<button class="btn sm" type="button" onclick="salvaPersonaCap(\'' + esc(p.utente_id) + '\')">💾 Salva</button></div>';
  });
  if (!persone.length) html += '<div class="empty">Nessuna persona attiva nei ruoli che contano</div>';
  box.innerHTML = html;
}

function numeroCampoCap(id) {
  const el = ge(id);
  const t = String(el ? el.value : '').trim().replace(/\s/g, '').replace(/€|%/g, '');
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : (/^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t));
  return isFinite(n) ? n : NaN;
}

async function dopoSalvataggioCap() {
  const d = await leggiCaricoRuoli(true);
  disegnaPersoneCostiCapacita(d);
  disegnaCapacitaFigure(d);
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}

async function salvaCostoFiguraCap(figura) {
  const costo = numeroCampoCap('capf-costo-' + figura);
  if (Number.isNaN(costo) || (costo !== null && costo < 0)) { toast('Scrivi il costo all\'anno in euro (es. 16.000) o lascia vuoto', 'err'); return; }
  const { error } = await db.rpc('salva_costo_figura', { p_figura: figura, p_costo: costo, p_alternativa: null });
  if (error) { toast('Costo non salvato: ' + (error.message || ''), 'err'); return; }
  toast('Costo salvato', 'ok');
  await dopoSalvataggioCap();
}

async function salvaPersonaCap(utenteId) {
  const perc = numeroCampoCap('capf-perc-' + utenteId);
  if (perc === null || Number.isNaN(perc) || perc <= 0 || perc > 100) { toast('Percentuale da 1 a 100 (100 = tempo pieno)', 'err'); return; }
  const sel = ge('capf-figura-' + utenteId);
  const figura = sel && sel.value ? sel.value : null;
  const { error } = await db.rpc('salva_capacita_persona', { p_utente: utenteId, p_figura: figura, p_percentuale: perc, p_nota: null });
  if (error) { toast('Non salvato: ' + (error.message || ''), 'err'); return; }
  toast('Salvato', 'ok');
  await dopoSalvataggioCap();
}

// ── Cosa tocca a me del titolare: figure oltre la soglia ────────────
if (typeof registraFonteToccaAMe === 'function') {
  registraFonteToccaAMe({
    id: 'figure-oltre-soglia', ruoli: ['titolare'], icona: '📊',
    titolo: 'Figure oltre la soglia di carico',
    vai: { box: 'tit-capacita' },
    conta: async function() {
      if (!capacitaPerMe() || !(await capacitaFigureDisponibile())) return null;
      const d = await leggiCaricoRuoli(false);
      if (!d || d.errore) return null;
      const oltre = (d.figure || []).filter(function(f) { return f.avviso; });
      if (!oltre.length) return null;
      return {
        n: oltre.length,
        nota: oltre.map(function(f) { return f.nome; }).join(', ') + ' oltre la soglia (' + percCap((d.parametri || {}).soglia) + '): alternativa e pareggio nel riquadro',
        vai: { box: 'tit-capacita' }
      };
    }
  });
}
