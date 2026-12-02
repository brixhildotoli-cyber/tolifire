// ── F20.11 Subappaltatori in cantiere (sql/179) ─────────────────────────
// Scelte di Erika del 02/12:
//   - «🚫 Segna assente» accanto al subappaltatore nella squadra del giorno
//     (js/33, #cmd-squadra): SOLO il capo tecnico (il titolare come già
//     modifica la squadra). Il fermo è FACOLTATIVO: «Registra l'assenza» e
//     basta, oppure «Registra e apri il Fermo» (finestra di js/100 con la
//     causa nuova «Subappaltatore assente», solo capo tecnico e titolare).
//     Per chi manca: i colleghi liberi di js/123 con «↔ Metti …».
//   - Penale e trattenuta le decide SOLO il titolare, con importo e motivo (o
//     niente): l'avviso è una decisione della pagina «⚖️ Decisioni» (js/60,
//     registraTipoDecisione) che apre m-decisioni-subappalto.
//   - Lavoro fatto male: «🤝 Contesta al subappaltatore» del capo tecnico nel
//     riquadro «📐 Differenze dal cantiere» (js/127), foto e motivo
//     obbligatori: è una riga di differenze_cantiere di tipo contestazione.
//   - Le trattenute applicate si vedono negli ordini al subappaltatore (js/111)
//     «da scalare nel prossimo SAL» e, registrato il SAL, sotto quel SAL: le
//     scala il database; i SAL non cambiano. Il capo tecnico non vede importi
//     (il database non glieli manda).
//   - DDT (js/14): «Conto lavorazione» (consegna o rientro) con commessa e
//     subappaltatore; nella commessa #cmd-conto-lavorazione cosa è uscito e
//     cosa è rientrato. Righe senza prezzo.
// Senza sql/179 (subappalto_cantiere_attivo) tutto come prima.

const SUBC = { attivo: null, letture: {}, dati: null, decisioni: [], decisione: null, contesta: null, assente: null,
               ddt: { pronto: false, inModifica: false, commesse: null, subappaltatori: null } };
const RUOLI_SUBC = ['titolare', 'segreteria', 'capo_tecnico', 'commerciale'];
const RUOLI_SUBC_ASSENTE = ['titolare', 'capo_tecnico'];
const RUOLI_CONTO_LAVORAZIONE = ['titolare', 'segreteria', 'capo_tecnico'];
const TIPI_CONTO_LAVORAZIONE = {
  consegna: { breve: '📤 Consegna', causale: 'Conto lavorazione – consegna materiali al subappaltatore' },
  rientro: { breve: '📥 Rientro', causale: 'Conto lavorazione – rientro materiali dal subappaltatore' }
};
const ESITI_PENALE_SUBC = {
  da_decidere: { testo: 'la decide il titolare', classe: 'bwarn' },
  applicata: { testo: 'applicata', classe: 'berr' },
  non_applicata: { testo: 'non applicata', classe: 'bgray' }
};

async function verificaSubappaltoCantiereDisponibile() {
  if (SUBC.attivo !== null) return SUBC.attivo;
  if (typeof ROLE === 'undefined' || !ROLE) return false;
  if (!RUOLI_SUBC.includes(ROLE)) { SUBC.attivo = false; return false; }
  try {
    const { data, error } = await db.rpc('subappalto_cantiere_attivo');
    if (!error) SUBC.attivo = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883') SUBC.attivo = false;
    else { console.warn('Subappaltatori in cantiere:', error.message); return false; }
  } catch (e) { return false; }
  return SUBC.attivo;
}

// Assenze, contestazioni e (non al capo tecnico) trattenute della commessa.
// La scheda la chiede da più riquadri: una lettura vale pochi secondi.
async function leggiSubappaltoCantiere(commessaId, forza) {
  if (!commessaId || !(await verificaSubappaltoCantiereDisponibile())) return null;
  const gia = SUBC.letture[commessaId];
  if (!forza && gia && Date.now() - gia.il < 4000) {
    const d = await gia.promessa;
    if (d) SUBC.dati = d;
    return d;
  }
  const promessa = (async function() {
    const { data, error } = await db.rpc('subappalto_cantiere_commessa', { p_commessa_id: commessaId });
    if (error) { console.warn('Subappaltatori in cantiere:', error.message); return null; }
    SUBC.dati = Object.assign({ commessa_id: commessaId }, data || {});
    return SUBC.dati;
  })();
  SUBC.letture[commessaId] = { il: Date.now(), promessa: promessa };
  return promessa;
}

function datiSubappalto(commessaId) {
  return SUBC.dati && SUBC.dati.commessa_id === commessaId ? SUBC.dati : null;
}

function finestraSubappalto(id, html, larghezza) {
  let el = ge(id);
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = id;
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="modal" style="max-width:' + (larghezza || 520) + 'px"><button class="x" onclick="closeM(\'' + id + '\')">×</button>' + html + '</div>';
  openM(id);
}

async function ricaricaSubappalto(commessaId) {
  await leggiSubappaltoCantiere(commessaId, true);
  if (typeof commessaApertaId !== 'undefined' && commessaApertaId === commessaId) {
    disegnaSubappaltoCommessa(commessaId);
    disegnaAssentiSquadra();
    if (typeof cantiereAperto !== 'undefined' && cantiereAperto && cantiereAperto.commessa && cantiereAperto.commessa.id === commessaId &&
        typeof caricaDifferenzeCommessa === 'function') await caricaDifferenzeCommessa(cantiereAperto.commessa);
    if (typeof ordiniSubappaltoCommessa !== 'undefined' && ordiniSubappaltoCommessa && ordiniSubappaltoCommessa.commessa.id === commessaId) {
      await caricaOrdiniSubappaltoCommessa(ordiniSubappaltoCommessa.commessa);
    }
  }
}

// ── Squadra del giorno: subappaltatore assente ────────────────────────
if (typeof htmlGiornoSquadra === 'function') {
  const htmlGiornoSquadraSenzaSubc = htmlGiornoSquadra;
  // eslint-disable-next-line no-global-assign
  htmlGiornoSquadra = function(s, g) {
    const html = htmlGiornoSquadraSenzaSubc.apply(this, arguments);
    if (SUBC.attivo !== true || !g) return html;
    const i = html.lastIndexOf('</div>');
    const extra = '<div data-subc-giorno="' + esc(g.id) + '"></div>';
    return i < 0 ? html + extra : html.slice(0, i) + extra + html.slice(i);
  };
}

