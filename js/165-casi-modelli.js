// ════════════════════════════════════════════════════════════════════
// 165 — F16.32 Casi dei modelli: posa con materiale del cliente, solo
// fornitura, subappalto, urgenza e notturno/festivo (database: sql/341, con
// 316, 319, 320; regole delle maggiorazioni di sql/96)
// ════════════════════════════════════════════════════════════════════
// (Il piano diceva js/58 e sql/110: numeri cambiati da Erika, piano F16 del
// 03/12; F16 dal 340.)
// Nella finestra «🧮 Genera voci dal modello» (js/160) Acquisti (ruolo
// commerciale) e il titolare scelgono il CASO dell'offerta (in testa alla
// finestra; la proposta si ricalcola subito, nulla cambia finché non si
// applica e si salva, come oggi):
// - Normale: come prima;
// - 🏠 Posa con materiale del cliente: i MATERIALI del modello a costo 0 e
//   prezzo 0 con «(fornito dal cliente)» e il segno fornito_dal_cliente;
//   voce «Condizioni» con la DoP del cliente (senza DoP niente dichiarazione
//   di corretta posa) e la garanzia sulla sola posa; avviso giallo nella
//   finestra e nel riquadro dell'editor (mai un blocco);
// - 📦 Solo fornitura: niente manodopera né capo tecnico (le voci già
//   generate si propongono ➖ da togliere, spuntate), niente dichiarazione di
//   corretta posa: al suo posto «DoP e marcatura CE»;
// - 🤝 Subappalto: le voci di posa restano (i giorni si calcolano comunque,
//   👷 di js/137) a costo e prezzo 0 «(in subappalto: compreso nella voce a
//   corpo)» e una voce a corpo «Manodopera in subappalto» con il costo
//   dell'offerta del subappaltatore (da scrivere); coordinamento dalla
//   regola coordinamento_subappaltatore (solo informazione);
// - Maggiorazioni (con ogni caso): ⚡ Urgenza, 🌙 Notturno, 📅 Festivo: una
//   voce per ciascuna = percentuale delle REGOLE (sql/96:
//   maggiorazione_urgenza_perc, maggiorazione_notte_perc,
//   maggiorazione_festivi_perc) sul costo e sul prezzo della manodopera della
//   soluzione aperta. Regola vuota (notte e festivi finché il consulente del
//   lavoro non li dà) = riga «non calcolata». Per i GIORNI: la condizione
//   «Notturno o festivo» dei fattori di js/137.
// Quale riga è materiale, posa, capo tecnico, corretta posa: il FLAG «tipo»
// della riga del modello (select nell'editor dei modelli, sql/341) o, senza
// flag, dalle parole (posa, montaggio, corretta posa, DoP...).
// Il caso scelto si salva sul preventivo (caso_modello, maggiorazioni_
// modello) con 💾 Salva preventivo: la finestra riparte da lì.
// Commessa: nel riquadro «👤 Materiale del cliente» (js/109) le voci
// fornite dal cliente del preventivo non ancora segnate, con «📥 Segna dal
// preventivo» (RPC segna_materiale_cliente di sql/146: lì all'arrivo serve
// la DoP).
// Senza sql/341 (RPC casi_modelli_attivi assente): nessuna scelta, nessuna
// colonna scritta, una sola richiesta; il sito resta com'era.
// Agganci (avvolte qui): apriGeneraVociModello (js/160), datiStruttura-
// Preventivo, datiStrutturaVocePreventivo, fotografiaStrutturaVoce,
// caricaStrutturaPreventivo, disegnaVociPreventivo (js/156),
// disegnaRigheModelloPrev, righeModelloPerSalvare (js/159),
// firmaModelloEditor (js/163), caricaMaterialeClienteCommessa (js/109).
// Gli agganci dentro js/160 chiamano le funzioni ...Genera di qui.
// ════════════════════════════════════════════════════════════════════

