// ── F20.7 Giornale di cantiere semplice (sql/175, decisione D15) ─────────
// Scelte di Erika del 01/12:
//   1. CAPOSQUADRA: il capo tecnico (o il titolare) lo sceglie con la spunta
//      «caposquadra» su un tecnico nel riquadro «👷 Squadra e mezzi del
//      giorno» (js/33): al massimo uno per giorno (imposta_caposquadra_giorno).
//      Se nessuno è scelto il giornale lo scrive il capo tecnico come oggi.
//   2. Il caposquadra scrive il giornale dal TELEFONO, nella sua dashboard
//      (riquadro «📓 Giornale di cantiere» sopra «🏗️ I miei cantieri»):
//      presenti della squadra, ore, lavorazione, lavori fatti, problemi e
//      note; solo oggi e ieri (salva_giornale_caposquadra). Il giorno entra
//      «⏳ da confermare». Senza rete va nella coda di invio di F15.11 (js/57,
//      tipo giornale_caposquadra) e parte da solo quando torna la rete.
//      Il giornale di ieri che manca si vede in rosso (si può ancora fare).
//   3. Il capo tecnico (o il titolare) lo CONFERMA (conferma_giornale_
//      cantiere) o lo CORREGGE con la finestra di sempre (js/35: correggere e
//      salvare = confermare). Il giornale scritto da lui è confermato subito.
//   4. Le ore da confermare NON contano: il database non le fa leggere
//      (policy di sql/175), quindi js/35 (confronti) e js/49 (Ore cantiere)
//      non cambiano; qui si vedono a parte con «⏳ N giornali da confermare»
//      e il bottone per confermarli (scheda Cantiere, Ore cantiere, Cosa tocca
//      a me di capo tecnico e titolare).
// Riepilogo per lavorazione nel riquadro delle ore (js/35): «Porte: previste
// 12 h, effettive 15 h».
// Senza sql/175 (giornale_caposquadra_attivo assente) non compare niente.

const GCAPO = { attivo: null, elenco: null, commessaId: null, miei: [], modulo: null, tutti: null };
const RUOLI_GIORNALE_CAPOSQUADRA = ['titolare', 'capo_tecnico', 'tecnico'];
const RUOLI_CONFERMANO_GIORNALE = ['titolare', 'capo_tecnico'];

async function verificaGiornaleCaposquadraDisponibile() {
  if (GCAPO.attivo !== null) return GCAPO.attivo;
  if (typeof ROLE === 'undefined' || !ROLE) return false;   // prima dell'accesso non si decide
  if (!RUOLI_GIORNALE_CAPOSQUADRA.includes(ROLE)) { GCAPO.attivo = false; return false; }
  try {
    const { data, error } = await db.rpc('giornale_caposquadra_attivo');
    if (!error) GCAPO.attivo = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883') GCAPO.attivo = false;   // sql/175 non c'è
    else { console.warn('Giornale del caposquadra:', error.message); return false; }      // errore passeggero: si riprova
  } catch (e) { return false; }
  return GCAPO.attivo;
}

function oreGcapo(n) {
  if (typeof testoOre === 'function') return testoOre(n);
  return (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('it-IT') + ' h';
}
function giornoGcapo(iso) {
  return new Date(String(iso).slice(0, 10) + 'T00:00:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
}
function quandoGcapo(ts) {
  return ts ? new Date(ts).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
}

// ════════════════════════════════════════════════════════════════════
// 1. Caposquadra nella squadra del giorno (ufficio, js/33)
// ════════════════════════════════════════════════════════════════════
function puoSceglierCaposquadra(commessa, data) {
  if (ROLE === 'titolare') return true;
  if (ROLE !== 'capo_tecnico' || (typeof commessaAperta === 'function' && !commessaAperta(commessa))) return false;
  const ieri = typeof aggiungiGiorniISO === 'function' ? aggiungiGiorniISO(dataLocaleISO(), -1) : dataLocaleISO();
  return data >= ieri;
}

if (typeof htmlGiornoSquadra === 'function') {
  const htmlGiornoSquadraSenzaCaposquadra = htmlGiornoSquadra;
  // eslint-disable-next-line no-global-assign
  htmlGiornoSquadra = function(s, g) {
    const html = htmlGiornoSquadraSenzaCaposquadra.apply(this, arguments);
    try {
      if (GCAPO.attivo !== true || !g || !g.id) return html;
      const extra = '<div data-sq-caposquadra="' + esc(g.id) + '"></div>';
      const i = html.lastIndexOf('</div>');
      return i < 0 ? html + extra : html.slice(0, i) + extra + html.slice(i);
    } catch (e) { return html; }
  };
}

async function caricaCaposquadraSquadra(s) {
  if (!s || GCAPO.attivo !== true) return;
  const ids = (s.giorni || []).map(function(g) { return g.id; });
  if (!ids.length) return;
  const { data, error } = await db.from('commesse_squadra_persone').select('giorno_id, utente_id').eq('caposquadra', true).in('giorno_id', ids);
  if (typeof squadraAperta !== 'undefined' && squadraAperta !== s) return;
  if (error) { console.warn('Caposquadra:', error.message); return; }
  const capo = {};
  (data || []).forEach(function(r) { capo[r.giorno_id] = r.utente_id; });
  (s.giorni || []).forEach(function(g) {
    const el = document.querySelector('[data-sq-caposquadra="' + g.id + '"]');
    if (!el) return;
    const tecnici = (g.commesse_squadra_persone || []).map(function(p) {
      return p.utente_id ? (s.utenti || []).find(function(u) { return u.id === p.utente_id; }) : null;
    }).filter(function(u) { return u && u.ruolo === 'tecnico'; });
    if (!tecnici.length) { el.innerHTML = ''; return; }
    const scelto = capo[g.id] || null;
    const nome = function(u) { return typeof nomeUtenteSquadra === 'function' ? nomeUtenteSquadra(u) : [u.nome, u.cognome].filter(Boolean).join(' '); };
    if (puoSceglierCaposquadra(s.commessa, g.data)) {
      el.innerHTML = '<div style="font-size:12px;margin-top:6px">📓 <b>Caposquadra</b> <span style="color:var(--m)">(scrive il giornale dal telefono; nessuno = lo scrivi tu)</span>:' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:3px">' + tecnici.map(function(u) {
          return '<label style="display:flex;gap:4px;align-items:center"><input type="checkbox" data-giorno="' + esc(g.id) + '" data-utente="' + esc(u.id) + '"' +
            (u.id === scelto ? ' checked' : '') + ' onchange="salvaCaposquadraGiorno(this)"> ' + esc(nome(u)) + '</label>';
        }).join('') + '</div></div>';
    } else {
      const u = scelto && tecnici.find(function(x) { return x.id === scelto; });
      el.innerHTML = u ? '<div style="font-size:12px;margin-top:6px">📓 Caposquadra: <b>' + esc(nome(u)) + '</b></div>' : '';
    }
  });
}

