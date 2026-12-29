// =====================================================================
// js/195-scheda-sede.js — F24.8: scheda della sede con il suo indirizzo
// (#/sede/<id>) e avviso del cambio di referente o dei dati di
// fatturazione del cliente. Database: sql/382-scheda-sede-referente
// (facoltativo: senza, la scheda c'è ma senza referente, avvisi e registro
// per chi non è titolare). Caricare dopo js/194 e prima di js/19.
//
// - Pagina «sede-detail» (index.html, pg-sede-detail) per chi apre la
//   scheda del cliente (titolare, capo tecnico, segreteria, Acquisti,
//   rappresentante, ingegnere): si apre da «🏢 Apri la scheda della sede»
//   nella scheda del cliente (js/09 loadSediDetail), dal Fascicolo del
//   cliente, dai Collegati (js/63) del cliente e della commessa, dagli
//   avvisi (js/58) e dai link #/sede/<id>.
// - In cima la scheda comune (js/63): Collegati (cliente, commesse,
//   interventi aperti) e Storico (= registro della sede).
// - Tab «📍 Sede e accessi»: indirizzo, referente della sede (con sql/382:
//   «✏️ Cambia referente» per titolare, segreteria, rappresentante; con
//   commesse aperte la conferma «aggiorna nelle pratiche aperte»; avviso a
//   capo tecnico e segreteria), DUVRI (js/121), dati della sede e scheda
//   accesso di F16.46 (js/147, sql/124: km, minuti, ZTL, parcheggio,
//   orari… con «📍 Dati della sede», senza duplicarli), reclamo sulla sede
//   (js/05), registro delle modifiche (chi, quando, prima e dopo).
// - Tab «🧯 Presidi» (impianti.sede_id), «🔧 Interventi»
//   (ordini_lavoro.sede_id), «📁 Commesse» (commesse.sede_id, con il
//   referente del cantiere), «📚 Fascicolo» (documenti_cliente.sede_id).
// - Scheda del cliente (js/09 saveCli): dopo il salvataggio, se cambiano
//   il referente o i dati di fatturazione, con sql/382 la conferma
//   «aggiorna nelle pratiche aperte» e l'avviso a capo tecnico e
//   segreteria (avvisa_cambio_cliente).
// Nessun prezzo d'acquisto: la sede ha solo km, spese di accesso e dati
// del cliente.
// =====================================================================

const SCHEDA_SEDE = { attiva: null, inVerifica: null, sede: null, cliente: null, sedi: [], commesseAperte: null, paginaPrima: null, registro: null };
const RUOLI_REFERENTE_SEDE = ['titolare', 'segreteria', 'rappresentante'];
const RUOLI_REGISTRO_SEDE = ['titolare', 'segreteria', 'commerciale', 'capo_tecnico', 'rappresentante'];

// La pagina della sede la apre chi apre la scheda del cliente.
Object.keys(PAGINE_RUOLO).forEach(function(ruolo) {
  if (PAGINE_RUOLO[ruolo].includes('cliente-detail') && !PAGINE_RUOLO[ruolo].includes('sede-detail')) PAGINE_RUOLO[ruolo].push('sede-detail');
});

// sql/382 eseguito? (scheda_sede_attiva; 404 = non c'è)
async function verificaSchedaSedeAttiva() {
  if (SCHEDA_SEDE.attiva !== null) return SCHEDA_SEDE.attiva;
  if (!SCHEDA_SEDE.inVerifica) {
    SCHEDA_SEDE.inVerifica = (async function() {
      try {
        const { data, error } = await db.rpc('scheda_sede_attiva');
        if (!error) SCHEDA_SEDE.attiva = data === true;
        else if (error.code === 'PGRST202' || error.code === '42883' || /scheda_sede_attiva/.test(error.message || '')) SCHEDA_SEDE.attiva = false;
        else return false;
      } catch (e) { return false; }
      return SCHEDA_SEDE.attiva;
    })().finally(function() { SCHEDA_SEDE.inVerifica = null; });
  }
  return SCHEDA_SEDE.inVerifica;
}

function puoCambiareReferenteSede() {
  return RUOLI_REFERENTE_SEDE.includes(ROLE);
}

function nomeSedeBreve(s) {
  if (!s) return 'Sede';
  return (s.tipo ? s.tipo.charAt(0).toUpperCase() + s.tipo.slice(1) : 'Sede') + (s.nome ? ' — ' + s.nome : '');
}
function indirizzoSedeTesto(s) {
  if (!s) return '';
  const via = [s.via, s.civico].filter(Boolean).join(' ');
  const citta = [s.cap, s.citta, s.provincia ? '(' + s.provincia + ')' : ''].filter(Boolean).join(' ');
  return [via, citta].filter(Boolean).join(', ');
}

