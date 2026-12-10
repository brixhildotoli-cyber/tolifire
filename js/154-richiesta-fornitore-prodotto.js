// =====================================================================
// js/154-richiesta-fornitore-prodotto.js — F16.6: richiesta al fornitore con
// tipo di prodotto e menu chiusi. Database: sql/314-richieste-fornitori-
// tipo-prodotto-menu. Caricare dopo js/153 (avvolge anche lei
// renderFornitoriPreventivo, dopo js/73, 78, 79, 138, 148, 152) e prima di js/19.
//
// VINCOLO DI ERIKA (piano del 03/12, F16.6 ferma dal 13/11): Acquisti lavora
// come oggi. Stato, prezzo, note, allegati, «Salva dati fornitore», «📄 Genera
// PDF richiesta» e «📤 Segna come inviata» non cambiano e non si bloccano mai.
// Quello che il piano chiama «obbligatorio» qui è SOLO un avviso giallo.
// Nel riquadro di ogni fornitore del preventivo, sotto le note, il riquadro
// apribile «🚪 Cosa chiediamo al fornitore» (facoltativo):
//   tipo di richiesta (indicativa/definitiva; vuoto = come le schede),
//   tipo di prodotto (menu chiuso; «multiuso in legno» non si compone),
//   colore dal dizionario del titolare, verso in due campi (lato in cui si
//   spinge + lato delle cerniere) e come lo scrive QUEL fornitore (il PDF
//   converte), misure riferite a luce netta o foro muro, ante, chiusura,
//   selettore di chiusura, classe chiesta dal cliente e classe chiesta al
//   fornitore, note interne (mai nel PDF).
// Ogni menu ha «❓ Non noto» e «Altro (scrivi)»; un valore già salvato che
// non è nel menu resta come «Altro». I campi vuoti si propongono dai rilievi
// (schede spuntate e posizioni P-xx, F15.2, scritta «↺ dai rilievi») e si
// salvano con «💾 Salva cosa chiediamo». «Salva dati fornitore» e «📄 Genera
// PDF richiesta» salvano il riquadro solo se ci hai scritto: una richiesta
// vecchia salvata come prima resta com'era.
// Avvisi gialli (mai blocchi): colore non confermato dal titolare, colore o
// altri dati «non noti» in una richiesta definitiva, porta EI a due ante
// senza selettore di chiusura, classe al fornitore diversa da quella del
// cliente, richiesta indicativa scelta per l'ordine. Anche come avviso
// (toast giallo) su «📄 Genera PDF richiesta» e «📤 Segna come inviata».
// Solo Acquisti (ruolo commerciale) e titolare. Senza sql/314 nessun
// riquadro, nessuna lettura delle colonne nuove (una chiamata RPC 404), PDF
// identico a prima.
// =====================================================================

const RFP = { attive: null, colori: [], righe: {}, proposte: {}, toccati: {} };

const TIPI_PRODOTTO_RFP = {
  tagliafuoco_metallica: 'Porta tagliafuoco metallica',
  multiuso_metallica: 'Porta multiuso metallica',
  legno: 'Porta in legno',
  vetrata: 'Porta o parete vetrata',
  portone: 'Portone',
  serranda: 'Serranda',
  esterno_container: 'Porta per esterno / container'
};
const LATO_SPINTA_RFP = {
  interno: 'Si spinge dall’interno del locale (apre verso l’esterno)',
  esterno: 'Si spinge dall’esterno (apre verso l’interno del locale)'
};
const LATO_CERNIERE_RFP = {
  sinistra: 'Cerniere a sinistra (viste dal lato in cui si spinge)',
  destra: 'Cerniere a destra (viste dal lato in cui si spinge)'
};
const MISURA_RIF_RFP = { luce_netta: 'Luce netta di passaggio', foro_muro: 'Foro muro' };
const CHIUSURA_RFP = { cerniere_molla: 'Cerniere a molla', chiudiporta_aereo: 'Chiudiporta aereo' };
const ANTE_RFP = { una: '1 anta', due: '2 ante' };
// Stessa lista della classe della scheda compartimentazione (js/151, sql/312)
const CLASSI_RFP = {
  ei_30: 'EI 30', ei_60: 'EI 60', ei_90: 'EI 90', ei_120: 'EI 120', ei_180: 'EI 180',
  rei_30: 'REI 30', rei_60: 'REI 60', rei_90: 'REI 90', rei_120: 'REI 120', rei_180: 'REI 180'
};
const CONVENZIONE_VERSO_RFP = {
  spingere: 'Destra/sinistra viste dal lato in cui si spinge',
  tirare: 'Destra/sinistra viste dal lato in cui si tira (es. DIN)'
};
// Campi con menu: [colonna, etichetta, valori]
const MENU_RFP = [
  ['lato_spinta', 'Lato in cui si spinge', LATO_SPINTA_RFP],
  ['lato_cerniere', 'Lato delle cerniere', LATO_CERNIERE_RFP],
  ['misura_riferimento', 'Le misure delle posizioni sono', MISURA_RIF_RFP],
  ['ante', 'Ante', ANTE_RFP],
  ['chiusura', 'Chiusura', CHIUSURA_RFP],
  ['classe_chiesta', 'Classe chiesta dal cliente', CLASSI_RFP],
  ['classe_inviata', 'Classe chiesta al fornitore', CLASSI_RFP]
];
const COLONNE_RFP = 'id,stato,fornitore_id,tipo_richiesta,tipo_prodotto,tipo_prodotto_testo,colore_id,colore_testo,lato_spinta,lato_cerniere,' +
  'misura_riferimento,chiusura,ante,selettore_chiusura,classe_chiesta,classe_inviata,note_interne,fornitori(verso_convenzione)';

const puoRichiestaProdotto = function() { return ROLE === 'commerciale' || ROLE === 'titolare'; };

