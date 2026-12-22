// =====================================================================
// js/179-buono-fattura-ripartenza.js — F22.9 Buono, fattura e ripartenza
// del ciclo (piano del titolare con la MODIFICA PREZZI; decisione di Toli T3;
// regola di Erika: niente blocchi nuovi, nessun importo cambia da solo).
// Caricare dopo js/42, js/43, js/46, js/139, js/177 e prima di js/19-init.js.
//
// 1. RIGA DA FATTURARE DAL BUONO (righeFatturaDalBuono, usata dalla bozza
//    della fattura di js/43 e dal riquadro «💶 Riga da fatturare» del buono di
//    js/42, solo per chi vede i prezzi):
//    - presidi controllati nell'intervento (data ultimo controllo = data della
//      scheda; non trovati e inaccessibili esclusi) per tipo × prezzo:
//      a) contratto in vigore: prezzo per controllo del contratto (F22.5,
//         canone_dettaglio di sql/361) o voce del preventivo del contratto
//         che parla del controllo di quel tipo (prezzi_contratto_cliente);
//      b) altrimenti prodotto del catalogo con la FASCIA ATTIVA (T3, sql/94)
//         che parla del controllo di quel tipo: prezzo «cliente con
//         contratto» se il contratto è in vigore, «non cliente» se no;
//      c) nessuno dei due: prezzo 0 da scrivere, riga NON spuntata. MAI lo
//         storico dei prezzi del cliente (T3).
//    - D o quota di giro: diritto di uscita della sede (calcolaUscita di
//      js/139 dai km e minuti della sede, sql/124, come F22.8); sede in un
//      giro fisso del contratto (canone_dettaglio.giro_fisso) e manutenzione
//      programmata = quota di giro (D / divisore, minimo delle Regole). Sede
//      senza km = diritto di uscita minimo, riga NON spuntata (da controllare).
//    - attesa (oltre i minuti compresi, a quarti d'ora) e spese di accesso:
//      righe proposte NON spuntate (i tempi veri arrivano con F22.13).
//    - ricambi: sono le righe dei DDT (come prima, js/43).
//    - visita minima: se il totale delle righe spuntate è sotto la visita
//      minima della sede (D + 30 minuti di lavoro, js/139) la riga «Visita
//      minima» porta il totale al minimo; si ricalcola cambiando le righe
//      finché non si scrive un prezzo a mano. Es. 20 km/28 min da non
//      cliente con 2 controlli a 5,20 €: 10,40 + 80 = 90,40 → riga 9,60,
//      totale 100 €.
//    - contratto a canone o misto, manutenzione programmata: tutto proposto
//      NON spuntato (è nelle rate del canone, sql/361).
//    - abbonamento annuo della sede (F22.15, sql/370): uscita e fino a 3
//      estintori NON spuntati (nella fattura annuale), quelli in più a prezzo
//      Cliente (righeAbbonamentoBuono di js/39).
//    - DICITURE PER IL CLIENTE (F16.43): «Diritto di uscita (viaggio e
//      mezzo)», «Diritto di uscita: visita programmata di zona (viaggio
//      compreso)», «Visita minima»: mai pavimento, fascia, quota di giro,
//      integrazione (avviso giallo nella bozza se ci sono). Le descrizioni
//      che cominciano con «Diritto di uscita» non hanno provvigione (F16.45,
//      sql/123); le altre righe la calcolano riga per riga come sempre.
// 2. BUONO NON CHIUSO ALLE 20:00 (senza pg_cron: calcolo al caricamento di
//    «Cosa tocca a me», js/46): al tecnico dopo le 20 gli interventi di oggi
//    ancora aperti; al capo tecnico il mattino dopo quelli del giorno
//    lavorativo prima rimasti aperti, con l'elenco.
// =====================================================================