// ── Indirizzo, avvisi e scheda comune ─────────────────────────────────
if (typeof SCHEDE_CON_INDIRIZZO !== 'undefined') {
  SCHEDE_CON_INDIRIZZO.sede = { nome: 'la sede', pagina: 'sede-detail', funzione: 'apriSchedaSede', tabella: 'sedi_cliente' };
}
if (typeof OGGETTO_DA_TABELLA_AVVISO !== 'undefined') OGGETTO_DA_TABELLA_AVVISO.sedi_cliente = 'sede';
if (typeof NOME_RECORD_AVVISO !== 'undefined') NOME_RECORD_AVVISO.sedi_cliente = 'la sede';
if (typeof TIPI_AVVISO !== 'undefined') {
  TIPI_AVVISO.referente_sede_cambiato = { icona: '👤', nome: 'Referente della sede cambiato' };
  TIPI_AVVISO.dati_cliente_cambiati = { icona: '🧾', nome: 'Dati del cliente cambiati' };
}
if (typeof TABELLA_OGGETTO_SCHEDA !== 'undefined') TABELLA_OGGETTO_SCHEDA.sede = 'sedi_cliente';
if (typeof DESCRITTORI_SCHEDA !== 'undefined') DESCRITTORI_SCHEDA.sede = { statoInTesta: true, scadenza: function() { return null; } };

if (typeof registraFonteCollegati === 'function') {
  registraFonteCollegati('sede', {
    id: 'cliente', icona: '🧍‍♂️', titolo: 'Cliente',
    leggi: async function(s) {
      const c = SCHEDA_SEDE.cliente && SCHEDA_SEDE.cliente.id === s.cliente_id ? SCHEDA_SEDE.cliente : null;
      return [{ oggetto: 'cliente', id: s.cliente_id, testo: (c && c.ragione_sociale) || 'Cliente' }];
    }
  });
  registraFonteCollegati('sede', {
    id: 'commesse', icona: '📁', titolo: 'Commesse',
    leggi: async function(s) {
      const d = await leggiCollegati(db.from('commesse').select('id,codice,stato,titolo,preventivo_id').eq('sede_id', s.id).order('creato_il', { ascending: false }).limit(50));
      return righeOMancante(d, rigaCommessaCollegata);
    }
  });
  registraFonteCollegati('sede', {
    id: 'interventi', icona: '🔧', titolo: 'Interventi da fare',
    leggi: async function(s) {
      const d = await leggiCollegati(db.from('ordini_lavoro').select('id,numero,tipo,stato,data_pianificata').eq('sede_id', s.id)
        .in('stato', ['da_pianificare', 'pianificato', 'in_corso']).is('eliminato_il', null).order('data_pianificata', { ascending: true }).limit(20));
      return righeOMancante(d, function(o) {
        return { oggetto: 'intervento', id: o.id, testo: 'Intervento #' + (o.numero || '—') + ' · ' + tl(o.tipo), sotto: [String(o.stato || '').replace(/_/g, ' '), o.data_pianificata ? dataScheda(o.data_pianificata) : ''].filter(Boolean).join(' · ') };
      });
    }
  });
  // Sedi del cliente e sede della commessa: ora si aprono
  const fonteSedi = (SCHEDA_OGGETTO.fonti.cliente || []).find(function(f) { return f.id === 'sedi'; });
  if (fonteSedi) {
    fonteSedi.leggi = async function(c) {
      const d = await leggiCollegati(db.from('sedi_cliente').select('id,nome,tipo,via,civico,citta,principale').eq('cliente_id', c.id).order('principale', { ascending: false }));
      return righeOMancante(d, function(s) {
        return { oggetto: 'sede', id: s.id, testo: (s.nome || 'Sede') + (s.principale ? ' (principale)' : ''), sotto: [s.tipo, [s.via, s.civico].filter(Boolean).join(' '), s.citta].filter(Boolean).join(' · ') };
      });
    };
  }
  const fonteSedeCommessa = (SCHEDA_OGGETTO.fonti.commessa || []).find(function(f) { return f.id === 'sede'; });
  if (fonteSedeCommessa) {
    const leggiSedePrima = fonteSedeCommessa.leggi;
    fonteSedeCommessa.leggi = async function(c) {
      const righe = await leggiSedePrima(c);
      if (c.sede_id && righe && righe[0]) { righe[0].oggetto = 'sede'; righe[0].id = c.sede_id; }
      return righe;
    };
  }
}

// Storico della scheda comune per la sede = registro della sede
if (typeof leggiStoricoScheda === 'function') {
  const leggiStoricoSchedaPrimaSede = leggiStoricoScheda;
  // eslint-disable-next-line no-global-assign
  leggiStoricoScheda = async function(oggetto, record) {
    if (oggetto !== 'sede') return leggiStoricoSchedaPrimaSede.apply(this, arguments);
    const r = await leggiRegistroSede(record.id);
    if (r.nota) return { voci: [], note: [r.nota] };
    const gruppi = {};
    const voci = [];
    r.righe.forEach(function(x) {
      const k = x.quando + '|' + (x.chi || '') + '|' + x.azione;
      if (!gruppi[k]) {
        gruppi[k] = { quando: x.quando, chi: x.chi || 'Database', ruolo: x.ruolo, come: x.come, testo: x.azione === 'inserimento' ? 'Creata' : (x.azione === 'cancellazione' ? 'Cancellata' : 'Modificata'), dettagli: [] };
        voci.push(gruppi[k]);
      }
      if (x.azione === 'modifica' && x.campo && CAMPI_SEDE_NASCOSTI_REGISTRO.indexOf(x.campo) < 0) gruppi[k].dettagli.push(etichettaCampoSede(x.campo) + ': ' + valoreRegistroSede(x.campo, x.prima) + ' → ' + valoreRegistroSede(x.campo, x.dopo));
    });
    return { voci: voci, note: [] };
  };
}

