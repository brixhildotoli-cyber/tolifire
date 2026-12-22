// =====================================================================
// F10.4 — BUONO DI LAVORO, FATTURA E RIPARTENZA DEL CICLO (Fase 10, Service).
// Caricare dopo 41-appuntamenti-segreteria.js e prima di 19-init.js.
//
// 1. BUONO DI LAVORO = la scheda di lavoro del tecnico (schede_lavoro) con
//    i DDT collegati all'intervento (ddt.odl_id o ddt.scheda_lavoro_id).
//    Nella finestra della scheda (m-scheda, box ms-buono, la vede l'ufficio)
//    riporta tutto quello che segue. Il PDF "Rapporto" che va al cliente
//    (js/04, sezioniBuonoLavoroPDF) riporta SOLO i fatti tecnici: differenze
//    dei presidi con il contratto e presidi da sostituire, ricaricare o
//    riparare (lo straordinario ha già il suo riquadro); niente diciture
//    commerciali, niente DDT né prezzi, così esce uguale chiunque lo stampi.
//    Il box riporta:
//    - DIFFERENZE PRESIDI per tipo tra i presidi previsti dal contratto
//      (clienti_periodicita.presidi_contratto, sql/40) e quelli trovati:
//      se l'intervento ha l'audit registrato (sql/41) i trovati sono
//      quelli dell'audit (con i "non trovati"), altrimenti il registro
//      presidi attuale del cliente (presidi non eliminati).
//    - LAVORI FUORI CONTRATTO (regola dichiarata, nessun dato nuovo):
//      a) cliente senza contratto di manutenzione;
//      b) intervento fuori dal periodo del contratto (prima dell'inizio,
//         dopo la fine o contratto non rinnovato);
//      c) intervento che non è la manutenzione ordinaria programmata (su
//         chiamata, straordinario, corso);
//      d) presidi in più rispetto al contratto (per tipo);
//      e) presidi controllati in questo intervento rimasti in anomalia,
//         scaduti o fuori servizio (sostituzione, ricarica o riparazione
//         da preventivare);
//      f) intervento straordinario richiesto dal tecnico;
//      g) righe dei DDT dell'intervento senza voce corrispondente nel
//         preventivo del contratto (solo per chi vede i prezzi e se il
//         contratto ha il preventivo collegato).
//      F22.3 (sql/359): l'intervento IN GARANZIA (ordini_lavoro.tipo
//      'garanzia') non segue a), b), c) e g): non si fattura. Restano d),
//      e) e f), che sono lavori NUOVI da proporre al cliente.
//    - MATERIALE E PREZZI: righe dei DDT; per chi vede i prezzi
//      (RUOLI_PREZZI di js/14) l'origine del prezzo di ogni riga.
//    - FATTURAZIONE: lo stato della scheda nel workflow che esiste già
//      (firmata → approvata → inviata al cliente → da fatturare →
//      fatturata). Il modulo Fatture non c'è (Fase 11): qui buono e DDT
//      arrivano pronti e segnati "da fatturare" a segreteria e contabile
//      (workflow, Documenti); niente fattura emessa dal gestionale.
// 2. PREZZI DAL PREVENTIVO DEL CONTRATTO: nel DDT (m-ddt, box
//    ddt-contratto-box) le righe prese dal catalogo prendono il prezzo
//    della voce del preventivo del contratto che corrisponde (stessa
//    descrizione, senza badare a maiuscole, accenti e punteggiatura,
//    oppure codice del prodotto scritto nella descrizione della voce:
//    preventivi_voci non ha un collegamento a prodotti_catalogo); senza
//    voce corrispondente resta il prezzo del catalogo, come oggi. "Aggiungi
//    una voce del contratto" e "Applica i prezzi del contratto". Le voci
//    arrivano da prezzi_contratto_cliente (sql/44); senza sql/44 solo il
//    titolare le legge (policy di oggi su preventivi_voci). È il primo
//    passo del modulo "Listini per cliente" (CLAUDE.md, Moduli punto 1):
//    il listino del cliente con contratto è il preventivo del contratto.
//    F16.41 (sql/119): prezzi_contratto_cliente legge prima prezzi_contratto
//    (prezzo deciso dal titolare dalla decorrenza in poi); qui solo la riga
//    «🔒 Prezzi bloccati» nel riquadro (js/142).
// 3. RIPARTENZA DEL CICLO: "🔁 Controlli scaduti: da ripianificare" nella
//    dashboard del capo tecnico (Responsabile Service, ct-ripartenza) e in
//    testa al Piano mensile del mese corrente: clienti con controlli del
//    piano degli ultimi 12 mesi mai schedulati o con presidi scaduti o in
//    scadenza entro 30 giorni, senza una manutenzione ordinaria aperta.
//    Schedulando dalla ripartenza si collegano all'intervento i controlli
//    del piano del cliente degli ultimi 12 mesi, dopo l'ultima manutenzione
//    programmata completata, fino al mese dell'intervento; da "Interventi
//    periodici del mese" solo quelli di quel mese (alla chiusura passano a
//    "eseguito", trigger di sql/17); da lì si riparte con l'appuntamento
//    della segreteria (F10.3). Anche "+ Schedula intervento" del box
//    "Interventi periodici del mese" ora collega i controlli (prima no:
//    restavano "da schedulare" anche dopo l'intervento).
// =====================================================================

const RUOLI_CREA_DDT_BUONO = ['titolare', 'segreteria', 'capo_tecnico'];
const RUOLI_RIPARTENZA = ['titolare', 'capo_tecnico'];
const GIORNI_PREAVVISO_CONTROLLI = 30;
const STATI_PRESIDIO_DA_PREVENTIVARE = { anomalia: 'anomalia', scaduto: 'scaduto', fuori_servizio: 'fuori servizio' };

let prezziContrattoRpc = null;           // null = da provare, true/false dopo il primo tentativo
const prezziContrattoCache = {};         // cliente -> { contratto, preventivo, voci } | null
let ddtPrezziContratto = null;           // prezzi del contratto del cliente del DDT aperto
let collegaCicliDopoSalvataggio = null;  // { cli, soloMese } dopo "+ Schedula intervento" della dashboard