const RUOLI_CASI_GENERA = ['commerciale', 'titolare'];
const RUOLI_CASI_VERIFICA = ['commerciale', 'titolare', 'ingegnere', 'capo_tecnico', 'rappresentante'];
const CASI_OFFERTA = {
  normale: { nome: 'Normale (fornitura e posa)', spiega: 'Come sempre: le righe del modello.' },
  materiale_cliente: { nome: '🏠 Posa con materiale del cliente', spiega: 'I materiali del modello a costo 0 e prezzo 0 «(fornito dal cliente)»; resta la posa. In più la voce delle condizioni (DoP del cliente, garanzia sulla sola posa).' },
  solo_fornitura: { nome: '📦 Solo fornitura', spiega: 'Niente manodopera né capo tecnico; al posto della dichiarazione di corretta posa la DoP e la marcatura CE dei prodotti.' },
  subappalto: { nome: '🤝 Subappalto della posa', spiega: 'Le voci di posa restano (per i giorni) a costo e prezzo 0; il costo è nella voce a corpo «Manodopera in subappalto», dall\'offerta del subappaltatore.' }
};
const MAGGIORAZIONI_OFFERTA = {
  urgenza: { nome: '⚡ Urgenza', regola: 'maggiorazione_urgenza_perc', testo: 'lavoro urgente' },
  notturno: { nome: '🌙 Notturno', regola: 'maggiorazione_notte_perc', testo: 'lavoro notturno' },
  festivo: { nome: '📅 Festivo', regola: 'maggiorazione_festivi_perc', testo: 'lavoro nei giorni festivi' }
};
const TIPI_RIGA_CASO = {
  '': 'Dalle parole (automatico)',
  materiale: 'Materiale',
  manodopera: 'Posa / manodopera',
  capo_tecnico: 'Capo tecnico / direzione',
  corretta_posa: 'Dichiarazione di corretta posa',
  dop: 'DoP e marcatura CE',
  servizio: 'Servizio (nolo, trasporto, smaltimento...)'
};
const NOTA_FORNITO_CLIENTE = ' (fornito dal cliente)';
const NOTA_SUBAPPALTO = ' (in subappalto: compreso nella voce a corpo)';
const GRUPPO_CASO_OFFERTA = 'Condizioni dell\'offerta';
const TESTO_CLAUSOLA_CLIENTE = 'Condizioni per il materiale fornito dal cliente: il cliente consegna prima della posa la DoP (dichiarazione di prestazione) e la marcatura CE; senza DoP non si rilascia la dichiarazione di corretta posa. La garanzia copre la sola posa in opera, non il materiale.';
const TESTO_DOP_FORNITURA = 'DoP (dichiarazione di prestazione) e marcatura CE dei prodotti forniti (solo fornitura: nessuna dichiarazione di corretta posa)';
const TESTO_SUBAPPALTO_CORPO = 'Manodopera di posa in subappalto, a corpo (dall\'offerta del subappaltatore)';
const INIZIO_MAGGIORAZIONE = 'Maggiorazione per ';
if (typeof NOTE_TESTO_MODELLO !== 'undefined') NOTE_TESTO_MODELLO.push(NOTA_FORNITO_CLIENTE, NOTA_SUBAPPALTO);

const CASI_MODELLI = {
  attivi: null,          // null = non si sa ancora (sql/341 eseguito?)
  inCorso: null,
  scelta: 'normale',     // caso nella finestra aperta
  maggiorazioni: [],
  salvato: { preventivoId: null, caso: null, maggiorazioni: [] },
  daSalvare: null        // { preventivoId, caso, maggiorazioni } dopo «Applica»
};

async function verificaCasiModelliAttivi() {
  if (CASI_MODELLI.attivi !== null) return CASI_MODELLI.attivi;
  if (typeof ROLE === 'undefined' || !RUOLI_CASI_VERIFICA.includes(ROLE)) return false;
  if (!CASI_MODELLI.inCorso) {
    CASI_MODELLI.inCorso = (async function() {
      try {
        const { data, error } = await db.rpc('casi_modelli_attivi');
        CASI_MODELLI.attivi = !error && data === true;
      } catch (e) { CASI_MODELLI.attivi = false; }
      return CASI_MODELLI.attivi;
    })();
  }
  return CASI_MODELLI.inCorso;
}

function casiModelliAttivi(ruoli) {
  return CASI_MODELLI.attivi === true && typeof ROLE !== 'undefined' && (ruoli || RUOLI_CASI_GENERA).includes(ROLE);
}

// ── Tipo di una riga del modello ────────────────────────────────────────
function tipoRigaCaso(r) {
  if (r && r.tipo && TIPI_RIGA_CASO[r.tipo]) return r.tipo;
  const t = (String((r && r.componente) || '') + ' ' + String((r && r.sottocomponente) || '')).toLowerCase();
  if (/corretta posa|dichiarazione di conformit/.test(t)) return 'corretta_posa';
  if (/\bdop\b|dichiarazione di prestazione|marcatura ce/.test(t)) return 'dop';
  if (/capo ?tecnico|capo ?cantiere|direzione tecnica|direzione dei lavori/.test(t)) return 'capo_tecnico';
  // lavori che i nomi delle categorie non riconoscono (opere murarie, collegamenti...)
  if (/opere murarie|collegamento|cablaggio|programmazione|allineamento|sabbiatura|rimozione|messa in funzione|regolazione/.test(t)) return 'manodopera';
  const c = typeof categoriaRigaGenera === 'function' ? categoriaRigaGenera(r || {}) : 'materiale';
  if (c === 'manodopera') return 'manodopera';
  if (c === 'materiale') return 'materiale';
  return 'servizio';
}