function disegnaAssentiSquadra() {
  const s = typeof squadraAperta !== 'undefined' ? squadraAperta : null;
  const dati = s && datiSubappalto(s.commessa.id);
  if (!dati) return;
  const oggi = dataLocaleISO();
  (s.giorni || []).forEach(function(g) {
    const box = document.querySelector('[data-subc-giorno="' + g.id + '"]');
    if (!box) return;
    const modifica = RUOLI_SUBC_ASSENTE.includes(ROLE) && puoModificareGiornoSquadra(s.commessa, g.data);
    const assenze = (dati.assenze || []).filter(function(a) { return !a.annullata && a.giorno === g.data; });
    const inSquadra = (g.commesse_squadra_persone || []).filter(function(p) { return p.subappaltatore_id; });
    const righe = assenze.map(function(a) {
      const st = ESITI_PENALE_SUBC[a.decisione] || ESITI_PENALE_SUBC.da_decidere;
      const liberi = modifica && typeof colleghiLiberiSquadra === 'function' && g.data >= oggi ? colleghiLiberiSquadra(s, g) : [];
      return '<div class="al2 w" style="font-size:12px;margin:6px 0 0" data-subc-assente="' + esc(a.id) + '">🚫 <b>' + esc(a.subappaltatore) + '</b> assente' +
        (a.nota ? ': ' + esc(a.nota) : '') + ' <span class="bx ' + st.classe + '">Penale: ' + esc(st.testo) + '</span>' +
        (a.fermo ? ' <span class="bx bgray">🛑 fermo del giorno registrato</span>' : '') +
        '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px">' +
          liberi.map(function(l) { return '<button type="button" class="btn sm" data-giorno="' + esc(g.id) + '" data-nuovo="' + esc(l.id) + '" onclick="sostituisciInSquadra(this.dataset.giorno, \'\', this.dataset.nuovo)">↔ Metti ' + esc(nomeUtenteSquadra(l)) + '</button>'; }).join('') +
          (modifica && !a.fermo && g.data <= oggi && typeof FERMI !== 'undefined' && FERMI.attivo === true
            ? '<button type="button" class="btn sm" data-giorno="' + esc(g.id) + '" onclick="apriFermoSubappaltatore(this.dataset.giorno)">🛑 Fermo</button>' : '') +
          (modifica && a.decisione !== 'applicata' ? '<button type="button" class="btn sm" style="color:var(--r)" data-id="' + esc(a.id) + '" onclick="annullaAssenzaSubappaltatore(this.dataset.id)">Annulla l\'assenza</button>' : '') +
        '</div></div>';
    });
    const presenti = modifica ? inSquadra.filter(function(p) { return !assenze.some(function(a) { return a.subappaltatore_id === p.subappaltatore_id; }); }) : [];
    if (presenti.length) {
      righe.push('<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:6px">' + presenti.map(function(p) {
        const sa = s.subappaltatori.find(function(x) { return x.id === p.subappaltatore_id; });
        return '<button type="button" class="btn sm" data-giorno="' + esc(g.id) + '" data-sub="' + esc(p.subappaltatore_id) + '" onclick="apriSubappaltatoreAssente(this.dataset.giorno, this.dataset.sub)">🚫 Segna assente ' + esc(sa ? sa.ragione_sociale : 'subappaltatore') + '</button>';
      }).join('') + '</div>');
    }
    box.innerHTML = righe.join('');
  });
}

if (typeof caricaSquadraCantiere === 'function') {
  const caricaSquadraCantiereSenzaSubc = caricaSquadraCantiere;
  // eslint-disable-next-line no-global-assign
  caricaSquadraCantiere = async function(commessa) {
    try { await verificaSubappaltoCantiereDisponibile(); } catch (e) { /* senza */ }
    const esito = await caricaSquadraCantiereSenzaSubc.apply(this, arguments);
    try {
      if (commessa && SUBC.attivo === true && squadraAperta) {
        if (RUOLI_SUBC_ASSENTE.includes(ROLE) && typeof verificaFermiDisponibili === 'function') await verificaFermiDisponibili();
        await leggiSubappaltoCantiere(commessa.id);
        disegnaAssentiSquadra();
      }
    } catch (e) { console.warn('Subappaltatori assenti:', e); }
    return esito;
  };
}

function apriSubappaltatoreAssente(giornoId, subId) {
  const s = squadraAperta;
  const g = s && s.giorni.find(function(x) { return x.id === giornoId; });
  const sa = s && s.subappaltatori.find(function(x) { return x.id === subId; });
  if (!g) return;
  SUBC.assente = { giornoId: giornoId, subId: subId, commessaId: s.commessa.id };
  const fermo = g.data <= dataLocaleISO() && typeof FERMI !== 'undefined' && FERMI.attivo === true;
  finestraSubappalto('m-subappaltatore-assente', '<h3>🚫 Subappaltatore assente</h3>' +
    '<div style="font-size:13px;margin-bottom:8px"><b>' + esc(sa ? sa.ragione_sociale : 'Subappaltatore') + '</b> · ' + esc(etichettaGiornoSquadra(g.data)) + '</div>' +
    '<div class="f"><label>Nota</label><input type="text" id="msa-nota" maxlength="500" placeholder="Es. non si è presentato e non risponde"></div>' +
    '<div class="al2 i" style="font-size:12px">Il titolare riceve la proposta e decide lui se applicare la penale.' + (fermo ? ' Se la squadra si è fermata puoi aprire anche il Fermo (facoltativo).' : '') + '</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:12px"><button class="btn" onclick="closeM(\'m-subappaltatore-assente\')">Annulla</button>' +
    (fermo ? '<button class="btn" id="msa-fermo" onclick="salvaSubappaltatoreAssente(true)">🛑 Registra e apri il Fermo</button>' : '') +
    '<button class="btn p" id="msa-salva" onclick="salvaSubappaltatoreAssente(false)">Registra l\'assenza</button></div>', 480);
}

async function salvaSubappaltatoreAssente(conFermo) {
  const a = SUBC.assente;
  if (!a) return;
  const bottoni = ['msa-salva', 'msa-fermo'].map(ge).filter(Boolean);
  bottoni.forEach(function(b) { b.disabled = true; });
  const { error } = await db.rpc('segna_subappaltatore_assente', { p_giorno_id: a.giornoId, p_subappaltatore_id: a.subId, p_nota: v('msa-nota').trim() || null });
  bottoni.forEach(function(b) { b.disabled = false; });
  if (error) { toast('Assenza non registrata: ' + error.message, 'err'); return; }
  closeM('m-subappaltatore-assente');
  toast('Assenza registrata ✓ Il titolare decide la penale', 'ok');
  await ricaricaSubappalto(a.commessaId);
  if (conFermo) apriFermoSubappaltatore(a.giornoId);
}

async function annullaAssenzaSubappaltatore(id) {
  const motivo = prompt('Perché annulli l\'assenza? (almeno 5 caratteri)');
  if (motivo === null) return;
  const { error } = await db.rpc('annulla_assenza_subappaltatore', { p_assenza_id: id, p_motivo: motivo });
  if (error) { toast('Assenza non annullata: ' + error.message, 'err'); return; }
  toast('Assenza annullata', 'ok');
  if (SUBC.dati) await ricaricaSubappalto(SUBC.dati.commessa_id);
}

