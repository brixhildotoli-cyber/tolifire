// ── F24.11 — REPORT DEL VENERDÌ COMPLETO (estende F24.2, nessun SQL nuovo) ──
// (caricato dopo js/190, js/191 e js/194, prima di js/19-init)
// Aggiunge alla pagina pg-report-venerdi del titolare (js/190) la sezione
// «📈 Metriche della settimana» (ultimi RVC_GIORNI giorni) e il bottone
// «📄 Scarica PDF» (jsPDF + autoTable, librerie caricate solo quando servono).
// Metriche (piano del titolare), tutte lette da tabelle e funzioni che ci sono
// già, con le RLS del titolare; nessuna scrittura:
//  1. TEMPI PER CORSIA: progetti usciti nella settimana dalla verifica tecnica
//     (ingegnere) e dal preventivo (Acquisti), giorni lavorativi dall'ingresso
//     nella fase, corsia urgente / normale (progetti_tecnici.urgente di sql/89);
//  2. COMPLETEZZA E «NON NOTO» PER VENDITORE: progetti inviati nella settimana,
//     quanti tornati da integrare, indice di completezza (inviati senza
//     rimando / inviati), campi «non noto» nelle schede di rilievo;
//  3. PRESE IN CARICO IN RITARDO: commesse prese in carico nella settimana oltre
//     la regola presa_in_carico_gg e commesse ancora da prendere oltre la regola;
//  4. SPESE FUORI BUDGET E RATIFICHE: ordini liberi senza offerta (sql/128) e
//     quelli sopra la soglia, decisioni di ratifica e ordini da approvare
//     (avvisi), deleghe del titolare usate (deleghe_registro). Le «richieste di
//     spesa» di F18.13 non ci sono ancora: arriveranno con quel lavoro;
//  5. DOMANDE: domande nel gestionale nate nella settimana, chi a chi, senza
//     risposta; quelle di Acquisti (anche girate dai fornitori);
//  6. DA RIVEDERE PER ERRORE NOSTRO: nuove revisioni del preventivo, resi con
//     la causale rilievo o progetto, differenze dal cantiere per rilievo TOLI o
//     errore di posa, progetti rimandati da integrare;
//  7. CAMPI CHE CAUSANO DOMANDE: campi lasciati «non noto» nelle schede e campi
//     del catalogo citati nelle note di integrazione e nelle domande;
//  8. GIORNI STIMATI E EFFETTIVI: fine lavori segnate nella settimana (sql/177);
//  9. CORREZIONI MANUALI: quantità delle voci diverse dalla calcolata dal
//     modello (sql/316) e giorni uomo corretti rispetto alle rese (sql/104);
// 10. DOCUMENTI FINALI IN RITARDO (sql/350) e giorni dalla fine lavori
//     all'invio (giorni_fine_lavori_invio di sql/353);
// 11. AZIONI «ENTRA COME»: righe del registro delle azioni (sql/67) fatte da
//     chi agiva come un altro, per persona;
// 12. AVANZAMENTO DEI LAVORI SUL GESTIONALE: novità rilasciate nella settimana e
//     quelle pronte che aspettano il loro SQL (NOVITA_RILASCI di js/191).
// Ogni metrica che non si può leggere (SQL non eseguito, errore) dice «non
// disponibile» e il resto del report resta. I dati della Cassa non ci sono.
// PDF: riepilogo, ogni sezione con le sue tabelle (le liste di dettaglio
// aperte con «▾» restano nella pagina), metriche comprese.

const RVC_GIORNI = 7;
const RVC_MAX_RIGHE = 10;   // righe per tabella (le altre: «e altre N»)
const RVC = { dati: null, pdfInCorso: false };
const FASI_CORSIA_RVC = [
  { id: 'verifica', nome: 'Verifica tecnica (ingegnere)', stati: ['in_verifica_tecnica'] },
  { id: 'preventivo', nome: 'Preventivo (Acquisti)', stati: ['pronto_per_preventivo', 'inviato_a_commerciale', 'in_preventivazione'] }
];
const STATI_PRIMA_INVIO_RVC = ['bozza', 'da_integrare'];
const CAUSALI_RESO_NOSTRE_RVC = { rilievo: 'errore di rilievo', progetto: 'errore di progetto' };
const CAUSALI_DIFF_NOSTRE_RVC = { rilievo_toli: 'rilievo TOLI', errore_posa: 'errore di posa' };

function dalReportCompleto() {
  // ultimi 7 giorni compreso oggi (come la RPC giorni_fine_lavori_invio)
  return new Date(aggiungiGiorniISO(dataLocaleISO(), -(RVC_GIORNI - 1)) + 'T00:00:00').toISOString();
}

// Giorni lavorativi tra due istanti (null se manca uno dei due)
function ggLavTraRVC(a, b) {
  if (!a || !b) return null;
  const da = dataLocaleISO(new Date(a)), al = dataLocaleISO(new Date(b));
  return typeof giorniLavorativiTra === 'function' ? giorniLavorativiTra(da, al) : giorniTraISO(da, al);
}

// Una lettura: righe oppure null (tabella o colonna che manca, permessi, rete)
async function selRVC(nome, query) {
  try {
    const { data, error } = await query;
    if (error) { console.warn('Report del venerdì (' + nome + '):', error.message); return null; }
    return data || [];
  } catch (e) { console.warn('Report del venerdì (' + nome + '):', e); return null; }
}

// Il SQL di un modulo è eseguito? (funzione verifica… del modulo; senza = si prova a leggere)
async function attivoRVC(nomeFunzione) {
  if (typeof window[nomeFunzione] !== 'function') return true;
  try { return (await window[nomeFunzione]()) === true; } catch (e) { return false; }
}

function mediaRVC(numeri) {
  const v = numeri.filter(function(n) { return n !== null && n !== undefined && isFinite(n); });
  if (!v.length) return null;
  return Math.round(v.reduce(function(s, n) { return s + Number(n); }, 0) / v.length * 10) / 10;
}

function numRVC(n) { return n === null || n === undefined ? '—' : String(n).replace('.', ','); }
function ggRVC(n) { return n === null || n === undefined ? '—' : numRVC(n) + (Number(n) === 1 ? ' giorno' : ' giorni'); }

// Conta i valori 'non_noto' di una scheda (anche nelle posizioni): { chiave: n }
function nonNotiScheda(dati, out) {
  out = out || {};
  if (Array.isArray(dati)) { dati.forEach(function(x) { nonNotiScheda(x, out); }); return out; }
  if (dati && typeof dati === 'object') {
    Object.keys(dati).forEach(function(k) {
      const v = dati[k];
      if (v === 'non_noto') out[k] = (out[k] || 0) + 1;
      else if (v && typeof v === 'object') nonNotiScheda(v, out);
    });
  }
  return out;
}

