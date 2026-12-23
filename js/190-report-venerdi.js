// ── F24.2 — REPORT DEL VENERDÌ (minimo, nessun SQL nuovo) ────────────
// Pagina pg-report-venerdi, SOLO titolare (e informatico, che ha ROLE
// 'titolare'), voce "📊 Report del venerdì" nel menu dopo "⚖️ Decisioni".
// Una fotografia della settimana da leggere alla riunione del venerdì, in
// quattro parti (piano del titolare):
// 1. PRATICHE FERME per stato e giorni: commesse aperte (non chiuse né
//    annullate) per stato, con i giorni lavorativi da quando sono in quello
//    stato (ultimo passaggio in commesse_storico, altrimenti la nascita);
//    progetti tecnici in verifica tecnica, pronti per il preventivo, da
//    Acquisti e in preventivazione (ultimo passaggio in
//    progetti_tecnici_storico, altrimenti aggiornato_il). "Ferma" = nello
//    stesso stato da almeno REPORT_VENERDI_FERMA_GG giorni lavorativi
//    (SCELTA DICHIARATA: 5, da confermare da Toli).
// 2. AVVISI SCADUTI PER PERSONA: avvisi aperti con la scadenza passata
//    (tabella avvisi di sql/65, che il titolare legge tutta), raggruppati
//    per destinatario (persona; "tutti i …" se l'avviso è del ruolo),
//    con quanti sono risaliti e il ritardo del più vecchio. Le prove
//    (avvisi.prova) si vedono con l'etichetta 🧪 prova.
// 3. PRATICHE RIMANDATE DA INTEGRARE, PER VENDITORE: progetti tecnici
//    'da_integrare' per rappresentante, da quanti giorni lavorativi, se
//    la richiesta è già stata letta e quanti sono oltre il tempo per
//    rispondere (scadenze del motore, integrazioniOltreTAM di js/46).
// 4. DECISIONI DEL TITOLARE IN ATTESA: le decisioni aperte di js/60
//    (leggiDecisioniAperte, con l'attesa in giorni lavorativi) e le cose da
//    controllare del titolare di "Cosa tocca a me" (stesse fonti e stessi
//    conteggi di js/46, leggiFontiToccaAMePerPagina).
// "📋 Testo per la riunione" = lo stesso report in testo semplice da
// copiare (per esempio nell'app esterna "Organo di controllo").
// Legge solo tabelle e funzioni che ci sono già, con le RLS del titolare:
// nessuna scrittura. Senza sql/65 la parte 2 dice "avvisi non ancora
// attivi" e la parte 4 mostra solo le fonti di "Cosa tocca a me".
// NON ancora nel report (righe promesse da altri moduli, da aggiungere
// con fonti nuove): azioni "come" del registro, resi, lavorazioni senza
// modello, deleghe usate, giorni fine lavori → invio.

const REPORT_VENERDI_FERMA_GG = 5;  // giorni lavorativi nello stesso stato = "ferma"
const STATI_PROGETTO_REPORT = ['in_verifica_tecnica', 'pronto_per_preventivo', 'inviato_a_commerciale', 'in_preventivazione'];
const REPORT_VENERDI = { caricamento: 0, fonti: [], testo: '' };

function ggLavDaReport(iso) {
  if (!iso) return null;
  const d = dataLocaleISO(new Date(iso));
  return typeof giorniLavorativiTra === 'function' ? giorniLavorativiTra(d, dataLocaleISO()) : giorniTraISO(d, dataLocaleISO());
}

function testoGgReport(gg) {
  if (gg === null || gg === undefined) return '';
  if (gg <= 0) return 'da oggi';
  return gg + (gg === 1 ? ' giorno lavorativo' : ' giorni lavorativi');
}

// Legge a blocchi di 100 id (indirizzi corti); null = errore.
async function leggiPerIdReport(tabella, colonne, campo, ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from(tabella).select(colonne).in(campo, ids.slice(i, i + 100));
    if (error) { console.warn('Report del venerdì (' + tabella + '):', error.message); return null; }
    out.push.apply(out, data || []);
  }
  return out;
}