async function verificaRichiesteProdottoDisponibili() {
  if (!puoRichiestaProdotto()) return false;
  if (RFP.attive !== null) return RFP.attive;
  try {
    const { data, error } = await db.rpc('richieste_fornitori_prodotto_attive');
    RFP.attive = !error && data === true;
  } catch (e) { RFP.attive = false; }
  return RFP.attive;
}

async function leggiDizionarioColori() {
  const { data, error } = await db.from('dizionario_colori')
    .select('id,nome,codice,confermato,attivo,note,creato_da_nome,confermato_da_nome,confermato_il').order('nome');
  RFP.colori = error ? [] : (data || []);
  return RFP.colori;
}
const coloreRfp = function(id) { return RFP.colori.find(function(c) { return c.id === id; }) || null; };
const nomeColoreRfp = function(c) { return c ? c.nome + (c.codice ? ' (' + c.codice + ')' : '') : ''; };
const multiusoLegnoRfp = function(t) { return /multi.?uso/i.test(t || '') && /legn/i.test(t || ''); };

// Testo di un valore di menu ('' se vuoto)
function testoMenuRfp(valori, x) {
  if (x === null || x === undefined || x === '') return '';
  if (x === 'non_noto') return 'non noto';
  return valori[x] || String(x);
}
function testoClasseRfp(x) {
  if (!x) return '';
  if (CLASSI_RFP[x]) return CLASSI_RFP[x];
  if (x === 'non_noto') return 'non nota';
  if (x === 'classe_superiore') return 'Classe superiore / da definire';
  if (/^[a-z]+_\d+$/i.test(x)) return x.replace('_', ' ').toUpperCase();
  return String(x);
}

// Tipo di richiesta che vale: la colonna, altrimenti le schede (js/73)
function tipoRichiestaEffettivoRfp(r) {
  if (r && r.tipo_richiesta) return r.tipo_richiesta;
  const schede = typeof RQ_SEZIONI !== 'undefined' && typeof schedeRichiestaFornitore === 'function' && r
    ? schedeRichiestaFornitore(r.id, RQ_SEZIONI.schede || []) : [];
  return typeof richiestaFornitoreIndicativa === 'function' && richiestaFornitoreIndicativa(schede) ? 'indicativa' : 'definitiva';
}
function richiestaCompilataRfp(r) {
  return !!(r && (r.tipo_richiesta || r.tipo_prodotto || r.colore_id || r.colore_testo || r.lato_spinta || r.lato_cerniere ||
    r.misura_riferimento || r.chiusura || r.ante || r.selettore_chiusura !== null && r.selettore_chiusura !== undefined ||
    r.classe_chiesta || r.classe_inviata || r.note_interne));
}
const eiRfp = function(r) {
  const c = String(r.classe_inviata || r.classe_chiesta || '');
  return r.tipo_prodotto === 'tagliafuoco_metallica' || r.tipo_prodotto === 'legno' || /^r?ei/i.test(c);
};

// Avvisi gialli della richiesta (mai blocchi)
function avvisiRichiestaProdotto(r) {
  const out = [];
  if (!r || !richiestaCompilataRfp(r)) return out;
  const tipo = tipoRichiestaEffettivoRfp(r);
  const definitiva = tipo === 'definitiva';
  const col = r.colore_id ? coloreRfp(r.colore_id) : null;
  if (!r.tipo_prodotto) out.push('Manca il tipo di prodotto (primo campo della richiesta).');
  if (r.tipo_prodotto === 'fuori_catalogo' && !r.tipo_prodotto_testo) out.push('«Altro / fuori catalogo»: scrivi che prodotto chiedi.');
  if (definitiva) {
    if (r.colore_testo === 'non_noto') out.push('Colore «non noto» in una richiesta definitiva: chiedilo al cliente prima di inviare.');
    else if (r.colore_id && col && !col.confermato) out.push('Il colore «' + nomeColoreRfp(col) + '» non è ancora confermato dal titolare nel dizionario dei colori.');
    else if (r.colore_id && !col) out.push('Il colore scelto non è più nel dizionario dei colori.');
    else if (r.colore_testo) out.push('Colore scritto a mano («' + r.colore_testo + '»): non è nel dizionario dei colori del titolare.');
    const nonNoti = MENU_RFP.filter(function(m) { return r[m[0]] === 'non_noto'; }).map(function(m) { return m[1].toLowerCase(); });
    if (nonNoti.length) out.push('Dati «non noti» in una richiesta definitiva: ' + nonNoti.join(', ') + '.');
  }
  if (r.ante === 'due' && eiRfp(r) && r.selettore_chiusura !== true) out.push('Porta EI a due ante: serve il selettore di chiusura (spunta «Selettore di chiusura»).');
  if (r.classe_chiesta && r.classe_inviata && r.classe_chiesta !== r.classe_inviata) {
    out.push('Al fornitore chiedi ' + testoClasseRfp(r.classe_inviata) + ', il cliente ha chiesto ' + testoClasseRfp(r.classe_chiesta) + ': controlla che sia voluto.');
  }
  if (!definitiva && (r.stato === 'selezionato' || r.stato === 'risposta_ricevuta')) {
    out.push('Richiesta indicativa: il prezzo è solo indicativo e non va usato per l’ordine. Prima dell’ordine chiedi l’offerta definitiva.');
  }
  return out;
}

