// =====================================================================
// js/138-prezzo-mercato.js — F16.33: prezzo a mercato (piano del titolare
// con la MODIFICA PREZZI; vincoli di Erika del 03/12/2026; database:
// sql/111-prezzo-mercato). Caricare dopo js/137 e prima di js/19.
//
// SOLO LETTURE E SEGNALI, NESSUN PREZZO SCRITTO DA SOLO:
// - Editor delle voci (Acquisti e titolare): sotto ogni voce una riga
//   «📊 Mercato» con il semaforo del costo (oltre il massimo degli ultimi
//   6 mesi + 10% → giallo «chiedi un'altra offerta») e del prezzo (sotto il
//   minimo accettato − 10% → giallo), grigio con meno di 3 prezzi («nessun
//   riferimento»); per le voci di listino (prodotto del catalogo) la fascia
//   con accanto la mediana dei preventivi accettati e delle fatture degli
//   ultimi 12 mesi: «stai lasciando margine» / «rischio di perdere il
//   cliente». Il semaforo cambia mentre si scrive (stessi conti di
//   prezzo_mercato_voci di sql/111).
// - In cima all'editor e nella scheda dei fornitori: avviso GIALLO se
//   un'offerta supera 5.000 € e per quella tipologia non ci sono 2 offerte
//   (solo avviso, mai un blocco). Sotto il prezzo di ogni offerta il suo
//   semaforo rispetto alle offerte della stessa tipologia.
// - Finestra «📈 Storico prezzi» (m-storico-prezzi): i prezzi della voce o
//   della tipologia; il titolare scrive o riconferma il prezzo di
//   riferimento (dopo 6 mesi «da riconfermare»).
// Senza sql/111 (regola offerte_doppie_sopra_euro assente): niente righe,
// avvisi, bottoni né richieste in più; il sito resta com'era.
// Gli altri ruoli non vedono niente (e il database rifiuta anche da console).
// =====================================================================

const RUOLI_PREZZO_MERCATO = ['titolare', 'commerciale'];

// sql/111 eseguito? Dalla regola offerte_doppie_sopra_euro (regole lette al
// login), senza richieste in più.
function prezzoMercatoPronto() {
  return !!(typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe.offerte_doppie_sopra_euro);
}
function puoPrezzoMercato() {
  return prezzoMercatoPronto() && RUOLI_PREZZO_MERCATO.includes(ROLE);
}

let mercatoPreventivo = { id: null, perK: {}, offerte: [], gruppi: [], regole: null, timer: null, inCorso: false };

function euroMercato(n) {
  return euro(n); // js/01: "1.234,00 €"
}

// Gemella di classe_quantita_prezzo / unita_prezzo di sql/111 (solo per
// sapere quando la voce cambia classe: chiave e classe vere le dà il database).
function unitaMercato(u) {
  const x = String(u || '').toLowerCase().trim().replace(/\s+[0-9]+$/, '');
  if (x.indexOf('a corpo') === 0 || x === 'corpo') return 'a corpo';
  return x;
}
function classeQuantitaMercato(q, u) {
  if (unitaMercato(u) === 'a corpo') return 'corpo';
  const n = Number(q) || 0;
  return n < 10 ? '1-9' : (n < 100 ? '10-99' : '100+');
}
// Chiave della voce per la cache del sito (cambia con descrizione, unità,
// prodotto e classe di quantità).
function chiaveVoceMercato(voce) {
  return [voce.prodotto_id || '', String(voce.descrizione || '').toLowerCase().trim().replace(/\s+/g, ' '),
    unitaMercato(voce.unita_misura), classeQuantitaMercato(voce.quantita, voce.unita_misura)].join('|');
}
function prezzoNettoVoceMercato(voce) {
  const p = typeof prezzoClienteVoce === 'function' ? prezzoClienteVoce(voce) : (Number(voce.prezzo_unitario) || 0);
  const s = typeof scontoVocePreventivo === 'function' ? scontoVocePreventivo(voce) : 0;
  return Math.round(p * (100 - s)) / 100;
}

