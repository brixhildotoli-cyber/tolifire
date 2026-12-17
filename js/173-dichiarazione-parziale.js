// =====================================================================
// F21.6 — DICHIARAZIONE PARZIALE (sql/351).
// La dichiarazione di corretta posa (js/37) può uscire PARZIALE: le
// posizioni P-xx non spuntate sono escluse, con il motivo da una lista
// stampato nel PDF. Questo file:
//   - verifica se c'è sql/351 (dichiarazione_parziale_attiva; senza, 404 e
//     tutto come prima: js/37 non mostra motivi né elenco nel PDF);
//   - dopo il salvataggio del PDF nella cartella Chiusura registra l'elenco
//     sul documento finale della commessa (registra_dichiarazione_parziale:
//     stesso giro di controllo, firma e consegna di F21.5, js/172). Una
//     dichiarazione successiva che comprende l'esclusa la chiude;
//   - commessa, riquadro «📑 Documenti finali» (js/172): sotto la corretta
//     posa «🚫 Dichiarazione PARZIALE» con le escluse, il motivo, il prossimo
//     promemoria e le escluse già chiuse;
//   - ingegnere, «✍️ Da firmare»: la riga dice che firma una parziale e quali
//     posizioni sono escluse;
//   - Cosa tocca a me (js/46): segreteria «Dichiarazioni parziali: posizioni
//     ancora escluse» UNA VOLTA AL MESE (promemoria del mese scaduto; «🔁
//     Ricordamelo tra un mese»); titolare «Dichiarazioni parziali sopra la
//     soglia» (regola soglia_parziale_titolare, Impostazioni > Regole), che
//     compare anche nella pagina ⚖️ Decisioni (js/60): «👁 Visto».
// NESSUN BLOCCO (regola di Erika): l'emissione e il giro dei documenti
// finali vanno avanti come prima; senza motivo solo avviso e conferma.
// =====================================================================

const DICH_PARZIALE = { attiva: null, inVerifica: null, commessaId: null, dati: null, inCorso: false };
const RUOLI_DICH_PARZIALE_COMMESSA = ['titolare', 'segreteria', 'capo_tecnico'];
const RUOLI_DICH_PARZIALE_LETTURA = ['titolare', 'segreteria', 'capo_tecnico', 'ingegnere'];

async function verificaDichiarazioneParzialeDisponibile() {
  if (DICH_PARZIALE.attiva !== null) return DICH_PARZIALE.attiva;
  if (!DICH_PARZIALE.inVerifica) DICH_PARZIALE.inVerifica = verificaDichParzialeUnaVolta().finally(function() { DICH_PARZIALE.inVerifica = null; });
  return DICH_PARZIALE.inVerifica;
}

async function verificaDichParzialeUnaVolta() {
  try {
    const { data, error } = await db.rpc('dichiarazione_parziale_attiva');
    if (!error) DICH_PARZIALE.attiva = data === true;
    else if (error.code === 'PGRST202' || error.code === '42883' || /dichiarazione_parziale_attiva/.test(error.message || '')) DICH_PARZIALE.attiva = false;   // sql/351 non c'è
    else return false;
  } catch (e) { return false; }
  return DICH_PARZIALE.attiva;
}

// ── Piccoli aiuti ───────────────────────────────────────────────────
function dataDichParziale(t) { return t ? new Date(t).toLocaleDateString('it-IT') : ''; }
function testoEsclusaParziale(x) {
  const nome = typeof nomeMotivoEsclusione === 'function' ? nomeMotivoEsclusione(x.motivo) : (x.motivo || '');
  return x.posizione + (x.ubicazione ? ' · ' + x.ubicazione : '') + ': ' +
    (x.motivo === 'altro' ? (x.nota || 'motivo non indicato') : [nome || 'motivo non indicato', x.nota || ''].filter(Boolean).join(' — '));
}
function eCopertaParziale(x) { return !!x && x.motivo === (typeof MOTIVO_ESCLUSIONE_COPERTA !== 'undefined' ? MOTIVO_ESCLUSIONE_COPERTA : 'coperta_altra_dichiarazione'); }
function nomeTipoParziale(tipo) {
  return typeof nomeTipoDocFin === 'function' ? nomeTipoDocFin(tipo) : (tipo === 'dico_37_08' ? 'DiCo' : 'Dichiarazione di corretta posa in opera');
}