// ── Proposte dai rilievi (schede spuntate e posizioni) ────────────────────
async function proposteDaiRilieviRfp(id) {
  const out = {};
  if (typeof RQ_SEZIONI === 'undefined') return out;
  const schede = typeof schedeRichiestaFornitore === 'function' ? schedeRichiestaFornitore(id, RQ_SEZIONI.schede || []) : (RQ_SEZIONI.schede || []);
  if (!schede.length) return out;
  let posizioni = [];
  try {
    if (typeof posizioniRichiestaFornitore === 'function') posizioni = await posizioniRichiestaFornitore(RQ_SEZIONI.progetto, schede);
  } catch (e) { posizioni = []; }
  const fonti = schede.map(function(s) { return s.dati || {}; }).concat(posizioni.map(function(p) { return p.dati || {}; }));
  // valore proposto solo se tutte le schede e posizioni che lo hanno dicono lo stesso
  const unico = function(estrai) {
    const valori = [];
    fonti.forEach(function(d) { const x = estrai(d); if (x !== null && x !== undefined && x !== '' && valori.indexOf(x) < 0) valori.push(x); });
    return valori.length === 1 ? valori[0] : null;
  };
  const classe = unico(function(d) {
    const c = d.classe || d.rei || d.classe_resistenza;
    return c && c !== 'classe_superiore' && c !== 'da_definire' ? String(c) : null;
  });
  if (classe) out.classe_chiesta = classe;
  const ante = unico(function(d) { return d.tipologia === 'battente_doppio' ? 'due' : d.tipologia === 'battente_singolo' ? 'una' : null; });
  if (ante) out.ante = ante;
  const tipo = unico(function(d) { return d.tipologia === 'portone' ? 'portone' : d.tipologia === 'serranda' ? 'serranda' : null; });
  if (tipo) out.tipo_prodotto = tipo;
  const cerniere = unico(function(d) { return d.verso_apertura === 'destra' || d.verso_apertura === 'sinistra' ? d.verso_apertura : null; });
  if (cerniere) out.lato_cerniere = cerniere;
  // «Verso interno» = apre verso l'interno = si spinge dall'esterno
  const spinta = unico(function(d) { return d.verso_apertura === 'interno' ? 'esterno' : d.verso_apertura === 'esterno' ? 'interno' : null; });
  if (spinta) out.lato_spinta = spinta;
  const tipoRich = unico(function(d) { return d.tipo_richiesta === 'indicativa' || d.tipo_richiesta === 'definitiva' ? d.tipo_richiesta : null; });
  if (tipoRich) out.tipo_richiesta = tipoRich;
  const colore = unico(function(d) { return typeof d.colore === 'string' && d.colore.trim() ? d.colore.trim() : null; });
  if (colore && colore !== 'non_noto') {
    const t = colore.toLowerCase();
    const voce = RFP.colori.find(function(c) {
      return c.attivo && (c.nome.toLowerCase() === t || (c.codice && t.replace(/\s/g, '').indexOf(c.codice.toLowerCase().replace(/\s/g, '')) >= 0));
    });
    if (voce) out.colore_id = voce.id; else out.colore_testo = colore;
  } else if (colore === 'non_noto') out.colore_testo = 'non_noto';
  return out;
}

// ── Riquadro ────────────────────────────────────────────────────────────
function htmlMenuRfp(id, colonna, etichetta, valori, valore, proposta) {
  const scelto = valore === null || valore === undefined ? '' : String(valore);
  const altro = scelto !== '' && scelto !== 'non_noto' && !Object.prototype.hasOwnProperty.call(valori, scelto);
  const opz = ['<option value="">—</option>'].concat(Object.keys(valori).map(function(k) {
    return '<option value="' + esc(k) + '"' + (scelto === k ? ' selected' : '') + '>' + esc(valori[k]) + '</option>';
  }));
  opz.push('<option value="non_noto"' + (scelto === 'non_noto' ? ' selected' : '') + '>❓ Non noto</option>');
  opz.push('<option value="__altro"' + (altro ? ' selected' : '') + '>Altro (scrivi)</option>');
  return `<div class="f" style="margin:0">
      <label for="rfp-${colonna}-${esc(id)}">${esc(etichetta)}${proposta ? ' <span class="rfp-proposta" style="font-size:11px;color:var(--b)">↺ dai rilievi</span>' : ''}</label>
      <select id="rfp-${colonna}-${esc(id)}" onchange="cambiaMenuRfp('${esc(id)}','${colonna}')">${opz.join('')}</select>
      <input type="text" id="rfp-${colonna}-altro-${esc(id)}" maxlength="${colonna === 'ante' || colonna.indexOf('classe') === 0 ? 60 : 120}" placeholder="Scrivi…"
        value="${altro ? esc(scelto) : ''}" style="margin-top:4px;${altro ? '' : 'display:none'}" oninput="aggiornaAvvisiRfp('${esc(id)}')">
    </div>`;
}

