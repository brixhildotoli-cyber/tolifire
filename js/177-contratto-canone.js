// =====================================================================
// js/177-contratto-canone.js — F22.5 Contratto di manutenzione (sql/361;
// decisioni di Toli D1, D16, E9). Caricare dopo js/39, 43, 54, 58, 60, 139,
// 176 e prima di js/19-init.js.
//
// Tutto su clienti_periodicita (D1). Nella scheda del cliente, tab
// Periodicità, sotto il contratto (perio-contratto-extra di js/39):
//   - «💶 Fatturazione del contratto»: modalità (a intervento dal buono, come
//     prima / a canone con le rate / misto), rate (mensile ... annuale),
//     canone annuo e il CALCOLO: presidi × controlli all'anno × prezzo per
//     controllo + uscite all'anno × (quota di giro se la sede è in un giro
//     fisso, altrimenti il diritto di uscita D intero). D lo dà calcola_uscita
//     (sql/114) dai km della sede: in salvataggio si chiede al database; senza
//     sql/114 si scrive a mano. Quota di giro = D / quota_giro_divisore con il
//     minimo quota_giro_minima (Regole). Oltre giro_fisso_oltre_km (60 km) il
//     calendario del giro va nel contratto (avviso giallo se manca).
//     Clausole (adeguamento, penale di annullamento, attesa, spese di accesso,
//     quota di giro condizionata): spunte, se ne manca una solo AVVISO giallo.
//     Sede oltre km_limite_contratti (300 km) dalla base: avviso rosso e
//     CONFERMA al salvataggio (vincolo di Erika: nessun blocco nuovo, l'unico
//     blocco della task è il contratto scaduto).
//     Scrivono titolare e segreteria (il database rifiuta gli altri); il
//     rappresentante vede, il capo tecnico vede solo la modalità.
//   - Rate del canone (rate_canone): nascono da sole salvando un contratto a
//     canone (genera_rate_canone; avviso al capo tecnico), «🔄 Rigenera le
//     rate», «🧾 Prepara la bozza» (crea_bozza_rata_canone, poi la bozza si
//     apre come le altre in js/43). Le rate da fatturare entro 15 giorni
//     stanno anche in Fatture, gruppo «📋 Da fare» (js/176).
//   - Blocco del contratto scaduto (E9): riquadro con lo stato
//     (contratto_bloccato), «🔓 Sblocca» per il titolare (fino al, motivo) e
//     «🙋 Chiedi lo sblocco al titolare» per segreteria, capo tecnico e
//     rappresentante (decisione nella pagina Decisioni, approvata = sblocco
//     per i giorni della tolleranza).
// Disdetta anticipata con la data di fine (registra_disdetta_contratto) e
// cicli annullati: js/39 (finestra del rinnovo) e js/08 (piano).
// Senza sql/361 (regola giro_fisso_oltre_km assente) nessun riquadro e
// nessuna richiesta in più: tutto come prima.
// =====================================================================

const RUOLI_CANONE_SCRIVE = ['titolare', 'segreteria'];
const RUOLI_SBLOCCO_RICHIESTA = ['segreteria', 'capo_tecnico', 'rappresentante'];
const RUOLI_BLOCCO_LEGGE = ['titolare', 'segreteria', 'capo_tecnico', 'commerciale', 'contabile', 'rappresentante'];
const RUOLI_RATE_LEGGE = ['titolare', 'segreteria', 'contabile', 'rappresentante'];
const MODALITA_FATTURAZIONE = {
  intervento: 'A intervento (dal buono di lavoro)',
  canone: 'A canone (rate, anche senza buono)',
  misto: 'Misto: canone più gli extra dal buono'
};
const PERIODICITA_CANONE = { mensile: 'Mensile', bimestrale: 'Bimestrale', trimestrale: 'Trimestrale', semestrale: 'Semestrale', annuale: 'Annuale' };
const CANONE_REGOLE_BASE = { giro_fisso_oltre_km: 60, tolleranza_contratto_gg: 30, quota_giro_divisore: 4, quota_giro_minima: 15, km_limite_contratti: 300,
  clausola_adeguamento_perc: 5, clausola_adeguamento_preavviso_gg: 30, annullamento_penale_ore: 24, attesa_compresa_min: 10, giro_minimo_clienti: 4 };
const CANONE = { cliId: null, perio: null, sedi: [], dDb: null, importoAuto: true, cambiato: false, generare: false };

function canoneContrattoPronto() {
  return !!(typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe.giro_fisso_oltre_km);
}
function puoScrivereCanone() { return RUOLI_CANONE_SCRIVE.includes(ROLE); }
function vedePrezziCanone() { return typeof canSeePrezzi === 'function' && canSeePrezzi(); }
function regolaCanone(chiave) {
  const riga = typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe ? REGOLE_STATO.righe[chiave] : null;
  const n = riga && typeof numeroRegola === 'function' ? numeroRegola(riga.valore) : null;
  return n !== null ? n : CANONE_REGOLE_BASE[chiave];
}
function numeroCanone(x) {
  if (x === null || x === undefined) return null;
  const t = String(x).trim().replace(/\s/g, '').replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return isFinite(n) ? n : NaN;
}
function r2Canone(x) { return Math.round((Number(x) || 0) * 100) / 100; }
function testoKmCanone(n) { return (Number(n) || 0).toLocaleString('it-IT', { maximumFractionDigits: 1 }); }

const CLAUSOLE_CONTRATTO = [
  ['adeguamento', 'Adeguamento dei prezzi', function() { return 'se un costo sale oltre il ' + regolaCanone('clausola_adeguamento_perc') + '%, con ' + regolaCanone('clausola_adeguamento_preavviso_gg') + ' giorni di preavviso'; }],
  ['penale_annullamento', 'Penale di annullamento', function() { return 'il cliente che annulla con meno di ' + regolaCanone('annullamento_penale_ore') + ' ore di preavviso paga la visita'; }],
  ['attesa', 'Attesa', function() { return regolaCanone('attesa_compresa_min') + ' minuti compresi, poi a quarti d\'ora'; }],
  ['spese_accesso', 'Spese di accesso', function() { return 'ZTL, parcheggio, badge e accompagnatore a carico del cliente'; }],
  ['quota_giro', 'Quota di giro condizionata', function() { return 'la quota di giro vale se il giro parte (almeno ' + regolaCanone('giro_minimo_clienti') + ' clienti), altrimenti il diritto di uscita intero'; }]
];

// ── Scheda del cliente: aggancio a js/39 ──────────────────────────────────
(function() {
  if (typeof caricaContrattoManutenzione !== 'function') return;
  const prima = caricaContrattoManutenzione;
  caricaContrattoManutenzione = async function(cliId, perio) {
    const r = await prima.apply(this, arguments);
    try { await caricaCanoneContratto(cliId, perio); } catch (e) { console.warn('Canone del contratto:', e); }
    return r;
  };
})();
(function() {
  if (typeof completaPayloadContratto !== 'function') return;
  const prima = completaPayloadContratto;
  completaPayloadContratto = async function(payload) {
    const ok = await prima.apply(this, arguments);
    if (!ok) return ok;
    try { return await completaPayloadCanone(payload); } catch (e) { console.warn('Canone del contratto:', e); toast('Canone non salvato: ' + e.message, 'err'); return false; }
  };
})();

