// =====================================================================
// js/183-tempi-reali.js — F22.13 Tempi reali dei buoni e ritaratura (piano
// del titolare; regola di Erika: nessun blocco nuovo, solo avvisi e
// conferme). Database: sql/368 (tempi_reali_attivo). Senza sql/368 nessun
// riquadro, nessun bottone, nessuna richiesta nuova oltre al controllo
// tempi_reali_attivo: il sito resta com'era.
// Caricare dopo js/11, js/12, js/42, js/46, js/58, js/60, js/182 e prima di
// js/19.
//
// 1. SCHEDA DEL TECNICO (Esegui intervento): riquadro «⏱️ Tempi dell'uscita»
//    nel passo Dati (#tc-tempi-uscita) e nel passo Chiusura
//    (#tc-tempi-uscita-chiusura) con i QUATTRO TOCCHI 🚐 Parto, 📍 Arrivato,
//    ✅ Finito, 🏠 Rientrato (ora del telefono, non si scrivono a mano) e
//    «da dove parti». I tocchi restano sul telefono (localStorage) finché il
//    buono non è salvato. «📍 Arrivato» e «✅ Finito» scrivono anche «Ora
//    inizio» e «Ora fine». Al salvataggio (salvaInt di js/11): mancano
//    partenza, arrivo o fine = conferma; manca solo il rientro = niente
//    conferma, avviso giallo: il buono resta «da completare» finché il
//    tecnico non tocca «🏠 Sono rientrato» (Cosa tocca a me). Con il buono
//    vanno anche i presidi controllati per tipo.
// 2. COSA TOCCA A ME: tecnico (e capo tecnico per i suoi buoni) «🏠 Buoni
//    senza l'ora di rientro»; capo tecnico e titolare «⏱️ Buoni con gli
//    orari mancanti» (✏️ Correggi orari con il motivo); titolare «📊 Tempi
//    reali: proposte da decidere» (calcola la proposta del trimestre e
//    l'avviso della resa una volta per apertura).
// 3. BUONO (ms-buono, aggancio in js/42): riquadro «⏱️ Tempi dell'uscita»
//    con i quattro orari, viaggio misurato, presidi per tipo, correzione;
//    «✏️ Correggi orari» per capo tecnico e titolare.
// 4. DECISIONI (js/60): «decisione_durata_sede» (durata più bassa o oltre il tetto) e
//    «decisione_tempi_trimestre» (resa del lavoro), sempre con il motivo.
// 5. FINESTRA «📊 Tempi reali» (titolare e capo tecnico): resa per mese,
//    minuti medi per presidio, registro delle durate e delle proposte.
// =====================================================================

const TEMPI_REALI = { attivo: null, stato: null, aggiornato: false, inCorso: false };
const PARTENZE_TEMPI = { base: '🏢 Dalla base o dal magazzino', cliente: '👥 Dal cliente di prima', altro: '🏠 Da casa o da un altro posto' };
const TOCCHI_TEMPI = [
  { k: 'partenza', bottone: '🚐 Parto', fatto: '🚐 Partito alle', nome: 'Parto' },
  { k: 'arrivo', bottone: '📍 Arrivato', fatto: '📍 Arrivato alle', nome: 'Arrivato' },
  { k: 'fine', bottone: '✅ Finito', fatto: '✅ Finito alle', nome: 'Finito' },
  { k: 'rientro', bottone: '🏠 Rientrato', fatto: '🏠 Rientrato alle', nome: 'Rientrato' }
];
const RUOLI_CORREGGI_TEMPI = ['capo_tecnico', 'titolare'];

async function verificaTempiRealiDisponibile() {
  if (TEMPI_REALI.attivo !== null) return TEMPI_REALI.attivo;
  try {
    const { data, error } = await db.rpc('tempi_reali_attivo');
    if (!error) TEMPI_REALI.attivo = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883' || /tempi_reali_attivo/.test(error.message || '')) TEMPI_REALI.attivo = false;
    else return false;
  } catch (e) { return false; }
  return TEMPI_REALI.attivo;
}

// ── Piccoli aiuti ────────────────────────────────────────────────────
function oraTempi(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d) ? '' : String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
function dataOraTempi(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d) ? '' : fd(dataLocaleISO(d)) + ' ' + oraTempi(iso);
}
function minutiTraTempi(a, b) {
  if (!a || !b) return null;
  return Math.round((new Date(b) - new Date(a)) / 60000);
}
function tempiInOrdine(t) {
  const l = TOCCHI_TEMPI.map(function(x) { return t[x.k]; }).filter(Boolean).map(function(x) { return new Date(x).getTime(); });
  for (let i = 1; i < l.length; i++) if (l[i] < l[i - 1]) return false;
  return !l.length || (l[l.length - 1] - l[0]) <= 35 * 3600000;
}
// "AAAA-MM-GGTHH:MM" locale (input datetime-local) <-> ISO
function inputDaIsoTempi(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return dataLocaleISO(d) + 'T' + oraTempi(iso);
}
function isoDaInputTempi(val) {
  if (!val) return null;
  const d = new Date(val);
  return isNaN(d) ? null : d.toISOString();
}

