// ── F23.7 Avviso di incoerenza tra il regime IVA della fattura e il cliente ──
// Solo un avviso GIALLO (mai un blocco) nella bozza e nella fattura emessa, per
// segreteria e titolare. Confronta quello che c'è nella fattura (split payment,
// righe in inversione contabile N6.x, ritenuta del condominio) con la scheda del
// cliente (split payment, reverse charge con la natura, tipo di cliente, partita
// IVA, condominio sostituto d'imposta, in procedura concorsuale).
// Nessun conto rifatto: nella fattura emessa i dati vengono da
// fattura_importi_fiscali (riepilogo e segnalazioni condominio_senza_ritenuta e
// cliente_in_procedura); nella bozza dalle scelte della maschera (js/43, js/132).
// Fatture e importi in sola lettura: nessuna scrittura nel database.
// Senza i campi fiscali del database (campi_fiscali_fatture_attivi) non compare
// niente; senza le condizioni del cliente (condizioni_contrattuali_attive)
// mancano solo i controlli del reverse charge e del tipo di cliente.
// La lettura dall'XML importato resta per dopo CA.10/CA.11 (Cassa).

const RUOLI_AVVISO_REGIME = ['titolare', 'segreteria'];

function boxAvvisoRegime() {
  let box = ge('mfat-regime');
  if (box) return box;
  const prima = ge('mfat-promemoria');
  if (!prima || !prima.parentElement) return null;
  box = document.createElement('div');
  box.id = 'mfat-regime';
  prima.parentElement.insertBefore(box, prima.nextSibling);
  return box;
}

// Dati del cliente (e, per la fattura non modificabile, gli importi del database)
async function caricaDatiRegime(b) {
  if (!b || b.regime) return;
  b.regime = { pronto: false };
  try {
    const conCondizioni = typeof verificaCondizioniCliente === 'function' && (await verificaCondizioniCliente());
    const colonne = 'piva,codice_fiscale,split_payment,condominio_ritenuta,in_procedura' +
      (conCondizioni ? ',tipo_cliente,reverse_charge,natura_reverse_charge' : '');
    const lettureFattura = b.id && !b.modificabile
      ? db.rpc('fattura_importi_fiscali', { p_fattura_id: b.id })
      : Promise.resolve({ data: null });
    const [rc, rx] = await Promise.all([
      db.from('clienti').select(colonne).eq('id', b.clienteId).maybeSingle(),
      lettureFattura
    ]);
    if (fatBozza !== b) return;
    b.regime = { pronto: true, cliente: rc.error ? null : (rc.data || null), importi: rx && !rx.error ? (rx.data || null) : null };
  } catch (e) {
    console.warn('Avviso regime IVA:', e);
    if (fatBozza === b) b.regime = { pronto: true, cliente: null, importi: null };
  }
  if (fatBozza === b) disegnaAvvisoRegime();
}

// Elenco degli avvisi (testo HTML già sicuro). [] = tutto coerente o dati non letti.
function avvisiRegimeFattura(b) {
  if (!b || !b.regime || !b.regime.pronto || !b.regime.cliente || !b.fiscaliPronti) return [];
  const f = b.fattura || null;
  if (f && f.tipo_documento && f.tipo_documento !== 'fattura') return [];   // la nota di credito segue la sua fattura
  const c = b.regime.cliente;
  const x = b.regime.importi;
  const bozza = !!b.modificabile;
  let split, inversioni, ritenuta, segn;
  if (bozza) {
    split = !!(ivaN1SplitAttivi && b.split);
    inversioni = b.inversione ? [b.inversione] : [];
    ritenuta = !!b.ritenuta;
    segn = [];
  } else {
    split = x ? !!x.split_payment : !!(f && f.split_payment);
    inversioni = x
      ? (x.riepilogo || []).map(function(g) { return g.natura; }).filter(function(n) { return /^N6/.test(n || ''); })
      : (b.inversione ? [b.inversione] : []);
    ritenuta = x ? x.ritenuta_aliquota !== null && x.ritenuta_aliquota !== undefined : !!(f && f.ritenuta_aliquota !== null && f.ritenuta_aliquota !== undefined);
    segn = x ? (x.segnalazioni || []) : [];
  }
  const out = [];
  const nat = inversioni.map(esc).join(', ');
  const senzaPiva = !String(c.piva || '').trim();
  const privato = c.tipo_cliente === 'privato';

  // 1. split payment
  if (split && c.split_payment === false) {
    out.push('🏛️ La fattura è in <b>split payment</b>, ma nella scheda del cliente lo split payment non c\'è: il cliente pagherebbe senza IVA. Lo split vale solo per enti pubblici e società obbligate.');
  } else if (!split && c.split_payment === true) {
    out.push('🏛️ Il cliente è in <b>split payment</b> (ente pubblico o società obbligata), la fattura no: il cliente si aspetta di pagare senza IVA e di versarla lui.');
  }
  // 2. inversione contabile (reverse charge)
  if (inversioni.length) {
    if (privato || senzaPiva) {
      out.push('🔁 Righe in <b>inversione contabile ' + nat + '</b>, ma il cliente ' + (privato ? 'è un <b>privato</b>' : 'non ha la <b>partita IVA</b>') +
        ': l\'inversione contabile vale solo tra imprese con partita IVA. Di solito questa fattura va con l\'IVA.');
    } else if (c.reverse_charge === false) {
      out.push('🔁 Righe in <b>inversione contabile ' + nat + '</b>, ma nella scheda del cliente il reverse charge non c\'è (cliente ordinario): controlla che sia davvero un subappalto edile o un lavoro del comparto edile.');
    } else if (c.reverse_charge === true && c.natura_reverse_charge && inversioni.some(function(n) { return n !== c.natura_reverse_charge; })) {
      out.push('🔁 Natura diversa: la fattura è in <b>' + nat + '</b>, la scheda del cliente dice <b>' + esc(c.natura_reverse_charge) + '</b>.');
    }
  } else if (c.reverse_charge === true && c.natura_reverse_charge) {
    const giaDetto = bozza && ge('mfat-fiscali') && ge('mfat-fiscali').querySelector('.mfat-cc-reverse');
    if (!giaDetto) out.push('🔁 Il cliente è in <b>reverse charge ' + esc(c.natura_reverse_charge) + '</b>, la fattura ha l\'IVA: va bene per una vendita di soli materiali, non per un lavoro edile in subappalto.');
  }
  // 3. ritenuta del condominio
  if (ritenuta && c.condominio_ritenuta === false) {
    out.push('🏢 La fattura ha la <b>ritenuta del condominio</b>, ma nella scheda il cliente non è segnato condominio sostituto d\'imposta' +
      (bozza ? ': così l\'emissione viene rifiutata. Togli la spunta o correggi la scheda del cliente.' : '.'));
  } else if (!ritenuta && (bozza ? c.condominio_ritenuta === true : segn.indexOf('condominio_senza_ritenuta') >= 0 || (!x && c.condominio_ritenuta === true))) {
    out.push('🏢 Il cliente è un <b>condominio sostituto d\'imposta</b> e la fattura è senza ritenuta: va bene solo per una vendita di materiali' +
      (bozza ? '; per un appalto o una manutenzione rimetti la spunta in «Dati fiscali».' : '. Quanto arriva in banca non è sicuro: il condominio potrebbe trattenere la ritenuta.'));
  }
  // 4. cliente in procedura concorsuale
  if (c.in_procedura === true || segn.indexOf('cliente_in_procedura') >= 0) {
    out.push('⚖️ Cliente <b>in procedura concorsuale</b>: niente solleciti, senti il commercialista' + (bozza ? ' prima di emettere.' : '.'));
  }
  return out;
}