// ── Lettura dal database ────────────────────────────────────────────────
async function caricaPrezzoMercato(idPreventivo, soloMancanti) {
  if (!puoPrezzoMercato() || !idPreventivo) return false;
  if (mercatoPreventivo.id !== idPreventivo) {
    mercatoPreventivo = { id: idPreventivo, perK: {}, offerte: [], gruppi: [], regole: null, timer: null, inCorso: false };
  }
  const voci = [];
  const viste = {};
  (typeof vociPreventivoDati !== 'undefined' ? vociPreventivoDati : []).forEach(function(v) {
    if (!String(v.descrizione || '').trim()) return;
    const k = chiaveVoceMercato(v);
    if (viste[k] || (soloMancanti && mercatoPreventivo.perK[k])) return;
    viste[k] = true;
    voci.push({ k: k, descrizione: v.descrizione, unita_misura: v.unita_misura, quantita: Number(v.quantita) || 0, prodotto_id: v.prodotto_id || null });
  });
  if (soloMancanti && !voci.length) return false;
  mercatoPreventivo.inCorso = true;
  const { data, error } = await db.rpc('prezzo_mercato_voci', { p_preventivo: idPreventivo, p_voci: voci });
  mercatoPreventivo.inCorso = false;
  if (idPreventivo !== mercatoPreventivo.id) return false;
  if (error) { console.warn('Prezzo a mercato:', error.message); return false; }
  (data.voci || []).forEach(function(x) { mercatoPreventivo.perK[x.k] = x; });
  mercatoPreventivo.offerte = data.offerte || [];
  mercatoPreventivo.gruppi = data.gruppi_sopra_soglia || [];
  mercatoPreventivo.regole = data.regole || null;
  return true;
}

// Voce cambiata (descrizione, unità, quantità): rilettura dopo una pausa
function rileggiPrezzoMercatoDopo() {
  if (!puoPrezzoMercato() || typeof currentPreventivoId === 'undefined' || !currentPreventivoId || mercatoPreventivo.inCorso) return;
  clearTimeout(mercatoPreventivo.timer);
  mercatoPreventivo.timer = setTimeout(async function() {
    if (await caricaPrezzoMercato(currentPreventivoId, true)) aggiornaTuttePrezzoMercato();
  }, 900);
}

// ── Semaforo della voce (gemella dei conti di prezzo_mercato_voci) ───────
function semaforoMercatoVoce(voce, m, regole) {
  const tol = Number(regole.tolleranza_perc), min = Number(regole.campioni_minimi);
  const rif = m.riferimento || null;
  const costo = Number(voce.costo_unitario) || 0;
  const prezzo = prezzoNettoVoceMercato(voce);
  const out = { costo: 'nessuno', vendita: 'nessuno', costo_da_rif: false, vendita_da_rif: false };
  if (costo > 0) {
    if (Number(m.campioni_costo) >= min) out.costo = costo > Number(m.max_costo) * (100 + tol) / 100 ? 'giallo' : 'verde';
    else if (rif && rif.costo_riferimento !== null && rif.costo_riferimento !== undefined) {
      out.costo = costo > Number(rif.costo_riferimento) * (100 + tol) / 100 ? 'giallo' : 'verde'; out.costo_da_rif = true;
    } else out.costo = 'grigio';
  }
  if (prezzo > 0) {
    if (Number(m.campioni_vendita) >= min) out.vendita = prezzo < Number(m.min_prezzo) * (100 - tol) / 100 ? 'giallo' : 'verde';
    else if (rif && rif.prezzo_riferimento !== null && rif.prezzo_riferimento !== undefined) {
      out.vendita = prezzo < Number(rif.prezzo_riferimento) * (100 - tol) / 100 ? 'giallo' : 'verde'; out.vendita_da_rif = true;
    } else out.vendita = 'grigio';
  }
  return out;
}