// ── 1-2-7. Progetti: corsie, venditori, campi ─────────────────────────
async function datiProgettiRVC(dal) {
  const storicoSett = await selRVC('storico dei progetti', db.from('progetti_tecnici_storico')
    .select('progetto_id, stato_precedente, stato_successivo, creato_il').gte('creato_il', dal).not('stato_precedente', 'is', null).limit(5000));
  if (storicoSett === null) return null;
  const uscite = [], invii = [], rimandi = [];
  storicoSett.forEach(function(r) {
    const id = String(r.progetto_id);
    if (!r.stato_successivo || r.stato_successivo === r.stato_precedente) return;
    FASI_CORSIA_RVC.forEach(function(f) {
      if (f.stati.includes(r.stato_precedente) && !f.stati.includes(r.stato_successivo)) uscite.push({ id: id, fase: f, il: r.creato_il });
    });
    if (STATI_PRIMA_INVIO_RVC.includes(r.stato_precedente) && !STATI_PRIMA_INVIO_RVC.includes(r.stato_successivo) && r.stato_successivo !== 'annullato') invii.push({ id: id, il: r.creato_il });
    if (r.stato_successivo === 'da_integrare') rimandi.push({ id: id, il: r.creato_il });
  });
  const ids = [...new Set(uscite.concat(invii, rimandi).map(function(x) { return x.id; }))];
  const out = { corsie: [], venditori: [], nonNoti: {}, rimandi: rimandi.length, rimandati: [], note: [], conUrgente: true };
  if (!ids.length) { out.corsie = FASI_CORSIA_RVC.map(function(f) { return { fase: f, corsie: {} }; }); return out; }
  let prog = await leggiPerIdReport('progetti_tecnici', 'id, titolo, rappresentante_id, urgente, nota_integrazione', 'id', ids);
  if (prog === null) { out.conUrgente = false; prog = await leggiPerIdReport('progetti_tecnici', 'id, titolo, rappresentante_id, nota_integrazione', 'id', ids); }
  const [storicoTutto, schede] = await Promise.all([
    uscite.length ? leggiPerIdReport('progetti_tecnici_storico', 'progetto_id, stato_precedente, stato_successivo, creato_il', 'progetto_id', [...new Set(uscite.map(function(u) { return u.id; }))]) : Promise.resolve([]),
    invii.length ? leggiPerIdReport('progetti_tecnici_schede', 'progetto_tecnico_id, famiglia, dati', 'progetto_tecnico_id', [...new Set(invii.map(function(x) { return x.id; }))]) : Promise.resolve([])
  ]);
  const progDi = {};
  (prog || []).forEach(function(p) { progDi[String(p.id)] = p; });

  // 1. tempi per corsia
  out.corsie = FASI_CORSIA_RVC.map(function(f) {
    const corsie = {};
    uscite.filter(function(u) { return u.fase === f; }).forEach(function(u) {
      let ingresso = null;
      (storicoTutto || []).forEach(function(s) {
        if (String(s.progetto_id) !== u.id || !f.stati.includes(s.stato_successivo) || f.stati.includes(s.stato_precedente)) return;
        if (String(s.creato_il) <= String(u.il) && (!ingresso || String(s.creato_il) > String(ingresso))) ingresso = s.creato_il;
      });
      const p = progDi[u.id] || {};
      const k = p.urgente ? 'urgente' : 'normale';
      if (!corsie[k]) corsie[k] = { n: 0, gg: [], max: null, piuLento: '' };
      corsie[k].n++;
      const gg = ggLavTraRVC(ingresso, u.il);
      if (gg !== null) {
        corsie[k].gg.push(gg);
        if (corsie[k].max === null || gg > corsie[k].max) { corsie[k].max = gg; corsie[k].piuLento = p.titolo || ''; }
      }
    });
    return { fase: f, corsie: corsie };
  });

  // 2. venditori: inviati, rimandati dopo l'invio, «non noto»
  const primoInvio = {};
  invii.forEach(function(x) { if (!primoInvio[x.id] || String(x.il) < String(primoInvio[x.id])) primoInvio[x.id] = x.il; });
  const nonNotiProg = {};
  (schede || []).forEach(function(s) {
    const conta = nonNotiScheda(s.dati || {});
    const id = String(s.progetto_tecnico_id);
    Object.keys(conta).forEach(function(k) {
      nonNotiProg[id] = (nonNotiProg[id] || 0) + conta[k];
      const chiave = k + '|' + (s.famiglia || '');
      out.nonNoti[chiave] = (out.nonNoti[chiave] || 0) + conta[k];
    });
  });
  const perVend = {};
  Object.keys(primoInvio).forEach(function(id) {
    const p = progDi[id] || {};
    const k = String(p.rappresentante_id || '');
    if (!perVend[k]) perVend[k] = { id: k, inviati: 0, rimandati: 0, nonNoti: 0, conNonNoti: 0 };
    const g = perVend[k];
    g.inviati++;
    if (rimandi.some(function(r) { return r.id === id && String(r.il) > String(primoInvio[id]); })) g.rimandati++;
    if (nonNotiProg[id]) { g.nonNoti += nonNotiProg[id]; g.conNonNoti++; }
  });
  const nomi = await nomiUtentiReport(Object.keys(perVend));
  out.venditori = Object.keys(perVend).map(function(k) {
    const g = perVend[k];
    g.nome = (nomi[k] && nomi[k].nome) || 'Venditore';
    g.indice = g.inviati ? Math.round((g.inviati - g.rimandati) / g.inviati * 100) : null;
    return g;
  }).sort(function(a, b) { return (a.indice - b.indice) || (b.inviati - a.inviati) || a.nome.localeCompare(b.nome); });

  // 7. note dei progetti rimandati nella settimana (per i campi citati)
  [...new Set(rimandi.map(function(r) { return r.id; }))].forEach(function(id) {
    const p = progDi[id];
    if (p) { out.rimandati.push(p); if (p.nota_integrazione) out.note.push(String(p.nota_integrazione)); }
  });
  return out;
}

async function campiCheCausanoDomande(progetti, domande) {
  if (!progetti) return null;
  const campi = await selRVC('campi del catalogo', db.from('lavorazioni_campi').select('codice, etichetta').limit(3000));
  const etichette = {};
  (campi || []).forEach(function(c) { if (c.codice && c.etichetta && !etichette[c.codice]) etichette[c.codice] = c.etichetta; });
  const righe = {};
  Object.keys(progetti.nonNoti).forEach(function(chiave) {
    const pezzi = chiave.split('|');
    const nome = etichette[pezzi[0]] || (typeof etichettaCampoTecnico === 'function' ? etichettaCampoTecnico(pezzi[0], pezzi[1] || null) : '') || pezzi[0].replace(/_/g, ' ');
    if (!righe[nome]) righe[nome] = { nome: nome, nonNoto: 0, citato: 0 };
    righe[nome].nonNoto += progetti.nonNoti[chiave];
  });
  const testi = progetti.note.concat((domande || []).map(function(d) { return d.testo || ''; })).map(function(t) { return t.toLowerCase(); });
  if (testi.length) {
    [...new Set(Object.values(etichette))].filter(function(e) { return e.length >= 5; }).forEach(function(e) {
      const basso = e.toLowerCase();
      const n = testi.filter(function(t) { return t.indexOf(basso) >= 0; }).length;
      if (!n) return;
      if (!righe[e]) righe[e] = { nome: e, nonNoto: 0, citato: 0 };
      righe[e].citato += n;
    });
  }
  return Object.values(righe).sort(function(a, b) { return (b.nonNoto + b.citato) - (a.nonNoto + a.citato) || a.nome.localeCompare(b.nome); });
}