function htmlRiquadroRfp(r, proposte) {
  const id = r.id;
  const p = proposte || {};
  const val = function(k) { return r[k] !== null && r[k] !== undefined && r[k] !== '' ? r[k] : (p[k] !== undefined ? p[k] : null); };
  const prop = function(k) { return (r[k] === null || r[k] === undefined || r[k] === '') && p[k] !== undefined; };
  const tipo = val('tipo_prodotto');
  const colId = r.colore_id || (r.colore_testo ? null : p.colore_id || null);
  const colTesto = r.colore_id ? null : (r.colore_testo || (p.colore_id ? null : p.colore_testo || null));
  const conv = (r.fornitori && r.fornitori.verso_convenzione) || '';
  const coloriAttivi = RFP.colori.filter(function(c) { return c.attivo || c.id === colId; });
  const tipoSchede = tipoRichiestaEffettivoRfp(Object.assign({}, r, { tipo_richiesta: null }));
  const aperto = richiestaCompilataRfp(r) || Object.keys(p).length > 0;
  const numProposte = Object.keys(p).filter(function(k) { return prop(k); }).length;
  return `
    <details data-rfp="${esc(id)}" class="rfp-riquadro"${aperto ? ' open' : ''} oninput="toccaRiquadroRfp('${esc(id)}')" onchange="toccaRiquadroRfp('${esc(id)}')" style="margin:0 0 12px;padding:10px 12px;border:1px solid var(--bo);border-radius:8px">
      <summary style="cursor:pointer;font-size:13px;font-weight:700">🚪 Cosa chiediamo al fornitore <span style="font-weight:400;color:var(--m)">(facoltativo: porte e chiusure)</span></summary>
      <div style="font-size:12px;color:var(--m);margin:6px 0 10px">Menu con «❓ Non noto» e «Altro (scrivi)». Va nel PDF della richiesta; le note interne no.${numProposte ? ' <b style="color:var(--b)">↺ ' + numProposte + (numProposte === 1 ? ' dato proposto' : ' dati proposti') + ' dai rilievi: controlla e premi 💾 Salva.</b>' : ''}</div>
      <div class="fr">
        <div class="f" style="margin:0">
          <label for="rfp-tipo_richiesta-${esc(id)}">Tipo di richiesta${prop('tipo_richiesta') ? ' <span class="rfp-proposta" style="font-size:11px;color:var(--b)">↺ dai rilievi</span>' : ''}</label>
          <select id="rfp-tipo_richiesta-${esc(id)}" onchange="aggiornaAvvisiRfp('${esc(id)}')">
            <option value="">Come le schede (${tipoSchede === 'indicativa' ? 'indicativa' : 'definitiva'})</option>
            <option value="definitiva"${val('tipo_richiesta') === 'definitiva' ? ' selected' : ''}>Definitiva (prezzo per l’ordine)</option>
            <option value="indicativa"${val('tipo_richiesta') === 'indicativa' ? ' selected' : ''}>Indicativa (prezzo di massima, ammessi i «non noto»)</option>
          </select>
        </div>
        <div class="f" style="margin:0">
          <label for="rfp-tipo_prodotto-${esc(id)}">Tipo di prodotto${prop('tipo_prodotto') ? ' <span class="rfp-proposta" style="font-size:11px;color:var(--b)">↺ dai rilievi</span>' : ''}</label>
          <select id="rfp-tipo_prodotto-${esc(id)}" onchange="cambiaMenuRfp('${esc(id)}','tipo_prodotto')">
            <option value="">—</option>
            ${Object.keys(TIPI_PRODOTTO_RFP).map(function(k) { return '<option value="' + k + '"' + (tipo === k ? ' selected' : '') + '>' + esc(TIPI_PRODOTTO_RFP[k]) + '</option>'; }).join('')}
            <option value="fuori_catalogo"${tipo === 'fuori_catalogo' ? ' selected' : ''}>Altro / fuori catalogo (scrivi)</option>
          </select>
          <input type="text" id="rfp-tipo_prodotto-altro-${esc(id)}" maxlength="200" placeholder="Che prodotto? (es. botola EI 60 a soffitto)"
            value="${esc(r.tipo_prodotto_testo || '')}" style="margin-top:4px;${tipo === 'fuori_catalogo' ? '' : 'display:none'}" oninput="aggiornaAvvisiRfp('${esc(id)}')">
        </div>
      </div>
      <div class="f" style="margin:10px 0 0">
        <label for="rfp-colore-${esc(id)}">Colore / finitura${prop('colore_id') || prop('colore_testo') ? ' <span class="rfp-proposta" style="font-size:11px;color:var(--b)">↺ dai rilievi</span>' : ''}</label>
        <select id="rfp-colore-${esc(id)}" onchange="cambiaColoreRfp('${esc(id)}')">
          <option value="">—</option>
          ${coloriAttivi.map(function(c) { return '<option value="' + esc(c.id) + '"' + (colId === c.id ? ' selected' : '') + '>' + (c.confermato ? '✓ ' : '⏳ ') + esc(nomeColoreRfp(c)) + (c.confermato ? '' : ' (da confermare)') + (c.attivo ? '' : ' (disattivato)') + '</option>'; }).join('')}
          <option value="non_noto"${colTesto === 'non_noto' ? ' selected' : ''}>❓ Non noto</option>
          <option value="__altro"${colTesto && colTesto !== 'non_noto' ? ' selected' : ''}>Altro (scrivi)</option>
        </select>
        <div id="rfp-colore-altro-box-${esc(id)}" style="display:${colTesto && colTesto !== 'non_noto' ? 'flex' : 'none'};gap:6px;flex-wrap:wrap;margin-top:4px">
          <input type="text" id="rfp-colore-altro-${esc(id)}" maxlength="80" placeholder="Colore (es. RAL 6005 verde muschio)" value="${colTesto && colTesto !== 'non_noto' ? esc(colTesto) : ''}" style="flex:1 1 180px" oninput="aggiornaAvvisiRfp('${esc(id)}')">
          <button type="button" class="btn sm" onclick="aggiungiColoreDaRichiestaRfp('${esc(id)}')">➕ ${ROLE === 'titolare' ? 'Aggiungi al dizionario' : 'Proponi al titolare'}</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">
          <span id="rfp-colore-conferma-${esc(id)}"></span>
          <button type="button" class="btn sm" onclick="apriDizionarioColori('${esc(id)}')">🎨 Dizionario colori</button>
        </div>
      </div>
      <div class="fr" style="margin-top:10px">
        ${htmlMenuRfp(id, 'lato_spinta', 'Lato in cui si spinge', LATO_SPINTA_RFP, val('lato_spinta'), prop('lato_spinta'))}
        ${htmlMenuRfp(id, 'lato_cerniere', 'Lato delle cerniere', LATO_CERNIERE_RFP, val('lato_cerniere'), prop('lato_cerniere'))}
      </div>
      <div class="f" style="margin:10px 0 0">
        <label for="rfp-convenzione-${esc(id)}">Come scrive il verso questo fornitore</label>
        <select id="rfp-convenzione-${esc(id)}" onchange="aggiornaAvvisiRfp('${esc(id)}')">
          <option value="">Non lo so (nel PDF le due forme)</option>
          ${Object.keys(CONVENZIONE_VERSO_RFP).map(function(k) { return '<option value="' + k + '"' + (conv === k ? ' selected' : '') + '>' + esc(CONVENZIONE_VERSO_RFP[k]) + '</option>'; }).join('')}
        </select>
        <div id="rfp-verso-pdf-${esc(id)}" style="font-size:12px;color:var(--m);margin-top:4px"></div>
      </div>
      <div class="fr" style="margin-top:10px">
        ${htmlMenuRfp(id, 'misura_riferimento', 'Le misure delle posizioni sono', MISURA_RIF_RFP, val('misura_riferimento'), prop('misura_riferimento'))}
        ${htmlMenuRfp(id, 'ante', 'Ante', ANTE_RFP, val('ante'), prop('ante'))}
      </div>
      <div class="fr" style="margin-top:10px">
        ${htmlMenuRfp(id, 'chiusura', 'Chiusura', CHIUSURA_RFP, val('chiusura'), prop('chiusura'))}
        <div class="f" style="margin:0;display:flex;align-items:flex-end">
          <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin:0">
            <input type="checkbox" id="rfp-selettore-${esc(id)}" style="width:auto"${r.selettore_chiusura === true ? ' checked' : ''} onchange="aggiornaAvvisiRfp('${esc(id)}')">
            Selettore di chiusura (porte a due ante)
          </label>
        </div>
      </div>
      <div class="fr" style="margin-top:10px">
        ${htmlMenuRfp(id, 'classe_chiesta', 'Classe chiesta dal cliente', CLASSI_RFP, val('classe_chiesta'), prop('classe_chiesta'))}
        ${htmlMenuRfp(id, 'classe_inviata', 'Classe chiesta al fornitore', CLASSI_RFP, val('classe_inviata'), prop('classe_inviata'))}
      </div>
      <div class="f" style="margin:10px 0 0">
        <label for="rfp-note_interne-${esc(id)}">🔒 Note interne (non vanno al fornitore)</label>
        <textarea id="rfp-note_interne-${esc(id)}" rows="2" maxlength="2000" placeholder="Solo per noi: margini, accordi, dubbi…">${esc(r.note_interne || '')}</textarea>
      </div>
      <div id="rfp-avvisi-${esc(id)}"></div>
      <button type="button" class="btn sm p" style="margin-top:10px" onclick="salvaRichiestaProdotto('${esc(id)}')">💾 Salva cosa chiediamo</button>
    </details>`;
}