const PALLINI_MERCATO = { verde: '🟢', giallo: '🟡', grigio: '⚪' };
const STILI_MERCATO = {
  giallo: 'color:#854F0B;background:#FEF3C7',
  verde: 'color:#166534;background:#ECFDF3',
  grigio: 'color:var(--m);background:var(--bg2, #F3F4F6)'
};
function pezzoMercato(colore, testo) {
  return '<span class="pvv-mercato-' + colore + '" style="display:inline-block;border-radius:6px;padding:2px 7px;margin:2px 4px 2px 0;' + STILI_MERCATO[colore] + '">' +
    PALLINI_MERCATO[colore] + ' ' + testo + '</span>';
}
function htmlRiferimentoMercato(rif) {
  if (!rif) return '';
  const parti = [];
  if (rif.costo_riferimento !== null && rif.costo_riferimento !== undefined) parti.push('costo ' + euroMercato(rif.costo_riferimento));
  if (rif.prezzo_riferimento !== null && rif.prezzo_riferimento !== undefined) parti.push('prezzo ' + euroMercato(rif.prezzo_riferimento));
  return '<span style="display:inline-block;margin:2px 4px 2px 0">📌 Riferimento del titolare: ' + parti.join(', ') +
    ' (dal ' + fd(String(rif.confermato_il).slice(0, 10)) + ')' +
    (rif.da_riconfermare ? ' <span class="bx bwarn pvv-mercato-riconfermare">da riconfermare</span>' : '') + '</span>';
}

// Contenuto della riga «📊 Mercato» della voce
function contenutoPrezzoMercatoVoce(voce, indice) {
  if (!puoPrezzoMercato() || !voce || !String(voce.descrizione || '').trim()) return '';
  const m = mercatoPreventivo.id === currentPreventivoId ? mercatoPreventivo.perK[chiaveVoceMercato(voce)] : null;
  if (!m || !mercatoPreventivo.regole) {
    if (mercatoPreventivo.id === currentPreventivoId) rileggiPrezzoMercatoDopo();
    return '';
  }
  const r = mercatoPreventivo.regole;
  const s = semaforoMercatoVoce(voce, m, r);
  const mesi = Math.round(Number(r.giorni) / 30);
  const tol = String(r.tolleranza_perc).replace('.', ',');
  let h = '';
  if (s.costo === 'giallo') {
    h += pezzoMercato('giallo', 'Costo oltre ' + (s.costo_da_rif ? 'il riferimento del titolare' : 'il massimo degli ultimi ' + mesi + ' mesi (' + euroMercato(m.max_costo) + ')') + ' + ' + tol + '%: <b>chiedi un\'altra offerta</b>');
  } else if (s.costo === 'verde') {
    h += pezzoMercato('verde', 'Costo in linea' + (s.costo_da_rif ? ' con il riferimento' : ' (max ' + mesi + ' mesi ' + euroMercato(m.max_costo) + ', ' + m.campioni_costo + ' prezzi)'));
  }
  if (s.vendita === 'giallo') {
    h += pezzoMercato('giallo', 'Prezzo sotto ' + (s.vendita_da_rif ? 'il riferimento del titolare' : 'il minimo accettato degli ultimi ' + mesi + ' mesi (' + euroMercato(m.min_prezzo) + ')') + ' − ' + tol + '%');
  } else if (s.vendita === 'verde') {
    h += pezzoMercato('verde', 'Prezzo in linea' + (s.vendita_da_rif ? ' con il riferimento' : ' (min accettato ' + euroMercato(m.min_prezzo) + ')'));
  }
  if (s.costo === 'grigio' || s.vendita === 'grigio') {
    h += pezzoMercato('grigio', 'Nessun riferimento: meno di ' + r.campioni_minimi + ' prezzi per questa voce e questa quantità');
  }
  if (m.segnale_listino) {
    const fascia = '🏷️ Fascia ' + euroMercato(m.fascia);
    if (m.segnale_listino === 'nessun_riferimento') {
      h += pezzoMercato('grigio', fascia + ' · mercato: meno di ' + r.campioni_minimi + ' prezzi in ' + Math.round(Number(r.giorni_listino) / 30) + ' mesi');
    } else {
      const merc = fascia + ' · mercato ' + euroMercato(m.mediana) + ' (mediana ' + Math.round(Number(r.giorni_listino) / 30) + ' mesi, ' + m.campioni_mercato + ' prezzi)';
      if (m.segnale_listino === 'lasciando_margine') h += pezzoMercato('giallo', merc + ': <b>stai lasciando margine</b>');
      else if (m.segnale_listino === 'rischio_cliente') h += pezzoMercato('giallo', merc + ': <b>rischio di perdere il cliente</b>');
      else h += pezzoMercato('verde', merc + ': in linea');
    }
  }
  h += htmlRiferimentoMercato(m.riferimento);
  h += ' <button class="btn sm" type="button" data-chiave="' + esc(m.chiave) + '" data-descrizione="' + esc(voce.descrizione || '') +
    '" data-unita="' + esc(voce.unita_misura || '') + '" onclick="apriStoricoPrezzi(this.dataset.chiave, this.dataset.descrizione, this.dataset.unita)">📈 Storico</button>';
  return '<span style="font-weight:600;margin-right:4px">📊 Mercato:</span>' + h;
}