async function salvaCaposquadraGiorno(el) {
  if (!el) return;
  const utente = el.checked ? el.dataset.utente : null;
  el.disabled = true;
  const { error } = await db.rpc('imposta_caposquadra_giorno', { p_giorno_id: el.dataset.giorno, p_utente_id: utente });
  el.disabled = false;
  if (error) { el.checked = !el.checked; toast('Caposquadra non salvato: ' + error.message, 'err'); return; }
  toast(utente ? 'Caposquadra scelto ✓: scrive il giornale dal telefono, poi lo confermi tu' : 'Caposquadra tolto: il giornale lo scrivi tu', 'ok');
  if (typeof squadraAperta !== 'undefined' && squadraAperta) await caricaCaposquadraSquadra(squadraAperta);
}

if (typeof caricaSquadraCantiere === 'function') {
  const caricaSquadraCantiereSenzaCaposquadra = caricaSquadraCantiere;
  // eslint-disable-next-line no-global-assign
  caricaSquadraCantiere = async function() {
    await verificaGiornaleCaposquadraDisponibile();
    const esito = await caricaSquadraCantiereSenzaCaposquadra.apply(this, arguments);
    try { if (typeof squadraAperta !== 'undefined') await caricaCaposquadraSquadra(squadraAperta); } catch (e) { console.warn('Caposquadra:', e); }
    return esito;
  };
}

// ════════════════════════════════════════════════════════════════════
// 2. Telefono del caposquadra (dashboard del tecnico)
// ════════════════════════════════════════════════════════════════════
function chiaveCodaGiornale(giornoId) { return 'giornale_caposquadra:' + giornoId; }

async function voceCodaGiornale(giornoId) {
  if (typeof codaPrendi !== 'function' || typeof utenteCoda !== 'function') return null;
  try {
    const v = await codaPrendi(chiaveCodaGiornale(giornoId));
    const u = utenteCoda();
    return v && u && v.utente_id === u.id ? v : null;
  } catch (e) { return null; }
}

async function caricaGiornaleCaposquadraDashboard() {
  if (ROLE !== 'tecnico' || !(await verificaGiornaleCaposquadraDisponibile())) return;
  const dopo = ge('tec-miei-cantieri');
  let box = ge('tec-giornale-caposquadra');
  if (!box) {
    if (!dopo || !dopo.parentNode) return;
    box = document.createElement('div');
    box.id = 'tec-giornale-caposquadra';
    dopo.parentNode.insertBefore(box, dopo);
  }
  const { data, error } = await db.rpc('miei_giornali_caposquadra');
  if (error) { if (!['PGRST202', '42883'].includes(error.code)) console.warn('Giornale del caposquadra:', error.message); box.innerHTML = ''; return; }
  GCAPO.miei = data || [];
  if (!GCAPO.miei.length) { box.innerHTML = ''; return; }
  const righe = [];
  for (const g of GCAPO.miei) righe.push(await htmlGiornoCaposquadra(g));
  box.innerHTML = '<div class="tec-sec-title"><h2>📓 Giornale di cantiere</h2><span class="tec-badge">' + GCAPO.miei.length + '</span></div>' +
    '<div class="card" style="border-left:3px solid #378ADD" data-giornale-caposquadra>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Sei il caposquadra: scrivi presenti, ore e lavori del giorno. Il capo tecnico li conferma.</div>' +
    righe.join('') + '</div>';
}

async function htmlGiornoCaposquadra(g) {
  const gi = g.giornale;
  const inCoda = await voceCodaGiornale(g.giorno_id);
  let stato, bottone = '';
  if (inCoda) {
    stato = inCoda.stato === 'errore'
      ? '<span class="bx berr">⚠️ Non inviato: ' + esc(inCoda.errore || '') + '</span>'
      : '<span class="bx bwarn">📤 Salvato sul telefono: parte quando torna la rete</span>';
    bottone = '✏️ Modifica';
  } else if (!gi) {
    stato = g.oggi ? '<span class="bx bwarn">Da compilare</span>' : '<span class="bx berr">⚠️ Manca il giornale di ieri: compilalo ora</span>';
    bottone = '📓 Compila il giornale';
  } else if (gi.stato === 'da_confermare') {
    stato = '<span class="bx bwarn">⏳ Da confermare dal capo tecnico</span>';
    bottone = '✏️ Modifica';
  } else {
    stato = '<span class="bx bok">✅ Confermato' + (gi.confermato_da_nome ? ' da ' + esc(gi.confermato_da_nome) : '') + '</span>';
  }
  if (g.chiusa) bottone = '';
  return '<div class="gnc-giorno" data-giorno-caposquadra="' + esc(g.giorno_id) + '">' +
    '<div style="font-size:14px;font-weight:700">📅 ' + (g.oggi ? 'Oggi' : 'Ieri') + ' · <span style="text-transform:capitalize">' + esc(giornoGcapo(g.data)) + '</span></div>' +
    '<div style="font-size:13px">🏗️ <b>' + esc(g.cliente || 'Cliente') + '</b> · commessa ' + esc(g.codice || '') + '</div>' +
    '<div style="margin-top:4px">' + stato + '</div>' +
    (bottone ? '<button type="button" class="btn p sq-azione" style="margin-top:6px" data-giorno="' + esc(g.giorno_id) + '" onclick="apriGiornaleCaposquadra(this.dataset.giorno)">' + bottone + '</button>' : '') +
    '</div>';
}