// ── 1. Scheda del tecnico: i quattro tocchi ───────────────────────────
function chiaveTempiUscita() { return 'toli_tempi_uscita_' + ((typeof ME !== 'undefined' && ME && ME.id) || 'x'); }
function chiaveUltimoBuono() { return 'toli_ultimo_buono_' + ((typeof ME !== 'undefined' && ME && ME.id) || 'x'); }
function leggiTempiUscita() {
  let t = null;
  try { t = JSON.parse(localStorage.getItem(chiaveTempiUscita()) || 'null'); } catch (e) { t = null; }
  // tocchi di più di 30 ore fa: un buono rimasto a metà, si ricomincia
  if (t && t.tocchi && t.tocchi.partenza && Date.now() - new Date(t.tocchi.partenza).getTime() > 30 * 3600000) t = null;
  if (!t || typeof t !== 'object' || !t.tocchi) {
    let ultimo = '';
    try { ultimo = localStorage.getItem(chiaveUltimoBuono()) || ''; } catch (e) { ultimo = ''; }
    t = { tocchi: {}, partenzaDa: ultimo === dataLocaleISO() ? 'cliente' : 'base' };
  }
  if (!PARTENZE_TEMPI[t.partenzaDa]) t.partenzaDa = 'base';
  return t;
}
function scriviTempiUscita() {
  try { localStorage.setItem(chiaveTempiUscita(), JSON.stringify(TEMPI_REALI.stato)); } catch (e) { /* telefono senza spazio: restano in memoria */ }
}

function htmlTempiUscitaTecnico(dove) {
  const t = TEMPI_REALI.stato;
  let prossimo = TOCCHI_TEMPI.findIndex(function(x) { return !t.tocchi[x.k]; });
  const bottoni = TOCCHI_TEMPI.map(function(x, i) {
    const fatto = t.tocchi[x.k];
    if (fatto) {
      return '<button type="button" class="btn" style="justify-content:center;background:var(--gl);border-color:var(--gm);color:var(--g);font-weight:600" data-k="' + x.k + '" onclick="toccoTempiUscita(this.dataset.k)">' +
        esc(x.fatto + ' ' + oraTempi(fatto)) + '</button>';
    }
    const attivo = i === prossimo;
    return '<button type="button" class="btn' + (attivo ? ' p' : '') + '" style="justify-content:center;padding:12px 6px;font-size:14px' + (attivo ? '' : ';opacity:.55') + '"' +
      ' data-k="' + x.k + '" onclick="toccoTempiUscita(this.dataset.k)">' + esc(x.bottone) + '</button>';
  }).join('');
  const sel = '<select id="tc-tempi-da-' + dove + '" onchange="cambiaPartenzaTempi(this.value)" style="font-size:13px">' +
    Object.keys(PARTENZE_TEMPI).map(function(k) { return '<option value="' + k + '"' + (t.partenzaDa === k ? ' selected' : '') + '>' + esc(PARTENZE_TEMPI[k]) + '</option>'; }).join('') + '</select>';
  const imp = ge('tc-impossibilitato') && ge('tc-impossibilitato').checked;
  let nota = '';
  if (dove === 'chiusura' && !imp) {
    const mancano = TOCCHI_TEMPI.slice(0, 3).filter(function(x) { return !t.tocchi[x.k]; }).map(function(x) { return '«' + x.nome + '»'; });
    if (mancano.length) nota = '<div class="al2 w" style="margin-top:8px;font-size:12px">Mancano ' + esc(mancano.join(', ')) + ': salvando ti chiederemo conferma e gli orari li dovrà correggere il capo tecnico.</div>';
    else if (!t.tocchi.rientro) nota = '<div class="al2 w" style="margin-top:8px;font-size:12px">Manca «🏠 Rientrato»: puoi salvare ora; il buono resta <b>da completare</b> finché non tocchi «🏠 Sono rientrato» in Cosa tocca a me, quando arrivi.</div>';
  }
  return '<div style="font-size:14px;font-weight:700;margin-bottom:2px">⏱️ Tempi dell\'uscita</div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Tocca ogni bottone nel momento giusto: vale l\'ora del telefono. Dopo il salvataggio gli orari li corregge solo il capo tecnico.</div>' +
    '<div class="f" style="margin-bottom:8px"><label>Da dove parti</label>' + sel + '</div>' +
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">' + bottoni + '</div>' + nota;
}

function disegnaTempiUscitaTecnico() {
  ['inizio', 'chiusura'].forEach(function(dove) {
    const box = ge(dove === 'inizio' ? 'tc-tempi-uscita' : 'tc-tempi-uscita-chiusura');
    if (!box) return;
    if (TEMPI_REALI.attivo !== true) { box.style.display = 'none'; box.innerHTML = ''; return; }
    box.innerHTML = htmlTempiUscitaTecnico(dove);
    box.style.display = 'block';
  });
}

async function mostraTempiUscitaTecnico() {
  if (!ge('tc-tempi-uscita') && !ge('tc-tempi-uscita-chiusura')) return;
  if (!(await verificaTempiRealiDisponibile())) { disegnaTempiUscitaTecnico(); return; }
  if (!TEMPI_REALI.stato) TEMPI_REALI.stato = leggiTempiUscita();
  disegnaTempiUscitaTecnico();
}

function cambiaPartenzaTempi(val) {
  if (!TEMPI_REALI.stato || !PARTENZE_TEMPI[val]) return;
  TEMPI_REALI.stato.partenzaDa = val;
  scriviTempiUscita();
  disegnaTempiUscitaTecnico();
}