// Il riquadro si salva con «Salva dati fornitore» e col PDF solo se l'utente
// ci ha scritto: le proposte dai rilievi non toccate restano proposte (una
// richiesta vecchia salvata come prima resta com'era)
function toccaRiquadroRfp(id) { RFP.toccati[id] = true; }

// Valori del riquadro (null = vuoto); undefined se il riquadro non c'è
function datiRiquadroRfp(id) {
  if (!ge('rfp-tipo_prodotto-' + id)) return undefined;
  const menu = function(colonna) {
    const s = ge('rfp-' + colonna + '-' + id);
    if (!s || !s.value) return null;
    if (s.value === '__altro') { const t = (ge('rfp-' + colonna + '-altro-' + id).value || '').trim(); return t || null; }
    return s.value;
  };
  const tipo = ge('rfp-tipo_prodotto-' + id).value || null;
  const col = ge('rfp-colore-' + id).value;
  const out = {
    tipo_richiesta: ge('rfp-tipo_richiesta-' + id).value || null,
    tipo_prodotto: tipo,
    tipo_prodotto_testo: tipo === 'fuori_catalogo' ? ((ge('rfp-tipo_prodotto-altro-' + id).value || '').trim() || null) : null,
    colore_id: col && col !== 'non_noto' && col !== '__altro' ? col : null,
    colore_testo: col === 'non_noto' ? 'non_noto' : col === '__altro' ? ((ge('rfp-colore-altro-' + id).value || '').trim() || null) : null,
    selettore_chiusura: ge('rfp-selettore-' + id).checked ? true : null,
    note_interne: (ge('rfp-note_interne-' + id).value || '').trim() || null
  };
  MENU_RFP.forEach(function(m) { out[m[0]] = menu(m[0]); });
  return out;
}

// Testo del verso per il PDF, convertito per il fornitore
function testoVersoRfp(spinta, cerniere, conv) {
  const righe = [];
  if (spinta) righe.push('Lato in cui si spinge: ' + (spinta === 'non_noto' ? 'non noto' : (LATO_SPINTA_RFP[spinta] || spinta)));
  if (cerniere === 'non_noto') righe.push('Cerniere: lato non noto');
  else if (cerniere === 'sinistra' || cerniere === 'destra') {
    const opposto = cerniere === 'sinistra' ? 'destra' : 'sinistra';
    if (conv === 'tirare') righe.push('Verso: ' + opposto.toUpperCase() + ' TIRARE (cerniere a ' + opposto + ' viste dal lato in cui si tira)');
    else if (conv === 'spingere') righe.push('Verso: ' + cerniere.toUpperCase() + ' SPINGERE (cerniere a ' + cerniere + ' viste dal lato in cui si spinge)');
    else righe.push('Verso: cerniere a ' + cerniere + ' viste dal lato in cui si spinge (= a ' + opposto + ' viste dal lato in cui si tira)');
  } else if (cerniere) righe.push('Cerniere: ' + cerniere);
  return righe;
}

function cambiaMenuRfp(id, colonna) {
  const s = ge('rfp-' + colonna + '-' + id);
  const t = ge('rfp-' + colonna + '-altro-' + id);
  if (s && t) {
    const altro = s.value === '__altro' || (colonna === 'tipo_prodotto' && s.value === 'fuori_catalogo');
    t.style.display = altro ? '' : 'none';
    if (altro) t.focus();
  }
  aggiornaAvvisiRfp(id);
}
function cambiaColoreRfp(id) {
  const s = ge('rfp-colore-' + id);
  const box = ge('rfp-colore-altro-box-' + id);
  if (box) box.style.display = s.value === '__altro' ? 'flex' : 'none';
  if (s.value === '__altro') ge('rfp-colore-altro-' + id).focus();
  aggiornaAvvisiRfp(id);
}