// Stato di una voce del preventivo per il caso: fornito | subappalto | normale
function statoCasoVoce(v) {
  const d = String((v && v.descrizione) || '');
  if ((v && v.fornito_dal_cliente) || d.indexOf(NOTA_FORNITO_CLIENTE.trim()) >= 0) return 'fornito';
  if (d.indexOf(NOTA_SUBAPPALTO.trim()) >= 0) return 'subappalto';
  return 'normale';
}
const TESTI_STATO_CASO = { fornito: 'fornito dal cliente', subappalto: 'in subappalto', normale: 'fornito e posato da noi' };

// ── Agganci di js/160: righe per caso ───────────────────────────────────
function righeCasoGenera(luogo, righe) {
  if (!casiModelliAttivi()) return righe;
  const caso = CASI_MODELLI.scelta;
  return (righe || []).map(function(r) {
    const x = Object.assign({}, r);
    const tipo = tipoRigaCaso(r);
    x._tipo = tipo;
    x._stato = 'normale';
    if (caso === 'solo_fornitura' && (tipo === 'manodopera' || tipo === 'capo_tecnico')) {
      x._escludi = 'nel caso «Solo fornitura» non c\'è ' + (tipo === 'capo_tecnico' ? 'il capo tecnico' : 'la posa');
    } else if (caso === 'solo_fornitura' && tipo === 'corretta_posa') {
      x._escludi = 'nella «Solo fornitura» al posto della dichiarazione di posa c\'è la DoP';
    } else if (caso === 'materiale_cliente' && tipo === 'materiale') {
      x._stato = 'fornito';
    } else if (caso === 'subappalto' && tipo === 'manodopera') {
      x._stato = 'subappalto';
    }
    return x;
  });
}

function numeroRegolaCaso(chiave) {
  const r = typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe[chiave];
  if (!r || r.valore === null || r.valore === undefined || r.valore === '') return null;
  const n = Number(r.valore);
  return isFinite(n) ? n : null;
}

function eVoceMaggiorazione(v) {
  return String((v && v.descrizione) || '').indexOf(INIZIO_MAGGIORAZIONE) === 0 && v.origine === 'modello';
}

// Costo e prezzo della manodopera della soluzione aperta (base delle maggiorazioni)
function baseManodoperaCaso() {
  let costo = 0, prezzo = 0;
  (typeof vociPreventivoDati !== 'undefined' ? vociPreventivoDati : []).forEach(function(v) {
    if (v.categoria !== 'manodopera' || eVoceMaggiorazione(v)) return;
    const q = typeof numeroPreventivo === 'function' ? numeroPreventivo(v.quantita) : Number(v.quantita) || 0;
    costo += q * (typeof numeroPreventivo === 'function' ? numeroPreventivo(v.costo_unitario) : Number(v.costo_unitario) || 0);
    prezzo += q * (typeof numeroPreventivo === 'function' ? numeroPreventivo(v.prezzo_unitario) : Number(v.prezzo_unitario) || 0);
  });
  return { costo: Math.round(costo * 100) / 100, prezzo: Math.round(prezzo * 100) / 100 };
}

function testoPercCaso(n) { return String(n).replace('.', ','); }

// Gruppo «Condizioni dell'offerta» con le voci del caso
function luoghiCasoGenera(dati) {
  if (!casiModelliAttivi()) return [];
  const caso = CASI_MODELLI.scelta;
  const righe = [];
  const riga = function(testo, extra) {
    return Object.assign({ impianto: GRUPPO_CASO_OFFERTA, componente: testo, sottocomponente: null, formula: '1', condizione: null,
      arrotondamento: 'nessuno', obbligatoria: false, _caso: true, _categoria: 'servizio', _um: 'a corpo', _costo: 0, _prezzo: 0 }, extra || {});
  };
  if (caso === 'materiale_cliente') righe.push(riga(TESTO_CLAUSOLA_CLIENTE));
  if (caso === 'solo_fornitura') righe.push(riga(TESTO_DOP_FORNITURA));
  if (caso === 'subappalto') righe.push(riga(TESTO_SUBAPPALTO_CORPO, { _categoria: 'manodopera' }));
  const base = baseManodoperaCaso();
  CASI_MODELLI.maggiorazioni.forEach(function(k) {
    const m = MAGGIORAZIONI_OFFERTA[k];
    if (!m) return;
    const perc = numeroRegolaCaso(m.regola);
    const testo = INIZIO_MAGGIORAZIONE + m.testo + (perc !== null ? ': +' + testoPercCaso(perc) + '% sulla manodopera' : '');
    if (perc === null) {
      righe.push(riga(testo, { _errore: 'la percentuale nelle Regole (' + m.regola + ') è vuota: la decide il titolare in Impostazioni → Regole (prezzi)' }));
      return;
    }
    righe.push(riga(testo, {
      _costo: Math.round(base.costo * perc) / 100, _prezzo: Math.round(base.prezzo * perc) / 100, _aggiornaCosto: true
    }));
  });
  return [{
    chiave: 'caso', caso: true, posizioneId: null, tolta: false, scheda: null, modello: { righe: righe }, lavorazione: null,
    gruppo: typeof testoGruppoVoce === 'function' ? testoGruppoVoce(GRUPPO_CASO_OFFERTA) : GRUPPO_CASO_OFFERTA,
    nome: 'Voci del caso scelto: ' + (CASI_OFFERTA[caso] || CASI_OFFERTA.normale).nome, valori: {}
  }];
}