function toccoTempiUscita(k) {
  const t = TEMPI_REALI.stato;
  if (!t) return;
  const i = TOCCHI_TEMPI.findIndex(function(x) { return x.k === k; });
  if (i < 0) return;
  const prima = TOCCHI_TEMPI.slice(0, i).filter(function(x) { return !t.tocchi[x.k]; });
  if (prima.length) { toast('Prima tocca «' + prima[0].bottone + '»', 'err'); return; }
  const dopo = TOCCHI_TEMPI.slice(i + 1).filter(function(x) { return t.tocchi[x.k]; });
  if (t.tocchi[k] && !confirm('Rifare «' + TOCCHI_TEMPI[i].nome + '» con l\'ora di adesso?' + (dopo.length ? '\nI tocchi dopo (' + dopo.map(function(x) { return x.nome; }).join(', ') + ') si cancellano.' : ''))) return;
  const ora = new Date().toISOString();
  t.tocchi[k] = ora;
  dopo.forEach(function(x) { delete t.tocchi[x.k]; });
  // «Ora inizio» e «Ora fine» della scheda seguono i tocchi
  if (k === 'arrivo' && ge('tc4')) ge('tc4').value = oraTempi(ora);
  if (k === 'fine' && ge('tc17')) ge('tc17').value = oraTempi(ora);
  scriviTempiUscita();
  disegnaTempiUscitaTecnico();
  toast(TOCCHI_TEMPI[i].fatto + ' ' + oraTempi(ora) + ' ✓', 'ok');
}

// Conferma prima di salvare (mai un blocco): true = si salva
function controlloTempiUscitaPrimaDiSalvare() {
  if (TEMPI_REALI.attivo !== true || !TEMPI_REALI.stato) return true;
  if (ge('tc-impossibilitato') && ge('tc-impossibilitato').checked) return true;
  const t = TEMPI_REALI.stato;
  const mancano = TOCCHI_TEMPI.slice(0, 3).filter(function(x) { return !t.tocchi[x.k]; }).map(function(x) { return '«' + x.bottone + '»'; });
  if (!mancano.length) return true;
  if (confirm('Non hai toccato ' + mancano.join(', ') + ' (⏱️ Tempi dell\'uscita).\nSenza gli orari il buono resta tra quelli da completare e il capo tecnico dovrà correggerli con il motivo.\n\nOK = salva lo stesso\nAnnulla = torna a toccare i bottoni')) return true;
  setTimeout(function() { const b = ge('tc-tempi-uscita-chiusura'); if (b && b.scrollIntoView) b.scrollIntoView({ block: 'center' }); }, 150);
  return false;
}

// Presidi controllati per tipo (non trovati e inaccessibili esclusi)
function presidiPerTipoTecnico() {
  const out = {};
  document.querySelectorAll('#pcl input[type=checkbox]:checked').forEach(function(cb) {
    const pid = cb.id.replace('upd-', '');
    const st = ge('stato-' + pid) ? ge('stato-' + pid).value : 'ok';
    if (typeof presidioNonControllato === 'function' && presidioNonControllato(st)) return;
    const tipo = String(cb.dataset.tipo || 'altro').toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 60) || 'altro';
    out[tipo] = (out[tipo] || 0) + 1;
  });
  return Object.keys(out).length ? out : null;
}

// Colonne per l'insert della scheda (vuoto senza sql/368)
function campiTempiUscitaScheda() {
  if (TEMPI_REALI.attivo !== true || !TEMPI_REALI.stato) return {};
  const t = TEMPI_REALI.stato.tocchi || {};
  const out = {};
  if (tempiInOrdine(t)) {
    if (t.partenza) { out.partenza_il = t.partenza; out.partenza_da = TEMPI_REALI.stato.partenzaDa || 'base'; }
    if (t.arrivo) out.arrivo_il = t.arrivo;
    if (t.fine) out.fine_il = t.fine;
    if (t.rientro) out.rientro_il = t.rientro;
    // «Ora inizio» e «Ora fine» vuote (tocchi ripresi dal telefono dopo un ricaricamento): dai tocchi
    if (t.arrivo && !v('tc4')) out.ora_inizio = oraTempi(t.arrivo);
    if (t.fine && !v('tc17')) out.ora_fine = oraTempi(t.fine);
  } else {
    toast('Gli orari toccati non sono in ordine: il buono si salva senza, li corregge il capo tecnico.', 'err');
  }
  const p = presidiPerTipoTecnico();
  if (p) out.presidi_per_tipo = p;
  return out;
}

function dopoSalvataggioTempiUscita() {
  if (TEMPI_REALI.attivo !== true) return;
  const senzaRientro = TEMPI_REALI.stato && TEMPI_REALI.stato.tocchi && TEMPI_REALI.stato.tocchi.fine && !TEMPI_REALI.stato.tocchi.rientro;
  try { localStorage.removeItem(chiaveTempiUscita()); localStorage.setItem(chiaveUltimoBuono(), dataLocaleISO()); } catch (e) { /* niente */ }
  TEMPI_REALI.stato = leggiTempiUscita();
  disegnaTempiUscitaTecnico();
  if (senzaRientro) setTimeout(function() { toast('🏠 Quando arrivi in sede tocca «Sono rientrato» in Cosa tocca a me', 'ok'); }, 2600);
}

// Agganci a js/11 e js/12: il riquadro si disegna aprendo la pagina e a ogni passo
if (typeof tnav === 'function') {
  const tnavPrimaF2213 = tnav;
  // eslint-disable-next-line no-global-assign
  tnav = function() {
    const r = tnavPrimaF2213.apply(this, arguments);
    mostraTempiUscitaTecnico().catch(function(e) { console.warn('Tempi dell\'uscita:', e); });
    return r;
  };
}
if (typeof loadOdlTecnico === 'function') {
  const loadOdlTecnicoPrimaF2213 = loadOdlTecnico;
  // eslint-disable-next-line no-global-assign
  loadOdlTecnico = async function() {
    const r = await loadOdlTecnicoPrimaF2213.apply(this, arguments);
    mostraTempiUscitaTecnico().catch(function(e) { console.warn('Tempi dell\'uscita:', e); });
    return r;
  };
}
if (typeof toggleImpossibilitato === 'function') {
  const toggleImpossibilitatoPrimaF2213 = toggleImpossibilitato;
  // eslint-disable-next-line no-global-assign
  toggleImpossibilitato = function() {
    const r = toggleImpossibilitatoPrimaF2213.apply(this, arguments);
    if (TEMPI_REALI.attivo === true && TEMPI_REALI.stato) disegnaTempiUscitaTecnico();
    return r;
  };
}