function aggiornaAvvisiRfp(id) {
  const dati = datiRiquadroRfp(id);
  if (!dati) return;
  const r = Object.assign({}, RFP.righe[id] || { id: id }, dati);
  const box = ge('rfp-avvisi-' + id);
  const avvisi = avvisiRichiestaProdotto(r);
  if (dati.tipo_prodotto === 'fuori_catalogo' && multiusoLegnoRfp(dati.tipo_prodotto_testo)) {
    avvisi.unshift('«Multiuso in legno» non esiste: le porte multiuso sono metalliche. Scegli «Porta in legno» o «Porta multiuso metallica».');
  }
  if (box) box.innerHTML = avvisi.length ? '<div class="al2 w" style="margin-top:10px;font-size:12px">⚠️ ' + avvisi.map(esc).join('<br>⚠️ ') + '</div>' : '';
  const verso = ge('rfp-verso-pdf-' + id);
  if (verso) {
    const t = testoVersoRfp(dati.lato_spinta, dati.lato_cerniere, ge('rfp-convenzione-' + id).value || null);
    verso.textContent = t.length ? 'Nel PDF: ' + t.join(' · ') : '';
  }
  const conf = ge('rfp-colore-conferma-' + id);
  if (conf) {
    const c = dati.colore_id ? coloreRfp(dati.colore_id) : null;
    conf.innerHTML = c && !c.confermato && ROLE === 'titolare'
      ? '<button type="button" class="btn sm p" onclick="confermaColoreRfp(\'' + esc(c.id) + '\',\'' + esc(id) + '\')">✓ Conferma il colore</button>' : '';
  }
}

if (typeof renderFornitoriPreventivo === 'function') {
  const renderFornitoriPreventivoSenzaProdotto = renderFornitoriPreventivo;
  // eslint-disable-next-line no-global-assign
  renderFornitoriPreventivo = async function() {
    const esito = await renderFornitoriPreventivoSenzaProdotto.apply(this, arguments);
    try {
      const box = ge('pvd-fornitori-content');
      if (!box || !currentPreventivoId || !puoRichiestaProdotto()) return esito;
      const note = Array.from(box.querySelectorAll('input[id^="pvf-note-"]'));
      if (!note.length || !(await verificaRichiesteProdottoDisponibili())) return esito;
      const ids = note.map(function(c) { return c.id.slice('pvf-note-'.length); });
      const [{ data, error }] = await Promise.all([
        db.from('preventivi_fornitori').select(COLONNE_RFP).in('id', ids),
        leggiDizionarioColori()
      ]);
      if (error) { console.warn('Cosa chiediamo al fornitore:', error.message); return esito; }
      if (typeof leggiSchedeRichiestaFornitore === 'function' && typeof RQ_SEZIONI !== 'undefined' && !(RQ_SEZIONI.schede || []).length) {
        await leggiSchedeRichiestaFornitore();
      }
      for (const r of (data || [])) {
        RFP.righe[r.id] = r;
        if (box.querySelector('[data-rfp="' + r.id + '"]')) continue;
        const campo = ge('pvf-note-' + r.id);
        const riga = campo && campo.closest('.fr');
        if (!riga) continue;
        // le note di prima vanno al fornitore (nel PDF)
        const etichetta = campo.parentNode.querySelector('label');
        if (etichetta) etichetta.textContent = 'Note al fornitore (vanno nel PDF della richiesta)';
        const proposte = richiestaCompilataRfp(r) ? {} : await proposteDaiRilieviRfp(r.id);
        RFP.proposte[r.id] = proposte;
        RFP.toccati[r.id] = false;
        riga.insertAdjacentHTML('afterend', htmlRiquadroRfp(r, proposte));
        aggiornaAvvisiRfp(r.id);
      }
    } catch (e) { console.warn('Cosa chiediamo al fornitore:', e); }
    return esito;
  };
}

async function salvaRichiestaProdotto(id, silenzioso) {
  const dati = datiRiquadroRfp(id);
  if (!dati) return true;
  if (dati.tipo_prodotto === 'fuori_catalogo' && multiusoLegnoRfp(dati.tipo_prodotto_testo)) {
    toast('«Multiuso in legno» non esiste: scegli «Porta in legno» o «Porta multiuso metallica»', 'err');
    return false;
  }
  const { error } = await db.from('preventivi_fornitori').update(dati).eq('id', id);
  if (error) { toast('«Cosa chiediamo» non salvato: ' + error.message, 'err'); return false; }
  RFP.toccati[id] = false;
  const r = RFP.righe[id] || {};
  const conv = ge('rfp-convenzione-' + id) ? (ge('rfp-convenzione-' + id).value || null) : undefined;
  if (conv !== undefined && r.fornitore_id && conv !== ((r.fornitori && r.fornitori.verso_convenzione) || null)) {
    const { error: e2 } = await db.from('fornitori').update({ verso_convenzione: conv }).eq('id', r.fornitore_id);
    if (e2) toast('Verso del fornitore non salvato: ' + e2.message, 'err');
  }
  if (!silenzioso) {
    const avvisi = avvisiRichiestaProdotto(Object.assign({}, r, dati));
    toast(avvisi.length ? 'Salvato. ⚠️ ' + avvisi[0] : 'Cosa chiediamo al fornitore: salvato', avvisi.length ? 'warn' : 'ok');
    await renderFornitoriPreventivo();
  }
  return true;
}

// «Salva dati fornitore» salva anche il riquadro (prima dei dati di oggi)
if (typeof salvaDettagliFornitorePreventivo === 'function') {
  const salvaDettagliFornitorePreventivoSenzaProdotto = salvaDettagliFornitorePreventivo;
  // eslint-disable-next-line no-global-assign
  salvaDettagliFornitorePreventivo = async function(selezioneId) {
    try {
      if (RFP.attive && RFP.toccati[selezioneId] && datiRiquadroRfp(selezioneId) !== undefined) await salvaRichiestaProdotto(selezioneId, true);
    } catch (e) { console.warn('Cosa chiediamo al fornitore:', e); }
    return salvaDettagliFornitorePreventivoSenzaProdotto.apply(this, arguments);
  };
}