// ── Registro della sede ───────────────────────────────────────────────
const ETICHETTE_CAMPI_SEDE = {
  tipo: 'Tipo', nome: 'Nome', via: 'Via', civico: 'Civico', cap: 'CAP', citta: 'Città', provincia: 'Provincia', zona: 'Zona / note',
  note: 'Note', principale: 'Principale', referente_nome: 'Referente', referente_ruolo: 'Ruolo del referente',
  referente_telefono: 'Telefono del referente', referente_email: 'Email del referente',
  km_base: 'Km dalla base (andata)', durata_base_min: 'Minuti di viaggio (andata)', pedaggi_euro: 'Pedaggi A/R', base_id: 'Base di partenza',
  km_fonte: 'Fonte dei km', km_link: 'Link al percorso', km_verificato_da: 'Km verificati da', km_verificato_da_nome: 'Km verificati da',
  km_verificato_il: 'Km verificati il', sede_provvisoria: 'Sede provvisoria', zona_giro: 'Zona del giro', accesso_ztl: 'ZTL o permesso',
  accesso_ztl_euro: 'ZTL o permesso (€ per uscita)', accesso_parcheggio_euro: 'Parcheggio (€ per uscita)', accesso_badge_min: 'Minuti di badge',
  accesso_accompagnatore: 'Accompagnatore', accesso_fasce_orarie: 'Fasce orarie', accesso_tecnici_minimi: 'Tecnici minimi',
  accesso_quota_piano: 'Quota o piano', accesso_note: 'Note di accesso', spese_accesso_euro: 'Spese di accesso (€ per uscita)',
  committente_fatturazione_id: 'Committente da fatturare', divieto_contatto_diretto: 'Divieto di contatto diretto'
};
// campi con l'id di una persona o di un cliente: c'è già la riga col nome (o non serve)
const CAMPI_SEDE_NASCOSTI_REGISTRO = ['km_verificato_da', 'committente_fatturazione_id', 'creato_il'];
function valoreRegistroSede(campo, x) {
  if (campo === 'base_id' && typeof nomeBaseSede === 'function') return nomeBaseSede(x || null);
  return valoreStorico(x);
}
function etichettaCampoSede(campo) {
  return ETICHETTE_CAMPI_SEDE[campo] || String(campo || '').replace(/_/g, ' ');
}

// { righe: [{quando, azione, campo, prima, dopo, chi, ruolo, come}], nota }
async function leggiRegistroSede(sedeId) {
  if (await verificaSchedaSedeAttiva()) {
    if (!RUOLI_REGISTRO_SEDE.includes(ROLE)) return { righe: [], nota: 'Il registro delle modifiche della sede non è previsto per il tuo ruolo.' };
    const { data, error } = await db.rpc('registro_sede', { p_sede_id: sedeId });
    if (error) return { righe: [], nota: 'Registro non letto: ' + (error.message || 'errore') };
    return { righe: data || [], nota: null };
  }
  if (ROLE === 'titolare') {
    const { data, error } = await db.from('registro_azioni').select('quando,azione,campo,prima,dopo,utente_reale_nome,ruolo_reale,agito_come_ruolo')
      .eq('tabella', 'sedi_cliente').eq('record_id', String(sedeId)).order('quando', { ascending: false }).limit(300);
    if (error) return { righe: [], nota: 'Il registro delle modifiche non è ancora attivo.' };
    return { righe: (data || []).map(function(r) { return { quando: r.quando, azione: r.azione, campo: r.campo, prima: r.prima, dopo: r.dopo, chi: r.utente_reale_nome, ruolo: r.ruolo_reale, come: r.agito_come_ruolo }; }), nota: null };
  }
  return { righe: [], nota: 'Il registro delle modifiche della sede (chi ha cambiato cosa) si attiva con l\'aggiornamento del database; fino ad allora lo legge solo il titolare.' };
}

async function caricaRegistroSede() {
  const box = ge('sd-registro');
  const s = SCHEDA_SEDE.sede;
  if (!box || !s) return;
  box.innerHTML = '<div class="load">Caricamento...</div>';
  const r = await leggiRegistroSede(s.id);
  if (!SCHEDA_SEDE.sede || SCHEDA_SEDE.sede.id !== s.id) return;
  if (r.nota) { box.innerHTML = '<div class="al2 i" style="font-size:12px">' + esc(r.nota) + '</div>'; return; }
  const modifiche = r.righe.filter(function(x) { return x.azione !== 'modifica' || (x.campo && CAMPI_SEDE_NASCOSTI_REGISTRO.indexOf(x.campo) < 0); });
  if (!modifiche.length) { box.innerHTML = '<div class="empty" style="padding:8px">Nessuna modifica registrata per questa sede.</div>'; return; }
  const righe = modifiche.map(function(x) {
    const cosa = x.azione === 'inserimento' ? '<i>Sede creata</i>' : (x.azione === 'cancellazione' ? '<i>Sede cancellata</i>' : esc(etichettaCampoSede(x.campo)));
    const valori = x.azione === 'modifica' ? esc(valoreRegistroSede(x.campo, x.prima)) + ' → <b>' + esc(valoreRegistroSede(x.campo, x.dopo)) + '</b>' : '';
    // righe a blocchi (leggibili anche sul telefono, niente tabella a 4 colonne)
    return '<div class="sd-reg-riga" data-registro-campo="' + esc(x.campo || x.azione) + '" style="padding:8px 0;border-bottom:0.5px solid var(--bo);overflow-wrap:anywhere">' +
      '<div style="font-size:13px"><b>' + cosa + '</b>' + (valori ? ': ' + valori : '') + '</div>' +
      '<div style="font-size:12px;color:var(--m)">' + esc(dataOraScheda(x.quando)) + ' · ' + esc(x.chi || 'Database') +
      (x.ruolo ? ' (' + esc(etichettaRuolo(x.ruolo)) + ')' : '') + '</div></div>';
  });
  box.innerHTML = listaCorta(righe, 10);
}

