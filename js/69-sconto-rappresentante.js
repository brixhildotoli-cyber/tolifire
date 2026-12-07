// =====================================================================
// js/69-sconto-rappresentante.js — Sconto del rappresentante sul
// preventivo (sql/258, decisioni di Erika del 10/11/2026).
//
// Quando il preventivo è in "I miei preventivi" (stato
// inviato_a_rappresentante, prima dell'esito del cliente) il rappresentante
// del cliente scrive una percentuale di sconto (con la virgola). Fino al 2%
// la motivazione è facoltativa, sopra il 2% obbligatoria: la leggono solo
// lui e il titolare (tabella preventivi_sconti, RLS). Il database ricalcola
// il totale (preventivi.totale_imponibile = scontato, totale_prima_sconto =
// somma delle voci): commessa, anticipo e fattura finale usano da soli
// l'importo scontato. Subito dopo il sito rifà il PDF per il cliente con
// lo sconto (dati_pdf_preventivo_cliente → generaPreventivoClientePDF di
// js/18 → <id>/cliente/ → registra_pdf_preventivo_cliente).
//
// Agganci: js/13 (segnaposto .sconto-rapp nelle schede di "I miei
// preventivi" + caricaScontiRappresentante), js/18 (segnaposto pvd-sconto
// nel riepilogo + caricaScontoPreventivoDettaglio; il PDF legge
// sconto_perc). Senza sql/258: nessun riquadro, nessun errore (una
// chiamata RPC 404).
// Futuro (NON fatto): F16.1 (margine 29%) e F16.42 (sconti degli agenti)
// ridefiniscono nel database controllo_sconto_preventivo: il messaggio di
// blocco arriva qui come errore della RPC e si mostra così com'è.
//
// sql/309 (richiesta di Erika del 03/12): sconto anche SULLE VOCI. Nella
// finestra, se il database ha sql/309 (sconto_per_voce_attivo), compare
// l'elenco delle voci (da dati_pdf_preventivo_cliente: descrizione,
// quantità, prezzo al cliente, niente costi) con una percentuale per voce;
// lo sconto su tutto il preventivo resta e si applica DOPO quelli delle
// voci (formula di js/18c, uguale al database). Motivazione obbligatoria se
// una percentuale (voce o totale) supera il 2%. RPC
// applica_sconto_preventivo_voci. Senza sql/309: tutto come prima.
// =====================================================================

let scontoRappresentanteAttivoCache = true; // riordino 17/11: SQL già in produzione, nessuna lettura di controllo
const SCONTI_PREVENTIVI = {};
const SOGLIA_MOTIVAZIONE_SCONTO = 2;
// sql/309: null = non ancora chiesto; false si ricorda solo se la funzione
// non c'è (PGRST202 / 42883), per gli altri errori si richiede la volta dopo.
let scontoPerVoceAttivoCache = null;

async function verificaScontoPerVoceDisponibile() {
  if (scontoPerVoceAttivoCache !== null) return scontoPerVoceAttivoCache;
  try {
    const { data, error } = await db.rpc('sconto_per_voce_attivo');
    if (error) {
      if (['PGRST202', '42883'].includes(String(error.code || ''))) scontoPerVoceAttivoCache = false;
      return false;
    }
    scontoPerVoceAttivoCache = data === true;
  } catch (e) {
    return false;
  }
  return scontoPerVoceAttivoCache;
}

async function verificaScontoRappresentanteDisponibile() {
  if (scontoRappresentanteAttivoCache !== null) return scontoRappresentanteAttivoCache;
  try {
    const { data, error } = await db.rpc('sconto_rappresentante_attivo');
    scontoRappresentanteAttivoCache = !error && data === true;
  } catch (e) {
    scontoRappresentanteAttivoCache = false;
  }
  return scontoRappresentanteAttivoCache;
}

// "2,5" / "2.5" / "2,5 %" → 2.5; vuoto → 0; non valido → NaN
function numeroScontoDaTesto(testo) {
  const t = String(testo ?? '').replace(/%/g, '').replace(/\s/g, '').replace(',', '.');
  if (t === '') return 0;
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(t)) return NaN;
  return Number(t);
}

function testoPercSconto(n) {
  return String(Number(n || 0)).replace('.', ',') + '%';
}

// euroSconto: ora euro() di js/01 (riordino del 17/11).

