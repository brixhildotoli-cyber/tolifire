// =====================================================================
// F22.11 — GIRI PER ZONA CON RICONFERMA (Fase 22, Service).
// Database: sql/366 (tabelle giri e giri_tappe, funzioni salva_giro,
// aggiungi_tappa_giro, salva_tappa_giro, togli_tappa_giro, riconferma_giro,
// decidi_giro_titolare, annulla_giro, giro_dettaglio, giri_del_periodo,
// giro_lista_attesa, calcola_giro, giri_attivi). Senza sql/366 non compare
// niente: Piano mensile, appuntamenti e dashboard come prima.
// Si carica dopo js/08 (Piano mensile), js/41 (appuntamenti), js/60
// (Decisioni) e prima di js/19-init.js.
//
// 1. PIANO MENSILE (js/08, loadPianificazioneMensile chiama disegnaGiriPiano):
//    riquadro «🚐 Giri per zona» in alto (sotto «Controlli scaduti da
//    ripianificare», se ci sono), per titolare e capo tecnico, con
//    i giri del mese (giorno, zona e comune, tecnico, clienti, 🟢 verde o
//    🟡 giallo, stato) e «➕ Nuovo giro».
// 2. FINESTRA DEL GIRO (m-giro): giorno, mezza giornata, zona (Z1-Z5 o
//    altra etichetta), comune, tecnico, km del percorso reale (andata e
//    ritorno), pedaggi, giro fisso, note; il CONTO (contoGiro, gemella di
//    giro_conto_interno di sql/366): costo della giornata contro il
//    fatturato previsto dopo le provvigioni, verde se almeno 4 clienti e
//    fatturato ≥ costo ÷ 0,71 (Regole). Le tappe (interventi) con fatturato
//    previsto, provvigione, scadenza (registro o contratto), appuntamento
//    (js/41: «📞 Fissa appuntamento»), riconferma del cliente (✅ / ❌ con
//    chi ha risposto). «➕ Aggiungi dalla lista di attesa»: interventi della
//    stessa zona o comune senza giro. Se è giallo: i modi per rimediare
//    (riempire, mezza giornata, spostare entro la scadenza, non cliente a
//    quota di giro: D intero o data nuova scritta nella sua accettazione;
//    al cliente con contratto mai D intero per colpa del giro).
//    «🔁 Riconferma il giro» (il giorno lavorativo prima entro le 12, al
//    telefono o per mail: D12, il cliente non sceglie dal portale): verde =
//    confermato; giallo = conferma e va al titolare. Giro già passato dal
//    titolare (richiede_titolare, resta anche dopo ❌ e annullando il giro e
//    rifacendolo con gli stessi interventi): la riconferma manda a lui i
//    numeri nuovi (anche se ora è verde) senza confermarlo, finché non
//    approva. Giorno rifiutato (giorni_rifiutati, anche tornandoci): niente
//    riconferma finché non si salva un giorno nuovo. Il titolare dalla
//    finestra o dalla pagina Decisioni: «✅ Il giro parte» (motivo) o
//    «📅 Sposta». «🗑️ Annulla il giro» con il motivo.
// 3. DASHBOARD (js/41, caricaAppuntamentiDaFissare chiama
//    caricaGiriDaRiconfermare): «🔁 Giri da riconfermare» per segreteria,
//    capo tecnico e titolare (giri con la riconferma entro il prossimo
//    giorno lavorativo, in ritardo, in attesa del titolare o da spostare).
// 4. DECISIONI (js/60): tipo «decisione_giro»: ✅ Approva = il giro parte,
//    ❌ Rifiuta = da spostare (il giorno lo sceglie l'ufficio), «🚐 Apri il giro».
// Nessun blocco nuovo: gli interventi, gli appuntamenti e il buono restano
// come prima; i ruoli non ammessi li rifiuta il database.
// =====================================================================

const RUOLI_GIRI = ['titolare', 'capo_tecnico', 'segreteria'];
const RUOLI_GIRI_PIANO = ['titolare', 'capo_tecnico'];
const ZONE_GIRI = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'];
const STATI_GIRO = {
  pianificato: '🔁 Da riconfermare', confermato: '✅ Confermato', attesa_titolare: '⏸️ Aspetta il titolare',
  da_spostare: '📅 Da spostare', annullato: 'Annullato'
};
// Valori di partenza (gli stessi di sql/366 se una regola manca)
const GIRI_REGOLE_BASE = {
  costo_operaio_giorno: 150, costo_mezzo_giorno: 30, costo_km_euro: 0.154, costo_pasto: 25, pasto_oltre_ore: 3,
  giornata_prezzo_ore: 8, pratica_ufficio_euro: 6, giro_minimo_clienti: 4, margine_minimo_totale: 29,
  provvigione_manutenzione_perc: 10
};
const GIRI = { attivo: null, dett: null, tecnici: null, inCorso: false, attesa: [], piano: null };

if (typeof TIPI_AVVISO !== 'undefined' && TIPI_AVVISO) {
  TIPI_AVVISO.decisione_giro = { icona: '🚐', nome: 'Giro giallo alla riconferma' };
}

// sql/366 eseguito? (giri_attivi; senza, niente di nuovo)
async function verificaGiriAttivi() {
  if (GIRI.attivo !== null) return GIRI.attivo;
  try {
    const r = await db.rpc('giri_attivi');
    if (!r.error) GIRI.attivo = r.data === true;
    else if (r.error.code === 'PGRST202' || r.error.code === '42883' || /giri_attivi/.test(r.error.message || '')) GIRI.attivo = false;
    else return false;
  } catch (e) { return false; }
  return GIRI.attivo;
}
function puoGiri() { return RUOLI_GIRI.includes(ROLE); }
function regolaGiro(chiave) {
  const riga = typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe ? REGOLE_STATO.righe[chiave] : null;
  const n = riga && typeof numeroRegola === 'function' ? numeroRegola(riga.valore) : null;
  return n !== null && n !== undefined ? n : GIRI_REGOLE_BASE[chiave];
}
function numeroGiro(x) {
  if (x === null || x === undefined) return null;
  const t = String(x).trim().replace(/\s/g, '').replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return isFinite(n) ? n : NaN;
}
const r2Giro = x => Math.round((Number(x) || 0) * 100) / 100;