async function caricaCanoneContratto(cliId, perio) {
  const box = ge('perio-contratto-extra');
  if (!box || !canoneContrattoPronto()) return;
  perio = perio || {};
  CANONE.cliId = cliId; CANONE.perio = perio; CANONE.dDb = null; CANONE.cambiato = false; CANONE.generare = false;
  const vecchio = ge('perio-canone-box');
  if (vecchio) vecchio.remove();
  const vb = ge('perio-blocco-box');
  if (vb) vb.remove();
  box.insertAdjacentHTML('beforeend', '<div id="perio-blocco-box" style="margin-top:12px"></div><div id="perio-canone-box" style="margin-top:14px;padding-top:12px;border-top:0.5px solid var(--bo)"></div>');
  if (perio.id && RUOLI_BLOCCO_LEGGE.includes(ROLE)) caricaBloccoContratto(cliId).catch(function(e) { console.warn('Blocco del contratto:', e); });
  if (!Object.prototype.hasOwnProperty.call(perio, 'modalita_fatturazione') && perio.id) return;
  const { data: sedi } = await db.from('sedi_cliente').select('*').eq('cliente_id', cliId).order('principale', { ascending: false });
  CANONE.sedi = sedi || [];
  disegnaCanoneContratto();
  if (perio.id && RUOLI_RATE_LEGGE.includes(ROLE) && vedePrezziCanone()) caricaRateCanone(perio.id).catch(function(e) { console.warn('Rate del canone:', e); });
}

// F22.15: un abbonamento torna contratto normale (a intervento, a canone, misto); si salva con «💾 Salva» come sempre
function cambiaModalitaDaAbbonamento(sel) {
  const modo = sel.value;
  if (modo === 'abbonamento') return;
  if (!confirm('Il contratto smette di essere un abbonamento annuo della sede e diventa «' + (MODALITA_FATTURAZIONE[modo] || modo) + '».\n' +
      'Niente più rinnovo tacito dell\'abbonamento né visite messe da sole nei giri; le fatture già fatte restano.\n' +
      'Controlla i dati del contratto e premi «💾 Salva» per confermare.\n\nContinuare?')) { sel.value = 'abbonamento'; return; }
  CANONE.perio = Object.assign({}, CANONE.perio || {}, { modalita_fatturazione: modo });
  disegnaCanoneContratto();
  if (typeof aggiornaCanoneContratto === 'function') aggiornaCanoneContratto();
  if (typeof sorvegliaDurataAbbonamento === 'function') sorvegliaDurataAbbonamento();
  if (CANONE.perio.id && RUOLI_RATE_LEGGE.includes(ROLE) && vedePrezziCanone()) caricaRateCanone(CANONE.perio.id).catch(function(e) { console.warn('Rate del canone:', e); });
}