// Avvisi (toast giallo, nessun blocco) su PDF e «Segna come inviata»
async function avvisaRichiestaProdotto(id, quando) {
  if (!RFP.attive) return;
  const { data } = await db.from('preventivi_fornitori').select(COLONNE_RFP).eq('id', id).maybeSingle();
  if (!data) return;
  RFP.righe[id] = data;
  const avvisi = avvisiRichiestaProdotto(data).filter(function(a) { return !/^Richiesta indicativa/.test(a); });
  if (avvisi.length) toast('⚠️ ' + quando + ': ' + avvisi.join(' '), 'warn');
}
if (typeof segnaRichiestaFornitoreInviata === 'function') {
  const segnaRichiestaFornitoreInviataSenzaProdotto = segnaRichiestaFornitoreInviata;
  // eslint-disable-next-line no-global-assign
  segnaRichiestaFornitoreInviata = async function(selezioneId) {
    const esito = await segnaRichiestaFornitoreInviataSenzaProdotto.apply(this, arguments);
    try { await avvisaRichiestaProdotto(selezioneId, 'Richiesta inviata'); } catch (e) { console.warn('Cosa chiediamo al fornitore:', e); }
    return esito;
  };
}

// ── PDF della richiesta (js/18f generaRichiestaQuotazionePDF) ─────────────
if (typeof generaRichiestaQuotazionePDF === 'function') {
  const generaRichiestaQuotazionePDFSenzaAvvisi = generaRichiestaQuotazionePDF;
  // eslint-disable-next-line no-global-assign
  generaRichiestaQuotazionePDF = async function() {
    RFP.avvisoPdf = null;
    const esito = await generaRichiestaQuotazionePDFSenzaAvvisi.apply(this, arguments);
    if (RFP.avvisoPdf && RFP.avvisoPdf.length) toast('PDF generato. ⚠️ ' + RFP.avvisoPdf.join(' '), 'warn');
    RFP.avvisoPdf = null;
    return esito;
  };
}

// Righe «Prodotto richiesto» ([] senza sql/314 o senza dati) e tipo di
// richiesta della colonna (null = decidono le schede, come prima).
async function datiPdfRichiestaProdotto(id) {
  const vuoto = { righe: [], tipoRichiesta: null };
  if (!(await verificaRichiesteProdottoDisponibili())) return vuoto;
  // prima salva quello che è scritto nel riquadro (il PDF usa i dati salvati)
  if (RFP.toccati[id] && datiRiquadroRfp(id) !== undefined) await salvaRichiestaProdotto(id, true);
  const { data: r } = await db.from('preventivi_fornitori').select(COLONNE_RFP).eq('id', id).maybeSingle();
  if (!r) return vuoto;
  RFP.righe[id] = r;
  if (!RFP.colori.length && r.colore_id) await leggiDizionarioColori();
  // avviso giallo dopo il PDF (il toast «PDF generato» lo coprirebbe)
  RFP.avvisoPdf = avvisiRichiestaProdotto(r).filter(function(a) { return !/^Richiesta indicativa/.test(a); });
  const righe = [];
  const nn = function(x) { return x === 'non_noto' ? 'non noto (da confermare)' : x; };
  if (r.tipo_prodotto) righe.push('Tipo di prodotto: ' + (r.tipo_prodotto === 'fuori_catalogo' ? (r.tipo_prodotto_testo || 'fuori catalogo') : TIPI_PRODOTTO_RFP[r.tipo_prodotto]));
  const classe = r.classe_inviata || r.classe_chiesta;
  if (classe) righe.push('Classe di resistenza al fuoco: ' + (classe === 'non_noto' ? 'non nota (da confermare)' : testoClasseRfp(classe)));
  if (r.ante) righe.push('Ante: ' + nn(r.ante === 'non_noto' ? 'non_noto' : testoMenuRfp(ANTE_RFP, r.ante)));
  testoVersoRfp(r.lato_spinta, r.lato_cerniere, r.fornitori && r.fornitori.verso_convenzione).forEach(function(t) { righe.push(t); });
  if (r.misura_riferimento) righe.push('Le misure delle posizioni sono: ' + (r.misura_riferimento === 'non_noto' ? 'riferimento non noto (luce netta o foro muro da confermare)' : testoMenuRfp(MISURA_RIF_RFP, r.misura_riferimento).toLowerCase()));
  if (r.chiusura) righe.push('Chiusura: ' + (r.chiusura === 'non_noto' ? 'non nota (da confermare)' : testoMenuRfp(CHIUSURA_RFP, r.chiusura).toLowerCase()));
  if (r.selettore_chiusura === true) righe.push('Con selettore di chiusura (regolatore della sequenza delle ante)');
  if (r.colore_id) { const c = coloreRfp(r.colore_id); if (c) righe.push('Colore / finitura: ' + nomeColoreRfp(c)); }
  else if (r.colore_testo) righe.push('Colore / finitura: ' + (r.colore_testo === 'non_noto' ? 'non noto (da confermare)' : r.colore_testo));
  return { righe: righe, tipoRichiesta: r.tipo_richiesta || null };
}