// Voce già nel preventivo: il caso le cambia stato, costo o prezzo?
function confrontaCasoGenera(y) {
  if (!casiModelliAttivi() || !y || !y.riga) return;
  // riga nuova: si dice come nasce (fornita dal cliente, in subappalto)
  if (!y.voce) {
    const st = y.riga._stato;
    if ((y.tipo === 'nuova' || y.tipo === 'zero') && st && st !== 'normale') y.testoCaso = 'nasce ' + TESTI_STATO_CASO[st] + ': costo e prezzo 0';
    return;
  }
  if (y.voce.origine !== 'modello') return;
  if (['a_mano', 'togli', 'errore', 'zero'].indexOf(y.tipo) >= 0) return;
  const r = y.riga;
  const testi = [];
  if (!r._caso) {
    const voluto = r._stato || 'normale';
    const ora = statoCasoVoce(y.voce);
    if (ora !== voluto) {
      y.cambiaCaso = voluto;
      testi.push('da «' + TESTI_STATO_CASO[ora] + '» a «' + TESTI_STATO_CASO[voluto] + '»' +
        (voluto === 'normale' ? ': costo dal catalogo se c\'è il prodotto, prezzo da scrivere' : ': costo e prezzo a 0'));
    }
  } else if (r._aggiornaCosto) {
    const c = numeroPreventivo(y.voce.costo_unitario), p = numeroPreventivo(y.voce.prezzo_unitario);
    if (Math.abs(c - r._costo) > 0.005 || Math.abs(p - r._prezzo) > 0.005) {
      y.nuovoCosto = r._costo;
      y.nuovoPrezzo = r._prezzo;
      testi.push('costo ' + euro(c) + ' → ' + euro(r._costo) + ', prezzo ' + euro(p) + ' → ' + euro(r._prezzo) + ' (dalla manodopera di oggi)');
    }
  }
  if (!testi.length) return;
  y.testoCaso = testi.join('; ');
  if (y.tipo === 'uguale') { y.tipo = 'caso'; y.quantita = y.quantita !== undefined ? y.quantita : numeroPreventivo(y.voce.quantita); }
}

function togliNoteCaso(testo) {
  let d = String(testo || '');
  [NOTA_FORNITO_CLIENTE, NOTA_SUBAPPALTO].forEach(function(n) { d = d.split(n).join('').split(n.trim()).join(''); });
  return d.replace(/\s+/g, ' ').trim();
}

function applicaStatoCasoVoce(voce, stato) {
  const d = togliNoteCaso(voce.descrizione);
  if (stato === 'fornito') {
    voce.costo_unitario = 0; voce.prezzo_unitario = 0; voce.fornito_dal_cliente = true;
    voce.descrizione = d + NOTA_FORNITO_CLIENTE;
  } else if (stato === 'subappalto') {
    voce.costo_unitario = 0; voce.prezzo_unitario = 0; voce.fornito_dal_cliente = false;
    voce.descrizione = d + NOTA_SUBAPPALTO;
  } else {
    voce.fornito_dal_cliente = false;
    voce.descrizione = d;
    const prod = voce.componente_id && GENERA_MODELLO.dati && GENERA_MODELLO.dati.prodotti[voce.componente_id];
    if (prod && typeof costoProdottoFasce === 'function') voce.costo_unitario = Math.round((Number(costoProdottoFasce(prod).costo) || 0) * 100) / 100;
  }
}

// Voce nuova dal modello: caso applicato subito
function voceCasoGenera(voce, x) {
  if (!casiModelliAttivi() || !x || !x.riga) return;
  const r = x.riga;
  if (r._caso) {
    voce.categoria = r._categoria || voce.categoria;
    voce.unita_misura = r._um || voce.unita_misura;
    voce.costo_unitario = Number(r._costo) || 0;
    voce.prezzo_unitario = Number(r._prezzo) || 0;
    voce.fornito_dal_cliente = false;
    return;
  }
  voce.fornito_dal_cliente = false;
  if (r._stato && r._stato !== 'normale') applicaStatoCasoVoce(voce, r._stato);
}

function applicaCasoVoceGenera(voce, x) {
  if (!casiModelliAttivi()) return;
  if (x.cambiaCaso) applicaStatoCasoVoce(voce, x.cambiaCaso);
  if (x.nuovoCosto !== undefined) { voce.costo_unitario = x.nuovoCosto; voce.prezzo_unitario = x.nuovoPrezzo; }
}

