// =====================================================================
// Pagina «💰 Fatture» a gruppi (Erika, 21/12), per segreteria e titolare.
// Caricare dopo 43, 44, 45 e 146 (avvolge loadFatture) e prima di 19-init.js.
//
// Motivo: le cose da fatturare erano sparse in dashboard e in Da gestire.
// Nessun riquadro di prima sparisce: in cima alla pagina, come i Progetti
// tecnici (gruppi con titolo e contatore) e con una ricerca:
//   📋 Da fare    — fatture finali delle commesse in fine lavori (js/38: si
//                   emettono dalla commessa), anticipi da fatturare
//                   (preventivi in attesa dell'anticipo senza fattura,
//                   «🧾 Emetti fattura d'anticipo» di js/44), il riquadro di
//                   js/43 «Schede da fatturare senza bozza» (spostato qui,
//                   funziona come prima) e il sottogruppo ✏️ In bozza
//                   (fatture in bozza, apriFattura di js/43); con sql/361
//                   anche le rate del canone da fatturare entro 15 giorni
//                   («🧾 Prepara la bozza», js/177);
//   ✅ Fatte      — fatture e note di credito emesse SENZA rate scadute da
//                   incassare (ultime 100), col pagamento e lo stato SDI
//                   (stato_sdi di sql/308: lo scrive solo il collegamento
//                   Aruba; finché non c'è: «esito non ancora arrivato»);
//   ⏰ Scadute    — una riga per FATTURA emessa con almeno una rata scaduta
//                   e non pagata (rata aperta, insoluta o sollecitata con
//                   residuo, come gli insoluti di js/45); le rate in RiBa
//                   (in attesa dell'esito della banca) non contano. Il
//                   lavoro sulle singole rate resta nei riquadri di sotto.
// Sotto restano come prima scadenze e incassi (js/44), provvigioni (js/146,
// titolare), RiBa e insoluti/solleciti (js/45); l'elenco di prima con i
// filtri (stato, tipo, ricerca) sta in «▾ Tutte le fatture con i filtri».
// Gli altri ruoli (commerciale, contabile): pagina come prima.
// Ogni fonte si accende solo col suo SQL (verifica… già presenti).
// =====================================================================

const RUOLI_FATTURE_A_GRUPPI = ['segreteria', 'titolare'];
const FATTURE_EMESSE_MOSTRATE = 100;
const FZ = { righe: null, giro: 0 };

function fattureAGruppi() {
  return typeof ROLE !== 'undefined' && RUOLI_FATTURE_A_GRUPPI.includes(ROLE);
}

// Scheletro dei gruppi e «Tutte le fatture con i filtri» (una volta sola)
function preparaPaginaFattureAGruppi() {
  const pg = ge('pg-fatture');
  if (!pg) return null;
  let gruppi = ge('fat-gruppi');
  if (!gruppi) {
    gruppi = document.createElement('div');
    gruppi.id = 'fat-gruppi';
    gruppi.style.marginBottom = '20px';
    gruppi.innerHTML =
      '<div class="sb"><input type="search" id="fat-gruppi-cerca" placeholder="🔍 Cerca cliente, numero, commessa..." oninput="filtraFattureAGruppi()"></div>' +
      '<div id="fat-gruppi-esito" style="margin:-6px 0 12px;font-size:13px;color:var(--m)"></div>' +
      '<div id="fat-gruppi-carica"><div class="load">Caricamento...</div></div>' +
      '<div class="rap-section" id="fz-tit-dafare" style="margin-top:20px;display:none"></div>' +
      '<div id="fz-dafare" style="display:none"><div id="fz-dafare-righe"></div><div id="fz-schede-posto"></div>' +
        '<div id="fz-tit-bozze" style="font-size:14px;font-weight:700;margin:14px 0 8px;display:none"></div><div id="fz-bozze"></div></div>' +
      '<div class="rap-section" id="fz-tit-fatte" style="margin-top:20px;display:none"></div><div id="fz-fatte" style="display:none"></div>' +
      '<div class="rap-section" id="fz-tit-scadute" style="margin-top:20px;display:none"></div><div id="fz-scadute" style="display:none"></div>';
    const testa = pg.querySelector('.sh');
    pg.insertBefore(gruppi, testa ? testa.nextSibling : pg.firstChild);
    // Il riquadro delle schede da fatturare (js/43) va nel gruppo «Da fare»
    const schede = ge('fat-schede-box');
    if (schede) ge('fz-schede-posto').appendChild(schede);
  }
  if (!ge('fat-tutte')) {
    const filtri = ge('fat-fil-stato') && ge('fat-fil-stato').closest('.card');
    const corpo = ge('fat-body');
    const tutte = document.createElement('details');
    tutte.id = 'fat-tutte';
    tutte.style.marginTop = '20px';
    tutte.innerHTML = '<summary class="rap-section" style="cursor:pointer;list-style:none">▾ Tutte le fatture con i filtri</summary>' +
      '<div style="font-size:12px;color:var(--m);margin:6px 0 10px">Bozze, emesse, annullate e note di credito: scegli stato e tipo o cerca.</div>';
    pg.appendChild(tutte);
    if (filtri) tutte.appendChild(filtri);
    if (corpo) tutte.appendChild(corpo);
  }
  return gruppi;
}