// ── Utilità ──────────────────────────────────────────────────────────────
function euroBuono(n) {
  return '€ ' + (Number(n) || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function nomeTipoPresidio(t) {
  return tpl(t).replace(/^\S+\s/, '');
}

// "EX-2 (Estintori, Magazzino)": il presidio con il suo tipo e dove si trova.
function nomePresidioBuono(p) {
  const dove = [nomeTipoPresidio(p.tipo), p.ubicazione].filter(Boolean).join(', ');
  return (p.matricola ? p.matricola + ' (' + dove + ')' : dove);
}

// F22.9: «EX-2 (Estintori, Magazzino): inaccessibile. Locale chiuso a chiave.»
function testoPresidioNonControllato(p) {
  const esito = { non_trovato: 'non trovato sul posto', inaccessibile: 'inaccessibile' }[p.stato] || String(p.stato || '');
  const nota = String(p.note || '').trim();
  return nomePresidioBuono(p) + ': ' + esito + '.' + (nota ? ' ' + nota + (/[.!?]$/.test(nota) ? '' : '.') : '');
}

function normalizzaTestoPrezzo(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function meseDiData(iso) {
  return /^\d{4}-\d{2}/.test(iso || '') ? iso.slice(0, 7) : null;
}

function meseCorrenteISO() {
  return dataLocaleISO(new Date()).slice(0, 7);
}

function nomeMese(meseAnno) {
  const d = new Date(meseAnno + '-01T00:00:00');
  return isNaN(d) ? meseAnno : d.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
}

// ── Prezzi del preventivo del contratto ───────────────────────────────────
// Restituisce { contratto, preventivo, voci } o null (ruolo senza prezzi,
// cliente senza contratto o nessuna lettura possibile).
async function prezziContrattoCliente(cliId) {
  if (!cliId || !canSeePrezzi()) return null;
  if (Object.prototype.hasOwnProperty.call(prezziContrattoCache, cliId)) return prezziContrattoCache[cliId];
  let ris = null;
  if (prezziContrattoRpc !== false) {
    const { data, error } = await db.rpc('prezzi_contratto_cliente', { p_cliente_id: cliId });
    if (!error) {
      prezziContrattoRpc = true;
      ris = data || null;
    } else if (error.code === 'PGRST202' || error.code === '42883' || /prezzi_contratto_cliente/i.test(error.message || '')) {
      prezziContrattoRpc = false; // sql/44 non ancora eseguito
    } else {
      console.warn('Prezzi del contratto:', error.message);
      return null;
    }
  }
  if (prezziContrattoRpc === false) ris = await prezziContrattoLetturaDiretta(cliId);
  if (ris && !ris.contratto) ris = null;
  prezziContrattoCache[cliId] = ris;
  return ris;
}

// Senza sql/44: lettura diretta (le regole di oggi la permettono al
// titolare, e al commerciale per i suoi preventivi). Se non legge nulla
// il DDT usa i prezzi del catalogo come prima.
async function prezziContrattoLetturaDiretta(cliId) {
  const rc = await db.from('clienti_periodicita').select('*').eq('cliente_id', cliId)
    .order('creato_il', { ascending: true, nullsFirst: false }).limit(1);
  const c = rc.error ? null : (rc.data || [])[0];
  if (!c) return null;
  const ris = {
    contratto: { inizio: c.data_inizio_contratto || null, fine: c.data_fine_contratto || null, stato: c.contratto_stato || 'attivo' },
    preventivo: null,
    voci: [],
    soloLetturaDiretta: true
  };
  if (!c.preventivo_id) return ris;
  const [rp, rv] = await Promise.all([
    db.from('preventivi').select('id,numero,data_emissione,stato').eq('id', c.preventivo_id).maybeSingle(),
    db.from('preventivi_voci').select('id,categoria,descrizione,unita_misura,quantita,prezzo_unitario,ordinamento')
      .eq('preventivo_id', c.preventivo_id).order('ordinamento', { ascending: true }).order('creato_il', { ascending: true })
  ]);
  if (rp.error || !rp.data) return ris;
  ris.preventivo = rp.data;
  ris.voci = rv.error ? [] : (rv.data || []);
  ris.vociNonLeggibili = !!rv.error || !(rv.data || []).length;
  return ris;
}

// Voce del contratto che corrisponde a una riga (descrizione uguale,
// oppure codice del prodotto nella descrizione della voce).
function voceContrattoPerRiga(r, voci) {
  if (!r || !voci || !voci.length) return null;
  const d = normalizzaTestoPrezzo(r.descrizione);
  if (d) {
    const uguale = voci.find(function(vc) { return normalizzaTestoPrezzo(vc.descrizione) === d; });
    if (uguale) return uguale;
  }
  const cod = normalizzaTestoPrezzo(r.codice);
  if (cod && cod.length >= 3) {
    return voci.find(function(vc) {
      return (' ' + normalizzaTestoPrezzo(vc.descrizione) + ' ').indexOf(' ' + cod + ' ') !== -1;
    }) || null;
  }
  return null;
}

// Decisione di Toli del 03/11: il prezzo delle manutenzioni cambia da
// cliente a cliente (preventivo del contratto), le FORNITURE costano uguale
// a tutti. Le righe prese dal catalogo (prodotto_id: il catalogo ha solo
// forniture) restano al prezzo del listino e non prendono mai il prezzo del
// contratto; il prezzo del contratto vale per le voci del contratto
// ("Aggiungi una voce del contratto") e per le righe scritte a mano.
function rigaFornituraCatalogo(r) {
  return !!(r && r.prodotto_id);
}

// Origine del prezzo di una riga rispetto al contratto.
function fontePrezzoRiga(r, prezzi) {
  if (!prezzi || !prezzi.preventivo || !(prezzi.voci || []).length) return null;
  if (rigaFornituraCatalogo(r)) return { tipo: 'fornitura', voce: null };
  const vc = voceContrattoPerRiga(r, prezzi.voci);
  if (!vc) return { tipo: 'fuori', voce: null };
  const uguale = Math.abs((Number(r.prezzo_unitario) || 0) - (Number(vc.prezzo_unitario) || 0)) < 0.005;
  return { tipo: uguale ? 'contratto' : 'diverso', voce: vc };
}

function htmlFontePrezzo(f) {
  if (!f) return '';
  if (f.tipo === 'contratto') return '<span class="bx bok" style="font-size:10px">📄 prezzo del contratto</span>';
  if (f.tipo === 'fornitura') return '<span class="bx bgray" style="font-size:10px">🛒 fornitura: prezzo del listino</span>';
  if (f.tipo === 'diverso') return '<span class="bx bwarn" style="font-size:10px">⚠️ nel contratto ' + esc(euroBuono(f.voce.prezzo_unitario)) + '</span>';
  return '<span class="bx bgray" style="font-size:10px">fuori contratto</span>';
}

function testoPreventivoBuono(p) {
  if (!p) return '';
  return 'n. ' + (p.numero ?? '—') + (p.data_emissione ? ' del ' + fd(p.data_emissione) : '') +
    (p.stato ? ' (' + ((typeof ETICHETTE_STATO_PREVENTIVO_CONTRATTO !== 'undefined' && ETICHETTE_STATO_PREVENTIVO_CONTRATTO[p.stato]) || String(p.stato).replace(/_/g, ' ')) + ')' : '');
}

// ── DDT: prezzi del contratto ────────────────────────────────────────────
const initDDTModalPrimaBuono = initDDTModal;
initDDTModal = function() {
  ddtPrezziContratto = null;
  Object.keys(prezziContrattoCache).forEach(function(k) { delete prezziContrattoCache[k]; });
  const box = ge('ddt-contratto-box');
  if (box) { box.style.display = 'none'; box.innerHTML = ''; }
  return initDDTModalPrimaBuono.apply(this, arguments);
};

const caricaSediDDTPrimaBuono = caricaSediDDT;
caricaSediDDT = async function(clienteId) {
  const r = await caricaSediDDTPrimaBuono.apply(this, arguments);
  try { await caricaPrezziContrattoDDT(clienteId); } catch (e) { console.warn('Prezzi del contratto nel DDT:', e); }
  return r;
};

async function caricaPrezziContrattoDDT(cliId) {
  const box = ge('ddt-contratto-box');
  ddtPrezziContratto = null;
  if (!box) return;
  box.style.display = 'none';
  box.innerHTML = '';
  if (!cliId || !canSeePrezzi()) { renderRigheDDT(); return; }
  const prezzi = await prezziContrattoCliente(cliId);
  // F16.40 (sql/118): la fascia del cliente dal database (fascia_cliente, js/39);
  // senza sql/118 nessuna richiesta e la regola di prima (fasciaClienteDDT)
  if (typeof contrattoSogliaPronto === 'function' && contrattoSogliaPronto()) await fasciaClienteContratto(cliId, true);
  if (v('ddt-cli') !== cliId) return; // nel frattempo è stato scelto un altro cliente
  ddtPrezziContratto = prezzi;
  if (!prezzi) { renderRigheDDT(); return; }
  let html;
  if (!prezzi.preventivo) {
    html = '<div style="font-size:12px;color:var(--m)">📄 Contratto di manutenzione senza preventivo collegato: prezzi dal catalogo, come sempre. Il preventivo del contratto si collega nella scheda del cliente (tab Periodicità).</div>';
  } else if (!(prezzi.voci || []).length) {
    html = '<div style="font-size:12px;color:var(--m)">📄 Preventivo del contratto ' + esc(testoPreventivoBuono(prezzi.preventivo)) + ': ' +
      (prezzi.vociNonLeggibili && prezziContrattoRpc === false
        ? 'le voci non sono ancora leggibili per il tuo ruolo (si attivano con sql/44). Prezzi dal catalogo.'
        : 'nessuna voce. Prezzi dal catalogo.') + '</div>';
  } else {
    const opzioni = prezzi.voci.map(function(vc) {
      return '<option value="' + esc(vc.id) + '">' + esc(vc.descrizione) + ' — ' + esc(euroBuono(vc.prezzo_unitario)) + (vc.unita_misura ? '/' + esc(vc.unita_misura) : '') + '</option>';
    }).join('');
    html = '<div style="font-size:12px;margin-bottom:6px">📄 <strong>Prezzi dal preventivo del contratto</strong> ' + esc(testoPreventivoBuono(prezzi.preventivo)) +
      ' · ' + prezzi.voci.length + (prezzi.voci.length === 1 ? ' voce' : ' voci') + '</div>' +
      '<div style="font-size:11px;color:var(--m);margin-bottom:8px">Le manutenzioni del contratto si aggiungono con "Aggiungi una voce del contratto" e hanno il prezzo di questo cliente. Le forniture prese dal catalogo restano al prezzo del listino, uguale per tutti i clienti.</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
        '<select id="ddt-voce-contratto" style="flex:1;min-width:0;max-width:100%;font-size:12px"><option value="">Aggiungi una voce del contratto...</option>' + opzioni + '</select>' +
        '<button class="btn sm" type="button" onclick="aggiungiVoceContrattoDDT()">+ Aggiungi</button>' +
        '<button class="btn sm" type="button" onclick="applicaPrezziContrattoDDT()">Applica i prezzi del contratto</button>' +
      '</div>';
  }
  const c = prezzi.contratto || {};
  const oggi = dataLocaleISO(new Date());
  if (c.stato === 'non_rinnovato') html += '<div style="font-size:12px;color:var(--r);margin-top:6px">⚠️ Contratto non rinnovato.</div>';
  else if (c.fine && c.fine < oggi) html += '<div style="font-size:12px;color:var(--r);margin-top:6px">⚠️ Contratto scaduto il ' + esc(fd(c.fine)) + '.</div>';
  html += htmlFasciaClienteBoxDDT(cliId); // F16.40 (sql/118)
  // F16.41 (sql/119): fine del blocco e prezzi nuovi decisi (js/142); senza sql/119 niente
  if (prezzi.preventivo && typeof htmlPrezziBloccatiDDT === 'function' && typeof prezziBloccatiPronti === 'function' && prezziBloccatiPronti()) {
    try { html += await htmlPrezziBloccatiDDT(cliId); } catch (e) { console.warn('Prezzi bloccati nel DDT:', e); }
    if (v('ddt-cli') !== cliId) return;
  }
  box.innerHTML = '<div style="background:var(--bg);border-radius:var(--rs);padding:10px;overflow-wrap:anywhere">' + html + '</div>';
  box.style.display = 'block';
  renderRigheDDT();
}

function vociContrattoDDT() {
  return ddtPrezziContratto && ddtPrezziContratto.preventivo ? (ddtPrezziContratto.voci || []) : [];
}

const aggiungiDaCatalogoPrimaBuono = aggiungiDaCatalogo;
aggiungiDaCatalogo = async function(prodId) {
  const prima = _ddtRighe.length;
  const r = await aggiungiDaCatalogoPrimaBuono.apply(this, arguments);
  if (_ddtRighe.length > prima && canSeePrezzi()) {
    const riga = _ddtRighe[_ddtRighe.length - 1];
    const vc = rigaFornituraCatalogo(riga) ? null : voceContrattoPerRiga(riga, vociContrattoDDT());
    if (vc) {
      riga.prezzo_unitario = Number(vc.prezzo_unitario) || 0;
      renderRigheDDT();
    }
  }
  return r;
};

function aggiungiVoceContrattoDDT() {
  const id = v('ddt-voce-contratto');
  if (!id) { toast('Scegli una voce del contratto', 'err'); return; }
  const vc = vociContrattoDDT().find(function(x) { return x.id === id; });
  if (!vc) return;
  _ddtRighe.push({
    prodotto_id: null,
    codice: '',
    descrizione: vc.descrizione || '',
    um: vc.unita_misura || '',
    quantita: 1,
    prezzo_unitario: Number(vc.prezzo_unitario) || 0
  });
  ge('ddt-voce-contratto').value = '';
  renderRigheDDT();
}

function applicaPrezziContrattoDDT() {
  const voci = vociContrattoDDT();
  if (!voci.length) return;
  let n = 0, fuori = 0;
  _ddtRighe.forEach(function(r) {
    if (rigaFornituraCatalogo(r)) return; // forniture: prezzo del listino
    const vc = voceContrattoPerRiga(r, voci);
    if (!vc) { fuori++; return; }
    const p = Number(vc.prezzo_unitario) || 0;
    if (Math.abs((Number(r.prezzo_unitario) || 0) - p) >= 0.005) { r.prezzo_unitario = p; n++; }
  });
  renderRigheDDT();
  toast(n ? ('Prezzi del contratto applicati a ' + n + (n === 1 ? ' riga' : ' righe') + (fuori ? '; ' + fuori + ' fuori contratto' : '')) : (fuori ? 'Nessuna riga da aggiornare (' + fuori + ' fuori contratto)' : 'Le righe hanno già i prezzi del contratto'), 'ok');
}

const renderRigheDDTPrimaBuono = renderRigheDDT;
renderRigheDDT = function() {
  const r = renderRigheDDTPrimaBuono.apply(this, arguments);
  decoraRigheDDTContratto();
  return r;
};

function decoraRigheDDTContratto() {
  if (!canSeePrezzi() || !vociContrattoDDT().length) return;
  const righe = document.querySelectorAll('#ddt-righe-list tbody tr');
  righe.forEach(function(tr, i) {
    const td = tr.children[1];
    if (!td) return;
    let el = ge('ddt-riga-fonte-' + i);
    if (!el) {
      el = document.createElement('div');
      el.id = 'ddt-riga-fonte-' + i;
      el.style.marginTop = '3px';
      td.appendChild(el);
    }
    el.innerHTML = htmlFontePrezzo(fontePrezzoRiga(_ddtRighe[i], ddtPrezziContratto));
  });
}

const aggiornaRigaPrimaBuono = aggiornaRiga;
aggiornaRiga = function(i, campo) {
  const r = aggiornaRigaPrimaBuono.apply(this, arguments);
  if (['descrizione', 'codice', 'prezzo_unitario'].includes(campo)) {
    const el = ge('ddt-riga-fonte-' + i);
    if (el && _ddtRighe[i]) el.innerHTML = htmlFontePrezzo(fontePrezzoRiga(_ddtRighe[i], ddtPrezziContratto));
  }
  return r;
};

// ── F16.3 — FASCE DEI PRODOTTI NEL DDT (sql/94, decisione di Toli T3) ──
// Solo per le righe prese dal catalogo di un prodotto con fascia_attiva (la
// accende il titolare; senza sql/94 o senza prodotti accesi nulla cambia) e
// solo per chi vede i prezzi. Le righe del catalogo sono sola fornitura:
// lavori e manutenzioni restano al prezzo del contratto (punto 2 qui sopra).
// Fascia: cliente con contratto (contratto non scaduto e non "non
// rinnovato") = prezzo_cliente; senza contratto = prezzo_non_cliente;
// quantità della riga (o delle righe della stessa famiglia_gq) dalla
// soglia_gq in su = prezzo_grandi_quantita. I prezzi sono quelli salvati
// nel catalogo (li calcola il database dal pavimento). Un prezzo cambiato
// a mano non si tocca più; sotto il prezzo minimo (pavimento) compare solo
// un avviso giallo, mai un blocco (vincolo di Erika del 03/12).
const ETICHETTE_FASCIA_DDT = { grandi_quantita: 'grandi quantità', cliente: 'cliente con contratto', non_cliente: 'non cliente' };

function rigaConFasciaDDT(r) {
  return !!(r && r._prod && r._prod.fascia_attiva && typeof fascePronte === 'function' && fascePronte() && canSeePrezzi());
}

// 'cliente' | 'non_cliente' | null (cliente non scelto o non si sa: prezzo cliente come oggi)
// Prudente: "non cliente" solo se la lettura del contratto è RIUSCITA (risposta
// in cache) e dice che non c'è; se la lettura è andata in errore non c'è nulla
// in cache e la riga resta al prezzo cliente come oggi (con l'avviso).
function fasciaClienteDDT() {
  const cli = v('ddt-cli');
  if (!cli) return null;
  // F16.40 (sql/118): con sql/118 la fascia viene da fascia_cliente del
  // database (l'unica fonte: soglia del valore annuo, prima fattura
  // incassata, insoluto). Se non è stata letta vale la regola qui sotto.
  const dalDb = typeof fasciaClienteInMemoria === 'function' ? fasciaClienteInMemoria(cli) : undefined;
  if (dalDb && (dalDb.fascia === 'cliente' || dalDb.fascia === 'non_cliente')) return dalDb.fascia;
  if (!Object.prototype.hasOwnProperty.call(prezziContrattoCache, cli)) return null;
  const pr = ddtPrezziContratto;
  if (pr && pr.contratto) {
    const c = pr.contratto;
    if (c.stato === 'non_rinnovato' || (c.fine && c.fine < dataLocaleISO(new Date()))) return 'non_cliente';
    return 'cliente';
  }
  return prezziContrattoRpc === true ? 'non_cliente' : null;
}

// F16.40 (sql/118): riga della fascia del cliente nel riquadro del contratto
// del DDT (solo con sql/118, letta da fascia_cliente).
function htmlFasciaClienteBoxDDT(cliId) {
  const f = typeof fasciaClienteInMemoria === 'function' ? fasciaClienteInMemoria(cliId) : undefined;
  if (!f) return '';
  const motivo = f.fascia === 'non_cliente' && f.motivi && f.motivi.length ? ': ' + f.motivi.join('; ') : '';
  const avvisi = (f.avvisi || []).filter(function(a) { return /^Insoluto|^Valore annuo da scrivere/.test(a); });
  return '<div style="font-size:12px;margin-top:6px">🏷️ Fascia dei prodotti con fascia: <strong>' + esc(f.etichetta || f.fascia) + '</strong>' + esc(motivo) + '</div>' +
    avvisi.map(function(a) { return '<div style="font-size:11px;color:var(--a);margin-top:2px">⚠️ ' + esc(a) + '</div>'; }).join('');
}

function fasciaRigaDDT(r) {
  if (!rigaConFasciaDDT(r)) return null;
  const prod = r._prod;
  let fascia = fasciaClienteDDT();
  if (!fascia) return null;
  const soglia = Number(prod.soglia_gq) || 0;
  if (soglia > 0) {
    const qta = _ddtRighe.reduce(function(t, x) {
      if (!x || !x._prod) return t;
      const stessa = prod.famiglia_gq ? x._prod.famiglia_gq === prod.famiglia_gq : x._prod.id === prod.id;
      return stessa ? t + (Number(x.quantita) || 0) : t;
    }, 0);
    if (qta >= soglia) fascia = 'grandi_quantita';
  }
  const prezzo = Number(prod['prezzo_' + fascia]);
  return isFinite(prezzo) ? { fascia: fascia, prezzo: prezzo } : null;
}

// Rimette il prezzo della fascia alle righe con la fascia non cambiate a
// mano. Restituisce gli indici delle righe cambiate.
function applicaFasceRigheDDT() {
  const cambiate = [];
  (_ddtRighe || []).forEach(function(r, i) {
    const f = fasciaRigaDDT(r);
    const intatta = r._prezzoFascia === undefined || Math.abs((Number(r.prezzo_unitario) || 0) - r._prezzoFascia) < 0.005;
    if (!f) {
      // fascia del cliente non nota (nessun cliente o contratto non letto):
      // la riga non cambiata a mano torna al prezzo cliente, come oggi
      if (rigaConFasciaDDT(r) && intatta && r._fascia) {
        const pc = Number(r._prod.prezzo_cliente) || 0;
        if (Math.abs((Number(r.prezzo_unitario) || 0) - pc) >= 0.005) cambiate.push(i);
        r.prezzo_unitario = pc;
        r._prezzoFascia = pc;
      }
      if (r) r._fascia = null;
      return;
    }
    if (!intatta) { r._fascia = f.fascia; return; }
    if (Math.abs((Number(r.prezzo_unitario) || 0) - f.prezzo) >= 0.005) cambiate.push(i);
    r.prezzo_unitario = f.prezzo;
    r._prezzoFascia = f.prezzo;
    r._fascia = f.fascia;
  });
  return cambiate;
}

function htmlFasciaRigaDDT(r) {
  if (rigaConFasciaDDT(r) && !r._fascia && v('ddt-cli') && !fasciaClienteDDT()) {
    return '<span class="bx bwarn" style="font-size:10px">⚠️ contratto del cliente non letto: prezzo cliente come sempre, controlla</span>';
  }
  if (!rigaConFasciaDDT(r) || !r._fascia) return '';
  let h = '<span class="bx bblue" style="font-size:10px">🏷️ fascia ' + esc(ETICHETTE_FASCIA_DDT[r._fascia] || r._fascia) + '</span>';
  // F16.40 (sql/118): il primo motivo del "non cliente" (es. valore annuo sotto la soglia)
  const dalDb = r._fascia === 'non_cliente' && typeof fasciaClienteInMemoria === 'function' ? fasciaClienteInMemoria(v('ddt-cli')) : null;
  if (dalDb && dalDb.fascia === 'non_cliente' && dalDb.motivi && dalDb.motivi.length) {
    h += ' <span style="font-size:10px;color:var(--m)">' + esc(dalDb.motivi[0]) + '</span>';
  }
  const pav = typeof pavimentoProdotto === 'function' && r._prod.costo_fasce !== null && r._prod.costo_fasce !== undefined
    ? pavimentoProdotto(r._prod.costo_fasce, 0) : null;
  if (pav !== null && (Number(r.prezzo_unitario) || 0) < pav - 0.005) {
    h += ' <span class="bx bwarn" style="font-size:10px">⚠️ sotto il prezzo minimo (' + esc(euroBuono(pav)) + '): controlla</span>';
  }
  return h;
}

function decoraRigheDDTFasce() {
  const righe = document.querySelectorAll('#ddt-righe-list tbody tr');
  righe.forEach(function(tr, i) {
    const r = _ddtRighe[i];
    let el = ge('ddt-riga-fascia-' + i);
    const html = htmlFasciaRigaDDT(r);
    if (!html) { if (el) el.remove(); return; }
    const td = tr.children[1];
    if (!td) return;
    if (!el) {
      el = document.createElement('div');
      el.id = 'ddt-riga-fascia-' + i;
      el.style.marginTop = '3px';
      td.appendChild(el);
    }
    el.innerHTML = html;
  });
}

const aggiungiDaCatalogoPrimaFasce = aggiungiDaCatalogo;
aggiungiDaCatalogo = async function() {
  const prima = _ddtRighe.length;
  const r = await aggiungiDaCatalogoPrimaFasce.apply(this, arguments);
  if (_ddtRighe.length > prima) {
    const riga = _ddtRighe[_ddtRighe.length - 1];
    if (rigaConFasciaDDT(riga)) {
      riga._prezzoFascia = Number(riga.prezzo_unitario) || 0;
      renderRigheDDT(); // applica la fascia (render qui sotto)
    }
  }
  return r;
};

const renderRigheDDTPrimaFasce = renderRigheDDT;
renderRigheDDT = function() {
  if ((_ddtRighe || []).some(rigaConFasciaDDT)) applicaFasceRigheDDT();
  const r = renderRigheDDTPrimaFasce.apply(this, arguments);
  decoraRigheDDTFasce();
  return r;
};

const aggiornaRigaPrimaFasce = aggiornaRiga;
aggiornaRiga = function(i, campo) {
  const r = aggiornaRigaPrimaFasce.apply(this, arguments);
  if (!(_ddtRighe || []).some(rigaConFasciaDDT)) return r;
  if (campo === 'quantita') {
    // la soglia delle grandi quantità può cambiare per più righe: si
    // aggiornano i campi del prezzo senza ridisegnare (il cursore resta)
    const righe = document.querySelectorAll('#ddt-righe-list tbody tr');
    applicaFasceRigheDDT().forEach(function(k) {
      const inp = righe[k] ? righe[k].querySelector('input[step="0.01"]') : null;
      if (inp) inp.value = (Number(_ddtRighe[k].prezzo_unitario) || 0).toFixed(2);
      aggiornaRigaCalcolo(k);
    });
  }
  if (campo === 'quantita' || campo === 'prezzo_unitario') decoraRigheDDTFasce();
  return r;
};

// ── F16.43 — PREZZO PROPOSTO NEL DDT (sql/121, decisione di Toli T3) ──
// SOLO UNA PROPOSTA accanto alle righe con la fascia (prodotto con
// fascia_attiva, sola fornitura): il prezzo del DDT resta quello di oggi
// (Toli 10.5, fasce di F16.3 qui sopra). La proposta (prezzi_proposti_righe)
// aggiunge la provvigione del venditore del cliente e le grandi quantità
// SENZA SCALINI (sotto la soglia il totale non supera quello della soglia in
// grandi quantità). Compare solo se è diversa dal prezzo della riga, con
// «Usa»: il prezzo cambia solo se lo preme chi fa il DDT (poi la riga conta
// come cambiata a mano). Costi e provvigione non si mostrano qui.
// Senza sql/121 (regola proposta_prezzo_fornitura assente) niente, nessuna
// richiesta.
const RUOLI_PROPOSTA_DDT = ['titolare', 'segreteria', 'commerciale'];
const propostaDDT = { firma: '', righe: {}, timer: null };

function puoPropostaDDT() {
  return typeof propostePrezzoPronte === 'function' && propostePrezzoPronte() && RUOLI_PROPOSTA_DDT.includes(ROLE) && canSeePrezzi();
}

function righePropostaDDT() {
  return (_ddtRighe || []).map(function(r, i) {
    return rigaConFasciaDDT(r) ? { chiave: i, prodotto_id: r._prod.id, quantita: Number(r.quantita) || 0 } : null;
  }).filter(Boolean);
}

function firmaPropostaDDT(cli, righe) {
  return cli + '|' + (v('ddt-data') || '') + '|' + JSON.stringify(righe.map(function(x) { return [x.chiave, x.prodotto_id, x.quantita]; }));
}

function chiediPropostaDDT() {
  if (!puoPropostaDDT()) return;
  const cli = v('ddt-cli');
  const righe = righePropostaDDT();
  if (!cli || !righe.length) { propostaDDT.firma = ''; propostaDDT.righe = {}; decoraPropostaDDT(); return; }
  const firma = firmaPropostaDDT(cli, righe);
  if (firma === propostaDDT.firma) { decoraPropostaDDT(); return; }
  clearTimeout(propostaDDT.timer);
  propostaDDT.timer = setTimeout(async function() {
    const { data, error } = await db.rpc('prezzi_proposti_righe', {
      p_preventivo_id: null, p_cliente_id: cli, p_righe: righe, p_data: v('ddt-data') || null
    });
    if (error) { console.warn('Prezzo proposto nel DDT:', error.message); return; }
    if (firmaPropostaDDT(v('ddt-cli'), righePropostaDDT()) !== firma) return; // cambiato nel frattempo
    propostaDDT.firma = firma;
    propostaDDT.righe = {};
    ((data && data.righe) || []).forEach(function(x) { propostaDDT.righe[x.chiave] = x; });
    decoraPropostaDDT();
  }, 350);
}

function htmlPropostaDDT(r, i) {
  const x = propostaDDT.righe[i];
  if (!x || !x.applicabile || !rigaConFasciaDDT(r)) return '';
  const prop = Number(x.prezzo_proposto);
  if (!isFinite(prop) || Math.abs((Number(r.prezzo_unitario) || 0) - prop) < 0.005) return '';
  const perche = x.regola === 'grandi_quantita' ? ' (grandi quantità)'
    : x.regola === 'senza_scalini' ? ' (non più del totale di ' + String(Number(x.soglia)).replace('.', ',') + ' in grandi quantità)' : '';
  return '<span style="font-size:10px;color:var(--m)">💡 Proposto ' + esc(euroBuono(prop)) + esc(perche) + '</span> ' +
    '<button class="btn sm" type="button" style="font-size:10px;padding:1px 6px" onclick="usaPropostaDDT(' + i + ')">Usa</button>';
}

function decoraPropostaDDT() {
  const righe = document.querySelectorAll('#ddt-righe-list tbody tr');
  righe.forEach(function(tr, i) {
    let el = ge('ddt-riga-proposta-' + i);
    const html = puoPropostaDDT() ? htmlPropostaDDT(_ddtRighe[i], i) : '';
    if (!html) { if (el) el.remove(); return; }
    const td = tr.children[1];
    if (!td) return;
    if (!el) {
      el = document.createElement('div');
      el.id = 'ddt-riga-proposta-' + i;
      el.style.marginTop = '3px';
      td.appendChild(el);
    }
    el.innerHTML = html;
  });
}

function usaPropostaDDT(i) {
  const r = _ddtRighe[i];
  const x = propostaDDT.righe[i];
  if (!r || !x || !x.applicabile) return;
  r.prezzo_unitario = Number(x.prezzo_proposto) || 0;
  const tr = document.querySelectorAll('#ddt-righe-list tbody tr')[i];
  const inp = tr ? tr.querySelector('input[step="0.01"]') : null;
  if (inp) inp.value = r.prezzo_unitario.toFixed(2);
  aggiornaRigaCalcolo(i);
  decoraRigheDDTFasce();
  decoraPropostaDDT();
  toast('Prezzo proposto messo nella riga: ora conta come scritto a mano', 'ok');
}

const renderRigheDDTPrimaProposta = renderRigheDDT;
renderRigheDDT = function() {
  const r = renderRigheDDTPrimaProposta.apply(this, arguments);
  if (puoPropostaDDT()) { decoraPropostaDDT(); chiediPropostaDDT(); }
  return r;
};

const aggiornaRigaPrimaProposta = aggiornaRiga;
aggiornaRiga = function(i, campo) {
  const r = aggiornaRigaPrimaProposta.apply(this, arguments);
  if (!puoPropostaDDT()) return r;
  if (campo === 'quantita') chiediPropostaDDT();
  else if (campo === 'prezzo_unitario') decoraPropostaDDT();
  return r;
};

// DDT dell'intervento, aperto dal buono di lavoro con cliente e intervento già scelti.
async function creaDDTDaBuono(schedaId) {
  if (!RUOLI_CREA_DDT_BUONO.includes(ROLE)) { toast('Il DDT lo prepara la segreteria', 'err'); return; }
  const { data: s, error } = await db.from('schede_lavoro')
    .select('id,cliente_id,odl_id,ordini_lavoro(numero),clienti(ragione_sociale)').eq('id', schedaId).maybeSingle();
  if (error || !s) { toast('Scheda non trovata: ricarica la pagina', 'err'); return; }
  closeM('m-scheda');
  apriNuovoDDT();
  const cli = ge('ddt-cli');
  if (cli && !Array.prototype.some.call(cli.options, function(o) { return o.value === s.cliente_id; })) {
    const o = document.createElement('option');
    o.value = s.cliente_id;
    o.textContent = (s.clienti && s.clienti.ragione_sociale) || 'Cliente';
    cli.appendChild(o);
  }
  if (cli) cli.value = s.cliente_id;
  const odl = ge('ddt-odl');
  if (odl && s.odl_id) {
    if (!Array.prototype.some.call(odl.options, function(o) { return o.value === s.odl_id; })) {
      const o = document.createElement('option');
      o.value = s.odl_id;
      o.textContent = '#' + ((s.ordini_lavoro && s.ordini_lavoro.numero) || '—') + ' ' + ((s.clienti && s.clienti.ragione_sociale) || '');
      odl.appendChild(o);
    }
    odl.value = s.odl_id;
  }
  if (!v('ddt-causale')) ge('ddt-causale').value = 'Materiale fornito durante l\'intervento';
  await caricaSediDDT(s.cliente_id);
}

// ── Dati del buono di lavoro ──────────────────────────────────────────────
function statoContrattoAlGiorno(c, giorno) {
  if (!c) return { stato: 'assente' };
  const inizio = c.data_inizio_contratto || null, fine = c.data_fine_contratto || null;
  if (c.contratto_stato === 'non_rinnovato' && fine && giorno > fine) return { stato: 'non_rinnovato', inizio: inizio, fine: fine };
  if (fine && giorno > fine) return { stato: 'scaduto', inizio: inizio, fine: fine };
  if (inizio && giorno < inizio) return { stato: 'non_iniziato', inizio: inizio, fine: fine };
  return { stato: 'attivo', inizio: inizio, fine: fine };
}

async function leggiPresidiClienteBuono(cliId) {
  const tutti = [];
  for (let da = 0; da < 10000; da += 1000) {
    const { data, error } = await db.from('impianti')
      .select('id,tipo,matricola,ubicazione,stato,data_ultimo_controllo,note')
      .eq('cliente_id', cliId).is('eliminato_il', null).order('id').range(da, da + 999);
    if (error) return { errore: error.message, presidi: tutti };
    tutti.push.apply(tutti, data || []);
    if (!data || data.length < 1000) break;
  }
  return { presidi: tutti };
}

async function leggiDDTBuono(s) {
  if (!s.odl_id && !s.id) return { ddt: [] };
  let q = db.from('ddt').select('id,numero,data_emissione,causale,odl_id,scheda_lavoro_id').is('eliminato_il', null);
  q = s.odl_id ? q.or('odl_id.eq.' + s.odl_id + ',scheda_lavoro_id.eq.' + s.id) : q.eq('scheda_lavoro_id', s.id);
  const rd = await q.order('numero', { ascending: true });
  if (rd.error) return { ddt: [], errore: rd.error.message };
  const ddt = rd.data || [];
  if (!ddt.length) return { ddt: [] };
  const rr = await db.from('ddt_righe').select('ddt_id,codice,descrizione,um,quantita,prezzo_unitario,prodotto_id')
    .in('ddt_id', ddt.map(function(d) { return d.id; })).order('id');
  const righe = rr.error ? [] : (rr.data || []);
  ddt.forEach(function(d) {
    d.righe = righe.filter(function(r) { return r.ddt_id === d.id; });
    d.totale = d.righe.reduce(function(t, r) { return t + (Number(r.quantita) || 0) * (Number(r.prezzo_unitario) || 0); }, 0);
  });
  return { ddt: ddt };
}

// s = riga di schede_lavoro (con ordini_lavoro(tipo) se possibile).
// perPdf: niente DDT e niente prezzi (dipendono dal ruolo): il PDF per il
// cliente esce uguale chiunque lo stampi.
async function datiBuonoLavoro(s, perPdf) {
  const giorno = s.data_intervento || dataLocaleISO(new Date());
  const [rc, ra, rp, rd, prezzi, ro] = await Promise.all([
    db.from('clienti_periodicita').select('*').eq('cliente_id', s.cliente_id)
      .order('creato_il', { ascending: true, nullsFirst: false }).limit(1),
    s.odl_id
      ? db.from('audit_presidi').select('data_audit,presidi_trovati,presidi_non_trovati').eq('odl_id', s.odl_id).maybeSingle()
      : Promise.resolve({ data: null }),
    leggiPresidiClienteBuono(s.cliente_id),
    perPdf ? Promise.resolve({ ddt: [] }) : leggiDDTBuono(s),
    perPdf ? Promise.resolve(null) : prezziContrattoCliente(s.cliente_id),
    (s.ordini_lavoro && s.ordini_lavoro.tipo) || !s.odl_id
      ? Promise.resolve({ data: s.ordini_lavoro || null })
      : db.from('ordini_lavoro').select('tipo').eq('id', s.odl_id).maybeSingle()
  ]);
  const contratto = rc.error ? null : ((rc.data || [])[0] || null);
  const audit = ra && !ra.error ? ra.data : null;
  // sql/53 (js/51): presidi sostituiti nell'intervento; con un audit di una
  // sola sede il confronto con il contratto si fa sul registro del cliente.
  const [sostituiti, auditSoloSede] = await Promise.all([
    typeof leggiSostituzioniIntervento === 'function' ? leggiSostituzioniIntervento(s.odl_id) : Promise.resolve([]),
    audit && typeof auditSoloSedeBuono === 'function' ? auditSoloSedeBuono(s.odl_id) : Promise.resolve(false)
  ]);
  const presidi = rp.presidi || [];
  const tipoIntervento = (ro && ro.data && ro.data.tipo) || null;
  const periodo = statoContrattoAlGiorno(contratto, giorno);
  // F22.3: intervento in garanzia (c'è solo con sql/359): causale, commessa, reclamo
  const garanzia = tipoIntervento === 'garanzia' ? await datiGaranziaIntervento(s.odl_id) : null;

  // Differenze presidi per tipo
  const diff = { disponibile: false, fonte: null, righe: [], nonTrovati: [], senzaNumeri: false, trovati: {} };
  if (contratto && Object.prototype.hasOwnProperty.call(contratto, 'presidi_contratto')) {
    diff.disponibile = true;
    const previsti = contratto.presidi_contratto || {};
    let trovati = {};
    if (audit && audit.presidi_trovati && auditSoloSede) {
      diff.fonte = 'registro';
      presidi.forEach(function(p) { trovati[p.tipo] = (trovati[p.tipo] || 0) + 1; });
      diff.nonTrovati = Array.isArray(audit.presidi_non_trovati) ? audit.presidi_non_trovati : [];
    } else if (audit && audit.presidi_trovati) {
      diff.fonte = 'audit';
      diff.dataAudit = audit.data_audit;
      trovati = audit.presidi_trovati || {};
      diff.nonTrovati = Array.isArray(audit.presidi_non_trovati) ? audit.presidi_non_trovati : [];
    } else {
      diff.fonte = 'registro';
      presidi.forEach(function(p) { trovati[p.tipo] = (trovati[p.tipo] || 0) + 1; });
    }
    diff.trovati = trovati;
    diff.senzaNumeri = !Object.keys(previsti).some(function(k) { return Number(previsti[k]) > 0; });
    if (!diff.senzaNumeri) {
      const tipi = {};
      Object.keys(trovati).concat(Object.keys(previsti)).forEach(function(t) { tipi[t] = true; });
      diff.righe = Object.keys(tipi).map(function(t) {
        const tr = Number(trovati[t]) || 0, pr = Number(previsti[t]) || 0;
        return { tipo: t, trovati: tr, previsti: pr, delta: tr - pr };
      }).filter(function(x) { return x.delta !== 0; })
        .sort(function(a, b) { return TIPI_PRESIDI.indexOf(a.tipo) - TIPI_PRESIDI.indexOf(b.tipo); });
    }
  }

  // Lavori fuori contratto (regola in testa al file)
  const fuori = [];
  if (garanzia) {
    // F22.3: in garanzia, nessuna regola del contratto (a, b, c, g)
  } else if (periodo.stato === 'assente') {
    fuori.push({ chiave: 'contratto', testo: 'Cliente senza contratto di manutenzione: l\'intervento si fattura a parte (a consuntivo).' });
  } else if (periodo.stato !== 'attivo') {
    const etichetta = { scaduto: 'contratto scaduto il ' + fd(periodo.fine), non_rinnovato: 'contratto non rinnovato (finito il ' + fd(periodo.fine) + ')', non_iniziato: 'contratto in vigore dal ' + fd(periodo.inizio) }[periodo.stato];
    fuori.push({ chiave: 'periodo', testo: 'Intervento fuori dal periodo del contratto (' + etichetta + '): si fattura a parte.' });
  } else if (tipoIntervento && tipoIntervento !== 'ordinario_programmato') {
    fuori.push({ chiave: 'tipo', testo: 'Intervento "' + tl(tipoIntervento) + '": non è la manutenzione ordinaria programmata del contratto.' });
  }
  diff.righe.filter(function(x) { return x.delta > 0; }).forEach(function(x) {
    fuori.push({ chiave: 'presidi', testo: nomeTipoPresidio(x.tipo) + ': ' + x.delta + ' in più rispetto al contratto (previsti ' + x.previsti + ', trovati ' + x.trovati + '): da aggiungere al contratto o da fatturare a parte.' });
  });
  const daPreventivare = presidi.filter(function(p) {
    return p.data_ultimo_controllo === s.data_intervento && STATI_PRESIDIO_DA_PREVENTIVARE[p.stato];
  });
  if (daPreventivare.length) {
    const elenco = daPreventivare.slice(0, 6).map(function(p) {
      return nomePresidioBuono(p) + ': ' + STATI_PRESIDIO_DA_PREVENTIVARE[p.stato];
    }).join('; ') + (daPreventivare.length > 6 ? '; e altri ' + (daPreventivare.length - 6) : '');
    fuori.push({ chiave: 'stato', elenco: elenco, testo: 'Presidi da sostituire, ricaricare o riparare (da preventivare): ' + elenco + '.' });
  }
  if (s.intervento_straordinario_richiesto) {
    fuori.push({ chiave: 'straordinario', testo: 'Intervento straordinario richiesto dal tecnico' + (s.urgenza_straordinario ? ' (urgenza: ' + String(s.urgenza_straordinario).replace(/_/g, ' ') + ')' : '') + (s.descrizione_intervento_necessario ? ': ' + s.descrizione_intervento_necessario : '') + '.' });
  }
  const ddt = rd.ddt || [];
  if (!garanzia && prezzi && prezzi.preventivo && (prezzi.voci || []).length) {
    ddt.forEach(function(d) {
      d.righe.forEach(function(r) { r._fonte = fontePrezzoRiga(r, prezzi); });
      const fuoriDdt = d.righe.filter(function(r) { return r._fonte && r._fonte.tipo === 'fuori'; });
      if (fuoriDdt.length) {
        fuori.push({ chiave: 'ddt', testo: 'Fuori contratto nel DDT n. ' + (d.numero || '—') + ': ' + fuoriDdt.map(function(r) { return r.descrizione; }).join('; ') + '.' });
      }
      const forniture = d.righe.filter(function(r) { return r._fonte && r._fonte.tipo === 'fornitura'; });
      if (forniture.length) {
        fuori.push({ chiave: 'ddt', testo: 'Forniture nel DDT n. ' + (d.numero || '—') + ': ' + forniture.map(function(r) { return r.descrizione; }).join('; ') + ' (prezzo del listino, uguale per tutti i clienti).' });
      }
    });
  }

  // F22.8: intervento fuori orario (sera o notte, sabato, festivo): maggiorazione da fatturare
  // Solo per gli interventi su chiamata è «da fatturare»; per gli altri (es. manutenzione programmata
  // con l'ora di inizio prima delle 8 o dopo le 17) è solo un avviso: decide chi fattura.
  const fuoriOrario = await datiFuoriOrarioBuono(s, perPdf, garanzia, tipoIntervento).catch(function(e) { console.warn('Fuori orario:', e); return null; });
  if (fuoriOrario && !garanzia) {
    fuori.push({ chiave: 'fuori_orario', testo: fuoriOrario.suChiamata
      ? 'Intervento fuori orario (' + fuoriOrario.nome + '): maggiorazione da fatturare' + (fuoriOrario.conto ? ' (' + euroBuono(fuoriOrario.conto.maggiorazione) + ')' : '') + '.'
      : 'Ora di inizio fuori orario (' + fuoriOrario.nome + '): se l\'intervento era su chiamata fuori orario, la maggiorazione si fattura (riga da spuntare nella bozza).' });
  }

  // F22.9: presidi non trovati o inaccessibili (esito del tecnico fuori dall'audit, js/11): stato di
  // oggi nel registro, finché un controllo nuovo non li rimette a posto. Vanno nel buono del cliente.
  const nonControllati = presidi.filter(function(p) { return typeof presidioNonControllato === 'function' && presidioNonControllato(p.stato); });
  // F22.9: presidi controllati in questo intervento (riga da fatturare di js/179)
  const controllati = presidi.filter(function(p) { return p.data_ultimo_controllo === s.data_intervento && !nonControllati.includes(p); });
  // F22.14 (sql/369): estintori da revisionare con la scelta del cliente (lavori nuovi da fatturare o preventivare)
  const fuoriRevisioni = rigaFuoriRevisioni(s);
  if (fuoriRevisioni) fuori.push(fuoriRevisioni);

  return { contratto: contratto, periodo: periodo, diff: diff, fuori: fuori, ddt: ddt, ddtErrore: rd.errore || null, prezzi: prezzi, tipoIntervento: tipoIntervento, sostituiti: sostituiti || [], garanzia: garanzia, fuoriOrario: fuoriOrario, nonControllati: nonControllati, controllati: controllati };
}

// ── Finestra della scheda: box "Buono di lavoro" ──────────────────────────
const openSchedaPrimaBuono = openScheda;
openScheda = async function(id) {
  const box = ge('ms-buono');
  if (box) { box.style.display = 'none'; box.innerHTML = ''; }
  const r = await openSchedaPrimaBuono.apply(this, arguments);
  try { await caricaBuonoLavoroScheda(id); } catch (e) { console.warn('Buono di lavoro:', e); }
  return r;
};

function titoletto(t) {
  return '<div style="font-size:12px;font-weight:600;color:var(--m);text-transform:uppercase;margin:12px 0 6px">' + t + '</div>';
}

async function caricaBuonoLavoroScheda(id) {
  const box = ge('ms-buono');
  if (!box) return;
  const { data: s, error } = await db.from('schede_lavoro').select('*,ordini_lavoro(tipo,numero)').eq('id', id).maybeSingle();
  if (error || !s || s.impossibilitato) return;
  box.innerHTML = '<div class="load">Caricamento del buono di lavoro...</div>';
  box.style.display = 'block';
  const d = await datiBuonoLavoro(s);
  if (!ge('m-scheda').classList.contains('on')) return;
  const prezziVisibili = canSeePrezzi();
  let html = '<div style="border:0.5px solid var(--bo);border-radius:var(--rs);padding:12px;overflow-wrap:anywhere">' +
    '<div style="font-size:14px;font-weight:700;margin-bottom:4px">🧾 Buono di lavoro</div>';

  // Contratto
  const c = d.contratto;
  if (!c) {
    html += '<div style="font-size:12px;color:var(--m)">Cliente senza contratto di manutenzione.</div>';
  } else {
    const per = (c.data_inizio_contratto ? 'dal ' + fd(c.data_inizio_contratto) : '') + (c.data_fine_contratto ? ' al ' + fd(c.data_fine_contratto) : '');
    const badge = { attivo: '<span class="bx bok">in vigore</span>', scaduto: '<span class="bx berr">scaduto</span>', non_rinnovato: '<span class="bx berr">non rinnovato</span>', non_iniziato: '<span class="bx bwarn">non ancora iniziato</span>' }[d.periodo.stato] || '';
    html += '<div style="font-size:12px">Contratto di manutenzione ' + esc(per.trim() || '(date non indicate)') + ' ' + badge + '</div>';
    if (prezziVisibili && d.prezzi) {
      html += '<div style="font-size:12px;color:var(--m)">Preventivo del contratto: ' + (d.prezzi.preventivo ? esc(testoPreventivoBuono(d.prezzi.preventivo)) : 'non collegato (prezzi dal catalogo)') + '</div>';
    }
  }

  // Differenze presidi
  const df = d.diff;
  if (df.disponibile) {
    html += titoletto('Differenze presidi rispetto al contratto');
    const fonte = df.fonte === 'audit' ? 'audit della prima manutenzione del ' + fd(df.dataAudit) : 'registro presidi attuale del cliente';
    if (df.senzaNumeri) {
      html += '<div style="font-size:12px;color:var(--a)">Il contratto non indica i presidi previsti: differenze non calcolabili. Trovati (' + esc(fonte) + '): ' +
        esc(Object.keys(df.trovati).map(function(t) { return df.trovati[t] + ' ' + nomeTipoPresidio(t).toLowerCase(); }).join(', ') || 'nessuno') + '.</div>';
    } else if (!df.righe.length) {
      html += '<div style="font-size:12px;color:var(--g)">✓ I presidi coincidono con il contratto (' + esc(fonte) + ').</div>';
    } else {
      html += '<div style="font-size:11px;color:var(--m);margin-bottom:4px">Trovati secondo: ' + esc(fonte) + '</div>' +
        df.righe.map(function(x) {
          return '<div style="font-size:12px;display:flex;justify-content:space-between;gap:8px;padding:2px 0;flex-wrap:wrap">' +
            '<span>' + esc(tpl(x.tipo)) + '</span>' +
            '<span style="white-space:nowrap">previsti ' + esc(x.previsti) + ' · trovati <strong>' + esc(x.trovati) + '</strong> ' +
            '<span class="bx ' + (x.delta > 0 ? 'bwarn' : 'berr') + '">' + (x.delta > 0 ? '+' : '') + x.delta + '</span></span></div>';
        }).join('');
    }
    if (df.nonTrovati.length) {
      html += '<div style="font-size:12px;color:var(--r);margin-top:4px">Non trovati sul posto: ' + esc(df.nonTrovati.map(nomePresidioBuono).join('; ')) + '</div>';
    }
  }

  // Presidi sostituiti (sql/53, js/51)
  if (d.sostituiti.length) {
    html += titoletto('Presidi sostituiti nell\'intervento');
    html += '<ul style="margin:0;padding-left:18px;font-size:12px">' +
      d.sostituiti.map(function(x) { return '<li style="margin-bottom:3px">' + esc(testoSostituzione(x)) + '</li>'; }).join('') + '</ul>' +
      '<div style="font-size:11px;color:var(--a);margin-top:3px">Il presidio nuovo va messo nel DDT o in fattura (se non è compreso nel contratto).</div>';
  }

  // F22.14 (sql/369): estintori da revisionare, proposta e scelta del cliente (confronto per chi vede i prezzi)
  html += await htmlRevisioniBuono(s, d, prezziVisibili).catch(function(e) { console.warn('Estintori da revisionare:', e); return ''; });

  // F22.9: presidi non controllati (non trovati o inaccessibili), con il testo del tecnico per il cliente
  if ((d.nonControllati || []).length) {
    html += titoletto('Presidi non controllati (' + d.nonControllati.length + ')');
    html += '<ul class="buono-non-controllati" style="margin:0;padding-left:18px;font-size:12px">' +
      d.nonControllati.map(function(p) { return '<li style="margin-bottom:3px">' + esc(testoPresidioNonControllato(p)) + '</li>'; }).join('') + '</ul>' +
      '<div style="font-size:11px;color:var(--a);margin-top:3px">Non risultano controllati: vanno ricontrollati con un nuovo appuntamento. Nel PDF del buono il cliente legge questo elenco.</div>';
  }

  // F22.3: intervento in garanzia (causale e costo per l'azienda)
  if (d.garanzia) html += await htmlGaranziaBuono(d.garanzia, s, d.ddt, prezziVisibili);

  // F22.8: intervento fuori orario e maggiorazione
  if (d.fuoriOrario) html += htmlFuoriOrarioBuono(d.fuoriOrario, s, prezziVisibili);
  // F22.12 (js/182, sql/367): attesa, secondo tecnico, spesa di accesso, ritorno, ricambi del tecnico
  if (typeof htmlCasiUscitaBuono === 'function') html += await htmlCasiUscitaBuono(s, d, prezziVisibili).catch(function(e) { console.warn('Casi dell\'uscita:', e); return ''; });
  // F22.13 (js/183, sql/368): i quattro tocchi del tecnico, viaggio misurato, presidi per tipo, correzione del capo tecnico
  if (typeof htmlTempiUscitaBuono === 'function') html += await htmlTempiUscitaBuono(s).catch(function(e) { console.warn('Tempi dell\'uscita:', e); return ''; });

  // Lavori fuori contratto
  html += titoletto('Lavori fuori contratto (da preventivare o fatturare a parte)');
  html += d.fuori.length
    ? '<ul style="margin:0;padding-left:18px;font-size:12px">' + d.fuori.map(function(f) { return '<li style="margin-bottom:3px">' + esc(f.testo) + '</li>'; }).join('') + '</ul>'
    : '<div style="font-size:12px;color:var(--g)">✓ Nessun lavoro fuori contratto.</div>';
  // F22.10 (js/180, sql/365): «📨 Manda al venditore» = progetto in bozza per il rappresentante del cliente
  if (typeof htmlRichiestaVenditoreBuono === 'function') html += await htmlRichiestaVenditoreBuono(s, d).catch(function(e) { console.warn('Richiesta al venditore:', e); return ''; });

  // Materiale e prezzi (DDT)
  html += titoletto('Materiale fornito (DDT dell\'intervento)');
  if (d.ddtErrore) {
    html += '<div style="font-size:12px;color:var(--m)">DDT non visibili per il tuo ruolo.</div>';
  } else if (!d.ddt.length) {
    html += '<div style="font-size:12px;color:var(--m)">Nessun DDT collegato all\'intervento.</div>';
  } else {
    html += d.ddt.map(function(dd) {
      return '<div style="background:var(--bg);border-radius:var(--rs);padding:8px;margin-bottom:6px">' +
        '<div style="font-size:12px;font-weight:600;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
          '<span>📦 DDT n. ' + esc(dd.numero || '—') + ' del ' + esc(fd(dd.data_emissione)) + '</span>' +
          (prezziVisibili ? '<span>' + esc(euroBuono(dd.totale)) + ' + IVA</span>' : '') + '</div>' +
        dd.righe.map(function(r) {
          return '<div style="font-size:12px;padding:3px 0;border-top:0.5px solid var(--bo)">' +
            '<div>' + esc(r.descrizione || '—') + ' · ' + esc(String(Number(r.quantita) || 0)) + ' ' + esc(r.um || '') +
            (prezziVisibili ? ' × ' + esc(euroBuono(r.prezzo_unitario)) : '') + '</div>' +
            (prezziVisibili && r._fonte ? '<div>' + htmlFontePrezzo(r._fonte) + '</div>' : '') + '</div>';
        }).join('') +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
          '<button class="btn sm" data-id="' + esc(dd.id) + '" onclick="stampaDDT(this.dataset.id)">🖨️ PDF</button>' +
          ((ROLE === 'segreteria' || ROLE === 'titolare') ? '<button class="btn sm" data-id="' + esc(dd.id) + '" onclick="closeM(\'m-scheda\');modificaDDT(this.dataset.id)">✏️ Modifica DDT</button>' : '') +
        '</div></div>';
    }).join('');
    if (prezziVisibili && d.prezzi && !d.prezzi.preventivo) html += '<div style="font-size:11px;color:var(--m)">Contratto senza preventivo collegato: prezzi dal catalogo.</div>';
  }

  // Fatturazione
  html += titoletto('Fatturazione');
  const testoStato = {
    firmata: 'Firmato dal tecnico: la segreteria lo controlla e lo approva.',
    approvata: 'Approvato: da inviare al cliente o passare a fatturazione.',
    inviata_cliente: 'Inviato al cliente: da passare a fatturazione.',
    da_fatturare: '💜 Da fatturare: buono e DDT sono pronti per il contabile.',
    fatturata: '✅ Fatturato.'
  }[s.stato] || ('Stato: ' + String(s.stato || '—').replace(/_/g, ' '));
  html += '<div style="font-size:12px">' + bs(s.stato) + ' ' + esc(d.garanzia ? 'Intervento in garanzia: il buono si controlla e si approva come gli altri.' : testoStato) + '</div>' +
    (d.garanzia
      ? '<div id="ms-buono-fattura" data-garanzia="1" style="font-size:12px;font-weight:600;color:var(--g);margin-top:3px">🛡️ In garanzia: non si fattura (né il lavoro né il materiale dei DDT).</div>'
      : '<div id="ms-buono-fattura" style="font-size:11px;color:var(--m);margin-top:3px">La fattura si emette fuori dal gestionale finché il modulo Fatture non è pronto.</div>'); // F11.1: con sql/45 js/43 la sostituisce con la bozza
  // F22.9 (js/179): riga da fatturare proposta (presidi ai prezzi, D o quota di giro, visita minima)
  if (!d.garanzia && typeof htmlRigaDaFatturareBuono === 'function') html += await htmlRigaDaFatturareBuono(s, d, prezziVisibili);
  // F16.36 (js/139): diritto di uscita solo come proposta, il buono non cambia
  if (typeof htmlDirittoUscitaBuono === 'function') html += htmlDirittoUscitaBuono(s);

  html += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">' +
    '<button class="btn sm" data-id="' + esc(s.id) + '" onclick="stampaRapportoIntervento(this.dataset.id)">📋 Scarica il buono (PDF)</button>' +
    (RUOLI_CREA_DDT_BUONO.includes(ROLE) && s.odl_id && s.stato !== 'fatturata' ? '<button class="btn sm" data-id="' + esc(s.id) + '" onclick="creaDDTDaBuono(this.dataset.id)">📦 Crea DDT per l\'intervento</button>' : '') +
    '</div></div>';
  box.innerHTML = html;
}

// ── PDF "Rapporto" (js/04): sezioni del buono di lavoro ───────────────────
async function sezioniBuonoLavoroPDF(doc, s, y, M, W) {
  const d = await datiBuonoLavoro(s, true);
  const pagina = function(spazio) { if (y + spazio > 275) { doc.addPage(); y = 20; } };
  const titolo = function(t) {
    pagina(14);
    doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.setTextColor(80, 80, 80);
    doc.text(t, M, y); y += 4;
    doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 30, 30);
  };
  const testo = function(t) {
    const righe = doc.splitTextToSize(t, W - M * 2);
    pagina(righe.length * 4 + 2);
    doc.setFontSize(9);
    doc.text(righe, M, y);
    y += righe.length * 4 + 2;
  };

  const df = d.diff;
  if (df.disponibile) {
    titolo('DIFFERENZE PRESIDI RISPETTO AL CONTRATTO');
    const fonte = df.fonte === 'audit' ? 'audit della prima manutenzione del ' + fd(df.dataAudit) : 'registro presidi del cliente';
    if (df.senzaNumeri) testo('Il contratto non indica i presidi previsti.');
    else if (!df.righe.length) testo('I presidi coincidono con il contratto (' + fonte + ').');
    else {
      doc.autoTable({
        startY: y,
        head: [['Tipo', 'Previsti', 'Trovati', 'Differenza']],
        body: df.righe.map(function(x) { return [nomeTipoPresidio(x.tipo), String(x.previsti), String(x.trovati), (x.delta > 0 ? '+' : '') + x.delta]; }),
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [8, 80, 65], textColor: 255 },
        margin: { left: M, right: M }
      });
      y = doc.lastAutoTable.finalY + 3;
      testo('Trovati secondo: ' + fonte + '.');
    }
    if (df.nonTrovati.length) testo('Non trovati sul posto: ' + df.nonTrovati.map(nomePresidioBuono).join('; ') + '.');
    y += 2;
  }

  // Solo fatti tecnici (niente diciture commerciali: quelle restano nel box
  // del buono, che vede l'ufficio). Lo straordinario ha già il suo riquadro.
  if (d.sostituiti.length) {
    titolo('PRESIDI SOSTITUITI');
    d.sostituiti.forEach(function(x) { testo('- ' + testoSostituzione(x) + '.'); });
    y += 2;
  }

  // F22.9: presidi non trovati o inaccessibili, con il testo del tecnico
  if ((d.nonControllati || []).length) {
    titolo('PRESIDI NON CONTROLLATI (NON TROVATI O INACCESSIBILI)');
    d.nonControllati.forEach(function(p) { testo('- ' + testoPresidioNonControllato(p)); });
    testo('Questi presidi non risultano controllati: vanno ricontrollati con un nuovo appuntamento.');
    y += 2;
  }

  // F22.14 (sql/369): estintori da revisionare, proposta e scelta del cliente (senza prezzi)
  const revPdf = righePdfRevisioni(s);
  if (revPdf.length) {
    titolo('ESTINTORI DA REVISIONARE: REVISIONE O SOSTITUZIONE');
    revPdf.forEach(testo);
    y += 2;
  }

  const tecnici = d.fuori.filter(function(f) { return f.chiave === 'stato'; });
  if (tecnici.length) {
    titolo('PRESIDI DA SOSTITUIRE, RICARICARE O RIPARARE');
    tecnici.forEach(function(f) { testo('- ' + f.elenco + '.'); });
    y += 2;
  }
  return y;
}

// ── Workflow e Documenti: DDT e stato di fatturazione ─────────────────────
// Letture con molti id divise a blocchi (indirizzi delle richieste corti).
async function leggiABlocchi(ids, crea, dimensione) {
  const tutti = [];
  const unici = Array.from(new Set(ids.filter(Boolean)));
  const n = dimensione || 80;
  for (let i = 0; i < unici.length; i += n) {
    const { data, error } = await crea(unici.slice(i, i + n));
    if (error) return { errore: error.message, righe: tutti };
    tutti.push.apply(tutti, data || []);
  }
  return { righe: tutti };
}

const loadWorkflowPrimaBuono = loadWorkflow;
loadWorkflow = async function() {
  const r = await loadWorkflowPrimaBuono.apply(this, arguments);
  try { await decoraWorkflowBuoni(); } catch (e) { console.warn('Buoni nel workflow:', e); }
  return r;
};

async function decoraWorkflowBuoni() {
  const carte = [];
  ['list-f', 'list-a', 'list-i', 'list-d'].forEach(function(lista) {
    document.querySelectorAll('#' + lista + ' > .card').forEach(function(card) {
      const b = card.querySelector('button[onclick^="openScheda("]');
      const m = b && /openScheda\('([^']+)'\)/.exec(b.getAttribute('onclick'));
      if (m) carte.push({ card: card, id: m[1] });
    });
  });
  if (!carte.length) return;
  const ids = carte.map(function(c) { return c.id; });
  const rs = await leggiABlocchi(ids, function(b) {
    return db.from('schede_lavoro').select('id,odl_id,cliente_id,intervento_straordinario_richiesto,ordini_lavoro(tipo)').in('id', b);
  });
  if (rs.errore) return;
  const schede = {};
  rs.righe.forEach(function(s) { schede[s.id] = s; });
  const odlIds = rs.righe.map(function(s) { return s.odl_id; }).filter(Boolean);
  const cliIds = rs.righe.map(function(s) { return s.cliente_id; });
  const [rdOdl, rdSch, rc] = await Promise.all([
    leggiABlocchi(odlIds, function(b) { return db.from('ddt').select('id,numero,odl_id,scheda_lavoro_id').is('eliminato_il', null).in('odl_id', b); }),
    leggiABlocchi(ids, function(b) { return db.from('ddt').select('id,numero,odl_id,scheda_lavoro_id').is('eliminato_il', null).in('scheda_lavoro_id', b); }),
    leggiABlocchi(cliIds, function(b) { return db.from('clienti_periodicita').select('cliente_id').in('cliente_id', b); })
  ]);
  let ddt = null;
  if (!rdOdl.errore && !rdSch.errore) {
    const visti = {};
    ddt = rdOdl.righe.concat(rdSch.righe).filter(function(x) { if (visti[x.id]) return false; visti[x.id] = true; return true; });
  }
  const conContratto = {};
  if (!rc.errore) rc.righe.forEach(function(c) { conContratto[c.cliente_id] = true; });
  const totali = {};
  if (ddt && ddt.length && canSeePrezzi()) {
    const rr = await leggiABlocchi(ddt.map(function(x) { return x.id; }), function(b) {
      return db.from('ddt_righe').select('ddt_id,quantita,prezzo_unitario').in('ddt_id', b);
    });
    rr.righe.forEach(function(r) { totali[r.ddt_id] = (totali[r.ddt_id] || 0) + (Number(r.quantita) || 0) * (Number(r.prezzo_unitario) || 0); });
  }
  carte.forEach(function(c) {
    const s = schede[c.id];
    if (!s) return;
    const parti = [];
    if (ddt) {
      const suoi = ddt.filter(function(x) { return (s.odl_id && x.odl_id === s.odl_id) || x.scheda_lavoro_id === s.id; });
      parti.push(suoi.length
        ? suoi.map(function(x) { return '📦 DDT n. ' + esc(x.numero || '—') + (canSeePrezzi() ? ' (' + esc(euroBuono(totali[x.id] || 0)) + ')' : ''); }).join(' · ')
        : '<span style="color:var(--m)">📦 Nessun DDT</span>');
    }
    const avvisi = [];
    if (!rc.errore && !conContratto[s.cliente_id]) avvisi.push('cliente senza contratto');
    const tipo = s.ordini_lavoro && s.ordini_lavoro.tipo;
    if (tipo && tipo !== 'ordinario_programmato') avvisi.push(tl(tipo).toLowerCase());
    if (s.intervento_straordinario_richiesto) avvisi.push('straordinario da preventivare');
    if (avvisi.length) parti.push('<span style="color:var(--a)">⚠️ Fuori contratto: ' + esc(avvisi.join(', ')) + '</span>');
    if (!parti.length) return;
    const vecchio = c.card.querySelector('.buono-riepilogo');
    if (vecchio) vecchio.remove();
    const div = document.createElement('div');
    div.className = 'buono-riepilogo';
    div.style.cssText = 'font-size:12px;margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;overflow-wrap:anywhere';
    div.innerHTML = parti.join('<span style="color:var(--bo)">|</span>');
    const azioni = c.card.querySelector('button[onclick^="openScheda("]').parentElement;
    c.card.insertBefore(div, azioni);
  });
}