// Riga sotto la voce (js/18c disegnaVociPreventivo)
function htmlPrezzoMercatoVoce(voce, indice) {
  if (!puoPrezzoMercato()) return '';
  return '<div id="pvv-mercato-' + indice + '" class="pvv-mercato" style="font-size:12px;margin-top:6px;line-height:1.7">' +
    contenutoPrezzoMercatoVoce(voce, indice) + '</div>';
}
// Voce cambiata mentre si scrive (js/18c aggiornaCampoVocePreventivo)
function aggiornaPrezzoMercatoVoce(indice) {
  const el = ge('pvv-mercato-' + indice);
  if (!el || !puoPrezzoMercato()) return;
  el.innerHTML = contenutoPrezzoMercatoVoce(vociPreventivoDati[indice], indice);
}
function aggiornaTuttePrezzoMercato() {
  (vociPreventivoDati || []).forEach(function(v, i) { aggiornaPrezzoMercatoVoce(i); });
  const av = ge('pvv-mercato-avvisi');
  if (av) av.innerHTML = htmlAvvisiPrezzoMercatoInterno();
}

// ── Avviso dei 5.000 € (solo avviso, mai blocco) ──────────────────────────
function htmlAvvisiPrezzoMercatoInterno() {
  if (!puoPrezzoMercato() || mercatoPreventivo.id !== currentPreventivoId || !mercatoPreventivo.regole) return '';
  const soglia = euroMercato(mercatoPreventivo.regole.offerte_doppie_sopra);
  return (mercatoPreventivo.gruppi || []).map(function(g) {
    return '<div class="al2 w pvv-mercato-due-offerte" style="margin-bottom:10px;font-size:13px">⚠️ <b>' + esc(g.tipologia) + '</b>: offerta di ' +
      euroMercato(g.prezzo_max) + ', sopra ' + soglia + ' con ' + (Number(g.offerte) === 1 ? 'una sola offerta' : g.offerte + ' offerte') +
      '. Servono <b>2 offerte</b> o l\'<b>OK del titolare</b>. È solo un avviso: puoi andare avanti.</div>';
  }).join('');
}
function htmlAvvisiPrezzoMercato() {
  if (!puoPrezzoMercato()) return '';
  return '<div id="pvv-mercato-avvisi">' + htmlAvvisiPrezzoMercatoInterno() + '</div>';
}

