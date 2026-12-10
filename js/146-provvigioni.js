// =====================================================================
// js/146-provvigioni.js — F16.45: calcolo delle provvigioni (piano del
// titolare; decisioni di Toli E10 ed E12; vincoli di Erika del 10/12/2026;
// database: sql/123-calcolo-provvigioni). Caricare dopo js/145 e prima di
// js/19. Nel piano era "js/61-provvigioni.js": il numero 61 era già usato.
//
// Regola di Toli: la provvigione matura nel mese dell'incasso dal cliente
// (calcolo mensile) e si paga a 30 giorni dalla data della fattura
// dell'agente; 5% su straordinari e forniture, 10% sui contratti di
// manutenzione ordinaria, uguale per venditore interno ed esterni; il
// diritto di uscita non paga provvigione. Il calcolo lo fa il database a ogni
// incasso registrato (anche dall'esito RIBA) e lo storna se l'incasso viene
// annullato: qui si MOSTRA soltanto. Nessun pagamento automatico.
// 1. Titolare, pagina Fatture: riquadro «🤝 Provvigioni dei venditori»
//    (prospetto del mese per venditore: maturato, stornato, netto, righe;
//    «🧾 Fattura dell'agente» → da pagare entro data + 30 giorni con il
//    promemoria; «✅ Segna pagata»). Finestre m-prov-agente (pva-),
//    m-prov-pagata (pvp-).
// 2. Titolare, fattura emessa (js/44, box mfat-emessa): «🤝 Provvigione del
//    venditore» riga per riga e «📉 Passa a perdita» (storno, con il motivo).
// 3. Rappresentante, dashboard (js/13): sezione «💶 Le mie provvigioni»
//    (mese in corso e mesi passati, righe con imponibile della riga, aliquota
//    e importo, niente costi; promemoria della fattura da mandare al
//    titolare).
// Ruoli: titolare e rappresentante; tutti gli altri non vedono niente (il
// database rifiuta con 42501). Senza sql/123 (regola
// provvigioni_pagamento_giorni assente): nessun riquadro, nessuna sezione,
// nessuna richiesta in più.
// =====================================================================

var PROVV = { prospetto: null, mese: null, letto: 0, inCorso: null, rap: null, rapMese: null, fattura: null, agente: null, pagata: null };

// sql/123 eseguito? Dalla regola provvigioni_pagamento_giorni (regole lette al login)
function provvigioniPronte() {
  return !!(typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe.provvigioni_pagamento_giorni);
}
function euroPV(n) {
  return n === null || n === undefined || n === '' ? '—' : euro(n);
}
function percPV(n) {
  return n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('it-IT', { maximumFractionDigits: 2 }) + '%';
}
function dataPV(iso) {
  return iso ? fd(String(iso).slice(0, 10)) : '—';
}
const NOMI_MESI_PV = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
function mesePV(iso) {
  if (!iso) return '—';
  const p = String(iso).slice(0, 7).split('-');
  return NOMI_MESI_PV[Number(p[1]) - 1] + ' ' + p[0];
}
function primoDelMesePV(iso) {
  return String(iso || dataLocaleISO()).slice(0, 7) + '-01';
}
function mesePrecedentePV(iso) {
  const p = primoDelMesePV(iso).split('-').map(Number);
  const a = p[1] === 1 ? p[0] - 1 : p[0];
  const m = p[1] === 1 ? 12 : p[1] - 1;
  return a + '-' + String(m).padStart(2, '0') + '-01';
}
const TIPI_PROVV = {
  manutenzione: 'manutenzione',
  fornitura: 'straordinario / fornitura',
  preventivo: 'preventivo (media delle voci)',
  diritto_uscita: 'diritto di uscita: niente provvigione',
  non_provvigionabile: 'non provvigionabile',
  esclusa: 'esclusa (fuori IVA)',
  zero: 'importo zero',
  nessun_venditore: 'nessun venditore'
};