function casoApplicatoGenera() {
  if (!casiModelliAttivi()) return;
  CASI_MODELLI.daSalvare = { preventivoId: currentPreventivoId, caso: CASI_MODELLI.scelta, maggiorazioni: CASI_MODELLI.maggiorazioni.slice() };
}

// ── Scelta del caso in testa alla finestra ──────────────────────────────
function htmlCasiGenera() {
  if (!casiModelliAttivi()) return '';
  const caso = CASI_MODELLI.scelta;
  const opz = Object.keys(CASI_OFFERTA).map(function(k) {
    return '<option value="' + k + '"' + (k === caso ? ' selected' : '') + '>' + esc(CASI_OFFERTA[k].nome) + '</option>';
  }).join('');
  const caselle = Object.keys(MAGGIORAZIONI_OFFERTA).map(function(k) {
    const m = MAGGIORAZIONI_OFFERTA[k];
    const perc = numeroRegolaCaso(m.regola);
    return '<label style="display:inline-flex;gap:6px;align-items:center;font-weight:400;margin-right:14px">' +
      '<input type="checkbox" class="pcm-magg" value="' + k + '" style="width:auto"' + (CASI_MODELLI.maggiorazioni.indexOf(k) >= 0 ? ' checked' : '') +
      ' onchange="scegliMaggiorazioneGenera(this)"> ' + esc(m.nome) + ' <span style="color:var(--m)">(' + (perc === null ? 'regola vuota' : '+' + esc(testoPercCaso(perc)) + '%') + ')</span></label>';
  }).join('');
  const avvisi = [];
  if (caso === 'materiale_cliente') avvisi.push('<div class="al2 w" style="margin:6px 0 0;font-size:12px">⚠️ <b>DoP del cliente obbligatoria per la corretta posa</b>: chiedila al cliente prima della posa. Nella commessa il materiale si segna in «👤 Materiale del cliente» e all\'arrivo si allega la DoP. La garanzia copre la sola posa.</div>');
  if (caso === 'subappalto') {
    const coord = numeroRegolaCaso('coordinamento_subappaltatore');
    avvisi.push('<div class="al2 w" style="margin:6px 0 0;font-size:12px">Scrivi il <b>costo della voce a corpo</b> dall\'offerta del subappaltatore. I <b>giorni</b> si calcolano comunque: «👷 Calcola dalle rese» sulle voci di posa (restano a costo 0).' +
      (coord !== null ? ' Coordinamento del subappaltatore: ' + esc(euro(coord)) + ' per ogni uscita (Regole).' : '') + '</div>');
  }
  if (CASI_MODELLI.maggiorazioni.length) {
    const base = baseManodoperaCaso();
    avvisi.push('<div class="al2 ' + (base.costo > 0 ? 'i' : 'w') + '" style="margin:6px 0 0;font-size:12px">Maggiorazioni sulla manodopera di oggi: costo ' + esc(euro(base.costo)) + ', prezzo ' + esc(euro(base.prezzo)) + '.' +
      (base.costo > 0 ? '' : ' La manodopera è a 0: calcola prima i giorni (👷) o scrivi la posa, poi rigenera.') +
      (CASI_MODELLI.maggiorazioni.some(function(k) { return k !== 'urgenza'; }) ? ' Per i giorni scegli anche la condizione «Notturno o festivo» in 👷.' : '') + '</div>');
  }
  return '<div class="card" id="pcm-casi" style="margin-bottom:8px;padding:10px">' +
    '<div class="f" style="margin-bottom:6px"><label>Caso dell\'offerta</label><select id="pcm-caso" onchange="scegliCasoGenera(this.value)">' + opz + '</select></div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:6px">' + esc((CASI_OFFERTA[caso] || CASI_OFFERTA.normale).spiega) + '</div>' +
    '<div style="font-size:13px">' + caselle + '</div>' + avvisi.join('') +
  '</div>';
}

function ricalcolaGeneraCaso() {
  const p = GENERA_MODELLO.proposta;
  if (!p || !GENERA_MODELLO.dati) return;
  const nuova = calcolaPropostaGenera(GENERA_MODELLO.dati);
  nuova.versione = p.versione;
  nuova.compresi = p.compresi || {};
  GENERA_MODELLO.proposta = nuova;
  disegnaGeneraVociModello();
}

function scegliCasoGenera(valore) {
  CASI_MODELLI.scelta = CASI_OFFERTA[valore] ? valore : 'normale';
  ricalcolaGeneraCaso();
}