// Gemella di giro_conto_interno (sql/366). g = { mezza_giornata, km_percorso,
// pedaggi_euro }, tappe = [{ fatturato_previsto, provvigione_perc,
// riconferma_cliente }] (solo quelle non tolte).
function contoGiro(g, tappe) {
  const contate = (tappe || []).filter(function(t) { return t.riconferma_cliente !== 'rinuncia'; });
  const n = contate.length;
  let lordo = 0, netto = 0;
  contate.forEach(function(t) {
    const f = Number(t.fatturato_previsto) || 0;
    lordo += f;
    netto += f * (1 - (Number(t.provvigione_perc) || 0) / 100);
  });
  const fattore = g.mezza_giornata ? 0.5 : 1;
  const ore = regolaGiro('giornata_prezzo_ore') * fattore;
  const cTec = r2Giro(regolaGiro('costo_operaio_giorno') * fattore);
  const cMezzo = r2Giro(regolaGiro('costo_mezzo_giorno') * fattore);
  const cKm = r2Giro((Number(g.km_percorso) || 0) * regolaGiro('costo_km_euro'));
  const ped = Number(g.pedaggi_euro) || 0;
  const cPasto = ore > regolaGiro('pasto_oltre_ore') ? regolaGiro('costo_pasto') : 0;
  const cBuoni = r2Giro(n * regolaGiro('pratica_ufficio_euro'));
  const costo = r2Giro(cTec + cMezzo + cKm + ped + cPasto + cBuoni);
  const margineMin = regolaGiro('margine_minimo_totale');
  const soglia = r2Giro(costo / Math.max(1 - margineMin / 100, 0.05));
  netto = r2Giro(netto);
  const minimo = Math.round(regolaGiro('giro_minimo_clienti'));
  const verde = n >= minimo && netto >= soglia;
  return {
    clienti: n, clienti_minimi: minimo, fatturato_lordo: r2Giro(lordo), provvigioni: r2Giro(lordo - netto), fatturato_netto: netto,
    costo_tecnico: cTec, costo_mezzo: cMezzo, costo_km: cKm, km: g.km_percorso, pedaggi: ped, costo_pasto: cPasto,
    costo_buoni: cBuoni, costo_buono: regolaGiro('pratica_ufficio_euro'), costo: costo, margine_minimo: margineMin, soglia: soglia,
    margine_perc: netto > 0 ? Math.round((netto - costo) / netto * 1000) / 10 : null,
    colore: verde ? 'verde' : 'giallo', mancano_clienti: Math.max(minimo - n, 0), mancano_euro: Math.max(r2Giro(soglia - netto), 0)
  };
}

function bollinoGiro(c) {
  if (!c) return '';
  return c.colore === 'verde'
    ? '<span class="bx bok" title="Giro che paga la giornata">🟢 verde</span>'
    : '<span class="bx bwarn" title="Giro che non paga ancora la giornata">🟡 giallo</span>';
}
function testoPercGiro(x) { return x === null || x === undefined ? '—' : (Number(x).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + '%'); }
function nomeZonaGiro(g) { return [g.zona, g.comune].filter(Boolean).join(' · ') || '—'; }
function giornoGiro(d) {
  if (!d) return '—';
  return new Date(d + 'T00:00:00').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
}

// Riconferma: il giorno lavorativo prima del giro, entro le 12.
function riconfermaGiroEntro(g) {
  const giorno = typeof aggiungiGgLav === 'function' ? aggiungiGgLav(g.data, -1) : aggiungiGiorniISO(g.data, -1);
  const oggi = dataLocaleISO();
  const ora = new Date().getHours();
  const ritardo = !!giorno && (giorno < oggi || (giorno === oggi && ora >= 12));
  return { giorno: giorno, oggi: giorno === oggi, ritardo: ritardo };
}
function testoRiconfermaEntro(g) {
  const r = riconfermaGiroEntro(g);
  if (!r.giorno) return '';
  if (g.stato !== 'pianificato' && g.stato !== 'da_spostare') return '';
  if (r.ritardo) return '<span style="color:var(--r);font-weight:600">🔴 Riconferma in ritardo: andava fatta entro le 12 del ' + esc(fd(r.giorno)) + '</span>';
  if (r.oggi) return '<span style="color:var(--a);font-weight:600">⏰ Riconferma entro le 12 di oggi</span>';
  return 'Riconferma entro le 12 del ' + esc(fd(r.giorno));
}

// ── 1. Piano mensile (chiamata da loadPianificazioneMensile di js/08) ────
async function disegnaGiriPiano(anno, mese) {
  const el = ge('piano-mensile-content');
  if (!el || !RUOLI_GIRI_PIANO.includes(ROLE)) return;
  let box = ge('piano-giri');
  if (!box) { el.insertAdjacentHTML('afterbegin', '<div id="piano-giri" style="margin-bottom:16px"></div>'); box = ge('piano-giri'); }
  if (!(await verificaGiriAttivi())) { box.remove(); return; }
  const meseStr = anno + '-' + String(mese).padStart(2, '0');
  GIRI.piano = { anno: anno, mese: mese };
  const dal = meseStr + '-01';
  const al = meseStr + '-' + String(new Date(anno, mese, 0).getDate()).padStart(2, '0');
  const { data, error } = await db.rpc('giri_del_periodo', { p_dal: dal, p_al: al });
  if (error) { console.warn('Giri per zona:', error.message); box.innerHTML = ''; return; }
  const giri = data || [];
  const righe = giri.map(function(g) {
    const c = g.conto || {};
    return '<div class="giro-riga" style="padding:9px 0;border-bottom:0.5px solid rgba(0,0,0,.06);font-size:13px">' +
      '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><b>' + esc(giornoGiro(g.data)) + '</b>' + (g.mezza_giornata ? ' <span class="bx bgray">mezza giornata</span>' : '') +
        ' · ' + esc(nomeZonaGiro(g)) + ' ' + bollinoGiro(c) + ' <span style="color:var(--m)">' + esc(STATI_GIRO[g.stato] || g.stato) + '</span>' + (g.fisso ? ' <span class="bx bblue">giro fisso</span>' : '') + '</div>' +
      '<div style="font-size:12px;color:var(--m);overflow-wrap:anywhere">' + esc(g.tecnico || 'tecnico da scegliere') + ' · ' + (c.clienti || 0) + ' clienti · fatturato dopo le provvigioni ' +
        esc(euro(c.fatturato_netto)) + ' · costo ' + esc(euro(c.costo)) + (g.clienti_nomi ? ' · ' + esc(g.clienti_nomi) : '') + '</div>' +
      '<div style="font-size:12px">' + testoRiconfermaEntro(g) + '</div>' +
      '<div style="margin-top:6px"><button class="btn sm" data-id="' + esc(g.id) + '" onclick="apriGiro(this.dataset.id)">🚐 Apri il giro</button></div>' +
    '</div>';
  });
  box.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">' +
      '<div style="font-size:12px;font-weight:700;text-transform:uppercase;color:var(--b)">🚐 Giri per zona (' + giri.length + ')</div>' +
      '<button class="btn sm p" onclick="nuovoGiro()">➕ Nuovo giro</button></div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Un giro è una giornata (o mezza) di un tecnico in una zona: verde se ci sono almeno ' +
      esc(String(regolaGiro('giro_minimo_clienti'))) + ' clienti e il fatturato paga la giornata con il margine del ' + esc(String(regolaGiro('margine_minimo_totale'))) + '%.</div>' +
    (righe.length ? (typeof listaCorta === 'function' ? listaCorta(righe, 5) : righe.join('')) : '<div style="font-size:13px;color:var(--m)">Nessun giro in questo mese.</div>');
}