function disegnaCanoneContratto() {
  const el = ge('perio-canone-box');
  if (!el) return;
  const p = CANONE.perio || {};
  const scrive = puoScrivereCanone();
  const prezzi = vedePrezziCanone();
  const dis = scrive ? '' : ' disabled';
  const modo = p.modalita_fatturazione || 'intervento';
  let h = '<div style="font-size:14px;font-weight:600;margin-bottom:8px">💶 Fatturazione del contratto</div>';
  // F22.15 (sql/370): abbonamento annuo della sede = una rata annuale; prezzo e rinnovo nel riquadro dell'abbonamento (js/39)
  if (modo === 'abbonamento') {
    h += '<div style="font-size:13px"><b>Abbonamento annuo della sede</b>: una fattura annuale anticipata' + (prezzi ? ' (la rata qui sotto)' : '') + '.</div>' +
      '<div style="font-size:12px;color:var(--m);margin-top:4px">Le 2 visite dell\'anno non si fatturano dal buono: solo gli estintori oltre quelli compresi e i lavori extra. Prezzo, rinnovo e PDF nel riquadro «📦 Abbonamento annuo della sede».</div>';
    // titolare e segreteria possono rimettere il contratto a intervento o a canone (menu come per gli altri contratti)
    if (scrive && prezzi) {
      h += '<div class="f" style="margin-top:8px"><label for="perio-modalita-abbonamento">Modalità di fatturazione</label><select id="perio-modalita-abbonamento" style="width:100%" onchange="cambiaModalitaDaAbbonamento(this)">' +
        '<option value="abbonamento" selected>Abbonamento annuo della sede</option>' +
        Object.keys(MODALITA_FATTURAZIONE).map(function(k) { return '<option value="' + k + '">' + esc(MODALITA_FATTURAZIONE[k]) + '</option>'; }).join('') + '</select></div>';
    }
    h += '<div id="perio-rate-box" style="margin-top:10px"></div>';
    el.innerHTML = h;
    return;
  }
  if (!prezzi) {
    h += '<div style="font-size:13px"><b>' + esc(MODALITA_FATTURAZIONE[modo] || modo) + '</b></div>' +
      (modo !== 'intervento' ? '<div style="font-size:12px;color:var(--m);margin-top:4px">Le manutenzioni ordinarie del contratto si fatturano con le rate del canone, non dal buono.' +
        (modo === 'misto' ? ' I lavori extra si segnano nel buono come sempre.' : '') + '</div>' : '');
    el.innerHTML = h;
    return;
  }
  const d = p.canone_dettaglio || {};
  const opz = Object.keys(MODALITA_FATTURAZIONE).map(function(k) { return '<option value="' + k + '"' + (k === modo ? ' selected' : '') + '>' + esc(MODALITA_FATTURAZIONE[k]) + '</option>'; }).join('');
  h += '<div class="f"><label for="perio-modalita">Modalità di fatturazione</label><select id="perio-modalita" style="width:100%" onchange="aggiornaCanoneContratto()"' + dis + '>' + opz + '</select></div>';
  h += '<div id="perio-canone-campi">';
  const per = p.canone_periodicita || 'trimestrale';
  h += '<div class="fr"><div class="f"><label for="perio-canone-periodicita">Rate del canone</label><select id="perio-canone-periodicita" style="width:100%"' + dis + ' onchange="aggiornaCanoneContratto()">' +
    Object.keys(PERIODICITA_CANONE).map(function(k) { return '<option value="' + k + '"' + (k === per ? ' selected' : '') + '>' + PERIODICITA_CANONE[k] + '</option>'; }).join('') + '</select></div>' +
    '<div class="f"><label for="perio-canone-importo">Canone annuo (€ senza IVA)</label><input type="number" id="perio-canone-importo" min="0" step="0.01" inputmode="decimal" placeholder="Dal calcolo"' +
    ' value="' + (p.canone_importo !== null && p.canone_importo !== undefined ? esc(String(Number(p.canone_importo))) : '') + '"' + dis + ' oninput="CANONE.importoAuto=false;aggiornaCanoneContratto()"></div></div>';

  // Calcolo
  const sedeSel = d.sede_id || (CANONE.sedi[0] && CANONE.sedi[0].id) || '';
  const sedeOpz = CANONE.sedi.map(function(s) {
    return '<option value="' + esc(s.id) + '"' + (s.id === sedeSel ? ' selected' : '') + '>' + esc((s.nome || s.tipo || 'Sede') + (s.citta ? ' · ' + s.citta : '')) + '</option>';
  }).join('');
  const sede = CANONE.sedi.find(function(s) { return s.id === sedeSel; }) || {};
  const km = d.km !== undefined && d.km !== null ? d.km : (sede.km_base ?? '');
  const minuti = d.durata_min !== undefined && d.durata_min !== null ? d.durata_min : (sede.durata_base_min ?? '');
  const giro = d.giro_fisso !== undefined ? !!d.giro_fisso : !!sede.zona_giro;
  const dAuto = typeof dirittoUscitaPronto === 'function' && dirittoUscitaPronto();
  h += '<details id="perio-canone-calcolo" open style="background:var(--bg);border-radius:var(--rs);padding:10px;margin:6px 0 10px"><summary style="cursor:pointer;font-size:13px;font-weight:600">🧮 Calcolo del canone</summary>' +
    '<div style="font-size:12px;color:var(--m);margin:6px 0">Presidi previsti × controlli all\'anno × prezzo per controllo, più le uscite all\'anno × il diritto di uscita (o la quota di giro se la sede è in un giro fisso).</div>' +
    '<div id="perio-canone-righe"></div>' +
    '<div class="fr"><div class="f"><label for="perio-canone-uscite">Uscite all\'anno</label><input type="number" id="perio-canone-uscite" min="0" max="365" step="1" inputmode="numeric" value="' + esc(d.uscite !== undefined && d.uscite !== null ? String(d.uscite) : '') + '" placeholder="Dai controlli"' + dis + ' oninput="aggiornaCanoneContratto()"></div>' +
    '<div class="f"><label for="perio-canone-sede">Sede delle uscite</label><select id="perio-canone-sede" style="width:100%"' + dis + ' onchange="sedeCanoneCambiata()">' + (sedeOpz || '<option value="">Nessuna sede</option>') + '</select></div></div>' +
    '<div class="fr"><div class="f"><label for="perio-canone-km">Km dalla base (solo andata)</label><input type="number" id="perio-canone-km" min="0" max="5000" step="0.1" inputmode="decimal" value="' + esc(String(km)) + '"' + dis + ' oninput="aggiornaCanoneContratto()"></div>' +
    '<div class="f"><label for="perio-canone-min">Minuti di viaggio (solo andata)</label><input type="number" id="perio-canone-min" min="0" max="6000" step="1" inputmode="numeric" value="' + esc(String(minuti)) + '"' + dis + ' oninput="aggiornaCanoneContratto()"></div>' +
    '<div class="f"><label for="perio-canone-d">Diritto di uscita D (€)</label><input type="number" id="perio-canone-d" min="0" step="0.01" inputmode="decimal" value="' + (dAuto ? '' : esc(d.d !== undefined && d.d !== null ? String(d.d) : '')) + '"' + (dAuto ? ' readonly style="background:var(--bg)" placeholder="Calcolato dai km"' : ' placeholder="Scrivilo"') + dis + ' oninput="aggiornaCanoneContratto()"></div></div>' +
    '<label style="display:flex;gap:8px;align-items:center;font-size:13px;font-weight:400;margin:2px 0 6px"><input type="checkbox" id="perio-canone-giro"' + (giro ? ' checked' : '') + dis + ' onchange="aggiornaCanoneContratto()"> La sede è in un giro fisso (quota di giro al posto del diritto di uscita)</label>' +
    '<div class="f" id="perio-canone-calendario-box"><label for="perio-canone-calendario">Calendario del giro fisso</label><input type="text" id="perio-canone-calendario" maxlength="300" placeholder="Es: 2° martedì di marzo, giugno, settembre, dicembre" value="' + esc(d.calendario_giro || '') + '"' + dis + ' oninput="aggiornaCanoneContratto()"></div>' +
    '<div id="perio-canone-conto" style="font-size:13px;margin-top:6px"></div>' +
    (scrive ? '<div style="margin-top:6px"><button class="btn sm" type="button" onclick="usaCalcoloCanone()">↧ Usa il calcolo come canone annuo</button></div>' : '') +
    '</details>';
  // Clausole
  const cl = p.clausole_contratto || {};
  h += '<div style="font-size:13px;font-weight:600;margin:4px 0">📜 Clausole del contratto</div>' +
    CLAUSOLE_CONTRATTO.map(function(c) {
      return '<label style="display:flex;gap:8px;align-items:flex-start;font-size:13px;font-weight:400;margin:3px 0"><input type="checkbox" id="perio-clausola-' + c[0] + '"' + (cl[c[0]] ? ' checked' : '') + dis + ' onchange="aggiornaCanoneContratto()" style="margin-top:3px">' +
        '<span><b>' + esc(c[1]) + '</b> <span style="color:var(--m)">· ' + esc(c[2]()) + '</span></span></label>';
    }).join('');
  h += '<div id="perio-canone-avvisi"></div>';
  h += '<div style="font-size:11px;color:var(--m);margin-top:6px">' + (scrive ? 'Si salva con "Salva periodicità": con un contratto a canone le rate nascono da sole.' : 'Li scrivono titolare e segreteria.') + '</div>';
  h += '</div><div id="perio-rate-box" style="margin-top:10px"></div>';
  el.innerHTML = h;
  CANONE.importoAuto = !(p.canone_importo !== null && p.canone_importo !== undefined);
  // i campi della frequenza e dei presidi (js/08, js/39) cambiano il calcolo
  const tab = ge('cd-periodicita');
  if (tab && !tab.dataset.canoneAscolta) {
    tab.dataset.canoneAscolta = '1';
    tab.addEventListener('input', function(e) { if (/^perio-(n-|[a-z_]+$)/.test(e.target.id || '') && !/^perio-canone|^perio-clausola|^perio-modalita/.test(e.target.id)) aggiornaCanoneContratto(); });
    tab.addEventListener('change', function(e) { if (/^perio-/.test(e.target.id || '') && !/^perio-canone|^perio-clausola|^perio-modalita/.test(e.target.id)) aggiornaCanoneContratto(); });
  }
  aggiornaCanoneContratto();
}

function sedeCanoneCambiata() {
  const s = CANONE.sedi.find(function(x) { return x.id === v('perio-canone-sede'); });
  if (s) {
    if (s.km_base !== undefined && s.km_base !== null) ge('perio-canone-km').value = s.km_base;
    if (s.durata_base_min !== undefined && s.durata_base_min !== null) ge('perio-canone-min').value = s.durata_base_min;
    if (Object.prototype.hasOwnProperty.call(s, 'zona_giro')) ge('perio-canone-giro').checked = !!s.zona_giro;
  }
  CANONE.dDb = null;
  aggiornaCanoneContratto();
}