if (typeof caricaMieiCantieriDashboard === 'function') {
  const caricaMieiCantieriDashboardSenzaGiornale = caricaMieiCantieriDashboard;
  // eslint-disable-next-line no-global-assign
  caricaMieiCantieriDashboard = async function() {
    const esito = await caricaMieiCantieriDashboardSenzaGiornale.apply(this, arguments);
    try { await caricaGiornaleCaposquadraDashboard(); } catch (e) { console.warn('Giornale del caposquadra:', e); }
    return esito;
  };
}

// ── Finestra del caposquadra ──────────────────────────────────────────
function finestraGiornaleCaposquadra() {
  let m = ge('m-giornale-caposquadra');
  if (!m) {
    m = document.createElement('div');
    m.className = 'mbg';
    m.id = 'm-giornale-caposquadra';
    document.body.appendChild(m);
  }
  return m;
}

function rigaGcapo(p, lav) {
  return { tipo: p.tipo, id: p.id, nome: p.nome, presente: true, persone: 1, lavorazione: lav, ore: typeof ORE_PROPOSTE_GIORNALE !== 'undefined' ? ORE_PROPOSTE_GIORNALE : 8 };
}

async function apriGiornaleCaposquadra(giornoId) {
  const g = (GCAPO.miei || []).find(function(x) { return x.giorno_id === giornoId; });
  if (!g) return;
  const lavorazioni = g.lavorazioni || [];
  const lavDefault = lavorazioni.length === 1 ? lavorazioni[0].id : (lavorazioni.length ? '' : '__altro');
  const nomeDi = function(tipo, id) {
    const p = (g.squadra || []).find(function(x) { return x.tipo === tipo && x.id === id; });
    return p ? p.nome : 'Persona';
  };
  const inCoda = await voceCodaGiornale(giornoId);
  const fonte = inCoda ? { ore: inCoda.parametri.p_ore, lavori_fatti: inCoda.parametri.p_lavori_fatti, note: inCoda.parametri.p_note }
    : (g.giornale && g.giornale.stato === 'da_confermare' ? g.giornale : null);
  let righe;
  if (fonte) {
    righe = (fonte.ore || []).map(function(o) {
      const tipo = o.utente_id ? 'utente' : 'sub';
      const id = o.utente_id || o.subappaltatore_id;
      return { tipo: tipo, id: id, nome: nomeDi(tipo, id), presente: true, persone: Number(o.persone) || 1, lavorazione: o.lavorazione_id || '__altro', ore: Number(o.ore) };
    });
    (g.squadra || []).forEach(function(p) {
      if (!righe.some(function(r) { return r.tipo === p.tipo && r.id === p.id; })) righe.push(Object.assign(rigaGcapo(p, lavDefault), { presente: false }));
    });
  } else {
    righe = (g.squadra || []).map(function(p) { return rigaGcapo(p, lavDefault); });
  }
  GCAPO.modulo = { giorno: g, righe: righe };
  const m = finestraGiornaleCaposquadra();
  m.innerHTML = '<div class="modal" style="max-width:560px"><button class="x" onclick="closeM(\'m-giornale-caposquadra\')">×</button>' +
    '<h3>📓 Giornale di ' + (g.oggi ? 'oggi' : 'ieri') + '</h3>' +
    '<div style="font-size:13px;color:var(--m);margin-bottom:8px"><span style="text-transform:capitalize">' + esc(giornoGcapo(g.data)) + '</span> · ' + esc(g.cliente || '') + ' · commessa ' + esc(g.codice || '') + '</div>' +
    '<div style="font-size:13px;font-weight:700;margin:6px 0 4px">👷 Presenti e ore</div>' +
    '<div id="gcs-righe"></div>' +
    '<div id="gcs-totale" style="font-size:13px;font-weight:700;margin:6px 0"></div>' +
    '<label style="display:block;font-size:13px;font-weight:700;margin-top:8px">Lavori fatti</label>' +
    '<textarea id="gcs-lavori" rows="3" maxlength="4000" style="width:100%" placeholder="es. posate 4 porte REI al piano terra"></textarea>' +
    '<label style="display:block;font-size:13px;font-weight:700;margin-top:8px">⚠️ Problemi e note</label>' +
    '<textarea id="gcs-note" rows="2" maxlength="2000" style="width:100%" placeholder="es. manca un maniglione, arriva domani"></textarea>' +
    (typeof FERMI !== 'undefined' && FERMI.attivo === true ? '<div style="font-size:12px;color:var(--m);margin-top:6px">Non si è potuto lavorare? Usa anche <b>🛑 Fermo</b> nel giorno di cantiere.</div>' : '') +
    '<div id="gcs-avviso"></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeM(\'m-giornale-caposquadra\')">Annulla</button>' +
    '<button class="btn p" id="gcs-salva" onclick="salvaGiornaleCaposquadra()">Invia il giornale</button></div></div>';
  ge('gcs-lavori').value = (fonte && fonte.lavori_fatti) || '';
  ge('gcs-note').value = (fonte && fonte.note) || '';
  disegnaRigheGcapo();
  openM('m-giornale-caposquadra');
}