// Mesi da scegliere: quelli con provvigioni (dal database) più il mese in corso
function opzioniMesiPV(d, scelto, senzaImporti) {
  const mesi = [primoDelMesePV()];
  ((d && d.mesi) || []).forEach(function(m) { if (m && m.mese && mesi.indexOf(m.mese) === -1) mesi.push(m.mese); });
  if (scelto && mesi.indexOf(scelto) === -1) mesi.push(scelto);
  mesi.sort().reverse();
  return mesi.map(function(m) {
    const t = ((d && d.mesi) || []).find(function(x) { return x.mese === m; });
    return '<option value="' + esc(m) + '"' + (m === scelto ? ' selected' : '') + '>' + esc(mesePV(m)) +
      (t && !senzaImporti ? ' · ' + esc(euroPV(t.netto)) : '') + '</option>';
  }).join('');
}

function htmlRigaProvvigione(r, conCliente) {
  const storno = r.tipo === 'storno';
  return '<div class="pv-riga" style="border-top:0.5px solid var(--bo);padding:6px 0;font-size:12px;overflow-wrap:anywhere">' +
    '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
      '<span>' + (conCliente && r.cliente ? '<b>' + esc(r.cliente) + '</b> · ' : '') + 'fattura n. ' + esc(r.fattura_numero || '—') + ' del ' + esc(dataPV(r.fattura_data)) + '</span>' +
      '<b style="color:' + (storno ? 'var(--r)' : 'inherit') + '">' + esc(euroPV(r.importo)) + '</b>' +
    '</div>' +
    '<div style="color:var(--m)">' + esc(r.descrizione || '') + ' · ' + esc(TIPI_PROVV[r.tipo_provvigione] || r.tipo_provvigione || '') +
      ' · ' + esc(percPV(r.aliquota)) + ' di ' + esc(euroPV(r.imponibile_riga)) +
      (r.quota_incassata !== null && r.quota_incassata !== undefined && Number(r.quota_incassata) < 1 ? ' · incassato il ' + esc(percPV(Number(r.quota_incassata) * 100)) + ' della fattura' : '') +
      (r.scalata !== null && r.scalata !== undefined ? ' · scalata per lo sconto approvato' : '') + '</div>' +
    '<div style="color:var(--m)">' + (storno
      ? '<span style="color:var(--r)">Storno del ' + esc(dataPV(r.maturata_il)) + (r.origine_storno === 'perdita' ? ' (fattura passata a perdita)' : ' (incasso annullato)') + '</span>' + (r.motivo ? ': ' + esc(r.motivo) : '')
      : 'Maturata con l\'incasso del ' + esc(dataPV(r.maturata_il)) + (r.stornata_il ? ' · <span style="color:var(--r)">stornata il ' + esc(dataPV(r.stornata_il)) + '</span>' : '')) + '</div>' +
  '</div>';
}

// ── Finestre ─────────────────────────────────────────────────────────
function preparaFinestreProvvigioni() {
  if (ge('m-prov-agente')) return;
  document.body.insertAdjacentHTML('beforeend',
    '<div class="mbg" id="m-prov-agente"><div class="modal" style="max-width:460px">' +
      '<button class="x" onclick="closeM(\'m-prov-agente\')">×</button>' +
      '<h3>🧾 Fattura dell\'agente</h3>' +
      '<div id="pva-testo" class="al2 i" style="margin-bottom:10px;font-size:12px"></div>' +
      '<div class="fr"><div class="f"><label for="pva-numero">Numero della fattura *</label><input type="text" id="pva-numero" maxlength="50" placeholder="es. 12/2026"></div>' +
      '<div class="f"><label for="pva-data">Data della fattura *</label><input type="date" id="pva-data" oninput="aggiornaScadenzaAgente()"></div></div>' +
      '<div class="f"><label for="pva-importo">Importo della provvigione in fattura (€) *</label><input type="number" id="pva-importo" min="0.01" step="0.01" inputmode="decimal"></div>' +
      '<div id="pva-entro" style="font-size:12px;margin:-4px 0 8px"></div>' +
      '<div class="f"><label for="pva-note">Nota</label><textarea id="pva-note" rows="2" maxlength="500"></textarea></div>' +
      '<div class="ma"><button class="btn" onclick="closeM(\'m-prov-agente\')">Annulla</button><button class="btn p" id="pva-salva" onclick="salvaFatturaAgente()">💾 Salva</button></div>' +
    '</div></div>' +
    '<div class="mbg" id="m-prov-pagata"><div class="modal" style="max-width:420px">' +
      '<button class="x" onclick="closeM(\'m-prov-pagata\')">×</button>' +
      '<h3>✅ Provvigioni pagate</h3>' +
      '<div id="pvp-testo" class="al2 i" style="margin-bottom:10px;font-size:12px"></div>' +
      '<div class="f"><label for="pvp-data">Pagata il *</label><input type="date" id="pvp-data"></div>' +
      '<div class="f"><label for="pvp-nota">Nota</label><input type="text" id="pvp-nota" maxlength="500" placeholder="es. bonifico del 10/01"></div>' +
      '<div class="ma"><button class="btn" onclick="closeM(\'m-prov-pagata\')">Annulla</button><button class="btn p" id="pvp-salva" onclick="salvaProvvigioniPagate()">✅ Segna pagata</button></div>' +
    '</div></div>');
  ['m-prov-agente', 'm-prov-pagata'].forEach(function(id) {
    const m = ge(id);
    m.addEventListener('click', function(e) { if (e.target === m) m.classList.remove('on'); });
  });
}