// ── 2. Rientro dopo il salvataggio (tecnico) ───────────────────────────
function finestraTempi(id, titolo, largo) {
  let el = ge(id);
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg'; el.id = id;
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:' + (largo || 560) + 'px"><div class="mh">' + titolo + ' <button class="btn sm" onclick="closeM(\'' + id + '\')">✕</button></div>' +
    '<div id="' + id + '-corpo"><div class="load">Caricamento...</div></div></div>';
  openM(id);
  return ge(id + '-corpo');
}

function filtroSenzaRientro(q) {
  return q.eq('tecnico_id', ME.id).is('eliminato_il', null).not('tempi_telefono', 'is', null).is('rientro_il', null)
    .not('fine_il', 'is', null).gte('data_intervento', aggiungiGiorniISO(dataLocaleISO(), -1));
}

async function apriRientroTecnico() {
  const box = finestraTempi('m-rientro', '🏠 Buoni senza l\'ora di rientro', 480);
  const { data, error } = await filtroSenzaRientro(db.from('schede_lavoro').select('id,data_intervento,fine_il,clienti(ragione_sociale)'))
    .order('fine_il', { ascending: true }).limit(50);
  if (!box) return;
  if (error) { box.innerHTML = '<div class="empty">Elenco non disponibile: ' + esc(error.message) + '</div>'; return; }
  const l = data || [];
  if (!l.length) { box.innerHTML = '<div class="empty">✅ Tutti i tuoi buoni hanno l\'ora di rientro.</div>'; return; }
  box.innerHTML = '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Tocca il bottone quando arrivi in sede o al magazzino: l\'ora del telefono va su tutti questi buoni. Se sei rientrato da più di 3 ore, chiedi al capo tecnico di correggerla.</div>' +
    l.map(function(s) {
      return '<div style="padding:6px 0;border-top:0.5px solid var(--bo);font-size:13px">🧾 <b>' + esc((s.clienti && s.clienti.ragione_sociale) || 'Cliente') + '</b> · ' + esc(fd(s.data_intervento)) + ' · finito alle ' + esc(oraTempi(s.fine_il)) + '</div>';
    }).join('') +
    '<button type="button" class="btn p" style="width:100%;justify-content:center;padding:12px;margin-top:10px" onclick="segnaRientroTecnico(this)">🏠 Sono rientrato adesso</button>';
}

async function segnaRientroTecnico(btn) {
  if (TEMPI_REALI.inCorso) return;
  TEMPI_REALI.inCorso = true;
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.rpc('segna_rientro_buoni', { p_ora: new Date().toISOString() });
    if (error) { toast('Rientro non salvato: ' + error.message, 'err'); return; }
    toast(data ? '🏠 Rientro segnato su ' + data + (data === 1 ? ' buono' : ' buoni') + ' ✓' : 'Nessun buono da completare', 'ok');
    closeM('m-rientro');
    if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
  } finally { TEMPI_REALI.inCorso = false; if (btn) btn.disabled = false; }
}

// ── 2b. Orari mancanti e correzione (capo tecnico, titolare) ────────────
function filtroTempiMancanti(q) {
  return q.is('eliminato_il', null).not('tempi_telefono', 'is', null).not('impossibilitato', 'is', true)
    .gte('data_intervento', aggiungiGiorniISO(dataLocaleISO(), -30)).lte('data_intervento', aggiungiGiorniISO(dataLocaleISO(), -1))
    .or('partenza_il.is.null,arrivo_il.is.null,fine_il.is.null,rientro_il.is.null');
}

function testoOrariBuono(s) {
  return TOCCHI_TEMPI.map(function(x) {
    const val = s[x.k + '_il'];
    return val ? x.nome + ' ' + oraTempi(val) : '<span style="color:var(--a);font-weight:600">' + x.nome + ' manca</span>';
  }).join(' · ');
}

async function apriTempiMancanti() {
  const box = finestraTempi('m-tempi-mancanti', '⏱️ Buoni con gli orari mancanti (ultimi 30 giorni)', 640);
  const { data, error } = await filtroTempiMancanti(db.from('schede_lavoro')
    .select('id,numero,data_intervento,tecnico_id,partenza_il,arrivo_il,fine_il,rientro_il,clienti(ragione_sociale)'))
    .order('data_intervento', { ascending: false }).limit(200);
  if (!box) return;
  if (error) { box.innerHTML = '<div class="empty">Elenco non disponibile: ' + esc(error.message) + '</div>'; return; }
  const l = data || [];
  const testa = '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
    '<div style="font-size:12px;color:var(--m)">Il tecnico non ha toccato tutti i bottoni dei tempi. Correggi con l\'orario giusto e il motivo (es. telefono scarico).</div>' +
    '<button type="button" class="btn sm" onclick="apriTempiReali()">📊 Tempi reali</button></div>';
  if (!l.length) { box.innerHTML = testa + '<div class="empty">✅ Nessun buono con gli orari mancanti.</div>'; return; }
  const nomeTec = function(id) {
    const u = (typeof UTENTI !== 'undefined' ? UTENTI : []).find(function(x) { return x.id === id; });
    return u ? ((u.nome || '') + ' ' + (u.cognome || '')).trim() : 'tecnico';
  };
  box.innerHTML = testa + listaCorta(l.map(function(s) {
    return '<div style="padding:8px 0;border-top:0.5px solid var(--bo);font-size:13px">' +
      '<div><b>' + esc((s.clienti && s.clienti.ragione_sociale) || 'Cliente') + '</b> · ' + esc(fd(s.data_intervento)) + ' · 👷 ' + esc(nomeTec(s.tecnico_id)) + '</div>' +
      '<div style="font-size:12px;margin:3px 0">' + testoOrariBuono(s) + '</div>' +
      '<button type="button" class="btn sm" data-id="' + esc(s.id) + '" onclick="apriCorreggiTempi(this.dataset.id)">✏️ Correggi orari</button></div>';
  }), 5);
}