function disegnaRigheGcapo() {
  const m = GCAPO.modulo;
  const box = ge('gcs-righe');
  if (!m || !box) return;
  const lavorazioni = m.giorno.lavorazioni || [];
  const opzioni = function(scelta) {
    return (lavorazioni.length ? '<option value=""' + (!scelta ? ' selected' : '') + '>— scegli la lavorazione —</option>' : '') +
      lavorazioni.map(function(l) { return '<option value="' + esc(l.id) + '"' + (scelta === l.id ? ' selected' : '') + '>' + esc(l.nome) + '</option>'; }).join('') +
      '<option value="__altro"' + (scelta === '__altro' ? ' selected' : '') + '>Altro (non in elenco)</option>';
  };
  box.innerHTML = m.righe.map(function(r, i) {
    const prima = m.righe.findIndex(function(x) { return x.tipo === r.tipo && x.id === r.id; }) === i;
    return '<div class="gnc-riga" data-gcs-riga="' + i + '">' +
      '<div class="gnc-riga-chi"><label style="display:flex;gap:6px;align-items:center;font-weight:600;min-width:0">' +
        (prima ? '<input type="checkbox"' + (r.presente ? ' checked' : '') + ' onchange="aggiornaRigaGcapo(' + i + ', \'presente\', this.checked)">' : '<span style="color:var(--m)">↳</span>') +
        '<span style="overflow-wrap:anywhere">' + esc(r.nome) + (r.tipo === 'sub' ? ' <span style="font-size:11px;font-weight:400;color:var(--m)">subappaltatore</span>' : '') + '</span></label>' +
        (!prima ? '<button type="button" class="btn sm" title="Togli la riga" aria-label="Togli la riga" onclick="togliRigaGcapo(' + i + ')">✕</button>' : '') + '</div>' +
      (r.presente ? '<div class="gnc-riga-dati">' +
        '<select class="gnc-riga-lav" aria-label="Lavorazione" onchange="aggiornaRigaGcapo(' + i + ', \'lavorazione\', this.value)">' + opzioni(r.lavorazione) + '</select>' +
        (r.tipo === 'sub' ? '<label class="gnc-num"><input type="number" min="1" max="50" step="1" inputmode="numeric" value="' + esc(r.persone) + '" oninput="aggiornaRigaGcapo(' + i + ', \'persone\', this.value)"> pers.</label>' : '') +
        '<label class="gnc-num"><input type="number" min="0.25" max="24" step="0.25" inputmode="decimal" value="' + esc(r.ore) + '" oninput="aggiornaRigaGcapo(' + i + ', \'ore\', this.value)"> h' + (r.tipo === 'sub' ? ' a testa' : '') + '</label>' +
        '<button type="button" class="btn sm" onclick="altraLavorazioneGcapo(' + i + ')">➕ altra lavorazione</button>' +
      '</div>' : '<div style="font-size:12px;color:var(--m)">Assente</div>') +
      '</div>';
  }).join('') || '<div class="empty">Nessuno nella squadra di questo giorno.</div>';
  totaleGcapo();
}

function totaleGcapo() {
  const m = GCAPO.modulo;
  const box = ge('gcs-totale');
  if (!m || !box) return;
  const tot = m.righe.filter(function(r) { return r.presente; }).reduce(function(t, r) { return t + (Number(r.ore) || 0) * (r.tipo === 'sub' ? (Number(r.persone) || 1) : 1); }, 0);
  box.textContent = tot ? 'Totale del giorno: ' + oreGcapo(tot) : '';
}

function aggiornaRigaGcapo(i, campo, valore) {
  const m = GCAPO.modulo;
  if (!m || !m.righe[i]) return;
  const r = m.righe[i];
  if (campo === 'presente') {
    m.righe.forEach(function(x) { if (x.tipo === r.tipo && x.id === r.id) x.presente = !!valore; });
    disegnaRigheGcapo();
    return;
  }
  if (campo === 'ore') r.ore = String(valore).replace(',', '.') === '' ? '' : Number(String(valore).replace(',', '.'));
  else if (campo === 'persone') r.persone = parseInt(valore, 10) || '';
  else r[campo] = valore;
  totaleGcapo();
}

function altraLavorazioneGcapo(i) {
  const m = GCAPO.modulo;
  if (!m || !m.righe[i]) return;
  const r = m.righe[i];
  const ore = Number(r.ore) || 0;
  const meta = ore >= 0.5 ? Math.round(ore / 2 * 4) / 4 : 0;
  r.ore = ore ? ore - meta : '';
  m.righe.splice(i + 1, 0, Object.assign({}, r, { lavorazione: '', ore: meta || '' }));
  disegnaRigheGcapo();
}

function togliRigaGcapo(i) {
  const m = GCAPO.modulo;
  if (!m) return;
  m.righe.splice(i, 1);
  disegnaRigheGcapo();
}