// ── 1. Titolare: prospetto nella pagina Fatture ─────────────────────────
async function leggiProspettoProvvigioni(mese) {
  const { data, error } = await db.rpc('provvigioni_prospetto', { p_mese: mese || null });
  if (error) { console.warn('Provvigioni:', error.message); return { errore: error }; }
  return { dati: data || null };
}

async function caricaProvvigioniFatture(forza) {
  if (ROLE !== 'titolare' || !provvigioniPronte()) return;
  const pf = ge('pg-fatture');
  if (!pf) return;
  let box = ge('fat-provvigioni-box');
  if (!box) {
    box = document.createElement('div');
    box.id = 'fat-provvigioni-box';
    box.className = 'card';
    box.style.marginBottom = '14px';
    const prima = ge('fat-scadenze-box') || ge('fat-body');
    if (prima && prima.parentNode) prima.parentNode.insertBefore(box, prima);
    else pf.appendChild(box);
  }
  // la pagina richiama loadFatture a ogni lettera della ricerca: si rilegge al massimo ogni 20 secondi
  if (!forza && PROVV.prospetto && Date.now() - PROVV.letto < 20000) return;
  if (PROVV.inCorso) return PROVV.inCorso;
  if (!PROVV.prospetto) box.innerHTML = '<div style="font-size:12px;color:var(--m)">⏳ Provvigioni dei venditori…</div>';
  PROVV.inCorso = (async function() {
    const r = await leggiProspettoProvvigioni(PROVV.mese);
    if (!ge('fat-provvigioni-box')) return;
    if (r.errore) {
      box.innerHTML = '<div style="font-size:12px;color:var(--m)">🤝 Provvigioni non lette: riprova più tardi.</div>';
      return;
    }
    PROVV.prospetto = r.dati;
    PROVV.mese = r.dati ? r.dati.mese : PROVV.mese;
    PROVV.letto = Date.now();
    box.innerHTML = htmlProspettoTitolare(r.dati);
  })();
  try { await PROVV.inCorso; } finally { PROVV.inCorso = null; }
}