async function apriCorreggiTempi(schedaId) {
  if (!RUOLI_CORREGGI_TEMPI.includes(ROLE)) { toast('Gli orari li corregge il capo tecnico', 'err'); return; }
  const box = finestraTempi('m-tempi-correggi', '✏️ Correggi gli orari del buono', 480);
  const { data: s, error } = await db.from('schede_lavoro')
    .select('id,data_intervento,partenza_il,arrivo_il,fine_il,rientro_il,partenza_da,tempi_telefono,tempi_corretti_da_nome,tempi_corretti_il,tempi_corretti_motivo,clienti(ragione_sociale)')
    .eq('id', schedaId).maybeSingle();
  if (!box) return;
  if (error || !s) { box.innerHTML = '<div class="empty">Buono non trovato' + (error ? ': ' + esc(error.message) : '') + '</div>'; return; }
  const tel = s.tempi_telefono || {};
  const campo = function(x) {
    return '<div class="f" style="margin:0 0 6px"><label>' + esc(x.bottone) + (tel[x.k] ? ' <span style="color:var(--m);font-weight:400">(telefono: ' + esc(oraTempi(tel[x.k])) + ')</span>' : '') + '</label>' +
      '<input type="datetime-local" id="tcor-' + x.k + '" value="' + esc(inputDaIsoTempi(s[x.k + '_il'])) + '"></div>';
  };
  box.innerHTML = '<div style="font-size:13px;margin-bottom:8px"><b>' + esc((s.clienti && s.clienti.ragione_sociale) || 'Cliente') + '</b> · ' + esc(fd(s.data_intervento)) + '</div>' +
    (s.tempi_corretti_il ? '<div class="al2 i" style="font-size:12px;margin-bottom:8px">Già corretti da ' + esc(s.tempi_corretti_da_nome || '—') + ' il ' + esc(dataOraTempi(s.tempi_corretti_il)) + ': ' + esc(s.tempi_corretti_motivo || '') + '</div>' : '') +
    TOCCHI_TEMPI.map(campo).join('') +
    '<div class="f" style="margin:0 0 6px"><label>Da dove è partito</label><select id="tcor-da">' +
    Object.keys(PARTENZE_TEMPI).map(function(k) { return '<option value="' + k + '"' + ((s.partenza_da || 'base') === k ? ' selected' : '') + '>' + esc(PARTENZE_TEMPI[k]) + '</option>'; }).join('') + '</select></div>' +
    '<div class="f" style="margin:0 0 8px"><label>Motivo della correzione *</label><input type="text" id="tcor-motivo" maxlength="500" placeholder="es. telefono scarico, il tecnico ha toccato Arrivato in ritardo"></div>' +
    '<div style="font-size:11px;color:var(--m);margin-bottom:8px">L\'ora mandata dal telefono resta registrata. Una partenza dalla base corretta conta per la durata del viaggio della sede.</div>' +
    '<button type="button" class="btn p" style="width:100%;justify-content:center" data-id="' + esc(s.id) + '" onclick="salvaCorrezioneTempi(this.dataset.id, this)">💾 Salva la correzione</button>';
}

async function salvaCorrezioneTempi(schedaId, btn) {
  if (TEMPI_REALI.inCorso) return;
  const motivo = (v('tcor-motivo') || '').trim();
  if (motivo.length < 5) { toast('Scrivi il motivo della correzione', 'err'); return; }
  const val = {};
  TOCCHI_TEMPI.forEach(function(x) { val[x.k] = isoDaInputTempi(v('tcor-' + x.k)); });
  if (!tempiInOrdine(val)) { toast('Gli orari devono essere in ordine: partenza, arrivo, fine, rientro', 'err'); return; }
  TEMPI_REALI.inCorso = true;
  if (btn) btn.disabled = true;
  try {
    const { error } = await db.rpc('correggi_tempi_buono', { p_scheda_id: schedaId, p_partenza: val.partenza, p_arrivo: val.arrivo,
      p_fine: val.fine, p_rientro: val.rientro, p_partenza_da: val.partenza ? (v('tcor-da') || 'base') : null, p_motivo: motivo });
    if (error) { toast('Correzione non salvata: ' + error.message, 'err'); return; }
    toast('Orari corretti ✓', 'ok');
    closeM('m-tempi-correggi');
    if (ge('m-tempi-mancanti') && ge('m-tempi-mancanti').classList.contains('on')) apriTempiMancanti();
    if (ge('m-scheda') && ge('m-scheda').classList.contains('on') && typeof caricaBuonoLavoroScheda === 'function') caricaBuonoLavoroScheda(schedaId);
    if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
  } finally { TEMPI_REALI.inCorso = false; if (btn) btn.disabled = false; }
}