function disegnaAvvisoRegime() {
  const b = fatBozza;
  const box = boxAvvisoRegime();
  if (!box) return;
  if (!b || !RUOLI_AVVISO_REGIME.includes(ROLE) || !CF.attivo) { box.innerHTML = ''; return; }
  if (!b.regime) { box.innerHTML = ''; caricaDatiRegime(b); return; }
  const avvisi = avvisiRegimeFattura(b);
  b.regime.avvisi = avvisi.length;
  if (!avvisi.length) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="al2 w" style="margin-bottom:10px;font-size:13px;overflow-wrap:anywhere"><b>⚠️ Regime IVA da controllare</b>' +
    '<ul style="margin:6px 0 4px;padding-left:18px">' + avvisi.map(function(t) { return '<li style="margin-bottom:3px">' + t + '</li>'; }).join('') + '</ul>' +
    '<div style="font-size:11px;color:var(--m)">' + (b.modificabile
      ? 'È solo un avviso: puoi salvare ed emettere lo stesso (tranne la ritenuta a chi non è condominio, che non si salva). I dati del cliente si cambiano dalla scheda del cliente, Fatturazione.'
      : 'È solo un avviso. Se la fattura è sbagliata non si corregge: si annulla con la nota di credito (senti il titolare).') + '</div></div>';
}

const disegnaFatturaPrimaRegime = disegnaFattura;
disegnaFattura = function() {
  const r = disegnaFatturaPrimaRegime.apply(this, arguments);
  try { disegnaAvvisoRegime(); } catch (e) { console.warn('Avviso regime IVA:', e); }
  return r;
};

// spunte split payment e ritenuta della bozza: ridisegnano solo i totali
const aggiornaTotaliFatturaPrimaRegime = aggiornaTotaliFattura;
aggiornaTotaliFattura = function() {
  const r = aggiornaTotaliFatturaPrimaRegime.apply(this, arguments);
  try { if (fatBozza && fatBozza.regime && fatBozza.regime.pronto) disegnaAvvisoRegime(); } catch (e) { console.warn('Avviso regime IVA:', e); }
  return r;
};

// Emissione dalla bozza (js/44): una riga che ricorda gli avvisi della bozza.
const disegnaDatiEmissionePrimaRegime = disegnaDatiEmissione;
disegnaDatiEmissione = function() {
  const r = disegnaDatiEmissionePrimaRegime.apply(this, arguments);
  try {
    const e = emissione;
    const el = ge('mef-dati');
    const n = e && e.modo === 'bozza' && fatBozza && fatBozza.regime ? fatBozza.regime.avvisi || 0 : 0;
    if (!el || !n || !RUOLI_AVVISO_REGIME.includes(ROLE) || el.querySelector('.mef-regime')) return r;
    const d = document.createElement('div');
    d.className = 'mef-regime al2 w';
    d.style.cssText = 'margin-bottom:8px;font-size:12px';
    d.innerHTML = '⚠️ Regime IVA da controllare: ' + n + (n === 1 ? ' avviso' : ' avvisi') + ' nella bozza (split payment, inversione contabile, ritenuta o procedura). Non blocca l\'emissione.';
    el.insertBefore(d, el.firstChild);
  } catch (x) { console.warn('Avviso regime IVA (emissione):', x); }
  return r;
};