function htmlProspettoTitolare(d) {
  if (!d) return '';
  const vend = d.venditori || [];
  const daPagare = d.da_pagare || [];
  let h = '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">' +
    '<div style="font-weight:600">🤝 Provvigioni dei venditori</div>' +
    '<select id="pv-mese" aria-label="Mese delle provvigioni" style="width:auto" onchange="cambiaMeseProvvigioni(this.value)">' + opzioniMesiPV(d, d.mese) + '</select></div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Maturano nel mese dell\'incasso dal cliente: ' + esc(percPV(d.aliquota_manutenzione)) +
    ' sulla manutenzione ordinaria, ' + esc(percPV(d.aliquota_forniture)) + ' su straordinari e forniture, niente sul diritto di uscita. Si pagano a ' +
    esc(d.giorni_pagamento) + ' giorni dalla fattura dell\'agente.</div>';
  if (daPagare.length) {
    h += '<div class="al2 ' + (daPagare.some(function(x) { return x.scaduta; }) ? 'e' : 'w') + '" style="font-size:12px;margin-bottom:8px">' +
      daPagare.map(function(x) {
        return '💶 ' + esc(x.venditore_nome || '') + ', ' + esc(mesePV(x.mese)) + ': fattura n. ' + esc(x.numero) + ' di ' + esc(euroPV(x.importo)) +
          ' da pagare entro il <b>' + esc(dataPV(x.pagare_entro)) + '</b>' + (x.scaduta ? ' (scaduta)' : '');
      }).join('<br>') + '</div>';
  }
  if (!vend.length) {
    h += '<div style="font-size:12px;color:var(--m)">Nessuna provvigione maturata in ' + esc(mesePV(d.mese)) + '.</div>';
    return h;
  }
  h += vend.map(function(v, i) {
    const l = v.liquidazione;
    let stato;
    if (l && l.pagata_il) {
      stato = '<span class="bx bok" style="font-size:11px">Pagata il ' + esc(dataPV(l.pagata_il)) + '</span>' +
        ' <span style="color:var(--m)">fattura n. ' + esc(l.numero) + ' di ' + esc(euroPV(l.importo)) + '</span>';
    } else if (l) {
      stato = '<span style="' + (l.scaduta ? 'color:var(--r);font-weight:600' : '') + '">Fattura n. ' + esc(l.numero) + ' del ' + esc(dataPV(l.data)) +
        ' di ' + esc(euroPV(l.importo)) + ': da pagare entro il ' + esc(dataPV(l.pagare_entro)) + (l.scaduta ? ' (scaduta)' : '') + '</span>' +
        (Math.abs((Number(l.importo) || 0) - (Number(v.netto) || 0)) >= 0.01 ? ' <span style="color:var(--a)">diversa dal netto del mese</span>' : '') +
        ' <button class="btn sm" onclick="apriFatturaAgente(' + i + ')">✏️</button>' +
        ' <button class="btn sm p" onclick="apriProvvigioniPagate(' + i + ')">✅ Segna pagata</button>';
    } else {
      stato = (d.mese_in_corso ? '<span style="color:var(--m)">Mese in corso: la fattura dell\'agente arriva a fine mese</span> '
                               : '<span style="color:var(--a)">In attesa della fattura dell\'agente</span> ') +
        (Number(v.netto) > 0 ? '<button class="btn sm" onclick="apriFatturaAgente(' + i + ')">🧾 Fattura dell\'agente</button>' : '');
    }
    const righe = v.righe || [];
    return '<div style="border-top:0.5px solid var(--bo);padding:8px 0;font-size:13px;overflow-wrap:anywhere">' +
      '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>' + esc(v.venditore_nome || '—') + '</b>' +
        '<b>' + esc(euroPV(v.netto)) + '</b></div>' +
      '<div style="font-size:12px;color:var(--m)">Maturato ' + esc(euroPV(v.maturato)) + (Number(v.stornato) ? ' · stornato <span style="color:var(--r)">' + esc(euroPV(v.stornato)) + '</span>' : '') + '</div>' +
      '<div style="font-size:12px;margin-top:4px">' + stato + '</div>' +
      (righe.length ? '<details style="margin-top:4px"><summary style="font-size:12px;cursor:pointer">Righe (' + righe.length + ')</summary>' +
        righe.map(function(r) { return htmlRigaProvvigione(r, true); }).join('') + '</details>' : '') +
    '</div>';
  }).join('');
  h += '<div style="font-size:11px;color:var(--m);margin-top:6px">Il gestionale non paga niente da solo: segna tu la fattura dell\'agente e il pagamento.</div>';
  return h;
}

async function cambiaMeseProvvigioni(mese) {
  PROVV.mese = mese || null;
  await caricaProvvigioniFatture(true);
}