const loadDocsPrimaBuono = loadDocs;
loadDocs = async function() {
  const r = await loadDocsPrimaBuono.apply(this, arguments);
  try { await decoraDDTFatturazione(); } catch (e) { console.warn('DDT da fatturare:', e); }
  return r;
};

// Accanto alla causale del DDT: lo stato del buono di lavoro collegato.
async function decoraDDTFatturazione() {
  const righe = Array.prototype.slice.call(document.querySelectorAll('#dtbody tr[data-ddt-id]'));
  const odl = righe.map(function(tr) { return tr.dataset.ddtOdl; }).filter(Boolean);
  const sch = righe.map(function(tr) { return tr.dataset.ddtScheda; }).filter(Boolean);
  if (!odl.length && !sch.length) return;
  const base = function() {
    return db.from('schede_lavoro').select('id,odl_id,stato,impossibilitato').is('eliminato_il', null).not('impossibilitato', 'is', true);
  };
  const [rOdl, rSch] = await Promise.all([
    leggiABlocchi(odl, function(b) { return base().in('odl_id', b); }, 100),
    leggiABlocchi(sch, function(b) { return base().in('id', b); }, 100)
  ]);
  if (rOdl.errore || rSch.errore) return;
  const data = rOdl.righe.concat(rSch.righe);
  righe.forEach(function(tr) {
    const s = (data || []).find(function(x) { return (tr.dataset.ddtScheda && x.id === tr.dataset.ddtScheda) || (tr.dataset.ddtOdl && x.odl_id === tr.dataset.ddtOdl); });
    const td = tr.children[3];
    if (!s || !td || td.querySelector('.ddt-fatturazione')) return;
    const span = document.createElement('div');
    span.className = 'ddt-fatturazione';
    span.style.marginTop = '3px';
    span.innerHTML = '<span style="font-size:11px;color:var(--m)">Buono: </span>' + bs(s.stato);
    td.appendChild(span);
  });
}