function scegliMaggiorazioneGenera(el) {
  const k = el.value;
  const i = CASI_MODELLI.maggiorazioni.indexOf(k);
  if (el.checked && i < 0) CASI_MODELLI.maggiorazioni.push(k);
  if (!el.checked && i >= 0) CASI_MODELLI.maggiorazioni.splice(i, 1);
  CASI_MODELLI.maggiorazioni.sort(function(a, b) { return Object.keys(MAGGIORAZIONI_OFFERTA).indexOf(a) - Object.keys(MAGGIORAZIONI_OFFERTA).indexOf(b); });
  ricalcolaGeneraCaso();
}

// ── Riquadro dell'editor: caso e materiale del cliente ─────────────────
function mostraCasoEditorPreventivo() {
  const vecchio = ge('pcm-caso-box');
  if (vecchio) vecchio.remove();
  if (!casiModelliAttivi()) return;
  const testa = ge('pvv-struttura-testa');
  if (!testa) return;
  const d = CASI_MODELLI.daSalvare && CASI_MODELLI.daSalvare.preventivoId === currentPreventivoId ? CASI_MODELLI.daSalvare
    : (CASI_MODELLI.salvato.preventivoId === currentPreventivoId ? CASI_MODELLI.salvato : null);
  const voci = typeof vociTuttePreventivo === 'function' ? vociTuttePreventivo() : vociPreventivoDati;
  const fornite = voci.filter(function(v) { return v.fornito_dal_cliente; });
  const conCosto = fornite.filter(function(v) { return numeroPreventivo(v.costo_unitario) > 0 || numeroPreventivo(v.prezzo_unitario) > 0; });
  const caso = d && d.caso && d.caso !== 'normale' ? CASI_OFFERTA[d.caso] : null;
  const magg = d && d.maggiorazioni && d.maggiorazioni.length ? d.maggiorazioni.map(function(k) { return MAGGIORAZIONI_OFFERTA[k] ? MAGGIORAZIONI_OFFERTA[k].nome : k; }) : [];
  if (!caso && !magg.length && !fornite.length) return;
  testa.insertAdjacentHTML('beforeend', '<div id="pcm-caso-box" style="margin-top:8px;font-size:13px">' +
    (caso || magg.length ? '<div>Caso dell\'offerta: <b>' + esc(caso ? caso.nome : 'Normale') + '</b>' + (magg.length ? ' · ' + magg.map(esc).join(', ') : '') + '</div>' : '') +
    (fornite.length ? '<div class="al2 w" style="margin:6px 0 0">🏠 ' + fornite.length + (fornite.length === 1 ? ' voce fornita' : ' voci fornite') +
      ' dal cliente: <b>DoP del cliente obbligatoria per la corretta posa</b> (chiedila prima della posa).' +
      (conCosto.length ? ' ⚠️ ' + conCosto.length + (conCosto.length === 1 ? ' ha' : ' hanno') + ' costo o prezzo: il materiale del cliente di solito è a 0 (si salva lo stesso).' : '') + '</div>' : '') +
  '</div>');
}

// ── Commessa: voci fornite dal cliente da segnare ───────────────────────
let materialeDalPreventivoCaso = { commessaId: null, righe: [] };

async function mostraMaterialeDalPreventivo(commessa) {
  materialeDalPreventivoCaso = { commessaId: null, righe: [] };
  const box = ge('cmd-materiale-cliente');
  if (!box || !commessa || ['chiusa', 'annullata'].includes(commessa.stato)) return;
  if (typeof puoSegnareMaterialeCliente !== 'function' || !puoSegnareMaterialeCliente()) return;
  if (!(await verificaCasiModelliAttivi()) || !casiModelliAttivi(['titolare', 'capo_tecnico', 'rappresentante'])) return;
  const { data, error } = await db.rpc('materiale_cliente_dal_preventivo', { p_commessa_id: commessa.id });
  if (error || !data) return;
  const righe = data.filter(function(r) { return !r.gia_segnato; });
  const card = box.querySelector('.card');
  if (!righe.length || !card) return;
  materialeDalPreventivoCaso = { commessaId: commessa.id, righe: righe };
  card.insertAdjacentHTML('beforeend', '<div class="al2 w" id="pcm-materiale-preventivo" style="margin:8px 0 0;font-size:12px">📥 Nel preventivo ' +
    righe.length + (righe.length === 1 ? ' voce è fornita' : ' voci sono fornite') + ' dal cliente e non ' + (righe.length === 1 ? 'è segnata' : 'sono segnate') + ' qui: ' +
    righe.map(function(r) { return '<b>' + esc(r.descrizione) + '</b> (' + esc(String(Number(r.quantita)).replace('.', ',')) + (r.unita_misura ? ' ' + esc(r.unita_misura) : '') + ')'; }).join(', ') +
    '. <button type="button" class="btn sm" style="margin-top:4px" onclick="segnaMaterialeDalPreventivo()">📥 Segna dal preventivo</button></div>');
}

