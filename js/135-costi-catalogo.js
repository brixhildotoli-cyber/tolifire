// =====================================================================
// js/135-costi-catalogo.js — F16.4: storico dei costi, avviso quando il
// costo di un prodotto cambia oltre la soglia, preventivi da rivalidare
// (piano del titolare; vincoli di Erika del 03/12/2026; database:
// sql/95-ricalcolo-avviso-quando-cambia-costo). Caricare dopo js/134 e
// prima di js/19.
//
// NULLA DI GIÀ FATTO CAMBIA DA SOLO: quando cambia un costo il sito mostra
// solo avvisi e l'elenco dei preventivi da ricontrollare; prezzi di
// preventivi, voci, DDT e fatture restano quelli. Chi vuole aggiorna a mano.
//
// - Editor delle voci del preventivo (Acquisti e titolare): bottone
//   "📦 Dal catalogo" accanto a "+ Aggiungi voce" → finestra m-catalogo-voce:
//   la voce nuova prende descrizione, unità, costo e prezzo cliente del
//   catalogo e ricorda il prodotto (preventivi_voci.prodotto_id). Sotto la
//   voce collegata: "📦 Dal catalogo: codice" e, se il costo di oggi è
//   diverso da quello della voce, l'avviso con "Usa il costo di oggi" (solo
//   se lo preme chi lavora il preventivo).
// - In cima all'editor, se il preventivo è INVIATO e da rivalidare (costo
//   salito, margine con i costi di oggi sotto il minimo; solo preventivi
//   con le regole del margine di sql/92): avviso giallo, nessun blocco.
// - Pagina Catalogo: "📈 Costi" accanto ai prodotti con l'ultimo costo
//   (titolare e Acquisti) → finestra m-storico-costi.
// - Cosa tocca a me (righe registrate in js/46) di Acquisti e titolare:
//   "Costi cambiati oltre il 3%" e "Preventivi da rivalidare" → finestra
//   m-costi-cambiati con "✓ Visto" e "Apri".
// - Titolare, dopo 💾 Salva nella finestra 🏷️ Fasce (js/134): messaggio con
//   la variazione e i preventivi da rivalidare.
// Senza sql/95 (regola variazione_costo_avviso_perc assente): niente
// bottoni, niente righe, nessuna richiesta in più; il sito resta com'era.
// =====================================================================

const RUOLI_COSTI_CAMBIATI = ['titolare', 'commerciale'];

// sql/95 eseguito? Dalla regola variazione_costo_avviso_perc (regole lette
// al login), senza richieste in più.
function costiCatalogoPronti() {
  return !!(typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe && REGOLE_STATO.righe.variazione_costo_avviso_perc);
}

function puoVedereCostiCambiati() {
  return costiCatalogoPronti() && RUOLI_COSTI_CAMBIATI.includes(ROLE);
}

function sogliaAvvisoCosto() {
  const r = typeof REGOLE_STATO !== 'undefined' && REGOLE_STATO.righe ? REGOLE_STATO.righe.variazione_costo_avviso_perc : null;
  const n = r ? Number(r.valore) : NaN;
  return isFinite(n) ? n : 3;
}