// ── Ripartenza del ciclo: controlli scaduti da ripianificare ──────────────
async function leggiTuttoBuono(query, max) {
  const tutti = [];
  for (let da = 0; da < (max || 5000); da += 1000) {
    const { data, error } = await query().range(da, da + 999);
    if (error) return { errore: error.message, righe: tutti };
    tutti.push.apply(tutti, data || []);
    if (!data || data.length < 1000) break;
  }
  return { righe: tutti };
}

// Clienti da ripianificare: controlli del piano dei mesi passati mai
// schedulati (e non fatti dopo), presidi scaduti o in scadenza entro
// GIORNI_PREAVVISO_CONTROLLI giorni; esclusi i clienti con una
// manutenzione ordinaria già aperta (da pianificare o pianificata) e,
// per i soli presidi, quelli già nel piano del mese corrente.
async function controlliDaRipianificare() {
  const oggi = dataLocaleISO(new Date());
  const mese = meseCorrenteISO();
  const meseMinimo = meseMinimoArretrati();
  const limite = typeof aggiungiGiorniISO === 'function' ? aggiungiGiorniISO(oggi, GIORNI_PREAVVISO_CONTROLLI) : oggi;
  const [rArr, rPres, rAperti, rMese] = await Promise.all([
    leggiTuttoBuono(function() {
      return db.from('cicli_pianificati').select('cliente_id,tipo_presidio,data_prevista,mese_anno,clienti(ragione_sociale,eliminato_il)')
        .eq('stato', 'pianificato').is('odl_id', null).lt('mese_anno', mese).gte('mese_anno', meseMinimo).order('data_prevista');
    }),
    leggiTuttoBuono(function() {
      return db.from('impianti').select('cliente_id,tipo,data_prossimo_controllo,clienti(ragione_sociale,eliminato_il)')
        .is('eliminato_il', null).not('data_prossimo_controllo', 'is', null).lte('data_prossimo_controllo', limite).order('data_prossimo_controllo');
    }, 10000),
    leggiTuttoBuono(function() {
      return db.from('ordini_lavoro').select('cliente_id').is('eliminato_il', null)
        .eq('tipo', 'ordinario_programmato').in('stato', ['da_pianificare', 'pianificato']).order('id');
    }),
    leggiTuttoBuono(function() {
      return db.from('cicli_pianificati').select('cliente_id').eq('stato', 'pianificato').is('odl_id', null).eq('mese_anno', mese).order('id');
    })
  ]);
  if (rArr.errore && rPres.errore) return { errore: rArr.errore };
  const aperti = {}, nelMese = {};
  (rAperti.righe || []).forEach(function(o) { aperti[o.cliente_id] = true; });
  (rMese.righe || []).forEach(function(c) { nelMese[c.cliente_id] = true; });
  const clienti = {};
  const prendi = function(id, cli) {
    if (!clienti[id]) clienti[id] = { cliente_id: id, ragione_sociale: (cli && cli.ragione_sociale) || 'Cliente', arretrati: [], scaduti: 0, primaScaduta: null, inScadenza: 0, primaInScadenza: null, tipi: {} };
    return clienti[id];
  };
  (rArr.righe || []).forEach(function(c) {
    if (aperti[c.cliente_id] || (c.clienti && c.clienti.eliminato_il)) return;
    prendi(c.cliente_id, c.clienti).arretrati.push(c);
  });
  // Controlli arretrati già fatti dopo (intervento completato non collegato al piano): non contano.
  const conArretrati = Object.keys(clienti);
  if (conArretrati.length) {
    const minimo = Object.keys(clienti).reduce(function(m, id) {
      return clienti[id].arretrati.reduce(function(mm, c) { return c.mese_anno < mm ? c.mese_anno : mm; }, m);
    }, mese);
    const rFatti = await leggiABlocchi(conArretrati, function(blocco) {
      return db.from('ordini_lavoro').select('cliente_id,data_pianificata').is('eliminato_il', null)
        .eq('tipo', 'ordinario_programmato').eq('stato', 'completato').in('cliente_id', blocco)
        .gte('data_pianificata', minimo + '-01');
    }, 20);
    const ultimo = {};
    (rFatti.righe || []).forEach(function(o) { if (!ultimo[o.cliente_id] || o.data_pianificata > ultimo[o.cliente_id]) ultimo[o.cliente_id] = o.data_pianificata; });
    conArretrati.forEach(function(id) {
      const u = ultimo[id];
      if (u) clienti[id].arretrati = clienti[id].arretrati.filter(function(c) { return meseDiData(u) < c.mese_anno; });
    });
  }
  (rPres.righe || []).forEach(function(p) {
    if (aperti[p.cliente_id] || nelMese[p.cliente_id] || (p.clienti && p.clienti.eliminato_il)) return;
    const g = prendi(p.cliente_id, p.clienti);
    g.tipi[p.tipo] = true;
    if (p.data_prossimo_controllo < oggi) {
      g.scaduti++;
      if (!g.primaScaduta) g.primaScaduta = p.data_prossimo_controllo;
    } else {
      g.inScadenza++;
      if (!g.primaInScadenza) g.primaInScadenza = p.data_prossimo_controllo;
    }
  });
  const lista = Object.keys(clienti).map(function(id) { return clienti[id]; })
    .filter(function(g) { return g.arretrati.length || g.scaduti || g.inScadenza; })
    .map(function(g) {
      g.urgenza = [g.arretrati.length ? g.arretrati[0].data_prevista : null, g.primaScaduta, g.primaInScadenza].filter(Boolean).sort()[0] || oggi;
      return g;
    })
    .sort(function(a, b) { return a.urgenza < b.urgenza ? -1 : a.urgenza > b.urgenza ? 1 : a.ragione_sociale.localeCompare(b.ragione_sociale); });
  return { lista: lista, oggi: oggi, mese: mese };
}