// ── Apertura della scheda ─────────────────────────────────────────────
async function apriSchedaSede(id) {
  if (!id || !canAccessPage('sede-detail')) return;
  const attesa = /^[A-Za-z0-9_-]{1,64}$/.test(String(id)) ? { pagina: 'sede-detail', rotta: '/sede/' + id } : null;
  const { data: sede, error } = await db.from('sedi_cliente').select('*').eq('id', id).maybeSingle();
  if (error || !sede) { toast('Sede non trovata o non visibile con il tuo ruolo', 'err'); return; }
  const [rc, rs] = await Promise.all([
    db.from('clienti').select('id,ragione_sociale,referente_nome,referente_telefono,referente_email,rappresentante_id').eq('id', sede.cliente_id).maybeSingle(),
    db.from('sedi_cliente').select('*').eq('cliente_id', sede.cliente_id).order('tipo')
  ]);
  const paginaAttuale = typeof paginaApertaId === 'function' ? paginaApertaId() : null;
  if (paginaAttuale && paginaAttuale !== 'sede-detail') SCHEDA_SEDE.paginaPrima = paginaAttuale;
  SCHEDA_SEDE.sede = sede;
  SCHEDA_SEDE.cliente = rc.data || { id: sede.cliente_id, ragione_sociale: '' };
  SCHEDA_SEDE.sedi = rs.data || [sede];
  SCHEDA_SEDE.commesseAperte = null;
  // js/147 legge i dati delle sedi da qui (anche la sede di questa scheda)
  if (typeof sediSchedaCliente !== 'undefined') sediSchedaCliente = SCHEDA_SEDE.sedi;
  if (typeof rottaInApertura !== 'undefined') rottaInApertura = attesa;
  try {
    gotoPage('sede-detail');
  } finally {
    if (typeof rottaInApertura !== 'undefined' && rottaInApertura === attesa) rottaInApertura = null;
  }
  ge('sd-nome').textContent = '🏢 ' + nomeSedeBreve(sede);
  ge('sd-sotto').innerHTML = esc(SCHEDA_SEDE.cliente.ragione_sociale || '') + (indirizzoSedeTesto(sede) ? ' · ' + esc(indirizzoSedeTesto(sede)) : '');
  const bu = ge('sd-btn-uscita');
  if (bu) bu.style.display = typeof puoDirittoUscita === 'function' && puoDirittoUscita() ? '' : 'none';
  const bc = ge('sd-btn-cliente');
  if (bc) bc.style.display = canAccessPage('cliente-detail') ? '' : 'none';
  const tc = ge('sd-tab-commesse');
  if (tc) tc.style.display = canAccessPage('commesse') ? '' : 'none';
  // si riparte dalla prima tab
  const prima = ge('sd-tab-dati');
  if (prima) stab(prima, 'sd-dati');
  ['sd-presidi-content', 'sd-interventi-content', 'sd-commesse-content', 'sd-fascicolo-content'].forEach(function(b) { if (ge(b)) ge(b).innerHTML = '<div class="load">Caricamento...</div>'; });
  if (ge('sd-scheda-oggetto')) ge('sd-scheda-oggetto').innerHTML = '';
  if (typeof caricaSchedaOggetto === 'function') caricaSchedaOggetto('sede', sede, 'sd-scheda-oggetto').catch(function(e) { console.warn('Scheda sede:', e); });
  await disegnaDatiSede();
}

function tornaDaSchedaSede() {
  const s = SCHEDA_SEDE.sede;
  const prima = SCHEDA_SEDE.paginaPrima;
  if (s && (prima === 'cliente-detail' || !prima || !canAccessPage(prima)) && canAccessPage('cliente-detail')) return openClienteDetail(s.cliente_id);
  if (prima && canAccessPage(prima)) return gotoPage(prima);
  return gotoPage(typeof paginaDashboard === 'function' ? paginaDashboard() : 'dashboard');
}

function apriClienteDaSede() {
  if (SCHEDA_SEDE.sede) openClienteDetail(SCHEDA_SEDE.sede.cliente_id);
}

function apriUscitaDaSede() {
  const s = SCHEDA_SEDE.sede;
  if (s && typeof apriDirittoUscita === 'function') apriDirittoUscita({ origine: 'cliente', clienteId: s.cliente_id, sedeId: s.id });
}