// Il conto del canone dai campi della scheda. dDb = D confermato dal database.
function contoCanone(dDb) {
  const righe = [];
  let presidi = 0, maxCicli = 0;
  (typeof TIPI_PRESIDI !== 'undefined' ? TIPI_PRESIDI : []).forEach(function(t) {
    const freq = v('perio-' + t);
    const n = numeroCanone(v('perio-n-' + t));
    const mesi = freq && typeof PERIO_MESI !== 'undefined' ? PERIO_MESI[freq] : null;
    const cicli = mesi ? Math.round(12 / mesi * 100) / 100 : 0;
    if (cicli > maxCicli && (n || 0) > 0) maxCicli = cicli;
    if (!(n > 0) || !cicli) return;
    const prezzo = numeroCanone(v('perio-canone-prezzo-' + t));
    const tot = prezzo > 0 ? r2Canone(n * cicli * prezzo) : 0;
    presidi += tot;
    righe.push({ tipo: t, presidi: n, cicli: cicli, prezzo: prezzo !== null && !isNaN(prezzo) ? prezzo : null, totale: tot });
  });
  const usciteScritte = numeroCanone(v('perio-canone-uscite'));
  const uscite = usciteScritte !== null && !isNaN(usciteScritte) ? Math.round(usciteScritte) : Math.ceil(maxCicli);
  const km = numeroCanone(v('perio-canone-km'));
  const minuti = numeroCanone(v('perio-canone-min'));
  let d = null, dFonte = null, errD = null;
  if (typeof dirittoUscitaPronto === 'function' && dirittoUscitaPronto()) {
    if (dDb !== null && dDb !== undefined) { d = dDb; dFonte = 'calcola_uscita'; }
    else if (km !== null && minuti !== null && !isNaN(km) && !isNaN(minuti) && typeof calcolaUscita === 'function') {
      const sede = CANONE.sedi.find(function(s) { return s.id === v('perio-canone-sede'); }) || {};
      const c = calcolaUscita({ km: km, durata_min: minuti, tecnici: 1, ore_lavoro: 0, p_uscita: 0, p_lavoro: 0,
        pedaggi: sede.pedaggi_euro ?? null, spese_accesso: sede.spese_accesso_euro ?? 0, materiale: 0 });
      if (c.errore) errD = c.errore; else { d = c.diritto_uscita; dFonte = 'stima'; }
    } else errD = 'Scrivi km e minuti per il diritto di uscita';
  } else {
    const dm = numeroCanone(v('perio-canone-d'));
    if (dm !== null && !isNaN(dm) && dm >= 0) { d = dm; dFonte = 'a_mano'; } else errD = 'Scrivi il diritto di uscita D';
  }
  const giro = !!(ge('perio-canone-giro') && ge('perio-canone-giro').checked);
  const quota = d !== null ? r2Canone(Math.max(d / Math.max(regolaCanone('quota_giro_divisore'), 1), regolaCanone('quota_giro_minima'))) : null;
  const perUscita = d === null ? null : (giro ? quota : d);
  const usciteTot = perUscita === null ? 0 : r2Canone(uscite * perUscita);
  return {
    versione: 'sql/361', righe: righe, presidi_totale: r2Canone(presidi), uscite: uscite, sede_id: v('perio-canone-sede') || null,
    km: km !== null && !isNaN(km) ? km : null, durata_min: minuti !== null && !isNaN(minuti) ? minuti : null,
    d: d, d_fonte: dFonte, errore_d: errD, giro_fisso: giro, quota_giro: quota, per_uscita: perUscita,
    calendario_giro: (v('perio-canone-calendario') || '').trim() || null, uscite_totale: usciteTot,
    totale: r2Canone(presidi + usciteTot), oltre_limite: km !== null && km > regolaCanone('km_limite_contratti')
  };
}