function htmlMotiviRipartenza(g) {
  const righe = [];
  if (g.arretrati.length) {
    const perMese = {};
    g.arretrati.forEach(function(c) { (perMese[c.mese_anno] = perMese[c.mese_anno] || {})[c.tipo_presidio] = true; });
    righe.push('<div style="font-size:12px;color:var(--r)">⏰ Controlli del piano non fatti: ' + esc(Object.keys(perMese).sort().map(function(m) {
      return nomeMese(m) + ' (' + Object.keys(perMese[m]).map(function(t) { return nomeTipoPresidio(t).toLowerCase(); }).join(', ') + ')';
    }).join('; ')) + '</div>');
  }
  if (g.scaduti) righe.push('<div style="font-size:12px;color:var(--r)">🧯 ' + g.scaduti + (g.scaduti === 1 ? ' presidio scaduto' : ' presidi scaduti') + ' (dal ' + esc(fd(g.primaScaduta)) + ')</div>');
  if (g.inScadenza) righe.push('<div style="font-size:12px;color:var(--a)">🧯 ' + g.inScadenza + (g.inScadenza === 1 ? ' presidio in scadenza' : ' presidi in scadenza') + ' (dal ' + esc(fd(g.primaInScadenza)) + ')</div>');
  const tipi = Object.keys(g.tipi);
  if (tipi.length) righe.push('<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px">' + tipi.map(function(t) { return '<span style="background:var(--bl);color:var(--b);padding:2px 8px;border-radius:10px;font-size:11px">' + esc(tpl(t)) + '</span>'; }).join('') + '</div>');
  return righe.join('');
}

// Dashboard del capo tecnico (Responsabile Service).
async function caricaControlliDaRipianificareDashboard() {
  const box = ge('ct-ripartenza');
  if (!box) return;
  if (!RUOLI_RIPARTENZA.includes(ROLE)) { box.innerHTML = ''; return; }
  const ris = await controlliDaRipianificare();
  if (ris.errore) { console.warn('Controlli da ripianificare:', ris.errore); box.innerHTML = ''; return; }
  const lista = ris.lista;
  const MAX = 25;
  let corpo;
  if (!lista.length) {
    corpo = '<div class="ct-empty">✅ Nessun controllo scaduto da ripianificare</div>';
  } else {
    corpo = '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Clienti con controlli del piano mai schedulati o presidi scaduti o in scadenza entro ' + GIORNI_PREAVVISO_CONTROLLI + ' giorni, senza una manutenzione ordinaria aperta. Schedulando, i controlli del piano si collegano all\'intervento e la segreteria fissa l\'appuntamento con il cliente.</div>' +
      listaCorta(lista.slice(0, MAX).map(function(g) {
        return '<div style="padding:10px 0;border-bottom:0.5px solid var(--bo);overflow-wrap:anywhere">' +
          '<div style="font-size:13px;font-weight:600">' + esc(g.ragione_sociale) + '</div>' +
          htmlMotiviRipartenza(g) +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">' +
            '<button class="btn sm p" data-cli="' + esc(g.cliente_id) + '" onclick="schedulaRipartenzaDashboard(this.dataset.cli)">+ Schedula intervento</button>' +
            '<button class="btn sm" data-cli="' + esc(g.cliente_id) + '" onclick="apriContrattoCliente(this.dataset.cli)">Apri cliente</button>' +
          '</div></div>';
      }), 5) +
      (lista.length > MAX ? '<div style="font-size:12px;color:var(--m);margin-top:8px">e altri ' + (lista.length - MAX) + ' clienti: li trovi nel Piano mensile.</div>' : '');
  }
  box.innerHTML = '<div class="ct-section-title">🔁 Controlli scaduti: da ripianificare' + (lista.length ? ' (' + lista.length + ')' : '') + '</div>' +
    '<div class="ct-pane">' + corpo + '</div>';
}

async function schedulaRipartenzaDashboard(cliId) {
  await creaOdlDaCiclo(cliId, meseCorrenteISO());
  // Dalla ripartenza si collegano anche gli arretrati (regole di collegaCicliAlIntervento).
  collegaCicliDopoSalvataggio = { cli: cliId, soloMese: null };
  const n = ge('mo6');
  if (n) n.value = 'Controlli periodici scaduti — ripartenza del ciclo';
}

// Primo mese dei controlli arretrati che contano: 12 mesi prima del mese corrente.
function meseMinimoArretrati() {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 12);
  return dataLocaleISO(d).slice(0, 7);
}

// Collega all'intervento appena creato i controlli del piano ancora da
// schedulare del cliente, con le stesse regole del box "da ripianificare":
// - solo dal mese minimo (12 mesi fa) al mese dell'intervento;
// - solo i mesi DOPO l'ultima manutenzione programmata completata (quelli
//   prima sono già stati fatti, anche se non collegati al piano).
// Con soloMese collega solo quel mese (come schedulaOdl di js/08).
async function collegaCicliAlIntervento(cliId, odlId, meseMax, soloMese) {
  if (!cliId || !odlId || (!meseMax && !soloMese)) return 0;
  let q = db.from('cicli_pianificati').update({ odl_id: odlId })
    .eq('cliente_id', cliId).eq('stato', 'pianificato').is('odl_id', null);
  if (soloMese) {
    q = q.eq('mese_anno', soloMese);
  } else {
    let da = meseMinimoArretrati();
    const rf = await db.from('ordini_lavoro').select('data_pianificata').eq('cliente_id', cliId).is('eliminato_il', null)
      .eq('tipo', 'ordinario_programmato').eq('stato', 'completato').neq('id', odlId)
      .not('data_pianificata', 'is', null).order('data_pianificata', { ascending: false }).limit(1);
    if (rf.error) { console.warn('Collegamento controlli del piano:', rf.error.message); return 0; }
    const ultima = (rf.data || [])[0];
    let dopo = null;
    if (ultima && meseDiData(ultima.data_pianificata) >= da) dopo = meseDiData(ultima.data_pianificata);
    q = dopo ? q.gt('mese_anno', dopo) : q.gte('mese_anno', da);
    q = q.lte('mese_anno', meseMax);
  }
  const { data, error } = await q.select('id');
  if (error) { console.warn('Collegamento controlli del piano:', error.message); return 0; }
  return (data || []).length;
}

async function idManutenzioniAperte(cliId) {
  const { data } = await db.from('ordini_lavoro').select('id').eq('cliente_id', cliId).is('eliminato_il', null)
    .eq('tipo', 'ordinario_programmato').in('stato', ['da_pianificare', 'pianificato']);
  return (data || []).map(function(o) { return o.id; });
}

const creaOdlDaCicloPrimaBuono = creaOdlDaCiclo;
creaOdlDaCiclo = async function(cliId, meseAnno) {
  const r = await creaOdlDaCicloPrimaBuono.apply(this, arguments);
  // "Interventi periodici del mese": solo i controlli di quel mese, come schedulaOdl (js/08).
  collegaCicliDopoSalvataggio = cliId && meseAnno ? { cli: cliId, soloMese: meseAnno } : null;
  return r;
};

// Aprendo la finestra intervento (openM di js/01).
function dimenticaCicliDaCollegare() {
  collegaCicliDopoSalvataggio = null; // creaOdlDaCiclo lo rimette dopo l'apertura
}

const saveOdlPrimaBuono = saveOdl;
saveOdl = async function() {
  const p = collegaCicliDopoSalvataggio;
  const editId = (ge('mcli-odl-id') || {}).value;
  if (!p || editId || v('mo1') !== p.cli || v('mo2') !== 'ordinario_programmato' || !v('mo3')) {
    return saveOdlPrimaBuono.apply(this, arguments);
  }
  const meseMax = meseDiData(v('mo3'));
  const prima = await idManutenzioniAperte(p.cli);
  const r = await saveOdlPrimaBuono.apply(this, arguments);
  if (ge('m-odl') && ge('m-odl').classList.contains('on')) return r; // non salvato
  collegaCicliDopoSalvataggio = null;
  const nuovo = (await idManutenzioniAperte(p.cli)).find(function(id) { return prima.indexOf(id) === -1; });
  if (nuovo) {
    const n = await collegaCicliAlIntervento(p.cli, nuovo, meseMax, p.soloMese || null);
    if (n) toast('Collegati all\'intervento ' + n + (n === 1 ? ' controllo' : ' controlli') + ' del piano', 'ok');
    if (ROLE === 'capo_tecnico' && ge('pg-dashboard') && ge('pg-dashboard').classList.contains('on')) {
      try { await loadDashCapoTecnico('ct-cicli-mese'); await caricaControlliDaRipianificareDashboard(); } catch (e) { console.warn(e); }
    }
  }
  return r;
};

// Piano mensile: in testa al mese corrente i controlli da ripianificare.
const loadPianificazioneMensilePrimaBuono = loadPianificazioneMensile;
loadPianificazioneMensile = async function(anno, mese) {
  const r = await loadPianificazioneMensilePrimaBuono.apply(this, arguments);
  try { await mostraRipartenzaPianoMensile(anno, mese); } catch (e) { console.warn('Ripartenza nel Piano mensile:', e); }
  try { await mostraControlliVecchiPianoMensile(anno, mese); } catch (e) { console.warn('Controlli vecchi nel Piano mensile:', e); }
  return r;
};

// ── Controlli del piano più vecchi di 12 mesi: "saltato" ────────────────
// Decisione di Toli del 02/11 (risposta 14): i controlli del piano rimasti
// indietro di più di 12 mesi (mai schedulati, nessun intervento) si segnano
// "saltato" (stato già previsto da cicli_pianificati_stato_check; nessun
// SQL). Non entrano più nel box della ripartenza (che guarda solo gli
// ultimi 12 mesi) né restano "da schedulare" nel Piano mensile.
// Lo fanno titolare e capo tecnico con un bottone e conferma (policy
// cicli_pianificati_gestione: anche la segreteria potrebbe, ma il Piano
// mensile è di titolare e capo tecnico).
function queryControlliVecchi(q) {
  return q.eq('stato', 'pianificato').is('odl_id', null).lt('mese_anno', meseMinimoArretrati());
}

async function mostraControlliVecchiPianoMensile(anno, mese) {
  const el = ge('piano-mensile-content');
  if (!el || !RUOLI_RIPARTENZA.includes(ROLE)) return;
  if (anno + '-' + String(mese).padStart(2, '0') !== meseCorrenteISO()) return;
  const vecchio = ge('piano-controlli-vecchi');
  if (vecchio) vecchio.remove();
  const { count, error } = await queryControlliVecchi(db.from('cicli_pianificati').select('id', { count: 'exact', head: true }));
  if (error || !count) return;
  const div = document.createElement('div');
  div.id = 'piano-controlli-vecchi';
  div.className = 'al2 w';
  div.style.marginBottom = '12px';
  div.innerHTML = '🗂️ <b>' + count + (count === 1 ? ' controllo del piano più vecchio' : ' controlli del piano più vecchi') +
    ' di 12 mesi</b> (prima di ' + esc(nomeMese(meseMinimoArretrati())) + ') non sono mai stati schedulati. ' +
    'Vanno segnati come saltati: non si recuperano più. ' +
    '<button class="btn sm" style="margin-left:6px" onclick="segnaControlliVecchiSaltati(' + count + ')">Segna come saltati</button>';
  el.insertBefore(div, el.firstChild);
}

async function segnaControlliVecchiSaltati(quanti) {
  if (!RUOLI_RIPARTENZA.includes(ROLE)) return;
  if (!confirm('Segnare come "saltato" ' + quanti + (quanti === 1 ? ' controllo del piano' : ' controlli del piano') +
      ' più vecchi di 12 mesi e mai schedulati?\nNon compariranno più tra quelli da schedulare.')) return;
  const { data, error } = await queryControlliVecchi(db.from('cicli_pianificati').update({ stato: 'saltato' })).select('id');
  if (error) { toast('Errore: ' + error.message, 'err'); return; }
  const n = (data || []).length;
  toast(n ? 'Segnati come saltati ' + n + (n === 1 ? ' controllo' : ' controlli') : 'Nessun controllo aggiornato: verifica i permessi', n ? 'ok' : 'err');
  const oggi = new Date();
  await loadPianificazioneMensile(oggi.getFullYear(), oggi.getMonth() + 1);
}

async function mostraRipartenzaPianoMensile(anno, mese) {
  const el = ge('piano-mensile-content');
  if (!el || !RUOLI_RIPARTENZA.includes(ROLE)) return;
  const meseStr = anno + '-' + String(mese).padStart(2, '0');
  if (meseStr !== meseCorrenteISO()) return;
  const ris = await controlliDaRipianificare();
  if (ris.errore || !ris.lista.length) return;
  const vecchio = ge('piano-ripartenza');
  if (vecchio) vecchio.remove();
  const tecOpt = '<option value="">— Nessun tecnico —</option>' + (_pianoTecnici || []).map(function(t) {
    return '<option value="' + esc(t.id) + '">' + esc(t.nome) + ' ' + esc(t.cognome) + '</option>';
  }).join('');
  const html = '<div style="font-size:12px;font-weight:700;text-transform:uppercase;color:var(--r);margin-bottom:6px">🔁 Controlli scaduti da ripianificare (' + ris.lista.length + ' clienti)</div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:12px">Controlli del piano dei mesi passati mai schedulati, presidi scaduti o in scadenza entro ' + GIORNI_PREAVVISO_CONTROLLI + ' giorni. Schedulando, i controlli del piano del cliente fino al mese dell\'intervento si collegano all\'intervento.</div>' +
    ris.lista.map(function(g) {
      const id = esc(g.cliente_id);
      return '<div class="card" style="margin-bottom:10px;border-left:3px solid var(--r);overflow-wrap:anywhere">' +
        '<div style="font-size:14px;font-weight:600;margin-bottom:4px">' + esc(g.ragione_sociale) + '</div>' +
        htmlMotiviRipartenza(g) +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;align-items:end;margin-top:10px">' +
          '<div><label style="font-size:11px;color:var(--m)" for="rip-d-' + id + '">Data</label>' +
            '<input type="date" id="rip-d-' + id + '" value="' + esc(ris.oggi) + '" style="width:100%;font-size:13px"></div>' +
          '<div><label style="font-size:11px;color:var(--m)" for="rip-t-' + id + '">Tecnico</label>' +
            '<select id="rip-t-' + id + '" style="width:100%;font-size:13px">' + tecOpt + '</select></div>' +
          '<button class="btn p" style="white-space:nowrap" data-cli="' + id + '" onclick="schedulaRipartenzaPiano(this.dataset.cli)">✅ Schedula</button>' +
        '</div></div>';
    }).join('') + '<div style="height:10px"></div>';
  const div = document.createElement('div');
  div.id = 'piano-ripartenza';
  div.innerHTML = html;
  el.insertBefore(div, el.firstChild);
}

async function schedulaRipartenzaPiano(cliId) {
  const data = v('rip-d-' + cliId);
  const tecId = v('rip-t-' + cliId);
  if (!data) { toast('Inserisci la data intervento', 'err'); return; }
  const r = await db.from('ordini_lavoro').insert({
    cliente_id: cliId,
    tipo: 'ordinario_programmato',
    data_pianificata: data,
    tecnico_id: tecId || null,
    stato: 'pianificato',
    note_per_tecnico: 'Controlli periodici scaduti — ripartenza del ciclo'
  }).select('id').single();
  if (r.error) { toast('Errore: ' + r.error.message, 'err'); return; }
  const n = await collegaCicliAlIntervento(cliId, r.data.id, meseDiData(data));
  toast('✅ Intervento schedulato' + (tecId ? ' e assegnato al tecnico' : '') + (n ? ' · collegati ' + n + (n === 1 ? ' controllo' : ' controlli') + ' del piano' : ''), 'ok');
  const oggi = new Date();
  await loadPianificazioneMensile(oggi.getFullYear(), oggi.getMonth() + 1);
}

// =====================================================================
// F22.3 — RECLAMI E GARANZIE DOPO LA CHIUSURA (con sql/359, dopo sql/358).
// Dal reclamo (finestra «Gestione richiesta» di js/05) titolare, segreteria
// e capo tecnico creano un INTERVENTO IN GARANZIA: ordine di lavoro di tipo
// 'garanzia' con la commessa e la sede del reclamo, la causale (perché è in
// garanzia) e una nota; RPC crea_intervento_garanzia, che collega il reclamo
// e lo mette in lavorazione. Poi l'intervento segue la strada di tutti
// (appuntamento della segreteria, tecnico, scheda, DDT), ma:
// - buono di lavoro: fuori dalla regola "fuori contratto" (datiBuonoLavoro)
//   e riquadro «🛡️ Intervento in garanzia» con causale e COSTO PER
//   L'AZIENDA (ore della scheda × tariffa oraria di Impostazioni + materiale
//   dei DDT, solo per chi vede i prezzi);
// - fatture (js/43): niente bozza, niente "Crea bozza fattura"; il database
//   rifiuta comunque la fattura (trigger di sql/359);
// - commessa: elenco degli interventi in garanzia nel riquadro dei reclami.
// Senza sql/359 nessun riquadro e nessuna richiesta in più: tutto come prima.
// =====================================================================
const GARANZIE = { attivo: null };
const RUOLI_GARANZIA = ['titolare', 'segreteria', 'capo_tecnico'];
const CAUSALI_GARANZIA = {
  difetto_materiale: 'Difetto del materiale fornito',
  difetto_installazione: 'Errore di installazione o di posa',
  lavoro_incompleto: 'Lavoro non completato o da sistemare',
  cortesia: 'Cortesia verso il cliente (non dovuta)',
  altro: 'Altro (scrivi il motivo)'
};

// sql/359 eseguito? (garanzie_attivo; senza, niente garanzie)
async function verificaGaranzieDisponibili() {
  if (GARANZIE.attivo !== null) return GARANZIE.attivo;
  try {
    const r = await db.rpc('garanzie_attivo');
    if (!r.error) GARANZIE.attivo = r.data === true;
    else if (r.error.code === 'PGRST202' || r.error.code === '42883' || /garanzie_attivo/.test(r.error.message || '')) GARANZIE.attivo = false;
    else return false;
  } catch (e) { return false; }
  return GARANZIE.attivo;
}

function puoGestireGaranzie() {
  return RUOLI_GARANZIA.includes(ROLE);
}

function testoCausaleGaranzia(c) {
  return CAUSALI_GARANZIA[c] ? CAUSALI_GARANZIA[c].replace(/ \(scrivi il motivo\)$/, '') : (c || '—');
}

// Causale, nota, commessa e reclamo di un intervento in garanzia
async function datiGaranziaIntervento(odlId) {
  const vuoto = { causale: null, nota: null, commessa: null, reclamo: null };
  if (!odlId) return vuoto;
  const r = await db.from('ordini_lavoro').select('garanzia_causale,garanzia_nota,commessa_id,reclamo_id').eq('id', odlId).maybeSingle();
  if (r.error || !r.data) return vuoto;
  const [rc, rt] = await Promise.all([
    r.data.commessa_id ? db.from('commesse').select('codice,titolo,stato').eq('id', r.data.commessa_id).maybeSingle() : Promise.resolve({ data: null }),
    r.data.reclamo_id ? db.from('ticket_clienti').select('titolo').eq('id', r.data.reclamo_id).maybeSingle() : Promise.resolve({ data: null })
  ]);
  return { causale: r.data.garanzia_causale, nota: r.data.garanzia_nota, commessa: (rc && rc.data) || null,
    commessaId: r.data.commessa_id, reclamo: (rt && rt.data) || null };
}