// ── 3. Prese in carico ───────────────────────────────────────────────
async function datiPreseInCaricoRVC(dal) {
  const soglia = Number(await leggiRegola('presa_in_carico_gg').catch(function() { return null; })) || 2;
  const [prese, ancora] = await Promise.all([
    selRVC('prese in carico', db.from('commesse_storico').select('commessa_id, da_stato, cambiato_il, cambiato_da_nome').eq('a_stato', 'in_preparazione').gte('cambiato_il', dal).limit(1000)),
    selRVC('commesse da prendere in carico', db.from('commesse').select('id, codice, titolo, stato, creato_il').eq('stato', 'materiali_ordinati').limit(1000))
  ]);
  if (prese === null || ancora === null) return null;
  const ids = [...new Set(prese.map(function(p) { return String(p.commessa_id); }).concat(ancora.map(function(c) { return String(c.id); })))];
  const [storico, commesse] = ids.length ? await Promise.all([
    leggiPerIdReport('commesse_storico', 'commessa_id, a_stato, cambiato_il', 'commessa_id', ids),
    leggiPerIdReport('commesse', 'id, codice, titolo, creato_il', 'id', ids)
  ]) : [[], []];
  const comDi = {};
  (commesse || []).forEach(function(c) { comDi[String(c.id)] = c; });
  const ingresso = function(id, stato, prima) {
    let m = null;
    (storico || []).forEach(function(s) {
      if (String(s.commessa_id) !== id || s.a_stato !== stato) return;
      if (prima && String(s.cambiato_il) > String(prima)) return;
      if (!m || String(s.cambiato_il) > String(m)) m = s.cambiato_il;
    });
    return m || (comDi[id] && comDi[id].creato_il) || null;
  };
  const fatte = prese.map(function(p) {
    const id = String(p.commessa_id);
    const gg = ggLavTraRVC(ingresso(id, p.da_stato, p.cambiato_il), p.cambiato_il);
    return { id: id, codice: (comDi[id] && comDi[id].codice) || 'Commessa', chi: p.cambiato_da_nome || '', gg: gg, tardi: gg !== null && gg > soglia };
  });
  const aperte = ancora.map(function(c) {
    const id = String(c.id);
    const gg = ggLavTraRVC(ingresso(id, 'materiali_ordinati', null), new Date().toISOString());
    return { id: id, codice: c.codice || 'Commessa', gg: gg, tardi: gg !== null && gg > soglia };
  }).filter(function(x) { return x.tardi; }).sort(function(a, b) { return b.gg - a.gg; });
  return { soglia: soglia, fatte: fatte, tardi: fatte.filter(function(x) { return x.tardi; }), aperte: aperte };
}

// ── 4. Spese fuori budget, ratifiche, deleghe ────────────────────────
async function datiSpeseRVC(dal) {
  const out = { liberi: null, sopra: [], soglia: typeof sogliaOrdineLibero === 'function' ? sogliaOrdineLibero() : 2000, decisioni: null, deleghe: null };
  const [liberiOk, avvisiOk] = await Promise.all([
    attivoRVC('verificaOrdiniLiberiDisponibili'),
    typeof verificaAvvisiDisponibili === 'function' ? verificaAvvisiDisponibili().then(function(x) { return x === true; }).catch(function() { return false; }) : Promise.resolve(false)
  ]);
  const [liberi, decisioni, deleghe] = await Promise.all([
    liberiOk ? selRVC('ordini liberi', db.from('ordini_fornitori').select('id, codice, importo, stato, creato_il, creato_da_nome, fornitore_ragione_sociale, approvato_il, motivo_annullamento')
      .eq('origine', 'libero').gte('creato_il', dal).limit(1000)) : Promise.resolve(null),
    avvisiOk ? selRVC('ratifiche', db.from('avvisi').select('id, tipo, testo, stato, creato_il, esito')
      .in('tipo', ['ratifica_spesa', 'ordine_da_approvare']).gte('creato_il', dal).limit(500)) : Promise.resolve(null),
    selRVC('deleghe usate', db.from('deleghe_registro').select('tipo, azione, delegato_nome, importo, testo, esito, quando').in('azione', ['decisione_chiusa', 'sblocco_usato']).gte('quando', dal).order('quando', { ascending: false }).limit(500))
  ]);
  out.liberi = liberi;
  out.sopra = (liberi || []).filter(function(o) { return Number(o.importo) > out.soglia; });
  out.decisioni = decisioni;
  out.deleghe = deleghe;
  return out;
}

// ── 5. Domande ───────────────────────────────────────────────────────
async function datiDomandeRVC(dal) {
  if (!(await attivoRVC('verificaDomandeDisponibili'))) return null;
  return selRVC('domande', db.from('domande').select('id, rif_tabella, testo, da_nome, da_ruolo, a_nome, a_ruolo, stato, scadenza, risposta_il, creato_il')
    .gte('creato_il', dal).order('creato_il', { ascending: false }).limit(1000));
}

// ── 6. Errori nostri ─────────────────────────────────────────────────
async function datiErroriNostriRVC(dal) {
  const [revOk, resiOk, diffOk] = await Promise.all([attivoRVC('verificaRevisioniDisponibili'), attivoRVC('verificaResiOrdiniDisponibili'), attivoRVC('verificaDifferenzeDisponibili')]);
  const [revisioni, resi, diff] = await Promise.all([
    revOk ? selRVC('revisioni del preventivo', db.from('preventivi').select('id, numero, revisione, creato_il').gt('revisione', 0).gte('creato_il', dal).limit(500)) : Promise.resolve(null),
    resiOk ? selRVC('resi', db.from('ordini_fornitori_resi').select('id, causale, problema, segnalato_il, causale_il').in('causale', Object.keys(CAUSALI_RESO_NOSTRE_RVC)).gte('causale_il', dal).limit(500)) : Promise.resolve(null),
    diffOk ? selRVC('differenze dal cantiere', db.from('differenze_cantiere').select('id, causale, tipo, stato, segnalata_il').in('causale', Object.keys(CAUSALI_DIFF_NOSTRE_RVC)).gte('segnalata_il', dal).neq('stato', 'annullata').limit(500)) : Promise.resolve(null)
  ]);
  return { revisioni: revisioni, resi: resi, diff: diff };
}

// ── 8. Giorni stimati ed effettivi ───────────────────────────────────
async function datiFineLavoriRVC(dal) {
  if (!(await attivoRVC('verificaFineLavoriDisponibile'))) return null;
  const righe = await selRVC('fine lavori', db.from('commesse_fine_lavori').select('commessa_id, giorni_stimati, giorni_effettivi, causa_ritardo, causa_testo, segnata_il')
    .gte('segnata_il', dal).order('segnata_il', { ascending: false }).limit(500));
  if (righe === null) return null;
  const com = righe.length ? await leggiPerIdReport('commesse', 'id, codice', 'id', [...new Set(righe.map(function(r) { return String(r.commessa_id); }))]) : [];
  const codice = {};
  (com || []).forEach(function(c) { codice[String(c.id)] = c.codice; });
  return righe.map(function(r) {
    const st = r.giorni_stimati === null ? null : Number(r.giorni_stimati), ef = r.giorni_effettivi === null ? null : Number(r.giorni_effettivi);
    return { codice: codice[String(r.commessa_id)] || 'Commessa', stimati: st, effettivi: ef, scarto: st !== null && ef !== null ? Math.round((ef - st) * 10) / 10 : null,
      causa: (r.causa_ritardo ? String(r.causa_ritardo).replace(/_/g, ' ') : '') + (r.causa_testo ? (r.causa_ritardo ? ': ' : '') + r.causa_testo : '') };
  });
}