function aggiornaCanoneContratto() {
  const campi = ge('perio-canone-campi');
  if (!campi) return;
  const modo = v('perio-modalita') || 'intervento';
  campi.querySelectorAll('#perio-canone-periodicita, #perio-canone-importo').forEach(function(x) { x.closest('.fr').style.display = modo === 'intervento' ? 'none' : ''; });
  const calcolo = ge('perio-canone-calcolo');
  if (calcolo) calcolo.style.display = modo === 'intervento' ? 'none' : '';
  // righe dei presidi (prezzo per controllo per tipo)
  const dett = (CANONE.perio && CANONE.perio.canone_dettaglio) || {};
  const prezziSalvati = {};
  (dett.righe || []).forEach(function(r) { prezziSalvati[r.tipo] = r.prezzo; });
  const boxRighe = ge('perio-canone-righe');
  if (boxRighe) {
    const dis = puoScrivereCanone() ? '' : ' disabled';
    const vecchi = {};
    boxRighe.querySelectorAll('input[id^="perio-canone-prezzo-"]').forEach(function(i) { vecchi[i.id] = i.value; });
    const tipi = (typeof TIPI_PRESIDI !== 'undefined' ? TIPI_PRESIDI : []).filter(function(t) { return numeroCanone(v('perio-n-' + t)) > 0 && v('perio-' + t); });
    // si ridisegna solo se cambiano presidi o frequenze (scrivendo un prezzo il campo resta)
    const firma = tipi.map(function(t) { return t + ':' + v('perio-n-' + t) + ':' + v('perio-' + t); }).join('|');
    if (boxRighe.dataset.firma !== firma) {
    boxRighe.dataset.firma = firma;
    boxRighe.innerHTML = tipi.length ? tipi.map(function(t) {
      const id = 'perio-canone-prezzo-' + t;
      const val = vecchi[id] !== undefined ? vecchi[id] : (prezziSalvati[t] ?? '');
      const mesi = PERIO_MESI[v('perio-' + t)];
      return '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px;padding:4px 0;border-bottom:0.5px solid rgba(0,0,0,.05)">' +
        '<span style="flex:1 1 180px;min-width:0">' + esc(tpl(t)) + ': <b>' + esc(v('perio-n-' + t)) + '</b> × ' + esc(String(Math.round(12 / mesi * 100) / 100)) + ' controlli/anno ×</span>' +
        '<input type="number" id="' + id + '" min="0" step="0.01" inputmode="decimal" placeholder="€ per controllo" value="' + esc(String(val)) + '" style="width:120px;font-size:12px"' + dis + ' oninput="aggiornaCanoneContratto()"></div>';
    }).join('') : '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Scrivi i presidi previsti e la frequenza dei controlli qui sotto (griglia «Frequenza controlli»): il calcolo li usa.</div>';
    }
  }
  const c = contoCanone(CANONE.dDb);
  const limiteGiro = regolaCanone('giro_fisso_oltre_km');
  const boxCal = ge('perio-canone-calendario-box');
  if (boxCal) boxCal.style.display = c.giro_fisso || (c.km !== null && c.km > limiteGiro) ? '' : 'none';
  const conto = ge('perio-canone-conto');
  if (conto) {
    const dTesto = c.d === null ? '<span style="color:var(--r)">' + esc(c.errore_d || 'D mancante') + '</span>'
      : euro(c.d) + (c.d_fonte === 'stima' ? ' (stima: il database lo conferma salvando)' : c.d_fonte === 'calcola_uscita' ? ' (dal database)' : ' (scritto a mano)');
    conto.innerHTML = '<div>Diritto di uscita D: <b>' + dTesto + '</b>' + (c.giro_fisso && c.quota_giro !== null ? ' · quota di giro <b>' + euro(c.quota_giro) + '</b> (D/' + regolaCanone('quota_giro_divisore') + ', minimo ' + euro(regolaCanone('quota_giro_minima')) + ')' : '') + '</div>' +
      '<div>Presidi: <b>' + euro(c.presidi_totale) + '</b> + uscite: ' + c.uscite + ' × ' + (c.per_uscita === null ? '—' : euro(c.per_uscita)) + ' = <b>' + euro(c.uscite_totale) + '</b></div>' +
      '<div style="font-size:14px;margin-top:4px">Canone dal calcolo: <b>' + euro(c.totale) + '</b> l\'anno + IVA</div>';
  }
  const imp = ge('perio-canone-importo');
  if (imp && CANONE.importoAuto && modo !== 'intervento' && c.totale > 0 && puoScrivereCanone()) imp.value = c.totale.toFixed(2);
  // avvisi (solo avvisi: nessun blocco)
  const avv = [];
  if (modo !== 'intervento') {
    if (c.oltre_limite) avv.push(['e', 'Sede a ' + testoKmCanone(c.km) + ' km: oltre ' + regolaCanone('km_limite_contratti') + ' km dalla base niente manutenzione ordinaria a contratto (serve una base entro ' + regolaCanone('km_limite_contratti') + ' km o un preventivo dedicato con lo sblocco del titolare). Salvando ti chiedo conferma.']);
    if (c.km !== null && c.km > limiteGiro && c.giro_fisso && !c.calendario_giro) avv.push(['w', 'Sede oltre ' + limiteGiro + ' km in un giro fisso: scrivi nel contratto il calendario del giro.']);
    if (c.km !== null && c.km > limiteGiro && !c.giro_fisso) avv.push(['i', 'Sede oltre ' + limiteGiro + ' km senza giro fisso: ogni uscita conta il diritto di uscita intero.']);
    if (c.righe.some(function(r) { return !(r.prezzo > 0); })) avv.push(['w', 'Manca il prezzo per controllo di qualche tipo di presidio.']);
    const n = numeroCanone(v('perio-canone-importo'));
    if (!(n > 0)) avv.push(['w', 'Canone annuo da scrivere: senza, le rate non nascono.']);
    else if (c.totale > 0 && Math.abs(n - c.totale) >= 0.01) avv.push(['i', 'Il canone annuo (' + euro(n) + ') è diverso dal calcolo (' + euro(c.totale) + ').']);
  }
  const mancano = CLAUSOLE_CONTRATTO.filter(function(x) { return ge('perio-clausola-' + x[0]) && !ge('perio-clausola-' + x[0]).checked; });
  if (mancano.length) avv.push(['w', 'Clausole da mettere nel contratto: ' + mancano.map(function(x) { return x[1].toLowerCase(); }).join(', ') + '.']);
  const ba = ge('perio-canone-avvisi');
  if (ba) ba.innerHTML = avv.map(function(a) { return '<div class="al2 ' + a[0] + '" style="margin-top:6px;font-size:12px">' + (a[0] === 'e' ? '⛔ ' : a[0] === 'w' ? '⚠️ ' : 'ℹ️ ') + esc(a[1]) + '</div>'; }).join('');
}

function usaCalcoloCanone() {
  const c = contoCanone(CANONE.dDb);
  if (!(c.totale > 0)) { toast('Il calcolo è a zero: scrivi prezzi e diritto di uscita', 'err'); return; }
  ge('perio-canone-importo').value = c.totale.toFixed(2);
  CANONE.importoAuto = true;
  aggiornaCanoneContratto();
}

// D dal database (calcola_uscita di sql/114) per i km scritti
async function dirittoUscitaCanoneDatabase() {
  if (!(typeof dirittoUscitaPronto === 'function' && dirittoUscitaPronto())) return null;
  const km = numeroCanone(v('perio-canone-km')), minuti = numeroCanone(v('perio-canone-min'));
  if (km === null || minuti === null || isNaN(km) || isNaN(minuti)) return null;
  const par = { p_sede_id: v('perio-canone-sede') || null, p_tecnici: 1, p_ore_lavoro: 0, p_uscita: 0, p_lavoro: 0, p_km: km, p_durata_min: minuti };
  const { data, error } = await db.rpc('calcola_uscita', par);
  if (error) { console.warn('calcola_uscita:', error.message); return null; }
  return data && data.diritto_uscita !== undefined ? Number(data.diritto_uscita) : null;
}