// ── Tab «📍 Sede e accessi» ───────────────────────────────────────────
async function disegnaDatiSede() {
  const s = SCHEDA_SEDE.sede;
  const box = ge('sd-dati-content');
  if (!s || !box) return;
  const attiva = await verificaSchedaSedeAttiva();
  if (!SCHEDA_SEDE.sede || SCHEDA_SEDE.sede.id !== s.id) return;
  const datiSede = typeof datiSedePronti === 'function' && datiSedePronti() && ('km_base' in s);
  box.innerHTML =
    '<div class="g2" style="margin-bottom:14px">' +
      ir('Tipo', (s.tipo || '').toUpperCase() + (s.principale ? ' (principale)' : '')) +
      ir('Nome / riferimento', s.nome) +
      ir('Indirizzo', indirizzoSedeTesto(s)) +
      ir('Zona / note', [s.zona, s.note].filter(Boolean).join(' · ')) +
    '</div>' +
    '<div class="card" id="sd-referente" style="margin-bottom:14px"></div>' +
    '<div class="card" style="margin-bottom:14px"><div style="font-size:14px;font-weight:600;margin-bottom:6px">🚪 Accessi, orari e percorso</div>' +
      (datiSede
        ? '<div style="font-size:12px;color:var(--m)">Km e minuti dalla base, pedaggi, ZTL o permesso, parcheggio, badge, accompagnatore, fasce orarie, tecnici minimi: li usano il diritto di uscita dei preventivi e i giri.</div>' +
          '<div data-dati-sede="' + esc(s.id) + '"></div>'
        : '<div class="al2 i" style="font-size:12px">Km dalla base, percorso e scheda accesso (ZTL, parcheggio, orari) si attivano con l\'aggiornamento del database: fino ad allora scrivi gli accessi nelle note della sede.</div>') +
      '<div data-duvri-sede="' + esc(s.id) + '" style="margin-top:6px"></div>' +
      '<div id="sd-reclamo" style="margin-top:8px"></div>' +
    '</div>' +
    '<div class="card"><div style="font-size:14px;font-weight:600;margin-bottom:6px">🕘 Registro delle modifiche</div>' +
      '<div style="font-size:12px;color:var(--m);margin-bottom:6px">Chi ha cambiato i dati della sede, quando, com\'erano prima e come sono ora.</div>' +
      '<div id="sd-registro"><div class="load">Caricamento...</div></div></div>';
  disegnaReferenteSede(attiva);
  if (datiSede && typeof caricaDatiSediCliente === 'function') caricaDatiSediCliente(s.cliente_id).catch(function(e) { console.warn('Dati della sede:', e); });
  if (typeof caricaDuvriSediCliente === 'function') caricaDuvriSediCliente(s.cliente_id).catch(function(e) { console.warn('DUVRI della sede:', e); });
  if (typeof aggiungiBottoneReclamo === 'function') aggiungiBottoneReclamo(ge('sd-reclamo'), { cliente: s.cliente_id, sede: s.id }, '⚠️ Reclamo su questa sede').catch(function() {});
  caricaRegistroSede();
}

function disegnaReferenteSede(attiva) {
  const box = ge('sd-referente');
  const s = SCHEDA_SEDE.sede;
  if (!box || !s) return;
  const titolo = '<div style="font-size:14px;font-weight:600;margin-bottom:6px">👤 Referente della sede</div>';
  if (!attiva || !('referente_nome' in s)) {
    const c = SCHEDA_SEDE.cliente || {};
    box.innerHTML = titolo + '<div style="font-size:13px">Referente del cliente: <b>' + esc(c.referente_nome || '—') + '</b>' + (c.referente_telefono ? ' · ' + esc(c.referente_telefono) : '') + '</div>' +
      '<div class="al2 i" style="font-size:12px;margin-top:6px">Il referente proprio della sede si attiva con l\'aggiornamento del database.</div>';
    return;
  }
  const c = SCHEDA_SEDE.cliente || {};
  const corpo = s.referente_nome
    ? '<div style="font-size:13px" id="sd-referente-testo"><b>' + esc(s.referente_nome) + '</b>' + (s.referente_ruolo ? ' · ' + esc(s.referente_ruolo) : '') + '</div>' +
      '<div style="font-size:13px;margin-top:2px">' + (s.referente_telefono ? '📞 ' + esc(s.referente_telefono) : '') + (s.referente_email ? (s.referente_telefono ? ' · ' : '') + '✉️ ' + esc(s.referente_email) : '') + '</div>'
    : '<div style="font-size:13px;color:var(--m)" id="sd-referente-testo">Nessun referente della sede: vale quello del cliente (' + esc(c.referente_nome || '—') + (c.referente_telefono ? ', ' + esc(c.referente_telefono) : '') + ').</div>';
  box.innerHTML = titolo + corpo +
    (puoCambiareReferenteSede() ? '<button type="button" class="btn sm" id="sd-btn-referente" style="margin-top:8px" onclick="apriModificaReferenteSede()">✏️ Cambia referente</button>' : '') +
    '<div id="sd-referente-modulo" style="display:none;margin-top:10px"></div>';
}