// ── 9. Correzioni manuali ────────────────────────────────────────────
async function datiCorrezioniRVC(dal) {
  const [voci, giorni] = await Promise.all([
    selRVC('quantità corrette', db.from('preventivi_voci').select('id, preventivo_id, descrizione, quantita, quantita_calcolata, quantita_motivo, aggiornato_il')
      .not('quantita_calcolata', 'is', null).gte('aggiornato_il', dal).limit(2000)),
    typeof reseGiorniUomoPronte === 'function' && reseGiorniUomoPronte()
      ? selRVC('giorni uomo corretti', db.from('preventivi_giorni_uomo').select('preventivo_id, giorni_calcolati, giorni_uomo, motivo_correzione, aggiornato_da_nome, aggiornato_il')
        .not('motivo_correzione', 'is', null).gte('aggiornato_il', dal).limit(500))
      : Promise.resolve(null)
  ]);
  const corrette = (voci || []).filter(function(v) { return Number(v.quantita) !== Number(v.quantita_calcolata); });
  const ids = [...new Set(corrette.map(function(v) { return String(v.preventivo_id); }).concat((giorni || []).map(function(g) { return String(g.preventivo_id); })))];
  const prev = ids.length ? await leggiPerIdReport('preventivi', 'id, numero', 'id', ids) : [];
  const numero = {};
  (prev || []).forEach(function(p) { numero[String(p.id)] = p.numero; });
  return {
    voci: voci === null ? null : corrette.map(function(v) {
      return { preventivo: numero[String(v.preventivo_id)] || 'Preventivo', descrizione: v.descrizione || '', calcolata: v.quantita_calcolata, quantita: v.quantita,
        motivo: (typeof MOTIVI_QUANTITA_VOCE !== 'undefined' && MOTIVI_QUANTITA_VOCE[v.quantita_motivo]) || String(v.quantita_motivo || '').replace(/_/g, ' ') };
    }),
    giorni: giorni === null ? null : giorni.map(function(g) {
      return { preventivo: numero[String(g.preventivo_id)] || 'Preventivo', calcolati: g.giorni_calcolati, giorni: g.giorni_uomo, chi: g.aggiornato_da_nome || '',
        motivo: (typeof MOTIVI_CORREZIONE_GIORNI !== 'undefined' && MOTIVI_CORREZIONE_GIORNI[g.motivo_correzione]) || g.motivo_correzione };
    })
  };
}

// ── 10. Documenti finali ─────────────────────────────────────────────
async function datiDocumentiFinaliRVC() {
  const out = { ritardo: null, invio: null };
  if (typeof leggiDocumentiFinaliDaFare === 'function') {
    const elenco = await leggiDocumentiFinaliDaFare().catch(function() { return null; });
    if (elenco) out.ritardo = elenco.filter(function(r) { return typeof inRitardoDocFin === 'function' ? inRitardoDocFin(r) : (r.entro_il && new Date(r.entro_il) < new Date()); });
  }
  if (await attivoRVC('verificaFatturaFinaleSaldoAttiva')) {
    try {
      const { data, error } = await db.rpc('giorni_fine_lavori_invio', { p_dal: aggiungiGiorniISO(dataLocaleISO(), -(RVC_GIORNI - 1)), p_al: dataLocaleISO() });
      if (!error && data) out.invio = data;
      else if (error) console.warn('Report del venerdì (fine lavori → invio):', error.message);
    } catch (e) { console.warn('Report del venerdì (fine lavori → invio):', e); }
  }
  return out;
}

// ── 11. «Entra come» ─────────────────────────────────────────────────
async function datiEntraComeRVC(dal) {
  const righe = await selRVC('Entra come', db.from('registro_azioni').select('tabella, azione, utente_reale_nome, agito_come_ruolo, agito_come_utente, quando')
    .not('agito_come_ruolo', 'is', null).gte('quando', dal).order('quando', { ascending: false }).limit(5000));
  if (righe === null) return null;
  const nomi = await nomiUtentiReport(righe.map(function(r) { return r.agito_come_utente; }));
  const gruppi = {};
  righe.forEach(function(r) {
    const come = r.agito_come_utente ? ((nomi[String(r.agito_come_utente)] || {}).nome || '') : '';
    const k = (r.utente_reale_nome || '—') + '|' + r.agito_come_ruolo + '|' + come;
    if (!gruppi[k]) gruppi[k] = { chi: r.utente_reale_nome || '—', ruolo: r.agito_come_ruolo, come: come, n: 0, tabelle: {}, ultima: r.quando };
    gruppi[k].n++;
    gruppi[k].tabelle[r.tabella] = (gruppi[k].tabelle[r.tabella] || 0) + 1;
  });
  return Object.values(gruppi).sort(function(a, b) { return b.n - a.n; });
}

// ── 12. Avanzamento dei lavori sul gestionale ────────────────────────
async function datiAvanzamentoRVC() {
  if (typeof NOVITA_RILASCI === 'undefined' || !Array.isArray(NOVITA_RILASCI)) return null;
  const dal = aggiungiGiorniISO(dataLocaleISO(), -RVC_GIORNI);
  const rilasciate = [], attesa = [];
  for (const n of NOVITA_RILASCI) {
    if (n.serve) {
      const attiva = typeof novitaAttiva === 'function' ? await novitaAttiva(n) : null;
      if (attiva !== true) { attesa.push(n); continue; }
    }
    const d = typeof dataNovita === 'function' ? dataNovita(n) : n.dal;
    if (d && d >= dal) rilasciate.push(Object.assign({ data: d }, n));
  }
  rilasciate.sort(function(a, b) { return a.data < b.data ? 1 : a.data > b.data ? -1 : 0; });
  return { rilasciate: rilasciate, attesa: attesa };
}