// ── 3. Buono di lavoro ─────────────────────────────────────────────────
async function htmlTempiUscitaBuono(s) {
  if (!s || !s.tempi_telefono || !(await verificaTempiRealiDisponibile())) return '';
  const righe = [];
  righe.push(testoOrariBuono(s));
  if (s.partenza_il) righe.push('Partenza: ' + esc(PARTENZE_TEMPI[s.partenza_da] || s.partenza_da || '—'));
  const viaggio = minutiTraTempi(s.partenza_il, s.arrivo_il), lavoro = minutiTraTempi(s.arrivo_il, s.fine_il), ritorno = minutiTraTempi(s.fine_il, s.rientro_il);
  const pezzi = [];
  if (viaggio !== null) pezzi.push('viaggio ' + viaggio + ' min');
  if (lavoro !== null) pezzi.push('dal cliente ' + lavoro + ' min');
  if (ritorno !== null) pezzi.push('ritorno ' + ritorno + ' min');
  if (pezzi.length) righe.push(esc(pezzi.join(' · ')) + (s.viaggio_min ? ' <span style="color:var(--m)">(viaggio dalla base: conta per la durata della sede)</span>' : ''));
  if (s.presidi_per_tipo && typeof s.presidi_per_tipo === 'object') {
    const p = Object.keys(s.presidi_per_tipo).map(function(k) { return (typeof tpl === 'function' ? tpl(k) : k) + ': ' + s.presidi_per_tipo[k]; });
    if (p.length) righe.push('Presidi controllati: ' + esc(p.join(', ')));
  }
  if (s.tempi_corretti_il) righe.push('<span style="color:var(--m)">✏️ Orari corretti da ' + esc(s.tempi_corretti_da_nome || '—') + ' il ' + esc(dataOraTempi(s.tempi_corretti_il)) + ': ' + esc(s.tempi_corretti_motivo || '') + '</span>');
  const mancaRientro = !s.impossibilitato && !s.rientro_il;
  const mancaAltro = !s.impossibilitato && (!s.partenza_il || !s.arrivo_il || !s.fine_il);
  return titoletto('⏱️ Tempi dell\'uscita') + '<div class="buono-tempi-uscita" style="font-size:12px;background:var(--bg);border-radius:var(--rs);padding:8px">' +
    righe.map(function(r) { return '<div style="margin-bottom:3px">' + r + '</div>'; }).join('') +
    (mancaAltro || mancaRientro ? '<div class="al2 w" style="font-size:12px;margin:6px 0 0">⏳ Buono da completare: ' + (mancaAltro ? 'mancano orari del tecnico' : 'manca l\'ora di rientro') + '.</div>' : '') +
    (RUOLI_CORREGGI_TEMPI.includes(ROLE) ? '<button type="button" class="btn sm" style="margin-top:6px" data-id="' + esc(s.id) + '" onclick="apriCorreggiTempi(this.dataset.id)">✏️ Correggi orari</button>' : '') +
    '</div>';
}

// ── 4. Finestra «📊 Tempi reali» (titolare, capo tecnico) ───────────────
function trimestreChiusoTempi() {
  const d = new Date();
  const q = Math.floor(d.getMonth() / 3);
  const dal = new Date(d.getFullYear(), q * 3 - 3, 1), al = new Date(d.getFullYear(), q * 3, 0);
  return { dal: dataLocaleISO(dal), al: dataLocaleISO(al) };
}
const TIPI_RITARATURA = {
  durata_sede_alzata: '⬆️ Durata della sede alzata da sola',
  durata_sede_ribasso: '⬇️ Proposta: durata della sede più bassa',
  durata_sede_rialzo: '⬆️ Proposta: durata della sede più alta (oltre il tetto)',
  trimestre: '📊 Proposta del trimestre (resa del lavoro)',
  resa_bassa: '⚠️ Resa sotto la soglia per 2 mesi'
};
const STATI_RITARATURA = { applicata: 'applicata', da_decidere: 'da decidere', accettata: 'approvata', rifiutata: 'rifiutata', superata: 'superata', in_linea: 'in linea con le Regole', senza_dati: 'senza dati', avviso: 'avviso mandato' };