// ── 3. Dashboard (chiamata da caricaAppuntamentiDaFissare di js/41) ──────
async function caricaGiriDaRiconfermare() {
  const boxApp = ge(typeof BOX_APPUNTAMENTI !== 'undefined' ? (BOX_APPUNTAMENTI[ROLE] || '') : '');
  if (!boxApp || !puoGiri()) return;
  // il riquadro nasce subito (due caricamenti insieme non lo raddoppiano)
  let box = ge('giri-riconferma-' + ROLE);
  if (!box) { boxApp.insertAdjacentHTML('beforebegin', '<div id="giri-riconferma-' + esc(ROLE) + '"></div>'); box = ge('giri-riconferma-' + ROLE); }
  if (!(await verificaGiriAttivi())) { box.innerHTML = ''; return; }
  const oggi = dataLocaleISO();
  const { data, error } = await db.rpc('giri_del_periodo', { p_dal: aggiungiGiorniISO(oggi, -7), p_al: aggiungiGiorniISO(oggi, 10) });
  if (error) { console.warn('Giri da riconfermare:', error.message); box.innerHTML = ''; return; }
  const limite = typeof aggiungiGgLav === 'function' ? aggiungiGgLav(oggi, 1) : aggiungiGiorniISO(oggi, 1);
  const giri = (data || []).filter(function(g) {
    if (g.stato === 'attesa_titolare' || g.stato === 'da_spostare') return g.data >= oggi || g.stato === 'da_spostare';
    if (g.stato !== 'pianificato' || g.data < oggi) return false;
    const r = riconfermaGiroEntro(g);
    return !!r.giorno && r.giorno <= limite;
  });
  if (!giri.length) { box.innerHTML = ''; return; }
  const righe = giri.map(function(g) {
    const c = g.conto || {};
    return '<div style="padding:10px 0;border-bottom:0.5px solid rgba(0,0,0,.05);font-size:13px">' +
      '<div style="font-weight:600;overflow-wrap:anywhere">🚐 ' + esc(giornoGiro(g.data)) + (g.mezza_giornata ? ' (mezza giornata)' : '') + ' · ' + esc(nomeZonaGiro(g)) + ' ' + bollinoGiro(c) + '</div>' +
      '<div style="font-size:12px;color:var(--m)">' + esc(STATI_GIRO[g.stato] || g.stato) + ' · ' + (c.clienti || 0) + ' clienti' +
        (Number(g.tappe_da_sentire) ? ' · ' + Number(g.tappe_da_sentire) + ' da sentire' : '') + ' · ' + esc(g.tecnico || 'tecnico da scegliere') + '</div>' +
      '<div style="font-size:12px">' + testoRiconfermaEntro(g) + '</div>' +
      '<div style="margin-top:6px"><button class="btn sm p" data-id="' + esc(g.id) + '" onclick="apriGiro(this.dataset.id)">' +
        (g.stato === 'attesa_titolare' && ROLE === 'titolare' ? '⚖️ Decidi' : '🔁 Apri e riconferma') + '</button></div>' +
    '</div>';
  });
  box.innerHTML = '<div class="tit-section" style="margin-top:14px">🔁 Giri da riconfermare (' + giri.length + ')</div>' +
    '<div class="rap-list-card" style="margin-bottom:14px"><div style="font-size:12px;color:var(--m);margin-bottom:4px">Il giorno lavorativo prima del giro, entro le 12, senti i clienti al telefono o per mail e riconferma il giro. Se resta giallo decide il titolare.</div>' +
    (typeof listaCorta === 'function' ? listaCorta(righe, 5) : righe.join('')) + '</div>';
}

// ── 2. Finestra del giro ──────────────────────────────────────────────────
function preparaFinestraGiro() {
  if (ge('m-giro')) return;
  document.body.insertAdjacentHTML('beforeend',
    '<div class="mbg" id="m-giro"><div class="modal" style="max-width:760px">' +
      '<div class="mh"><span id="giro-titolo">🚐 Giro</span><button class="mx" onclick="closeM(\'m-giro\')">✕</button></div>' +
      '<div id="giro-corpo"></div>' +
    '</div></div>');
}

async function tecniciGiro() {
  if (GIRI.tecnici) return GIRI.tecnici;
  const { data } = await db.from('utenti').select('id,nome,cognome').in('ruolo', ['tecnico', 'capo_tecnico']).eq('attivo', true).order('nome');
  GIRI.tecnici = data || [];
  return GIRI.tecnici;
}

async function nuovoGiro(dataProposta) {
  if (!puoGiri()) { toast('I giri li preparano titolare, capo tecnico e segreteria', 'err'); return; }
  if (!(await verificaGiriAttivi())) { toast('I giri non sono ancora attivi', 'err'); return; }
  let data = dataProposta;
  if (!data && GIRI.piano) {
    const primo = GIRI.piano.anno + '-' + String(GIRI.piano.mese).padStart(2, '0') + '-01';
    data = primo > dataLocaleISO() ? primo : (typeof aggiungiGgLav === 'function' ? aggiungiGgLav(dataLocaleISO(), 2) : dataLocaleISO());
  }
  GIRI.dett = { id: null, data: data || dataLocaleISO(), mezza_giornata: false, zona: '', comune: '', tecnico_id: null, km_percorso: null,
    pedaggi_euro: 0, fisso: false, note: '', stato: 'pianificato', tappe: [], conto: null };
  GIRI.attesa = [];
  await tecniciGiro();
  preparaFinestraGiro();
  disegnaGiro();
  openM('m-giro');
}

async function apriGiro(id) {
  if (!puoGiri()) { toast('I giri li vedono titolare, capo tecnico e segreteria', 'err'); return; }
  if (!(await verificaGiriAttivi())) { toast('I giri non sono ancora attivi', 'err'); return; }
  const { data, error } = await db.rpc('giro_dettaglio', { p_giro_id: id });
  if (error || !data) { toast('Giro non trovato: ' + (error ? error.message : ''), 'err'); return; }
  if (typeof closeM === 'function') { closeM('m-avvisi'); closeM('m-decisione'); }
  GIRI.dett = data;
  GIRI.attesa = [];
  await tecniciGiro();
  preparaFinestraGiro();
  disegnaGiro();
  openM('m-giro');
}

function datiFormGiro() {
  return {
    data: v('giro-data'), mezza_giornata: !!(ge('giro-mezza') && ge('giro-mezza').checked), zona: (v('giro-zona') || '').trim(),
    comune: (v('giro-comune') || '').trim(), tecnico_id: v('giro-tecnico') || null, km_percorso: (v('giro-km') || '').trim(),
    pedaggi_euro: (v('giro-pedaggi') || '').trim(), fisso: !!(ge('giro-fisso') && ge('giro-fisso').checked), note: (v('giro-note') || '').trim()
  };
}

function htmlContoGiro(c) {
  if (!c) return '';
  const verde = c.colore === 'verde';
  const motivi = [];
  if (c.mancano_clienti > 0) motivi.push('mancano ' + c.mancano_clienti + ' clienti (minimo ' + c.clienti_minimi + ')');
  if (c.mancano_euro > 0) motivi.push('mancano ' + euro(c.mancano_euro) + ' di fatturato dopo le provvigioni');
  return '<div class="al2 ' + (verde ? 'ok' : 'w') + '" id="giro-conto" style="margin:8px 0;font-size:13px">' +
    '<div style="font-weight:700">' + (verde ? '🟢 Giro verde' : '🟡 Giro giallo') + ' · ' + c.clienti + ' clienti · margine ' + esc(testoPercGiro(c.margine_perc)) + '</div>' +
    '<div>Fatturato previsto dopo le provvigioni <b>' + esc(euro(c.fatturato_netto)) + '</b>' + (c.provvigioni > 0 ? ' (provvigioni ' + esc(euro(c.provvigioni)) + ')' : '') +
      ' · serve almeno <b>' + esc(euro(c.soglia)) + '</b> (costo ÷ ' + esc(String(Math.round((1 - c.margine_minimo / 100) * 100) / 100).replace('.', ',')) + ')</div>' +
    '<div style="font-size:12px;color:var(--m)">Costo della giornata ' + esc(euro(c.costo)) + ': tecnico ' + esc(euro(c.costo_tecnico)) + ', mezzo ' + esc(euro(c.costo_mezzo)) +
      ', km ' + esc(euro(c.costo_km)) + ', pedaggi ' + esc(euro(c.pedaggi)) + ', pasto ' + esc(euro(c.costo_pasto)) + ', buoni ' + esc(euro(c.costo_buoni)) +
      ' (' + esc(euro(c.costo_buono)) + ' l\'uno)</div>' +
    (motivi.length ? '<div style="font-size:12px;margin-top:2px">' + esc(motivi.join(' · ')) + '</div>' : '') +
  '</div>';
}