function apriFatturaAgente(i) {
  const d = PROVV.prospetto;
  const v = d && (d.venditori || [])[i];
  if (!v) return;
  preparaFinestreProvvigioni();
  PROVV.agente = { venditore_id: v.venditore_id, mese: d.mese, nome: v.venditore_nome, netto: v.netto };
  const l = v.liquidazione;
  ge('pva-testo').innerHTML = 'Provvigioni di <b>' + esc(v.venditore_nome || '') + '</b> di <b>' + esc(mesePV(d.mese)) + '</b>: netto del mese <b>' + esc(euroPV(v.netto)) + '</b>.' +
    (d.mese_in_corso ? '<br>Il mese non è ancora finito: altri incassi possono cambiare il netto.' : '');
  ge('pva-numero').value = l ? (l.numero || '') : '';
  ge('pva-data').value = l ? (l.data || '') : dataLocaleISO();
  ge('pva-importo').value = l ? l.importo : (Number(v.netto) > 0 ? Number(v.netto).toFixed(2) : '');
  ge('pva-note').value = l ? (l.note || '') : '';
  ge('pva-data').max = dataLocaleISO();
  ge('pva-data').min = d.mese;
  aggiornaScadenzaAgente();
  ge('pva-salva').disabled = false;
  openM('m-prov-agente');
}

function aggiornaScadenzaAgente() {
  const el = ge('pva-entro');
  if (!el) return;
  const data = ge('pva-data').value;
  const giorni = (PROVV.prospetto && PROVV.prospetto.giorni_pagamento) || 30;
  el.innerHTML = data ? 'Da pagare entro il <b>' + esc(fd(aggiungiGiorniISO(data, Number(giorni)))) + '</b> (' + esc(giorni) + ' giorni dalla fattura): ti arriva il promemoria.' : '';
}

async function salvaFatturaAgente() {
  const a = PROVV.agente;
  if (!a) return;
  const numero = ge('pva-numero').value.trim();
  const data = ge('pva-data').value;
  const importo = Number(String(ge('pva-importo').value).replace(',', '.'));
  if (!numero) { toast('Scrivi il numero della fattura dell\'agente', 'err'); return; }
  if (!data) { toast('Scrivi la data della fattura dell\'agente', 'err'); return; }
  if (data > dataLocaleISO()) { toast('La data non può essere nel futuro', 'err'); return; }
  if (!(importo > 0)) { toast('Scrivi l\'importo (maggiore di zero)', 'err'); return; }
  const btn = ge('pva-salva');
  btn.disabled = true;
  const { data: r, error } = await db.rpc('registra_fattura_agente', {
    p_venditore: a.venditore_id, p_mese: a.mese, p_numero: numero, p_data: data,
    p_importo: Math.round(importo * 100) / 100, p_note: ge('pva-note').value.trim() || null
  });
  btn.disabled = false;
  if (error) { toast(error.message || 'Fattura dell\'agente non salvata', 'err'); return; }
  closeM('m-prov-agente');
  toast('Fattura dell\'agente salvata: da pagare entro il ' + fd(r.pagare_entro) +
    (Math.abs(Number(r.differenza) || 0) >= 0.01 ? ' (diversa dal netto del mese di ' + euro(r.differenza) + ')' : '') + ' ✓', 'ok');
  await caricaProvvigioniFatture(true);
}

function apriProvvigioniPagate(i) {
  const d = PROVV.prospetto;
  const v = d && (d.venditori || [])[i];
  if (!v || !v.liquidazione) return;
  preparaFinestreProvvigioni();
  PROVV.pagata = v.liquidazione;
  ge('pvp-testo').innerHTML = 'Provvigioni di <b>' + esc(v.venditore_nome || '') + '</b> di <b>' + esc(mesePV(d.mese)) + '</b>: fattura n. ' +
    esc(v.liquidazione.numero) + ' di <b>' + esc(euroPV(v.liquidazione.importo)) + '</b>.<br>Segna la data in cui l\'hai pagata: il gestionale non fa pagamenti.';
  ge('pvp-data').value = dataLocaleISO();
  ge('pvp-data').max = dataLocaleISO();
  ge('pvp-data').min = v.liquidazione.data || '';
  ge('pvp-nota').value = '';
  ge('pvp-salva').disabled = false;
  openM('m-prov-pagata');
}