// ── Righe ────────────────────────────────────────────────────────────────
function rigaFz(o) {
  // o: { icona, titolo, sotto, bottoni, cerca, bordo }
  return {
    cerca: (o.cerca || '').toLowerCase(),
    html: '<div class="card" style="margin-bottom:10px' + (o.bordo ? ';border-left:4px solid ' + o.bordo : '') + '">' +
      '<div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;flex-wrap:wrap">' +
      '<div style="min-width:0;overflow-wrap:anywhere"><div style="font-size:14px;font-weight:700">' + o.icona + ' ' + o.titolo + '</div>' +
      '<div style="font-size:12px;color:var(--m);margin-top:3px">' + o.sotto + '</div></div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap">' + (o.bottoni || '') + '</div></div></div>'
  };
}

function rigaErroreFz(cosa, msg) {
  return { cerca: '', html: '<div class="al2 e" style="margin-bottom:10px">' + esc(cosa) + ': ' + esc(msg || 'errore di lettura') + '</div>' };
}

function clienteFattura(f) { return f.snap_ragione_sociale || (f.clienti && f.clienti.ragione_sociale) || '—'; }
function dataDaIstante(t) { return t ? fd(dataLocaleISO(new Date(t))) : ''; }

// ── 📋 Da fare ───────────────────────────────────────────────────────────
async function fzAnticipiDaFatturare() {
  if (typeof verificaAnticipoPreventivoDisponibile !== 'function' || !(await verificaAnticipoPreventivoDisponibile())) return [];
  const conFattura = typeof verificaFatturaAnticipoDisponibile === 'function' && (await verificaFatturaAnticipoDisponibile());
  const { data, error } = await db.from('preventivi')
    .select('id,numero,totale_imponibile,anticipo_tipo,anticipo_valore,esito_registrato_il,' + (conFattura ? 'anticipo_fattura_numero,' : '') + 'clienti(ragione_sociale)')
    .eq('stato', 'in_attesa_anticipo').order('esito_registrato_il', { ascending: true });
  if (error) return [rigaErroreFz('Anticipi da fatturare', error.message)];
  const emissione = typeof verificaFattureEmissione === 'function' && (await verificaFattureEmissione());
  const puo = typeof puoRegistrareAccreditoAnticipo !== 'function' || puoRegistrareAccreditoAnticipo();
  return (data || []).filter(function(p) { return !p.anticipo_fattura_numero; }).map(function(p) {
    const cli = (p.clienti && p.clienti.ragione_sociale) || '—';
    const importo = importoAnticipoPreventivo(p.anticipo_tipo, p.anticipo_valore, p.totale_imponibile);
    return rigaFz({
      icona: '💶', titolo: 'Anticipo · Preventivo n. ' + esc(String(p.numero || '—')) + ' · ' + esc(cli), bordo: '#EF9F27',
      sotto: 'Anticipo ' + esc(euroPreventivo(importo)) + ' + IVA' +
        (p.esito_registrato_il ? ' · accettato il ' + esc(dataDaIstante(p.esito_registrato_il)) : '') +
        (emissione ? '' : ' · la fattura d\'anticipo si registra dalla dashboard'),
      bottoni: emissione && puo
        ? '<button class="btn sm p" data-id="' + esc(p.id) + '" onclick="apriEmissioneAnticipo(this.dataset.id)">🧾 Emetti fattura d\'anticipo</button>'
        : '<button class="btn sm" onclick="gotoPage(\'dashboard\')">📊 Dashboard</button>',
      cerca: [cli, 'anticipo preventivo', p.numero].join(' ')
    });
  });
}