async function apriTempiReali(dal, al) {
  if (!['titolare', 'capo_tecnico'].includes(ROLE)) return;
  const per = dal && al ? { dal: dal, al: al } : trimestreChiusoTempi();
  const box = finestraTempi('m-tempi-reali', '📊 Tempi reali dei tecnici', 720);
  const ultimi = { dal: aggiungiGiorniISO(dataLocaleISO(), -90), al: dataLocaleISO() };
  const testa = '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">' +
    '<button type="button" class="btn sm" onclick="apriTempiReali(\'' + trimestreChiusoTempi().dal + '\', \'' + trimestreChiusoTempi().al + '\')">Trimestre chiuso</button>' +
    '<button type="button" class="btn sm" onclick="apriTempiReali(\'' + ultimi.dal + '\', \'' + ultimi.al + '\')">Ultimi 90 giorni</button></div>';
  const [rr, rg] = await Promise.all([
    db.rpc('tempi_reali_riepilogo', { p_dal: per.dal, p_al: per.al }),
    db.from('ritarature_tempi').select('id,tipo,stato,valore_prima,valore_dopo,periodo_dal,periodo_al,creato_il,deciso_da_nome,motivo,sedi_cliente(nome,citta),clienti(ragione_sociale)')
      .neq('stato', 'senza_dati').order('creato_il', { ascending: false }).limit(60)
  ]);
  if (!box || !ge('m-tempi-reali').classList.contains('on')) return;
  let html = testa + '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Periodo ' + esc(fd(per.dal)) + ' – ' + esc(fd(per.al)) +
    '. Contano solo i giorni con tutti i buoni del tecnico completi dei quattro tocchi.</div>';
  if (rr.error) html += '<div class="empty">Riepilogo non disponibile: ' + esc(rr.error.message) + '</div>';
  else {
    const r = rr.data || {};
    const tot = r.totale || {};
    const regola = Number(r.resa_regola), soglia = Number(r.resa_minima_avviso);
    html += '<div style="font-size:13px;font-weight:700;margin:6px 0 4px">Resa reale (ore fatturabili / ore pagate)</div>';
    if (!(r.mesi || []).length) html += '<div style="font-size:12px;color:var(--m)">Nessuna giornata completa nel periodo.</div>';
    else {
      html += '<table style="width:100%;font-size:12px;border-collapse:collapse"><tr style="color:var(--m)"><td>Mese</td><td>Giornate</td><td>Ore fatturabili</td><td>Ore pagate</td><td>Resa</td></tr>' +
        r.mesi.map(function(m) {
          const resa = Number(m.resa_perc);
          return '<tr style="border-top:0.5px solid var(--bo)"><td>' + esc(String(m.mese).slice(5, 7) + '/' + String(m.mese).slice(0, 4)) + '</td><td>' + esc(String(m.giornate)) + '</td><td>' + esc(String(m.ore_fatturabili).replace('.', ',')) +
            '</td><td>' + esc(String(m.ore_pagate).replace('.', ',')) + '</td><td style="font-weight:600;color:' + (resa < soglia ? 'var(--r)' : 'inherit') + '">' + esc(String(m.resa_perc).replace('.', ',')) + '%</td></tr>';
        }).join('') +
        '<tr style="border-top:0.5px solid var(--bo);font-weight:700"><td>Totale</td><td>' + esc(String(tot.giornate)) + '</td><td>' + esc(String(tot.ore_fatturabili).replace('.', ',')) + '</td><td>' + esc(String(tot.ore_pagate).replace('.', ',')) +
        '</td><td>' + esc(String(tot.resa_perc ?? '—').replace('.', ',')) + '%</td></tr></table>';
    }
    html += '<div style="font-size:11px;color:var(--m);margin-top:3px">Regole: resa del lavoro ' + esc(String(regola).replace('.', ',')) + '%; avviso sotto il ' + esc(String(soglia).replace('.', ',')) + '% per 2 mesi. Ore pagate = dal primo «Parto» all\'ultimo «Rientrato» (almeno ' + esc(String(r.giornata_ore)) + ' ore); fatturabili = viaggi e lavoro dal cliente.</div>';
    html += '<div style="font-size:13px;font-weight:700;margin:12px 0 4px">Minuti medi per presidio</div>';
    html += (r.presidi || []).length
      ? '<table style="width:100%;font-size:12px;border-collapse:collapse"><tr style="color:var(--m)"><td>Tipo</td><td>Presidi</td><td>Buoni</td><td>Minuti medi</td></tr>' +
        r.presidi.map(function(p) {
          return '<tr style="border-top:0.5px solid var(--bo)"><td>' + esc(typeof tpl === 'function' ? tpl(p.tipo) : p.tipo) + '</td><td>' + esc(String(p.presidi)) + '</td><td>' + esc(String(p.buoni)) + '</td><td style="font-weight:600">' + esc(String(p.minuti_medi).replace('.', ',')) + '</td></tr>';
        }).join('') + '</table><div style="font-size:11px;color:var(--m);margin-top:3px">Lavoro dal cliente (Arrivato → Finito) diviso i presidi controllati del buono. Solo una proposta: nessun prezzo cambia da solo.</div>'
      : '<div style="font-size:12px;color:var(--m)">Nessun buono con i presidi e gli orari nel periodo.</div>';
  }
  html += '<div style="font-size:13px;font-weight:700;margin:12px 0 4px">Registro: durate delle sedi e proposte</div>';
  if (rg.error) html += '<div class="empty">Registro non disponibile: ' + esc(rg.error.message) + '</div>';
  else if (!(rg.data || []).length) html += '<div style="font-size:12px;color:var(--m)">Nessuna riga.</div>';
  else {
    html += listaCorta(rg.data.map(function(x) {
      const sede = x.sedi_cliente ? [x.sedi_cliente.nome, x.sedi_cliente.citta].filter(Boolean).join(' ') : '';
      const unita = x.tipo.indexOf('durata') === 0 ? ' min' : '%';
      const valori = x.valore_prima !== null && x.valore_dopo !== null ? esc(String(Number(x.valore_prima)).replace('.', ',')) + unita + ' → ' + esc(String(Number(x.valore_dopo)).replace('.', ',')) + unita : '';
      let azioni = '';
      if (x.stato === 'da_decidere' && ROLE === 'titolare') {
        azioni = '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px"><input type="text" id="tr-mot-' + esc(x.id) + '" maxlength="500" placeholder="Motivo della decisione" style="flex:1;min-width:160px">' +
          '<button type="button" class="btn sm p" data-id="' + esc(x.id) + '" onclick="decidiRitaraturaTempi(this.dataset.id, \'accetta\', this)">✅ Approva</button>' +
          '<button type="button" class="btn sm" data-id="' + esc(x.id) + '" onclick="decidiRitaraturaTempi(this.dataset.id, \'rifiuta\', this)">❌ Rifiuta</button></div>';
      }
      return '<div style="padding:6px 0;border-top:0.5px solid var(--bo);font-size:12px"><b>' + esc(TIPI_RITARATURA[x.tipo] || x.tipo) + '</b> · ' + esc(dataOraTempi(x.creato_il)) +
        ' <span class="bx ' + (x.stato === 'da_decidere' ? 'bwarn' : 'bok') + '">' + esc(STATI_RITARATURA[x.stato] || x.stato) + '</span>' +
        '<div>' + esc([(x.clienti && x.clienti.ragione_sociale) || '', sede].filter(Boolean).join(' · ')) + (x.periodo_dal ? esc(' ' + fd(x.periodo_dal) + ' – ' + fd(x.periodo_al)) : '') + (valori ? ' · ' + valori : '') + '</div>' +
        (x.deciso_da_nome ? '<div style="color:var(--m)">Deciso da ' + esc(x.deciso_da_nome) + ': ' + esc(x.motivo || '') + '</div>' : '') + azioni + '</div>';
    }), 5);
  }
  box.innerHTML = html;
}