// ── Fermo con la causa nuova (js/100) ─────────────────────────────────
if (typeof CAUSE_FERMO !== 'undefined') CAUSE_FERMO.subappaltatore = '🤝 Subappaltatore assente';
if (typeof apriFermoCantiere === 'function') {
  const apriFermoCantiereSenzaSubc = apriFermoCantiere;
  // eslint-disable-next-line no-global-assign
  apriFermoCantiere = function(ctx) {
    const sel = ge('frm-causa');
    const ammessa = SUBC.attivo === true && RUOLI_SUBC_ASSENTE.includes(ROLE);
    if (sel) {
      const opz = Array.from(sel.options).find(function(o) { return o.value === 'subappaltatore'; });
      if (ammessa && !opz) sel.add(new Option(CAUSE_FERMO.subappaltatore, 'subappaltatore'));
      if (!ammessa && opz) opz.remove();
    }
    const r = apriFermoCantiereSenzaSubc.apply(this, arguments);
    if (sel && ammessa && ctx && ctx.causa === 'subappaltatore') sel.value = 'subappaltatore';
    return r;
  };
}
if (typeof salvaFermoCantiere === 'function') {
  const salvaFermoCantiereSenzaSubc = salvaFermoCantiere;
  // eslint-disable-next-line no-global-assign
  salvaFermoCantiere = async function() {
    const sub = SUBC.attivo === true && v('frm-causa') === 'subappaltatore';
    const esito = await salvaFermoCantiereSenzaSubc.apply(this, arguments);
    if (sub && SUBC.dati) await ricaricaSubappalto(SUBC.dati.commessa_id);
    return esito;
  };
}

function apriFermoSubappaltatore(giornoId) {
  const s = squadraAperta;
  const g = s && s.giorni.find(function(x) { return x.id === giornoId; });
  if (!g || typeof apriFermoCantiere !== 'function') return;
  apriFermoCantiere({ giornoId: giornoId, commessaId: s.commessa.id, causa: 'subappaltatore',
    titolo: 'Commessa ' + (s.commessa.codice || '') + ' · ' + etichettaGiornoSquadra(g.data) });
}

// ── Contestazione del lavoro (js/127) ─────────────────────────────────
// Non enumerabili: si vedono negli elenchi ma non tra le scelte di
// «📐 Segnala una differenza», che restano quelle di prima.
if (typeof TIPI_DIFFERENZA !== 'undefined') {
  Object.defineProperty(TIPI_DIFFERENZA, 'contestazione', { value: { icona: '🤝', nome: 'Lavoro contestato al subappaltatore' }, enumerable: false });
  Object.defineProperty(CAUSALI_DIFFERENZA, 'lavoro_subappaltatore', { value: 'Lavoro fatto male dal subappaltatore', enumerable: false });
  CHI_PAGA_DIFFERENZA.subappaltatore = 'il subappaltatore (rifacimento a suo carico)';
}
if (typeof differenzaAperta === 'function') {
  const differenzaApertaSenzaSubc = differenzaAperta;
  // eslint-disable-next-line no-global-assign
  differenzaAperta = function(d) {
    return differenzaApertaSenzaSubc.apply(this, arguments) || (d.tipo === 'contestazione' && d.stato === 'decisa');
  };
}
if (typeof htmlDifferenza === 'function') {
  const htmlDifferenzaSenzaSubc = htmlDifferenza;
  // eslint-disable-next-line no-global-assign
  htmlDifferenza = function(d) {
    const html = htmlDifferenzaSenzaSubc.apply(this, arguments);
    if (!d || d.tipo !== 'contestazione') return html;
    const div = document.createElement('div');
    div.innerHTML = html;
    if (d.stato === 'decisa') {
      const bollino = div.querySelector('.bx');
      if (bollino) { bollino.className = 'bx bwarn'; bollino.textContent = '🔧 Da rifare'; }
      const fatto = Array.from(div.querySelectorAll('button')).find(function(b) { return /segnaDifferenzaEseguita/.test(b.getAttribute('onclick') || ''); });
      if (fatto && ROLE === 'tecnico') fatto.remove();
      else if (fatto) fatto.textContent = '✔️ Rifatto';
    }
    const testa = div.querySelector('[data-differenza]');
    if (testa && testa.firstElementChild) {
      testa.firstElementChild.insertAdjacentHTML('afterend', '<div style="font-size:13px">🤝 <b>' + esc(d.subappaltatore_nome || 'Subappaltatore') + '</b></div>');
    }
    return div.innerHTML;
  };
}
if (typeof htmlElencoDifferenze === 'function') {
  const htmlElencoDifferenzeSenzaSubc = htmlElencoDifferenze;
  // eslint-disable-next-line no-global-assign
  htmlElencoDifferenze = function(dati, compatto) {
    const html = htmlElencoDifferenzeSenzaSubc.apply(this, arguments);
    const sub = !compatto && ROLE === 'capo_tecnico' && SUBC.attivo === true && dati && dati.puo_segnalare === true && datiSubappalto(dati.commessa_id);
    if (!sub || !(sub.subappaltatori || []).length) return html;
    const bottone = '<button type="button" class="btn cant-azione" onclick="apriContestaSubappaltatore()">🤝 Contesta al subappaltatore</button>';
    const i = html.indexOf('</button>');
    return i < 0 ? html + bottone : html.slice(0, i + 9) + bottone + html.slice(i + 9);
  };
}
if (typeof caricaDifferenzeCommessa === 'function') {
  const caricaDifferenzeCommessaSenzaSubc = caricaDifferenzeCommessa;
  // eslint-disable-next-line no-global-assign
  caricaDifferenzeCommessa = async function(commessa) {
    try { if (commessa && ROLE === 'capo_tecnico') await leggiSubappaltoCantiere(commessa.id); } catch (e) { /* senza */ }
    return caricaDifferenzeCommessaSenzaSubc.apply(this, arguments);
  };
}

function apriContestaSubappaltatore() {
  const a = typeof DIFF !== 'undefined' ? DIFF.aperta : null;
  const sub = a && a.dati && datiSubappalto(a.dati.commessa_id);
  if (!sub) return;
  SUBC.contesta = { commessaId: a.dati.commessa_id, posizioni: a.dati.posizioni || [] };
  finestraSubappalto('m-contesta-subappaltatore', '<h3>🤝 Contesta al subappaltatore · ' + esc(a.dati.codice || '') + '</h3>' +
    '<div class="f"><label>Subappaltatore *</label><select id="mcs-sub">' + (sub.subappaltatori.length > 1 ? '<option value="">Scegli…</option>' : '') +
      sub.subappaltatori.map(function(x) { return '<option value="' + esc(x.id) + '">' + esc(x.nome) + '</option>'; }).join('') + '</select></div>' +
    '<div class="f"><label>Posizione</label><select id="mcs-posizione"><option value="">Tutta la commessa (nessuna posizione)</option>' +
      SUBC.contesta.posizioni.map(function(p) { return '<option value="' + esc(p.id) + '">' + esc(p.codice) + (p.ubicazione ? ' · ' + esc(p.ubicazione) : '') + '</option>'; }).join('') + '</select></div>' +
    '<div class="f"><label>Cosa è fatto male *</label><textarea id="mcs-motivo" rows="3" maxlength="1000" style="width:100%" placeholder="Es. sigillatura del telaio non eseguita (almeno 5 caratteri)"></textarea></div>' +
    '<div class="f"><label>Foto * (obbligatoria)</label><input type="file" id="mcs-foto" accept="image/*" capture="environment"></div>' +
    '<div class="al2 i" style="font-size:12px">Il rifacimento è a carico del subappaltatore; la trattenuta la decide il titolare.</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeM(\'m-contesta-subappaltatore\')">Annulla</button>' +
    '<button class="btn p" id="mcs-salva" onclick="salvaContestaSubappaltatore()">Registra la contestazione</button></div>', 540);
}