async function salvaProvvigioniPagate() {
  const l = PROVV.pagata;
  if (!l) return;
  const data = ge('pvp-data').value;
  if (!data) { toast('Scrivi la data del pagamento', 'err'); return; }
  const btn = ge('pvp-salva');
  btn.disabled = true;
  const { error } = await db.rpc('segna_provvigioni_pagate', { p_id: l.id, p_data: data, p_nota: ge('pvp-nota').value.trim() || null });
  btn.disabled = false;
  if (error) { toast(error.message || 'Non salvato', 'err'); return; }
  closeM('m-prov-pagata');
  toast('Provvigioni segnate pagate ✓', 'ok');
  await caricaProvvigioniFatture(true);
}

if (typeof loadFatture === 'function') {
  const loadFatturePrimaProvvigioni = loadFatture;
  loadFatture = async function() {
    const r = await loadFatturePrimaProvvigioni.apply(this, arguments);
    try { await caricaProvvigioniFatture(false); } catch (e) { console.warn('Provvigioni dei venditori:', e); }
    return r;
  };
}

// ── 2. Titolare: provvigione nella fattura emessa (chiamata da js/44) ────
async function decoraProvvigioniFattura(f) {
  if (ROLE !== 'titolare' || !provvigioniPronte() || !f || f.tipo_documento !== 'fattura' || f.stato === 'bozza') return;
  const box = ge('mfat-emessa');
  if (!box) return;
  const vecchio = ge('mfat-provvigioni');
  if (vecchio) vecchio.remove();
  const { data, error } = await db.rpc('provvigioni_fattura', { p_fattura: f.id });
  if (!fatBozza || fatBozza.id !== f.id || !ge('mfat-emessa')) return;
  if (error) { console.warn('Provvigione della fattura:', error.message); return; }
  if (!data || !data.venditore_id) return; // cliente senza venditore: niente da mostrare
  PROVV.fattura = data;
  const doppio = ge('mfat-provvigioni'); // due ridisegni veloci: non mettere il riquadro due volte
  if (doppio) doppio.remove();
  box.insertAdjacentHTML('beforeend', '<div id="mfat-provvigioni" style="margin-top:10px">' + htmlProvvigioniFattura(data) + '</div>');
}

function htmlProvvigioniFattura(d) {
  const righe = d.righe || [];
  let h = '<div style="font-size:12px;font-weight:600;color:var(--m);text-transform:uppercase;margin-bottom:6px">🤝 Provvigione di ' + esc(d.venditore_nome || 'del venditore') + '</div>' +
    '<div style="border:0.5px solid var(--bo);border-radius:var(--rs);padding:8px;font-size:12px;overflow-wrap:anywhere">';
  h += righe.map(function(r) {
    return '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:3px 0">' +
      '<span>' + esc(r.descrizione || '') + ' <span style="color:var(--m)">· ' + esc(TIPI_PROVV[r.tipo] || r.tipo) +
        (Number(r.aliquota) ? ' · ' + esc(percPV(r.aliquota)) + ' di ' + esc(euroPV(r.imponibile)) : '') +
        (r.scalata !== null && r.scalata !== undefined ? ' · scalata per lo sconto approvato' : '') + '</span></span>' +
      '<span>' + esc(euroPV(r.provvigione)) + (Number(r.maturata) ? ' <span style="color:var(--m)">(maturata ' + esc(euroPV(r.maturata)) + ')</span>' : '') + '</span></div>';
  }).join('');
  h += '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;border-top:0.5px solid var(--bo);margin-top:4px;padding-top:4px">' +
    '<b>Provvigione piena ' + esc(euroPV(d.provvigione)) + '</b><b>Maturata con gli incassi ' + esc(euroPV(d.maturata)) + '</b></div>';
  h += '<div style="color:var(--m);margin-top:2px">Matura in proporzione a quanto incassato, nel mese dell\'incasso; un incasso annullato fa nascere lo storno.' +
    (d.perdita ? ' <span style="color:var(--r)">Passata a perdita.</span>' : '') + '</div>';
  if (d.da_stornare) {
    h += '<div style="margin-top:6px"><button class="btn sm" onclick="passaProvvigioniPerdita()">📉 Passa a perdita (storna la provvigione)</button></div>';
  }
  return h + '</div>';
}