// Riquadro nel buono di lavoro (m-scheda)
async function htmlGaranziaBuono(g, s, ddt, prezziVisibili) {
  let html = titoletto('🛡️ Intervento in garanzia (senza fattura)');
  html += '<div style="font-size:12px;line-height:1.6">Causale: <b>' + esc(testoCausaleGaranzia(g.causale)) + '</b>' +
    (g.nota ? ' · ' + esc(g.nota) : '') +
    (g.commessa ? '<br>📁 Commessa ' + esc([g.commessa.codice, g.commessa.titolo].filter(Boolean).join(' · ')) +
      (g.commessa.stato === 'chiusa' ? ' (chiusa)' : '') : '') +
    (g.reclamo ? '<br>⚠️ Reclamo: ' + esc(g.reclamo.titolo || '') : '') + '</div>';
  if (prezziVisibili) {
    const ore = Number(s.ore_lavorate) || 0;
    const tariffa = typeof leggiTariffaOraria === 'function' ? await leggiTariffaOraria() : null;
    const materiale = (ddt || []).reduce(function(t, x) { return t + (Number(x.totale) || 0); }, 0);
    const manodopera = tariffa ? ore * tariffa : 0;
    html += '<div style="font-size:12px;margin-top:4px">💶 Costo per l\'azienda: <b>' + esc(euroBuono(manodopera + materiale)) + '</b> + IVA ' +
      '<span style="color:var(--m)">(manodopera ' + esc(String(ore)) + ' h' + (tariffa ? ' × ' + esc(euroBuono(tariffa)) : ': tariffa oraria non impostata in Impostazioni') +
      ' · materiale dei DDT ' + esc(euroBuono(materiale)) + ')</span></div>';
  }
  return html;
}

// ── Finestra «Gestione richiesta» (js/05): riquadro della garanzia ──────
async function htmlGaranziaReclamo(t) {
  if (!t || t.tipo !== 'reclamo' || !puoGestireGaranzie() || !(await verificaGaranzieDisponibili())) return '';
  const [rg, rc] = await Promise.all([
    db.from('ordini_lavoro').select('id,numero,data_pianificata,stato,garanzia_causale')
      .eq('reclamo_id', t.id).eq('tipo', 'garanzia').is('eliminato_il', null).order('creato_il', { ascending: false }),
    t.commessa_id ? db.from('commesse').select('codice,stato').eq('id', t.commessa_id).maybeSingle() : Promise.resolve({ data: null })
  ]);
  const interventi = rg.data || [];
  const aperto = interventi.find(function(o) { return !['completato', 'annullato'].includes(o.stato || ''); });
  let html = '<div style="background:var(--bg);border-radius:var(--rs);padding:14px;margin-top:14px;border-left:3px solid var(--g)">' +
    '<div style="font-size:13px;font-weight:600;margin-bottom:8px;color:var(--g)">🛡️ Intervento in garanzia (senza fattura)</div>';
  if (interventi.length) {
    html += interventi.map(function(o) {
      return '<div style="font-size:12px;padding:3px 0">Intervento n. ' + esc(o.numero ?? '—') + (o.data_pianificata ? ' del ' + esc(fd(o.data_pianificata)) : '') +
        ' ' + bs(o.stato) + ' · ' + esc(testoCausaleGaranzia(o.garanzia_causale)) + '</div>';
    }).join('');
  }
  if (aperto || t.stato === 'chiuso') return html + '</div>';
  const c = rc.data;
  if (c && c.stato === 'chiusa') {
    html += '<div class="al2 ok" style="margin-bottom:8px">Commessa ' + esc(c.codice || '') + ' chiusa: il lavoro da rifare è in garanzia, senza fattura.</div>';
  } else if (c) {
    html += '<div class="al2 w" style="margin-bottom:8px">La commessa ' + esc(c.codice || '') + ' non è ancora chiusa: di solito il lavoro si completa dentro la commessa. Puoi creare lo stesso l\'intervento in garanzia.</div>';
  } else {
    html += '<div class="al2 w" style="margin-bottom:8px">Il reclamo non ha una commessa collegata: l\'intervento in garanzia resterà collegato solo al reclamo e al cliente.</div>';
  }
  const tecnici = (typeof UTENTI !== 'undefined' ? UTENTI : []).filter(function(u) { return ['tecnico', 'capo_tecnico'].includes(u.ruolo) && u.attivo !== false; });
  html += '<div class="fr">' +
      '<div class="f" style="margin:0"><label for="gar-data" style="font-size:11px">Data intervento</label><input type="date" id="gar-data"></div>' +
      '<div class="f" style="margin:0"><label for="gar-tec" style="font-size:11px">Tecnico</label><select id="gar-tec" style="width:100%"><option value="">— Seleziona —</option>' +
        tecnici.map(function(u) { return '<option value="' + esc(u.id) + '">' + esc(u.nome) + ' ' + esc(u.cognome) + '</option>'; }).join('') + '</select></div>' +
    '</div>' +
    '<div class="f" style="margin:8px 0 0"><label for="gar-causale" style="font-size:11px">Perché è in garanzia</label><select id="gar-causale"><option value="">— Scegli la causale —</option>' +
      Object.keys(CAUSALI_GARANZIA).map(function(k) { return '<option value="' + k + '">' + esc(CAUSALI_GARANZIA[k]) + '</option>'; }).join('') + '</select></div>' +
    '<div class="f" style="margin:8px 0 0"><label for="gar-nota" style="font-size:11px">Nota per il tecnico</label><input type="text" id="gar-nota" maxlength="1000" placeholder="es. Chiudiporta della porta REI montato male"></div>' +
    '<button class="btn p" style="margin-top:8px;width:100%" data-id="' + esc(t.id) + '" onclick="creaInterventoGaranzia(this)">🛡️ Crea intervento in garanzia</button>' +
    '<div style="font-size:11px;color:var(--m);margin-top:6px">Il costo (ore e materiale) resta a carico dell\'azienda: si vede nel buono di lavoro con la causale.</div>';
  return html + '</div>';
}

async function creaInterventoGaranzia(btn) {
  if (btn.disabled) return;
  const id = btn.dataset.id;
  const data = v('gar-data'), causale = v('gar-causale'), nota = (v('gar-nota') || '').trim();
  if (!data) { toast('Scegli la data dell\'intervento', 'err'); return; }
  if (!causale) { toast('Scegli perché l\'intervento è in garanzia', 'err'); return; }
  if (causale === 'altro' && nota.length < 3) { toast('Con «Altro» scrivi il motivo nella nota', 'err'); ge('gar-nota').focus(); return; }
  btn.disabled = true;
  const r = await db.rpc('crea_intervento_garanzia', { p_reclamo_id: id, p_data: data, p_tecnico_id: v('gar-tec') || null, p_causale: causale, p_nota: nota || null });
  if (r.error) { btn.disabled = false; toast('Errore: ' + r.error.message, 'err'); return; }
  toast('✅ Intervento in garanzia creato: segue la strada degli altri, senza fattura', 'ok');
  closeM('m-ticket');
  if (typeof dopoModificaReclamo === 'function') dopoModificaReclamo();
  if (typeof loadDash === 'function') loadDash();
  if (ge('pg-interventi') && ge('pg-interventi').classList.contains('on')) loadOdl();
  await apriTicket(id);
}

// ── Scheda della commessa: interventi in garanzia nel riquadro dei reclami ─
if (typeof caricaReclamiCommessa === 'function') {
  const caricaReclamiCommessaPrimaGaranzie = caricaReclamiCommessa;
  caricaReclamiCommessa = async function(commessa) {
    const r = await caricaReclamiCommessaPrimaGaranzie.apply(this, arguments);
    try { await mostraGaranzieCommessa(commessa); } catch (e) { console.warn('Garanzie della commessa:', e); }
    return r;
  };
}

async function mostraGaranzieCommessa(commessa) {
  const box = ge('cmd-reclami');
  if (!box || !commessa || !commessa.id || !(await verificaGaranzieDisponibili())) return;
  const r = await db.from('ordini_lavoro').select('id,numero,data_pianificata,stato,garanzia_causale')
    .eq('commessa_id', commessa.id).eq('tipo', 'garanzia').is('eliminato_il', null).order('creato_il', { ascending: false }).limit(20);
  const lista = r.data || [];
  const vecchio = ge('cmd-garanzie');
  if (vecchio) vecchio.remove();
  if (!lista.length) return;
  const div = document.createElement('div');
  div.id = 'cmd-garanzie';
  div.style.marginTop = '8px';
  div.innerHTML = '<div style="font-size:12px;font-weight:700;color:var(--g)">🛡️ Interventi in garanzia (' + lista.length + ', senza fattura)</div>' +
    lista.map(function(o) {
      return '<div style="font-size:12px;padding:3px 0">Intervento n. ' + esc(o.numero ?? '—') + (o.data_pianificata ? ' del ' + esc(fd(o.data_pianificata)) : '') +
        ' ' + bs(o.stato) + ' · ' + esc(testoCausaleGaranzia(o.garanzia_causale)) + '</div>';
    }).join('');
  box.appendChild(div);
}

// =====================================================================
// F22.8 — INTERVENTO FUORI ORARIO E MAGGIORAZIONE NEL BUONO (reperibilità)
// Fuori orario = prima delle 8 o dalle 17 di un giorno lavorativo ('notte'),
// sabato ('sabato'), domenica o festività ('festivo'): gemella di
// fascia_fuori_orario di sql/363 (festività di js/01). Nel buono vale l'ora
// di inizio della scheda (data_intervento + ora_inizio); senza ora, la fascia
// della chiamata collegata all'intervento (ticket_clienti.fuori_orario, solo
// con sql/363 e per chi legge le richieste).
// MAGGIORAZIONE CALCOLATA (piano del titolare, modifica prezzi di F22.8):
//   costo operaio all'ora (costoOrarioRegole di js/136, 1 tecnico, senza
//   mezzo) × ore della scheda × maggiorazione della fascia (Regole:
//   maggiorazione_notte_perc, maggiorazione_sabato_perc di sql/363,
//   maggiorazione_festivi_perc; le dà il consulente del lavoro, vuote =
//   nessun calcolo) ÷ (1 − margine minimo) (0,71 con il margine del 29%);
//   l'uscita fuori orario (D + maggiorazione) MAI sotto D × 1,5, con D =
//   diritto di uscita della sede (calcolaUscita di js/139 dai km e minuti
//   della sede, sql/124; senza km il diritto di uscita minimo, con avviso).
//   Maggiorazione = uscita fuori orario − D.
// Nel buono: riquadro «🌙 Intervento fuori orario» (gli euro solo a chi vede i
// prezzi) e riga in «Lavori fuori contratto»; nella bozza della fattura
// (js/43) la riga «Maggiorazione intervento fuori orario», SPUNTATA solo per
// gli interventi su chiamata (richiesta collegata arrivata fuori orario,
// tipo ordinario_chiamata o straordinario); per gli altri (es. manutenzione
// programmata con l'ora di inizio della scheda prima delle 8 o dopo le 17:
// l'ora si riempie da sola all'apertura) solo avviso e riga NON spuntata.
// Interventi in garanzia: niente maggiorazione.
// Solo proposte: nessun prezzo salvato cambia da solo.
// =====================================================================
const FASCE_FUORI_ORARIO = {
  notte: { nome: 'sera o notte', regola: 'maggiorazione_notte_perc' },
  sabato: { nome: 'sabato', regola: 'maggiorazione_sabato_perc' },
  festivo: { nome: 'domenica o festivo', regola: 'maggiorazione_festivi_perc' }
};
const ORARIO_LAVORO = { inizio: '08:00', fine: '17:00' };   // come ore_lav di sql/64
const RUOLI_LEGGONO_RICHIESTE = ['titolare', 'segreteria', 'capo_tecnico', 'commerciale'];

function nomeFasciaFuoriOrario(f) { return (FASCE_FUORI_ORARIO[f] || {}).nome || f; }