function aggiornaContoGiroForm() {
  const g = GIRI.dett;
  if (!g) return;
  const f = datiFormGiro();
  const c = contoGiro({ mezza_giornata: f.mezza_giornata, km_percorso: numeroGiro(f.km_percorso), pedaggi_euro: numeroGiro(f.pedaggi_euro) }, g.tappe || []);
  const box = ge('giro-conto-box');
  if (box) box.innerHTML = htmlContoGiro(c);
}

function scadenzaMinimaGiro(g) {
  const s = (g.tappe || []).map(function(t) { return t.info && t.info.scadenza; }).filter(Boolean).sort();
  return s[0] || null;
}

function htmlTappaGiro(t, g, giallo, scrive) {
  const i = t.info || {};
  const dis = scrive ? '' : ' disabled';
  const oltre = i.scadenza && g.data > i.scadenza;
  const app = typeof htmlBadgeAppuntamento === 'function' ? htmlBadgeAppuntamento(i) : '';
  const daFissare = i.appuntamento_richiesto && !i.appuntamento_fissato && typeof apriFissaAppuntamento === 'function' &&
    typeof RUOLI_FISSA_APPUNTAMENTO !== 'undefined' && RUOLI_FISSA_APPUNTAMENTO.includes(ROLE);
  const tel = i.telefono ? '<a href="tel:' + esc(i.telefono) + '" style="color:var(--g);text-decoration:none;white-space:nowrap">📞 ' + esc(i.telefono) + '</a>' : '<span style="color:var(--r)">telefono mancante</span>';
  const ric = t.riconferma_cliente;
  let h = '<div class="giro-tappa" data-tappa="' + esc(t.id) + '" style="padding:9px 0;border-bottom:0.5px solid rgba(0,0,0,.06);font-size:13px' + (ric === 'rinuncia' ? ';opacity:.6' : '') + '">' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><b style="overflow-wrap:anywhere">' + esc(i.cliente || 'Cliente') + '</b>' +
      (i.con_contratto ? '<span class="bx bblue">contratto</span>' : '<span class="bx bgray">non cliente</span>') +
      (t.dalla_lista_attesa ? '<span class="bx bgray">dalla lista di attesa</span>' : '') + app +
      (ric === 'confermata' ? '<span class="bx bok">✅ confermato</span>' : ric === 'rinuncia' ? '<span class="bx berr">❌ rinuncia</span>' : '<span class="bx bwarn">da sentire</span>') + '</div>' +
    '<div style="font-size:12px;color:var(--m);overflow-wrap:anywhere">' + (i.numero ? 'Intervento n. ' + esc(i.numero) + ' · ' : '') + '📍 ' + esc(i.sede || i.citta || '—') +
      (i.zona ? ' · zona ' + esc(i.zona) : '') + '</div>' +
    '<div style="font-size:12px;overflow-wrap:anywhere">' + (i.referente ? esc(i.referente) + ' · ' : '') + tel + (i.email ? ' · ✉️ ' + esc(i.email) : '') + '</div>' +
    (i.scadenza ? '<div style="font-size:12px;' + (oltre ? 'color:var(--a);font-weight:600' : 'color:var(--m)') + '">' + (oltre ? '⚠️ Il giro è oltre la scadenza del ' : 'Scadenza ') + esc(fd(i.scadenza)) +
      (i.scadenza_registro && i.scadenza === i.scadenza_registro ? ' (registro dei presidi)' : ' (contratto)') + '</div>' : '') +
    (i.calendario_giro ? '<div style="font-size:12px;color:var(--m)">Calendario del giro fisso nel contratto: ' + esc(i.calendario_giro) + '</div>' : '') +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-top:6px">' +
      '<div><label style="display:block;font-size:11px;color:var(--m)" for="gt-f-' + esc(t.id) + '">Fatturato previsto (€)</label><input type="number" min="0" step="0.01" inputmode="decimal" id="gt-f-' + esc(t.id) + '" value="' + esc(String(Number(t.fatturato_previsto) || 0)) + '" style="width:110px;font-size:13px"' + dis + ' onchange="salvaTappaGiro(\'' + esc(t.id) + '\',{fatturato_previsto:this.value})"></div>' +
      '<div><label style="display:block;font-size:11px;color:var(--m)" for="gt-p-' + esc(t.id) + '">Provvigione %</label><input type="number" min="0" max="50" step="0.5" inputmode="decimal" id="gt-p-' + esc(t.id) + '" value="' + esc(String(Number(t.provvigione_perc) || 0)) + '" style="width:80px;font-size:13px"' + dis + ' onchange="salvaTappaGiro(\'' + esc(t.id) + '\',{provvigione_perc:this.value})"></div>' +
      '<div style="flex:1 1 160px"><label style="display:block;font-size:11px;color:var(--m)" for="gt-c-' + esc(t.id) + '">Ha risposto (riconferma)</label><input type="text" maxlength="200" id="gt-c-' + esc(t.id) + '" value="' + esc(t.riconferma_contatto || '') + '" placeholder="Es. sig. Rossi, al telefono" style="width:100%;font-size:13px"' + dis + ' onchange="salvaTappaGiro(\'' + esc(t.id) + '\',{riconferma_contatto:this.value})"></div>' +
    '</div>';
  if (scrive) {
    h += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
      '<button class="btn sm' + (ric === 'confermata' ? ' p' : '') + '" onclick="salvaTappaGiro(\'' + esc(t.id) + '\',{riconferma_cliente:' + (ric === 'confermata' ? '\'\'' : '\'confermata\'') + '})">✅ Il cliente conferma</button>' +
      '<button class="btn sm' + (ric === 'rinuncia' ? ' dec-no' : '') + '" onclick="salvaTappaGiro(\'' + esc(t.id) + '\',{riconferma_cliente:' + (ric === 'rinuncia' ? '\'\'' : '\'rinuncia\'') + '})">❌ Rinuncia</button>' +
      (daFissare ? '<button class="btn sm" data-odl="' + esc(i.odl_id) + '" onclick="fissaAppuntamentoDaGiro(this.dataset.odl)">📞 Fissa appuntamento</button>' : '') +
      '<button class="btn sm" onclick="togliTappaGiro(\'' + esc(t.id) + '\')">✖ Togli dal giro</button>' +
    '</div>';
  }
  if (giallo && !i.con_contratto && t.quota_giro_non_cliente) {
    h += '<div class="al2 w" style="margin-top:6px;font-size:12px">Non cliente entrato a quota di giro: se il giro resta giallo paga il diritto di uscita intero' +
      (i.d ? ' (' + esc(euro(i.d)) + ')' : '') + ' o accetta una data nuova (va scritto nella sua accettazione).' +
      (scrive ? '<div style="margin-top:4px"><select id="gt-s-' + esc(t.id) + '" style="font-size:12px" onchange="salvaTappaGiro(\'' + esc(t.id) + '\',{scelta_non_cliente:this.value})">' +
        '<option value="">— Scelta del cliente —</option><option value="d_intero"' + (t.scelta_non_cliente === 'd_intero' ? ' selected' : '') + '>Paga il diritto di uscita intero</option>' +
        '<option value="nuova_data"' + (t.scelta_non_cliente === 'nuova_data' ? ' selected' : '') + '>Accetta una data nuova</option></select>' +
        (t.scelta_non_cliente === 'd_intero' ? ' <span style="color:var(--m)">aggiorna il fatturato previsto</span>' : '') + '</div>' : '') + '</div>';
  } else if (giallo && i.con_contratto) {
    h += '<div style="font-size:11px;color:var(--m);margin-top:4px">Cliente con contratto: mai il diritto di uscita intero per colpa del giro.</div>';
  }
  return h + '</div>';
}