async function segnaMaterialeDalPreventivo() {
  const m = materialeDalPreventivoCaso;
  if (!m.commessaId || !m.righe.length) return;
  let fatte = 0;
  for (const r of m.righe) {
    const { error } = await db.rpc('segna_materiale_cliente', {
      p_commessa_id: m.commessaId, p_descrizione: r.descrizione, p_quantita: Number(r.quantita) || 1,
      p_unita_misura: r.unita_misura || null, p_arrivo_previsto: null
    });
    if (error) { toast('Non segnato «' + r.descrizione + '»: ' + error.message, 'err'); break; }
    fatte++;
  }
  if (fatte) toast(fatte + (fatte === 1 ? ' materiale del cliente segnato' : ' materiali del cliente segnati') + ': scrivi quando arriva', 'ok');
  if (typeof aggiornaDopoMaterialeCliente === 'function') await aggiornaDopoMaterialeCliente();
}

// ── Editor dei modelli: tipo della riga ─────────────────────────────────
function htmlTipoRigaModelloCaso(r, i, dis) {
  const opz = Object.keys(TIPI_RIGA_CASO).map(function(k) {
    return '<option value="' + k + '"' + ((r.tipo || '') === k ? ' selected' : '') + '>' + esc(TIPI_RIGA_CASO[k]) + '</option>';
  }).join('');
  return '<div class="f pcm-tipo-riga" style="margin-top:4px"><label>Tipo per i casi dell\'offerta (materiale del cliente, solo fornitura, subappalto)</label>' +
    '<select data-i="' + i + '" data-k="tipo" onchange="campoRigaModelloPrev(this)"' + dis + '>' + opz + '</select>' +
    (!r.tipo ? '<div style="font-size:11px;color:var(--m)">Ora: ' + esc(TIPI_RIGA_CASO[tipoRigaCaso(r)] || '') + '</div>' : '') + '</div>';
}

function aggiungiTipoRigheModelloCaso() {
  const m = typeof MODELLI_PREV !== 'undefined' && MODELLI_PREV.aperto;
  if (!m || !casiModelliAttivi(['titolare', 'ingegnere', 'commerciale'])) return;
  const dis = typeof modelloApertoModificabile === 'function' && modelloApertoModificabile() ? '' : ' disabled';
  (m.righe || []).forEach(function(r, i) {
    const card = ge('mmp1-riga-' + i);
    const err = ge('mmp1-err-' + i);
    if (!card || card.querySelector('.pcm-tipo-riga')) return;
    if (err) err.insertAdjacentHTML('beforebegin', htmlTipoRigaModelloCaso(r, i, dis));
    else card.insertAdjacentHTML('beforeend', htmlTipoRigaModelloCaso(r, i, dis));
  });
}

// ── Agganci ─────────────────────────────────────────────────────────────
if (typeof apriGeneraVociModello === 'function') {
  const apriGeneraVociModelloSenzaCasi = apriGeneraVociModello;
  // eslint-disable-next-line no-global-assign
  apriGeneraVociModello = async function() {
    try {
      await verificaCasiModelliAttivi();
      const d = CASI_MODELLI.daSalvare && CASI_MODELLI.daSalvare.preventivoId === currentPreventivoId ? CASI_MODELLI.daSalvare
        : (CASI_MODELLI.salvato.preventivoId === currentPreventivoId ? CASI_MODELLI.salvato : null);
      CASI_MODELLI.scelta = d && CASI_OFFERTA[d.caso] ? d.caso : 'normale';
      CASI_MODELLI.maggiorazioni = d && d.maggiorazioni ? d.maggiorazioni.filter(function(k) { return MAGGIORAZIONI_OFFERTA[k]; }) : [];
    } catch (e) { console.warn('Casi dei modelli:', e); }
    return apriGeneraVociModelloSenzaCasi.apply(this, arguments);
  };
}

if (typeof caricaStrutturaPreventivo === 'function') {
  const caricaStrutturaSenzaCasi = caricaStrutturaPreventivo;
  // eslint-disable-next-line no-global-assign
  caricaStrutturaPreventivo = async function() {
    const risultato = await caricaStrutturaSenzaCasi.apply(this, arguments);
    try {
      const id = currentPreventivoId;
      // le voci si rileggono dal database: il caso da scrivere è già salvato o perso
      CASI_MODELLI.daSalvare = null;
      CASI_MODELLI.salvato = { preventivoId: null, caso: null, maggiorazioni: [] };
      if (id && RUOLI_CASI_GENERA.includes(ROLE) && typeof vociStrutturateAttive === 'function' && vociStrutturateAttive() &&
          (await verificaCasiModelliAttivi())) {
        const { data } = await db.from('preventivi').select('caso_modello, maggiorazioni_modello').eq('id', id).maybeSingle();
        if (data && currentPreventivoId === id) CASI_MODELLI.salvato = { preventivoId: id, caso: data.caso_modello || null, maggiorazioni: data.maggiorazioni_modello || [] };
      }
    } catch (e) { console.warn('Casi dei modelli:', e); }
    return risultato;
  };
}