// giorno 'AAAA-MM-GG', ora 'HH:MM' (facoltativa) → 'notte' | 'sabato' | 'festivo' | null
function fasciaFuoriOrario(giorno, ora) {
  const d = typeof dataGiornoLavorativo === 'function' ? dataGiornoLavorativo(giorno) : null;
  if (!d) return null;
  if (d.getDay() === 0 || dateFestivita().has(dataLocaleISO(d))) return 'festivo';
  if (d.getDay() === 6) return 'sabato';
  if (!ora) return null;
  const hm = String(ora).slice(0, 5);
  return hm < ORARIO_LAVORO.inizio || hm >= ORARIO_LAVORO.fine ? 'notte' : null;
}
function fasciaFuoriOrarioIstante(ts) {
  const d = new Date(ts);
  if (isNaN(d)) return null;
  return fasciaFuoriOrario(dataLocaleISO(d), String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'));
}

function regolaFuoriOrario(chiave, predefinito) {
  const riga = typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe ? REGOLE_STATO.righe[chiave] : null;
  const n = riga ? numeroRegola(riga.valore) : null;
  return n !== null ? n : (predefinito === undefined ? null : predefinito);
}

function oreDaOrari(inizio, fine) {
  if (!inizio || !fine) return 0;
  const a = String(inizio).slice(0, 5).split(':').map(Number), b = String(fine).slice(0, 5).split(':').map(Number);
  let m = (b[0] * 60 + b[1]) - (a[0] * 60 + a[1]);
  if (m < 0) m += 24 * 60;   // oltre la mezzanotte
  return Math.round(m / 60 * 100) / 100;
}

// D della sede (o della prima sede del cliente): { D, fonte: 'sede'|'minimo', km }
async function dirittoUscitaSedeFuoriOrario(sedeId, clienteId) {
  const minimo = regolaFuoriOrario('diritto_uscita_minimo', 35);
  let sede = null;
  try {
    if (sedeId) {
      const r = await db.from('sedi_cliente').select('*').eq('id', sedeId).maybeSingle();
      sede = r.error ? null : r.data;
    }
    if (!sede && clienteId) {
      const r = await db.from('sedi_cliente').select('*').eq('cliente_id', clienteId).order('tipo').limit(5);
      const sedi = r.error ? [] : (r.data || []);
      sede = sedi.find(function(s) { return s.km_base !== null && s.km_base !== undefined; }) || sedi[0] || null;
    }
  } catch (e) { sede = null; }
  if (sede && sede.km_base !== null && sede.km_base !== undefined && sede.durata_base_min !== null && sede.durata_base_min !== undefined &&
      typeof calcolaUscita === 'function') {
    const c = calcolaUscita({ km: sede.km_base, durata_min: sede.durata_base_min, tecnici: 1, ore_lavoro: 0, p_uscita: 0, p_lavoro: 0,
      pedaggi: sede.pedaggi_euro ?? null, spese_accesso: sede.spese_accesso_euro ?? 0, materiale: 0 });
    // F22.9: anche visita minima e spese di accesso della sede (riga da fatturare, js/179)
    if (c && !c.errore) return { D: Number(c.diritto_uscita), fonte: 'sede', km: Number(sede.km_base), visita: Number(c.visita_minima), spese: Number(sede.spese_accesso_euro) || 0 };
  }
  return { D: minimo, fonte: 'minimo', km: null, visita: null, spese: 0 };
}

// Il conto della maggiorazione (vedi in testa alla sezione)
function calcolaMaggiorazioneFuoriOrario(fascia, ore, D) {
  const info = FASCE_FUORI_ORARIO[fascia];
  if (!info) return null;
  const r2 = function(x) { return Math.round(x * 100) / 100; };
  const perc = regolaFuoriOrario(info.regola);
  const margine = regolaFuoriOrario('margine_minimo_totale', 29);
  const divisore = Math.max(1 - margine / 100, 0.05);
  const costoOra = typeof costoOrarioRegole === 'function' ? costoOrarioRegole(1, false)
    : regolaFuoriOrario('costo_operaio_giorno', 150) / 8;
  const h = Number(ore) > 0 ? Number(ore) : 1;
  const calcolata = perc === null ? null : r2(costoOra * h * perc / 100 / divisore);
  const d = Number(D) || 0;
  const minimo = r2(d * 1.5);
  const prezzo = r2(Math.max(d + (calcolata || 0), minimo));
  return {
    fascia: fascia, regola: info.regola, perc: perc, ore: h, costoOra: costoOra, divisore: divisore, calcolata: calcolata,
    D: d, minimo: minimo, prezzo: prezzo, maggiorazione: r2(prezzo - d), minimoApplicato: d + (calcolata || 0) < minimo
  };
}

// Proposta per la chiamata (riquadro CHIAMATA di js/05): 1 ora se non si sa
async function propostaUscitaFuoriOrario(fascia, sedeId, clienteId, ore) {
  if (typeof caricaRegole === 'function') await caricaRegole(false);
  const du = await dirittoUscitaSedeFuoriOrario(sedeId, clienteId);
  const c = calcolaMaggiorazioneFuoriOrario(fascia, ore || 1, du.D);
  if (!c) return null;
  c.fonteD = du.fonte; c.km = du.km;
  return c;
}

// Dati per il buono (datiBuonoLavoro): null se l'intervento è in orario
// suChiamata = richiesta collegata arrivata fuori orario (sql/363) o intervento su
// chiamata/straordinario: solo allora la maggiorazione entra da sola (spuntata) in bozza.
const TIPI_INTERVENTO_SU_CHIAMATA = ['ordinario_chiamata', 'straordinario'];
async function datiFuoriOrarioBuono(s, perPdf, garanzia, tipoIntervento) {
  let fascia = fasciaFuoriOrario(s.data_intervento, s.ora_inizio);
  let chiamata = null;
  if (s.odl_id && RUOLI_LEGGONO_RICHIESTE.includes(ROLE)) {
    const r = await db.from('ticket_clienti').select('*').eq('odl_id', s.odl_id).is('eliminato_il', null).limit(1);
    chiamata = r.error ? null : ((r.data || [])[0] || null);
  }
  if (!fascia && chiamata && chiamata.fuori_orario) fascia = chiamata.fuori_orario;
  if (!fascia) return null;
  const tipo = tipoIntervento || (s.ordini_lavoro && s.ordini_lavoro.tipo) || null;
  const out = { fascia: fascia, nome: nomeFasciaFuoriOrario(fascia), daOra: !!fasciaFuoriOrario(s.data_intervento, s.ora_inizio),
    suChiamata: !!(chiamata && chiamata.fuori_orario) || TIPI_INTERVENTO_SU_CHIAMATA.includes(tipo),
    chiamata: chiamata, reperibileId: (chiamata && chiamata.reperibile_id) || null, garanzia: !!garanzia, conto: null };
  if (perPdf || garanzia || !canSeePrezzi()) return out;
  let sedeId = (s.ordini_lavoro && s.ordini_lavoro.sede_id) || null;
  if (!sedeId && s.odl_id) {
    const r = await db.from('ordini_lavoro').select('sede_id').eq('id', s.odl_id).maybeSingle();
    sedeId = r.error || !r.data ? null : r.data.sede_id;
  }
  const ore = Number(s.ore_lavorate) || oreDaOrari(s.ora_inizio, s.ora_fine) || 1;
  out.conto = await propostaUscitaFuoriOrario(fascia, sedeId || (chiamata && chiamata.sede_id) || null, s.cliente_id, ore);
  return out;
}

// Riquadro nel buono
function htmlFuoriOrarioBuono(fo, s, prezziVisibili) {
  let html = titoletto('🌙 Intervento fuori orario');
  const quando = fo.daOra ? 'iniziato ' + fd(s.data_intervento) + ' alle ' + String(s.ora_inizio).slice(0, 5)
    : (fo.chiamata ? 'chiamata arrivata fuori orario' : fd(s.data_intervento));
  html += '<div style="font-size:12px">Intervento di <b>' + esc(fo.nome) + '</b> (' + esc(quando) + ')' +
    (fo.reperibileId ? ' · 📟 reperibile del turno: ' + esc(typeof nomeReperibile === 'function' ? nomeReperibile({ utente_id: fo.reperibileId }) : '') : '') + '.</div>';
  if (fo.garanzia) return html + '<div style="font-size:12px;color:var(--g)">🛡️ In garanzia: nessuna maggiorazione.</div>';
  const c = fo.conto;
  if (!fo.suChiamata) {
    html += '<div class="al2 w buono-fuori-orario-avviso" style="margin:4px 0 0;font-size:12px">⚠️ L\'ora di inizio è fuori orario ma l\'intervento non è su chiamata: ' +
      'la maggiorazione NON si aggiunge da sola. Se era davvero una chiamata fuori orario, spunta la riga «Maggiorazione intervento fuori orario» nella bozza della fattura.' +
      (prezziVisibili && c ? ' Proposta: ' + esc(euroBuono(c.maggiorazione)) + '.' : '') + '</div>';
    return html;
  }
  if (!prezziVisibili || !c) {
    return html + '<div style="font-size:12px;color:var(--a)">Maggiorazione fuori orario da fatturare (la calcola l\'ufficio: almeno il diritto di uscita × 1,5).</div>';
  }
  const numero = function(x) { return Number(x).toLocaleString('it-IT', { maximumFractionDigits: 2 }); };
  html += '<div class="buono-maggiorazione" style="font-size:12px;margin-top:4px;background:var(--al);border-radius:var(--rs);padding:8px">' +
    '💶 <b>Maggiorazione: ' + esc(euroBuono(c.maggiorazione)) + '</b> → uscita fuori orario ' + esc(euroBuono(c.prezzo)) + ' + IVA' +
    '<div style="margin-top:3px">' + (c.perc === null
      ? 'La maggiorazione per «' + esc(nomeFasciaFuoriOrario(c.fascia)) + '» non è ancora nelle Regole (la dà il consulente del lavoro): vale il minimo.'
      : 'Calcolata: costo operaio ' + esc(euroBuono(c.costoOra)) + '/ora × ' + esc(numero(c.ore)) + ' ore × ' + esc(numero(c.perc)) + '% ÷ ' + esc(numero(c.divisore)) + ' = ' + esc(euroBuono(c.calcolata)) + '.') + '</div>' +
    '<div>Mai sotto D × 1,5: diritto di uscita ' + (c.fonteD === 'sede' ? 'della sede (' + esc(numero(c.km)) + ' km)' : 'minimo') + ' ' + esc(euroBuono(c.D)) + ' × 1,5 = ' + esc(euroBuono(c.minimo)) +
      (c.minimoApplicato ? ' (applicato il minimo)' : '') + '.</div>' +
    (c.fonteD !== 'sede' ? '<div class="al2 w" style="margin:4px 0 0">La sede non ha ancora km e minuti dalla base: usato il diritto di uscita minimo. Controlla.</div>' : '') +
    '<div style="color:var(--m);margin-top:3px">Nella bozza della fattura c\'è la riga «Maggiorazione intervento fuori orario»: si cambia o si toglie. Il diritto di uscita va in fattura come sempre.</div></div>';
  return html;
}

// Riga della bozza della fattura (js/43, apriBozzaDaScheda)
function rigaMaggiorazioneFuoriOrario(fo, s) {
  if (!fo || fo.garanzia || !fo.conto || !(fo.conto.maggiorazione > 0)) return null;
  const c = fo.conto;
  return {
    incl: !!fo.suChiamata, origine: 'manuale', fonte_prezzo: 'manuale', ddt_id: null,
    descrizione: 'Maggiorazione intervento fuori orario (' + nomeFasciaFuoriOrario(c.fascia) + (s && s.data_intervento ? ' del ' + fd(s.data_intervento) : '') + ')',
    quantita: 1, unita_misura: '', prezzo_unitario: c.maggiorazione, prezzoProposto: c.maggiorazione, sconto_perc: 0,
    nota: (fo.suChiamata ? '' : 'Spunta la riga se l\'intervento era fuori orario su chiamata. ') + 'Proposta dal buono: ' + (c.perc === null ? 'maggiorazione non ancora nelle Regole, vale il minimo' : 'costo operaio × ' + c.perc + '% ÷ ' + c.divisore.toFixed(2)) +
      '; uscita fuori orario mai sotto D × 1,5 (D = ' + euroBuono(c.D) + (c.fonteD === 'sede' ? ', sede' : ', minimo') + '). Il diritto di uscita va in fattura come sempre.'
  };
}

// =====================================================================
// F22.14 — REVISIONE O SOSTITUZIONE SUL PREZZO AL CLIENTE (sql/369;
// regola di Erika: nessun blocco nuovo, nessun importo cambia da solo).
// Senza sql/369 (revisione_sostituzione_attivo) non compare niente.
//
// CONFRONTO (confrontoRevisioneNuovo): per un estintore «da revisionare»,
// nella fascia del cliente (fascia_revisione_cliente: con sql/118 la fascia
// del database, altrimenti contratto in vigore = «cliente con contratto»,
// se no «non cliente») e con i prodotti del catalogo con la FASCIA ATTIVA
// (sql/94), «revisione + ritiro e rientro» contro «estintore nuovo +
// smaltimento». Se il primo è OLTRE la regola soglia_revisione_perc (80%)
// del secondo la proposta è la SOSTITUZIONE (prima opzione), altrimenti la
// revisione. Es.: 43,50 + 9,60 = 53,10 contro 43,20 + 9,60 = 52,80: 53,10
// è oltre 42,24 (80%) → sostituzione. Prodotti: quello che nomina la stessa
// capacità e lo stesso estinguente dell'estintore, poi il testo più corto.
// Un prezzo che manca = «senza confronto» (decide il cliente).
// 1. TECNICO, passo Chiusura (#tc-revisioni): tra gli estintori spuntati
//    nel passo Presidi aggiunge quelli da revisionare (⏰ = revisione già
//    scaduta); per ognuno la proposta nell'ordine giusto (senza prezzi: il
//    tecnico non li vede) e «Cosa sceglie il cliente» (sostituzione,
//    revisione, ci pensa). Va nel buono (schede_lavoro.revisioni_presidi):
//    il database scrive il presidio e chi ha scritto la scelta.
// 2. BUONO (ms-buono) e PDF del buono: proposta e scelta del cliente; per
//    chi vede i prezzi il confronto con i prezzi di oggi (e un avviso se la
//    proposta di oggi è diversa da quella fatta al cliente); titolare, capo
//    tecnico e segreteria scrivono la scelta arrivata dopo
//    (scegli_revisione_presidio). Riga nei «Lavori fuori contratto»
//    (chiave 'revisione', spuntata nella richiesta al venditore di js/180).
// 3. RAPPRESENTANTE: «Cosa tocca a me» → «🔧 Estintori da revisionare: il
//    cliente deve scegliere» (buoni dei suoi clienti con una scelta da
//    decidere) con il confronto e i bottoni della scelta.
// =====================================================================
const REVISIONE_SOST = { attivo: null, catalogo: null, catalogoIl: 0, fasce: {}, righe: [], presidi: {} };
const RUOLI_SCELTA_REVISIONE = ['titolare', 'capo_tecnico', 'segreteria', 'rappresentante'];
const VOCI_REVISIONE = ['revisione', 'ritiro', 'nuovo', 'smaltimento'];
const NOMI_VOCI_REVISIONE = { revisione: 'revisione', ritiro: 'ritiro e rientro', nuovo: 'estintore nuovo', smaltimento: 'smaltimento' };
const SCELTE_REVISIONE = {
  sostituzione: '🆕 Sostituzione con un estintore nuovo',
  revisione: '🔧 Revisione (ritiro e rientro)',
  da_decidere: '🤔 Ci pensa: lo sente il venditore'
};
// Estinguenti (testo normalizzato). polvere_d (classe D, metalli) è diverso dalla polvere ABC: prima del controllo «polvere».
const ESTINGUENTI_REVISIONE = { polvere_d: /\bpolvere d\b/, polvere: /\bpolver/, co2: /\b(co2|biossido|anidride|carbonic)/, schiuma: /\b(schium|foam)/, idrico: /\b(idric|acqua|water)/, clean_agent: /\b(clean agent|fk 5 1 12|halotron)/ };
// Sigle del registro dei presidi: P6 = polvere 6 kg, C5 = CO2 5 kg, S6 = schiuma 6 l, H/A = acqua
const SIGLE_ESTINGUENTE = { p: 'polvere', c: 'co2', s: 'schiuma', h: 'idrico', a: 'idrico' };

async function verificaRevisioneSostituzione() {
  if (REVISIONE_SOST.attivo !== null) return REVISIONE_SOST.attivo;
  try {
    const r = await db.rpc('revisione_sostituzione_attivo');
    if (!r.error) REVISIONE_SOST.attivo = r.data === true;
    else if (r.error.code === 'PGRST202' || r.error.code === '42883' || /revisione_sostituzione_attivo/.test(r.error.message || '')) REVISIONE_SOST.attivo = false;
    else return false;
  } catch (e) { return false; }
  return REVISIONE_SOST.attivo;
}

function sogliaRevisionePerc() {
  const riga = typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe ? REGOLE_STATO.righe.soglia_revisione_perc : null;
  const n = riga && typeof numeroRegola === 'function' ? numeroRegola(riga.valore) : null;
  return n !== null && n > 0 ? n : 80;
}
function r2Revisione(x) { return Math.round((Number(x) || 0) * 100) / 100; }
function euroRevisione(n) { return typeof euro === 'function' ? euro(n) : euroBuono(n); }

// Voce del catalogo dal testo (normalizzaTestoPrezzo: minuscole, senza accenti).
// Estintore nuovo: il testo COMINCIA con «estintore» (gli accessori dicono «… per estintore», «bombolina … per est. 6 kg»)
// e non è un accessorio, un ricambio o un servizio.
function voceRevisioneDelTesto(t) {
  const out = [];
  if (/\brevision/.test(t) && /\bestintor/.test(t) && !/\b(smaltim|ritir)/.test(t)) out.push('revisione');
  if (/\britir/.test(t) && /\b(rientr|riconsegn|estintor|revision)/.test(t) && !/\bsmaltim/.test(t)) out.push('ritiro');
  if (/\bsmaltim/.test(t) && !/\b(porta|porte|manichett|idrant|batteri|lampad|cartongess|lana|rifiuti edil)/.test(t)) out.push('smaltimento');
  if (/^estintor/.test(t) && !/\b(revision|controll|verific|manutenz|sorveglianz|ricaric|collaud|smaltim|ritir|nolegg|cartell|piantan|cassett|staff|support|sostitutiv|custodi|segnal|colonnin|manometr|valvol|sigill|etichett|corso|prova|addestr|bombolin|pressurizzazion|ricamb|gadget|per est|telaio|cappucc|involucr|ugell|tappo)/.test(t)) out.push('nuovo');
  return out;
}

// Capacità scritte nel testo, come numeri in stringa («6», «2.5»): «6 kg», «kg 6», «KG. 6», «l 6», «L6», «LT6», «2,5 kg».
// Si legge il testo con la virgola dei decimali (normalizzaTestoPrezzo la toglierebbe: 2,5 diventerebbe 2 5).
function capacitaNelTesto(grezzo) {
  const t = String(grezzo || '').toLowerCase().replace(/(\d),(\d)/g, '$1.$2').replace(/[^a-z0-9.]+/g, ' ');
  const out = [];
  const numero = function(x) { const n = Number(x); return isFinite(n) && n > 0 ? String(n) : null; };
  let m;
  const dopo = /(?:^|[^a-z0-9.])(\d+(?:\.\d+)?)\s?(kg|l|lt|litri)(?![a-z])/g;
  while ((m = dopo.exec(t))) { const n = numero(m[1]); if (n && !out.includes(n)) out.push(n); }
  const prima = /(?:^|[^a-z0-9])(kg|l|lt|litri)\.?\s?(\d+(?:\.\d+)?)(?![0-9])/g;
  while ((m = prima.exec(t))) { const n = numero(m[2]); if (n && !out.includes(n)) out.push(n); }
  return out;
}
function estinguenteNelTesto(t) {
  return Object.keys(ESTINGUENTI_REVISIONE).find(function(k) { return ESTINGUENTI_REVISIONE[k].test(t); }) || null;
}

async function catalogoRevisioneSostituzione() {
  if (REVISIONE_SOST.catalogo && Date.now() - REVISIONE_SOST.catalogoIl < 300000) return REVISIONE_SOST.catalogo;
  const r = await db.from('prodotti_catalogo').select('id,codice,articolo,prezzo_cliente,prezzo_non_cliente,attivo').eq('fascia_attiva', true).limit(2000);
  const righe = r.error ? [] : preparaCatalogoRevisione((r.data || []).filter(function(p) { return p.attivo !== false; }));
  if (!r.error) { REVISIONE_SOST.catalogo = righe; REVISIONE_SOST.catalogoIl = Date.now(); }
  return righe;
}
// Articoli del catalogo con le voci, le capacità e l'estinguente (anche per le prove)
function preparaCatalogoRevisione(prodotti) {
  return (prodotti || []).map(function(p) {
    const t = normalizzaTestoPrezzo(p.articolo);
    return Object.assign({}, p, { _testo: t, _voci: voceRevisioneDelTesto(t), _capacita: capacitaNelTesto(p.articolo), _estinguente: estinguenteNelTesto(t) });
  }).filter(function(p) { return p._voci.length; });
}

async function fasciaRevisioneCliente(cliId, data) {
  const k = cliId + '|' + (data || '');
  if (Object.prototype.hasOwnProperty.call(REVISIONE_SOST.fasce, k)) return REVISIONE_SOST.fasce[k];
  const r = await db.rpc('fascia_revisione_cliente', { p_cliente_id: cliId, p_data: data || null });
  if (r.error) { console.warn('Fascia per la revisione:', r.error.message); return null; }
  REVISIONE_SOST.fasce[k] = r.data === 'cliente' ? 'cliente' : 'non_cliente';
  return REVISIONE_SOST.fasce[k];
}

// Capacità (numero in stringa) ed estinguente dell'estintore, dai suoi dati: sigla del modello (P6, C5, S6, H6, anche
// «P 6» o «P2,5»), capacità («6kg», «6lt», «kg 6»), parole («polvere_abc», «CO2»). null = non si sa.
function caratteriEstintore(p) {
  p = p || {};
  let capacita = null, estinguente = null;
  [p.modello, p.capacita, p.marca].forEach(function(x) {
    const m = /^\s*([pcsha])\s?(\d+(?:[.,]\d+)?)\s*(kg|l|lt)?\s*$/i.exec(String(x || ''));
    if (m) {
      if (!estinguente) estinguente = SIGLE_ESTINGUENTE[m[1].toLowerCase()];
      if (!capacita) { const n = Number(m[2].replace(',', '.')); if (n > 0) capacita = String(n); }
    }
  });
  if (!capacita) {
    const solo = /^\s*(\d+(?:[.,]\d+)?)\s*$/.exec(String(p.capacita || ''));
    const c = solo ? [String(Number(solo[1].replace(',', '.')))] : capacitaNelTesto([p.capacita, p.modello, p.marca].filter(Boolean).join(' '));
    if (c.length === 1) capacita = c[0];
  }
  if (!estinguente) estinguente = estinguenteNelTesto(normalizzaTestoPrezzo([p.capacita, p.modello, p.marca, p.note].filter(Boolean).join(' ')));
  return { capacita: capacita, estinguente: estinguente };
}

// Prodotto adatto all'estintore? Estintore nuovo: STESSA capacità e STESSO estinguente (altrimenti nessuno).
// Servizi (revisione, ritiro, smaltimento): se il testo nomina una capacità o un estinguente devono essere gli stessi;
// quelli generici («Smaltimento estintore») valgono per tutti. Punteggio: prima i più precisi.
function punteggioProdottoRevisione(prod, voce, car) {
  const capOk = prod._capacita.includes(car.capacita);
  const estOk = prod._estinguente === car.estinguente;
  if (voce === 'nuovo') return capOk && estOk ? 6 : null;
  if (prod._capacita.length && !capOk) return null;
  if (prod._estinguente && !estOk) return null;
  return (capOk ? 4 : 0) + (prod._estinguente ? 2 : 0);
}
function migliorProdottoRevisione(catalogo, voce, presidio) {
  const car = caratteriEstintore(presidio);
  if (!car.capacita || !car.estinguente) return null;
  return (catalogo || []).filter(function(p) { return p._voci.includes(voce); })
    .map(function(p) { return { p: p, pt: punteggioProdottoRevisione(p, voce, car) }; })
    .filter(function(x) { return x.pt !== null; })
    .sort(function(a, b) {
      return b.pt - a.pt || String(a.p.articolo).length - String(b.p.articolo).length ||
        String(a.p.codice || a.p.id || '').localeCompare(String(b.p.codice || b.p.id || ''));
    }).map(function(x) { return x.p; })[0] || null;
}

// { voci: {revisione: {prodotto, prezzo}|null, ...}, mancano, soglia, fascia, totRevisione, totNuovo, perc, proposta }
function confrontoRevisioneNuovo(presidio, catalogo, fascia) {
  const col = fascia === 'cliente' ? 'prezzo_cliente' : 'prezzo_non_cliente';
  const voci = {};
  VOCI_REVISIONE.forEach(function(k) {
    const prod = migliorProdottoRevisione(catalogo, k, presidio);
    const prezzo = prod ? Number(prod[col]) : 0;
    voci[k] = prod && prezzo > 0 ? { prodotto: prod, prezzo: r2Revisione(prezzo) } : null;
  });
  const car = caratteriEstintore(presidio);
  const out = { voci: voci, mancano: VOCI_REVISIONE.filter(function(k) { return !voci[k]; }), soglia: sogliaRevisionePerc(), fascia: fascia, proposta: 'senza_confronto',
    datiMancanti: [!car.capacita ? 'la capacità' : null, !car.estinguente ? 'l\'estinguente' : null].filter(Boolean) };
  // meglio nessuna proposta che una sbagliata: senza capacità o estinguente, o senza un prodotto uguale, niente confronto
  if (out.datiMancanti.length || out.mancano.length) return out;
  out.totRevisione = r2Revisione(voci.revisione.prezzo + voci.ritiro.prezzo);
  out.totNuovo = r2Revisione(voci.nuovo.prezzo + voci.smaltimento.prezzo);
  out.perc = out.totNuovo > 0 ? Math.round(out.totRevisione / out.totNuovo * 1000) / 10 : null;
  // in centesimi: «oltre» la soglia = strettamente sopra
  out.proposta = Math.round(out.totRevisione * 100) * 100 > Math.round(out.totNuovo * 100) * out.soglia ? 'sostituzione' : 'revisione';
  return out;
}

function ordineScelteRevisione(proposta) {
  return proposta === 'sostituzione' ? ['sostituzione', 'revisione'] : ['revisione', 'sostituzione'];
}
// Proposta in parole, nell'ordine da dire al cliente (senza prezzi)
function testoPropostaRevisione(proposta) {
  if (proposta === 'sostituzione') return '1️⃣ <b>Sostituzione</b> con un estintore nuovo (smaltimento del vecchio compreso): costa quasi come la revisione. 2️⃣ In alternativa la revisione (ritiro e rientro).';
  if (proposta === 'revisione') return '1️⃣ <b>Revisione</b> (ritiro e rientro dell\'estintore). 2️⃣ In alternativa la sostituzione con uno nuovo.';
  return 'Confronto non possibile (prezzi o dati dell\'estintore mancanti): proponi revisione o sostituzione, decide il cliente.';
}
// Confronto con i prezzi (solo per chi vede i prezzi)
function testoConfrontoRevisione(c) {
  if (!c) return '';
  const nomeFascia = c.fascia === 'cliente' ? 'cliente con contratto' : 'non cliente';
  if (c.datiMancanti && c.datiMancanti.length) {
    return 'Confronto non possibile: dell\'estintore non si sa ' + c.datiMancanti.join(' né ') + ' (scrivilo nel registro dei presidi, es. modello P6 o capacità 6kg).';
  }
  if (c.mancano.length) {
    return 'Confronto non possibile (fascia ' + nomeFascia + '): tra i prodotti con la fascia attiva manca un prezzo adatto a questo estintore (stessa capacità e stesso estinguente) per: ' + c.mancano.map(function(k) { return NOMI_VOCI_REVISIONE[k]; }).join(', ') + '.';
  }
  const v = c.voci;
  return 'Fascia ' + nomeFascia + ': revisione ' + euroRevisione(v.revisione.prezzo) + ' + ritiro e rientro ' + euroRevisione(v.ritiro.prezzo) + ' = <b>' + euroRevisione(c.totRevisione) + '</b> contro nuovo ' +
    euroRevisione(v.nuovo.prezzo) + ' + smaltimento ' + euroRevisione(v.smaltimento.prezzo) + ' = <b>' + euroRevisione(c.totNuovo) + '</b>: la revisione costa il ' +
    String(c.perc).replace('.', ',') + '% del nuovo (soglia delle Regole ' + String(c.soglia).replace('.', ',') + '%: ' + (c.proposta === 'sostituzione' ? 'oltre' : 'non oltre') + ') → prima la ' + (c.proposta === 'sostituzione' ? 'sostituzione' : 'revisione') + '.';
}
function testoSceltaRevisione(x) {
  if (!x || x.scelta === 'da_decidere') return '🤔 <b>Da decidere</b>: il cliente ci pensa, lo sente il venditore.';
  const chi = x.scelta_da_nome ? ' (' + (x.scelta_dove === 'sul_posto' ? 'detta sul posto, scritta da ' : 'scritta da ') + esc(x.scelta_da_nome) + (x.scelta_il ? ' il ' + esc(fd(dataLocaleISO(new Date(x.scelta_il)))) : '') + ')' : '';
  return 'Scelta del cliente: <b>' + esc(SCELTE_REVISIONE[x.scelta] || x.scelta) + '</b>' + chi + '.';
}

// ── 1. Tecnico, passo Chiusura ─────────────────────────────────────────
function idsPresidiSpuntatiTecnico() {
  return Array.from(document.querySelectorAll('#pcl input[type=checkbox]:checked')).map(function(cb) { return String(cb.id || '').replace(/^upd-/, ''); }).filter(Boolean);
}

async function mostraRevisioniTecnico() {
  const box = ge('tc-revisioni');
  if (!box) return;
  const imp = ge('tc-impossibilitato') && ge('tc-impossibilitato').checked;
  if (imp || !(await verificaRevisioneSostituzione())) { box.style.display = 'none'; return; }
  const cli = v('tc1'), data = v('tc3') || dataLocaleISO();
  const ids = idsPresidiSpuntatiTecnico();
  const letti = ids.length ? await leggiABlocchi(ids, function(b) { return db.from('impianti').select('*').in('id', b); }, 80) : { righe: [] };
  const estintori = (letti.righe || []).filter(function(p) { return p.tipo === 'estintore' && p.cliente_id === cli; });
  REVISIONE_SOST.presidi = {};
  estintori.forEach(function(p) { REVISIONE_SOST.presidi[p.id] = p; });
  // tolti quelli non più spuntati o di un altro cliente
  leggiScelteRevisioniTecnico();
  REVISIONE_SOST.righe = REVISIONE_SOST.righe.filter(function(r) { return REVISIONE_SOST.presidi[r.presidio_id]; });
  if (!estintori.length && !REVISIONE_SOST.righe.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
  REVISIONE_SOST.cli = cli; REVISIONE_SOST.data = data;
  box.style.display = 'block';
  disegnaRevisioniTecnico();
}

function leggiScelteRevisioniTecnico() {
  REVISIONE_SOST.righe.forEach(function(r, i) { const s = ge('tc-rev-scelta-' + i); if (s) r.scelta = s.value; });
}

function disegnaRevisioniTecnico() {
  const box = ge('tc-revisioni');
  if (!box) return;
  const data = REVISIONE_SOST.data;
  const aggiunti = REVISIONE_SOST.righe.map(function(r) { return r.presidio_id; });
  const liberi = Object.keys(REVISIONE_SOST.presidi).map(function(id) { return REVISIONE_SOST.presidi[id]; })
    .filter(function(p) { return !aggiunti.includes(p.id); })
    .map(function(p) { return { p: p, scaduta: !!(p.data_scadenza_revisione && p.data_scadenza_revisione <= data) }; })
    .sort(function(a, b) { return (b.scaduta - a.scaduta) || String(a.p.matricola || '').localeCompare(String(b.p.matricola || '')); });
  const scadute = liberi.filter(function(x) { return x.scaduta; });
  const prezzi = typeof canSeePrezzi === 'function' && canSeePrezzi();
  box.innerHTML = '<div style="font-size:14px;font-weight:700;margin-bottom:2px">🔧 Estintori da revisionare</div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Se un estintore controllato oggi va revisionato, aggiungilo qui: il gestionale ti dice cosa proporre per primo al cliente (revisione o estintore nuovo) e tu scrivi cosa sceglie.</div>' +
    (scadute.length ? '<div class="al2 w" style="font-size:12px;margin:0 0 8px">⏰ Revisione già scaduta: ' + esc(scadute.map(function(x) { return (x.p.matricola || 'senza matricola') + ' (' + fd(x.p.data_scadenza_revisione) + ')'; }).join(', ')) + '.</div>' : '') +
    (liberi.length
      ? '<div style="display:flex;gap:6px;align-items:flex-end;flex-wrap:wrap"><div class="f" style="margin:0;flex:1;min-width:180px"><label>Estintore spuntato</label><select id="tc-rev-presidio" style="width:100%;font-size:13px">' +
        liberi.map(function(x) { return '<option value="' + esc(x.p.id) + '">' + (x.scaduta ? '⏰ ' : '') + esc(nomePresidioBuono(x.p)) + '</option>'; }).join('') +
        '</select></div><button type="button" class="btn sm" onclick="aggiungiRevisioneTecnico()">➕ Da revisionare</button></div>'
      : '<div style="font-size:12px;color:var(--m)">' + (REVISIONE_SOST.righe.length ? 'Tutti gli estintori spuntati sono già qui sotto.' : 'Spunta l\'estintore nel passo Presidi per poterlo aggiungere.') + '</div>') +
    '<div id="tc-rev-righe" style="margin-top:8px">' + REVISIONE_SOST.righe.map(function(r, i) {
      const p = REVISIONE_SOST.presidi[r.presidio_id] || {};
      const opz = ordineScelteRevisione(r.proposta).concat(['da_decidere']);
      return '<div class="tc-rev-riga" data-pid="' + esc(r.presidio_id) + '" style="background:var(--bg);border-radius:var(--rs);padding:8px;margin-bottom:6px;font-size:12px">' +
        '<div style="display:flex;justify-content:space-between;gap:8px"><b style="overflow-wrap:anywhere">' + esc(nomePresidioBuono(p)) + '</b>' +
        '<button type="button" class="btn sm" data-i="' + i + '" onclick="togliRevisioneTecnico(Number(this.dataset.i))">✕</button></div>' +
        '<div class="tc-rev-proposta" style="margin:4px 0">Proponi: ' + testoPropostaRevisione(r.proposta) + '</div>' +
        (prezzi && r.conf ? '<div style="color:var(--m);margin-bottom:4px">' + testoConfrontoRevisione(r.conf) + '</div>' : '') +
        '<div class="f" style="margin:0"><label>Cosa sceglie il cliente</label><select id="tc-rev-scelta-' + i + '" style="width:100%;font-size:13px">' +
        opz.map(function(k) { return '<option value="' + k + '"' + (r.scelta === k ? ' selected' : '') + '>' + esc(SCELTE_REVISIONE[k]) + '</option>'; }).join('') +
        '</select></div></div>';
    }).join('') + '</div>';
}

async function aggiungiRevisioneTecnico() {
  const pid = v('tc-rev-presidio');
  const p = REVISIONE_SOST.presidi[pid];
  if (!p) return;
  leggiScelteRevisioniTecnico();
  if (REVISIONE_SOST.righe.some(function(r) { return r.presidio_id === pid; })) return;
  const [catalogo, fascia] = await Promise.all([
    catalogoRevisioneSostituzione().catch(function() { return []; }),
    fasciaRevisioneCliente(REVISIONE_SOST.cli, REVISIONE_SOST.data).catch(function() { return null; })
  ]);
  const conf = fascia ? confrontoRevisioneNuovo(p, catalogo, fascia) : null;
  const proposta = conf ? conf.proposta : 'senza_confronto';
  if (REVISIONE_SOST.righe.some(function(r) { return r.presidio_id === pid; })) return; // doppio tocco
  REVISIONE_SOST.righe.push({ presidio_id: pid, proposta: proposta, conf: conf, scelta: proposta === 'senza_confronto' ? 'da_decidere' : proposta });
  disegnaRevisioniTecnico();
}
function togliRevisioneTecnico(i) {
  leggiScelteRevisioniTecnico();
  REVISIONE_SOST.righe.splice(i, 1);
  disegnaRevisioniTecnico();
}

// Colonne per l'insert della scheda (js/11): vuoto senza sql/369, senza righe o se non completato
function campiRevisioniScheda(impossibilitato) {
  if (REVISIONE_SOST.attivo !== true || impossibilitato || !REVISIONE_SOST.righe.length) return {};
  leggiScelteRevisioniTecnico();
  return { revisioni_presidi: REVISIONE_SOST.righe.map(function(r) {
    return { presidio_id: r.presidio_id, proposta: r.proposta, scelta: SCELTE_REVISIONE[r.scelta] ? r.scelta : 'da_decidere' };
  }) };
}
function azzeraRevisioniTecnico() {
  REVISIONE_SOST.righe = []; REVISIONE_SOST.presidi = {};
  const box = ge('tc-revisioni');
  if (box) { box.innerHTML = ''; box.style.display = 'none'; }
}

if (typeof buildRiep === 'function') {
  const buildRiepPrimaF2214 = buildRiep;
  // eslint-disable-next-line no-global-assign
  buildRiep = function() {
    const r = buildRiepPrimaF2214.apply(this, arguments);
    mostraRevisioniTecnico().catch(function(e) { console.warn('Estintori da revisionare:', e); });
    return r;
  };
}

// ── 2. Buono di lavoro e PDF ──────────────────────────────────────────
function revisioniDelBuono(s) {
  return s && Array.isArray(s.revisioni_presidi) ? s.revisioni_presidi.filter(function(x) { return x && x.presidio_id; }) : [];
}
function rigaFuoriRevisioni(s) {
  const l = revisioniDelBuono(s);
  if (!l.length) return null;
  const nome = function(x) { return String(x.presidio || 'Estintore').replace(/^Estintore — /, ''); };
  return { chiave: 'revisione', testo: 'Estintori da revisionare: ' + l.map(function(x) {
    return nome(x) + ' → ' + (x.scelta === 'sostituzione' ? 'sostituzione con un nuovo' : x.scelta === 'revisione' ? 'revisione (ritiro e rientro)' : 'il cliente deve ancora scegliere');
  }).join('; ') + '. Da fatturare o preventivare.' };
}

// Confronto con i prezzi di oggi per gli estintori di un buono (chi vede i prezzi): { presidio_id: confronto }
async function confrontiRevisioniBuono(s, lista) {
  const out = {};
  if (!(typeof canSeePrezzi === 'function' && canSeePrezzi())) return out;
  const [catalogo, fascia, letti] = await Promise.all([
    catalogoRevisioneSostituzione().catch(function() { return []; }),
    fasciaRevisioneCliente(s.cliente_id, s.data_intervento).catch(function() { return null; }),
    leggiABlocchi(lista.map(function(x) { return x.presidio_id; }), function(b) { return db.from('impianti').select('*').in('id', b); }, 80)
  ]);
  if (!fascia) return out;
  (letti.righe || []).forEach(function(p) { out[p.id] = confrontoRevisioneNuovo(p, catalogo, fascia); });
  return out;
}

function htmlVoceRevisione(s, x, conf, puoScegliere) {
  let h = '<div class="buono-revisione" data-pid="' + esc(x.presidio_id) + '" style="background:var(--bg);border-radius:var(--rs);padding:8px;margin-bottom:6px;font-size:12px">' +
    '<div style="font-weight:600;overflow-wrap:anywhere">' + esc(x.presidio || 'Estintore') + '</div>' +
    '<div>Proposta al cliente: ' + testoPropostaRevisione(x.proposta) + '</div>' +
    '<div class="buono-revisione-scelta" style="margin-top:2px">' + testoSceltaRevisione(x) + '</div>';
  if (conf) {
    h += '<div class="buono-revisione-confronto" style="color:var(--m);margin-top:3px">' + testoConfrontoRevisione(conf) + '</div>';
    if (conf.proposta !== 'senza_confronto' && x.proposta !== conf.proposta) {
      h += '<div class="al2 w" style="margin:4px 0 0">⚠️ Con i prezzi di oggi la prima proposta sarebbe la ' + (conf.proposta === 'sostituzione' ? 'sostituzione' : 'revisione') + ' (al cliente è stata proposta prima la ' + (x.proposta === 'sostituzione' ? 'sostituzione' : x.proposta === 'revisione' ? 'revisione' : 'scelta libera') + ').</div>';
    }
  }
  if (puoScegliere) {
    const ordine = ordineScelteRevisione(conf && conf.proposta !== 'senza_confronto' ? conf.proposta : x.proposta);
    const bottoni = ordine.filter(function(k) { return k !== x.scelta; }).map(function(k) {
      return '<button type="button" class="btn sm" data-s="' + esc(s.id) + '" data-p="' + esc(x.presidio_id) + '" data-c="' + k + '" onclick="scegliRevisione(this)">' +
        (k === 'sostituzione' ? '🆕 Il cliente sceglie la sostituzione' : '🔧 Il cliente sceglie la revisione') + '</button>';
    });
    if (x.scelta !== 'da_decidere') bottoni.push('<button type="button" class="btn sm" data-s="' + esc(s.id) + '" data-p="' + esc(x.presidio_id) + '" data-c="da_decidere" onclick="scegliRevisione(this)">🤔 Rimetti da decidere</button>');
    h += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' + bottoni.join('') + '</div>';
  }
  return h + '</div>';
}

async function htmlRevisioniBuono(s, d, prezziVisibili) {
  const lista = revisioniDelBuono(s);
  if (!lista.length || !(await verificaRevisioneSostituzione())) return '';
  const conf = prezziVisibili ? await confrontiRevisioniBuono(s, lista).catch(function() { return {}; }) : {};
  const puo = RUOLI_SCELTA_REVISIONE.includes(ROLE);
  return titoletto('🔧 Estintori da revisionare: revisione o sostituzione (' + lista.length + ')') +
    lista.map(function(x) { return htmlVoceRevisione(s, x, conf[x.presidio_id] || null, puo); }).join('') +
    '<div style="font-size:11px;color:var(--m);margin-top:3px">La scelta del cliente resta scritta nel buono (anche nel PDF). Il confronto usa i prezzi di oggi del catalogo (prodotti con la fascia attiva) nella fascia del cliente: la regola è nelle Regole (soglia ' + String(sogliaRevisionePerc()).replace('.', ',') + '%).</div>';
}

let sceltaRevisioneInCorso = false;
async function scegliRevisione(btn) {
  if (sceltaRevisioneInCorso || !btn) return;
  sceltaRevisioneInCorso = true;
  btn.disabled = true;
  try {
    const { error } = await db.rpc('scegli_revisione_presidio', { p_scheda_id: btn.dataset.s, p_presidio_id: btn.dataset.p, p_scelta: btn.dataset.c });
    if (error) { toast('Scelta non salvata: ' + error.message, 'err'); return; }
    toast(btn.dataset.c === 'da_decidere' ? 'Estintore rimesso «da decidere»' : 'Scelta del cliente scritta nel buono', 'ok');
    if (ge('m-revisioni-decidere') && ge('m-revisioni-decidere').classList.contains('on')) await apriRevisioniDaDecidere();
    if (ge('m-scheda') && ge('m-scheda').classList.contains('on')) await caricaBuonoLavoroScheda(btn.dataset.s);
    if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
  } finally {
    sceltaRevisioneInCorso = false;
    btn.disabled = false;
  }
}

// PDF del buono (sezioniBuonoLavoroPDF): proposta e scelta, niente prezzi
function righePdfRevisioni(s) {
  return revisioniDelBuono(s).map(function(x) {
    const scelta = x.scelta === 'sostituzione' ? 'sostituzione con un estintore nuovo' : x.scelta === 'revisione' ? 'revisione (ritiro e rientro)' : 'da decidere (vi ricontatteremo)';
    const prop = x.proposta === 'sostituzione' ? 'sostituzione con un estintore nuovo (in alternativa la revisione)' : x.proposta === 'revisione' ? 'revisione (in alternativa la sostituzione)' : 'revisione o sostituzione';
    return '- ' + (x.presidio || 'Estintore') + ': proposta ' + prop + '; scelta del cliente: ' + scelta + '.';
  });
}

// ── 3. Rappresentante: estintori con la scelta da decidere ─────────────
function queryRevisioniDaDecidere(q) {
  return q.is('eliminato_il', null).contains('revisioni_presidi', JSON.stringify([{ scelta: 'da_decidere' }]));
}

async function apriRevisioniDaDecidere() {
  let el = ge('m-revisioni-decidere');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg'; el.id = 'm-revisioni-decidere';
    document.body.appendChild(el);
  }
  if (!el.classList.contains('on')) {
    el.innerHTML = '<div class="modal" style="max-width:620px"><div class="mh">🔧 Estintori da revisionare: il cliente deve scegliere <button class="btn sm" onclick="closeM(\'m-revisioni-decidere\')">✕</button></div><div id="mrd-lista"><div class="load">Caricamento...</div></div></div>';
    openM('m-revisioni-decidere');
  }
  const r = await queryRevisioniDaDecidere(db.from('schede_lavoro').select('id,numero,data_intervento,cliente_id,revisioni_presidi,clienti(ragione_sociale)'))
    .order('data_intervento', { ascending: true }).limit(100);
  const box = ge('mrd-lista');
  if (!box) return;
  if (r.error) { box.innerHTML = '<div class="empty">Elenco non disponibile: riprova.</div>'; return; }
  const schede = r.data || [];
  if (!schede.length) { box.innerHTML = '<div class="empty">✅ Nessun estintore in attesa della scelta del cliente.</div>'; return; }
  const blocchi = [];
  for (const s of schede) {
    const lista = revisioniDelBuono(s).filter(function(x) { return x.scelta === 'da_decidere'; });
    if (!lista.length) continue;
    const conf = await confrontiRevisioniBuono(s, lista).catch(function() { return {}; });
    blocchi.push('<div style="padding:8px 0;border-top:0.5px solid var(--bo)"><div style="font-size:13px;font-weight:700;overflow-wrap:anywhere">' + esc((s.clienti && s.clienti.ragione_sociale) || '—') + '</div>' +
      '<div style="font-size:12px;color:var(--m);margin-bottom:4px">Buono' + (s.numero ? ' n. ' + esc(s.numero) : '') + ' del ' + esc(fd(s.data_intervento)) + '</div>' +
      lista.map(function(x) { return htmlVoceRevisione(s, x, conf[x.presidio_id] || null, RUOLI_SCELTA_REVISIONE.includes(ROLE)); }).join('') + '</div>');
  }
  box.innerHTML = '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Il tecnico ha trovato estintori da revisionare e il cliente non ha ancora scelto. Sentilo proponendo per prima l\'opzione indicata, poi scrivi qui la sua scelta: resta nel buono.</div>' +
    listaCorta(blocchi, 5);
}

document.addEventListener('DOMContentLoaded', function() {
  if (typeof registraFonteToccaAMe !== 'function') return;
  registraFonteToccaAMe({
    id: 'revisioni-da-decidere', ruoli: ['rappresentante'], icona: '🔧', priorita: 12,
    titolo: 'Estintori da revisionare: il cliente deve scegliere tra revisione e sostituzione',
    vai: function() { apriRevisioniDaDecidere(); },
    conta: async function() {
      if (!(await verificaRevisioneSostituzione())) return null;
      return numeroTAM(queryRevisioniDaDecidere(contaTAM('schede_lavoro')), 'estintori da revisionare');
    }
  });
});