function disegnaGiro() {
  const g = GIRI.dett;
  const corpo = ge('giro-corpo');
  if (!g || !corpo) return;
  const nuovo = !g.id;
  const annullato = g.stato === 'annullato';
  const scrive = puoGiri() && !annullato;
  const dis = scrive ? '' : ' disabled';
  const tappe = g.tappe || [];
  const c = g.conto || contoGiro(g, tappe);
  const giallo = c.colore !== 'verde';
  ge('giro-titolo').textContent = nuovo ? '🚐 Nuovo giro' : '🚐 Giro del ' + fd(g.data) + (annullato ? ' (annullato)' : '');
  const tecOpt = '<option value="">— da scegliere —</option>' + (GIRI.tecnici || []).map(function(t) {
    return '<option value="' + esc(t.id) + '"' + (t.id === g.tecnico_id ? ' selected' : '') + '>' + esc((t.nome || '') + ' ' + (t.cognome || '')) + '</option>';
  }).join('');
  let h = '';
  if (!nuovo) {
    h += '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px"><span class="bx ' + (g.stato === 'confermato' ? 'bok' : g.stato === 'attesa_titolare' ? 'berr' : 'bwarn') + '">' + esc(STATI_GIRO[g.stato] || g.stato) + '</span>' +
      (g.riconferma_esito ? '<span style="font-size:12px;color:var(--m)">riconfermato ' + (g.riconferma_esito === 'verde' ? 'verde' : 'giallo') + ' da ' + esc(g.riconfermato_da_nome || '—') + '</span>' : '') +
      (g.decisione ? '<span style="font-size:12px;color:var(--m)">· titolare: ' + esc(g.decisione === 'confermato' ? 'parte' : 'spostato') + (g.decisione_motivo ? ' («' + esc(g.decisione_motivo) + '»)' : '') + '</span>' : '') + '</div>';
    if (annullato && g.annullato_motivo) h += '<div class="al2 i" style="margin-bottom:8px">Annullato: ' + esc(g.annullato_motivo) + '</div>';
    if (g.riconferma_nota) h += '<div style="font-size:12px;color:var(--m);margin-bottom:6px;overflow-wrap:anywhere">Nota: ' + esc(g.riconferma_nota) + '</div>';
  }
  h += '<div class="fr"><div class="f"><label for="giro-data">Giorno</label><input type="date" id="giro-data" value="' + esc(g.data || '') + '"' + dis + '></div>' +
    '<div class="f"><label for="giro-tecnico">Tecnico</label><select id="giro-tecnico" style="width:100%"' + dis + '>' + tecOpt + '</select></div></div>' +
    '<div class="fr"><div class="f"><label for="giro-zona">Zona (etichetta)</label><input type="text" id="giro-zona" list="giro-zone" maxlength="40" value="' + esc(g.zona || '') + '" placeholder="Es. Z2"' + dis + '>' +
      '<datalist id="giro-zone">' + ZONE_GIRI.map(function(z) { return '<option value="' + z + '">'; }).join('') + '</datalist></div>' +
    '<div class="f"><label for="giro-comune">Comune</label><input type="text" id="giro-comune" maxlength="80" value="' + esc(g.comune || '') + '" placeholder="Es. Pontedera"' + dis + '></div></div>' +
    '<div class="fr"><div class="f"><label for="giro-km">Km del percorso (tutto il giro, andata e ritorno)</label><input type="number" id="giro-km" min="0" max="5000" step="0.1" inputmode="decimal" value="' + esc(g.km_percorso === null || g.km_percorso === undefined ? '' : String(g.km_percorso)) + '"' + dis + ' oninput="aggiornaContoGiroForm()"></div>' +
    '<div class="f"><label for="giro-pedaggi">Pedaggi (€)</label><input type="number" id="giro-pedaggi" min="0" step="0.01" inputmode="decimal" value="' + esc(String(Number(g.pedaggi_euro) || 0)) + '"' + dis + ' oninput="aggiornaContoGiroForm()"></div></div>' +
    '<label style="display:flex;gap:8px;align-items:center;font-size:13px;font-weight:400;margin:2px 0"><input type="checkbox" id="giro-mezza"' + (g.mezza_giornata ? ' checked' : '') + dis + ' onchange="aggiornaContoGiroForm()"> Mezza giornata (tecnico e mezzo a metà)</label>' +
    '<label style="display:flex;gap:8px;align-items:center;font-size:13px;font-weight:400;margin:2px 0"><input type="checkbox" id="giro-fisso"' + (g.fisso ? ' checked' : '') + dis + '> Giro fisso (oltre 60 km: bimestrale, con il calendario nel contratto)</label>' +
    '<div class="f"><label for="giro-note">Note</label><input type="text" id="giro-note" maxlength="1000" value="' + esc(g.note || '') + '"' + dis + '></div>' +
    '<div id="giro-conto-box">' + htmlContoGiro(c) + '</div>' +
    (scrive ? '<div style="margin:6px 0 10px"><button class="btn p" id="giro-salva" onclick="salvaGiro(this)">💾 Salva il giro</button></div>' : '');
  if (nuovo) {
    h += '<div style="font-size:12px;color:var(--m)">Salva il giro, poi aggiungi i clienti dalla lista di attesa (interventi della stessa zona o dello stesso comune).</div>';
    corpo.innerHTML = h;
    return;
  }
  // Tappe
  h += '<div style="font-size:14px;font-weight:600;margin:12px 0 4px">Clienti del giro (' + tappe.length + ')</div>';
  h += tappe.length ? tappe.map(function(t) { return htmlTappaGiro(t, g, giallo, scrive); }).join('') : '<div style="font-size:13px;color:var(--m)">Nessun cliente: aggiungili dalla lista di attesa.</div>';
  if (scrive) h += '<div style="margin:8px 0"><button class="btn sm" id="giro-attesa-btn" onclick="apriListaAttesaGiro()">➕ Aggiungi dalla lista di attesa</button></div><div id="giro-attesa"></div>';
  // Giallo: come rimediare
  if (giallo && scrive && tappe.length) {
    const scad = scadenzaMinimaGiro(g);
    h += '<div class="al2 w" style="margin:10px 0;font-size:12px"><b>Il giro è giallo. Prima della riconferma puoi:</b><ul style="margin:4px 0 0 16px;padding:0">' +
      '<li>riempirlo dalla <b>lista di attesa</b>;</li>' +
      (!g.mezza_giornata ? '<li>passarlo a <b>mezza giornata</b> (spunta sopra e salva);</li>' : '') +
      '<li>spostarlo a un altro giorno' + (scad ? ' <b>entro il ' + esc(fd(scad)) + '</b> (prima scadenza dei clienti)' : ' entro la scadenza dei clienti') + ';</li>' +
      '<li>al non cliente entrato a quota di giro chiedere se paga il diritto di uscita intero o accetta una data nuova.</li></ul>' +
      'Se alla riconferma resta giallo decide il titolare: il giro non parte senza di lui.</div>';
  }
  // Riconferma
  if (!annullato && tappe.length) {
    const daSentire = tappe.filter(function(t) { return !t.riconferma_cliente; }).length;
    h += '<div style="background:var(--bg);border-radius:var(--rs);padding:10px;margin-top:10px">' +
      '<div style="font-size:14px;font-weight:600">🔁 Riconferma</div>' +
      '<div style="font-size:12px;color:var(--m);margin:2px 0 6px">Il giorno lavorativo prima, entro le 12: senti ogni cliente al telefono o per mail e segna se conferma. Il cliente non sceglie l\'orario dal portale.' +
        (daSentire ? ' <b style="color:var(--a)">Da sentire: ' + daSentire + '</b>' : '') + '</div>' +
      '<div style="font-size:12px;margin-bottom:6px">' + testoRiconfermaEntro(g) + '</div>' +
      (giornoRifiutatoGiro(g)
        ? '<div class="al2 w" id="giro-da-spostare" style="margin:0">📅 Il titolare ha detto di spostarlo: scegli prima il giorno nuovo (in alto, diverso dai giorni già rifiutati), premi «💾 Salva il giro» e poi riconferma.</div>'
        : (scrive ? (passatoDalTitolareGiro(g) ? '<div class="al2 i" style="margin:0 0 6px;font-size:12px">Questo giro è già passato dal titolare: la riconferma manda a lui i numeri nuovi, anche se ora è verde. Parte solo quando lo approva.</div>' : '') +
          '<div class="f"><label for="giro-ric-nota">Nota della riconferma (facoltativa)</label><input type="text" id="giro-ric-nota" maxlength="500" placeholder="Es. sentiti tutti tranne Bianchi, richiamo alle 11"></div>' +
          '<button class="btn p" id="giro-riconferma" onclick="riconfermaGiro(this)">🔁 Riconferma il giro</button>' : '')) +
    '</div>';
  }
  // Decisione del titolare
  if (ROLE === 'titolare' && !annullato && (g.stato === 'attesa_titolare' || g.decisione_aperta)) {
    h += '<div class="al2 w" style="margin-top:10px"><div style="font-weight:700;margin-bottom:4px">⚖️ Il giro aspetta la tua decisione' + (c.colore === 'verde' ? ' (ora è verde dopo le modifiche dell\'ufficio)' : ' (è giallo)') + '</div>' +
      '<div class="f"><label for="giro-dec-motivo">Motivo *</label><input type="text" id="giro-dec-motivo" maxlength="500" placeholder="Es. cliente importante, parte lo stesso"></div>' +
      '<div class="f"><label for="giro-dec-data">Nuovo giorno (solo per spostare; vuoto = lo sceglie l\'ufficio)</label><input type="date" id="giro-dec-data"></div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn sm p" id="giro-dec-parte" onclick="decidiGiro(\'conferma\',this)">✅ Il giro parte</button>' +
      '<button class="btn sm" id="giro-dec-sposta" onclick="decidiGiro(\'sposta\',this)">📅 Sposta</button></div></div>';
  }
  if (scrive) {
    h += '<details style="margin-top:12px"><summary style="cursor:pointer;font-size:12px;color:var(--m)">🗑️ Annulla il giro</summary>' +
      '<div class="f" style="margin-top:6px"><label for="giro-annulla-motivo">Motivo *</label><input type="text" id="giro-annulla-motivo" maxlength="500"></div>' +
      '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Gli interventi restano con la loro data: spostali dal Piano mensile.</div>' +
      '<button class="btn sm" id="giro-annulla" onclick="annullaGiro(this)">Annulla il giro</button></details>';
  }
  corpo.innerHTML = h;
}