async function fzFattureFinali() {
  if (typeof verificaStatiCommessaDisponibili !== 'function' || !(await verificaStatiCommessaDisponibili())) return [];
  if (typeof verificaFatturaFinaleDisponibile !== 'function' || !(await verificaFatturaFinaleDisponibile())) return [];
  const { data, error } = await db.from('commesse')
    .select('id,codice,titolo,clienti(ragione_sociale)')
    .eq('stato', 'fine_lavori').is('fattura_finale_numero', null)
    .order('anno', { ascending: true }).order('numero', { ascending: true });
  if (error) return [rigaErroreFz('Fatture finali', error.message)];
  return (data || []).map(function(c) {
    const cli = (c.clienti && c.clienti.ragione_sociale) || '—';
    return rigaFz({
      icona: '🏁', titolo: 'Fattura finale · Commessa ' + esc(c.codice || '') + ' · ' + esc(cli), bordo: '#7c3aed',
      sotto: (c.titolo ? esc(c.titolo) + ' · ' : '') + 'lavori finiti: nella commessa «🧾 Emetti fattura finale»',
      bottoni: canAccessPage('commessa-detail') ? '<button class="btn sm p" data-id="' + esc(c.id) + '" onclick="apriCommessaPerFatturaFinale(this)">📁 Apri la commessa</button>' : '',
      cerca: [cli, 'fattura finale commessa', c.codice, c.titolo].join(' ')
    });
  });
}

async function apriCommessaPerFatturaFinale(btn) {
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    await openCommessaDetail(btn.dataset.id);
    setTimeout(function() { const b = ge('cmd-fattura-finale'); if (b && b.innerHTML) b.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 1200);
  } finally { btn.disabled = false; }
}

async function fzBozze() {
  if (!(await verificaFattureBozze())) return [];
  const { data, error } = await db.from('fatture')
    .select('id,tipo_documento,totale,creato_il,origine,snap_ragione_sociale,clienti(ragione_sociale)')
    .is('eliminato_il', null).eq('stato', 'bozza').order('creato_il', { ascending: true }).limit(300);
  if (error) return [rigaErroreFz('Bozze', error.message)];
  const etichette = typeof ETICHETTE_ORIGINE_FATTURA !== 'undefined' ? ETICHETTE_ORIGINE_FATTURA : {};
  return (data || []).map(function(f) {
    const cli = clienteFattura(f);
    const origine = etichette[f.origine] || (f.origine === 'scheda' ? '📋 Scheda di lavoro' : '');
    return rigaFz({
      icona: '✏️', titolo: (f.tipo_documento === 'nota_credito' ? 'Nota di credito' : 'Bozza di fattura') + ' · ' + esc(cli),
      sotto: [origine ? esc(origine) : '', 'preparata il ' + esc(dataDaIstante(f.creato_il)), esc(euroBuono(f.totale)), 'senza numero'].filter(Boolean).join(' · '),
      bottoni: '<button class="btn sm p" data-id="' + esc(f.id) + '" onclick="apriFattura(this.dataset.id)">' + (puoScrivereBozze() ? '✏️ Apri la bozza' : 'Vedi') + '</button>',
      cerca: [cli, 'bozza', origine].join(' ')
    });
  });
}