async function salvaContestaSubappaltatore() {
  const c = SUBC.contesta;
  if (!c) return;
  const sub = v('mcs-sub');
  const posId = v('mcs-posizione') || null;
  const motivo = v('mcs-motivo').trim();
  const file = ge('mcs-foto') && ge('mcs-foto').files && ge('mcs-foto').files[0];
  if (!sub) { toast('Scegli il subappaltatore', 'err'); return; }
  if (motivo.length < 5) { toast('Scrivi cosa è fatto male (almeno 5 caratteri)', 'err'); return; }
  if (!file) { toast('La foto è obbligatoria', 'err'); return; }
  if (typeof senzaRete === 'function' && senzaRete()) { toast('Serve la rete per inviare la foto: riprova appena hai campo', 'err'); return; }
  const pos = c.posizioni.find(function(p) { return p.id === posId; });
  const b = ge('mcs-salva');
  b.disabled = true;
  let path;
  try {
    toast('Caricamento della foto...', 'ok');
    path = await caricaFotoDifferenza(c.commessaId, pos ? pos.codice : 'C', file, 'contestazione_');
  } catch (e) { b.disabled = false; toast(e.message || String(e), 'err'); return; }
  const { error } = await db.rpc('contesta_lavoro_subappaltatore', { p_commessa_id: c.commessaId, p_subappaltatore_id: sub, p_posizione_id: posId,
    p_motivo: motivo, p_storage_path: path, p_nome_file: file.name || null });
  b.disabled = false;
  if (error) { await togliFotoDifferenza(path); toast('Contestazione non registrata: ' + error.message, 'err'); return; }
  closeM('m-contesta-subappaltatore');
  toast('Contestazione registrata ✓ Il titolare decide la trattenuta', 'ok');
  await ricaricaSubappalto(c.commessaId);
}

// ── Riquadro della commessa ───────────────────────────────────────────
function euroSubc(n) {
  return typeof euroPreventivo === 'function' ? euroPreventivo(n) : euro(n);
}

function residuoTrattenuta(t) {
  return Math.max(0, Math.round((Number(t.importo || 0) - (t.scalature || []).reduce(function(s, x) { return s + Number(x.importo || 0); }, 0)) * 100) / 100);
}

function nomeTrattenuta(t) {
  return t.tipo === 'penale' ? 'penale per l\'assenza del ' + fd(t.giorno) : 'lavoro contestato n. ' + t.numero;
}

function htmlStatoTrattenuta(t) {
  if (!t) return '';
  if (t.esito !== 'applicata') return '<div style="font-size:12px;color:var(--m)">Nessuna trattenuta: ' + esc(t.motivo) + ' (' + esc(t.decisa_da_nome || '') + ')</div>';
  const resta = residuoTrattenuta(t);
  return '<div style="font-size:12px">💶 <b>' + esc(euroSubc(t.importo)) + '</b> · ' + esc(t.motivo) + ' (' + esc(t.decisa_da_nome || '') + ') · ' +
    (t.scalature || []).map(function(x) { return 'scalati ' + esc(euroSubc(x.importo)) + ' nel SAL ' + esc(x.sal_numero); }).join(', ') +
    (resta ? ((t.scalature || []).length ? ', ' : '') + '<b>da scalare ' + esc(euroSubc(resta)) + '</b>' + ((t.ordini || []).length ? ' nel prossimo SAL' : ' (nessun ordine di subappalto: si scala quando c\'è un SAL)') : '') + '</div>';
}

function disegnaSubappaltoCommessa(commessaId) {
  const box = ge('cmd-subappalto-cantiere');
  const dati = datiSubappalto(commessaId);
  if (!box) return;
  box.innerHTML = '';
  if (!dati) return;
  const assenze = (dati.assenze || []).filter(function(a) { return !a.annullata; });
  const contestazioni = (dati.contestazioni || []).filter(function(c) { return c.stato !== 'annullata'; });
  if (!assenze.length && !contestazioni.length) return;
  const trattenuta = function(campo, id) { return (dati.trattenute || []).find(function(t) { return t[campo] === id; }); };
  const decidi = function(x, campo, t) {
    if (ROLE !== 'titolare' || (t && (t.scalature || []).length)) return '';
    return '<button type="button" class="btn sm' + (t ? '' : ' p') + '" data-id="' + esc(x.id) + '" data-campo="' + campo + '" onclick="apriTrattenutaDaCommessa(this.dataset.campo, this.dataset.id)">⚖️ ' + (t ? 'Cambia' : 'Decidi') + '</button>';
  };
  const riga = function(titolo, sotto, x, campo, parola) {
    const st = ESITI_PENALE_SUBC[x.decisione] || ESITI_PENALE_SUBC.da_decidere;
    const t = trattenuta(campo, x.id);
    return '<div data-subc-riga="' + esc(x.id) + '" style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;flex-wrap:wrap;padding:8px 0;border-top:0.5px solid var(--bo)">' +
      '<div style="min-width:0"><div style="font-size:13px;font-weight:700">' + titolo + ' <span class="bx ' + st.classe + '">' + parola + ': ' + esc(st.testo) + '</span></div>' +
      (sotto ? '<div style="font-size:12px;color:var(--m);overflow-wrap:anywhere">' + sotto + '</div>' : '') + htmlStatoTrattenuta(t) + '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap">' + (x.foto_path ? '<button type="button" class="btn sm" data-path="' + esc(x.foto_path) + '" onclick="apriFotoDifferenza(this.dataset.path)">📷 Foto</button>' : '') + decidi(x, campo, t) + '</div></div>';
  };
  box.innerHTML = '<div class="card"><div style="font-size:14px;font-weight:700">🤝 Subappaltatori: assenze e contestazioni</div>' +
    assenze.map(function(a) {
      return riga('🚫 ' + esc(a.subappaltatore) + ' assente il ' + esc(fd(a.giorno)), [a.nota ? esc(a.nota) : '', a.fermo ? '🛑 fermo del giorno registrato' : '', 'segnata da ' + esc(a.segnata_da_nome || '')].filter(Boolean).join(' · '), a, 'assenza_id', 'Penale');
    }).join('') +
    contestazioni.map(function(c) {
      return riga('🔧 ' + esc(c.subappaltatore) + ' · contestazione n. ' + esc(c.numero) + (c.posizione_codice ? ' · ' + esc(c.posizione_codice) : '') + (c.stato === 'eseguita' ? ' · rifatto' : ''),
        esc(c.motivo) + ' · ' + esc(c.segnalata_da_nome || ''), c, 'differenza_id', 'Trattenuta');
    }).join('') + '</div>';
}