async function salvaGiornaleCaposquadra() {
  const m = GCAPO.modulo;
  if (!m) return;
  const errore = function(t) { ge('gcs-avviso').innerHTML = '<div class="al2 e" style="margin:8px 0 0">' + esc(t) + '</div>'; };
  const lavori = String(v('gcs-lavori') || '').trim();
  const note = String(v('gcs-note') || '').trim();
  const ore = [], viste = {}, totali = {};
  for (const r of m.righe) {
    if (!r.presente) continue;
    const valore = Number(r.ore);
    if (!(valore > 0 && valore <= 24)) return errore(r.nome + ': ore da 0,25 a 24' + (r.tipo === 'sub' ? ' a testa.' : '.'));
    if (Math.round(valore * 4) !== valore * 4) return errore(r.nome + ': le ore vanno a quarti d\'ora (es. 7,5 o 7,25).');
    if (r.tipo === 'sub' && !(Number(r.persone) >= 1 && Number(r.persone) <= 50)) return errore(r.nome + ': numero di persone da 1 a 50.');
    if (r.lavorazione === '') return errore(r.nome + ': scegli la lavorazione (o "Altro").');
    const lav = r.lavorazione === '__altro' ? null : r.lavorazione;
    const chiave = r.tipo + r.id + '/' + (lav || '-');
    if (viste[chiave]) return errore(r.nome + ' compare due volte sulla stessa lavorazione: somma le ore in una riga.');
    viste[chiave] = true;
    if (r.tipo === 'utente') {
      totali[r.id] = (totali[r.id] || 0) + valore;
      if (totali[r.id] > 24) return errore(r.nome + ': più di 24 ore nel giorno.');
    }
    ore.push({ utente_id: r.tipo === 'utente' ? r.id : null, subappaltatore_id: r.tipo === 'sub' ? r.id : null, persone: r.tipo === 'sub' ? Number(r.persone) : 1, lavorazione_id: lav, ore: valore });
  }
  if (!ore.length && !lavori && !note) return errore('Scrivi i presenti con le ore, i lavori fatti o una nota.');
  const parametri = { p_giorno_id: m.giorno.giorno_id, p_lavori_fatti: lavori || null, p_note: note || null, p_ore: ore };
  const bottone = ge('gcs-salva');
  bottone.disabled = true;
  const offline = typeof senzaRete === 'function' && senzaRete();
  let inCoda = false;
  if (!offline) {
    const { error } = await db.rpc('salva_giornale_caposquadra', parametri);
    if (error) {
      if (typeof erroreDiRete === 'function' && erroreDiRete(error)) inCoda = true;
      else { bottone.disabled = false; return errore('Giornale non inviato: ' + (error.message || 'errore sconosciuto')); }
    } else {
      // inviato: se c'era una copia in coda non serve più
      if (typeof codaTogli === 'function') { try { await codaTogli(chiaveCodaGiornale(m.giorno.giorno_id)); } catch (e) { /* niente */ } }
    }
  } else inCoda = true;
  if (inCoda) {
    const ok = await mettiGiornaleInCoda(m.giorno, parametri);
    if (!ok) { bottone.disabled = false; return errore('Senza rete e non salvato sul telefono: riprova quando c\'è campo.'); }
  }
  bottone.disabled = false;
  closeM('m-giornale-caposquadra');
  toast(inCoda ? '📤 Giornale salvato sul telefono: parte da solo quando torna la rete' : 'Giornale inviato ✓: ora lo conferma il capo tecnico', 'ok');
  if (typeof aggiornaBadgeCoda === 'function') aggiornaBadgeCoda();
  await caricaGiornaleCaposquadraDashboard();
}

// ── Coda di invio (F15.11, js/57) ─────────────────────────────────────
async function mettiGiornaleInCoda(g, parametri) {
  if (typeof codaOfflineAmmessa !== 'function' || !codaOfflineAmmessa() || typeof codaMetti !== 'function') return false;
  const u = utenteCoda();
  const prima = await voceCodaGiornale(g.giorno_id);
  try {
    await codaMetti({
      id: chiaveCodaGiornale(g.giorno_id), tipo: 'giornale_caposquadra', utente_id: u.id,
      ordine: (prima && prima.ordine) || ordineCoda(), creato_il: new Date().toISOString(), stato: 'in_attesa', errore: '', tentativi: 0,
      data: g.data, codice: g.codice || '', cliente: g.cliente || '', parametri: parametri
    });
  } catch (e) { return false; }
  if (typeof senzaRete === 'function' && !senzaRete() && typeof inviaCodaOffline === 'function') setTimeout(function() { inviaCodaOffline(); }, 300);
  return true;
}

if (typeof registraTipoCodaOffline === 'function') {
  registraTipoCodaOffline('giornale_caposquadra', {
    icona: function() { return '📓'; },
    titolo: function(x) { return 'Giornale di cantiere del ' + (typeof fd === 'function' ? fd(x.data) : x.data) + (x.codice ? ' · commessa ' + x.codice : '') + (x.cliente ? ' · ' + x.cliente : ''); },
    invia: async function(x) {
      const { error } = await db.rpc('salva_giornale_caposquadra', x.parametri);
      if (error) throw error;
      x.avviso = 'giornale del ' + (typeof fd === 'function' ? fd(x.data) : x.data) + ' da confermare';
    }
  });
}
if (typeof aggiornaPagineDopoInvio === 'function') {
  const aggiornaPagineDopoInvioSenzaGiornale = aggiornaPagineDopoInvio;
  // eslint-disable-next-line no-global-assign
  aggiornaPagineDopoInvio = function() {
    const esito = aggiornaPagineDopoInvioSenzaGiornale.apply(this, arguments);
    try { if (ROLE === 'tecnico' && ge('tec-giornale-caposquadra')) caricaGiornaleCaposquadraDashboard().catch(function() {}); } catch (e) { /* niente */ }
    return esito;
  };
}

// ════════════════════════════════════════════════════════════════════
// 3. Ufficio: giornali da confermare (js/35 scheda Cantiere, js/49, js/46)
// ════════════════════════════════════════════════════════════════════
async function leggiGiornaliDaConfermare(commessaId) {
  if (!RUOLI_CONFERMANO_GIORNALE.includes(ROLE) || !(await verificaGiornaleCaposquadraDisponibile())) return null;
  const { data, error } = await db.rpc('giornali_da_confermare', { p_commessa_id: commessaId || null });
  if (error) { console.warn('Giornali da confermare:', error.message); return null; }
  return data || [];
}