function apriModificaReferenteSede() {
  const s = SCHEDA_SEDE.sede;
  const box = ge('sd-referente-modulo');
  if (!s || !box || !puoCambiareReferenteSede()) return;
  box.innerHTML =
    '<div class="fr"><div class="f"><label for="sd-ref-nome">Nome e cognome</label><input type="text" id="sd-ref-nome" maxlength="120" value="' + esc(s.referente_nome || '') + '"></div>' +
    '<div class="f"><label for="sd-ref-ruolo">Ruolo</label><input type="text" id="sd-ref-ruolo" maxlength="120" placeholder="Es. responsabile della manutenzione" value="' + esc(s.referente_ruolo || '') + '"></div></div>' +
    '<div class="fr"><div class="f"><label for="sd-ref-tel">Telefono</label><input type="tel" id="sd-ref-tel" maxlength="40" value="' + esc(s.referente_telefono || '') + '"></div>' +
    '<div class="f"><label for="sd-ref-email">Email</label><input type="email" id="sd-ref-email" maxlength="200" value="' + esc(s.referente_email || '') + '"></div></div>' +
    '<div style="font-size:12px;color:var(--m);margin-bottom:8px">Salvando, capo tecnico e segreteria ricevono l\'avviso. Con commesse aperte su questa sede ti chiediamo se aggiornare anche il loro referente del cantiere.</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn" onclick="ge(\'sd-referente-modulo\').style.display=\'none\'">Annulla</button>' +
    '<button type="button" class="btn p" id="sd-ref-salva" onclick="salvaReferenteSede()">💾 Salva referente</button></div>';
  box.style.display = 'block';
  ge('sd-ref-nome').focus();
}

async function commesseAperteSede(sedeId) {
  const { data, error } = await db.from('commesse').select('id,codice,stato').eq('sede_id', sedeId).not('stato', 'in', '(chiusa,annullata)');
  return error ? [] : (data || []);
}

async function salvaReferenteSede() {
  const s = SCHEDA_SEDE.sede;
  if (!s || !puoCambiareReferenteSede()) return;
  const nome = String(v('sd-ref-nome') || '').trim();
  const ruolo = String(v('sd-ref-ruolo') || '').trim();
  const tel = String(v('sd-ref-tel') || '').trim();
  const email = String(v('sd-ref-email') || '').trim();
  if (!nome && (tel || email || ruolo)) { toast('Scrivi il nome del referente', 'err'); return; }
  if (tel && !/^[0-9 +()./-]{3,40}$/.test(tel)) { toast('Telefono non valido: solo cifre, spazi e + ( ) . / -', 'err'); return; }
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('Email non valida', 'err'); return; }
  const aperte = await commesseAperteSede(s.id);
  let aggiorna = false;
  if (aperte.length) {
    aggiorna = confirm('Su questa sede ci sono ' + aperte.length + (aperte.length === 1 ? ' commessa aperta' : ' commesse aperte') + ' (' +
      aperte.slice(0, 5).map(function(c) { return c.codice; }).join(', ') + (aperte.length > 5 ? '…' : '') + ').\n\n' +
      'Aggiornare il referente anche nelle pratiche aperte?\n\nOK = aggiorna il referente del cantiere nelle commesse aperte\nAnnulla = cambia solo la sede (le commesse restano come sono)');
  }
  const btn = ge('sd-ref-salva');
  if (btn) btn.disabled = true;
  const { data, error } = await db.rpc('cambia_referente_sede', { p_sede_id: s.id, p_nome: nome, p_ruolo: ruolo, p_telefono: tel, p_email: email, p_aggiorna_pratiche: aggiorna });
  if (btn) btn.disabled = false;
  if (error) { toast('Referente non salvato: ' + error.message, 'err'); return; }
  if (data && data.cambiato === false) { toast('Il referente è già questo: niente da salvare', 'ok'); return; }
  const n = data ? Number(data.commesse_aggiornate || 0) : 0;
  toast('Referente salvato ✓' + (n ? ' · aggiornato in ' + n + (n === 1 ? ' commessa aperta' : ' commesse aperte') : '') + ' · avvisati capo tecnico e segreteria', 'ok');
  const { data: nuova } = await db.from('sedi_cliente').select('*').eq('id', s.id).maybeSingle();
  if (nuova && SCHEDA_SEDE.sede && SCHEDA_SEDE.sede.id === nuova.id) {
    SCHEDA_SEDE.sede = nuova;
    const i = SCHEDA_SEDE.sedi.findIndex(function(x) { return x.id === nuova.id; });
    if (i >= 0) SCHEDA_SEDE.sedi[i] = nuova;
    disegnaReferenteSede(true);
    caricaRegistroSede();
    if (ge('sd-commesse') && ge('sd-commesse').classList.contains('on')) caricaCommesseSede();
  }
}

// Dopo «📍 Dati della sede» (js/147): registro aggiornato se la scheda è aperta
if (typeof salvaDatiSede === 'function') {
  const salvaDatiSedePrimaScheda = salvaDatiSede;
  // eslint-disable-next-line no-global-assign
  salvaDatiSede = async function() {
    const r = await salvaDatiSedePrimaScheda.apply(this, arguments);
    try {
      if (SCHEDA_SEDE.sede && ge('pg-sede-detail') && ge('pg-sede-detail').classList.contains('on')) {
        const { data: nuova } = await db.from('sedi_cliente').select('*').eq('id', SCHEDA_SEDE.sede.id).maybeSingle();
        if (nuova) SCHEDA_SEDE.sede = nuova;
        caricaRegistroSede();
      }
    } catch (e) { console.warn('Registro della sede:', e); }
    return r;
  };
}