// Da completaPayloadContratto (js/39): i campi cambiati del canone.
async function completaPayloadCanone(payload) {
  if (!canoneContrattoPronto() || !ge('perio-modalita') || !puoScrivereCanone()) return true;
  const p = CANONE.perio || {};
  const modo = v('perio-modalita') || 'intervento';
  const nuovo = { modalita_fatturazione: modo };
  const clausole = {};
  CLAUSOLE_CONTRATTO.forEach(function(x) { const el = ge('perio-clausola-' + x[0]); if (el) clausole[x[0]] = !!el.checked; });
  nuovo.clausole_contratto = clausole;
  if (modo !== 'intervento') {
    // Il canone con le uscite si calcola salvando: D da calcola_uscita
    const dDb = await dirittoUscitaCanoneDatabase();
    if (dDb !== null) CANONE.dDb = dDb;
    const c = contoCanone(CANONE.dDb);
    if (c.oltre_limite && !confirm('La sede è a ' + testoKmCanone(c.km) + ' km dalla base: oltre ' + regolaCanone('km_limite_contratti') + ' km niente manutenzione ordinaria a contratto.\nServe una base entro ' + regolaCanone('km_limite_contratti') + ' km o un preventivo dedicato con lo sblocco del titolare.\n\nSalvare lo stesso il contratto?')) {
      return false;
    }
    const imp = ge('perio-canone-importo');
    if (imp && CANONE.importoAuto && c.totale > 0) imp.value = c.totale.toFixed(2);
    const n = numeroCanone(imp ? imp.value : '');
    if (n !== null && (isNaN(n) || n < 0 || n > 10000000)) { toast('Canone annuo non valido: un importo da 0 a 10.000.000 €', 'err'); if (imp) imp.focus(); return false; }
    nuovo.canone_importo = n === null ? null : r2Canone(n);
    nuovo.canone_periodicita = v('perio-canone-periodicita') || 'trimestrale';
    delete c.errore_d;
    c.calcolato_il = new Date().toISOString();
    nuovo.canone_dettaglio = c;
    aggiornaCanoneContratto();
  }
  const prima = {
    modalita_fatturazione: p.modalita_fatturazione || 'intervento', clausole_contratto: p.clausole_contratto || {},
    canone_importo: p.canone_importo === null || p.canone_importo === undefined ? null : Number(p.canone_importo),
    canone_periodicita: p.canone_periodicita || null
  };
  const cambiaCanone = nuovo.modalita_fatturazione !== prima.modalita_fatturazione ||
    (modo !== 'intervento' && (nuovo.canone_importo !== prima.canone_importo || nuovo.canone_periodicita !== prima.canone_periodicita));
  if (nuovo.modalita_fatturazione !== prima.modalita_fatturazione) payload.modalita_fatturazione = nuovo.modalita_fatturazione;
  if (JSON.stringify(nuovo.clausole_contratto) !== JSON.stringify(prima.clausole_contratto)) payload.clausole_contratto = nuovo.clausole_contratto;
  if (modo !== 'intervento') {
    if (nuovo.canone_importo !== prima.canone_importo) payload.canone_importo = nuovo.canone_importo;
    if (nuovo.canone_periodicita !== prima.canone_periodicita) payload.canone_periodicita = nuovo.canone_periodicita;
    payload.canone_dettaglio = nuovo.canone_dettaglio;
  }
  const dateCambiate = (payload.data_inizio_contratto || null) !== (p.data_inizio_contratto || null) || (payload.data_fine_contratto || null) !== (p.data_fine_contratto || null);
  // Le rate si (ri)fanno dopo il salvataggio: canone cambiato, date cambiate
  // con un contratto a canone, o passaggio a intervento (si annullano).
  CANONE.modo = modo;
  CANONE.generare = !!p.id ? (cambiaCanone || (modo !== 'intervento' && dateCambiate)) : modo !== 'intervento';
  return true;
}

// Da savePeriodicita (js/08), dopo il salvataggio riuscito.
async function dopoSalvataggioContratto(cliId) {
  if (!canoneContrattoPronto() || !CANONE.generare || !puoScrivereCanone()) return;
  CANONE.generare = false;
  const { data, error } = await db.rpc('genera_rate_canone', { p_cliente_id: cliId });
  if (error) { toast('Rate del canone non generate: ' + error.message, 'err'); return; }
  if (data && data.nuove > 0) toast('✅ ' + data.nuove + (data.nuove === 1 ? ' rata del canone pronta' : ' rate del canone pronte') + ' (avviso al capo tecnico)', 'ok');
  else if (data && data.annullate > 0) toast((CANONE.modo === 'intervento' ? 'Contratto a intervento: ' : 'Canone cambiato: ') + data.annullate + (data.annullate === 1 ? ' rata da fatturare annullata' : ' rate da fatturare annullate'), 'ok');
  // Già fatturato oltre il canone (es. canone abbassato dopo una rata): solo avviso
  if (data && Number(data.gia_fatturato) > Number(data.totale_contratto) + 0.005)
    toast('⚠️ Già fatturato ' + euro(Number(data.gia_fatturato)) + ', più del canone del contratto (' + euro(Number(data.totale_contratto)) + '): valuta una nota di credito', 'warn');
}

// ── Rate del canone ───────────────────────────────────────────────────────
async function caricaRateCanone(perioId) {
  const box = ge('perio-rate-box');
  if (!box) return;
  const { data, error } = await db.from('rate_canone')
    .select('id,numero,periodo_da,periodo_a,importo,stato,fattura_id,annullata_motivo,fatture(id,numero,stato,eliminato_il)')
    .eq('periodicita_id', perioId).order('periodo_da', { ascending: true }).order('creato_il', { ascending: true });
  if (error) { box.innerHTML = '<div style="font-size:12px;color:var(--m)">Rate del canone non lette: ' + esc(error.message) + '</div>'; return; }
  const p = CANONE.perio || {};
  const vive = (data || []).filter(function(r) { return r.stato !== 'annullata'; });
  const annullate = (data || []).filter(function(r) { return r.stato === 'annullata'; });
  const scrive = puoScrivereCanone();
  if (!vive.length && !annullate.length) {
    box.innerHTML = p.modalita_fatturazione && p.modalita_fatturazione !== 'intervento'
      ? '<div class="al2 w" style="font-size:12px">Nessuna rata del canone: controlla canone annuo, rate e date del contratto' + (scrive ? ' e premi <b>🔄 Genera le rate</b>.' : '.') + '</div>' +
        (scrive ? '<button class="btn sm" style="margin-top:6px" data-cli="' + esc(p.cliente_id) + '" onclick="rigeneraRateCanone(this)">🔄 Genera le rate</button>' : '')
      : '';
    return;
  }
  const oggi = dataLocaleISO();
  const riga = function(r) {
    const f = r.fatture;
    const fatValida = f && !f.eliminato_il && f.stato !== 'annullata';
    let stato;
    if (r.stato === 'annullata') stato = '<span class="bx bgray">annullata</span>';
    else if (r.stato === 'fatturata' && fatValida) stato = f.stato === 'bozza' ? '<span class="bx bwarn">in bozza</span>' : '<span class="bx bok">fattura ' + esc(f.numero || '') + '</span>';
    else stato = r.periodo_da <= oggi ? '<span class="bx berr">da fatturare</span>' : '<span class="bx bgray">da fatturare dal ' + esc(fd(r.periodo_da)) + '</span>';
    const bott = r.stato === 'fatturata' && fatValida
      ? '<button class="btn sm" data-id="' + esc(f.id) + '" onclick="apriFattura(this.dataset.id)">' + (f.stato === 'bozza' && scrive ? '✏️ Apri la bozza' : 'Vedi') + '</button>'
      : (r.stato !== 'annullata' && scrive ? '<button class="btn sm p" data-id="' + esc(r.id) + '" onclick="preparaBozzaRataCanone(this)">🧾 Prepara la bozza</button>' : '');
    return '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;font-size:12px;padding:6px 0;border-top:0.5px solid var(--bo)">' +
      '<div>Rata ' + r.numero + ' · ' + esc(fd(r.periodo_da)) + ' → ' + esc(fd(r.periodo_a)) + ' · <b>' + euro(r.importo) + '</b> ' + stato +
      (r.annullata_motivo ? '<div style="color:var(--m)">' + esc(r.annullata_motivo) + '</div>' : '') + '</div>' + bott + '</div>';
  };
  const totale = vive.reduce(function(t, r) { return t + Number(r.importo || 0); }, 0);
  const abb = p.modalita_fatturazione === 'abbonamento'; // F22.15: una rata l'anno, niente «Rigenera»
  // rata già in fattura (o in bozza) che va oltre la fine del contratto (disdetta): solo avviso
  const oltre = p.data_fine_contratto ? vive.filter(function(r) {
    const f = r.fatture;
    return r.stato === 'fatturata' && f && !f.eliminato_il && f.stato !== 'annullata' && r.periodo_a > p.data_fine_contratto;
  }) : [];
  const avvisoOltre = oltre.length
    ? '<div class="al2 w" style="font-size:12px;margin:6px 0">⚠️ ' + (oltre.length === 1 ? 'La rata ' + oltre[0].numero + ' è già in fattura' : 'Le rate ' + oltre.map(function(r) { return r.numero; }).join(', ') + ' sono già in fattura') +
      ' ma il contratto finisce il ' + esc(fd(p.data_fine_contratto)) + ': valuta una nota di credito per i giorni dopo la fine (se è ancora in bozza, correggi la bozza).</div>'
    : '';
  box.innerHTML = '<details' + (oltre.length || vive.some(function(r) { return r.stato === 'da_fatturare' && r.periodo_da <= oggi; }) ? ' open' : '') + '><summary style="cursor:pointer;font-size:13px;font-weight:600">' + (abb ? '🧾 Fatture annuali dell\'abbonamento (' : '🧾 Rate del canone (') + vive.length + ', ' + euro(totale) + ')</summary>' +
    '<div style="font-size:12px;color:var(--m);margin:4px 0">' + (abb ? 'Una fattura anticipata per anno, in bozza alla firma e a ogni rinnovo: la segreteria la emette.' : 'Si fatturano senza buono di lavoro. Le rate da fatturare entro 15 giorni sono anche in <b>💰 Fatture</b>, gruppo «📋 Da fare».') + '</div>' +
    avvisoOltre + vive.map(riga).join('') +
    (annullate.length ? '<details style="margin-top:6px"><summary style="cursor:pointer;font-size:12px">Annullate (' + annullate.length + ')</summary>' + annullate.map(riga).join('') + '</details>' : '') +
    (scrive && !abb ? '<button class="btn sm" style="margin-top:8px" data-cli="' + esc(p.cliente_id) + '" onclick="rigeneraRateCanone(this)">🔄 Rigenera le rate</button>' +
      '<div style="font-size:11px;color:var(--m);margin-top:4px">Rigenera = rifà le rate non ancora fatturate con canone, rate e date di oggi; quelle già in fattura o in bozza restano e le nuove partono dopo, per quello che manca al canone del contratto.</div>' : '') +
    '</details>';
}