// ── Registrazione dopo il salvataggio del PDF (js/37) ─────────────────
async function registraEsclusioniDichiarazione(commessaId, tipo, documentoId, esclusioni) {
  if (!(await verificaDichiarazioneParzialeDisponibile())) return null;
  const { data, error } = await db.rpc('registra_dichiarazione_parziale', {
    p_commessa_id: commessaId, p_tipo: tipo, p_documento_id: documentoId, p_esclusioni: esclusioni || []
  });
  DICH_PARZIALE.commessaId = null;
  DICH_PARZIALE.dati = null;
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
  if (error) return { errore: error.message };
  return data || {};
}

async function leggiDichiarazioniParziali(commessaId) {
  if (!RUOLI_DICH_PARZIALE_LETTURA.includes(ROLE) || !(await verificaDichiarazioneParzialeDisponibile())) return null;
  const { data, error } = await db.rpc('dichiarazioni_parziali', commessaId ? { p_commessa_id: commessaId } : {});
  if (error) { console.warn('Dichiarazioni parziali:', error.message); return null; }
  return data || [];
}

// ── Commessa: riquadro «📑 Documenti finali» (js/172) ───────────────────
function htmlParzialeCommessa(r) {
  // aperte = non coperte da un'altra dichiarazione (le coperte non restano aperte)
  const aperte = (r.esclusioni || []).filter(function(x) { return !eCopertaParziale(x); });
  const coperte = (r.esclusioni || []).filter(eCopertaParziale);
  const chiuse = r.esclusioni_chiuse || [];
  let h = '';
  if (r.parziale && aperte.length) {
    const bottoni = [];
    if (['titolare', 'segreteria'].includes(ROLE)) bottoni.push('<button type="button" class="btn sm" data-id="' + esc(r.id) + '" onclick="rinviaPromemoriaParziale(this.dataset.id)">🔁 Ricordamelo tra un mese</button>');
    if (ROLE === 'titolare' && r.sopra_soglia && !r.vista_titolare_il) bottoni.push('<button type="button" class="btn sm p" data-id="' + esc(r.id) + '" onclick="segnaParzialeVista(this.dataset.id)">👁 Visto</button>');
    h += '<div class="al2 w" style="font-size:12px;margin:6px 0 0" data-dich-parziale="' + esc(r.tipo) + '">🚫 <b>Dichiarazione PARZIALE</b>' +
      (r.dal ? ' dal ' + esc(dataDichParziale(r.dal)) : '') + ': ' + (aperte.length === 1 ? 'una posizione esclusa' : aperte.length + ' posizioni escluse') +
      ', restano aperte finché una dichiarazione successiva non le comprende.' +
      '<div style="margin-top:4px">' + aperte.map(function(x) { return '<div>• ' + esc(testoEsclusaParziale(x)) + '</div>'; }).join('') + '</div>' +
      '<div style="margin-top:4px;color:var(--m)">' + (r.documento ? 'PDF: ' + esc(r.documento.nome_file) + '. ' : '') +
        (r.promemoria_il ? 'Prossimo promemoria alla segreteria: ' + esc(fd(r.promemoria_il)) + '.' : '') +
        (r.sopra_soglia ? ' Commessa sopra la soglia del titolare' + (r.soglia !== null && r.soglia !== undefined ? ' (' + esc(euro(r.soglia)) + ')' : '') +
          (r.vista_titolare_il ? ': vista da ' + esc(r.vista_titolare_da_nome || 'titolare') + ' il ' + esc(dataDichParziale(r.vista_titolare_il)) + '.' : ': la vede il titolare.') : '') + '</div>' +
      (coperte.length ? '<div style="margin-top:4px;color:var(--m)">Coperte da un\'altra dichiarazione (non restano aperte): ' + esc(coperte.map(function(x) { return x.posizione + (x.nota ? ' (' + x.nota + ')' : ''); }).join(', ')) + '</div>' : '') +
      (bottoni.length ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' + bottoni.join('') + '</div>' : '') + '</div>';
  } else if (coperte.length) {
    h += '<div style="font-size:12px;margin:6px 0 0;color:var(--m)" data-dich-parziale="' + esc(r.tipo) + '">ℹ️ Dichiarazione PARZIALE: ' +
      (coperte.length === 1 ? 'una posizione esclusa coperta' : coperte.length + ' posizioni escluse coperte') + ' da un\'altra dichiarazione (es. DiCo dell\'impianto), nessuna resta aperta: ' +
      esc(coperte.map(function(x) { return x.posizione + (x.nota ? ' (' + x.nota + ')' : ''); }).join(', ')) + '.</div>';
  }
  if (chiuse.length) {
    h += '<details style="margin-top:4px;font-size:11px" data-dich-parziale-chiuse="' + esc(r.tipo) + '"><summary style="cursor:pointer;color:var(--m)">Escluse poi dichiarate (' + chiuse.length + ')</summary>' +
      chiuse.map(function(x) {
        return '<div style="padding:2px 0">✅ ' + esc(testoEsclusaParziale(x)) + ' · chiusa il ' + esc(dataDichParziale(x.chiusa_il)) +
          (x.documento ? ' con ' + esc(x.documento) : '') + (x.chiusa_da_nome ? ' (' + esc(x.chiusa_da_nome) + ')' : '') + '</div>';
      }).join('') + '</details>';
  }
  return h;
}

async function aggiungiParzialeDocFin(commessa) {
  if (!commessa || !RUOLI_DICH_PARZIALE_COMMESSA.includes(ROLE) || !(await verificaDichiarazioneParzialeDisponibile())) return;
  if (DICH_PARZIALE.commessaId !== commessa.id || !DICH_PARZIALE.dati) {
    const dati = await leggiDichiarazioniParziali(commessa.id);
    if (!dati) return;
    if (typeof commessaApertaId !== 'undefined' && commessaApertaId && commessaApertaId !== commessa.id) return;
    DICH_PARZIALE.dati = dati;
    DICH_PARZIALE.commessaId = commessa.id;
  }
  const box = ge('cmd-documenti-finali');
  if (!box) return;
  box.querySelectorAll('[data-dich-parziale], [data-dich-parziale-chiuse]').forEach(function(el) { el.remove(); });
  DICH_PARZIALE.dati.forEach(function(r) {
    const h = htmlParzialeCommessa(r);
    if (!h) return;
    const posto = box.querySelector('[data-docfin-sezione="' + r.tipo + '"]') || box.querySelector('[data-documento-finale="' + r.tipo + '"]');
    if (posto) posto.insertAdjacentHTML('beforeend', h);
  });
}

if (typeof disegnaStatiDocumentiFinali === 'function') {
  const disegnaStatiDocumentiFinaliSenzaParziale = disegnaStatiDocumentiFinali;
  // eslint-disable-next-line no-global-assign
  disegnaStatiDocumentiFinali = function(commessa) {
    const esito = disegnaStatiDocumentiFinaliSenzaParziale.apply(this, arguments);
    aggiungiParzialeDocFin(commessa).catch(function(e) { console.warn('Dichiarazione parziale:', e); });
    return esito;
  };
}
if (typeof caricaSchedaCommessa === 'function') {
  const caricaSchedaCommessaSenzaParziale = caricaSchedaCommessa;
  // eslint-disable-next-line no-global-assign
  caricaSchedaCommessa = async function() {
    DICH_PARZIALE.dati = null;
    DICH_PARZIALE.commessaId = null;
    return caricaSchedaCommessaSenzaParziale.apply(this, arguments);
  };
}

async function ridisegnaDopoParziale() {
  const commessaId = DICH_PARZIALE.commessaId;
  DICH_PARZIALE.dati = null;
  DICH_PARZIALE.commessaId = null;
  if (commessaId && typeof commessaApertaId !== 'undefined' && commessaApertaId === commessaId) await aggiungiParzialeDocFin({ id: commessaId });
  if (ge('m-dich-parziali') && ge('m-dich-parziali').classList.contains('on')) await apriElencoDichiarazioniParziali();
  if (typeof aggiornaToccaAMePiuTardi === 'function') aggiornaToccaAMePiuTardi();
}

async function rinviaPromemoriaParziale(id) {
  if (DICH_PARZIALE.inCorso || !id) return;
  DICH_PARZIALE.inCorso = true;
  try {
    const { data, error } = await db.rpc('rinvia_promemoria_parziale', { p_id: id });
    if (error) { toast('Promemoria non spostato: ' + error.message, 'err'); return; }
    toast('Te lo ricordo il ' + fd(data), 'ok');
  } finally { DICH_PARZIALE.inCorso = false; }
  await ridisegnaDopoParziale();
}

async function segnaParzialeVista(id) {
  if (ROLE !== 'titolare' || DICH_PARZIALE.inCorso || !id) return;
  DICH_PARZIALE.inCorso = true;
  try {
    const { error } = await db.rpc('segna_parziale_vista', { p_id: id });
    if (error) { toast('Non salvato: ' + error.message, 'err'); return; }
    toast('Dichiarazione parziale vista ✓', 'ok');
  } finally { DICH_PARZIALE.inCorso = false; }
  await ridisegnaDopoParziale();
}

// ── Elenco (da Cosa tocca a me e da ⚖️ Decisioni) ──────────────────────
async function apriElencoDichiarazioniParziali() {
  const elenco = await leggiDichiarazioniParziali();
  if (!elenco) { toast('Elenco non letto', 'err'); return; }
  let el = ge('m-dich-parziali');
  if (!el) {
    el = document.createElement('div');
    el.className = 'mbg';
    el.id = 'm-dich-parziali';
    document.body.appendChild(el);
  }
  const righe = elenco.filter(function(r) { return r.parziale; }).sort(function(a, b) {
    if (ROLE === 'titolare') return (b.sopra_soglia && !b.vista_titolare_il ? 1 : 0) - (a.sopra_soglia && !a.vista_titolare_il ? 1 : 0);
    return (b.promemoria_scaduto ? 1 : 0) - (a.promemoria_scaduto ? 1 : 0);
  }).map(function(r) {
    const aperte = (r.esclusioni || []).filter(function(x) { return !eCopertaParziale(x); });
    const bottoni = ['<button type="button" class="btn sm" data-id="' + esc(r.commessa_id) + '" onclick="closeM(\'m-dich-parziali\');openCommessaDetail(this.dataset.id)">📁 Apri la commessa</button>'];
    if (['titolare', 'segreteria'].includes(ROLE)) bottoni.push('<button type="button" class="btn sm" data-id="' + esc(r.id) + '" onclick="rinviaPromemoriaParziale(this.dataset.id)">🔁 Ricordamelo tra un mese</button>');
    if (ROLE === 'titolare' && r.sopra_soglia && !r.vista_titolare_il) bottoni.push('<button type="button" class="btn sm p" data-id="' + esc(r.id) + '" onclick="segnaParzialeVista(this.dataset.id)">👁 Visto</button>');
    return '<div style="padding:8px 0;border-top:0.5px solid var(--bo);font-size:13px" data-dich-parziale-riga="' + esc(r.id) + '"><b>' + esc(r.codice || '') + '</b>' +
      (r.cliente ? ' · ' + esc(r.cliente) : '') + (r.titolo ? ' · ' + esc(r.titolo) : '') +
      '<div style="font-size:12px">' + esc(nomeTipoParziale(r.tipo)) + ' parziale dal ' + esc(dataDichParziale(r.dal)) +
        (r.importo !== null && r.importo !== undefined ? ' · commessa ' + esc(euro(r.importo)) : '') +
        (r.sopra_soglia ? ' · <span style="color:var(--a)">sopra la soglia del titolare</span>' + (r.vista_titolare_il ? ' (vista da ' + esc(r.vista_titolare_da_nome || 'titolare') + ')' : '') : '') + '</div>' +
      '<div style="font-size:12px;color:var(--a)">' + aperte.map(function(x) { return '🚫 ' + esc(testoEsclusaParziale(x)); }).join('<br>') + '</div>' +
      (r.promemoria_il ? '<div style="font-size:11px;color:' + (r.promemoria_scaduto ? 'var(--r)' : 'var(--m)') + '">' + (r.promemoria_scaduto ? '⏰ Promemoria del mese: ' : 'Prossimo promemoria: ') + esc(fd(r.promemoria_il)) + '</div>' : '') +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">' + bottoni.join('') + '</div></div>';
  });
  el.innerHTML = '<div class="modal" style="max-width:580px"><button class="x" onclick="closeM(\'m-dich-parziali\')">×</button>' +
    '<h3>🚫 Dichiarazioni parziali</h3>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Posizioni escluse dalla dichiarazione di corretta posa (es. porta senza certificato). Restano aperte finché una dichiarazione successiva non le comprende: quando il motivo è risolto rigenera la dichiarazione dalla commessa con la posizione spuntata.</div>' +
    (righe.length ? righe.join('') : '<div class="empty" style="font-size:12px">✅ Nessuna dichiarazione parziale aperta.</div>') + '</div>';
  openM('m-dich-parziali');
}

// ── Ingegnere: «✍️ Da firmare» dice se è una parziale ─────────────────
if (typeof caricaDaFirmareIngegnere === 'function') {
  const caricaDaFirmareIngegnereSenzaParziale = caricaDaFirmareIngegnere;
  // eslint-disable-next-line no-global-assign
  caricaDaFirmareIngegnere = async function() {
    const esito = await caricaDaFirmareIngegnereSenzaParziale.apply(this, arguments);
    try {
      const box = ge('ing-da-firmare');
      if (!box || !box.querySelector('[data-da-firmare]') || !(await verificaDichiarazioneParzialeDisponibile())) return esito;
      const elenco = await leggiDichiarazioniParziali();
      (elenco || []).forEach(function(r) {
        const riga = box.querySelector('[data-da-firmare="' + r.id + '"]');
        if (!riga || riga.querySelector('[data-dich-parziale]')) return;
        // le escluse valgono solo se il PDF in firma è proprio quello della parziale
        const inFirma = (typeof DOCFIN !== 'undefined' && DOCFIN.daFirmare || []).find(function(x) { return x.id === r.id; });
        const stessoPdf = !!(inFirma && inFirma.documento && r.documento && inFirma.documento.id === r.documento.id);
        const aperte = (r.esclusioni || []).filter(function(x) { return !eCopertaParziale(x); });
        const coperte = (r.esclusioni || []).filter(eCopertaParziale);
        const div = document.createElement('div');
        div.setAttribute('data-dich-parziale', r.tipo);
        div.style.cssText = 'font-size:11px;margin-top:2px;color:' + (stessoPdf && aperte.length ? 'var(--a)' : 'var(--m)');
        // coperte da un'altra dichiarazione (es. DiCo): stampate nel PDF, non aperte
        const testoCoperte = coperte.length ? 'coperte da altra dichiarazione: ' + coperte.map(function(x) { return x.posizione; }).join(', ') : '';
        div.textContent = !stessoPdf
          ? 'ℹ️ Parziale: rigenerata. L\'elenco delle escluse registrato è di un altro PDF: guarda il PDF che firmi.'
          : aperte.length
            ? '🚫 Dichiarazione PARZIALE: escluse ' + aperte.map(testoEsclusaParziale).join(' · ') + (testoCoperte ? '; ' + testoCoperte : '') + '. Firmi solo le posizioni dichiarate.'
            : 'ℹ️ Posizioni ' + testoCoperte + '. Firmi solo le posizioni dichiarate.';
        const azioni = riga.querySelector('div[style*="flex"]');
        riga.insertBefore(div, azioni || null);
      });
    } catch (e) { console.warn('Dichiarazione parziale (da firmare):', e); }
    return esito;
  };
}

// ── Cosa tocca a me (js/46) e pagina ⚖️ Decisioni (js/60) ───────────────
if (typeof registraFonteToccaAMe === 'function') {
  const leggiParzialiGiro = async function(giro) {
    if (!(await verificaDichiarazioneParzialeDisponibile())) return null;
    return giro && giro.memo ? giro.memo('dichiarazioni-parziali', function() { return leggiDichiarazioniParziali(); }) : leggiDichiarazioniParziali();
  };
  // Segreteria: una volta al mese finché le escluse non hanno il documento
  registraFonteToccaAMe({
    id: 'dichiarazioni-parziali-mese', ruoli: ['segreteria'], icona: '🚫', priorita: 40,
    titolo: 'Dichiarazioni parziali: posizioni ancora escluse',
    vai: function() { apriElencoDichiarazioniParziali(); },
    conta: async function(giro) {
      const l = await leggiParzialiGiro(giro);
      if (!l) return null;
      const mese = l.filter(function(r) { return r.promemoria_scaduto; });
      const posizioni = mese.reduce(function(t, r) { return t + (r.esclusioni || []).length; }, 0);
      return { n: mese.length, nota: posizioni ? posizioni + (posizioni === 1 ? ' posizione esclusa' : ' posizioni escluse') + ': promemoria del mese' : '', livello: '' };
    }
  });
  // Titolare: sopra la soglia della regola, informativa (anche in Decisioni)
  registraFonteToccaAMe({
    id: 'dichiarazioni-parziali-titolare', ruoli: ['titolare'], icona: '🚫', priorita: 40,
    titolo: 'Dichiarazioni parziali sopra la soglia',
    vai: function() { apriElencoDichiarazioniParziali(); },
    conta: async function(giro) {
      const l = await leggiParzialiGiro(giro);
      if (!l) return null;
      const da = l.filter(function(r) { return r.sopra_soglia && !r.vista_titolare_il; });
      const soglia = da.length && da[0].soglia !== null && da[0].soglia !== undefined ? 'commesse sopra ' + euro(da[0].soglia) : '';
      return { n: da.length, nota: soglia ? soglia + ': da vedere (nessun blocco)' : '', livello: '' };
    }
  });
}