async function dopoModificaGiro(dett, messaggio) {
  if (dett) { GIRI.dett = dett; disegnaGiro(); }
  if (messaggio) toast(messaggio, 'ok');
  if (GIRI.piano && ge('piano-giri')) disegnaGiriPiano(GIRI.piano.anno, GIRI.piano.mese).catch(function(e) { console.warn('Giri per zona:', e); });
  if (ge('giri-riconferma-' + ROLE)) caricaGiriDaRiconfermare().catch(function(e) { console.warn('Giri da riconfermare:', e); });
}

async function salvaGiro(btn) {
  if (GIRI.inCorso || (btn && btn.disabled)) return;
  const g = GIRI.dett;
  const f = datiFormGiro();
  if (!f.data) { toast('Scegli il giorno del giro', 'err'); return; }
  if (!f.zona && !f.comune) { toast('Scrivi la zona o il comune del giro', 'err'); return; }
  const km = numeroGiro(f.km_percorso), ped = numeroGiro(f.pedaggi_euro);
  if (Number.isNaN(km) || (km !== null && (km < 0 || km > 5000))) { toast('Km del percorso: da 0 a 5000', 'err'); return; }
  if (Number.isNaN(ped) || (ped !== null && ped < 0)) { toast('Pedaggi: un numero da 0 in su', 'err'); return; }
  if (f.data < dataLocaleISO() && !confirm('Il giorno del giro è già passato. Salvare lo stesso?')) return;
  if (g.id && f.data !== g.data) {
    const scad = scadenzaMinimaGiro(g);
    const avv = ['Il giorno cambia: gli interventi del giro passano al ' + fd(f.data) + ', gli appuntamenti tornano da fissare e la riconferma va rifatta.'];
    if (scad && f.data > scad) avv.push('Attenzione: il ' + fd(f.data) + ' è oltre la prima scadenza dei clienti (' + fd(scad) + ').');
    if (!confirm(avv.join('\n\n') + '\n\nSalvare?')) return;
  }
  if (km === null && !confirm('Mancano i km del percorso: il costo del giro non li conta. Salvare lo stesso?')) return;
  GIRI.inCorso = true;
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.rpc('salva_giro', { p_id: g.id || null, p_dati: f });
    if (error) { toast('Errore: ' + error.message, 'err'); return; }
    await dopoModificaGiro(data, g.id ? '✅ Giro salvato' : '✅ Giro creato: aggiungi i clienti');
  } finally { GIRI.inCorso = false; if (btn) btn.disabled = false; }
}