function giornaleDaConfermareDi(commessaId, giorno) {
  if (!GCAPO.elenco || GCAPO.commessaId !== commessaId) return null;
  return GCAPO.elenco.find(function(g) { return g.giorno === giorno; }) || null;
}

function htmlOreProposte(g) {
  const perPersona = {};
  (g.ore || []).forEach(function(o) {
    const k = o.utente_id || o.subappaltatore_id;
    if (!perPersona[k]) perPersona[k] = { nome: o.nome + (o.subappaltatore_id && Number(o.persone) > 1 ? ' (' + o.persone + ' persone)' : ''), voci: [] };
    perPersona[k].voci.push(o.lavorazione + ' ' + oreGcapo(Number(o.ore) * (Number(o.persone) || 1)));
  });
  return Object.values(perPersona).map(function(p) {
    return '<div style="font-size:12px">👷 <b>' + esc(p.nome) + '</b>: ' + esc(p.voci.join(' · ')) + '</div>';
  }).join('');
}

function htmlGiornaleDaConfermare(g, conCommessa) {
  return '<div class="gnc-giorno" data-giornale-da-confermare="' + esc(g.id) + '">' +
    '<div style="font-size:14px;font-weight:700">📅 <span style="text-transform:capitalize">' + esc(giornoGcapo(g.giorno)) + '</span>' +
      ' <span class="bx bwarn">⏳ Da confermare · ' + esc(oreGcapo(g.totale)) + '</span></div>' +
    (conCommessa ? '<div style="font-size:13px">🏗️ ' + esc(g.cliente || '') + ' · commessa ' + esc(g.codice || '') + '</div>' : '') +
    '<div style="font-size:11px;color:var(--m)">Scritto dal caposquadra ' + esc(g.compilato_da_nome || '') + ' · ' + esc(quandoGcapo(g.aggiornato_il || g.compilato_il)) + '</div>' +
    htmlOreProposte(g) +
    (g.lavori_fatti ? '<div class="gnc-testo"><span class="gnc-etichetta">Lavori fatti</span>' + esc(g.lavori_fatti) + '</div>' : '') +
    (g.note ? '<div class="gnc-testo gnc-problemi"><span class="gnc-etichetta">⚠️ Problemi e note</span>' + esc(g.note) + '</div>' : '') +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
      '<button type="button" class="btn sm p" data-id="' + esc(g.id) + '" onclick="confermaGiornaleCaposquadra(this.dataset.id, this)">✅ Conferma</button>' +
      '<button type="button" class="btn sm" data-commessa="' + esc(g.commessa_id) + '" data-giorno="' + esc(g.giorno) + '" onclick="correggiGiornaleCaposquadra(this.dataset.commessa, this.dataset.giorno)">✏️ Correggi</button>' +
    '</div></div>';
}

async function confermaGiornaleCaposquadra(id, el) {
  if (!id) return;
  if (el) el.disabled = true;
  const { error } = await db.rpc('conferma_giornale_cantiere', { p_giornale_id: id });
  if (el) el.disabled = false;
  if (error) { toast('Giornale non confermato: ' + error.message, 'err'); return; }
  toast('Giornale confermato ✓: le ore ora contano', 'ok');
  if (ge('m-giornale-cantiere') && ge('m-giornale-cantiere').classList.contains('on')) closeM('m-giornale-cantiere');
  await aggiornaDopoConfermaGiornale();
}

async function aggiornaDopoConfermaGiornale() {
  if (ge('m-giornali-da-confermare') && ge('m-giornali-da-confermare').classList.contains('on')) await disegnaGiornaliDaConfermare();
  if (typeof giornaleAperto !== 'undefined' && giornaleAperto && giornaleAperto.commessa && typeof ricaricaGiornaleCantiere === 'function' &&
      typeof commessaApertaId !== 'undefined' && commessaApertaId === giornaleAperto.commessa.id) {
    await ricaricaGiornaleCantiere(giornaleAperto.commessa);
  }
  if (ge('pg-ore-cantiere') && ge('pg-ore-cantiere').classList.contains('on') && typeof loadOreCantiere === 'function') await loadOreCantiere(true);
  if (typeof aggiornaToccaAMePiuTardi === 'function') { try { aggiornaToccaAMePiuTardi(); } catch (e) { /* niente */ } }
}

async function correggiGiornaleCaposquadra(commessaId, giorno) {
  if (ge('m-giornali-da-confermare')) closeM('m-giornali-da-confermare');
  const aperta = typeof giornaleAperto !== 'undefined' && giornaleAperto && giornaleAperto.commessa && giornaleAperto.commessa.id === commessaId &&
    typeof commessaApertaId !== 'undefined' && commessaApertaId === commessaId;
  if (!aperta && typeof openCommessaDetail === 'function') {
    await openCommessaDetail(commessaId);
    for (let i = 0; i < 40 && !(typeof giornaleAperto !== 'undefined' && giornaleAperto && giornaleAperto.commessa && giornaleAperto.commessa.id === commessaId && GCAPO.commessaId === commessaId); i++) {
      await new Promise(function(ok) { setTimeout(ok, 150); });
    }
  }
  if (typeof mostraTabCommessa === 'function') mostraTabCommessa('cantiere');
  if (typeof apriGiornaleCantiere === 'function') apriGiornaleCantiere(giorno);
}