async function rigeneraRateCanone(btn) {
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    const { data, error } = await db.rpc('genera_rate_canone', { p_cliente_id: btn.dataset.cli });
    if (error) { toast('Errore: ' + error.message, 'err'); return; }
    toast('✅ Rate del canone: ' + (data.nuove || 0) + ' pronte' + (data.gia_fatturate ? ', ' + data.gia_fatturate + ' già in fattura' : ''), 'ok');
    if (CANONE.perio && CANONE.perio.id) await caricaRateCanone(CANONE.perio.id);
  } finally { btn.disabled = false; }
}

async function preparaBozzaRataCanone(btn) {
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    const { data, error } = await db.rpc('crea_bozza_rata_canone', { p_rata_id: btn.dataset.id, p_iva_perc: 22 });
    if (error) { toast('Errore: ' + error.message, 'err'); return; }
    toast('✅ Bozza della rata pronta: controllala ed emettila', 'ok');
    if (CANONE.perio && CANONE.perio.id && ge('perio-rate-box')) caricaRateCanone(CANONE.perio.id).catch(function() {});
    if (typeof caricaFattureAGruppi === 'function' && ge('fat-gruppi')) caricaFattureAGruppi().catch(function() {});
    if (data && data.id && typeof apriFattura === 'function') await apriFattura(data.id);
  } finally { btn.disabled = false; }
}

// ── Blocco del contratto scaduto (E9) ─────────────────────────────────────
async function caricaBloccoContratto(cliId) {
  const box = ge('perio-blocco-box');
  if (!box) return;
  const { data: b, error } = await db.rpc('contratto_bloccato', { p_cliente_id: cliId, p_giorno: null });
  if (error || !b || !ge('perio-blocco-box')) { if (error) console.warn('contratto_bloccato:', error.message); return; }
  const oggi = dataLocaleISO();
  let h = '';
  if (b.bloccato) {
    h = '<div class="al2 e">⛔ <b>' + esc(b.testo || 'Contratto bloccato') + '</b>: le manutenzioni programmate non si pianificano e non si fissa l\'appuntamento. Serve il rinnovo o lo sblocco del titolare.</div>';
    if (ROLE === 'titolare') {
      h += '<div class="fr" style="margin-top:6px;align-items:flex-end"><div class="f"><label for="perio-sblocco-fino">Sblocca fino al</label><input type="date" id="perio-sblocco-fino" min="' + oggi + '" max="' + aggiungiGiorniISO(oggi, 365) + '" value="' + aggiungiGiorniISO(oggi, b.tolleranza_gg || 30) + '"></div>' +
        '<div class="f" style="flex:2 1 220px"><label for="perio-sblocco-motivo">Motivo (obbligatorio)</label><input type="text" id="perio-sblocco-motivo" maxlength="1000" placeholder="Es: rinnovo in firma, accettato a listino"></div></div>' +
        '<button class="btn sm p" data-cli="' + esc(cliId) + '" onclick="sbloccaContrattoScaduto(this,false)">🔓 Sblocca</button>';
    } else if (RUOLI_SBLOCCO_RICHIESTA.includes(ROLE)) {
      h += '<div class="f" style="margin-top:6px"><label for="perio-sblocco-motivo">Perché serve lo sblocco</label><input type="text" id="perio-sblocco-motivo" maxlength="500" placeholder="Es: il cliente firma il rinnovo la prossima settimana"></div>' +
        '<button class="btn sm" data-cli="' + esc(cliId) + '" onclick="richiediSbloccoContratto(this)">🙋 Chiedi lo sblocco al titolare</button>';
    }
  } else if (b.sbloccato) {
    h = '<div class="al2 w">🔓 <b>' + esc(b.testo || 'Contratto scaduto') + '</b>, sbloccato dal titolare fino al ' + esc(fd(b.sblocco_fino_al)) +
      (b.sblocco_da_nome ? ' (' + esc(b.sblocco_da_nome) + ')' : '') + (b.sblocco_motivo ? ': ' + esc(b.sblocco_motivo) : '') + '. Poi le manutenzioni programmate si bloccano di nuovo.</div>';
    if (ROLE === 'titolare') {
      h += '<div class="f" style="margin-top:6px"><label for="perio-sblocco-motivo">Motivo per togliere lo sblocco</label><input type="text" id="perio-sblocco-motivo" maxlength="1000"></div>' +
        '<button class="btn sm" data-cli="' + esc(cliId) + '" onclick="sbloccaContrattoScaduto(this,true)">Togli lo sblocco</button>';
    }
  } else if (b.contratto && b.stato !== 'non_rinnovato' && b.fine && b.fine < oggi) {
    h = '<div class="al2 w">⏳ Contratto scaduto da ' + b.scaduto_da + (b.scaduto_da === 1 ? ' giorno' : ' giorni') + ': tolleranza fino al ' + esc(fd(aggiungiGiorniISO(b.fine, b.tolleranza_gg))) +
      ', poi le manutenzioni programmate si bloccano finché non c\'è il rinnovo.</div>';
  }
  box.innerHTML = h;
}