if (typeof caricaSchedaCommessa === 'function') {
  const caricaSchedaCommessaSenzaSubc = caricaSchedaCommessa;
  // eslint-disable-next-line no-global-assign
  caricaSchedaCommessa = async function(commessaId) {
    ['cmd-subappalto-cantiere', 'cmd-conto-lavorazione'].forEach(function(id) { if (ge(id)) ge(id).innerHTML = ''; });
    try { await verificaSubappaltoCantiereDisponibile(); } catch (e) { /* senza */ }
    const esito = await caricaSchedaCommessaSenzaSubc.apply(this, arguments);
    try {
      if (SUBC.attivo === true) {
        const dati = await leggiSubappaltoCantiere(commessaId);
        if (dati && commessaApertaId === commessaId) disegnaSubappaltoCommessa(commessaId);
        await caricaContoLavorazioneCommessa(commessaId);
      }
    } catch (e) { console.warn('Subappaltatori in cantiere:', e); }
    return esito;
  };
}

// ── Decisioni del titolare (penale e trattenuta) ──────────────────────
async function apriTrattenutaDaCommessa(campo, id) {
  const dati = SUBC.dati;
  if (ROLE !== 'titolare' || !dati) return;
  const x = (campo === 'assenza_id' ? dati.assenze : dati.contestazioni).find(function(r) { return r.id === id; });
  if (!x) return;
  const t = (dati.trattenute || []).find(function(r) { return r[campo] === id; });
  apriFormTrattenuta({ id: id, tipo: campo === 'assenza_id' ? 'penale' : 'lavoro', commessa_id: dati.commessa_id, subappaltatore: x.subappaltatore, giorno: x.giorno,
    numero: x.numero, posizione_codice: x.posizione_codice, testo: x.motivo || x.nota, foto_path: x.foto_path, prima: t });
}

async function apriDecisioniSubappalto(commessaId) {
  if (ROLE !== 'titolare' || !(await verificaSubappaltoCantiereDisponibile())) return;
  const { data, error } = await db.rpc('decisioni_subappalto', { p_commessa_id: commessaId || null });
  if (error) { toast('Decisioni non lette: ' + error.message, 'err'); return; }
  SUBC.decisioni = data || [];
  finestraSubappalto('m-decisioni-subappalto', '<h3>⚖️ Subappaltatori: penali e trattenute</h3>' +
    (SUBC.decisioni.length ? SUBC.decisioni.map(function(d, i) {
      return '<div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;flex-wrap:wrap;padding:8px 0;border-top:0.5px solid var(--bo)">' +
        '<div style="min-width:0"><div style="font-size:13px;font-weight:700">' + esc(d.commessa_codice || '') + ' · ' + htmlTitoloDecisioneSubc(d) + '</div>' +
        '<div style="font-size:12px;color:var(--m)">' + (d.testo ? esc(d.testo) + ' · ' : '') + esc(d.da_nome || '') + '</div></div>' +
        '<div style="display:flex;gap:6px">' + (d.foto_path ? '<button type="button" class="btn sm" data-path="' + esc(d.foto_path) + '" onclick="apriFotoDifferenza(this.dataset.path)">📷 Foto</button>' : '') +
        '<button type="button" class="btn sm p" onclick="apriFormTrattenuta(SUBC.decisioni[' + i + '])">⚖️ Decidi</button></div></div>';
    }).join('') : '<div class="empty">Niente da decidere 🎉</div>') +
    '<div class="ma"><button class="btn" onclick="closeM(\'m-decisioni-subappalto\')">Chiudi</button></div>', 620);
}

function htmlTitoloDecisioneSubc(d) {
  return d.tipo === 'penale' ? '🚫 ' + esc(d.subappaltatore) + ' assente il ' + esc(fd(d.giorno))
    : '🔧 ' + esc(d.subappaltatore) + ' · contestazione n. ' + esc(d.numero) + (d.posizione_codice ? ' · ' + esc(d.posizione_codice) : '');
}

function apriFormTrattenuta(d) {
  if (!d || ROLE !== 'titolare') return;
  SUBC.decisione = d;
  closeM('m-decisioni-subappalto');
  const p = d.prima || null;
  const parola = d.tipo === 'penale' ? 'la penale' : 'la trattenuta';
  finestraSubappalto('m-trattenuta-subappalto', '<h3>⚖️ ' + (d.tipo === 'penale' ? 'Penale' : 'Trattenuta') + '</h3>' +
    '<div class="al2 i" style="font-size:13px">' + htmlTitoloDecisioneSubc(d) + (d.testo ? '<div>' + esc(d.testo) + '</div>' : '') + '</div>' +
    '<div class="f"><label>Decisione *</label><select id="mts-applica" onchange="ge(\'mts-importo-box\').style.display = this.value === \'si\' ? \'\' : \'none\'">' +
      '<option value="">Scegli…</option><option value="si"' + (p && p.esito === 'applicata' ? ' selected' : '') + '>Applico ' + parola + '</option><option value="no"' + (p && p.esito !== 'applicata' ? ' selected' : '') + '>Non applico ' + parola + '</option></select></div>' +
    '<div class="f" id="mts-importo-box" style="display:' + (p && p.esito === 'applicata' ? '' : 'none') + '"><label>Importo € *</label><input type="text" inputmode="decimal" id="mts-importo" value="' + esc(p && p.importo ? String(p.importo).replace('.', ',') : '') + '"></div>' +
    '<div class="f"><label>Motivo *</label><textarea id="mts-motivo" rows="3" maxlength="1000" style="width:100%" placeholder="Es. penale da contratto (almeno 5 caratteri)">' + esc(p ? p.motivo : '') + '</textarea></div>' +
    '<div style="font-size:12px;color:var(--m)">L\'importo si scala dal prossimo SAL del subappaltatore in questa commessa. Lo vedono titolare, segreteria e Acquisti; il capo tecnico no.</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeM(\'m-trattenuta-subappalto\')">Annulla</button>' +
    '<button class="btn p" id="mts-salva" onclick="salvaTrattenutaSubappalto()">Salva la decisione</button></div>', 500);
}

async function salvaTrattenutaSubappalto() {
  const d = SUBC.decisione;
  if (!d) return;
  const scelta = v('mts-applica');
  const importo = scelta === 'si' ? numeroScrittoSubappalto(v('mts-importo')) : null;
  const motivo = v('mts-motivo').trim();
  if (!scelta) { toast('Scegli se applicarla', 'err'); return; }
  if (scelta === 'si' && !(importo > 0)) { toast('Scrivi l\'importo', 'err'); return; }
  if (motivo.length < 5) { toast('Scrivi il motivo (almeno 5 caratteri)', 'err'); return; }
  const b = ge('mts-salva');
  b.disabled = true;
  const { error } = await db.rpc('decidi_trattenuta_subappalto', { p_assenza_id: d.tipo === 'penale' ? d.id : null, p_differenza_id: d.tipo === 'lavoro' ? d.id : null,
    p_applica: scelta === 'si', p_importo: importo, p_motivo: motivo });
  b.disabled = false;
  if (error) { toast('Decisione non salvata: ' + error.message, 'err'); return; }
  closeM('m-trattenuta-subappalto');
  toast('Decisione salvata ✓', 'ok');
  await ricaricaSubappalto(d.commessa_id);
  if (typeof ricaricaDopoAzioneAvviso === 'function') await ricaricaDopoAzioneAvviso();
  if (ge('pg-decisioni') && ge('pg-decisioni').classList.contains('on') && typeof loadDecisioni === 'function') await loadDecisioni();
}