function euroCosto(n) {
  return (Number(n) || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}

function percCosto(n, segno) {
  const x = Number(n) || 0;
  return (segno && x > 0 ? '+' : '') + x.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
}

// ── Editor delle voci: "📦 Dal catalogo" ───────────────────────────────
function bottoneCatalogoVociPreventivo(fondo) {
  if (!puoVedereCostiCambiati()) return '';
  return '<button class="btn sm" type="button" onclick="apriCatalogoVocePreventivo(' + (fondo ? 'true' : 'false') + ')" ' +
    'title="La voce prende descrizione, unità, costo e prezzo del catalogo e ricorda il prodotto">📦 Dal catalogo</button>';
}

let catalogoVoceDalFondo = false;

async function apriCatalogoVocePreventivo(fondo) {
  if (!puoVedereCostiCambiati()) return;
  catalogoVoceDalFondo = !!fondo;
  ge('cv-cerca').value = '';
  ge('cv-risultati').innerHTML = '<div style="font-size:13px;color:var(--m);padding:8px 0">Scrivi almeno 2 lettere del codice o della descrizione.</div>';
  openM('m-catalogo-voce');
  setTimeout(function() { const c = ge('cv-cerca'); if (c) c.focus(); }, 50);
  if (typeof loadCatalogo === 'function' && !_catalogo.length) {
    await loadCatalogo();
    if (String(v('cv-cerca') || '').trim().length >= 2) cercaCatalogoVocePreventivo();
  }
}

function cercaCatalogoVocePreventivo() {
  const box = ge('cv-risultati');
  const q = String(v('cv-cerca') || '').toLowerCase().trim();
  if (q.length < 2) {
    box.innerHTML = '<div style="font-size:13px;color:var(--m);padding:8px 0">Scrivi almeno 2 lettere del codice o della descrizione.</div>';
    return;
  }
  if (!_catalogo.length) { box.innerHTML = '<div class="load">Caricamento catalogo...</div>'; return; }
  const trovati = _catalogo.filter(function(p) {
    return String(p.codice || '').toLowerCase().includes(q) || String(p.articolo || '').toLowerCase().includes(q);
  }).slice(0, 30);
  if (!trovati.length) { box.innerHTML = '<div class="empty">Nessun prodotto trovato</div>'; return; }
  box.innerHTML = trovati.map(function(p) {
    const c = typeof costoProdottoFasce === 'function' ? costoProdottoFasce(p) : { costo: 0, fonte: 'listino' };
    return '<div class="cv-riga" data-id="' + esc(p.id) + '" onclick="aggiungiVoceDaCatalogoPreventivo(this.dataset.id)" ' +
      'style="padding:8px 10px;cursor:pointer;font-size:13px;border-bottom:0.5px solid var(--bo)">' +
      '<span style="font-family:monospace;font-size:11px;color:var(--m)">' + esc(p.codice) + '</span> ' + esc(p.articolo) +
      (p.um ? ' <span style="color:var(--m)">(' + esc(p.um) + ')</span>' : '') +
      '<div style="font-size:11px;margin-top:2px;color:' + (c.fonte === 'listino' ? 'var(--a)' : 'var(--m)') + '">Costo ' + euroCosto(c.costo) +
      (c.fonte === 'listino' ? ' (stima dal listino)' : c.fonte === 'servizio' ? ' (voce di servizio)' : ' (ultimo acquisto)') +
      ' · prezzo cliente ' + euroCosto(p.prezzo_cliente) + '</div></div>';
  }).join('');
}

// Unità del catalogo (NR, PZ, KG...) come il menu delle voci (js/18c)
function unitaVoceDaCatalogo(um) {
  const t = String(um || '').trim();
  if (!t) return 'pz';
  if (/^(nr|n|n\.|num|numero)$/i.test(t)) return 'pz';
  const m = typeof unitaMisuraMenuVoce === 'function' ? unitaMisuraMenuVoce(t) : null;
  return m || t.toLowerCase();
}

function aggiungiVoceDaCatalogoPreventivo(id) {
  const p = (_catalogo || []).find(function(x) { return x.id === id; });
  if (!p || typeof vociPreventivoDati === 'undefined') return;
  const c = typeof costoProdottoFasce === 'function' ? costoProdottoFasce(p) : { costo: 0 };
  registraStatoUndoPreventivo('catalogo-' + Date.now());
  vociPreventivoDati.push({
    id: null,
    _chiave: 'nuova-' + Date.now() + '-' + Math.random().toString(36).slice(2),
    categoria: Number(p.minuti_lavoro) > 0 ? 'servizio' : 'materiale',
    descrizione: p.articolo || '',
    unita_misura: unitaVoceDaCatalogo(p.unita_prezzo || p.um),
    quantita: 1,
    quantita_um: '',
    costo_unitario: Math.round((Number(c.costo) || 0) * 100) / 100,
    prezzo_unitario: Number(p.prezzo_cliente) || 0,
    prodotto_id: p.id,
    ...(typeof scontoAcquistiEditorDisponibile !== 'undefined' && scontoAcquistiEditorDisponibile ? { sconto_acquisti_perc: 0 } : {})
  });
  prodottiVociPreventivo[p.id] = p;
  closeM('m-catalogo-voce');
  disegnaVociPreventivo();
  if (catalogoVoceDalFondo && typeof restaSuiBottoniFondoPreventivo === 'function') restaSuiBottoniFondoPreventivo();
  toast('Voce aggiunta dal catalogo: controlla quantità e prezzo, poi salva', 'ok');
}

// ── Editor delle voci: prodotti collegati e rivalidazione ──────────────
let prodottiVociPreventivo = {};   // id prodotto -> riga del catalogo
let rivalidazioneEditorPreventivo = null;

const COLONNE_PRODOTTO_VOCE = 'id,codice,articolo,um,unita_prezzo,listino_base,prezzo_cliente,costo_ultimo,costo_ultimo_il,minuti_lavoro,materiale_costo,fascia_attiva';

async function caricaCostiVociPreventivo(idPreventivo) {
  rivalidazioneEditorPreventivo = null;
  if (!puoVedereCostiCambiati() || !idPreventivo || typeof vociPreventivoDati === 'undefined') return false;
  const ids = Array.from(new Set(vociPreventivoDati.map(function(x) { return x.prodotto_id; }).filter(Boolean)));
  if (!ids.length) return false;
  const [prodotti, riv] = await Promise.all([
    db.from('prodotti_catalogo').select(COLONNE_PRODOTTO_VOCE).in('id', ids),
    db.rpc('rivalidazione_preventivo', { p_preventivo: idPreventivo })
  ]);
  if (idPreventivo !== currentPreventivoId) return false;
  if (!prodotti.error) (prodotti.data || []).forEach(function(p) { prodottiVociPreventivo[p.id] = p; });
  else console.warn('Costi dei prodotti delle voci:', prodotti.error.message);
  if (!riv.error) rivalidazioneEditorPreventivo = riv.data || null;
  else console.warn('Rivalidazione del preventivo:', riv.error.message);
  return true;
}

// Riga sotto la voce presa dal catalogo (js/18c disegnaVociPreventivo)
function htmlProdottoVocePreventivo(voce, indice) {
  if (!voce || !voce.prodotto_id || !puoVedereCostiCambiati()) return '';
  const p = prodottiVociPreventivo[voce.prodotto_id];
  let h = '<div class="pvv-prodotto-catalogo" style="font-size:12px;margin:-4px 0 10px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
    '<span class="bx bblue" style="font-size:10px">📦 Dal catalogo' + (p ? ': ' + esc(p.codice) : '') + '</span>';
  if (p && Number(p.costo_ultimo) > 0 && Math.abs(Number(p.costo_ultimo) - (Number(voce.costo_unitario) || 0)) >= 0.005) {
    const sale = Number(p.costo_ultimo) > (Number(voce.costo_unitario) || 0);
    h += '<span style="color:' + (sale ? '#854F0B' : 'var(--m)') + '">' + (sale ? '⚠️ Costo salito' : 'Costo sceso') + ': oggi ' + euroCosto(p.costo_ultimo) +
      (p.costo_ultimo_il ? ' (dal ' + fd(String(p.costo_ultimo_il).slice(0, 10)) + ')' : '') + ', nella voce ' + euroCosto(voce.costo_unitario) + '</span>' +
      (vociPreventivoBloccate ? '' : '<button class="btn sm" type="button" onclick="usaCostoDiOggiVocePreventivo(' + indice + ')">Usa il costo di oggi</button>');
  }
  return h + '</div>';
}

function usaCostoDiOggiVocePreventivo(indice) {
  const voce = vociPreventivoDati[indice];
  const p = voce && prodottiVociPreventivo[voce.prodotto_id];
  if (!p || !(Number(p.costo_ultimo) > 0)) return;
  aggiornaCampoVocePreventivo(indice, 'costo_unitario', Math.round(Number(p.costo_ultimo) * 100) / 100);
  disegnaVociPreventivo();
  toast('Costo aggiornato nella voce: controlla il prezzo e salva', 'ok');
}

// Avviso in cima all'editor (js/18c disegnaVociPreventivo)
function htmlRivalidazionePreventivo() {
  const r = rivalidazioneEditorPreventivo;
  if (!puoVedereCostiCambiati() || !r || !r.da_rivalidare || r.preventivo_id !== currentPreventivoId) return '';
  const prodotti = (r.prodotti_saliti || []).map(function(x) {
    return esc(x.codice) + ' (voce ' + euroCosto(x.costo_voce) + ' → oggi ' + euroCosto(x.costo_oggi) + ')';
  }).join(', ');
  return '<div class="al2 w pvv-da-rivalidare" style="margin-bottom:14px;font-size:13px">' +
    '<b>🔁 Preventivo da rivalidare.</b> Dopo l\'invio è salito il costo di: ' + prodotti + '. ' +
    'Con i costi di oggi il margine dopo la provvigione sarebbe <b>' + percCosto(r.margine_oggi_perc) + '</b> (era ' + percCosto(r.margine_perc) +
    ', minimo ' + percCosto(r.soglia) + '). Il preventivo non è cambiato: se serve fai una revisione o chiedi lo sblocco al titolare.</div>';
}

if (typeof renderCostiPreventivo === 'function') {
  const renderCostiPreventivoSenzaCosti = renderCostiPreventivo;
  // eslint-disable-next-line no-global-assign
  renderCostiPreventivo = async function() {
    const esito = await renderCostiPreventivoSenzaCosti.apply(this, arguments);
    try {
      if (await caricaCostiVociPreventivo(currentPreventivoId)) disegnaVociPreventivo();
    } catch (e) { console.warn('Costi del catalogo nelle voci:', e); }
    return esito;
  };
}

// ── Catalogo: storico dei costi di un prodotto ─────────────────────────
function bottoneStoricoCostiProdotto(p) {
  if (!puoVedereCostiCambiati() || !p || p.costo_ultimo === null || p.costo_ultimo === undefined) return '';
  return ' <button class="btn sm" type="button" data-id="' + esc(p.id) + '" onclick="apriStoricoCostiProdotto(this.dataset.id)">📈 Costi</button>';
}

const NOMI_ORIGINE_COSTO = { catalogo: 'catalogo', editor: 'editor del database', arrivo_merce: 'arrivo della merce', import: 'import' };

async function apriStoricoCostiProdotto(id) {
  if (!puoVedereCostiCambiati()) return;
  const p = (_catalogo || []).find(function(x) { return x.id === id; });
  ge('sc-titolo').textContent = p ? p.codice + ' — ' + p.articolo : '';
  const box = ge('sc-contenuto');
  box.innerHTML = '<div class="load">Caricamento...</div>';
  openM('m-storico-costi');
  const { data, error } = await db.from('storico_costi')
    .select('costo_prima,costo,variazione_perc,oltre_soglia,origine,utente_nome,creato_il,visto_il,visto_da_nome')
    .eq('prodotto_id', id).order('creato_il', { ascending: false }).limit(50);
  if (error) { box.innerHTML = '<div class="al2 e">Errore: ' + esc(error.message) + '</div>'; return; }
  if (!(data || []).length) {
    box.innerHTML = '<div class="empty">Nessun cambio registrato: lo storico parte dall\'aggiornamento del database.</div>';
    return;
  }
  box.innerHTML = '<div class="tw"><table style="font-size:12px"><thead><tr><th>Data</th><th style="text-align:right">Prima</th>' +
    '<th style="text-align:right">Costo</th><th style="text-align:right">Variazione</th><th>Da</th></tr></thead><tbody>' +
    data.map(function(r) {
      return '<tr><td style="white-space:nowrap">' + fd(String(r.creato_il).slice(0, 10)) + '</td>' +
        '<td style="text-align:right;white-space:nowrap">' + (r.costo_prima === null ? '—' : euroCosto(r.costo_prima)) + '</td>' +
        '<td style="text-align:right;white-space:nowrap"><b>' + euroCosto(r.costo) + '</b></td>' +
        '<td style="text-align:right;white-space:nowrap' + (r.oltre_soglia ? ';color:#854F0B;font-weight:600' : '') + '">' +
        (r.variazione_perc === null ? '—' : percCosto(r.variazione_perc, true)) + (r.oltre_soglia ? ' ⚠️' : '') + '</td>' +
        '<td>' + esc(r.utente_nome || NOMI_ORIGINE_COSTO[r.origine] || r.origine) +
        (r.visto_il ? '<div style="font-size:11px;color:var(--m)">visto da ' + esc(r.visto_da_nome || '—') + '</div>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
}

// ── Cosa tocca a me (righe in js/46) e finestra dei costi cambiati ─────
async function leggiAvvisiCosti() {
  if (!puoVedereCostiCambiati()) return null;
  const { data, error } = await db.rpc('avvisi_costi');
  if (error) { console.warn('Avvisi dei costi:', error.message); return null; }
  return data || { variazioni: [] };
}

async function leggiPreventiviDaRivalidare() {
  if (!puoVedereCostiCambiati()) return null;
  const { data, error } = await db.rpc('preventivi_da_rivalidare');
  if (error) { console.warn('Preventivi da rivalidare:', error.message); return null; }
  return data || [];
}

async function contaCostiCambiatiTAM(giro) {
  if (!puoVedereCostiCambiati()) return null;
  const a = giro ? await giro.memo('avvisi-costi', leggiAvvisiCosti) : await leggiAvvisiCosti();
  return a ? (a.variazioni || []).length : null;
}

async function contaPreventiviDaRivalidareTAM(giro) {
  if (!puoVedereCostiCambiati()) return null;
  const r = giro ? await giro.memo('preventivi-da-rivalidare', leggiPreventiviDaRivalidare) : await leggiPreventiviDaRivalidare();
  return r ? r.length : null;
}

async function apriCostiCambiati() {
  if (!puoVedereCostiCambiati()) return;
  const box = ge('cc-contenuto');
  box.innerHTML = '<div class="load">Caricamento...</div>';
  openM('m-costi-cambiati');
  const [a, r] = await Promise.all([leggiAvvisiCosti(), leggiPreventiviDaRivalidare()]);
  if (!a || !r) { box.innerHTML = '<div class="al2 e">Avvisi dei costi non letti: riprova tra poco.</div>'; return; }
  const soglia = a.soglia !== undefined ? Number(a.soglia) : sogliaAvvisoCosto();
  let h = '<div style="font-size:14px;font-weight:700;margin-bottom:6px">📈 Costi cambiati oltre il ' + String(soglia).replace('.', ',') + '%</div>';
  if (!(a.variazioni || []).length) {
    h += '<div style="font-size:13px;color:var(--m);margin-bottom:14px">Nessun costo cambiato da vedere.</div>';
  } else {
    h += (a.variazioni || []).map(function(x) {
      return '<div class="card" style="margin-bottom:8px;padding:10px">' +
        '<div style="font-size:13px"><span style="font-family:monospace;font-size:11px;color:var(--m)">' + esc(x.codice) + '</span> ' + esc(x.articolo || '') + '</div>' +
        '<div style="font-size:13px;margin-top:3px">' + (x.costo_prima === null ? '' : euroCosto(x.costo_prima) + ' → ') + '<b>' + euroCosto(x.costo) + '</b> ' +
        '<b style="color:#854F0B">' + percCosto(x.variazione_perc, true) + '</b>' +
        ' <span style="color:var(--m);font-size:12px">il ' + fd(String(x.creato_il).slice(0, 10)) + (x.utente_nome ? ', ' + esc(x.utente_nome) : '') + '</span></div>' +
        '<div style="font-size:12px;color:var(--m);margin-top:3px">' +
        (x.fascia_attiva ? 'Fasce del catalogo già ricalcolate dal costo nuovo. ' : 'Prezzi del catalogo invariati (prodotto senza fascia). ') +
        (Number(x.preventivi_inviati) ? x.preventivi_inviati + ' preventiv' + (Number(x.preventivi_inviati) === 1 ? 'o inviato lo contiene' : 'i inviati lo contengono') + '.' : 'Nessun preventivo inviato lo contiene.') +
        '</div>' +
        '<button class="btn sm" type="button" style="margin-top:6px" data-id="' + esc(x.id) + '" onclick="segnaCostoVisto(this)">✓ Visto</button></div>';
    }).join('');
  }
  h += '<div style="font-size:14px;font-weight:700;margin:14px 0 6px">🔁 Preventivi da rivalidare</div>';
  if (!r.length) {
    h += '<div style="font-size:13px;color:var(--m)">Nessun preventivo inviato sotto il margine minimo con i costi di oggi.</div>';
  } else {
    h += '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Preventivi inviati e non ancora accettati: con i costi di oggi il margine dopo la provvigione scende sotto il minimo. Il preventivo non è cambiato: aprilo e decidi (revisione o sblocco del titolare).</div>' +
      r.map(function(x) {
        return '<div class="card" style="margin-bottom:8px;padding:10px">' +
          '<div style="font-size:13px"><b>N. ' + esc(String(x.numero || '')) + (Number(x.revisione) > 0 ? ' R' + x.revisione : '') + '</b> ' + esc(x.cliente || '') + '</div>' +
          '<div style="font-size:13px;margin-top:3px">Margine ' + percCosto(x.margine_perc) + ' → <b style="color:#854F0B">' + percCosto(x.margine_oggi_perc) + '</b> con i costi di oggi (minimo ' + percCosto(x.soglia) + ')</div>' +
          '<div style="font-size:12px;color:var(--m);margin-top:3px">' + (x.prodotti_saliti || []).map(function(pr) {
            return esc(pr.codice) + ': ' + euroCosto(pr.costo_voce) + ' → ' + euroCosto(pr.costo_oggi);
          }).join(' · ') + '</div>' +
          '<button class="btn sm" type="button" style="margin-top:6px" data-id="' + esc(x.preventivo_id) + '" onclick="apriPreventivoDaRivalidare(this.dataset.id)">Apri</button></div>';
      }).join('');
  }
  box.innerHTML = h;
}

async function segnaCostoVisto(bottone) {
  const id = bottone && bottone.dataset.id;
  if (!id) return;
  bottone.disabled = true;
  const { error } = await db.rpc('segna_variazione_costo_vista', { p_id: id });
  if (error) { bottone.disabled = false; toast('Errore: ' + error.message, 'err'); return; }
  toast('Avviso segnato come visto', 'ok');
  await apriCostiCambiati();
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}

function apriPreventivoDaRivalidare(id) {
  closeM('m-costi-cambiati');
  openPreventivoDetail(id);
}

// ── Titolare: dopo il salvataggio del costo (finestra 🏷️ Fasce, js/134) ─
async function avvisoDopoCambioCosto(prodotto, costoNuovo) {
  if (!puoVedereCostiCambiati() || !prodotto) return;
  const prima = Number(prodotto.costo_ultimo);
  const dopo = Number(costoNuovo);
  if (costoNuovo === null || costoNuovo === undefined || !(prima > 0) || Math.abs(dopo - prima) < 0.00005) return;
  const variazione = Math.round((dopo - prima) * 10000 / prima) / 100;
  if (Math.abs(variazione) <= sogliaAvvisoCosto()) return;
  const r = await leggiPreventiviDaRivalidare();
  const n = (r || []).filter(function(x) { return (x.prodotti_saliti || []).some(function(pr) { return pr.prodotto_id === prodotto.id; }); }).length;
  toast('Costo ' + percCosto(variazione, true) + ': avviso ad Acquisti' + (n ? '; ' + n + ' preventiv' + (n === 1 ? 'o inviato da rivalidare' : 'i inviati da rivalidare') : '') + ' (Cosa tocca a me)', variazione > 0 ? 'err' : 'ok');
}