// ── Disegno ──────────────────────────────────────────────────────────
function tabellaRVC(intestazioni, righe, testoRiga) {
  const corte = righe.slice(0, RVC_MAX_RIGHE);
  return '<div class="tw"><table class="rvc-tabella"><thead><tr>' + intestazioni.map(function(h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
    corte.map(function(r) { return '<tr>' + testoRiga(r).map(function(c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' +
    (righe.length > RVC_MAX_RIGHE ? '<div class="rv-sotto rvc-altre">e altre ' + (righe.length - RVC_MAX_RIGHE) + ' righe</div>' : '');
}

function bloccoRVC(id, titolo, corpo) {
  return '<div class="rvc-blocco" id="' + id + '"><div class="rv-sotto2">' + titolo + '</div>' + corpo + '</div>';
}

const NON_DISP_RVC = 'Non disponibile ora (dati non ancora attivi o non leggibili): riprova con ↻ Aggiorna.';

function disegnaMetricheRVC(m) {
  const riep = [];   // [metrica, valore, nota] per la tabella in cima e il testo
  const testo = ['', '7. METRICHE DELLA SETTIMANA (ultimi ' + RVC_GIORNI + ' giorni)'];
  const blocchi = [];

  // 1. tempi per corsia
  if (!m.progetti) { blocchi.push(bloccoRVC('rvc-corsie', '⏱ Tempi per corsia', vuotoReport(NON_DISP_RVC))); riep.push(['Tempi per corsia', '—', 'non disponibile']); testo.push('- Tempi per corsia: non disponibili'); }
  else {
    const righe = [];
    m.progetti.corsie.forEach(function(f) {
      ['urgente', 'normale'].forEach(function(k) {
        const c = f.corsie[k];
        if (c) righe.push({ fase: f.fase.nome, corsia: k, n: c.n, media: mediaRVC(c.gg), max: c.max, lento: c.piuLento });
      });
    });
    const corpo = righe.length
      ? tabellaRVC(['Fase', 'Corsia', 'Usciti', 'Media', 'Il più lento'], righe, function(r) {
        return [esc(r.fase), r.corsia === 'urgente' ? '<span class="bx berr">🚨 urgente</span>' : 'normale', String(r.n), esc(ggRVC(r.media)), esc(ggRVC(r.max) + (r.lento ? ' · ' + r.lento : ''))];
      }) + (m.progetti.conUrgente ? '' : '<div class="rv-sotto">Corsia urgente non ancora attiva: tutti contati come normali.</div>')
      : vuotoReport('Nessun progetto uscito dalla verifica tecnica o dal preventivo in questi giorni.');
    blocchi.push(bloccoRVC('rvc-corsie', '⏱ Tempi per corsia (giorni lavorativi nella fase)', corpo));
    const tutti = [].concat.apply([], m.progetti.corsie.map(function(f) { return [].concat.apply([], Object.values(f.corsie).map(function(c) { return c.gg; })); }));
    riep.push(['Tempi per corsia', righe.length ? 'media ' + ggRVC(mediaRVC(tutti)) : 'nessuno', righe.map(function(r) { return r.fase.split(' (')[0] + ' ' + r.corsia + ' ' + ggRVC(r.media); }).join(' · ')]);
    testo.push('- Tempi per corsia: ' + (righe.length ? righe.map(function(r) { return r.fase + ' ' + r.corsia + ': ' + r.n + ' usciti, media ' + ggRVC(r.media) + ', max ' + ggRVC(r.max); }).join('; ') : 'nessun progetto uscito'));
  }

  // 2. completezza e «non noto» per venditore
  if (!m.progetti) { blocchi.push(bloccoRVC('rvc-venditori', '🧾 Completezza e «non noto» per venditore', vuotoReport(NON_DISP_RVC))); riep.push(['Completezza dei venditori', '—', 'non disponibile']); }
  else {
    const v = m.progetti.venditori;
    const inv = v.reduce(function(s, g) { return s + g.inviati; }, 0), rim = v.reduce(function(s, g) { return s + g.rimandati; }, 0);
    const nn = v.reduce(function(s, g) { return s + g.nonNoti; }, 0);
    const corpo = v.length
      ? tabellaRVC(['Venditore', 'Inviati', 'Tornati da integrare', 'Completezza', 'Campi «non noto»'], v, function(g) {
        return [esc(g.nome), String(g.inviati), String(g.rimandati), '<span class="bx ' + (g.indice >= 90 ? 'bok' : g.indice >= 70 ? 'bwarn' : 'berr') + '">' + g.indice + '%</span>',
          g.nonNoti ? g.nonNoti + ' in ' + g.conNonNoti + (g.conNonNoti === 1 ? ' progetto' : ' progetti') : '0'];
      }) + '<div class="rv-sotto">Completezza = progetti inviati che non sono tornati da integrare, su quelli inviati in questi giorni.</div>'
      : vuotoReport('Nessun progetto inviato dai venditori in questi giorni.');
    blocchi.push(bloccoRVC('rvc-venditori', '🧾 Completezza e «non noto» per venditore', corpo));
    riep.push(['Completezza dei venditori', inv ? Math.round((inv - rim) / inv * 100) + '%' : 'nessun invio', inv ? inv + ' inviati, ' + rim + ' tornati da integrare, ' + nn + ' campi «non noto»' : '']);
    testo.push('- Completezza dei venditori: ' + (v.length ? v.map(function(g) { return g.nome + ' ' + g.indice + '% (' + g.inviati + ' inviati, ' + g.rimandati + ' tornati, ' + g.nonNoti + ' non noto)'; }).join('; ') : 'nessun invio'));
  }

  // 3. prese in carico in ritardo
  const pc = m.prese;
  if (!pc) { blocchi.push(bloccoRVC('rvc-prese', '📥 Prese in carico in ritardo', vuotoReport(NON_DISP_RVC))); riep.push(['Prese in carico in ritardo', '—', 'non disponibile']); }
  else {
    const righe = pc.tardi.map(function(x) { return { codice: x.codice, stato: 'presa in carico' + (x.chi ? ' da ' + x.chi : ''), gg: x.gg }; })
      .concat(pc.aperte.map(function(x) { return { codice: x.codice, stato: 'ancora da prendere in carico', gg: x.gg }; }));
    const corpo = righe.length
      ? tabellaRVC(['Commessa', 'Stato', 'Giorni lavorativi'], righe, function(r) { return [esc(r.codice), esc(r.stato), '<span class="bx berr">' + esc(ggRVC(r.gg)) + '</span>']; })
      : vuotoReport('✅ Nessuna presa in carico oltre ' + ggRVC(pc.soglia) + ' lavorativi.');
    blocchi.push(bloccoRVC('rvc-prese', '📥 Prese in carico in ritardo (oltre ' + ggRVC(pc.soglia) + ' lavorativi)', corpo));
    riep.push(['Prese in carico in ritardo', String(righe.length), pc.fatte.length + ' prese in carico in questi giorni, ' + pc.tardi.length + ' in ritardo; ' + pc.aperte.length + ' ancora da prendere oltre il tempo']);
    testo.push('- Prese in carico in ritardo: ' + righe.length + (righe.length ? ' (' + righe.map(function(r) { return r.codice + ' ' + ggRVC(r.gg); }).join(', ') + ')' : ''));
  }

  // 4. spese fuori budget e ratifiche
  const sp = m.spese;
  {
    let corpo = '';
    if (sp.liberi === null) corpo += '<div class="rv-sotto">Ordini liberi: non disponibili.</div>';
    else if (!sp.liberi.length) corpo += '<div class="rv-sotto">Nessun ordine libero (senza offerta) in questi giorni.</div>';
    else {
      corpo += tabellaRVC(['Ordine', 'Fornitore', 'Importo', 'Stato', 'Da'], sp.liberi, function(o) {
        const sopra = Number(o.importo) > sp.soglia;
        return [esc(o.codice || 'Ordine'), esc(o.fornitore_ragione_sociale || ''), (sopra ? '<span class="bx bwarn">' : '') + esc(euro(o.importo)) + (sopra ? '</span>' : ''),
          esc(o.stato === 'da_approvare' ? 'da approvare' : o.approvato_il ? 'approvato' : String(o.stato || '').replace(/_/g, ' ')), esc(o.creato_da_nome || '')];
      });
    }
    if (sp.decisioni && sp.decisioni.length) {
      corpo += '<div class="rv-sotto">Ratifiche e ordini da approvare arrivati: ' + sp.decisioni.length + ' (' + sp.decisioni.filter(function(a) { return a.stato === 'aperto'; }).length + ' ancora aperti).</div>';
    }
    if (sp.deleghe && sp.deleghe.length) {
      corpo += '<div class="rv-sotto2" style="font-weight:500">🤝 Deleghe usate</div>' +
        tabellaRVC(['Quando', 'Delegato', 'Cosa', 'Importo'], sp.deleghe, function(d) {
          return [esc(new Date(d.quando).toLocaleDateString('it-IT')), esc(d.delegato_nome || ''), esc((typeof NOMI_AZIONE_DELEGA !== 'undefined' && NOMI_AZIONE_DELEGA[d.azione]) || String(d.azione || '').replace(/_/g, ' ')) + (d.testo ? ' · ' + esc(String(d.testo).slice(0, 80)) : ''), d.importo ? esc(euro(d.importo)) : ''];
        });
    }
    corpo += '<div class="rv-sotto">Le richieste di spesa dei cantieri non sono ancora nel gestionale: qui contano ordini liberi, ratifiche e deleghe.</div>';
    blocchi.push(bloccoRVC('rvc-spese', '💶 Spese fuori budget e ratifiche', corpo));
    const nLib = sp.liberi ? sp.liberi.length : null;
    riep.push(['Spese fuori budget e ratifiche', nLib === null ? '—' : nLib + (nLib === 1 ? ' ordine libero' : ' ordini liberi'),
      (sp.sopra.length ? sp.sopra.length + ' sopra ' + euro(sp.soglia) + ' · ' : '') + (sp.decisioni ? sp.decisioni.length + ' ratifiche/approvazioni' : '') + (sp.deleghe ? ' · ' + sp.deleghe.length + ' deleghe usate' : '')]);
    testo.push('- Spese fuori budget: ' + (nLib === null ? 'ordini liberi non disponibili' : nLib + ' ordini liberi (' + euro((sp.liberi || []).reduce(function(s, o) { return s + (Number(o.importo) || 0); }, 0)) + '), ' + sp.sopra.length + ' sopra la soglia') +
      (sp.decisioni ? '; ratifiche/approvazioni ' + sp.decisioni.length : '') + (sp.deleghe ? '; deleghe usate ' + sp.deleghe.length : ''));
  }

  // 5. domande
  const dm = m.domande;
  if (dm === null) { blocchi.push(bloccoRVC('rvc-domande', '❓ Domande', vuotoReport(NON_DISP_RVC))); riep.push(['Domande', '—', 'non disponibile']); }
  else {
    const per = {};
    dm.forEach(function(d) {
      const k = (d.da_ruolo || '') + '|' + (d.a_ruolo || '');
      if (!per[k]) per[k] = { da: d.da_ruolo, a: d.a_ruolo, n: 0, senza: 0, scadute: 0 };
      per[k].n++;
      if (d.stato === 'aperta') { per[k].senza++; if (d.scadenza && new Date(d.scadenza) < new Date()) per[k].scadute++; }
    });
    const gruppi = Object.values(per).sort(function(a, b) { return b.n - a.n; });
    const acquisti = dm.filter(function(d) { return d.da_ruolo === 'commerciale'; }).length;
    const senza = gruppi.reduce(function(s, g) { return s + g.senza; }, 0), scadute = gruppi.reduce(function(s, g) { return s + g.scadute; }, 0);
    const corpo = dm.length
      ? tabellaRVC(['Da', 'A', 'Domande', 'Senza risposta', 'Scadute'], gruppi, function(g) {
        return [esc(etichettaRuolo(g.da)), esc(etichettaRuolo(g.a)), String(g.n), String(g.senza), g.scadute ? '<span class="bx berr">' + g.scadute + '</span>' : '0'];
      }) + '<div class="rv-sotto">Di Acquisti (anche quelle girate dai fornitori): ' + acquisti + '.</div>'
      : vuotoReport('Nessuna domanda nel gestionale in questi giorni.');
    blocchi.push(bloccoRVC('rvc-domande', '❓ Domande (anche dei fornitori)', corpo));
    riep.push(['Domande', String(dm.length), senza + ' senza risposta' + (scadute ? ' (' + scadute + ' scadute)' : '') + ', ' + acquisti + ' di Acquisti']);
    testo.push('- Domande: ' + dm.length + ', ' + senza + ' senza risposta, ' + scadute + ' scadute, ' + acquisti + ' di Acquisti (anche girate dai fornitori)');
  }

  // 6. da rivedere per errore nostro
  const er = m.errori;
  {
    const righe = [
      ['Nuove revisioni del preventivo', er.revisioni],
      ['Resi per errore di rilievo o di progetto', er.resi],
      ['Differenze dal cantiere per rilievo TOLI o errore di posa', er.diff],
      ['Progetti tornati da integrare', m.progetti ? new Array(m.progetti.rimandi).fill(0) : null]
    ];
    const corpo = tabellaRVC(['Cosa', 'Quante'], righe, function(r) { return [esc(r[0]), r[1] === null ? '—' : (r[1].length ? '<span class="bx bwarn">' + r[1].length + '</span>' : '0')]; }) +
      '<div class="rv-sotto">Le revisioni del preventivo non hanno ancora il motivo: sono tutte quelle fatte, anche su richiesta del cliente.</div>';
    blocchi.push(bloccoRVC('rvc-errori', '🔁 Da rivedere per errore nostro', corpo));
    const tot = righe.reduce(function(s, r) { return s + (r[1] ? r[1].length : 0); }, 0);
    riep.push(['Da rivedere per errore nostro', String(tot), righe.filter(function(r) { return r[1] && r[1].length; }).map(function(r) { return r[1].length + ' ' + r[0].toLowerCase(); }).join(' · ')]);
    testo.push('- Da rivedere per errore nostro: ' + righe.map(function(r) { return r[0] + ' ' + (r[1] === null ? 'n.d.' : r[1].length); }).join(', '));
  }

  // 7. campi che causano domande
  const cc = m.campi;
  if (!cc) { blocchi.push(bloccoRVC('rvc-campi', '🔎 Campi che causano domande', vuotoReport(NON_DISP_RVC))); riep.push(['Campi che causano domande', '—', 'non disponibile']); }
  else {
    const corpo = cc.length
      ? tabellaRVC(['Campo', '«Non noto» nelle schede', 'Citato in integrazioni e domande'], cc, function(c) { return [esc(c.nome), String(c.nonNoto), String(c.citato)]; })
      : vuotoReport('✅ Nessun campo lasciato «non noto» o citato nelle integrazioni e nelle domande di questi giorni.');
    blocchi.push(bloccoRVC('rvc-campi', '🔎 Campi che causano domande', corpo));
    riep.push(['Campi che causano domande', String(cc.length), cc.slice(0, 3).map(function(c) { return c.nome; }).join(', ')]);
    testo.push('- Campi che causano domande: ' + (cc.length ? cc.slice(0, RVC_MAX_RIGHE).map(function(c) { return c.nome + ' (' + c.nonNoto + ' non noto, ' + c.citato + ' citato)'; }).join(', ') : 'nessuno'));
  }

  // 8. giorni stimati ed effettivi
  const fl = m.fineLavori;
  if (fl === null) { blocchi.push(bloccoRVC('rvc-giorni', '📏 Giorni stimati ed effettivi', vuotoReport(NON_DISP_RVC))); riep.push(['Giorni stimati ed effettivi', '—', 'non disponibile']); }
  else {
    const scarto = mediaRVC(fl.map(function(r) { return r.scarto; }));
    const corpo = fl.length
      ? tabellaRVC(['Commessa', 'Stimati', 'Effettivi', 'Scarto', 'Causa'], fl, function(r) {
        return [esc(r.codice), numRVC(r.stimati), numRVC(r.effettivi), r.scarto > 0 ? '<span class="bx berr">+' + numRVC(r.scarto) + '</span>' : numRVC(r.scarto), esc(r.causa)];
      })
      : vuotoReport('Nessuna fine lavori segnata in questi giorni.');
    blocchi.push(bloccoRVC('rvc-giorni', '📏 Giorni stimati ed effettivi (fine lavori segnate)', corpo));
    riep.push(['Giorni stimati ed effettivi', fl.length ? 'scarto medio ' + (scarto > 0 ? '+' : '') + numRVC(scarto) : 'nessuna', fl.length + (fl.length === 1 ? ' fine lavori' : ' fine lavori') + ', ' + fl.filter(function(r) { return r.scarto > 0; }).length + ' oltre la stima']);
    testo.push('- Giorni stimati ed effettivi: ' + (fl.length ? fl.map(function(r) { return r.codice + ' ' + numRVC(r.stimati) + ' → ' + numRVC(r.effettivi); }).join(', ') + '; scarto medio ' + numRVC(scarto) : 'nessuna fine lavori'));
  }

  // 9. correzioni manuali
  const co = m.correzioni;
  {
    let corpo = '';
    if (co.voci === null) corpo += '<div class="rv-sotto">Quantità delle voci: non disponibili.</div>';
    else if (!co.voci.length) corpo += '<div class="rv-sotto">Nessuna quantità corretta a mano rispetto al modello.</div>';
    else corpo += tabellaRVC(['Preventivo', 'Voce', 'Calcolata', 'Messa', 'Motivo'], co.voci, function(v) { return [esc(v.preventivo), esc(String(v.descrizione).slice(0, 60)), numRVC(v.calcolata), numRVC(v.quantita), esc(v.motivo)]; });
    if (co.giorni === null) corpo += '<div class="rv-sotto">Rese e giorni uomo: non ancora attivi.</div>';
    else if (!co.giorni.length) corpo += '<div class="rv-sotto">Nessun giorno uomo corretto a mano rispetto alle rese.</div>';
    else corpo += tabellaRVC(['Preventivo', 'Calcolati', 'Messi', 'Motivo', 'Chi'], co.giorni, function(g) { return [esc(g.preventivo), numRVC(g.calcolati), numRVC(g.giorni), esc(g.motivo || ''), esc(g.chi)]; });
    blocchi.push(bloccoRVC('rvc-correzioni', '✏️ Correzioni manuali a rese e quantità', corpo));
    const n = (co.voci || []).length + (co.giorni || []).length;
    riep.push(['Correzioni manuali a rese e quantità', co.voci === null && co.giorni === null ? '—' : String(n), (co.voci ? co.voci.length + ' quantità' : '') + (co.giorni ? ', ' + co.giorni.length + ' giorni uomo' : '')]);
    testo.push('- Correzioni manuali: ' + (co.voci === null ? 'quantità n.d.' : co.voci.length + ' quantità') + ', ' + (co.giorni === null ? 'giorni uomo n.d.' : co.giorni.length + ' giorni uomo'));
  }

  // 10. documenti finali
  const df = m.documenti;
  {
    let corpo = '';
    if (df.ritardo === null) corpo += '<div class="rv-sotto">Documenti finali: non disponibili.</div>';
    else if (!df.ritardo.length) corpo += vuotoReport('✅ Nessun documento finale in ritardo.');
    else corpo += tabellaRVC(['Commessa', 'Documento', 'Stato', 'Entro il'], df.ritardo, function(r) {
      return [esc((r.codice || '') + (r.cliente ? ' · ' + r.cliente : '')), esc(typeof nomeTipoDocFin === 'function' ? nomeTipoDocFin(r.tipo) : r.tipo),
        esc(((typeof STATI_DOCFIN !== 'undefined' && STATI_DOCFIN[r.stato]) || { nome: r.stato }).nome), '<span class="bx berr">' + esc(r.entro_il ? new Date(r.entro_il).toLocaleDateString('it-IT') : '') + '</span>'];
    });
    if (df.invio && df.invio.commesse) corpo += '<div class="rv-sotto">Dalla fine lavori all\'invio dei documenti: ' + df.invio.commesse + (df.invio.commesse === 1 ? ' commessa' : ' commesse') + ' consegnate, in media ' + ggRVC(df.invio.media_giorni) + '.</div>';
    else if (df.invio) corpo += '<div class="rv-sotto">Nessuna commessa con tutti i documenti consegnati in questi giorni.</div>';
    blocchi.push(bloccoRVC('rvc-documenti', '📑 Documenti finali in ritardo', corpo));
    riep.push(['Documenti finali in ritardo', df.ritardo === null ? '—' : String(df.ritardo.length), df.invio && df.invio.commesse ? 'fine lavori → invio in media ' + ggRVC(df.invio.media_giorni) : '']);
    testo.push('- Documenti finali in ritardo: ' + (df.ritardo === null ? 'n.d.' : df.ritardo.length) + (df.invio && df.invio.commesse ? '; fine lavori → invio: ' + df.invio.commesse + ' commesse, media ' + ggRVC(df.invio.media_giorni) : ''));
  }

  // 11. Entra come
  const ec = m.entraCome;
  if (ec === null) { blocchi.push(bloccoRVC('rvc-entra-come', '👁️ Azioni fatte con «Entra come»', vuotoReport(NON_DISP_RVC))); riep.push(['Azioni con «Entra come»', '—', 'non disponibile']); }
  else {
    const n = ec.reduce(function(s, g) { return s + g.n; }, 0);
    const corpo = ec.length
      ? tabellaRVC(['Chi', 'Come', 'Azioni', 'Su'], ec, function(g) {
        return [esc(g.chi), esc(etichettaRuolo(g.ruolo) + (g.come ? ' (' + g.come + ')' : '')), String(g.n),
          esc(Object.keys(g.tabelle).sort(function(a, b) { return g.tabelle[b] - g.tabelle[a]; }).slice(0, 4).map(function(t) { return t.replace(/_/g, ' ') + ' ' + g.tabelle[t]; }).join(', '))];
      })
      : vuotoReport('Nessuna modifica fatta con «Entra come» in questi giorni.');
    blocchi.push(bloccoRVC('rvc-entra-come', '👁️ Azioni fatte con «Entra come»', corpo));
    riep.push(['Azioni con «Entra come»', String(n), ec.map(function(g) { return g.chi + ' come ' + etichettaRuolo(g.ruolo); }).slice(0, 3).join(', ')]);
    testo.push('- Azioni con Entra come: ' + n + (ec.length ? ' (' + ec.map(function(g) { return g.chi + ' come ' + etichettaRuolo(g.ruolo) + ' ' + g.n; }).join(', ') + ')' : ''));
  }

  // 12. avanzamento dei lavori sul gestionale
  const av = m.avanzamento;
  if (!av) { riep.push(['Lavori sul gestionale', '—', 'non disponibile']); }
  else {
    let corpo = av.rilasciate.length
      ? tabellaRVC(['Lavoro', 'Cosa', 'Dal'], av.rilasciate, function(n) { return [esc(n.id), esc(n.titolo), esc(fd(n.data))]; })
      : vuotoReport('Nessuna novità rilasciata in questi giorni.');
    if (av.attesa.length) corpo += '<div class="rv-sotto">Pronti, aspettano l\'aggiornamento del database: ' + esc(av.attesa.map(function(n) { return n.id + ' ' + n.titolo; }).join(' · ')) + '.</div>';
    blocchi.push(bloccoRVC('rvc-avanzamento', '🛠 Avanzamento dei lavori sul gestionale', corpo));
    riep.push(['Lavori sul gestionale', av.rilasciate.length + ' rilasciati', av.attesa.length ? av.attesa.length + ' aspettano il database' : '']);
    testo.push('- Lavori sul gestionale: ' + av.rilasciate.length + ' rilasciati' + (av.rilasciate.length ? ' (' + av.rilasciate.map(function(n) { return n.id; }).join(', ') + ')' : '') + ', ' + av.attesa.length + ' aspettano il database');
  }

  const sommario = '<div class="tw"><table class="rvc-tabella" id="rvc-sommario"><thead><tr><th>Metrica</th><th>Settimana</th><th>Dettaglio</th></tr></thead><tbody>' +
    riep.map(function(r) { return '<tr><td>' + esc(r[0]) + '</td><td><b>' + esc(r[1]) + '</b></td><td>' + esc(r[2] || '') + '</td></tr>'; }).join('') + '</tbody></table></div>';
  return { html: sommario + blocchi.join(''), testo: testo };
}

async function caricaMetricheRVC() {
  const dal = dalReportCompleto();
  const avvolgi = function(p, vuoto) { return p.catch(function(e) { console.warn('Report del venerdì (metriche):', e); return vuoto; }); };
  const [progetti, prese, spese, domande, errori, fineLavori, correzioni, documenti, entraCome, avanzamento] = await Promise.all([
    avvolgi(datiProgettiRVC(dal), null),
    avvolgi(datiPreseInCaricoRVC(dal), null),
    avvolgi(datiSpeseRVC(dal), { liberi: null, sopra: [], soglia: 2000, decisioni: null, deleghe: null }),
    avvolgi(datiDomandeRVC(dal), null),
    avvolgi(datiErroriNostriRVC(dal), { revisioni: null, resi: null, diff: null }),
    avvolgi(datiFineLavoriRVC(dal), null),
    avvolgi(datiCorrezioniRVC(dal), { voci: null, giorni: null }),
    avvolgi(datiDocumentiFinaliRVC(), { ritardo: null, invio: null }),
    avvolgi(datiEntraComeRVC(dal), null),
    avvolgi(datiAvanzamentoRVC(), null)
  ]);
  const campi = await avvolgi(campiCheCausanoDomande(progetti, domande), null);
  return { progetti, prese, spese, domande, errori, fineLavori, correzioni, documenti, entraCome, avanzamento, campi };
}

if (typeof loadReportVenerdi === 'function') {
  const reportPrimaCompleto = loadReportVenerdi;
  // eslint-disable-next-line no-global-assign
  loadReportVenerdi = async function() {
    RVC.dati = null;
    const r = await reportPrimaCompleto.apply(this, arguments);
    try {
      if (ROLE !== 'titolare') return r;
      const mio = REPORT_VENERDI.caricamento;
      const box = ge('rv-contenuto');
      if (!box || ge('rv-metriche')) return r;
      box.insertAdjacentHTML('beforeend', sezioneReport('rv-metriche', '📈 Metriche della settimana',
        'Ultimi ' + RVC_GIORNI + ' giorni. I tempi sono in giorni lavorativi.', '<div class="avv-vuoto" id="rvc-attesa">⏳ Conto le metriche…</div>'));
      const m = await caricaMetricheRVC();
      if (mio !== REPORT_VENERDI.caricamento) return r;
      const sez = ge('rv-metriche');
      if (!sez) return r;
      const d = disegnaMetricheRVC(m);
      const attesa = ge('rvc-attesa');
      if (attesa) attesa.outerHTML = d.html;
      RVC.dati = m;
      REPORT_VENERDI.testo += '\n' + d.testo.join('\n');
      const area = ge('rv-testo');
      if (area) area.value = REPORT_VENERDI.testo;
    } catch (e) {
      console.warn('Report del venerdì (metriche):', e);
      const attesa = ge('rvc-attesa');
      if (attesa) attesa.textContent = NON_DISP_RVC;
    }
    return r;
  };
}

// ── PDF ──────────────────────────────────────────────────────────────
function testoNodoRVC(el) { return String(el.innerText || el.textContent || '').replace(/\s+\n/g, '\n').replace(/[ \t]+/g, ' ').trim(); }

// Pezzi da stampare di una sezione, nell'ordine: { tipo: 'tabella'|'testo'|'sotto', el|testo }
function pezziSezioneRVC(nodo, out) {
  out = out || [];
  Array.prototype.forEach.call(nodo.children, function(el) {
    if (el.matches('.rv-titolo, button, .avv-azioni, summary')) return;
    if (el.matches('details.rv-dettaglio')) return;          // liste di dettaglio: restano nella pagina
    if (el.tagName === 'TABLE') { out.push({ tipo: 'tabella', el: el }); return; }
    if (el.matches('.rv-sotto2')) { out.push({ tipo: 'sotto', testo: testoNodoRVC(el) }); return; }
    if (el.matches('.rv-sotto, .avv-vuoto')) { out.push({ tipo: 'testo', testo: testoNodoRVC(el) }); return; }
    if (el.matches('.avv-card')) {
      const t = testoNodoRVC(el).replace(/\n?Apri ›/g, '').replace(/\n+/g, ' · ');
      if (t) out.push({ tipo: 'testo', testo: '• ' + t });
      return;
    }
    pezziSezioneRVC(el, out);
  });
  return out;
}

async function scaricaPdfReportVenerdi() {
  if (ROLE !== 'titolare') return;
  if (RVC.pdfInCorso) return;
  const box = ge('rv-contenuto');
  if (!box || !box.querySelector('.rv-sezione') || /Preparo il report/.test(box.innerText)) { toast('Il report non è ancora pronto: aspetta qualche secondo', 'err'); return; }
  if (ge('rvc-attesa')) { toast('Sto ancora contando le metriche: riprova tra poco', 'err'); return; }
  RVC.pdfInCorso = true;
  const btn = ge('rv-btn-pdf');
  if (btn) btn.disabled = true;
  try {
    if (!(await preparaPDF())) return;
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const L = 14, W = doc.internal.pageSize.getWidth() - 2 * L, H = doc.internal.pageSize.getHeight();
    let y = 16;
    const spazio = function(h) { if (y + h > H - 14) { doc.addPage(); y = 16; } };
    const scrivi = function(t, dim, grassetto, colore) {
      if (!t) return;
      doc.setFont('helvetica', grassetto ? 'bold' : 'normal');
      doc.setFontSize(dim);
      doc.setTextColor.apply(doc, colore || [30, 30, 30]);
      const righe = doc.splitTextToSize(String(t), W);
      righe.forEach(function(r) { spazio(dim * 0.45); doc.text(r, L, y); y += dim * 0.45; });
      y += 1.2;
    };
    const tabella = function(opz) {
      spazio(14);
      doc.autoTable(Object.assign({ startY: y, margin: { left: L, right: L }, theme: 'grid', styles: { fontSize: 8, cellPadding: 1.6, overflow: 'linebreak' },
        headStyles: { fillColor: [192, 57, 43], textColor: 255, fontStyle: 'bold' } }, opz));
      y = doc.lastAutoTable.finalY + 4;
    };
    scrivi('TOLI Fire - Report del venerdì', 16, true, [192, 57, 43]);
    scrivi(testoNodoRVC(ge('rv-data')), 9, false, [90, 90, 90]);
    const stat = Array.prototype.map.call(document.querySelectorAll('#rv-riepilogo .stat'), function(s) {
      return [testoNodoRVC(s.querySelector('.rv-num') || s), testoNodoRVC(s.querySelector('.rv-lab') || s)];
    });
    if (stat.length) tabella({ head: [['Numero', 'Cosa']], body: stat, columnStyles: { 0: { cellWidth: 22, fontStyle: 'bold', halign: 'right' } } });
    box.querySelectorAll('.rv-sezione').forEach(function(sez) {
      spazio(20);
      y += 2;
      scrivi(testoNodoRVC(sez.querySelector('.rv-titolo') || sez), 12.5, true, [20, 20, 20]);
      pezziSezioneRVC(sez).forEach(function(p) {
        if (p.tipo === 'tabella') tabella({ html: p.el, useCss: false });
        else if (p.tipo === 'sotto') scrivi(p.testo, 10, true);
        else scrivi(p.testo, 8.5, false, [60, 60, 60]);
      });
    });
    const pagine = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pagine; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(130, 130, 130);
      doc.text('Report del venerdì · uso interno · pagina ' + i + ' di ' + pagine, L, H - 7);
    }
    doc.save('report-venerdi-' + dataLocaleISO() + '.pdf');
    toast('PDF del report scaricato', 'ok');
  } catch (e) {
    console.warn('Report del venerdì (PDF):', e);
    toast('PDF non creato: ' + (e && e.message ? e.message : e), 'err');
  } finally {
    RVC.pdfInCorso = false;
    if (btn) btn.disabled = false;
  }
}