async function passaProvvigioniPerdita() {
  const d = PROVV.fattura;
  if (!d) return;
  const motivo = prompt('Fattura n. ' + (d.numero || '') + ' passata a perdita: la provvigione maturata di ' + euro(d.maturata) +
    ' viene stornata (riga di storno, nessuna cancellazione).\nScrivi il motivo:', '');
  if (motivo === null) return;
  if (motivo.trim().length < 3) { toast('Scrivi il motivo (almeno 3 caratteri)', 'err'); return; }
  const { data, error } = await db.rpc('storna_provvigioni_perdita', { p_fattura: d.fattura_id, p_motivo: motivo.trim() });
  if (error) { toast(error.message || 'Storno non riuscito', 'err'); return; }
  toast('Provvigione stornata: ' + euro(data.stornato) + ' ✓', 'ok');
  if (typeof apriFattura === 'function') await apriFattura(d.fattura_id);
  PROVV.letto = 0;
}

// ── 3. Rappresentante: «💶 Le mie provvigioni» in dashboard (chiamata da js/13) ──
async function caricaProvvigioniRappresentante(mese) {
  if (ROLE !== 'rappresentante' || !provvigioniPronte() || !ME || !ME.id) return;
  let box = ge('rap-provvigioni-box');
  if (!box) {
    const ins = ge('rap-insoluti-box');
    if (!ins || !ins.parentNode) return;
    const titolo = ins.previousElementSibling && ins.previousElementSibling.classList.contains('rap-section') ? ins.previousElementSibling : ins;
    titolo.insertAdjacentHTML('beforebegin', '<div class="rap-section" id="rap-provvigioni-titolo">💶 Le mie provvigioni</div><div id="rap-provvigioni-box"></div>');
    box = ge('rap-provvigioni-box');
  }
  if (mese !== undefined) PROVV.rapMese = mese || null;
  if (!PROVV.rap) box.innerHTML = '<div class="rap-list-card"><div class="tit-empty">⏳ Provvigioni…</div></div>';
  const r = await leggiProspettoProvvigioni(PROVV.rapMese);
  if (!ge('rap-provvigioni-box')) return;
  if (r.errore) {
    box.innerHTML = '<div class="rap-list-card"><div class="tit-empty">Provvigioni non lette: riprova più tardi.</div></div>';
    return;
  }
  PROVV.rap = r.dati;
  box.innerHTML = htmlProvvigioniRappresentante(r.dati);
}