const ORA_AVVISO_BUONI = 20;
// Parole del controllo e del tipo di presidio nella descrizione (testo senza
// accenti né maiuscole: normalizzaTestoPrezzo di js/42). Parole intere dove
// serve: «porta» non deve prendere «portatile».
const RE_CONTROLLO_PRESIDIO = /\b(controll|verific|manutenz|sorveglianz)/;
const RE_TIPO_PRESIDIO_FATTURA = {
  estintore: /\bestintor/,
  porta_rei: /\b(porta|porte|rei|tagliafuoco)\b/,
  manichetta: /\bmanichett/,
  idrante: /\bidrant/,
  naspo: /\bnasp(o|i)\b/,
  luce_emergenza: /\b(lampad|luce|luci|illuminazion)/,
  pompa_antincendio: /\b(pompa|pompe|motopomp|elettropomp|pressurizzazion)/,
  centrale_rivelazione: /\b(rivelazion|centrale|centrali)\b/,
  sprinkler: /\bsprinkler/,
  uscita_emergenza: /\b(uscita|uscite|maniglion)/,
  evacuatore_fumi: /\b(evacuator|efc|enfc)\b/
};
const DESCRIZIONI_FATTURA_BUONO = {
  uscita: 'Diritto di uscita (viaggio e mezzo)',
  giro: 'Diritto di uscita: visita programmata di zona (viaggio compreso)',
  minimo: 'Visita minima: importo minimo dell\'intervento',
  attesa: 'Attesa sul posto oltre i minuti compresi',
  accessi: 'Spese di accesso (ZTL, parcheggio, badge, accompagnatore)'
};

let prodottiFasciaControlliCache = null; // { quando, righe }

function r2Buono(x) { return Math.round((Number(x) || 0) * 100) / 100; }

function testoControlloTipo(testo, tipo) {
  const t = normalizzaTestoPrezzo(testo);
  const re = RE_TIPO_PRESIDIO_FATTURA[tipo];
  return !!(t && re && RE_CONTROLLO_PRESIDIO.test(t) && re.test(t));
}
// quanti ALTRI tipi nomina il testo (meno è, più è il prodotto giusto)
function altriTipiNelTesto(testo, tipo) {
  const t = normalizzaTestoPrezzo(testo);
  return Object.keys(RE_TIPO_PRESIDIO_FATTURA).filter(function(k) { return k !== tipo && RE_TIPO_PRESIDIO_FATTURA[k].test(t); }).length;
}
function migliorePerTipo(elenco, tipo, testoDi) {
  return elenco.filter(function(x) { return testoControlloTipo(testoDi(x), tipo); })
    .sort(function(a, b) {
      return altriTipiNelTesto(testoDi(a), tipo) - altriTipiNelTesto(testoDi(b), tipo) ||
        String(testoDi(a)).length - String(testoDi(b)).length ||
        String(a.codice || a.id || '').localeCompare(String(b.codice || b.id || ''));
    })[0] || null;
}

// Prodotti del catalogo con la fascia attiva (sql/94) che parlano di controlli.
// Senza sql/94 (colonna fascia_attiva assente) nessuno: niente fascia.
async function prodottiFasciaControlli() {
  if (prodottiFasciaControlliCache && Date.now() - prodottiFasciaControlliCache.quando < 300000) return prodottiFasciaControlliCache.righe;
  const r = await db.from('prodotti_catalogo').select('*').eq('fascia_attiva', true).limit(1000);
  const righe = r.error ? [] : (r.data || []).filter(function(p) { return p.attivo !== false && RE_CONTROLLO_PRESIDIO.test(normalizzaTestoPrezzo(p.articolo)); });
  prodottiFasciaControlliCache = { quando: Date.now(), righe: righe };
  return righe;
}