// Ultimo ingresso nello stato attuale: { id: iso }
function ultimoIngressoReport(righe, campoId, campoStato, campoData, statoDi) {
  const m = {};
  (righe || []).forEach(function(r) {
    const id = String(r[campoId]);
    if (r[campoStato] !== statoDi[id]) return;
    if (!m[id] || String(r[campoData]) > String(m[id])) m[id] = r[campoData];
  });
  return m;
}

async function nomiUtentiReport(ids) {
  const m = {};
  const lista = [...new Set((ids || []).filter(Boolean).map(String))];
  if (!lista.length) return m;
  const righe = await leggiPerIdReport('utenti', 'id, nome, cognome, ruolo', 'id', lista);
  (righe || []).forEach(function(u) {
    m[String(u.id)] = { nome: [u.nome, u.cognome].filter(Boolean).join(' ').trim(), ruolo: u.ruolo };
  });
  return m;
}

// ── 1. Pratiche ferme ────────────────────────────────────────────────
async function datiPraticheFermeReport() {
  const out = { commesse: null, progetti: null };
  const { data: com, error } = await db.from('commesse')
    .select('id, codice, stato, titolo, creato_il, clienti(ragione_sociale)')
    .not('stato', 'in', '(chiusa,annullata)').limit(1000);
  if (error) console.warn('Report del venerdì (commesse):', error.message);
  else {
    const statoDi = {};
    (com || []).forEach(function(c) { statoDi[String(c.id)] = c.stato; });
    const storico = com && com.length
      ? await leggiPerIdReport('commesse_storico', 'commessa_id, a_stato, cambiato_il', 'commessa_id', com.map(function(c) { return c.id; }))
      : [];
    const da = ultimoIngressoReport(storico, 'commessa_id', 'a_stato', 'cambiato_il', statoDi);
    out.commesse = (com || []).map(function(c) {
      return { id: c.id, codice: c.codice, stato: c.stato, titolo: c.titolo || '',
        cliente: (c.clienti && c.clienti.ragione_sociale) || '', gg: ggLavDaReport(da[String(c.id)] || c.creato_il) };
    });
  }
  const { data: prog, error: e2 } = await db.from('progetti_tecnici')
    .select('id, titolo, stato, aggiornato_il, clienti(ragione_sociale)')
    .in('stato', STATI_PROGETTO_REPORT).limit(1000);
  if (e2) console.warn('Report del venerdì (progetti):', e2.message);
  else {
    const statoDi = {};
    (prog || []).forEach(function(p) { statoDi[String(p.id)] = p.stato; });
    const storico = prog && prog.length
      ? await leggiPerIdReport('progetti_tecnici_storico', 'progetto_id, stato_successivo, creato_il', 'progetto_id', prog.map(function(p) { return p.id; }))
      : [];
    const da = ultimoIngressoReport(storico, 'progetto_id', 'stato_successivo', 'creato_il', statoDi);
    out.progetti = (prog || []).map(function(p) {
      return { id: p.id, titolo: p.titolo || 'Progetto', stato: p.stato,
        cliente: (p.clienti && p.clienti.ragione_sociale) || '', gg: ggLavDaReport(da[String(p.id)] || p.aggiornato_il) };
    });
  }
  return out;
}