// ── Tab Presidi, Interventi, Commesse, Fascicolo ─────────────────────
function sedeAncoraAperta(id) {
  return SCHEDA_SEDE.sede && SCHEDA_SEDE.sede.id === id && ge('pg-sede-detail') && ge('pg-sede-detail').classList.contains('on');
}

async function caricaPresidiSede() {
  const s = SCHEDA_SEDE.sede;
  const box = ge('sd-presidi-content');
  if (!s || !box) return;
  box.innerHTML = '<div class="load">Caricamento...</div>';
  const { data, error } = await db.from('impianti').select('id,tipo,matricola,ubicazione,stato,data_ultimo_controllo,data_prossimo_controllo')
    .eq('sede_id', s.id).is('eliminato_il', null).order('tipo').order('matricola');
  if (!sedeAncoraAperta(s.id)) return;
  if (error) { box.innerHTML = '<div class="empty">I presidi di questa sede non sono visibili con il tuo ruolo.</div>'; return; }
  if (!data || !data.length) { box.innerHTML = '<div class="empty">Nessun presidio censito in questa sede.</div>'; return; }
  const modifica = ['titolare', 'capo_tecnico', 'segreteria'].includes(ROLE);
  const scaduti = data.filter(function(p) { return p.data_prossimo_controllo && p.data_prossimo_controllo < dataLocaleISO(); }).length;
  const perTipo = {};
  data.forEach(function(p) { perTipo[tpl(p.tipo)] = (perTipo[tpl(p.tipo)] || 0) + 1; });
  box.innerHTML = '<div style="font-size:12px;color:var(--m);margin-bottom:8px">' + data.length + ' presidi: ' +
      esc(Object.keys(perTipo).map(function(k) { return perTipo[k] + ' ' + k; }).join(', ')) +
      (scaduti ? ' · <b style="color:var(--r)">' + scaduti + ' con il controllo scaduto</b>' : '') + '</div>' +
    '<div class="tw"><table><thead><tr><th>Tipo</th><th>Matricola</th><th>Ubicazione</th><th>Ultimo controllo</th><th>Prossimo</th><th>Stato</th>' + (modifica ? '<th></th>' : '') + '</tr></thead><tbody>' +
    data.map(function(p) {
      return '<tr><td>' + esc(tpl(p.tipo)) + '</td><td>' + esc(p.matricola || '—') + '</td><td>' + esc(p.ubicazione || '—') + '</td><td>' + esc(fd(p.data_ultimo_controllo)) +
        '</td><td class="' + sc(p.data_prossimo_controllo) + '">' + esc(fd(p.data_prossimo_controllo)) + '</td><td>' + si2(p.stato) + '</td>' +
        (modifica ? '<td><button type="button" class="btn sm" data-id="' + esc(p.id) + '" onclick="editP(this.dataset.id)">✏️</button></td>' : '') + '</tr>';
    }).join('') + '</tbody></table></div>';
}

async function caricaInterventiSede() {
  const s = SCHEDA_SEDE.sede;
  const box = ge('sd-interventi-content');
  if (!s || !box) return;
  box.innerHTML = '<div class="load">Caricamento...</div>';
  const { data, error } = await db.from('ordini_lavoro').select('id,numero,tipo,stato,data_pianificata,utenti!ordini_lavoro_tecnico_id_fkey(nome,cognome)')
    .eq('sede_id', s.id).is('eliminato_il', null).order('data_pianificata', { ascending: false, nullsFirst: true }).limit(100);
  if (!sedeAncoraAperta(s.id)) return;
  if (error) { box.innerHTML = '<div class="empty">Gli interventi di questa sede non sono visibili con il tuo ruolo.</div>'; return; }
  if (!data || !data.length) { box.innerHTML = '<div class="empty">Nessun intervento in questa sede.</div>'; return; }
  const apribile = typeof collegatoApribile === 'function' && collegatoApribile('intervento');
  box.innerHTML = '<div class="tw"><table><thead><tr><th>N°</th><th>Tipo</th><th>Tecnico</th><th>Data</th><th>Stato</th>' + (apribile ? '<th></th>' : '') + '</tr></thead><tbody>' +
    data.map(function(o) {
      return '<tr><td>#' + esc(String(o.numero || '—')) + '</td><td>' + esc(tl(o.tipo)) + '</td><td>' + esc(o.utenti ? o.utenti.nome + ' ' + o.utenti.cognome : '—') +
        '</td><td>' + esc(fd(o.data_pianificata)) + '</td><td>' + bs(o.stato) + '</td>' +
        (apribile ? '<td><button type="button" class="btn sm" data-id="' + esc(o.id) + '" onclick="apriCollegatoScheda(\'intervento\',this.dataset.id)">Apri ›</button></td>' : '') + '</tr>';
    }).join('') + '</tbody></table></div>';
}