// Prezzo del contratto per il controllo di un tipo: { prezzo, testo } o null
function prezzoContrattoControllo(d, tipo) {
  const det = d.contratto && d.contratto.canone_dettaglio;
  if (det && Array.isArray(det.righe)) {
    const r = det.righe.find(function(x) { return x && x.tipo === tipo; });
    if (r && Number(r.prezzo) > 0) return { prezzo: r2Buono(r.prezzo), testo: 'prezzo per controllo del contratto' };
  }
  const voci = d.prezzi && d.prezzi.preventivo ? (d.prezzi.voci || []) : [];
  const vc = migliorePerTipo(voci.filter(function(x) { return x.categoria !== 'materiale' && Number(x.prezzo_unitario) > 0; }), tipo,
    function(x) { return x.descrizione; });
  if (vc) return { prezzo: r2Buono(vc.prezzo_unitario), testo: 'voce del contratto «' + vc.descrizione + '»' };
  return null;
}

function sedeInterventoBuono(s) {
  if (s.ordini_lavoro && s.ordini_lavoro.sede_id) return Promise.resolve(s.ordini_lavoro.sede_id);
  if (!s.odl_id) return Promise.resolve(null);
  return db.from('ordini_lavoro').select('sede_id').eq('id', s.odl_id).maybeSingle()
    .then(function(r) { return r.error || !r.data ? null : r.data.sede_id; });
}