// Finestra con tutti i giornali da confermare (o di una commessa)
async function apriGiornaliDaConfermare(commessaId) {
  GCAPO.tutti = { commessaId: commessaId || null, elenco: null };
  let m = ge('m-giornali-da-confermare');
  if (!m) {
    m = document.createElement('div');
    m.className = 'mbg';
    m.id = 'm-giornali-da-confermare';
    document.body.appendChild(m);
  }
  m.innerHTML = '<div class="modal" style="max-width:640px"><button class="x" onclick="closeM(\'m-giornali-da-confermare\')">×</button>' +
    '<h3>⏳ Giornali da confermare</h3><div style="font-size:12px;color:var(--m);margin-bottom:8px">Li hanno scritto i caposquadra dal telefono: le ore contano solo dopo la conferma. Per cambiare qualcosa premi <b>✏️ Correggi</b>: salvando il giornale lo confermi.</div>' +
    '<div id="gdc-elenco"><div class="load">Caricamento...</div></div></div>';
  openM('m-giornali-da-confermare');
  await disegnaGiornaliDaConfermare();
}

async function disegnaGiornaliDaConfermare() {
  const box = ge('gdc-elenco');
  if (!box || !GCAPO.tutti) return;
  const elenco = await leggiGiornaliDaConfermare(GCAPO.tutti.commessaId);
  if (elenco === null) { box.innerHTML = '<div class="al2 e">Giornali non caricati.</div>'; return; }
  box.innerHTML = elenco.length ? elenco.map(function(g) { return htmlGiornaleDaConfermare(g, !GCAPO.tutti.commessaId); }).join('')
    : '<div class="empty">✅ Nessun giornale da confermare.</div>';
}

function htmlRigaDaConfermare(elenco, commessaId) {
  if (!elenco || !elenco.length) return '';
  const ore = elenco.reduce(function(t, g) { return t + (Number(g.totale) || 0); }, 0);
  return '<div class="al2 w" style="margin:0 0 8px;display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap" data-giornali-da-confermare>' +
    '<span>⏳ <b>' + elenco.length + (elenco.length === 1 ? ' giornale da confermare' : ' giornali da confermare') + '</b> · ' + esc(oreGcapo(ore)) + ' non ancora contate</span>' +
    '<button type="button" class="btn sm p"' + (commessaId ? ' data-commessa="' + esc(commessaId) + '"' : '') + ' onclick="apriGiornaliDaConfermare(this.dataset.commessa)">✅ Vedi e conferma</button></div>';
}

// ── js/35: scheda Cantiere della commessa ────────────────────────────
if (typeof caricaGiornaleCantiere === 'function') {
  const caricaGiornaleCantiereSenzaConferma = caricaGiornaleCantiere;
  // eslint-disable-next-line no-global-assign
  caricaGiornaleCantiere = async function(commessa) {
    try {
      GCAPO.elenco = null; GCAPO.commessaId = null;
      if (commessa && RUOLI_CONFERMANO_GIORNALE.includes(ROLE)) {
        const elenco = await leggiGiornaliDaConfermare(commessa.id);
        if (elenco) { GCAPO.elenco = elenco; GCAPO.commessaId = commessa.id; }
      }
    } catch (e) { console.warn('Giornali da confermare:', e); }
    return caricaGiornaleCantiereSenzaConferma.apply(this, arguments);
  };
}

if (typeof htmlGiornoGiornale === 'function') {
  const htmlGiornoGiornaleSenzaConferma = htmlGiornoGiornale;
  // eslint-disable-next-line no-global-assign
  htmlGiornoGiornale = function(s, giorno) {
    const html = htmlGiornoGiornaleSenzaConferma.apply(this, arguments);
    try {
      const g = giornaleDaConfermareDi(s && s.commessa && s.commessa.id, giorno);
      if (!g) return html;
      const extra = '<div style="margin-top:6px;padding-top:6px;border-top:0.5px dashed var(--bo)" data-gnc-da-confermare="' + esc(g.id) + '">' +
        '<span class="bx bwarn">⏳ Da confermare · ' + esc(oreGcapo(g.totale)) + ' non ancora contate</span>' +
        '<div style="font-size:11px;color:var(--m);margin-top:2px">Scritto dal caposquadra ' + esc(g.compilato_da_nome || '') + '</div>' +
        htmlOreProposte(g) +
        (puoModificareGiornale(s.commessa) ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">' +
          '<button type="button" class="btn sm p" data-id="' + esc(g.id) + '" onclick="confermaGiornaleCaposquadra(this.dataset.id, this)">✅ Conferma</button>' +
          '<button type="button" class="btn sm" data-giorno="' + esc(g.giorno) + '" onclick="apriGiornaleCantiere(this.dataset.giorno)">✏️ Correggi</button></div>' : '') +
        '</div>';
      const i = html.lastIndexOf('</div>');
      return i < 0 ? html + extra : html.slice(0, i) + extra + html.slice(i);
    } catch (e) { return html; }
  };
}

if (typeof disegnaGiornaleCantiere === 'function') {
  const disegnaGiornaleCantiereSenzaConferma = disegnaGiornaleCantiere;
  // eslint-disable-next-line no-global-assign
  disegnaGiornaleCantiere = function() {
    const esito = disegnaGiornaleCantiereSenzaConferma.apply(this, arguments);
    try {
      const s = typeof giornaleAperto !== 'undefined' ? giornaleAperto : null;
      const card = ge('cmd-giornale') && ge('cmd-giornale').querySelector('.gnc-card');
      if (s && card && GCAPO.commessaId === s.commessa.id && GCAPO.elenco && GCAPO.elenco.length) {
        const titolo = card.querySelector('.gnc-titolo');
        const riga = htmlRigaDaConfermare(GCAPO.elenco, s.commessa.id);
        if (titolo) titolo.insertAdjacentHTML('afterend', riga); else card.insertAdjacentHTML('afterbegin', riga);
      }
    } catch (e) { console.warn('Giornali da confermare:', e); }
    return esito;
  };
}