async function sbloccaContrattoScaduto(btn, togli) {
  if (btn.disabled) return;
  const motivo = (v('perio-sblocco-motivo') || '').trim();
  if (motivo.length < 3) { toast('Scrivi il motivo (almeno 3 caratteri)', 'err'); return; }
  const fino = togli ? null : v('perio-sblocco-fino');
  if (!togli && !fino) { toast('Scegli fino a quando vale lo sblocco', 'err'); return; }
  btn.disabled = true;
  try {
    const { error } = await db.rpc('sblocca_contratto_scaduto', { p_cliente_id: btn.dataset.cli, p_fino_al: fino, p_motivo: motivo });
    if (error) { toast('Errore: ' + error.message, 'err'); return; }
    toast(togli ? 'Sblocco tolto' : '🔓 Contratto sbloccato fino al ' + fd(fino), 'ok');
    await caricaBloccoContratto(btn.dataset.cli);
  } finally { btn.disabled = false; }
}

async function richiediSbloccoContratto(btn) {
  if (btn.disabled) return;
  const motivo = (v('perio-sblocco-motivo') || '').trim();
  if (motivo.length < 3) { toast('Scrivi perché serve lo sblocco (almeno 3 caratteri)', 'err'); return; }
  btn.disabled = true;
  try {
    const { error } = await db.rpc('richiedi_sblocco_contratto', { p_cliente_id: btn.dataset.cli, p_motivo: motivo });
    if (error) { toast('Errore: ' + error.message, 'err'); return; }
    toast('🙋 Richiesta mandata al titolare (pagina Decisioni)', 'ok');
    btn.textContent = '✓ Richiesta mandata';
  } finally { btn.disabled = false; }
}

// ── Fatture: rate del canone nel gruppo «📋 Da fare» (js/176) ─────────────
if (typeof ETICHETTE_ORIGINE_FATTURA !== 'undefined') ETICHETTE_ORIGINE_FATTURA.canone = '📄 Canone del contratto';

async function fzRateCanone() {
  if (!canoneContrattoPronto() || !puoScrivereCanone()) return [];
  const limite = aggiungiGiorniISO(dataLocaleISO(), 15);
  const { data, error } = await db.from('rate_canone')
    .select('id,numero,periodo_da,periodo_a,importo,stato,cliente_id,clienti(ragione_sociale,eliminato_il),fatture(id,stato,eliminato_il)')
    .in('stato', ['da_fatturare', 'fatturata']).lte('periodo_da', limite).order('periodo_da', { ascending: true }).limit(500);
  if (error) return [rigaErroreFz('Rate del canone', error.message)];
  return (data || []).filter(function(r) {
    if (r.clienti && r.clienti.eliminato_il) return false;
    if (r.stato === 'da_fatturare') return true;
    return !r.fatture || r.fatture.eliminato_il || r.fatture.stato === 'annullata'; // bozza eliminata: di nuovo da fare
  }).map(function(r) {
    const cli = (r.clienti && r.clienti.ragione_sociale) || '—';
    return rigaFz({
      icona: '📄', titolo: 'Rata del canone · ' + esc(cli), bordo: '#0ea5e9',
      sotto: 'Rata ' + r.numero + ' dal ' + esc(fd(r.periodo_da)) + ' al ' + esc(fd(r.periodo_a)) + ' · ' + esc(euroBuono(r.importo)) + ' + IVA · senza buono di lavoro',
      bottoni: '<button class="btn sm p" data-id="' + esc(r.id) + '" onclick="preparaBozzaRataCanone(this)">🧾 Prepara la bozza</button>' +
        (typeof apriContrattoCliente === 'function' ? '<button class="btn sm" data-cli="' + esc(r.cliente_id) + '" onclick="apriContrattoCliente(this.dataset.cli)">📄 Contratto</button>' : ''),
      cerca: [cli, 'canone rata contratto'].join(' ')
    });
  });
}

// ── Avvisi e decisioni ───────────────────────────────────────────────────
async function clienteDaPeriodicita(perioId) {
  const { data } = await db.from('clienti_periodicita').select('cliente_id').eq('id', perioId).maybeSingle();
  return data ? data.cliente_id : null;
}
async function apriContrattoDaAvviso(a) {
  const cli = a && a.rif_tabella === 'clienti_periodicita' ? await clienteDaPeriodicita(a.rif_id) : null;
  if (!cli) { toast('Contratto non trovato', 'err'); return; }
  if (typeof closeM === 'function') { closeM('m-avvisi'); closeM('m-decisione'); }
  return apriContrattoCliente(cli);
}
if (typeof TIPI_AVVISO !== 'undefined') {
  TIPI_AVVISO.contratto_canone = { icona: '💶', nome: 'Contratto a canone' };
  TIPI_AVVISO.decisione_sblocco_contratto = { icona: '🔓', nome: 'Sblocco del contratto scaduto' };
  // F22.15 (sql/370, js/39)
  TIPI_AVVISO.abbonamento_sede = { icona: '📦', nome: 'Abbonamento annuo della sede' };
  TIPI_AVVISO.abbonamento_rinnovo = { icona: '🔁', nome: 'Abbonamento della sede in rinnovo' };
}
if (typeof registraAzioneRapidaAvviso === 'function') {
  ['contratto_canone', 'abbonamento_sede', 'abbonamento_rinnovo'].forEach(function(tipo) {
    registraAzioneRapidaAvviso(tipo, {
      etichetta: '📄 Apri il contratto',
      puo: function(a) { return canoneContrattoPronto() && a.rif_tabella === 'clienti_periodicita' && typeof apriContrattoCliente === 'function'; },
      fai: function(a) { return apriContrattoDaAvviso(a); }
    });
  });
}
if (typeof registraTipoDecisione === 'function') {
  registraTipoDecisione('decisione_sblocco_contratto', {
    icona: '🔓', nome: 'Sblocco del contratto scaduto',
    approva: async function(a, motivo) {
      const cli = await clienteDaPeriodicita(a.rif_id);
      if (!cli) return { error: { message: 'Contratto non trovato' } };
      const fino = aggiungiGiorniISO(dataLocaleISO(), regolaCanone('tolleranza_contratto_gg'));
      return db.rpc('sblocca_contratto_scaduto', { p_cliente_id: cli, p_fino_al: fino, p_motivo: motivo });
    },
    azioni: [{
      etichetta: '📄 Apri il contratto',
      puo: function(a) { return a.rif_tabella === 'clienti_periodicita' && typeof apriContrattoCliente === 'function'; },
      fai: function(a) { return apriContrattoDaAvviso(a); }
    }]
  });
}