// Righe proposte per la bozza (formato di fatBozza.righe di js/43).
// Ritorna { righe: [...], minimo: { valore } | null, presidiSpuntati }
async function righeFatturaDalBuono(s, d) {
  const out = { righe: [], minimo: null, presidiSpuntati: false, uscita: null };
  if (!s || !d || d.garanzia || typeof canSeePrezzi !== 'function' || !canSeePrezzi()) return out;
  const tipo = d.tipoIntervento;
  const attivo = !!(d.periodo && d.periodo.stato === 'attivo');
  const modo = d.contratto && d.contratto.modalita_fatturazione;
  const nelCanone = attivo && (modo === 'canone' || modo === 'misto') && tipo === 'ordinario_programmato';
  const notaCanone = 'Contratto ' + (modo === 'misto' ? 'misto' : 'a canone') + ': la manutenzione è già nelle rate. ';

  // Presidi controllati per tipo
  const perTipo = {};
  (d.controllati || []).forEach(function(p) { perTipo[p.tipo] = (perTipo[p.tipo] || 0) + 1; });
  const tipi = Object.keys(perTipo).sort(function(a, b) { return TIPI_PRESIDI.indexOf(a) - TIPI_PRESIDI.indexOf(b); });
  const catalogo = tipi.length ? await prodottiFasciaControlli() : [];
  tipi.forEach(function(t) {
    const n = perTipo[t];
    let prezzo = 0, origine = 'scheda', fonte = null, nota;
    const pc = attivo ? prezzoContrattoControllo(d, t) : null;
    if (pc) {
      prezzo = pc.prezzo; origine = 'contratto'; fonte = 'contratto';
      nota = 'Prezzo del contratto (' + pc.testo + ').';
    } else {
      const prod = migliorePerTipo(catalogo, t, function(x) { return x.articolo; });
      const p = prod ? Number(attivo ? prod.prezzo_cliente : prod.prezzo_non_cliente) || 0 : 0;
      if (prod && p > 0) {
        prezzo = r2Buono(p);
        nota = 'Prezzo del catalogo per ' + (attivo ? 'cliente con contratto' : 'non cliente') + ': ' + (prod.codice ? prod.codice + ' ' : '') + prod.articolo + '.';
      } else {
        nota = 'Nessun prezzo nel contratto né nel catalogo (prodotti con la fascia attiva) per questo controllo: scrivi il prezzo e spunta la riga.';
      }
    }
    const incl = prezzo > 0 && !nelCanone;
    if (incl) out.presidiSpuntati = true;
    out.righe.push({
      incl: incl, origine: origine, fonte_prezzo: fonte, ddt_id: null, f229: 'presidi',
      descrizione: 'Controllo periodico ' + nomeTipoPresidio(t).toLowerCase() + ' del ' + fd(s.data_intervento) + ' (' + n + (n === 1 ? ' presidio' : ' presidi') + ')',
      quantita: n, unita_misura: 'n.', prezzo_unitario: prezzo, prezzoProposto: prezzo, sconto_perc: 0,
      nota: (nelCanone ? notaCanone : '') + nota
    });
  });

  // Diritto di uscita o quota di giro
  const sedeId = await sedeInterventoBuono(s).catch(function() { return null; });
  const u = typeof dirittoUscitaSedeFuoriOrario === 'function' ? await dirittoUscitaSedeFuoriOrario(sedeId, s.cliente_id).catch(function() { return null; }) : null;
  if (u && u.D > 0) {
    out.uscita = u;
    const det = d.contratto && d.contratto.canone_dettaglio;
    const giro = attivo && tipo === 'ordinario_programmato' && !!(det && det.giro_fisso);
    let prezzo = r2Buono(u.D), descr = DESCRIZIONI_FATTURA_BUONO.uscita, nota;
    if (giro) {
      const div = Math.max(typeof regolaCanone === 'function' ? regolaCanone('quota_giro_divisore') : 4, 1);
      const min = typeof regolaCanone === 'function' ? regolaCanone('quota_giro_minima') : 15;
      prezzo = Number(det.quota_giro) > 0 ? r2Buono(det.quota_giro) : r2Buono(Math.max(u.D / div, min));
      descr = DESCRIZIONI_FATTURA_BUONO.giro;
      nota = 'Sede nel giro fisso del contratto: quota del giro (diritto di uscita ' + euroBuono(u.D) + ' diviso ' + div + ', minimo ' + euroBuono(min) + ').';
    } else {
      nota = u.fonte === 'sede' ? 'Dai km della sede (' + String(u.km).replace('.', ',') + ' km dalla base), 1 tecnico.' : 'La sede non ha ancora km e minuti dalla base: vale il diritto di uscita minimo. Controlla e spunta la riga.';
    }
    out.righe.push({
      incl: !nelCanone && u.fonte === 'sede', origine: 'scheda', fonte_prezzo: null, ddt_id: null, f229: 'uscita',
      descrizione: descr, quantita: 1, unita_misura: '', prezzo_unitario: prezzo, prezzoProposto: prezzo, sconto_perc: 0,
      nota: (nelCanone ? notaCanone : '') + nota
    });
    if (!nelCanone && !giro && u.fonte === 'sede' && Number(u.visita) > 0) out.minimo = { valore: r2Buono(u.visita) };
  }
  // F22.15 (sql/370, js/39): abbonamento annuo della sede = visita, registro e fino a 3 estintori
  // nella fattura annuale; dal buono solo gli estintori in più, a prezzo Cliente
  if (attivo && modo === 'abbonamento' && tipo === 'ordinario_programmato' && typeof righeAbbonamentoBuono === 'function') {
    await righeAbbonamentoBuono(out, d, s);
  }
  return out;
}