// Stessa regola del database: round(round(prima, 2) * (100 - sconto) / 100, 2)
// (importoScontatoPreventivo di js/18, in centesimi interi)
function totaleScontatoSito(base, sconto) {
  if (typeof importoScontatoPreventivo === 'function') return importoScontatoPreventivo(base, sconto);
  if (!(sconto > 0)) return Number(base || 0);
  return Math.round(Math.round(Number(base || 0) * 100) * (100 - sconto)) / 10000;
}

function dataOraSconto(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('it-IT', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

// Uno sconto è in corso (sul totale o, con sql/309, sulle voci): con uno
// sconto attivo totale_prima_sconto è la somma delle voci, senza è vuota.
function scontoInCorsoPreventivo(p) {
  return !!p && (Number(p.sconto_perc) > 0 || p.totale_prima_sconto != null);
}

function pdfSenzaSconto(p) {
  if (!p || !p.sconto_il || p.pdf_esterno_titolare_path) return false;
  return !p.preventivo_cliente_pdf_generato_il ||
    new Date(p.preventivo_cliente_pdf_generato_il) < new Date(p.sconto_il);
}

function basePreventivoSconto(p) {
  return scontoInCorsoPreventivo(p) && p.totale_prima_sconto != null
    ? Number(p.totale_prima_sconto) : Number(p.totale_imponibile || 0);
}

const COLONNE_SCONTO_PREVENTIVO =
  'id,numero,stato,totale_imponibile,iva_perc,sconto_perc,totale_prima_sconto,sconto_da,sconto_da_nome,sconto_il,' +
  'preventivo_cliente_pdf_generato_il,pdf_esterno_titolare_path,clienti(ragione_sociale)';

// sql/309: sconto_voci_importo solo se la colonna c'è (senza: 400 evitato)
async function colonneScontoPreventivo() {
  return COLONNE_SCONTO_PREVENTIVO + ((await verificaScontoPerVoceDisponibile()) ? ',sconto_voci_importo' : '');
}

// "🏷️ Sconto 1,5%" / "🏷️ Sconti: voci − 260,00 € e 2% sul totale"
function testoScontiPreventivo(p) {
  const sconto = Number(p.sconto_perc || 0);
  const voci = Number(p.sconto_voci_importo || 0);
  if (!(p.sconto_voci_importo != null)) return 'Sconto <b>' + esc(testoPercSconto(sconto)) + '</b>';
  return 'Sconti: <b>sulle voci − ' + esc(euro(voci)) + '</b>' +
    (sconto > 0 ? ', poi <b>' + esc(testoPercSconto(sconto)) + ' sul totale</b>' : '');
}

// ---------------------------------------------------------------------
// "I miei preventivi" (js/13): riquadro dello sconto in ogni scheda
// ---------------------------------------------------------------------
async function caricaScontiRappresentante(contenitore) {
  if (!contenitore || ROLE !== 'rappresentante') return;
  const posti = Array.from(contenitore.querySelectorAll('.sconto-rapp[data-preventivo]'));
  if (!posti.length) return;
  if (!(await verificaScontoRappresentanteDisponibile())) return;

  const ids = posti.map(function(el) { return el.dataset.preventivo; });
  const colonne = await colonneScontoPreventivo();
  const [prevRes, motRes] = await Promise.all([
    db.from('preventivi').select(colonne).in('id', ids),
    // RLS: il rappresentante legge solo le righe scritte da lui
    db.from('preventivi_sconti').select('preventivo_id,sconto_perc,motivazione,il').in('preventivo_id', ids)
      .order('il', { ascending: false })
  ]);
  if (prevRes.error) { console.warn('Sconti dei preventivi:', prevRes.error.message); return; }

  const ultimaMotivazione = {};
  (motRes.data || []).forEach(function(r) {
    if (!(r.preventivo_id in ultimaMotivazione)) ultimaMotivazione[r.preventivo_id] = r;
  });

  (prevRes.data || []).forEach(function(p) {
    p.ultima_riga_mia = ultimaMotivazione[p.id] || null;
    SCONTI_PREVENTIVI[p.id] = p;
    const el = posti.find(function(x) { return x.dataset.preventivo === p.id; });
    if (el) el.innerHTML = htmlScontoRappresentante(p);
  });
  // F16.42 (js/143, sql/120): stato degli sconti chiesti al titolare
  if (typeof aggiungiRichiesteScontoVenditore === 'function') await aggiungiRichiesteScontoVenditore(posti);
}

function htmlScontoRappresentante(p) {
  const sconto = Number(p.sconto_perc || 0);
  const iva = Number(p.iva_perc ?? 22);
  const base = basePreventivoSconto(p);
  const totale = Number(p.totale_imponibile || 0);
  const conIva = Math.round(totale * (100 + iva)) / 100;
  const mia = p.ultima_riga_mia;

  let righe;
  const inCorso = scontoInCorsoPreventivo(p);
  // la motivazione è quella dell'ultimo cambio (anche dei soli sconti delle voci)
  const miaAttuale = mia && mia.motivazione && (p.sconto_il && mia.il
    ? Math.abs(new Date(mia.il) - new Date(p.sconto_il)) < 1000
    : Number(mia.sconto_perc) === sconto);
  if (inCorso) {
    righe = `
      <div style="font-size:13px">
        🏷️ ${testoScontiPreventivo(p)}:
        ${esc(euro(base))} → <b>${esc(euro(totale))}</b> + IVA
        <span style="color:var(--m)">(${esc(euro(conIva))} IVA inclusa)</span>
      </div>
      ${miaAttuale ? `
        <div style="font-size:12px;color:var(--m);margin-top:4px">
          La tua motivazione (la vedete solo tu e il titolare): ${esc(mia.motivazione)}
        </div>` : ''}`;
  } else {
    righe = `
      <div style="font-size:13px">
        Totale: <b>${esc(euro(totale))}</b> + IVA
        <span style="color:var(--m)">(${esc(euro(conIva))} IVA inclusa)</span>
      </div>`;
  }

  // sql/258 (secondo controllo): tolto lo sconto il PDF lo rifà Acquisti.
  const avvisoPdf = !pdfSenzaSconto(p) ? '' : inCorso ? `
    <div class="al2 w" style="margin-top:8px">
      ⚠️ Il PDF non ha ancora lo sconto: rifallo prima di mandarlo al cliente.
      <div style="margin-top:6px"><button class="btn sm p" onclick="rifaiPdfScontoPreventivo('${p.id}')">📄 Rifai il PDF</button></div>
    </div>` : `
    <div class="al2 w" style="margin-top:8px">
      ⚠️ Hai tolto lo sconto: il PDF ha ancora lo sconto. Non mandarlo al cliente: chiedi ad Acquisti di rifarlo (❓ Fai una domanda).
    </div>`;

  const bottone = p.pdf_esterno_titolare_path
    ? '<div style="font-size:12px;color:var(--m);margin-top:6px">Il PDF l\'ha caricato il titolare: per uno sconto chiedi a lui.</div>'
    : `<button class="btn sm" style="margin-top:8px" onclick="apriScontoRappresentante('${p.id}')">
         ${inCorso ? '✏️ Cambia lo sconto' : '🏷️ Applica uno sconto'}
       </button>`;

  return `
    <div style="margin-top:12px;padding-top:10px;border-top:0.5px solid rgba(0,0,0,.08)">
      ${righe}
      ${avvisoPdf}
      ${bottone}
    </div>`;
}

// ---------------------------------------------------------------------
// Finestra dello sconto (rappresentante e titolare)
// ---------------------------------------------------------------------
async function apriScontoRappresentante(preventivoId) {
  if (!(await verificaScontoRappresentanteDisponibile())) {
    toast('Lo sconto del rappresentante non è ancora attivo', 'err');
    return;
  }
  const conVoci = await verificaScontoPerVoceDisponibile();
  const { data: p, error } = await db.from('preventivi').select(await colonneScontoPreventivo()).eq('id', preventivoId).maybeSingle();
  if (error || !p) { toast('Preventivo non disponibile: ' + (error?.message || ''), 'err'); return; }
  if (p.stato !== 'inviato_a_rappresentante') {
    toast('Lo sconto si mette solo prima dell\'esito del cliente, con il preventivo inviato al rappresentante', 'err');
    return;
  }
  const precedente = SCONTI_PREVENTIVI[p.id];
  p.ultima_riga_mia = precedente ? precedente.ultima_riga_mia : null;
  if (!p.ultima_riga_mia) {
    const { data: righe } = await db.from('preventivi_sconti').select('sconto_perc,motivazione,il,da_id')
      .eq('preventivo_id', p.id).order('il', { ascending: false }).limit(1);
    p.ultima_riga_mia = righe && righe[0] && righe[0].da_id === ME?.id ? righe[0] : null;
  }
  // sql/309: voci con il prezzo al cliente (il rappresentante non legge
  // preventivi_voci: le dà dati_pdf_preventivo_cliente, senza costi)
  p.voci_sconto = null;
  if (conVoci) {
    const letto = await db.rpc('dati_pdf_preventivo_cliente', { p_preventivo: p.id });
    if (letto.error) { toast('Voci non disponibili: ' + letto.error.message, 'err'); return; }
    p.voci_sconto = (letto.data?.voci || []).filter(function(v) { return v && v.id; });
  }
  SCONTI_PREVENTIVI[p.id] = p;

  const sconto = Number(p.sconto_perc || 0);
  ge('scr-preventivo-id').value = p.id;
  ge('scr-sottotitolo').textContent = 'Preventivo n. ' + (p.numero ?? '—') + ' · ' + (p.clienti?.ragione_sociale || 'Cliente');
  ge('scr-base').textContent = euro(basePreventivoSconto(p)) + ' + IVA ' + Number(p.iva_perc ?? 22) + '%';
  ge('scr-perc').value = sconto > 0 ? String(sconto).replace('.', ',') : '';
  const mia = p.ultima_riga_mia;
  ge('scr-motivo').value = mia && mia.motivazione && (p.sconto_il && mia.il
    ? Math.abs(new Date(mia.il) - new Date(p.sconto_il)) < 1000
    : Number(mia.sconto_perc) === sconto) ? mia.motivazione : '';
  ge('scr-togli').style.display = scontoInCorsoPreventivo(p) ? '' : 'none';
  ge('scr-titolare-pdf').style.display = p.pdf_esterno_titolare_path ? '' : 'none';
  disegnaVociScontoRappresentante(p);
  aggiornaAnteprimaScontoRappresentante();
  openM('m-sconto-rappresentante');
  setTimeout(function() { try { ge(p.voci_sconto && p.voci_sconto.length ? 'scr-voce-0' : 'scr-perc').focus(); } catch (e) {} }, 50);
}

// sql/309: elenco delle voci nella finestra (si crea qui, sopra lo sconto sul
// totale: index.html non cambia). Senza sql/309 l'elenco resta nascosto e
// l'etichetta del campo è quella di prima.
function disegnaVociScontoRappresentante(p) {
  const campo = ge('scr-perc');
  const blocco = campo ? campo.closest('.f') : null;
  if (!blocco) return;
  const etichetta = blocco.querySelector('label');
  if (etichetta && !etichetta.dataset.originale) etichetta.dataset.originale = etichetta.textContent;
  let box = ge('scr-voci');
  if (!box) {
    box = document.createElement('div');
    box.id = 'scr-voci';
    blocco.parentNode.insertBefore(box, blocco);
  }
  const voci = p.voci_sconto;
  if (!voci) {
    box.innerHTML = '';
    box.style.display = 'none';
    if (etichetta) etichetta.textContent = etichetta.dataset.originale;
    campo.placeholder = 'es. 1,5';
    return;
  }
  box.style.display = '';
  if (etichetta) etichetta.textContent = '2. Sconto su tutto il preventivo in % (dopo quelli sulle voci; vuoto = nessuno)';
  campo.placeholder = 'es. 1,5 (facoltativo)';
  box.innerHTML = `
    <div style="font-size:13px;font-weight:600;margin-bottom:4px">1. Sconto sulle singole voci in % (vuoto = nessuno)</div>
    <div style="font-size:12px;color:var(--m);margin-bottom:6px">Prima si scontano le voci, poi il totale. Il prezzo è quello al cliente, IVA esclusa.</div>
    ${voci.map(function(v, i) {
      const s = Number(v.sconto_perc || 0);
      const importo = importoVoceCentesimi(v) / 100;
      return `
        <div class="scr-voce" style="padding:6px 0;border-bottom:0.5px solid rgba(0,0,0,.08)">
          <div style="font-size:13px;overflow-wrap:anywhere">${esc(v.descrizione || '—')}</div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px;color:var(--m);margin-top:3px">
            <span>${esc(String(Number(v.quantita || 0)).replace('.', ','))} ${esc(v.unita_misura || 'pz')} × ${esc(euro(v.prezzo_unitario))} = ${esc(euro(importo))}</span>
            <label style="display:flex;align-items:center;gap:4px;margin:0">Sconto %
              <input type="text" inputmode="decimal" autocomplete="off" id="scr-voce-${i}" class="scr-voce-perc"
                data-voce="${esc(v.id)}" value="${s > 0 ? esc(String(s).replace('.', ',')) : ''}" placeholder="0"
                style="width:72px" oninput="aggiornaAnteprimaScontoRappresentante()">
            </label>
            <span id="scr-voce-dopo-${i}"></span>
          </div>
        </div>`;
    }).join('')}
    <div style="height:10px"></div>`;
}

// sql/309: percentuali delle voci scritte nella finestra
function scontiVociFinestraRappresentante(p) {
  return (p.voci_sconto || []).map(function(v, i) {
    const el = ge('scr-voce-' + i);
    return { voce: v, sconto: numeroScontoDaTesto(el ? el.value : 0) };
  });
}

function aggiornaAnteprimaScontoRappresentante() {
  const p = SCONTI_PREVENTIVI[ge('scr-preventivo-id').value];
  if (!p) return;
  const box = ge('scr-anteprima');
  const s = numeroScontoDaTesto(ge('scr-perc').value);
  const motivo = String(ge('scr-motivo').value || '').trim();
  const base = basePreventivoSconto(p);
  const iva = Number(p.iva_perc ?? 22);
  const vociFin = p.voci_sconto ? scontiVociFinestraRappresentante(p) : [];
  const maxVoci = vociFin.reduce(function(m, x) { return Number.isNaN(x.sconto) ? m : Math.max(m, x.sconto); }, 0);
  const serveMotivo = s > SOGLIA_MOTIVAZIONE_SCONTO || maxVoci > SOGLIA_MOTIVAZIONE_SCONTO;

  ge('scr-motivo-etichetta').textContent = serveMotivo
    ? 'Motivazione dello sconto * (sopra il 2% è obbligatoria)'
    : 'Motivazione dello sconto (facoltativa fino al 2%)';

  // prezzo scontato di ogni voce accanto al campo
  vociFin.forEach(function(x, i) {
    const el = ge('scr-voce-dopo-' + i);
    if (!el) return;
    if (Number.isNaN(x.sconto) || x.sconto >= 100) { el.innerHTML = '<span style="color:var(--r)">numero non valido</span>'; return; }
    if (!(x.sconto > 0)) { el.textContent = ''; return; }
    const voce = Object.assign({}, x.voce, { sconto_perc: x.sconto });
    el.innerHTML = '→ <b>' + esc(euro(importoVoceCentesimi(voce) / 100 - scontoVoceEuro(voce))) + '</b>';
  });

  let ok = true;
  const vocNonValida = vociFin.some(function(x) { return Number.isNaN(x.sconto) || x.sconto >= 100; });
  if (Number.isNaN(s) || vocNonValida) {
    box.className = 'al2 e';
    box.innerHTML = 'Scrivi la percentuale come numero da 0 a meno di 100, con al massimo due decimali (es. 2,5).';
    ok = false;
  } else if (!(s > 0) && !(maxVoci > 0)) {
    box.className = 'al2 i';
    box.innerHTML = p.voci_sconto
      ? 'Scrivi lo sconto di una voce o di tutto il preventivo (es. 1,5).'
      : 'Scrivi la percentuale di sconto (es. 1,5).';
    ok = false;
  } else if (s >= 100) {
    box.className = 'al2 e';
    box.innerHTML = 'Lo sconto deve essere meno di 100%.';
    ok = false;
  } else if (!(maxVoci > 0)) {
    const dopo = totaleScontatoSito(base, s);
    const conIva = Math.round(dopo * (100 + iva)) / 100;
    box.className = 'al2 ok';
    box.innerHTML = `Sconto <b>${esc(testoPercSconto(s))}</b>: − ${esc(euro(base - dopo))}<br>` +
      `Totale scontato: <b>${esc(euro(dopo))}</b> + IVA (${esc(euro(conIva))} IVA inclusa)`;
    if (serveMotivo && motivo.length < 3) ok = false;
  } else {
    const vociCalc = vociFin.map(function(x) { return Object.assign({}, x.voce, { sconto_perc: x.sconto }); });
    const scontiVoci = scontiVociPreventivoEuro(vociCalc);
    const dopoVoci = Math.round((base - scontiVoci) * 100) / 100;
    const dopo = importoScontatoPreventivo(dopoVoci, s);
    const conIva = Math.round(dopo * (100 + iva)) / 100;
    box.className = 'al2 ok';
    box.innerHTML = `1. Sconti sulle voci: − ${esc(euro(scontiVoci))} (voci scontate ${esc(euro(dopoVoci))})<br>` +
      (s > 0 ? `2. Sconto <b>${esc(testoPercSconto(s))}</b> sul totale: − ${esc(euro(dopoVoci - dopo))}<br>` : '') +
      `Totale scontato: <b>${esc(euro(dopo))}</b> + IVA (${esc(euro(conIva))} IVA inclusa)`;
    if (serveMotivo && motivo.length < 3) ok = false;
  }
  ge('scr-salva').disabled = !ok || motivo.length > 1000;
}

async function salvaScontoRappresentante(togli) {
  const id = ge('scr-preventivo-id').value;
  const p = SCONTI_PREVENTIVI[id];
  if (!id || !p) return;
  const s = togli ? 0 : numeroScontoDaTesto(ge('scr-perc').value);
  const motivo = String(ge('scr-motivo').value || '').trim();
  // sql/309: con l'elenco delle voci si mandano tutte (togli = tutte a 0)
  const vociFin = p.voci_sconto ? scontiVociFinestraRappresentante(p) : null;
  const maxVoci = vociFin ? vociFin.reduce(function(m, x) { return Math.max(m, togli ? 0 : x.sconto); }, 0) : 0;
  if (!togli && (Number.isNaN(s) || Number.isNaN(maxVoci) || !(s >= 0 && s < 100) || !(maxVoci < 100) || !(s > 0 || maxVoci > 0))) {
    toast('Percentuale non valida', 'err');
    return;
  }
  if (!togli && (s > SOGLIA_MOTIVAZIONE_SCONTO || maxVoci > SOGLIA_MOTIVAZIONE_SCONTO) && motivo.length < 3) {
    toast('Sopra il 2% serve la motivazione', 'err');
    return;
  }
  if (togli && !confirm('Togliere lo sconto' + (vociFin ? ' (anche quello delle voci)' : '') + '? Il preventivo torna a ' +
      euro(basePreventivoSconto(p)) + ' + IVA e il PDF va rifatto' + (ROLE === 'titolare' ? '.' : ' da Acquisti.'))) return;

  ['scr-salva', 'scr-togli'].forEach(function(x) { if (ge(x)) ge(x).disabled = true; });
  try {
    const { data, error } = vociFin
      ? await db.rpc('applica_sconto_preventivo_voci', {
          p_preventivo: id, p_sconto: s,
          p_sconti_voci: vociFin.map(function(x) { return { id: x.voce.id, sconto: togli ? 0 : x.sconto }; }),
          p_motivazione: motivo || null
        })
      : await db.rpc('applica_sconto_preventivo', {
          p_preventivo: id, p_sconto: s, p_motivazione: motivo || null
        });
    if (error) {
      toast('Sconto non salvato: ' + error.message, 'err');
      // F16.42 (js/143, sql/120): sconto sotto il minimo → richiesta al titolare
      if (!togli && typeof offriRichiestaScontoVenditore === 'function') await offriRichiestaScontoVenditore(id, s, vociFin, motivo, error);
      return;
    }
    closeM('m-sconto-rappresentante');
    const attivo = s > 0 || maxVoci > 0;
    toast(attivo
      ? (maxVoci > 0 ? 'Sconti salvati' : 'Sconto ' + testoPercSconto(s) + ' salvato') + ': totale ' + euro(data?.totale_imponibile) + ' + IVA. Rifaccio il PDF...'
      : 'Sconto tolto.', 'ok');
    if (p.pdf_esterno_titolare_path) toast('Il PDF l\'hai caricato tu: ricaricalo con il nuovo totale', 'err');
    else if (attivo || ROLE === 'titolare') await rifaiPdfScontoPreventivo(id, true);
    else toast('Sconto tolto: il PDF per il cliente lo rifà Acquisti. Non mandare quello di prima.', 'err');
    await aggiornaDopoScontoPreventivo(id);
  } finally {
    ['scr-salva', 'scr-togli'].forEach(function(x) { if (ge(x)) ge(x).disabled = false; });
  }
}

// PDF per il cliente rifatto con lo sconto (stesso modello di js/18)
async function rifaiPdfScontoPreventivo(preventivoId, senzaAggiornare) {
  if (typeof generaPreventivoClientePDF !== 'function') { toast('Funzione del PDF non disponibile', 'err'); return false; }
  const letto = await db.rpc('dati_pdf_preventivo_cliente', { p_preventivo: preventivoId });
  if (letto.error || !letto.data?.preventivo) {
    toast('PDF non rifatto: ' + (letto.error?.message || 'dati non disponibili'), 'err');
    return false;
  }
  const pdf = await generaPreventivoClientePDF({ preventivo: letto.data.preventivo, voci: letto.data.voci || [] });
  if (!pdf || !pdf.blob) { toast('PDF non creato: riprova con "📄 Rifai il PDF"', 'err'); return false; }

  // Nome del file legato allo sconto attuale (sql/258: il database accetta
  // solo "<prefisso dello sconto>....pdf" caricato dopo lo sconto).
  const prefisso = letto.data.preventivo.prefisso_pdf;
  if (!prefisso) { toast('PDF non rifatto: il preventivo non ha uno sconto', 'err'); return false; }
  const nomeFile = prefisso + Date.now() + '.pdf';
  const percorso = preventivoId + '/cliente/' + nomeFile;
  const up = await db.storage.from('preventivi-documenti').upload(percorso, pdf.blob, { contentType: 'application/pdf', upsert: false });
  if (up.error) { toast('PDF creato ma non salvato: ' + up.error.message, 'err'); return false; }

  const reg = await db.rpc('registra_pdf_preventivo_cliente', {
    p_preventivo: preventivoId, p_path: percorso, p_nome: nomeFile
  });
  if (reg.error) { toast('PDF salvato, ma non collegato al preventivo: ' + reg.error.message, 'err'); return false; }

  toast('PDF per il cliente rifatto con il totale giusto: è quello di "📄 Apri / scarica PDF"', 'ok');
  if (!senzaAggiornare) await aggiornaDopoScontoPreventivo(preventivoId);
  return true;
}

async function aggiornaDopoScontoPreventivo(preventivoId) {
  try {
    if (ge('pg-preventivi-rapp')?.classList.contains('on') && typeof loadPreventiviRappresentante === 'function') {
      await loadPreventiviRappresentante();
    }
    if (ge('pg-preventivo-detail')?.classList.contains('on') && typeof openPreventivoDetail === 'function' &&
        typeof currentPreventivoId !== 'undefined' && currentPreventivoId === preventivoId) {
      await openPreventivoDetail(preventivoId);
    }
  } catch (e) {
    console.warn('Aggiornamento dopo lo sconto:', e);
  }
}

// ---------------------------------------------------------------------
// Scheda del preventivo (js/18): chi la vede legge lo sconto; la
// motivazione solo il titolare (RLS).
// ---------------------------------------------------------------------
async function caricaScontoPreventivoDettaglio(preventivo, contenitoreId) {
  const box = ge(contenitoreId);
  if (!box || !preventivo) return;
  box.innerHTML = '';
  if (!(await verificaScontoRappresentanteDisponibile())) return;
  if (!('sconto_il' in preventivo)) return;

  const inCorso = scontoInCorsoPreventivo(preventivo);
  const puoCambiare = ROLE === 'titolare' && preventivo.stato === 'inviato_a_rappresentante';
  if (!inCorso && !preventivo.sconto_il && !puoCambiare) return;

  // sql/309: voci scontate (Acquisti e titolare leggono le voci; la
  // percentuale non è riservata, la motivazione sì)
  let vociScontate = '';
  if (preventivo.sconto_voci_importo != null && ['commerciale', 'titolare'].includes(ROLE)) {
    const { data: voci } = await db.from('preventivi_voci').select('descrizione,quantita,prezzo_unitario,sconto_perc,sconto_acquisti_perc')
      .eq('preventivo_id', preventivo.id).gt('sconto_perc', 0).order('ordinamento').order('creato_il');
    if (voci && voci.length) {
      vociScontate = `<div style="font-size:12px;margin-top:6px">Voci scontate:
        ${voci.map(function(v) {
          return '<div>· ' + esc(v.descrizione || '—') + ': <b>−' + esc(testoPercSconto(v.sconto_perc)) + '</b> (− ' + esc(euro(scontoVoceEuro(v))) + ')</div>';
        }).join('')}</div>`;
    }
  }

  let motivazioni = '';
  if (ROLE === 'titolare' && preventivo.sconto_il) {
    const { data: righe } = await db.from('preventivi_sconti')
      .select('sconto_perc,sconto_prima,totale_prima_sconto,totale_scontato,motivazione,da_nome,da_ruolo,il' +
        (preventivo.sconto_voci_importo !== undefined ? ',sconti_voci' : ''))
      .eq('preventivo_id', preventivo.id).order('il', { ascending: false });
    if (righe && righe.length) {
      const ultima = righe[0];
      motivazioni = `
        <div style="font-size:12px;margin-top:8px">
          <b>Motivazione</b> <span style="color:var(--m)">(la vedete solo tu e il rappresentante che l'ha scritta)</span>:
          ${ultima.motivazione ? esc(ultima.motivazione) : '<i>nessuna (fino al 2% è facoltativa)</i>'}
        </div>
        ${righe.length > 1 ? `
          <details style="margin-top:6px;font-size:12px">
            <summary>▸ Tutti i cambi dello sconto (${righe.length})</summary>
            ${righe.map(function(r) {
              return `<div style="padding:4px 0;border-bottom:0.5px solid rgba(0,0,0,.05)">
                ${esc(dataOraSconto(r.il))} · ${esc(r.da_nome || '—')}${r.da_ruolo ? ' (' + esc(r.da_ruolo) + ')' : ''}:
                ${esc(testoPercSconto(r.sconto_prima))} → <b>${esc(testoPercSconto(r.sconto_perc))}</b>${Array.isArray(r.sconti_voci) && r.sconti_voci.length
                  ? ' sul totale; voci: ' + r.sconti_voci.map(function(x) {
                      return esc(x.descrizione || '—') + ' ' + esc(testoPercSconto(x.sconto_prima)) + ' → ' + esc(testoPercSconto(x.sconto_perc));
                    }).join('; ') : ''},
                ${esc(euro(r.totale_prima_sconto))} → ${esc(euro(r.totale_scontato))}
                ${r.motivazione ? '<br><span style="color:var(--m)">' + esc(r.motivazione) + '</span>' : ''}
              </div>`;
            }).join('')}
          </details>` : ''}`;
    }
  } else if (inCorso) {
    motivazioni = '<div style="font-size:12px;color:var(--m);margin-top:6px">La motivazione dello sconto la leggono solo il titolare e il rappresentante.</div>';
  }

  const chi = preventivo.sconto_il
    ? (preventivo.sconto_da_nome || 'Rappresentante') + ' il ' + dataOraSconto(preventivo.sconto_il)
    : '';
  const testo = inCorso
    ? `${testoScontiPreventivo(preventivo)}: totale delle voci ${esc(euro(preventivo.totale_prima_sconto))}
       → imponibile <b>${esc(euro(preventivo.totale_imponibile))}</b>
       (− ${esc(euro(Number(preventivo.totale_prima_sconto || 0) - Number(preventivo.totale_imponibile || 0)))})`
    : (preventivo.sconto_il ? 'Sconto tolto: il totale è quello delle voci.' : 'Nessuno sconto.');

  const avvisoVoci = inCorso && ['commerciale', 'titolare'].includes(ROLE) ? `
    <div style="font-size:12px;color:var(--m);margin-top:6px">
      Il totale del preventivo è già scontato (commessa, anticipo e fattura finale usano questo).
      Se cambi le voci lo sconto si rimette sul nuovo totale${preventivo.sconto_voci_importo != null ? ' (prima quelli delle voci, poi quello sul totale)' : ''};
      il PDF per il cliente mostra sconto e totale scontato.
    </div>` : '';

  const pdfVecchio = pdfSenzaSconto(preventivo) && preventivo.stato === 'inviato_a_rappresentante' ? `
    <div class="al2 w" style="margin-top:8px">⚠️ Il PDF per il cliente è di prima dell'ultimo cambio dello sconto: va rifatto.
      ${ROLE === 'titolare' ? `<button class="btn sm p" style="margin-left:6px" onclick="rifaiPdfScontoPreventivo('${preventivo.id}')">📄 Rifai il PDF</button>` : ''}
    </div>` : '';

  box.innerHTML = `
    <div class="card" style="margin-top:16px;border-left:4px solid #d97706">
      <div style="font-size:14px;font-weight:700">🏷️ Sconto del rappresentante</div>
      <div style="font-size:13px;margin-top:6px">${testo}</div>
      ${vociScontate}
      ${chi ? `<div style="font-size:12px;color:var(--m);margin-top:4px">Ultimo cambio: ${esc(chi)}</div>` : ''}
      ${motivazioni}
      ${avvisoVoci}
      ${pdfVecchio}
      ${puoCambiare ? `<button class="btn sm" style="margin-top:10px" onclick="apriScontoRappresentante('${preventivo.id}')">
        ${inCorso ? '✏️ Cambia lo sconto' : '🏷️ Applica uno sconto'}</button>` : ''}
    </div>`;
}