function htmlProvvigioniRappresentante(d) {
  if (!d) return '';
  // in dashboard solo le sue (anche per il capo dei rappresentanti: la dashboard resta sua)
  const mio = (d.venditori || []).find(function(v) { return v.venditore_id === ME.id; }) || { netto: 0, maturato: 0, stornato: 0, righe: [], liquidazione: null };
  const miaDaPagare = (d.da_pagare || []).filter(function(x) { return x.venditore_id === ME.id; });
  // per il capo dei rappresentanti d.mesi somma anche i seguiti: lì niente importi del mese
  const gruppo = (d.venditori || []).some(function(v) { return v.venditore_id !== ME.id; }) ||
    (d.da_pagare || []).some(function(x) { return x.venditore_id !== ME.id; });
  const mesiMiei = d.mesi || [];
  const precedente = mesePrecedentePV();
  const tPrec = mesiMiei.find(function(m) { return m.mese === precedente; });
  let h = '<div class="rap-list-card" style="overflow-wrap:anywhere">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
      '<select id="rap-pv-mese" aria-label="Mese delle provvigioni" style="width:auto;max-width:100%" onchange="caricaProvvigioniRappresentante(this.value)">' + opzioniMesiPV(d, d.mese, gruppo) + '</select>' +
      '<b style="font-size:16px">' + esc(euroPV(mio.netto)) + '</b></div>' +
    '<div style="font-size:12px;color:var(--m);margin-top:4px">Maturano nel mese in cui il cliente paga: ' + esc(percPV(d.aliquota_manutenzione)) +
      ' sulla manutenzione ordinaria, ' + esc(percPV(d.aliquota_forniture)) + ' su straordinari e forniture, niente sul diritto di uscita.' +
      (Number(mio.stornato) ? ' Stornato nel mese: <span style="color:var(--r)">' + esc(euroPV(mio.stornato)) + '</span>.' : '') + '</div>';
  const l = mio.liquidazione;
  if (l) {
    h += '<div style="font-size:12px;margin-top:6px">' + (l.pagata_il
      ? '✅ Pagate il <b>' + esc(dataPV(l.pagata_il)) + '</b> (fattura n. ' + esc(l.numero) + ')'
      : '🧾 Fattura n. ' + esc(l.numero) + ' del ' + esc(dataPV(l.data)) + ': pagamento entro il <b>' + esc(dataPV(l.pagare_entro)) + '</b>') + '</div>';
  } else if (d.mese_in_corso) {
    h += '<div style="font-size:12px;color:var(--m);margin-top:6px">Mese in corso: a fine mese manda la tua fattura al titolare.</div>';
  }
  if (d.mese_in_corso && tPrec && Number(tPrec.netto) > 0 && !miaDaPagare.some(function(x) { return x.mese === precedente; })) {
    h += '<div class="al2 w" style="font-size:12px;margin-top:6px">Provvigioni di ' + esc(mesePV(precedente)) + (gruppo ? '' : ': ' + esc(euroPV(tPrec.netto))) +
      '. Se non l\'hai già fatto manda la tua fattura al titolare: si paga a ' + esc(d.giorni_pagamento) + ' giorni dalla data della fattura.</div>';
  }
  miaDaPagare.filter(function(x) { return x.mese !== d.mese; }).forEach(function(x) {
    h += '<div style="font-size:12px;margin-top:4px">🧾 ' + esc(mesePV(x.mese)) + ': fattura n. ' + esc(x.numero) + ', pagamento entro il <b>' + esc(dataPV(x.pagare_entro)) + '</b></div>';
  });
  const righe = mio.righe || [];
  if (!righe.length) {
    h += '<div class="tit-empty" style="padding:8px 0 0">Nessuna provvigione in ' + esc(mesePV(d.mese)) + '.</div>';
  } else {
    h += '<details style="margin-top:6px"><summary style="font-size:12px;cursor:pointer">Righe del mese (' + righe.length + ')</summary>' +
      righe.map(function(r) { return htmlRigaProvvigione(r, true); }).join('') + '</details>';
  }
  return h + '</div>';
}

// ── Avvisi ───────────────────────────────────────────────────────────
if (typeof TIPI_AVVISO !== 'undefined' && TIPI_AVVISO) {
  if (!TIPI_AVVISO.provvigioni_da_pagare) TIPI_AVVISO.provvigioni_da_pagare = { icona: '🤝', nome: 'Provvigioni da pagare' };
  if (!TIPI_AVVISO.provvigioni_errore) TIPI_AVVISO.provvigioni_errore = { icona: '🤝', nome: 'Provvigione da controllare' };
}
if (typeof registraAzioneRapidaAvviso === 'function') {
  registraAzioneRapidaAvviso('provvigioni_da_pagare', {
    etichetta: '🤝 Apri le provvigioni',
    puo: function() { return provvigioniPronte() && ROLE === 'titolare'; },
    fai: function() { closeM('m-avvisi'); PROVV.letto = 0; return gotoPage('fatture'); }
  });
  registraAzioneRapidaAvviso('provvigioni_errore', {
    etichetta: '🧾 Apri la fattura',
    puo: function(a) { return provvigioniPronte() && ROLE === 'titolare' && !!(a && a.rif_tabella === 'fatture' && a.rif_id) && typeof apriFattura === 'function'; },
    fai: function(a) { closeM('m-avvisi'); return apriFattura(a.rif_id); }
  });
}