async function salvaTappaGiro(tappaId, dati) {
  if (GIRI.inCorso) { toast('Salvataggio in corso…', 'err'); return; }
  if (Object.prototype.hasOwnProperty.call(dati, 'fatturato_previsto')) {
    const n = numeroGiro(dati.fatturato_previsto);
    if (Number.isNaN(n) || (n !== null && n < 0)) { toast('Fatturato previsto: un numero da 0 in su', 'err'); return; }
  }
  if (Object.prototype.hasOwnProperty.call(dati, 'provvigione_perc')) {
    const n = numeroGiro(dati.provvigione_perc);
    if (Number.isNaN(n) || (n !== null && (n < 0 || n > 50))) { toast('Provvigione: da 0 a 50%', 'err'); return; }
  }
  GIRI.inCorso = true;
  try {
    const { data, error } = await db.rpc('salva_tappa_giro', { p_tappa_id: tappaId, p_dati: dati });
    if (error) { toast('Errore: ' + error.message, 'err'); return; }
    const prima = GIRI.dett && GIRI.dett.stato;
    await dopoModificaGiro(data, null);
    if (prima === 'confermato' && data && data.stato === 'pianificato') toast('Il giro è tornato giallo: la riconferma va rifatta', 'err');
  } finally { GIRI.inCorso = false; }
}

async function togliTappaGiro(tappaId) {
  if (GIRI.inCorso) return;
  if (!confirm('Togliere il cliente dal giro? L\'intervento resta con la sua data: spostalo dal Piano mensile se serve.')) return;
  GIRI.inCorso = true;
  try {
    const { data, error } = await db.rpc('togli_tappa_giro', { p_tappa_id: tappaId, p_motivo: null });
    if (error) { toast('Errore: ' + error.message, 'err'); return; }
    await dopoModificaGiro(data, 'Cliente tolto dal giro');
  } finally { GIRI.inCorso = false; }
}

function fissaAppuntamentoDaGiro(odlId) {
  closeM('m-giro');
  apriFissaAppuntamento(odlId);
}

// Proposta del fatturato: visita del contratto (canone ÷ uscite), altrimenti quota di giro
function propostaFatturatoGiro(i) {
  if (i.visita_contratto) return r2Giro(i.visita_contratto);
  if (i.quota_giro) return r2Giro(i.quota_giro);
  return '';
}
function propostaProvvigioneGiro(i) {
  return i.ha_venditore && i.con_contratto ? regolaGiro('provvigione_manutenzione_perc') : 0;
}

async function apriListaAttesaGiro() {
  const g = GIRI.dett;
  const box = ge('giro-attesa');
  if (!g || !g.id || !box) return;
  box.innerHTML = '<div class="load">Caricamento...</div>';
  const { data, error } = await db.rpc('giro_lista_attesa', { p_giro_id: g.id });
  if (error) { box.innerHTML = '<div class="al2 w">Lista di attesa non disponibile: ' + esc(error.message) + '</div>'; return; }
  GIRI.attesa = data || [];
  if (!GIRI.attesa.length) {
    box.innerHTML = '<div class="al2 i" style="font-size:12px">Nessun intervento in attesa nella zona ' + esc(g.zona || '—') + ' o nel comune ' + esc(g.comune || '—') +
      '. Gli interventi nascono dal Piano mensile (✅ Schedula) o dalla pagina Interventi.</div>';
    return;
  }
  const righe = GIRI.attesa.map(function(i, k) {
    const oltre = i.scadenza && g.data > i.scadenza;
    return '<div style="padding:8px 0;border-bottom:0.5px solid rgba(0,0,0,.06);font-size:13px">' +
      '<div><b style="overflow-wrap:anywhere">' + esc(i.cliente || 'Cliente') + '</b> ' + (i.con_contratto ? '<span class="bx bblue">contratto</span>' : '<span class="bx bgray">non cliente</span>') +
        (i.stessa_zona ? ' <span class="bx bok">stessa zona</span>' : '') + '</div>' +
      '<div style="font-size:12px;color:var(--m);overflow-wrap:anywhere">📍 ' + esc(i.sede || i.citta || '—') + (i.zona ? ' · zona ' + esc(i.zona) : '') +
        ' · ' + (i.data_pianificata ? 'ora al ' + esc(fd(i.data_pianificata)) : 'senza data') + (typeof tecTipoLabel === 'function' ? ' · ' + tecTipoLabel(i.tipo) : '') + '</div>' +
      (i.scadenza ? '<div style="font-size:12px;' + (oltre ? 'color:var(--a);font-weight:600' : 'color:var(--m)') + '">' + (oltre ? '⚠️ Il giro è oltre la sua scadenza del ' : 'Scadenza ') + esc(fd(i.scadenza)) + '</div>' : '') +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-top:4px">' +
        '<div><label style="display:block;font-size:11px;color:var(--m)" for="ga-f-' + k + '">Fatturato previsto (€)</label><input type="number" min="0" step="0.01" inputmode="decimal" id="ga-f-' + k + '" value="' + esc(String(propostaFatturatoGiro(i))) + '" style="width:110px;font-size:13px"></div>' +
        '<div><label style="display:block;font-size:11px;color:var(--m)" for="ga-p-' + k + '">Provvigione %</label><input type="number" min="0" max="50" step="0.5" inputmode="decimal" id="ga-p-' + k + '" value="' + esc(String(propostaProvvigioneGiro(i))) + '" style="width:80px;font-size:13px"></div>' +
        '<button class="btn sm p" id="ga-b-' + k + '" onclick="aggiungiTappaGiro(' + k + ',this)">➕ Aggiungi</button>' +
      '</div></div>';
  });
  box.innerHTML = '<div style="font-size:13px;font-weight:600;margin:6px 0 2px">Lista di attesa (' + GIRI.attesa.length + ')</div>' +
    '<div style="font-size:12px;color:var(--m)">Interventi da pianificare o pianificati della stessa zona o dello stesso comune, non ancora in un giro. Il fatturato proposto è la visita del contratto o la quota di giro: correggilo se serve.</div>' +
    (typeof listaCorta === 'function' ? listaCorta(righe, 5) : righe.join(''));
}

async function aggiungiTappaGiro(k, btn) {
  if (GIRI.inCorso || (btn && btn.disabled)) return;
  const g = GIRI.dett, i = GIRI.attesa[k];
  if (!g || !i) return;
  const f = numeroGiro(v('ga-f-' + k)), p = numeroGiro(v('ga-p-' + k));
  if (Number.isNaN(f) || (f !== null && f < 0)) { toast('Fatturato previsto: un numero da 0 in su', 'err'); return; }
  if (Number.isNaN(p) || (p !== null && (p < 0 || p > 50))) { toast('Provvigione: da 0 a 50%', 'err'); return; }
  const avv = [];
  if (!f) avv.push('Manca il fatturato previsto: il giro lo conta 0 €.');
  if (i.scadenza && g.data > i.scadenza) avv.push('Il giro (' + fd(g.data) + ') è oltre la scadenza del cliente (' + fd(i.scadenza) + ').');
  if (i.appuntamento_fissato && i.data_pianificata && i.data_pianificata !== g.data) avv.push('L\'intervento ha già un appuntamento il ' + fd(i.data_pianificata) + ': passa al giorno del giro e l\'appuntamento va rifissato.');
  if (avv.length && !confirm(avv.join('\n\n') + '\n\nAggiungere lo stesso?')) return;
  GIRI.inCorso = true;
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.rpc('aggiungi_tappa_giro', { p_giro_id: g.id, p_odl_id: i.odl_id,
      p_dati: { fatturato_previsto: f === null ? 0 : f, provvigione_perc: p === null ? 0 : p, dalla_lista_attesa: true, quota_giro_non_cliente: !i.con_contratto } });
    if (error) { toast('Errore: ' + error.message, 'err'); return; }
    await dopoModificaGiro(data, '✅ ' + (i.cliente || 'Cliente') + ' aggiunto al giro');
    await apriListaAttesaGiro();
  } finally { GIRI.inCorso = false; if (btn) btn.disabled = false; }
}