// Righe in fondo alla bozza: attesa, spese di accesso, visita minima
function righeFatturaDalBuonoInFondo(prop) {
  const righe = [];
  const margine = typeof regolaUscita === 'function' ? regolaUscita('margine_minimo_totale') : 29;
  const costoOra = typeof costoOrarioRegole === 'function' ? costoOrarioRegole(1, true) : 22.06;
  const quarto = r2Buono(costoOra / 4 / Math.max(1 - margine / 100, 0.05));
  const compresi = typeof regolaUscita === 'function' ? regolaUscita('attesa_compresa_min') : 10;
  righe.push({
    incl: false, origine: 'scheda', fonte_prezzo: null, ddt_id: null, f229: 'attesa',
    descrizione: DESCRIZIONI_FATTURA_BUONO.attesa + ' (' + compresi + ' minuti compresi, poi a quarti d\'ora)',
    quantita: 1, unita_misura: 'quarti d\'ora', prezzo_unitario: quarto, prezzoProposto: quarto, sconto_perc: 0,
    nota: 'Spunta e scrivi i quarti d\'ora se il tecnico ha atteso oltre i ' + compresi + ' minuti compresi.'
  });
  const spese = prop && prop.uscita ? Number(prop.uscita.spese) || 0 : 0;
  righe.push({
    incl: false, origine: 'scheda', fonte_prezzo: null, ddt_id: null, f229: 'accessi',
    descrizione: DESCRIZIONI_FATTURA_BUONO.accessi, quantita: 1, unita_misura: '', prezzo_unitario: 0, prezzoProposto: 0, sconto_perc: 0,
    nota: 'Scrivi l\'importo e spunta se il tecnico ha pagato spese di accesso a carico del cliente.' +
      (spese > 0 ? ' Le spese fisse della sede (' + euroBuono(spese) + ') sono già nel diritto di uscita.' : '')
  });
  if (prop && prop.minimo) {
    righe.push({
      incl: false, origine: 'scheda', fonte_prezzo: null, ddt_id: null, f229: 'minimo', calcolata: true, minimo: prop.minimo.valore,
      descrizione: DESCRIZIONI_FATTURA_BUONO.minimo, quantita: 1, unita_misura: '', prezzo_unitario: 0, prezzoProposto: 0, sconto_perc: 0, nota: ''
    });
  }
  return righe;
}

// Visita minima: la riga calcolata porta il totale (righe spuntate, N1 escluse) al minimo.
function ricalcolaVisitaMinimaBozza(righe) {
  const r = (righe || []).find(function(x) { return x.f229 === 'minimo' && x.calcolata; });
  if (!r) return null;
  const altri = r2Buono(righe.filter(function(x) { return x !== r && x.incl && !x.bloccata && x.natura_iva !== 'N1'; })
    .reduce(function(t, x) { return t + (typeof totaleRigaBozza === 'function' ? totaleRigaBozza(x) : 0); }, 0));
  const manca = r2Buono(Math.max(Number(r.minimo) - altri, 0));
  r.prezzo_unitario = manca; r.prezzoProposto = manca;
  if (!r.inclScelto) r.incl = manca > 0;
  r.nota = manca > 0
    ? 'Le altre righe fanno ' + euroBuono(altri) + ', sotto la visita minima di ' + euroBuono(r.minimo) + ' (diritto di uscita più mezz\'ora di lavoro): questa riga porta il totale al minimo. Si ricalcola cambiando le righe; scrivendo un prezzo resta il tuo.'
    : 'Le altre righe fanno ' + euroBuono(altri) + ', già sopra la visita minima di ' + euroBuono(r.minimo) + ': la riga non serve.';
  return r;
}

// ── Riquadro «💶 Riga da fatturare» nel buono (js/42, chi vede i prezzi) ──
async function htmlRigaDaFatturareBuono(s, d, prezziVisibili) {
  if (!prezziVisibili || !s || d.garanzia || s.stato === 'fatturata') return '';
  let prop;
  try { prop = await righeFatturaDalBuono(s, d); } catch (e) { console.warn('Riga da fatturare:', e); return ''; }
  const righe = prop.righe.slice();
  if (!righe.length) return '';
  const fondo = righeFatturaDalBuonoInFondo(prop).filter(function(r) { return r.f229 === 'minimo'; });
  const tutte = righe.concat(fondo);
  ricalcolaVisitaMinimaBozza(tutte);
  const spuntate = tutte.filter(function(r) { return r.incl; });
  const tot = r2Buono(spuntate.reduce(function(t, r) { return t + r.quantita * r.prezzo_unitario; }, 0));
  let html = titoletto('💶 Riga da fatturare (proposta dal buono)');
  html += '<div class="buono-riga-fattura" style="font-size:12px;background:var(--bg);border-radius:var(--rs);padding:8px">' +
    tutte.map(function(r) {
      const imp = r2Buono(r.quantita * r.prezzo_unitario);
      return '<div style="display:flex;justify-content:space-between;gap:8px;' + (r.incl ? '' : 'color:var(--m);') + '">' +
        '<span>' + (r.incl ? '' : '☐ ') + esc(r.descrizione) + (r.quantita > 1 ? ' · ' + esc(String(r.quantita)) + ' × ' + esc(euroBuono(r.prezzo_unitario)) : '') + '</span>' +
        '<span style="white-space:nowrap">' + esc(euroBuono(imp)) + '</span></div>';
    }).join('') +
    '<div style="display:flex;justify-content:space-between;gap:8px;font-weight:700;border-top:0.5px solid var(--bo);margin-top:4px;padding-top:4px"><span>Totale proposto (senza DDT e manodopera)</span><span class="buono-riga-fattura-totale">' + esc(euroBuono(tot)) + ' + IVA</span></div>' +
    '<div style="color:var(--m);margin-top:3px">Prezzi: contratto, poi catalogo (solo prodotti con la fascia attiva), mai lo storico del cliente. Le righe con ☐ non sono spuntate. Si crea con «🧾 Crea bozza fattura»: righe e prezzi si cambiano nella bozza.</div></div>';
  return html;
}