async function decidiRitaraturaTempi(id, scelta, btn) {
  if (TEMPI_REALI.inCorso) return;
  const motivo = (v('tr-mot-' + id) || '').trim();
  if (motivo.length < 3) { toast('Scrivi il motivo della decisione', 'err'); return; }
  TEMPI_REALI.inCorso = true;
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.rpc('decidi_ritaratura_tempi', { p_id: id, p_scelta: scelta, p_motivo: motivo });
    if (error) { toast('Decisione non salvata: ' + error.message, 'err'); return; }
    toast(data && data.esito === 'superata' ? 'La durata della sede era già cambiata: proposta superata' : (scelta === 'accetta' ? 'Proposta approvata ✓' : 'Proposta rifiutata ✓'), 'ok');
    if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
  } finally { TEMPI_REALI.inCorso = false; if (btn) btn.disabled = false; }
  apriTempiReali();
}

// ── 5. Cosa tocca a me ────────────────────────────────────────────────
if (typeof registraFonteToccaAMe === 'function') {
  registraFonteToccaAMe({
    id: 'tempi-rientro', ruoli: ['tecnico', 'capo_tecnico'], icona: '🏠', priorita: 14,
    titolo: 'Buoni senza l\'ora di rientro: tocca «🏠 Sono rientrato» quando arrivi',
    vai: function() { apriRientroTecnico(); },
    conta: async function() {
      if (!(await verificaTempiRealiDisponibile()) || !ME) return null;
      return numeroTAM(filtroSenzaRientro(contaTAM('schede_lavoro')), 'buoni senza rientro');
    }
  });
  registraFonteToccaAMe({
    id: 'tempi-mancanti', ruoli: ['capo_tecnico', 'titolare'], icona: '⏱️', priorita: 32,
    titolo: 'Buoni degli ultimi 30 giorni con gli orari mancanti (da correggere con il motivo)',
    vai: function() { apriTempiMancanti(); },
    conta: async function() {
      if (!(await verificaTempiRealiDisponibile())) return null;
      return numeroTAM(filtroTempiMancanti(contaTAM('schede_lavoro')), 'orari mancanti');
    }
  });
  registraFonteToccaAMe({
    id: 'tempi-proposte', ruoli: ['titolare'], icona: '📊', priorita: 34,
    titolo: 'Tempi reali: proposte da decidere (durata delle sedi, resa del trimestre)',
    vai: function() { apriTempiReali(); },
    conta: async function() {
      if (!(await verificaTempiRealiDisponibile())) return null;
      // proposta del trimestre chiuso e avviso della resa: una volta per apertura
      if (!TEMPI_REALI.aggiornato) {
        TEMPI_REALI.aggiornato = true;
        const r = await db.rpc('tempi_reali_aggiorna');
        if (r.error) console.warn('Tempi reali:', r.error.message);
      }
      return numeroTAM(contaTAM('ritarature_tempi').eq('stato', 'da_decidere'), 'proposte dei tempi');
    }
  });
}

// ── 6. Avvisi e Decisioni ────────────────────────────────────────────
if (typeof TIPI_AVVISO !== 'undefined') {
  TIPI_AVVISO.durata_sede_alzata = { icona: '⬆️', nome: 'Durata della sede alzata dai tempi reali' };
  TIPI_AVVISO.tempi_resa_bassa = { icona: '⚠️', nome: 'Resa reale dei tecnici bassa' };
  TIPI_AVVISO.decisione_durata_sede = { icona: '⏱️', nome: 'Durata della sede da decidere' };
  TIPI_AVVISO.decisione_tempi_trimestre = { icona: '📊', nome: 'Tempi reali del trimestre' };
}
if (typeof registraAzioneRapidaAvviso === 'function') {
  ['tempi_resa_bassa', 'decisione_tempi_trimestre', 'decisione_durata_sede'].forEach(function(t) {
    registraAzioneRapidaAvviso(t, {
      etichetta: '📊 Apri i tempi reali',
      puo: function() { return ['titolare', 'capo_tecnico'].includes(ROLE); },
      fai: function() { if (typeof closeM === 'function') closeM('m-avvisi'); return apriTempiReali(); }
    });
  });
}
if (typeof registraTipoDecisione === 'function') {
  ['decisione_durata_sede', 'decisione_tempi_trimestre'].forEach(function(t) {
    registraTipoDecisione(t, {
      icona: t === 'decisione_durata_sede' ? '⏱️' : '📊',
      nome: t === 'decisione_durata_sede' ? 'Durata della sede da decidere (tempi reali)' : 'Tempi reali del trimestre: resa del lavoro',
      approva: function(a, motivo) { return db.rpc('decidi_ritaratura_tempi', { p_id: a.rif_id, p_scelta: 'accetta', p_motivo: motivo }); },
      rifiuta: function(a, motivo) { return db.rpc('decidi_ritaratura_tempi', { p_id: a.rif_id, p_scelta: 'rifiuta', p_motivo: motivo }); },
      azioni: [{
        etichetta: '📊 Apri i tempi reali',
        puo: function(a) { return a.rif_tabella === 'ritarature_tempi'; },
        fai: function() { if (typeof closeM === 'function') closeM('m-decisione'); return apriTempiReali(); }
      }]
    });
  });
}