// Giro già passato dal titolare (riconferma gialla, anche se poi rifiutato): decide sempre lui finché non approva
function passatoDalTitolareGiro(g) {
  return !!(g && (g.richiede_titolare || g.stato === 'attesa_titolare'));
}
// Giorno rifiutato dal titolare (anche tornandoci dopo): niente riconferma
function giornoRifiutatoGiro(g) {
  return !!(g && (g.stato === 'da_spostare' || (Array.isArray(g.giorni_rifiutati) && g.giorni_rifiutati.indexOf(g.data) >= 0)));
}

async function riconfermaGiro(btn) {
  if (GIRI.inCorso || (btn && btn.disabled)) return;
  const g = GIRI.dett;
  if (!g || !g.id) return;
  if (giornoRifiutatoGiro(g)) { toast('Il titolare ha detto di spostarlo: scegli prima il giorno nuovo', 'err'); return; }
  const f = datiFormGiro();
  const kmSalvati = g.km_percorso === null || g.km_percorso === undefined ? null : Number(g.km_percorso);
  const pedSalvati = Number(g.pedaggi_euro) || 0;
  if (f.data !== g.data || f.mezza_giornata !== !!g.mezza_giornata || numeroGiro(f.km_percorso) !== kmSalvati ||
      (numeroGiro(f.pedaggi_euro) || 0) !== pedSalvati || (f.tecnico_id || null) !== (g.tecnico_id || null) ||
      f.zona !== (g.zona || '') || f.comune !== (g.comune || '') || f.fisso !== !!g.fisso) {
    toast('Hai cambiato il giro: premi prima «💾 Salva il giro»', 'err'); return;
  }
  const tappe = g.tappe || [];
  const daSentire = tappe.filter(function(t) { return !t.riconferma_cliente; }).length;
  const c = g.conto || contoGiro(g, tappe);
  const avv = [];
  if (daSentire) avv.push(daSentire + ' clienti non sono ancora segnati come sentiti.');
  if (passatoDalTitolareGiro(g)) avv.push('Il giro è già passato dal titolare: la riconferma gli manda i numeri nuovi' + (c.colore === 'verde' ? ' (ora è verde)' : '') + ', ma il giro parte solo quando lo approva.');
  else if (c.colore !== 'verde') avv.push('Il giro è GIALLO: va al titolare (pagina Decisioni) e non parte senza la sua conferma.');
  if (avv.length && !confirm(avv.join('\n\n') + '\n\nRiconfermare lo stesso?')) return;
  GIRI.inCorso = true;
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.rpc('riconferma_giro', { p_giro_id: g.id, p_nota: (v('giro-ric-nota') || '').trim() || null });
    if (error) { toast('Errore: ' + error.message, 'err'); return; }
    const verde = data && data.conto && data.conto.colore === 'verde';
    await dopoModificaGiro(data, data && data.stato === 'confermato' ? '✅ Giro confermato: parte'
      : (passatoDalTitolareGiro(g) ? (verde ? '⏸️ Ora è verde: la decisione resta al titolare con i numeri nuovi' : '⏸️ Numeri aggiornati nella decisione del titolare')
        : '⏸️ Giro giallo: mandato al titolare'));
  } finally { GIRI.inCorso = false; if (btn) btn.disabled = false; }
}

async function decidiGiro(scelta, btn) {
  if (GIRI.inCorso || (btn && btn.disabled)) return;
  const g = GIRI.dett;
  const motivo = (v('giro-dec-motivo') || '').trim();
  if (motivo.length < 3) { toast('Scrivi il motivo (almeno 3 caratteri)', 'err'); return; }
  const data = scelta === 'sposta' ? (v('giro-dec-data') || null) : null;
  if (data) {
    const scad = scadenzaMinimaGiro(g);
    if (scad && data > scad && !confirm('Il ' + fd(data) + ' è oltre la prima scadenza dei clienti (' + fd(scad) + '). Spostare lo stesso?')) return;
  }
  GIRI.inCorso = true;
  if (btn) btn.disabled = true;
  try {
    const r = await db.rpc('decidi_giro_titolare', { p_giro_id: g.id, p_scelta: scelta, p_motivo: motivo, p_nuova_data: data });
    if (r.error) { toast('Errore: ' + r.error.message, 'err'); return; }
    await dopoModificaGiro(r.data, scelta === 'conferma' ? '✅ Il giro parte' : '📅 Giro da spostare');
    if (typeof ricaricaDopoAzioneAvviso === 'function') ricaricaDopoAzioneAvviso().catch(function() { /* niente */ });
  } finally { GIRI.inCorso = false; if (btn) btn.disabled = false; }
}

async function annullaGiro(btn) {
  if (GIRI.inCorso || (btn && btn.disabled)) return;
  const motivo = (v('giro-annulla-motivo') || '').trim();
  if (motivo.length < 3) { toast('Scrivi il motivo (almeno 3 caratteri)', 'err'); return; }
  if (!confirm('Annullare il giro? I clienti tornano nella lista di attesa, gli interventi restano con la loro data.')) return;
  GIRI.inCorso = true;
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.rpc('annulla_giro', { p_id: GIRI.dett.id, p_motivo: motivo });
    if (error) { toast('Errore: ' + error.message, 'err'); return; }
    await dopoModificaGiro(data, 'Giro annullato');
  } finally { GIRI.inCorso = false; if (btn) btn.disabled = false; }
}

// ── 4. Decisioni del titolare (js/60) ───────────────────────────────────────
if (typeof registraTipoDecisione === 'function') {
  registraTipoDecisione('decisione_giro', {
    icona: '🚐', nome: 'Giro giallo alla riconferma',
    approva: function(a, motivo) { return db.rpc('decidi_giro_titolare', { p_giro_id: a.rif_id, p_scelta: 'conferma', p_motivo: motivo, p_nuova_data: null }); },
    rifiuta: function(a, motivo) { return db.rpc('decidi_giro_titolare', { p_giro_id: a.rif_id, p_scelta: 'sposta', p_motivo: motivo, p_nuova_data: null }); },
    azioni: [{
      etichetta: '🚐 Apri il giro',
      puo: function(a) { return a.rif_tabella === 'giri'; },
      fai: function(a) { return apriGiro(a.rif_id); }
    }]
  });
}
if (typeof registraAzioneRapidaAvviso === 'function') {
  registraAzioneRapidaAvviso('decisione_giro', {
    etichetta: '🚐 Apri il giro',
    puo: function(a) { return a.rif_tabella === 'giri'; },
    fai: function(a) { return apriGiro(a.rif_id); }
  });
}