// Riepilogo per lavorazione e riga dei giornali da confermare nel riquadro delle ore
if (typeof disegnaOreCantiere === 'function') {
  const disegnaOreCantiereSenzaRiepilogo = disegnaOreCantiere;
  // eslint-disable-next-line no-global-assign
  disegnaOreCantiere = function() {
    const esito = disegnaOreCantiereSenzaRiepilogo.apply(this, arguments);
    try {
      const s = typeof giornaleAperto !== 'undefined' ? giornaleAperto : null;
      const box = ge('cmd-ore');
      if (GCAPO.attivo !== true || !s || !s.vedeOre || !box || typeof calcolaOreCantiere !== 'function') return esito;
      const r = calcolaOreCantiere(s);
      const voci = r.lavorazioni.filter(function(l) { return l.stimate !== null && (l.stimate > 0 || l.effettive > 0); }).map(function(l) {
        return '<div>' + esc(l.nome) + ': previste ' + esc(oreGcapo(l.stimate)) + ', effettive ' + esc(oreGcapo(l.effettive)) + '</div>';
      });
      const dove = box.querySelector('.gnc-totale') || box.querySelector('.gnc-titolo');
      let html = '';
      if (GCAPO.commessaId === s.commessa.id && GCAPO.elenco && GCAPO.elenco.length) html += htmlRigaDaConfermare(GCAPO.elenco, s.commessa.id);
      if (voci.length) html += '<div style="font-size:13px;margin:6px 0" data-gnc-riepilogo><div style="font-weight:700">In breve (ore confermate)</div>' + voci.join('') + '</div>';
      if (dove && html) dove.insertAdjacentHTML('afterend', html);
    } catch (e) { console.warn('Riepilogo ore:', e); }
    return esito;
  };
}

// Finestra di js/35 su un giorno da confermare: si riempie con quello che ha
// scritto il caposquadra (le sue ore non si leggono dalla tabella)
if (typeof caricaGiornoNelModulo === 'function') {
  const caricaGiornoNelModuloSenzaProposta = caricaGiornoNelModulo;
  // eslint-disable-next-line no-global-assign
  caricaGiornoNelModulo = function() {
    const esito = caricaGiornoNelModuloSenzaProposta.apply(this, arguments);
    try {
      const vecchio = ge('gnc-conferma-capo');
      if (vecchio) vecchio.remove();
      const m = typeof giornaleModulo !== 'undefined' ? giornaleModulo : null;
      const s = typeof giornaleAperto !== 'undefined' ? giornaleAperto : null;
      const g = m && s ? giornaleDaConfermareDi(s.commessa.id, m.giorno) : null;
      if (!g) return esito;
      m.righe = (g.ore || []).map(function(o) {
        return { tipo: o.utente_id ? 'utente' : 'sub', id: o.utente_id || o.subappaltatore_id, persone: Number(o.persone) || 1, lavorazione: o.lavorazione_id || '__altro', ore: Number(o.ore) };
      });
      ge('gnc-lavori').value = g.lavori_fatti || '';
      ge('gnc-note').value = g.note || '';
      const proposta = ge('gnc-proposta');
      proposta.textContent = '⏳ Scritto dal caposquadra ' + (g.compilato_da_nome || '') + ', da confermare: correggi se serve e premi «Salva il giornale» per confermarlo.';
      proposta.style.display = '';
      proposta.insertAdjacentHTML('afterend', '<div id="gnc-conferma-capo" style="margin:0 0 8px"><button type="button" class="btn p" data-id="' + esc(g.id) + '" onclick="confermaGiornaleCaposquadra(this.dataset.id, this)">✅ Conferma così com\'è</button></div>');
      disegnaRigheGiornale();
    } catch (e) { console.warn('Giornale da confermare:', e); }
    return esito;
  };
}

// ── js/49: pagina Ore cantiere ───────────────────────────────────────
if (typeof loadOreCantiere === 'function') {
  const loadOreCantiereSenzaConferma = loadOreCantiere;
  // eslint-disable-next-line no-global-assign
  loadOreCantiere = async function() {
    const esito = await loadOreCantiereSenzaConferma.apply(this, arguments);
    try {
      const elenco = await leggiGiornaliDaConfermare(null);
      let box = ge('orec-da-confermare');
      const riassunto = ge('orec-riassunto');
      if (!box && riassunto && riassunto.parentNode) {
        box = document.createElement('div');
        box.id = 'orec-da-confermare';
        riassunto.parentNode.insertBefore(box, riassunto);
      }
      if (box) box.innerHTML = htmlRigaDaConfermare(elenco, null);
    } catch (e) { console.warn('Giornali da confermare:', e); }
    return esito;
  };
}

// ── js/46: Cosa tocca a me (capo tecnico e titolare) ─────────────────
if (typeof registraFonteToccaAMe === 'function') {
  registraFonteToccaAMe({
    id: 'giornale_da_confermare', ruoli: ['capo_tecnico', 'titolare'], icona: '⏳',
    titolo: 'Giornali di cantiere da confermare',
    vai: { pagina: 'ore-cantiere' },
    conta: async function() {
      const elenco = await leggiGiornaliDaConfermare(null);
      if (elenco === null) return null;
      const ore = elenco.reduce(function(t, g) { return t + (Number(g.totale) || 0); }, 0);
      return { n: elenco.length, nota: elenco.length ? 'scritti dai caposquadra, ' + oreGcapo(ore) + ' non ancora contate' : '', vai: function() { apriGiornaliDaConfermare(); } };
    }
  });
}