function nomeStatoReport(tipo, stato) {
  if (tipo === 'commessa') return (typeof ETICHETTE_STATO_COMMESSA !== 'undefined' && ETICHETTE_STATO_COMMESSA[stato]) || stato;
  const nome = typeof nomeStatoProgettoVenditore === 'function' ? nomeStatoProgettoVenditore(stato) : String(stato).replace(/_/g, ' ');
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

// Righe per stato: [{ stato, nome, tutte, ferme: [...] }] nell'ordine degli stati
function perStatoReport(elenco, ordine, tipo) {
  return ordine.map(function(s) {
    const tutte = elenco.filter(function(x) { return x.stato === s; });
    const ferme = tutte.filter(function(x) { return x.gg !== null && x.gg >= REPORT_VENERDI_FERMA_GG; })
      .sort(function(a, b) { return b.gg - a.gg; });
    return { stato: s, nome: nomeStatoReport(tipo, s), tutte: tutte, ferme: ferme };
  }).filter(function(r) { return r.tutte.length; });
}

function htmlPraticaReport(tipo, x) {
  const apri = tipo === 'commessa'
    ? (canAccessPage('commessa-detail') ? 'openCommessaDetail(this.dataset.id)' : '')
    : (canAccessPage('progetto-detail') && typeof openProgettoDetail === 'function' ? 'openProgettoDetail(this.dataset.id)' : '');
  const nome = tipo === 'commessa' ? (x.codice || 'Commessa') + (x.titolo ? ' · ' + x.titolo : '') : x.titolo;
  return '<div class="avv-card' + (x.gg >= REPORT_VENERDI_FERMA_GG * 2 ? ' scaduto' : '') + '">' +
    '<div class="avv-testo">' + esc(nome) + '</div>' +
    '<div class="avv-meta">' + (x.cliente ? esc(x.cliente) + ' · ' : '') + '<span class="avv-scaduto">ferma da ' + esc(testoGgReport(x.gg)) + '</span></div>' +
    (apri ? '<div class="avv-azioni"><button type="button" class="btn sm" data-id="' + esc(x.id) + '" onclick="' + apri + '">Apri ›</button></div>' : '') +
  '</div>';
}

function htmlTabellaFermeReport(tipo, righe) {
  return '<div class="tw"><table><thead><tr><th>Stato</th><th>Aperte</th><th>Ferme</th><th>La più ferma</th></tr></thead><tbody>' +
    righe.map(function(r) {
      const prima = r.ferme[0];
      return '<tr><td>' + esc(r.nome) + '</td><td>' + r.tutte.length + '</td>' +
        '<td>' + (r.ferme.length ? '<span class="bx bwarn">' + r.ferme.length + '</span>' : '0') + '</td>' +
        '<td>' + (prima ? esc((tipo === 'commessa' ? prima.codice : prima.titolo) || '') + ' · ' + esc(testoGgReport(prima.gg)) : '—') + '</td></tr>';
    }).join('') + '</tbody></table></div>' +
    righe.filter(function(r) { return r.ferme.length; }).map(function(r) {
      return '<details class="so-riquadro rv-dettaglio"><summary>' + esc(r.nome) + ': ' + r.ferme.length + (r.ferme.length === 1 ? ' ferma' : ' ferme') + '</summary>' +
        listaCorta(r.ferme.map(function(x) { return htmlPraticaReport(tipo, x); }), 5) + '</details>';
    }).join('');
}

// ── 2. Avvisi scaduti per persona ────────────────────────────────────
async function datiAvvisiScadutiReport() {
  if (typeof verificaAvvisiDisponibili !== 'function' || (await verificaAvvisiDisponibili()) !== true) return null;
  const { data, error } = await db.from('avvisi')
    .select('id, tipo, testo, destinatario_id, destinatario_ruolo, destinatario_nome, scadenza, urgente, prova, responsabile_ruolo, risalito_responsabile_il, risalito_titolare_il')
    .eq('stato', 'aperto').not('scadenza', 'is', null).lte('scadenza', new Date().toISOString())
    .order('scadenza', { ascending: true }).limit(1000);
  if (error) { console.warn('Report del venerdì (avvisi):', error.message); return null; }
  const nomi = await nomiUtentiReport((data || []).map(function(a) { return a.destinatario_id; }));
  const gruppi = {};
  (data || []).forEach(function(a) {
    const chiave = a.destinatario_id ? 'u:' + a.destinatario_id : 'r:' + (a.destinatario_ruolo || '');
    if (!gruppi[chiave]) {
      const u = a.destinatario_id ? nomi[String(a.destinatario_id)] : null;
      const ruolo = (u && u.ruolo) || a.destinatario_ruolo || '';
      gruppi[chiave] = {
        chiave: chiave,
        nome: a.destinatario_id ? ((u && u.nome) || a.destinatario_nome || 'Persona') : 'Tutto il ruolo ' + etichettaRuolo(a.destinatario_ruolo),
        ruolo: ruolo, avvisi: [], risaliti: 0, prove: 0, urgenti: 0
      };
    }
    const g = gruppi[chiave];
    g.avvisi.push(a);
    if (a.risalito_responsabile_il || a.risalito_titolare_il) g.risaliti++;
    if (a.prova) g.prove++;
    if (a.urgente) g.urgenti++;
  });
  const ordineRuoli = ['titolare', 'segreteria', 'capo_tecnico', 'tecnico', 'commerciale', 'rappresentante', 'ingegnere', 'contabile', 'informatico'];
  return Object.keys(gruppi).map(function(k) { return gruppi[k]; }).sort(function(a, b) {
    return (b.avvisi.length - a.avvisi.length) ||
      (ordineRuoli.indexOf(a.ruolo) - ordineRuoli.indexOf(b.ruolo)) || a.nome.localeCompare(b.nome);
  });
}

function ritardoAvvisoReport(a) {
  const gg = ggLavDaReport(a.scadenza);
  if (gg === null) return '';
  return gg <= 0 ? 'scaduto oggi' : 'scaduto da ' + testoGgReport(gg);
}

function htmlAvvisoReport(a) {
  const risalito = a.risalito_titolare_il ? 'risalito al titolare' : (a.risalito_responsabile_il ? 'risalito a ' + etichettaRuolo(a.responsabile_ruolo) : '');
  return '<div class="avv-card scaduto">' +
    '<div class="avv-testo">' + (a.urgente ? '🚨 ' : '') + esc(a.testo) + (a.prova ? ' <span class="dec-etichetta">🧪 prova</span>' : '') + '</div>' +
    '<div class="avv-meta"><span class="avv-scaduto">' + esc(ritardoAvvisoReport(a)) + '</span>' + (risalito ? ' · ⬆️ ' + esc(risalito) : '') + '</div>' +
    (typeof apriRecordAvviso === 'function' ? '<div class="avv-azioni"><button type="button" class="btn sm" data-id="' + esc(a.id) + '" onclick="apriRecordAvviso(this.dataset.id)">Apri ›</button></div>' : '') +
  '</div>';
}

function riassuntoGruppoAvvisiReport(g) {
  const vecchio = g.avvisi[0];
  const pezzi = [g.avvisi.length + (g.avvisi.length === 1 ? ' scaduto' : ' scaduti')];
  if (g.risaliti) pezzi.push(g.risaliti + (g.risaliti === 1 ? ' risalito' : ' risaliti'));
  if (g.urgenti) pezzi.push(g.urgenti + (g.urgenti === 1 ? ' urgente' : ' urgenti'));
  if (g.prove) pezzi.push(g.prove + ' di prova');
  if (vecchio) pezzi.push('il più vecchio ' + ritardoAvvisoReport(vecchio).replace(/^scaduto /, ''));
  return pezzi.join(' · ');
}

// ── 3. Integrazioni per venditore ────────────────────────────────────
async function datiIntegrazioniReport() {
  const { data, error } = await db.from('progetti_tecnici')
    .select('id, titolo, rappresentante_id, aggiornato_il, nota_integrazione, integrazione_letta_rappresentante_il, clienti(ragione_sociale)')
    .eq('stato', 'da_integrare').limit(1000);
  if (error) { console.warn('Report del venerdì (integrazioni):', error.message); return null; }
  const elenco = data || [];
  const statoDi = {};
  elenco.forEach(function(p) { statoDi[String(p.id)] = 'da_integrare'; });
  const [storico, nomi, oltre] = await Promise.all([
    elenco.length ? leggiPerIdReport('progetti_tecnici_storico', 'progetto_id, stato_successivo, creato_il', 'progetto_id', elenco.map(function(p) { return p.id; })) : Promise.resolve([]),
    nomiUtentiReport(elenco.map(function(p) { return p.rappresentante_id; })),
    typeof integrazioniOltreTAM === 'function' ? integrazioniOltreTAM('scade_il', null).catch(function() { return null; }) : Promise.resolve(null)
  ]);
  const da = ultimoIngressoReport(storico, 'progetto_id', 'stato_successivo', 'creato_il', statoDi);
  const idOltre = new Set(((oltre && oltre.ids) || []).map(String));
  const gruppi = {};
  elenco.forEach(function(p) {
    const k = String(p.rappresentante_id || '');
    if (!gruppi[k]) gruppi[k] = { nome: (nomi[k] && nomi[k].nome) || 'Venditore', progetti: [], oltre: 0, nonLetti: 0 };
    const x = { id: p.id, titolo: p.titolo || 'Progetto', cliente: (p.clienti && p.clienti.ragione_sociale) || '',
      nota: p.nota_integrazione || '', letta: !!p.integrazione_letta_rappresentante_il,
      gg: ggLavDaReport(da[String(p.id)] || p.aggiornato_il), oltre: idOltre.has(String(p.id)) };
    gruppi[k].progetti.push(x);
    if (x.oltre) gruppi[k].oltre++;
    if (!x.letta) gruppi[k].nonLetti++;
  });
  return Object.keys(gruppi).map(function(k) {
    const g = gruppi[k];
    g.progetti.sort(function(a, b) { return (b.gg || 0) - (a.gg || 0); });
    return g;
  }).sort(function(a, b) { return (b.progetti.length - a.progetti.length) || a.nome.localeCompare(b.nome); });
}

function htmlIntegrazioneReport(x) {
  const apri = canAccessPage('progetto-detail') && typeof openProgettoDetail === 'function';
  return '<div class="avv-card' + (x.oltre ? ' scaduto' : '') + '">' +
    '<div class="avv-testo">' + esc(x.titolo) + '</div>' +
    '<div class="avv-meta">' + (x.cliente ? esc(x.cliente) + ' · ' : '') + 'rimandato ' + esc(testoGgReport(x.gg) === 'da oggi' ? 'oggi' : 'da ' + testoGgReport(x.gg)) +
      (x.oltre ? ' · <span class="avv-scaduto">oltre il tempo per rispondere</span>' : '') + (x.letta ? ' · letta' : ' · non ancora letta') + '</div>' +
    (x.nota ? '<div class="avv-meta">Nota: ' + esc(x.nota.length > 160 ? x.nota.slice(0, 160) + '…' : x.nota) + '</div>' : '') +
    (apri ? '<div class="avv-azioni"><button type="button" class="btn sm" data-id="' + esc(x.id) + '" onclick="openProgettoDetail(this.dataset.id)">Apri ›</button></div>' : '') +
  '</div>';
}

// ── 4. Decisioni in attesa e Cosa tocca a me ─────────────────────────
async function datiDecisioniReport() {
  const [decisioni, fonti] = await Promise.all([
    typeof leggiDecisioniAperte === 'function' ? leggiDecisioniAperte(true).catch(function() { return null; }) : Promise.resolve(null),
    typeof leggiFontiToccaAMePerPagina === 'function'
      ? leggiFontiToccaAMePerPagina(['avvisi-aperti', 'decisioni-titolare']).catch(function(e) { console.warn('Report del venerdì:', e); return []; })
      : Promise.resolve([])
  ]);
  return { decisioni: decisioni, fonti: fonti || [] };
}

function htmlDecisioneReport(a) {
  const tipo = typeof tipoDecisioneAvviso === 'function' ? tipoDecisioneAvviso(a) : null;
  const att = typeof attesaDecisione === 'function' ? attesaDecisione(a) : { gg: null, promemoria: false };
  const attesa = typeof testoAttesaDecisione === 'function' ? testoAttesaDecisione(att) : '';
  return '<div class="avv-card dec-card' + (a.urgente ? ' urgente' : '') + '">' +
    '<div class="dec-riga-testa"><span class="dec-etichetta dec-dec">' + esc((tipo && tipo.icona) || '⚖️') + ' ' + esc((tipo && tipo.nome) || 'Decisione') + '</span>' +
      (att.promemoria ? '<span class="dec-etichetta dec-prom">⏰ in attesa</span>' : '') + '</div>' +
    '<div class="avv-testo">' + esc(a.testo) + '</div>' +
    (attesa ? '<div class="avv-meta">' + esc(attesa) + '</div>' : '') +
  '</div>';
}

// ── Pagina ───────────────────────────────────────────────────────────
function sezioneReport(id, titolo, sottotitolo, corpo) {
  return '<div class="card rv-sezione" id="' + id + '">' +
    '<div class="rv-titolo">' + titolo + '</div>' +
    (sottotitolo ? '<div class="rv-sotto">' + sottotitolo + '</div>' : '') + corpo + '</div>';
}

function vuotoReport(testo) { return '<div class="avv-vuoto">' + esc(testo) + '</div>'; }

async function loadReportVenerdi() {
  const box = ge('rv-contenuto');
  if (!box || ROLE !== 'titolare') return;
  const mio = ++REPORT_VENERDI.caricamento;
  box.innerHTML = '<div class="avv-vuoto">⏳ Preparo il report…</div>';
  ge('rv-riepilogo').innerHTML = '';
  const oggi = new Date();
  ge('rv-data').textContent = 'Situazione di ' + oggi.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) +
    ' alle ' + oggi.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

  const [ferme, avvisi, integr, dec] = await Promise.all([
    datiPraticheFermeReport().catch(function(e) { console.warn('Report del venerdì:', e); return { commesse: null, progetti: null }; }),
    datiAvvisiScadutiReport().catch(function(e) { console.warn('Report del venerdì:', e); return null; }),
    datiIntegrazioniReport().catch(function(e) { console.warn('Report del venerdì:', e); return null; }),
    datiDecisioniReport().catch(function(e) { console.warn('Report del venerdì:', e); return { decisioni: null, fonti: [] }; })
  ]);
  if (mio !== REPORT_VENERDI.caricamento) return;
  REPORT_VENERDI.fonti = dec.fonti;

  const testo = [];
  testo.push('REPORT DEL VENERDÌ — ' + ge('rv-data').textContent);

  // 1. pratiche ferme
  const rCom = ferme.commesse ? perStatoReport(ferme.commesse, typeof ORDINE_STATI_COMMESSA !== 'undefined' ? ORDINE_STATI_COMMESSA : [], 'commessa') : null;
  const rProg = ferme.progetti ? perStatoReport(ferme.progetti, STATI_PROGETTO_REPORT, 'progetto') : null;
  const nFermeCom = (rCom || []).reduce(function(s, r) { return s + r.ferme.length; }, 0);
  const nFermeProg = (rProg || []).reduce(function(s, r) { return s + r.ferme.length; }, 0);
  let corpo1 = '<div class="rv-sotto2">📁 Commesse aperte</div>' +
    (rCom === null ? vuotoReport('Commesse non leggibili ora: riprova con ↻ Aggiorna.') : rCom.length ? htmlTabellaFermeReport('commessa', rCom) : vuotoReport('Nessuna commessa aperta.'));
  corpo1 += '<div class="rv-sotto2">📐 Progetti tecnici in lavorazione</div>' +
    (rProg === null ? vuotoReport('Progetti non leggibili ora: riprova con ↻ Aggiorna.') : rProg.length ? htmlTabellaFermeReport('progetto', rProg) : vuotoReport('Nessun progetto in verifica, da preventivare o in preventivazione.'));
  testo.push('', '1. PRATICHE FERME (nello stesso stato da almeno ' + REPORT_VENERDI_FERMA_GG + ' giorni lavorativi)');
  [['Commesse', rCom, 'commessa'], ['Progetti', rProg, 'progetto']].forEach(function(t) {
    if (!t[1]) { testo.push(t[0] + ': non leggibili'); return; }
    if (!t[1].length) { testo.push(t[0] + ': nessuna aperta'); return; }
    t[1].forEach(function(r) {
      testo.push('- ' + t[0] + ' – ' + r.nome + ': ' + r.tutte.length + ' aperte, ' + r.ferme.length + ' ferme' +
        (r.ferme[0] ? ' (la più ferma ' + ((t[2] === 'commessa' ? r.ferme[0].codice : r.ferme[0].titolo) || '') + ', ' + testoGgReport(r.ferme[0].gg) + ')' : ''));
    });
  });

  // 2. avvisi scaduti per persona
  let corpo2;
  const nAvvisi = (avvisi || []).reduce(function(s, g) { return s + g.avvisi.length; }, 0);
  testo.push('', '2. AVVISI SCADUTI PER PERSONA');
  if (avvisi === null) { corpo2 = vuotoReport('Gli avvisi non sono ancora attivi (o non leggibili ora).'); testo.push('non disponibili'); }
  else if (!avvisi.length) { corpo2 = vuotoReport('✅ Nessun avviso scaduto: tutti in regola.'); testo.push('nessuno'); }
  else {
    corpo2 = '<div class="tw"><table><thead><tr><th>Persona</th><th>Ruolo</th><th>Scaduti</th><th>Risaliti</th><th>Il più vecchio</th></tr></thead><tbody>' +
      avvisi.map(function(g) {
        return '<tr data-persona="' + esc(g.chiave) + '"><td>' + esc(g.nome) + '</td><td>' + esc(etichettaRuolo(g.ruolo)) + '</td>' +
          '<td><span class="bx berr">' + g.avvisi.length + '</span>' + (g.prove ? ' <span class="dec-etichetta">🧪 ' + g.prove + ' di prova</span>' : '') + '</td>' +
          '<td>' + (g.risaliti || '0') + '</td><td>' + esc(ritardoAvvisoReport(g.avvisi[0]).replace(/^scaduto /, '')) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      avvisi.map(function(g) {
        return '<details class="so-riquadro rv-dettaglio" data-persona="' + esc(g.chiave) + '"><summary>' + esc(g.nome) + ' — ' + esc(riassuntoGruppoAvvisiReport(g)) + '</summary>' +
          listaCorta(g.avvisi.map(htmlAvvisoReport), 5) + '</details>';
      }).join('');
    avvisi.forEach(function(g) {
      testo.push('- ' + g.nome + (g.ruolo && g.chiave.startsWith('u:') ? ' (' + etichettaRuolo(g.ruolo) + ')' : '') + ': ' + riassuntoGruppoAvvisiReport(g));
      g.avvisi.forEach(function(a) { testo.push('    · ' + (a.prova ? '[prova] ' : '') + a.testo + ' — ' + ritardoAvvisoReport(a)); });
    });
  }

  // 3. integrazioni per venditore
  let corpo3;
  const nInt = (integr || []).reduce(function(s, g) { return s + g.progetti.length; }, 0);
  testo.push('', '3. PRATICHE RIMANDATE DA INTEGRARE, PER VENDITORE');
  if (integr === null) { corpo3 = vuotoReport('Progetti non leggibili ora: riprova con ↻ Aggiorna.'); testo.push('non disponibili'); }
  else if (!integr.length) { corpo3 = vuotoReport('✅ Nessuna pratica rimandata al venditore da integrare.'); testo.push('nessuna'); }
  else {
    const tempo = typeof tempoRegolaTAM === 'function' ? tempoRegolaTAM('integrazione_venditore_gg') : '';
    corpo3 = '<div class="tw"><table><thead><tr><th>Venditore</th><th>Da integrare</th><th>Oltre il tempo' + (tempo ? ' (' + esc(tempo) + ')' : '') + '</th><th>Non lette</th><th>La più vecchia</th></tr></thead><tbody>' +
      integr.map(function(g) {
        return '<tr><td>' + esc(g.nome) + '</td><td>' + g.progetti.length + '</td><td>' + (g.oltre ? '<span class="bx berr">' + g.oltre + '</span>' : '0') + '</td>' +
          '<td>' + g.nonLetti + '</td><td>' + esc(testoGgReport(g.progetti[0] && g.progetti[0].gg)) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      integr.map(function(g) {
        return '<details class="so-riquadro rv-dettaglio"><summary>' + esc(g.nome) + ' — ' + g.progetti.length + (g.progetti.length === 1 ? ' pratica' : ' pratiche') + (g.oltre ? ', ' + g.oltre + ' oltre il tempo' : '') + '</summary>' +
          listaCorta(g.progetti.map(htmlIntegrazioneReport), 5) + '</details>';
      }).join('');
    integr.forEach(function(g) {
      testo.push('- ' + g.nome + ': ' + g.progetti.length + ' da integrare' + (g.oltre ? ', ' + g.oltre + ' oltre il tempo' : '') + ', ' + g.nonLetti + ' non lette' +
        (g.progetti[0] ? ', la più vecchia da ' + testoGgReport(g.progetti[0].gg) : ''));
    });
  }

  // 4. decisioni in attesa
  testo.push('', '4. DECISIONI DEL TITOLARE IN ATTESA');
  let corpo4 = '';
  const nDec = dec.decisioni ? dec.decisioni.length : 0;
  if (dec.decisioni === null) { corpo4 += vuotoReport('Le decisioni non sono ancora attive (servono gli avvisi del database).'); testo.push('decisioni: non disponibili'); }
  else if (!dec.decisioni.length) { corpo4 += vuotoReport('✅ Nessuna decisione da prendere.'); testo.push('decisioni: nessuna'); }
  else {
    corpo4 += listaCorta(dec.decisioni.map(htmlDecisioneReport), 5);
    dec.decisioni.forEach(function(a) {
      const att = typeof attesaDecisione === 'function' ? attesaDecisione(a) : null;
      testo.push('- ' + a.testo + (att && typeof testoAttesaDecisione === 'function' && testoAttesaDecisione(att) ? ' (' + testoAttesaDecisione(att) + ')' : ''));
    });
  }
  if (dec.fonti.length) {
    corpo4 += '<div class="rv-sotto2">📌 Da controllare (le tue righe di Cosa tocca a me)</div>' +
      dec.fonti.map(function(x, i) {
        const urg = (x.r.livello || x.f.livello) === 'urgente';
        return '<div class="avv-card dec-fonte' + (urg ? ' urgente' : '') + '"><div class="dec-riga-testa">' +
          '<span class="avv-testo">' + esc(x.f.icona || '•') + ' ' + esc(x.f.titolo) + '</span><span class="tam-num">' + esc(String(x.r.n)) + '</span></div>' +
          (x.r.nota ? '<div class="avv-meta">' + esc(x.r.nota) + '</div>' : '') +
          '<div class="avv-azioni"><button type="button" class="btn sm" onclick="vaiFonteReportVenerdi(' + i + ')">Apri ›</button></div></div>';
      }).join('');
    dec.fonti.forEach(function(x) { testo.push('- ' + x.f.titolo + ': ' + x.r.n + (x.r.nota ? ' (' + x.r.nota + ')' : '')); });
  }
  corpo4 += '<div class="avv-azioni"><button type="button" class="btn sm" onclick="gotoPage(\'decisioni\')">⚖️ Vai alle Decisioni ›</button></div>';

  ge('rv-riepilogo').innerHTML =
    '<div class="stat' + (nFermeCom + nFermeProg ? ' a' : ' g') + '"><div class="rv-num">' + (nFermeCom + nFermeProg) + '</div><div class="rv-lab">pratiche ferme da ' + REPORT_VENERDI_FERMA_GG + '+ giorni lav.</div></div>' +
    '<div class="stat' + (nAvvisi ? ' r' : ' g') + '"><div class="rv-num">' + (avvisi === null ? '—' : nAvvisi) + '</div><div class="rv-lab">avvisi scaduti' + (avvisi && avvisi.length ? ' di ' + avvisi.length + (avvisi.length === 1 ? ' persona' : ' persone') : '') + '</div></div>' +
    '<div class="stat' + (nInt ? ' a' : ' g') + '"><div class="rv-num">' + (integr === null ? '—' : nInt) + '</div><div class="rv-lab">pratiche da integrare dai venditori</div></div>' +
    '<div class="stat' + (nDec ? ' p' : ' g') + '"><div class="rv-num">' + (dec.decisioni === null ? '—' : nDec) + '</div><div class="rv-lab">decisioni in attesa</div></div>';

  box.innerHTML =
    sezioneReport('rv-ferme', '⏸ Pratiche ferme per stato', 'Ferma = nello stesso stato da almeno ' + REPORT_VENERDI_FERMA_GG + ' giorni lavorativi.', corpo1) +
    sezioneReport('rv-avvisi', '🔔 Avvisi scaduti per persona', 'Avvisi ancora aperti con la scadenza passata, di chi li deve fare.', corpo2) +
    sezioneReport('rv-integrazioni', '🔧 Pratiche rimandate da integrare, per venditore', 'Progetti tecnici rimandati al rappresentante per un\'integrazione.', corpo3) +
    sezioneReport('rv-decisioni', '⚖️ Decisioni del titolare in attesa', '', corpo4);

  REPORT_VENERDI.testo = testo.join('\n');
  const area = ge('rv-testo');
  if (area) area.value = REPORT_VENERDI.testo;
}

function vaiFonteReportVenerdi(i) {
  const x = REPORT_VENERDI.fonti[i];
  if (x && typeof vaiFonteToccaAMeDaPagina === 'function') vaiFonteToccaAMeDaPagina(x.f, x.r);
}

function copiaTestoReportVenerdi() {
  const area = ge('rv-testo');
  const t = REPORT_VENERDI.testo || (area && area.value) || '';
  if (!t) { toast('Il report non è ancora pronto', 'err'); return; }
  const fallback = function() {
    const d = ge('rv-testo-box');
    if (d) d.open = true;
    if (area) { area.focus(); area.select(); }
    toast('Seleziona il testo e copialo', 'ok');
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function() { toast('Testo del report copiato', 'ok'); }, fallback);
  else fallback();
}