// ── ✅ Fatte e ⏰ Scadute ───────────────────────────────────────────────
// Rate scadute e non pagate per fattura (stesso criterio degli insoluti di
// js/45: aperta scaduta, insoluta o sollecitata, con residuo; in RiBa no).
async function fzRateScadute() {
  if (typeof verificaFattureEmissione !== 'function' || !(await verificaFattureEmissione())) return {};
  const oggi = dataLocaleISO();
  const r = await leggiTuttePagine(function() {
    return db.from('fatture_scadenze')
      .select('id,fattura_id,data_scadenza,importo,importo_pagato,stato,fatture!inner(stato,eliminato_il)')
      .eq('fatture.stato', 'emessa').is('fatture.eliminato_il', null)
      .or('stato.in.(insoluta,sollecitata),and(stato.eq.aperta,data_scadenza.lt.' + oggi + ')')
      .order('data_scadenza', { ascending: true });
  }, 3000);
  if (r.errore) throw r.errore;
  const per = {};
  r.righe.forEach(function(s) {
    const residuo = residuoRata(s);
    if (residuo <= 0) return;
    const x = per[s.fattura_id] = per[s.fattura_id] || { rate: 0, residuo: 0, prima: s.data_scadenza, insoluta: false, sollecitata: false };
    x.rate++;
    x.residuo = arrotonda2(x.residuo + residuo);
    if (s.data_scadenza < x.prima) x.prima = s.data_scadenza;
    if (s.stato === 'insoluta') x.insoluta = true;
    if (s.stato === 'sollecitata') x.sollecitata = true;
  });
  return per;
}

async function fzEmesseEScadute() {
  const sdi = typeof verificaCampiFiscali === 'function' && (await verificaCampiFiscali());
  const colonne = 'id,numero,tipo_documento,data_emissione,totale,stato_pagamento,snap_ragione_sociale,' + (sdi ? 'stato_sdi,stato_sdi_il,' : '') + 'clienti(ragione_sociale)';
  const [re, scad] = await Promise.all([
    db.from('fatture').select(colonne).is('eliminato_il', null).eq('stato', 'emessa')
      .order('data_emissione', { ascending: false }).order('creato_il', { ascending: false }).limit(FATTURE_EMESSE_MOSTRATE),
    fzRateScadute()
  ]);
  if (re.error) return { fatte: [rigaErroreFz('Fatture emesse', re.error.message)], scadute: [] };
  const lette = {};
  (re.data || []).forEach(function(f) { lette[f.id] = f; });
  // Fatture con rate scadute più vecchie delle ultime 100: si leggono a parte
  const mancano = Object.keys(scad).filter(function(id) { return !lette[id]; });
  if (mancano.length) {
    const rm = await leggiABlocchi(mancano, function(b) { return db.from('fatture').select(colonne).in('id', b); });
    (rm.righe || []).forEach(function(f) { lette[f.id] = f; });
  }
  const oggi = dataLocaleISO();
  const testoSdi = function(f) {
    if (!sdi) return '';
    return f.stato_sdi
      ? ' · 📨 SDI: <b>' + esc(f.stato_sdi) + '</b>' + (f.stato_sdi_il ? ' del ' + esc(dataDaIstante(f.stato_sdi_il)) : '')
      : ' · 📨 SDI: esito non ancora arrivato';
  };
  const titoloFattura = function(f) {
    const nc = f.tipo_documento === 'nota_credito';
    return (nc ? 'Nota di credito' : 'Fattura') + ' n. ' + esc(f.numero || '—') + ' · ' + esc(clienteFattura(f));
  };
  const fatte = (re.data || []).filter(function(f) { return !scad[f.id]; }).map(function(f) {
    const nc = f.tipo_documento === 'nota_credito';
    return rigaFz({
      icona: nc ? '🔁' : '📤', titolo: titoloFattura(f),
      sotto: 'del ' + esc(fd(f.data_emissione)) + ' · ' + esc(euroBuono(f.totale)) + ' ' + bsPag(f.stato_pagamento) + testoSdi(f),
      bottoni: '<button class="btn sm" data-id="' + esc(f.id) + '" onclick="apriFattura(this.dataset.id)">Vedi</button>',
      cerca: [clienteFattura(f), f.numero, nc ? 'nota di credito' : 'fattura', f.stato_sdi || ''].join(' ')
    });
  });
  const scadute = Object.keys(scad).filter(function(id) { return lette[id]; })
    .sort(function(a, b) { return scad[a].prima < scad[b].prima ? -1 : 1; })
    .map(function(id) {
      const f = lette[id], x = scad[id];
      const giorni = giorniTraISO(x.prima, oggi);
      const stato = x.insoluta ? '<span class="bx berr">Insoluta</span>' : x.sollecitata ? '<span class="bx berr">Sollecitata</span>' : '';
      return rigaFz({
        icona: '⏰', titolo: titoloFattura(f), bordo: 'var(--r)',
        sotto: 'Scaduta da ' + giorni + (giorni === 1 ? ' giorno' : ' giorni') + ' (dal ' + esc(fd(x.prima)) + ') · da incassare <b>' + esc(euroBuono(x.residuo)) + '</b>' +
          (x.rate > 1 ? ' in ' + x.rate + ' rate' : '') + ' ' + stato + testoSdi(f),
        bottoni: '<button class="btn sm" data-id="' + esc(f.id) + '" onclick="apriFattura(this.dataset.id)">Vedi</button>' +
          (ge('fat-solleciti-box') ? '<button class="btn sm warn" onclick="vaiAgliInsoluti()">📣 Insoluti e solleciti</button>' : ''),
        cerca: [clienteFattura(f), f.numero, 'scaduta', x.insoluta ? 'insoluta' : '', x.sollecitata ? 'sollecitata' : ''].join(' ')
      });
    });
  return { fatte: fatte, scadute: scadute };
}