if (typeof datiStrutturaPreventivo === 'function') {
  const datiStrutturaPreventivoSenzaCasi = datiStrutturaPreventivo;
  // eslint-disable-next-line no-global-assign
  datiStrutturaPreventivo = function() {
    const out = datiStrutturaPreventivoSenzaCasi.apply(this, arguments) || {};
    const d = CASI_MODELLI.daSalvare;
    if (casiModelliAttivi() && d && d.preventivoId === currentPreventivoId && Object.prototype.hasOwnProperty.call(out, 'tipo_contratto')) {
      out.caso_modello = d.caso || 'normale';
      out.maggiorazioni_modello = d.maggiorazioni && d.maggiorazioni.length ? d.maggiorazioni.slice() : null;
    }
    return out;
  };
}

if (typeof datiStrutturaVocePreventivo === 'function') {
  const datiStrutturaVoceSenzaCasi = datiStrutturaVocePreventivo;
  // eslint-disable-next-line no-global-assign
  datiStrutturaVocePreventivo = function(voce) {
    const out = datiStrutturaVoceSenzaCasi.apply(this, arguments);
    if (casiModelliAttivi() && out && Object.prototype.hasOwnProperty.call(out, 'origine')) out.fornito_dal_cliente = !!(voce && voce.fornito_dal_cliente);
    return out;
  };
}

if (typeof fotografiaStrutturaVoce === 'function') {
  const fotografiaStrutturaSenzaCasi = fotografiaStrutturaVoce;
  // eslint-disable-next-line no-global-assign
  fotografiaStrutturaVoce = function(voce) {
    const out = fotografiaStrutturaSenzaCasi.apply(this, arguments);
    if (!casiModelliAttivi()) return out;
    return out.concat([!!(voce && voce.fornito_dal_cliente)]);
  };
}

if (typeof disegnaVociPreventivo === 'function') {
  const disegnaVociPreventivoSenzaCasi = disegnaVociPreventivo;
  // eslint-disable-next-line no-global-assign
  disegnaVociPreventivo = function() {
    const risultato = disegnaVociPreventivoSenzaCasi.apply(this, arguments);
    try { mostraCasoEditorPreventivo(); } catch (e) { console.warn('Casi dei modelli:', e); }
    return risultato;
  };
}

if (typeof disegnaRigheModelloPrev === 'function') {
  const disegnaRigheModelloPrevSenzaCasi = disegnaRigheModelloPrev;
  // eslint-disable-next-line no-global-assign
  disegnaRigheModelloPrev = function() {
    const risultato = disegnaRigheModelloPrevSenzaCasi.apply(this, arguments);
    try {
      if (CASI_MODELLI.attivi === null) verificaCasiModelliAttivi().then(function(si) { if (si) aggiungiTipoRigheModelloCaso(); });
      else aggiungiTipoRigheModelloCaso();
    } catch (e) { console.warn('Casi dei modelli:', e); }
    return risultato;
  };
}

if (typeof righeModelloPerSalvare === 'function') {
  const righeModelloPerSalvareSenzaCasi = righeModelloPerSalvare;
  // eslint-disable-next-line no-global-assign
  righeModelloPerSalvare = function() {
    const out = righeModelloPerSalvareSenzaCasi.apply(this, arguments);
    if (!casiModelliAttivi(['titolare', 'ingegnere', 'commerciale'])) return out;
    const righe = (MODELLI_PREV.aperto && MODELLI_PREV.aperto.righe) || [];
    return out.map(function(r, i) {
      const t = righe[i] && righe[i].tipo;
      return t && TIPI_RIGA_CASO[t] ? Object.assign({}, r, { tipo: t }) : r;
    });
  };
}

if (typeof firmaModelloEditor === 'function') {
  const firmaModelloEditorSenzaCasi = firmaModelloEditor;
  // eslint-disable-next-line no-global-assign
  firmaModelloEditor = function(nome, nota, righe) {
    const out = firmaModelloEditorSenzaCasi.apply(this, arguments);
    if (!casiModelliAttivi(['titolare', 'ingegnere', 'commerciale'])) return out;
    return out + JSON.stringify((righe || []).map(function(r) { return r.tipo || ''; }));
  };
}

if (typeof caricaMaterialeClienteCommessa === 'function') {
  const caricaMaterialeClienteSenzaCasi = caricaMaterialeClienteCommessa;
  // eslint-disable-next-line no-global-assign
  caricaMaterialeClienteCommessa = async function(commessa) {
    const risultato = await caricaMaterialeClienteSenzaCasi.apply(this, arguments);
    try { await mostraMaterialeDalPreventivo(commessa); } catch (e) { console.warn('Casi dei modelli:', e); }
    return risultato;
  };
}