// ── Bozza della fattura (js/43): ricalcolo della visita minima e parole interne ──
if (typeof aggiornaTotaliFattura === 'function') {
  const aggiornaTotaliFatturaPrimaF229 = aggiornaTotaliFattura;
  // eslint-disable-next-line no-global-assign
  aggiornaTotaliFattura = function() {
    try {
      const b = typeof fatBozza !== 'undefined' ? fatBozza : null;
      if (b && b.modificabile) {
        const r = ricalcolaVisitaMinimaBozza(b.righe);
        if (r) {
          const i = b.righe.indexOf(r);
          const inp = document.querySelector('[data-mfat-prezzo="' + i + '"]');
          if (inp && document.activeElement !== inp) inp.value = String(r.prezzo_unitario).replace('.', ',');
          const tot = document.querySelector('[data-mfat-tot="' + i + '"]');
          if (tot) tot.textContent = euroBuono(totaleRigaBozza(r));
          const nota = document.querySelector('[data-mfat-nota="' + i + '"]');
          if (nota) nota.textContent = r.nota;
          const cb = document.querySelector('[data-mfat-incl="' + i + '"]');
          if (cb && cb.checked !== !!r.incl) { cb.checked = !!r.incl; const box = cb.closest('[data-mfat-riga]'); if (box) box.style.opacity = r.incl ? '' : '.55'; }
        }
        avvisoParoleInterneBozza(b);
      }
    } catch (e) { console.warn('Visita minima nella bozza:', e); }
    return aggiornaTotaliFatturaPrimaF229.apply(this, arguments);
  };
}

// Diciture per il cliente (F16.43): avviso giallo se una riga spuntata ha parole interne
function avvisoParoleInterneBozza(b) {
  const tot = ge('mfat-totali');
  if (!tot) return;
  let el = ge('mfat-parole-interne');
  const trovate = typeof paroleInterneTesti === 'function'
    ? paroleInterneTesti(b.righe.map(function(r, i) { return r.incl ? { dove: 'riga ' + (i + 1), testo: r.descrizione } : null; }).filter(Boolean)
      .concat([{ dove: 'note', testo: ge('mfat-note') ? ge('mfat-note').value : '' }])) : [];
  if (!trovate.length) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'mfat-parole-interne';
    el.className = 'al2 w';
    el.style.cssText = 'font-size:12px;margin:0 0 8px';
    tot.parentNode.insertBefore(el, tot);
  }
  el.textContent = '⚠️ Parole interne che il cliente leggerebbe in fattura: ' + (typeof testoParoleInterne === 'function' ? testoParoleInterne(trovate) : '') +
    '. Usa le diciture per il cliente («Diritto di uscita (viaggio e mezzo)», «Visita minima»…). Solo avviso: la bozza si salva lo stesso.';
}