async function caricaCommesseSede() {
  const s = SCHEDA_SEDE.sede;
  const box = ge('sd-commesse-content');
  if (!s || !box) return;
  box.innerHTML = '<div class="load">Caricamento...</div>';
  const { data, error } = await db.from('commesse').select('id,codice,stato,titolo,cantiere_referente_nome,cantiere_referente_ruolo,cantiere_referente_telefono,data_inizio,data_fine_prevista')
    .eq('sede_id', s.id).order('creato_il', { ascending: false }).limit(100);
  if (!sedeAncoraAperta(s.id)) return;
  if (error) { box.innerHTML = '<div class="empty">Le commesse di questa sede non sono visibili con il tuo ruolo.</div>'; return; }
  if (!data || !data.length) { box.innerHTML = '<div class="empty">Nessuna commessa su questa sede.</div>'; return; }
  box.innerHTML = data.map(function(c) {
    const aperta = c.stato !== 'chiusa' && c.stato !== 'annullata';
    const referente = c.cantiere_referente_nome
      ? '👤 Referente del cantiere: <b data-referente-commessa="' + esc(c.id) + '">' + esc(c.cantiere_referente_nome) + '</b>' + (c.cantiere_referente_ruolo ? ' · ' + esc(c.cantiere_referente_ruolo) : '') + (c.cantiere_referente_telefono ? ' · ' + esc(c.cantiere_referente_telefono) : '')
      : '👤 Referente del cantiere non indicato';
    return rigaTabCliente('Commessa ' + esc(c.codice || '') + (c.titolo ? ' · ' + esc(c.titolo) : ''),
      [esc(typeof nomeStatoScheda === 'function' ? nomeStatoScheda('commessa', c.stato) : c.stato), c.data_inizio ? 'inizio ' + esc(fd(c.data_inizio)) : '', referente].filter(Boolean).join(' · '),
      bottoneApriCollegatoCliente('commessa', c.id), aperta ? '' : ';opacity:.7');
  }).join('');
}

async function caricaFascicoloSede() {
  const s = SCHEDA_SEDE.sede;
  const box = ge('sd-fascicolo-content');
  if (!s || !box) return;
  box.innerHTML = '<div class="load">Caricamento...</div>';
  const { data, error } = await db.from('documenti_cliente').select('*').eq('cliente_id', s.cliente_id).eq('sede_id', s.id).order('caricato_il', { ascending: false }).limit(300);
  if (!sedeAncoraAperta(s.id)) return;
  if (error) { box.innerHTML = '<div class="empty">Il fascicolo di questa sede non è visibile con il tuo ruolo.</div>'; return; }
  box.innerHTML = htmlFascicoloDocumenti(data || [], [], false);
}

// ── Cliente: referente o dati di fatturazione cambiati (js/09 saveCli) ─
const CAMPI_REFERENTE_CLIENTE = ['referente_nome', 'referente_telefono', 'referente_email'];
const CAMPI_FATTURAZIONE_CLIENTE = ['ragione_sociale_fattura', 'indirizzo_fattura', 'cap_fattura', 'citta_fattura', 'provincia_fattura',
  'codice_sdi', 'pec', 'modalita_pagamento', 'giorni_pagamento', 'iban'];

async function leggiClientePrimaDelCambio(clienteId) {
  if (!clienteId || !RUOLI_REFERENTE_SEDE.includes(ROLE) || !(await verificaSchedaSedeAttiva())) return null;
  const { data } = await db.from('clienti').select(CAMPI_REFERENTE_CLIENTE.concat(CAMPI_FATTURAZIONE_CLIENTE).join(',')).eq('id', clienteId).maybeSingle();
  return data || null;
}

function valoreCampoCliente(x) {
  return x === null || x === undefined ? '' : String(x).trim().toLowerCase();
}

async function avvisaCambioDatiCliente(clienteId, prima, payload) {
  if (!clienteId || !prima || !payload) return;
  const cambiato = function(campi) { return campi.some(function(k) { return (k in payload) && valoreCampoCliente(prima[k]) !== valoreCampoCliente(payload[k]); }); };
  const referente = cambiato(CAMPI_REFERENTE_CLIENTE);
  const fatturazione = cambiato(CAMPI_FATTURAZIONE_CLIENTE);
  if (!referente && !fatturazione) return;
  let aggiorna = false;
  if (referente) {
    const { data } = await db.from('commesse').select('id').eq('cliente_id', clienteId).not('stato', 'in', '(chiusa,annullata)');
    const n = (data || []).length;
    if (n) {
      aggiorna = confirm('Hai cambiato il referente del cliente e ci sono ' + n + (n === 1 ? ' commessa aperta' : ' commesse aperte') + '.\n\n' +
        'Aggiornare il referente anche nelle pratiche aperte?\n\nOK = aggiorna il referente del cantiere dove c\'era quello di prima (o nessuno) e la sede non ha un suo referente\n' +
        'Annulla = cambia solo l\'anagrafica');
    }
  }
  const { data, error } = await db.rpc('avvisa_cambio_cliente', {
    p_cliente_id: clienteId, p_referente_prima: prima.referente_nome || null,
    p_referente: referente, p_fatturazione: fatturazione, p_aggiorna_pratiche: aggiorna
  });
  if (error) { toast('Cliente salvato, ma avviso non mandato: ' + error.message, 'err'); return; }
  const n = data ? Number(data.commesse_aggiornate || 0) : 0;
  toast((referente && fatturazione ? 'Referente e dati di fatturazione cambiati' : (referente ? 'Referente cambiato' : 'Dati di fatturazione cambiati')) +
    (n ? ': aggiornato in ' + n + (n === 1 ? ' commessa aperta' : ' commesse aperte') : '') + ' · avvisati capo tecnico e segreteria', 'ok');
}