if (typeof registraTipoDecisione === 'function') {
  const nienteQui = async function() { return { error: { message: 'usa «⚖️ Decidi» per scrivere importo e motivo' } }; };
  [['penale_subappalto', '🚫', 'Penale al subappaltatore'], ['trattenuta_subappalto', '🤝', 'Trattenuta al subappaltatore']].forEach(function(t) {
    registraTipoDecisione(t[0], { icona: t[1], nome: t[2], approva: nienteQui, rifiuta: nienteQui });
    if (typeof TIPI_AVVISO !== 'undefined' && !TIPI_AVVISO[t[0]]) TIPI_AVVISO[t[0]] = { icona: t[1], nome: t[2] };
    if (typeof registraAzioneRapidaAvviso === 'function') {
      registraAzioneRapidaAvviso(t[0], {
        etichetta: '⚖️ Decidi',
        puo: function() { return ROLE === 'titolare' && SUBC.attivo !== false; },
        fai: function(a) { closeM('m-avvisi'); return apriDecisioniSubappalto(a.rif_id); }
      });
    }
  });
}
// «✅ Approva» e «❌ Rifiuta» della pagina Decisioni: qui serve l'importo
if (typeof apriDecisione === 'function') {
  const apriDecisioneSenzaSubc = apriDecisione;
  // eslint-disable-next-line no-global-assign
  apriDecisione = async function(id) {
    let a = decisioneInMemoria(id);
    if (!a && typeof leggiAvviso === 'function') a = await leggiAvviso(id);
    if (a && ['penale_subappalto', 'trattenuta_subappalto'].includes(a.tipo) && ROLE === 'titolare') return apriDecisioniSubappalto(a.rif_id);
    return apriDecisioneSenzaSubc.apply(this, arguments);
  };
}

// ── Ordini al subappaltatore e SAL (js/111) ───────────────────────────
function trattenuteOrdine(ordineId) {
  const m = typeof ordiniSubappaltoCommessa !== 'undefined' ? ordiniSubappaltoCommessa : null;
  const dati = m && datiSubappalto(m.commessa.id);
  return ((dati && dati.trattenute) || []).filter(function(t) { return t.esito === 'applicata' && (t.ordini || []).includes(ordineId); });
}

if (typeof caricaOrdiniSubappaltoCommessa === 'function') {
  const caricaOrdiniSubappaltoSenzaTrattenute = caricaOrdiniSubappaltoCommessa;
  // eslint-disable-next-line no-global-assign
  caricaOrdiniSubappaltoCommessa = async function(commessa) {
    try { if (commessa && vedeImportiSubappalto() && RUOLI_VEDONO_SUBAPPALTI.includes(ROLE)) await leggiSubappaltoCantiere(commessa.id); } catch (e) { /* senza */ }
    return caricaOrdiniSubappaltoSenzaTrattenute.apply(this, arguments);
  };
}
// Il SAL appena registrato scala le trattenute: si rileggono
if (typeof salvaSalSubappalto === 'function') {
  const salvaSalSenzaTrattenute = salvaSalSubappalto;
  // eslint-disable-next-line no-global-assign
  salvaSalSubappalto = async function() {
    SUBC.letture = {};
    const esito = await salvaSalSenzaTrattenute.apply(this, arguments);
    if (SUBC.dati && typeof commessaApertaId !== 'undefined' && SUBC.dati.commessa_id === commessaApertaId) disegnaSubappaltoCommessa(commessaApertaId);
    return esito;
  };
}
if (typeof htmlOrdineSubappalto === 'function') {
  const htmlOrdineSubappaltoSenzaTrattenute = htmlOrdineSubappalto;
  // eslint-disable-next-line no-global-assign
  htmlOrdineSubappalto = function(o) {
    const html = htmlOrdineSubappaltoSenzaTrattenute.apply(this, arguments);
    if (!vedeImportiSubappalto() || o.stato === 'annullato') return html;
    const tr = trattenuteOrdine(o.id);
    if (!tr.length) return html;
    const perSal = {};
    tr.forEach(function(t) { (t.scalature || []).filter(function(x) { return x.ordine_id === o.id; }).forEach(function(x) { (perSal[x.sal_id] = perSal[x.sal_id] || []).push({ t: t, x: x }); }); });
    const sal = (ordiniSubappaltoCommessa && ordiniSubappaltoCommessa.sal[o.id]) || [];
    const righeSal = sal.filter(function(s) { return perSal[s.id]; }).map(function(s) {
      const tot = perSal[s.id].reduce(function(n, r) { return n + Number(r.x.importo || 0); }, 0);
      return '<div>SAL ' + esc(s.numero) + ': trattenute − ' + esc(euroSubc(tot)) + ' (' + perSal[s.id].map(function(r) { return esc(nomeTrattenuta(r.t)); }).join(', ') + ') → <b>da pagare ' + esc(euroSubc(Number(s.netto) - tot)) + '</b></div>';
    });
    const daScalare = tr.filter(function(t) { return residuoTrattenuta(t) > 0; });
    const extra = '<div data-subc-trattenute="' + esc(o.id) + '" style="font-size:12px;margin-top:6px">' + righeSal.join('') +
      (daScalare.length ? '<div class="al2 w" style="margin:4px 0 0">🔻 Da scalare ' + (o.stato === 'emesso' ? 'nel prossimo SAL' : '(ordine chiuso: si scala dal prossimo SAL di un altro ordine)') + ': <b>' +
        esc(euroSubc(daScalare.reduce(function(n, t) { return n + residuoTrattenuta(t); }, 0))) + '</b> — ' +
        daScalare.map(function(t) { return esc(nomeTrattenuta(t)) + ' ' + esc(euroSubc(residuoTrattenuta(t))); }).join(', ') + '</div>' : '') + '</div>';
    const i = html.lastIndexOf('</div>');
    return html.slice(0, i) + extra + html.slice(i);
  };
}
if (typeof anteprimaSalSubappalto === 'function') {
  const anteprimaSalSenzaTrattenute = anteprimaSalSubappalto;
  // eslint-disable-next-line no-global-assign
  anteprimaSalSubappalto = function() {
    anteprimaSalSenzaTrattenute.apply(this, arguments);
    const box = ge('msal-anteprima');
    const o = box && ordineSubappaltoAperto(box.dataset.ordine);
    const perc = numeroScrittoSubappalto(v('msal-perc'));
    if (!o || !(perc > Number(o.percentuale_sal || 0) && perc <= 100)) return;
    const resta = trattenuteOrdine(o.id).reduce(function(n, t) { return n + residuoTrattenuta(t); }, 0);
    if (!resta) return;
    const c = calcoloSalSubappalto(o, ordiniSubappaltoCommessa.sal[o.id] || [], perc);
    const togli = Math.min(resta, c.netto);
    box.insertAdjacentHTML('beforeend', '<div data-subc-sal>🔻 Trattenute − ' + esc(euroSubc(togli)) + ' → da pagare <b>' + esc(euroSubc(c.netto - togli)) + '</b>' +
      (resta > togli ? ' (restano ' + esc(euroSubc(resta - togli)) + ' per il SAL dopo)' : '') + '</div>');
  };
}