// ── Buono non chiuso alle 20:00 (Cosa tocca a me, js/46) ────────────────
function giornoLavorativoPrima(iso) {
  return typeof aggiungiGgLav === 'function' ? aggiungiGgLav(iso, -1) : aggiungiGiorniISO(iso, -1);
}

async function buoniNonChiusiCapoTecnico() {
  const oggi = dataLocaleISO();
  const dal = giornoLavorativoPrima(oggi) || aggiungiGiorniISO(oggi, -1);
  const r = await db.from('ordini_lavoro').select('id,numero,tipo,data_pianificata,tecnico_id,cliente_id,clienti(ragione_sociale)')
    .is('eliminato_il', null).eq('stato', 'pianificato').not('tecnico_id', 'is', null)
    .gte('data_pianificata', dal).lt('data_pianificata', oggi).order('data_pianificata').limit(200);
  return r.error ? null : (r.data || []);
}

if (typeof registraFonteToccaAMe === 'function') {
  registraFonteToccaAMe({
    id: 'tecnico-buoni-oggi-20', ruoli: ['tecnico'], icona: '🌙', priorita: 3, livello: 'urgente',
    titolo: 'Sono passate le 20: buoni di oggi ancora da chiudere',
    vai: { pagina: 'calendario-tec' },
    conta: function() {
      if (new Date().getHours() < ORA_AVVISO_BUONI) return 0;
      return numeroTAM(contaTAM('ordini_lavoro').is('eliminato_il', null).eq('tecnico_id', ME.id)
        .eq('stato', 'pianificato').eq('data_pianificata', dataLocaleISO()), 'buoni di oggi');
    }
  });
  registraFonteToccaAMe({
    id: 'buoni-non-chiusi-ieri', ruoli: ['capo_tecnico'], icona: '🌙', priorita: 4, livello: 'urgente',
    titolo: 'Buoni non chiusi ieri dai tecnici (alle 20 erano ancora aperti)',
    vai: function() { apriBuoniNonChiusi(); },
    conta: async function() {
      const l = await buoniNonChiusiCapoTecnico();
      return l === null ? null : l.length;
    }
  });
}

async function apriBuoniNonChiusi() {
  let el = ge('m-buoni-non-chiusi');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg'; el.id = 'm-buoni-non-chiusi';
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:520px"><div class="mh">🌙 Buoni non chiusi ieri <button class="btn sm" onclick="closeM(\'m-buoni-non-chiusi\')">✕</button></div><div id="mbnc-lista"><div class="load">Caricamento...</div></div></div>';
  openM('m-buoni-non-chiusi');
  const l = await buoniNonChiusiCapoTecnico();
  const box = ge('mbnc-lista');
  if (!box) return;
  if (l === null) { box.innerHTML = '<div class="empty">Elenco non disponibile: riprova.</div>'; return; }
  if (!l.length) { box.innerHTML = '<div class="empty">✅ Nessun buono rimasto aperto.</div>'; return; }
  box.innerHTML = '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Interventi del giorno lavorativo prima ancora aperti: chiedi al tecnico di chiudere il buono (o di segnare «Non ho potuto completare l\'intervento»).</div>' +
    listaCorta(l.map(function(o) {
      return '<div style="padding:8px 0;border-top:0.5px solid var(--bo);font-size:13px;overflow-wrap:anywhere"><b>' + esc((o.clienti && o.clienti.ragione_sociale) || '—') + '</b>' +
        '<div style="font-size:12px;color:var(--m)">' + esc(fd(o.data_pianificata)) + ' · ' + esc(tl(o.tipo)) + (o.numero ? ' · n. ' + esc(o.numero) : '') +
        ' · 👷 ' + esc(typeof nomeTecnicoIntervento === 'function' ? nomeTecnicoIntervento(o.tecnico_id) : '') + '</div></div>';
    }), 5);
}