if (typeof renderCostiPreventivo === 'function') {
  const renderCostiPreventivoSenzaMercato = renderCostiPreventivo;
  // eslint-disable-next-line no-global-assign
  renderCostiPreventivo = async function() {
    const esito = await renderCostiPreventivoSenzaMercato.apply(this, arguments);
    try {
      if (puoPrezzoMercato() && await caricaPrezzoMercato(currentPreventivoId, false)) aggiornaTuttePrezzoMercato();
    } catch (e) { console.warn('Prezzo a mercato nelle voci:', e); }
    return esito;
  };
}

// ── Scheda dei fornitori: semaforo delle offerte e avviso dei 5.000 € ─────
if (typeof renderFornitoriPreventivo === 'function') {
  const renderFornitoriPreventivoSenzaMercato = renderFornitoriPreventivo;
  // eslint-disable-next-line no-global-assign
  renderFornitoriPreventivo = async function() {
    const esito = await renderFornitoriPreventivoSenzaMercato.apply(this, arguments);
    try { await mostraPrezzoMercatoFornitori(); } catch (e) { console.warn('Prezzo a mercato delle offerte:', e); }
    return esito;
  };
}

async function mostraPrezzoMercatoFornitori() {
  if (!puoPrezzoMercato() || !currentPreventivoId) return;
  const box = ge('pvd-fornitori-content');
  if (!box) return;
  const id = currentPreventivoId;
  const { data, error } = await db.rpc('prezzo_mercato_voci', { p_preventivo: id, p_voci: [] });
  if (error) { console.warn('Prezzo a mercato delle offerte:', error.message); return; }
  if (id !== currentPreventivoId) return;
  if (mercatoPreventivo.id === id) {
    mercatoPreventivo.offerte = data.offerte || [];
    mercatoPreventivo.gruppi = data.gruppi_sopra_soglia || [];
  }
  const r = data.regole || {};
  const mesi = Math.round(Number(r.giorni) / 30);
  box.querySelectorAll('.pvf-mercato, .pvf-mercato-avvisi').forEach(function(el) { el.remove(); });
  (data.offerte || []).forEach(function(o) {
    const campo = ge('pvf-prezzo-' + o.id);
    const dove = campo && campo.closest('.f');
    if (!dove) return;
    let t;
    if (o.semaforo === 'giallo') t = pezzoMercato('giallo', 'Oltre il ' + (Number(o.campioni) >= Number(r.campioni_minimi) ? 'massimo delle offerte «' + esc(o.tipologia) + '» degli ultimi ' + mesi + ' mesi (' + euroMercato(o.max_prezzo) + ')' : 'riferimento del titolare') + ' + ' + String(r.tolleranza_perc).replace('.', ',') + '%: <b>chiedi un\'altra offerta</b>');
    else if (o.semaforo === 'verde') t = pezzoMercato('verde', 'In linea con le offerte «' + esc(o.tipologia) + '»' + (Number(o.campioni) >= Number(r.campioni_minimi) ? ' (da ' + euroMercato(o.min_prezzo) + ' a ' + euroMercato(o.max_prezzo) + ', ' + o.campioni + ' offerte)' : ' (riferimento del titolare)'));
    else t = pezzoMercato('grigio', 'Nessun riferimento: meno di ' + r.campioni_minimi + ' offerte «' + esc(o.tipologia) + '» negli ultimi ' + mesi + ' mesi');
    dove.insertAdjacentHTML('beforeend', '<div class="pvf-mercato" style="font-size:12px;margin-top:6px;line-height:1.7">' + t +
      htmlRiferimentoMercato(o.riferimento) +
      ' <button class="btn sm" type="button" data-chiave="' + esc(o.chiave) + '" data-descrizione="' + esc(o.tipologia) +
      '" onclick="apriStoricoPrezzi(this.dataset.chiave, this.dataset.descrizione, \'a corpo\')">📈 Storico</button></div>');
  });
  const soglia = euroMercato(r.offerte_doppie_sopra);
  const avvisi = (data.gruppi_sopra_soglia || []).map(function(g) {
    return '<div class="al2 w pvf-mercato-due-offerte" style="margin-top:10px;font-size:13px">⚠️ <b>' + esc(g.tipologia) + '</b>: offerta di ' +
      euroMercato(g.prezzo_max) + ', sopra ' + soglia + ' con una sola offerta. Servono <b>2 offerte</b> o l\'<b>OK del titolare</b>. È solo un avviso: puoi andare avanti.</div>';
  }).join('');
  const primo = box.querySelector('.card');
  if (avvisi && primo) primo.insertAdjacentHTML('beforeend', '<div class="pvf-mercato-avvisi">' + avvisi + '</div>');
}