// ── DDT di conto lavorazione (js/14) ──────────────────────────────────
function boxContoLavorazione() {
  let box = ge('ddt-conto-box');
  if (box) return box;
  const luogo = ge('ddt-luogo') && ge('ddt-luogo').closest('.f');
  if (!luogo) return null;
  box = document.createElement('div');
  box.id = 'ddt-conto-box';
  box.innerHTML = '<div class="f"><label>Conto lavorazione (materiali al subappaltatore)</label><select id="ddt-conto" onchange="cambiaContoLavorazioneDDT()">' +
      '<option value="">No, DDT normale</option><option value="consegna">📤 Consegna al subappaltatore</option><option value="rientro">📥 Rientro dal subappaltatore</option></select></div>' +
    '<div id="ddt-conto-campi" style="display:none"><div class="fr"><div class="f"><label>Commessa *</label><select id="ddt-conto-commessa" onchange="cambiaCommessaContoDDT()"></select></div>' +
      '<div class="f"><label>Subappaltatore *</label><select id="ddt-conto-sub"></select></div></div>' +
      '<div class="al2 i" style="font-size:12px;margin-bottom:8px">Righe senza prezzo: questo DDT non si fattura e il cliente non lo vede nel portale. Il destinatario sul PDF è il subappaltatore (TOLI FIRE per il rientro).</div></div>';
  luogo.parentNode.insertBefore(box, luogo);
  return box;
}

async function preparaContoLavorazioneDDT() {
  const d = SUBC.ddt;
  d.pronto = false;
  const box = boxContoLavorazione();
  const attivo = RUOLI_CONTO_LAVORAZIONE.includes(ROLE) && (await verificaSubappaltoCantiereDisponibile());
  if (!box) return;
  box.style.display = attivo ? '' : 'none';
  ge('ddt-conto').value = '';
  ge('ddt-conto-campi').style.display = 'none';
  if (attivo && !d.inModifica) d.pronto = true;
}

async function caricaScelteContoLavorazione() {
  const d = SUBC.ddt;
  const [rc, rs] = await Promise.all([
    db.from('commesse').select('id, codice, titolo, cliente_id, clienti(ragione_sociale)').neq('stato', 'annullata').order('codice', { ascending: false }),
    db.from('subappaltatori').select('id, ragione_sociale, attivo').order('ragione_sociale')
  ]);
  if (rc.error || rs.error) { toast('Commesse o subappaltatori non letti: ' + (rc.error || rs.error).message, 'err'); return false; }
  d.commesse = rc.data || [];
  d.subappaltatori = rs.data || [];
  const cPrima = ge('ddt-conto-commessa').value, sPrima = ge('ddt-conto-sub').value;
  ge('ddt-conto-commessa').innerHTML = '<option value="">Scegli…</option>' + d.commesse.map(function(c) {
    return '<option value="' + esc(c.id) + '">' + esc(c.codice || '') + (c.clienti ? ' · ' + esc(c.clienti.ragione_sociale) : '') + (c.titolo ? ' · ' + esc(c.titolo) : '') + '</option>'; }).join('');
  ge('ddt-conto-sub').innerHTML = '<option value="">Scegli…</option>' + d.subappaltatori.map(function(s) {
    return '<option value="' + esc(s.id) + '">' + esc(s.ragione_sociale) + (s.attivo === false ? ' (non attivo)' : '') + '</option>'; }).join('');
  ge('ddt-conto-commessa').value = cPrima;
  ge('ddt-conto-sub').value = sPrima;
  return true;
}

async function cambiaContoLavorazioneDDT() {
  const tipo = v('ddt-conto');
  ge('ddt-conto-campi').style.display = tipo ? '' : 'none';
  const causale = ge('ddt-causale');
  const automatiche = Object.keys(TIPI_CONTO_LAVORAZIONE).map(function(k) { return TIPI_CONTO_LAVORAZIONE[k].causale; });
  if (tipo && (!causale.value.trim() || automatiche.includes(causale.value))) causale.value = TIPI_CONTO_LAVORAZIONE[tipo].causale;
  if (!tipo && automatiche.includes(causale.value)) causale.value = '';
  if (tipo) { ge('ddt-odl').value = ''; await caricaScelteContoLavorazione(); }
}

function cambiaCommessaContoDDT() {
  const c = (SUBC.ddt.commesse || []).find(function(x) { return x.id === v('ddt-conto-commessa'); });
  const cli = ge('ddt-cli');
  if (!c || !cli || !c.cliente_id) return;
  if (!Array.from(cli.options).some(function(o) { return o.value === c.cliente_id; })) cli.add(new Option((c.clienti && c.clienti.ragione_sociale) || 'Cliente', c.cliente_id));
  cli.value = c.cliente_id;
  caricaSediDDT(c.cliente_id);
}

// Chiamata da saveDdt (js/14). null = non salvare; {} = niente da aggiungere.
function campiContoLavorazioneDDT() {
  if (SUBC.attivo !== true || !SUBC.ddt.pronto || !RUOLI_CONTO_LAVORAZIONE.includes(ROLE) || !ge('ddt-conto')) return {};
  const tipo = v('ddt-conto');
  if (!tipo) return { conto_lavorazione: null, commessa_id: null, subappaltatore_id: null };
  if (!v('ddt-conto-commessa') || !v('ddt-conto-sub')) { toast('Conto lavorazione: scegli la commessa e il subappaltatore', 'err'); return null; }
  return { conto_lavorazione: tipo, commessa_id: v('ddt-conto-commessa'), subappaltatore_id: v('ddt-conto-sub'), odl_id: null };
}