function vaiAgliInsoluti() {
  const b = ge('fat-solleciti-box');
  if (!b) return;
  const d = b.querySelector('details');
  if (d) d.open = true;
  b.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ── Disegno ─────────────────────────────────────────────────────────────
async function caricaFattureAGruppi() {
  if (!ge('fat-gruppi')) return;
  const giro = ++FZ.giro;
  const prendi = async function(f, cosa, vuoto) {
    try { return await f(); } catch (e) { console.warn('Fatture a gruppi (' + cosa + '):', e); return vuoto(rigaErroreFz(cosa, e.message)); }
  };
  const lista = function(err) { return [err]; };
  const [finali, anticipi, bozze, es, rate] = await Promise.all([
    prendi(fzFattureFinali, 'Fatture finali', lista), prendi(fzAnticipiDaFatturare, 'Anticipi da fatturare', lista),
    prendi(fzBozze, 'Bozze', lista), prendi(fzEmesseEScadute, 'Fatture emesse', function(err) { return { fatte: [err], scadute: [] }; }),
    // F22.5 (sql/361, js/177): rate del canone da fatturare entro 15 giorni, senza buono
    typeof fzRateCanone === 'function' ? prendi(fzRateCanone, 'Rate del canone', lista) : Promise.resolve([])
  ]);
  if (giro !== FZ.giro) return;
  FZ.righe = { dafare: finali.concat(anticipi, rate), bozze: bozze, fatte: es.fatte, scadute: es.scadute };
  const c = ge('fat-gruppi-carica');
  if (c) c.innerHTML = '';
  filtraFattureAGruppi();
}

// Una lista corta che ricorda se «Mostra tutti» era aperto
function disegnaListaFz(id, righe) {
  const el = ge(id);
  if (!el) return;
  const d = el.querySelector('details[data-lista-resto]');
  const aperto = !!(d && d.open);
  el.innerHTML = listaCorta(righe.map(function(r) { return r.html; }), 5);
  const n = el.querySelector('details[data-lista-resto]');
  if (n && aperto) n.open = true;
}

function mostraFz(id, si) { const el = ge(id); if (el) el.style.display = si ? '' : 'none'; }

// Schede da fatturare (riquadro di js/43): righe che passano la ricerca
function filtraSchedeBoxFz(cerca) {
  const box = ge('fat-schede-box');
  if (!box || box.style.display === 'none') return null;
  const righe = Array.from(box.querySelectorAll('details > div[style*="border-top"]'));
  let n = 0;
  righe.forEach(function(r) {
    const si = !cerca || (r.textContent || '').toLowerCase().indexOf(cerca) !== -1;
    r.style.display = si ? '' : 'none';
    if (si) n++;
  });
  if (cerca && n) { const d = box.querySelector('details'); if (d) d.open = true; }
  return n;
}

function filtraFattureAGruppi() {
  if (!FZ.righe) return;
  const cerca = (v('fat-gruppi-cerca') || '').toLowerCase().trim();
  const passa = function(r) { return !cerca || r.cerca.indexOf(cerca) !== -1; };
  const dafare = FZ.righe.dafare.filter(passa), bozze = FZ.righe.bozze.filter(passa);
  const fatte = FZ.righe.fatte.filter(passa), scadute = FZ.righe.scadute.filter(passa);
  const schede = filtraSchedeBoxFz(cerca);
  const nDaFare = dafare.length + bozze.length + (schede || 0);
  const titolo = function(id, testo, n) { const el = ge(id); if (el) el.innerHTML = testo + ' <span style="color:var(--m)">(' + n + ')</span>'; };

  // 📋 Da fare: sempre visibile se c'è il riquadro delle schede (resta come prima)
  titolo('fz-tit-dafare', '📋 Da fare', nDaFare);
  disegnaListaFz('fz-dafare-righe', dafare);
  const schedeVisibili = schede !== null && (!cerca || schede > 0);
  mostraFz('fz-schede-posto', schedeVisibili);
  const conDaFare = nDaFare > 0 || schedeVisibili;
  mostraFz('fz-tit-dafare', conDaFare); mostraFz('fz-dafare', conDaFare);
  titolo('fz-tit-bozze', '✏️ In bozza', bozze.length);
  disegnaListaFz('fz-bozze', bozze);
  mostraFz('fz-tit-bozze', bozze.length > 0);

  titolo('fz-tit-fatte', '✅ Fatte', fatte.length);
  disegnaListaFz('fz-fatte', fatte);
  if (fatte.length && FZ.righe.fatte.length + FZ.righe.scadute.length >= FATTURE_EMESSE_MOSTRATE) {
    ge('fz-fatte').insertAdjacentHTML('beforeend', '<div style="font-size:11px;color:var(--m);margin-top:6px">Le ultime ' + FATTURE_EMESSE_MOSTRATE + ' emesse: le altre in «▾ Tutte le fatture con i filtri».</div>');
  }
  mostraFz('fz-tit-fatte', fatte.length > 0); mostraFz('fz-fatte', fatte.length > 0);

  titolo('fz-tit-scadute', '⏰ Scadute', scadute.length);
  disegnaListaFz('fz-scadute', scadute);
  mostraFz('fz-tit-scadute', scadute.length > 0); mostraFz('fz-scadute', scadute.length > 0);

  const trovate = nDaFare + fatte.length + scadute.length;
  const esito = ge('fat-gruppi-esito');
  if (esito) esito.textContent = cerca ? (trovate ? trovate + (trovate === 1 ? ' risultato' : ' risultati') : 'Nessun risultato per «' + cerca + '»')
    : (!trovate && !schedeVisibili ? '🎉 Niente da fatturare e nessuna fattura emessa.' : '');
}

// ── Aggancio alla pagina Fatture ─────────────────────────────────────────
const loadFatturePrimaGruppi = loadFatture;
loadFatture = async function() {
  const r = await loadFatturePrimaGruppi.apply(this, arguments);
  try {
    if (!fattureAGruppi() || !preparaPaginaFattureAGruppi()) return r;
    // I filtri dell'elenco (fat-fil-…) ricaricano solo l'elenco
    const attivo = document.activeElement && /^fat-fil-/.test(document.activeElement.id || '');
    if (!attivo || !FZ.righe) await caricaFattureAGruppi();
    else filtraFattureAGruppi();
  } catch (e) { console.warn('Fatture a gruppi:', e); }
  return r;
};