// ── Finestra «📈 Storico prezzi» ───────────────────────────────────────────
const NOMI_FONTE_PREZZO = { voce_accettata: 'Preventivo accettato', fattura: 'Fattura', offerta_fornitore: 'Offerta del fornitore' };
let storicoPrezziAperto = null;

async function apriStoricoPrezzi(chiave, descrizione, unita) {
  if (!puoPrezzoMercato() || !chiave) return;
  storicoPrezziAperto = { chiave: chiave, descrizione: descrizione || '', unita: unita || '' };
  ge('sp-titolo').textContent = (descrizione || '') + (unita && unita !== 'a corpo' ? ' (' + unita + ')' : '');
  const box = ge('sp-contenuto');
  box.innerHTML = '<div class="load">Caricamento...</div>';
  openM('m-storico-prezzi');
  const [st, rf] = await Promise.all([
    db.from('storico_prezzi').select('fonte,classe,quantita,costo_unitario,prezzo_unitario,data,fornitore,documento')
      .eq('chiave', chiave).order('data', { ascending: false }).limit(100),
    db.from('prezzi_riferimento').select('*').eq('chiave', chiave).maybeSingle()
  ]);
  if (!storicoPrezziAperto || storicoPrezziAperto.chiave !== chiave) return;
  if (st.error) { box.innerHTML = '<div class="al2 e">Errore: ' + esc(st.error.message) + '</div>'; return; }
  const righe = st.data || [];
  const rif = rf.error ? null : rf.data;
  const validita = Number((mercatoPreventivo.regole || {}).validita_giorni) || 180;
  let h = '';
  if (rif) {
    const vecchio = typeof giorniTraISO === 'function' ? giorniTraISO(String(rif.confermato_il).slice(0, 10), dataLocaleISO()) > validita : false;
    h += '<div class="al2 ' + (vecchio ? 'w' : 'i') + '" style="font-size:13px;margin-bottom:10px">' +
      htmlRiferimentoMercato(Object.assign({}, rif, { da_riconfermare: vecchio })) +
      (rif.confermato_da_nome ? ' — ' + esc(rif.confermato_da_nome) : '') + (rif.nota ? '<br>' + esc(rif.nota) : '') + '</div>';
  }
  if (ROLE === 'titolare') {
    h += '<div class="card" style="margin-bottom:12px;padding:10px">' +
      '<div style="font-size:13px;font-weight:700;margin-bottom:6px">📌 Prezzo di riferimento del titolare</div>' +
      '<div class="fr"><div class="f"><label>Costo di riferimento (€)</label><input type="text" inputmode="decimal" id="sp-rif-costo" value="' +
      (rif && rif.costo_riferimento !== null ? String(rif.costo_riferimento).replace('.', ',') : '') + '"></div>' +
      '<div class="f"><label>Prezzo di riferimento (€)</label><input type="text" inputmode="decimal" id="sp-rif-prezzo" value="' +
      (rif && rif.prezzo_riferimento !== null ? String(rif.prezzo_riferimento).replace('.', ',') : '') + '"></div></div>' +
      '<div class="f"><label>Nota (facoltativa)</label><input type="text" id="sp-rif-nota" maxlength="500" value="' + esc(rif && rif.nota || '') + '"></div>' +
      '<button class="btn sm p" type="button" id="sp-rif-salva" onclick="salvaPrezzoRiferimento()">' + (rif ? '✓ Salva e riconferma con la data di oggi' : '💾 Salva riferimento') + '</button>' +
      '<div style="font-size:12px;color:var(--m);margin-top:6px">Vale come confronto quando ci sono meno di 3 prezzi. Dopo ' + Math.round(validita / 30) + ' mesi compare «da riconfermare». Nessun prezzo di preventivi o catalogo cambia.</div></div>';
  }
  if (!righe.length) {
    h += '<div class="empty">Nessun prezzo negli ultimi 12 mesi per questa voce.</div>';
  } else {
    h += '<div class="tw"><table style="font-size:12px"><thead><tr><th>Data</th><th>Da</th><th>Quantità</th>' +
      '<th style="text-align:right">Costo</th><th style="text-align:right">Prezzo</th></tr></thead><tbody>' +
      righe.map(function(r) {
        return '<tr><td style="white-space:nowrap">' + fd(String(r.data).slice(0, 10)) + '</td>' +
          '<td>' + esc(NOMI_FONTE_PREZZO[r.fonte] || r.fonte) + '<br><span style="color:var(--m)">' + esc(r.documento || '') + (r.fornitore ? ' · ' + esc(r.fornitore) : '') + '</span></td>' +
          '<td style="white-space:nowrap">' + (r.fonte === 'offerta_fornitore' ? 'offerta' : (Number(r.quantita) || 0).toLocaleString('it-IT') + ' <span style="color:var(--m)">(' + esc(r.classe) + ')</span>') + '</td>' +
          '<td style="text-align:right;white-space:nowrap">' + (r.costo_unitario === null ? '—' : euroMercato(r.costo_unitario)) + '</td>' +
          '<td style="text-align:right;white-space:nowrap">' + (r.prezzo_unitario === null ? '—' : euroMercato(r.prezzo_unitario)) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  box.innerHTML = h;
}

function leggiEuroMercato(testo) {
  const t = String(testo || '').trim();
  if (!t) return null;
  const n = typeof leggiImportoPreventivo === 'function' ? leggiImportoPreventivo(t) : Number(t.replace(/\./g, '').replace(',', '.'));
  return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
}

async function salvaPrezzoRiferimento() {
  if (ROLE !== 'titolare' || !storicoPrezziAperto) return;
  const costo = leggiEuroMercato(v('sp-rif-costo'));
  const prezzo = leggiEuroMercato(v('sp-rif-prezzo'));
  if (Number.isNaN(costo) || Number.isNaN(prezzo)) { toast('Scrivi costo e prezzo come numeri (es. 12,50)', 'err'); return; }
  if (costo === null && prezzo === null) { toast('Scrivi almeno il costo o il prezzo di riferimento', 'err'); return; }
  const a = storicoPrezziAperto;
  const { error } = await db.rpc('salva_prezzo_riferimento', {
    p_chiave: a.chiave, p_descrizione: a.descrizione || a.chiave, p_unita: a.unita || null,
    p_costo: costo, p_prezzo: prezzo, p_nota: v('sp-rif-nota') || null
  });
  if (error) { toast('Errore: ' + error.message, 'err'); return; }
  toast('Riferimento salvato con la data di oggi', 'ok');
  await apriStoricoPrezzi(a.chiave, a.descrizione, a.unita);
  if (currentPreventivoId && await caricaPrezzoMercato(currentPreventivoId, false)) aggiornaTuttePrezzoMercato();
  if (ge('pvd-fornitori-content') && ge('pvd-fornitori-content').querySelector('.pvf-mercato')) await mostraPrezzoMercatoFornitori();
}