if (typeof initDDTModal === 'function') {
  const initDDTModalSenzaConto = initDDTModal;
  // eslint-disable-next-line no-global-assign
  initDDTModal = async function() {
    try { await preparaContoLavorazioneDDT(); } catch (e) { console.warn('Conto lavorazione:', e); }
    return initDDTModalSenzaConto.apply(this, arguments);
  };
}
if (typeof modificaDDT === 'function') {
  const modificaDDTSenzaConto = modificaDDT;
  // eslint-disable-next-line no-global-assign
  modificaDDT = async function(ddtId) {
    SUBC.ddt.inModifica = true;
    let esito;
    try { esito = await modificaDDTSenzaConto.apply(this, arguments); } finally { SUBC.ddt.inModifica = false; }
    if (SUBC.attivo === true && ge('ddt-conto') && v('ddt-id') === ddtId) {
      const { data, error } = await db.from('ddt').select('conto_lavorazione, commessa_id, subappaltatore_id').eq('id', ddtId).maybeSingle();
      if (error || !data || v('ddt-id') !== ddtId) return esito;   // non letto: salvando il conto lavorazione resta com'era
      if (data.conto_lavorazione) {
        ge('ddt-conto').value = data.conto_lavorazione;
        ge('ddt-conto-campi').style.display = '';
        if (!(await caricaScelteContoLavorazione())) return esito;
        ge('ddt-conto-commessa').value = data.commessa_id || '';
        ge('ddt-conto-sub').value = data.subappaltatore_id || '';
      }
      SUBC.ddt.pronto = true;
    }
    return esito;
  };
}

// PDF: destinatario il subappaltatore (TOLI FIRE per il rientro), niente prezzi
if (typeof stampaDDT === 'function') {
  const stampaDDTSenzaConto = stampaDDT;
  // eslint-disable-next-line no-global-assign
  stampaDDT = async function(ddtId, datiPortale) {
    if (datiPortale || !RUOLI_CONTO_LAVORAZIONE.includes(ROLE) || !(await verificaSubappaltoCantiereDisponibile())) return stampaDDTSenzaConto.apply(this, arguments);
    const { data: d, error } = await db.from('ddt')
      .select('id, numero, data_emissione, causale, note, luogo_consegna, conto_lavorazione, commessa_id, subappaltatore_id').eq('id', ddtId).maybeSingle();
    if (error || !d || !d.conto_lavorazione) return stampaDDTSenzaConto.apply(this, arguments);
    const [rc, rs, rr] = await Promise.all([
      db.from('commesse').select('codice').eq('id', d.commessa_id).maybeSingle(),
      db.from('subappaltatori').select('ragione_sociale, partita_iva, indirizzo').eq('id', d.subappaltatore_id).maybeSingle(),
      db.from('ddt_righe').select('*').eq('ddt_id', ddtId).order('id')
    ]);
    if (rc.error || rs.error || rr.error) { toast('Errore PDF: ' + (rc.error || rs.error || rr.error).message, 'err'); return; }
    const sub = rs.data || { ragione_sociale: 'Subappaltatore' };
    const destinatario = d.conto_lavorazione === 'consegna'
      ? { ragione_sociale: sub.ragione_sociale, piva: sub.partita_iva, indirizzo_fattura: sub.indirizzo }
      : { ragione_sociale: 'TOLI FIRE', piva: '02490980501', indirizzo_fattura: 'Via Bellatalla 62, Ospedaletto', cap_fattura: '56121', citta_fattura: 'Pisa' };
    const note = ['Commessa ' + ((rc.data && rc.data.codice) || ''), d.conto_lavorazione === 'rientro' ? 'Rientro da ' + sub.ragione_sociale : '', d.note || ''].filter(Boolean).join(' — ');
    return stampaDDTSenzaConto.call(this, ddtId, {
      ddt: { numero: d.numero, data_emissione: d.data_emissione, causale: d.causale || TIPI_CONTO_LAVORAZIONE[d.conto_lavorazione].causale, note: note,
             luogo_consegna: d.luogo_consegna, clienti: destinatario, senza_prezzi: true },
      righe: rr.data || []
    });
  };
}

// Commessa: cosa è uscito e cosa è rientrato
async function caricaContoLavorazioneCommessa(commessaId) {
  const box = ge('cmd-conto-lavorazione');
  if (!box) return;
  box.innerHTML = '';
  if (!RUOLI_CONTO_LAVORAZIONE.includes(ROLE) || SUBC.attivo !== true) return;
  const { data, error } = await db.from('ddt')
    .select('id, numero, data_emissione, conto_lavorazione, subappaltatore_id, ddt_righe(codice, descrizione, um, unita_misura, quantita)')
    .eq('commessa_id', commessaId).not('conto_lavorazione', 'is', null).is('eliminato_il', null).order('data_emissione', { ascending: true });
  if (commessaApertaId !== commessaId) return;
  if (error) { console.warn('Conto lavorazione:', error.message); return; }
  if (!(data || []).length) return;
  const { data: subs } = await db.from('subappaltatori').select('id, ragione_sociale').in('id', data.map(function(d) { return d.subappaltatore_id; }));
  if (commessaApertaId !== commessaId) return;
  const nome = function(id) { const s = (subs || []).find(function(x) { return x.id === id; }); return s ? s.ragione_sociale : 'Subappaltatore'; };
  const voci = {};
  data.forEach(function(d) {
    (d.ddt_righe || []).forEach(function(r) {
      const um = r.um || '';
      const k = [d.subappaltatore_id, (r.codice || '').trim().toLowerCase(), (r.descrizione || '').trim().toLowerCase(), um.trim().toLowerCase()].join('|');
      const x = voci[k] = voci[k] || { sub: nome(d.subappaltatore_id), codice: r.codice, descrizione: r.descrizione, um: um, consegna: 0, rientro: 0 };
      x[d.conto_lavorazione] += Number(r.quantita) || 0;
    });
  });
  const num = function(n) { return Number(n).toLocaleString('it-IT', { maximumFractionDigits: 2 }); };
  box.innerHTML = '<div class="card"><div style="font-size:14px;font-weight:700">📦 Materiali in conto lavorazione (' + data.length + ' DDT)</div>' +
    '<div style="overflow-x:auto;margin-top:6px"><table style="width:100%;font-size:12px;border-collapse:collapse"><tr style="color:var(--m);text-align:left"><th>Materiale</th><th>Subappaltatore</th><th style="text-align:right">Uscito</th><th style="text-align:right">Rientrato</th><th style="text-align:right">Dal subappaltatore</th></tr>' +
    Object.keys(voci).map(function(k) {
      const x = voci[k];
      return '<tr style="border-top:0.5px solid var(--bo)"><td>' + (x.codice ? esc(x.codice) + ' — ' : '') + esc(x.descrizione || '') + '</td><td>' + esc(x.sub) + '</td><td style="text-align:right">' + num(x.consegna) + ' ' + esc(x.um) +
        '</td><td style="text-align:right">' + num(x.rientro) + ' ' + esc(x.um) + '</td><td style="text-align:right;font-weight:700">' + num(x.consegna - x.rientro) + ' ' + esc(x.um) + '</td></tr>';
    }).join('') + '</table></div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">' + data.map(function(d) {
      return '<button type="button" class="btn sm" data-id="' + esc(d.id) + '" onclick="stampaDDT(this.dataset.id)">' + TIPI_CONTO_LAVORAZIONE[d.conto_lavorazione].breve + ' DDT ' + esc(d.numero) + ' del ' + esc(fd(d.data_emissione)) + '</button>';
    }).join('') + '</div></div>';
}