// ── Dizionario dei colori ───────────────────────────────────────────────
async function aggiungiColoreDaRichiestaRfp(id) {
  const t = (ge('rfp-colore-altro-' + id).value || '').trim();
  if (!t) { toast('Scrivi il colore da aggiungere', 'err'); return; }
  const m = /\bRAL\s*\d{4}\b/i.exec(t);
  const codice = m ? m[0].toUpperCase().replace(/\s+/, ' ').replace(/^RAL(\d)/, 'RAL $1') : null;
  const nome = (codice ? t.replace(m[0], '') : t).replace(/^[\s\-–,]+|[\s\-–,]+$/g, '') || t;
  const nuovoId = await inserisciColoreRfp(nome, codice);
  if (!nuovoId) return;
  const sel = ge('rfp-colore-' + id);
  if (sel) {
    const c = coloreRfp(nuovoId);
    const opt = document.createElement('option');
    opt.value = nuovoId;
    opt.textContent = (c && c.confermato ? '✓ ' : '⏳ ') + nomeColoreRfp(c) + (c && c.confermato ? '' : ' (da confermare)');
    sel.insertBefore(opt, sel.querySelector('option[value="non_noto"]'));
    sel.value = nuovoId;
    cambiaColoreRfp(id);
  }
}
async function inserisciColoreRfp(nome, codice) {
  const confermato = ROLE === 'titolare';
  const { data, error } = await db.from('dizionario_colori').insert({ nome: nome, codice: codice || null, confermato: confermato }).select('id').single();
  if (error) {
    toast(/dizionario_colori_nome_unico|duplicate/.test(error.message) ? 'Questo colore è già nel dizionario' : 'Colore non aggiunto: ' + error.message, 'err');
    return null;
  }
  await leggiDizionarioColori();
  toast(confermato ? 'Colore aggiunto al dizionario' : 'Colore proposto: lo conferma il titolare', 'ok');
  return data.id;
}
async function confermaColoreRfp(coloreId, id) {
  const { error } = await db.from('dizionario_colori').update({ confermato: true }).eq('id', coloreId);
  if (error) { toast('Colore non confermato: ' + error.message, 'err'); return; }
  await leggiDizionarioColori();
  toast('Colore confermato', 'ok');
  if (ge('m-dizionario-colori') && ge('m-dizionario-colori').classList.contains('on')) disegnaDizionarioColori();
  const sel = id ? ge('rfp-colore-' + id) : null;
  if (sel) {
    const c = coloreRfp(coloreId);
    const opt = sel.querySelector('option[value="' + coloreId + '"]');
    if (opt && c) opt.textContent = '✓ ' + nomeColoreRfp(c);
    aggiornaAvvisiRfp(id);
  }
}

async function apriDizionarioColori(daRichiesta) {
  if (!(await verificaRichiesteProdottoDisponibili())) { toast('Dizionario dei colori non disponibile', 'err'); return; }
  RFP.daRichiesta = daRichiesta || null;
  await leggiDizionarioColori();
  let el = ge('m-dizionario-colori');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-dizionario-colori';
    document.body.appendChild(el);
  }
  disegnaDizionarioColori();
  openM('m-dizionario-colori');
}
function disegnaDizionarioColori() {
  const el = ge('m-dizionario-colori');
  if (!el) return;
  const tit = ROLE === 'titolare';
  const righe = RFP.colori.map(function(c) {
    return `<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;padding:8px 0;border-bottom:1px solid var(--bo);${c.attivo ? '' : 'opacity:.6'}">
      <div style="min-width:0;flex:1 1 180px;font-size:13px">
        <b>${esc(c.nome)}</b>${c.codice ? ' · ' + esc(c.codice) : ''}
        <span class="bx ${c.confermato ? 'bok' : 'bwarn'}" style="margin-left:4px">${c.confermato ? '✓ confermato' : '⏳ da confermare'}</span>${c.attivo ? '' : ' <span class="bx bgray">disattivato</span>'}
        <div style="font-size:11px;color:var(--m)">${c.confermato && c.confermato_da_nome ? 'Confermato da ' + esc(c.confermato_da_nome) : (c.creato_da_nome ? 'Scritto da ' + esc(c.creato_da_nome) : '')}${c.note ? ' · ' + esc(c.note) : ''}</div>
      </div>
      ${tit ? `<div style="display:flex;gap:6px;flex-wrap:wrap">
        ${c.confermato ? '' : `<button type="button" class="btn sm p" onclick="confermaColoreRfp('${esc(c.id)}', RFP.daRichiesta)">✓ Conferma</button>`}
        <button type="button" class="btn sm" onclick="attivaColoreRfp('${esc(c.id)}', ${c.attivo ? 'false' : 'true'})">${c.attivo ? 'Disattiva' : 'Riattiva'}</button>
      </div>` : ''}
    </div>`;
  }).join('');
  el.innerHTML = `<div class="modal" style="max-width:560px">
    <button class="x" onclick="closeM('m-dizionario-colori')">×</button>
    <h3>🎨 Dizionario dei colori</h3>
    <div style="font-size:12px;color:var(--m);margin-bottom:10px">${tit
      ? 'I colori che Acquisti può scegliere nelle richieste ai fornitori. Un colore «da confermare» in una richiesta definitiva dà un avviso giallo: confermalo quando nome e codice sono giusti.'
      : 'I colori delle richieste ai fornitori. Puoi proporne uno nuovo: resta «da confermare» finché il titolare non lo conferma.'}</div>
    ${righe || '<div class="empty">Nessun colore nel dizionario.</div>'}
    <div class="fr" style="margin-top:12px">
      <div class="f" style="margin:0"><label for="dc-nome">Nome del colore</label><input type="text" id="dc-nome" maxlength="80" placeholder="es. Verde muschio"></div>
      <div class="f" style="margin:0"><label for="dc-codice">Codice (facoltativo)</label><input type="text" id="dc-codice" maxlength="40" placeholder="es. RAL 6005"></div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
      <button type="button" class="btn p" onclick="aggiungiColoreDizionario()">➕ ${tit ? 'Aggiungi (confermato)' : 'Proponi al titolare'}</button>
      <button type="button" class="btn" onclick="closeM('m-dizionario-colori')">Chiudi</button>
    </div>
  </div>`;
}
async function aggiungiColoreDizionario() {
  const nome = (v('dc-nome') || '').trim();
  if (!nome) { toast('Scrivi il nome del colore', 'err'); return; }
  const id = await inserisciColoreRfp(nome, (v('dc-codice') || '').trim() || null);
  if (id) { disegnaDizionarioColori(); if (RFP.daRichiesta) await renderFornitoriPreventivo(); }
}
async function attivaColoreRfp(coloreId, attivo) {
  const { error } = await db.from('dizionario_colori').update({ attivo: attivo }).eq('id', coloreId);
  if (error) { toast('Colore non cambiato: ' + error.message, 'err'); return; }
  await leggiDizionarioColori();
  disegnaDizionarioColori();
  toast(attivo ? 'Colore riattivato' : 'Colore disattivato: non si sceglie più nelle richieste nuove', 'ok');
}
