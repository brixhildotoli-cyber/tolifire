// =====================================================================
// F21.1 — FIRMATARI ABILITATI (sql/345).
// Il titolare (e l'informatico), dopo aver verificato in visura chi firma,
// registra in Impostazioni > Team la persona, il tipo di documento,
// l'abilitazione e la scadenza; «alternativo» = un secondo abilitato per lo
// stesso documento (decisione D13 di Toli: niente sostituti di ruolo).
// Uso di oggi: la dichiarazione di corretta messa in opera (js/37) propone
// il nome del firmatario abilitato (firmatarioPerDocumento); con
// l'abilitazione scaduta, la persona disattivata o nessuno registrato il nome
// NON si propone e compare un avviso giallo. Nessun blocco (decisione di
// Erika): il nome si può sempre scrivere a mano, come prima.
// Scrive solo il titolare, con le RPC salva_firmatario_abilitato e
// togli_firmatario_abilitato (il database rifiuta gli altri ruoli, 42501);
// leggono titolare, segreteria e capo tecnico.
// Senza sql/345 (firmatari_abilitati_attiva assente): nessun riquadro e
// nessun nome proposto, tutto come prima.
// =====================================================================

const TIPI_FIRMATARIO = {
  dichiarazione_posa: 'Dichiarazione di corretta messa in opera',
  dichiarazione_conformita: 'Dichiarazione di conformità (DM 37/08)',
  pos: 'POS (piano operativo di sicurezza)'
};
const GIORNI_PREAVVISO_FIRMATARIO = 30;
const RUOLI_LEGGONO_FIRMATARI = ['titolare', 'segreteria', 'capo_tecnico'];

let firmatariAbilitatiVerificato = null;
let firmatariAbilitatiElenco = [];     // righe lette per il riquadro di Impostazioni
let firmatariAbilitatiUtenti = [];     // persone del Team (per la finestra)

async function verificaFirmatariAbilitatiDisponibili() {
  if (firmatariAbilitatiVerificato !== null) return firmatariAbilitatiVerificato;
  try {
    const { data, error } = await db.rpc('firmatari_abilitati_attiva');
    firmatariAbilitatiVerificato = !error && data === true;
  } catch (e) { firmatariAbilitatiVerificato = false; }
  return firmatariAbilitatiVerificato;
}

async function leggiFirmatariAbilitati(tipo) {
  let q = db.from('firmatari_abilitati')
    .select('id, utente_id, tipo_documento, abilitazione, scadenza, principale, nota, aggiornato_il, aggiornato_da_nome, utenti!firmatari_abilitati_utente_id_fkey(nome, cognome, attivo)')
    .order('tipo_documento').order('principale', { ascending: false });
  if (tipo) q = q.eq('tipo_documento', tipo);
  const { data, error } = await q;
  return { righe: data || [], errore: error ? error.message : '' };
}

function nomeFirmatario(f) {
  const u = f && f.utenti;
  return u ? ((u.nome || '') + ' ' + (u.cognome || '')).trim() : '';
}
function firmatarioScaduto(f) { return !!(f && f.scadenza && f.scadenza < dataLocaleISO()); }
function firmatarioInScadenza(f) {
  if (!f || !f.scadenza || firmatarioScaduto(f)) return false;
  return giorniTraISO(dataLocaleISO(), f.scadenza) <= GIORNI_PREAVVISO_FIRMATARIO;
}
function firmatarioValido(f) { return !!f && !firmatarioScaduto(f) && !(f.utenti && f.utenti.attivo === false); }
function motivoFirmatarioNonValido(f) {
  if (f.utenti && f.utenti.attivo === false) return nomeFirmatario(f) + ' è disattivato nel Team';
  return 'l\'abilitazione di ' + nomeFirmatario(f) + ' («' + f.abilitazione + '») è scaduta il ' + fd(f.scadenza);
}

// Nome da proporre per un documento e avvisi (gialli) per chi lo prepara.
// { attivo: false } senza sql/345 o per chi non legge la tabella: il sito
// fa come prima (nome vuoto, nessun avviso).
async function firmatarioPerDocumento(tipo) {
  if (!RUOLI_LEGGONO_FIRMATARI.includes(ROLE)) return { attivo: false };
  if (!(await verificaFirmatariAbilitatiDisponibili())) return { attivo: false };
  const { righe, errore } = await leggiFirmatariAbilitati(tipo);
  return propostaFirmatarioDaRighe(tipo, righe, errore);
}

// F21.2: stessa scelta del nome dalle righe già lette (anche dalla RPC
// dichiarazioni_dati_commessa di sql/346 per l'ingegnere, che non legge la
// tabella). righe come leggiFirmatariAbilitati (con utenti: nome, cognome, attivo).
function propostaFirmatarioDaRighe(tipo, righe, errore) {
  righe = (righe || []).filter(function(f) { return !tipo || !f.tipo_documento || f.tipo_documento === tipo; });
  const documento = (TIPI_FIRMATARIO[tipo] || tipo).toLowerCase();
  const dove = ROLE === 'titolare'
    ? ' Aggiornalo in Impostazioni > Team > ✍️ Firmatari abilitati.'
    : ' Avvisa il titolare (Impostazioni > Team > ✍️ Firmatari abilitati).';
  if (errore) return { attivo: true, nome: '', abilitazione: '', avvisi: ['Firmatari abilitati non letti: ' + errore + '. Scrivi il nome a mano.'] };
  const principale = righe.find(function(f) { return f.principale; });
  const alternativi = righe.filter(function(f) { return !f.principale; })
    .sort(function(a, b) { return nomeFirmatario(a).localeCompare(nomeFirmatario(b)); });
  let proposto = null;
  if (firmatarioValido(principale)) proposto = principale;
  else proposto = alternativi.find(firmatarioValido) || null;

  const avvisi = [];
  if (!righe.length) {
    avvisi.push('Nessun firmatario abilitato registrato per la ' + documento + ': scrivi il nome a mano.' + dove);
  } else if (!proposto) {
    const motivi = righe.map(motivoFirmatarioNonValido);
    avvisi.push('Nessun firmatario abilitato valido per la ' + documento + ' (' + motivi.join('; ') + '): il nome non viene proposto, scrivilo a mano solo se la persona è abilitata.' + dove);
  } else if (principale && proposto !== principale) {
    avvisi.push('Per la ' + documento + ' ' + motivoFirmatarioNonValido(principale) + ': proposto il firmatario alternativo ' + nomeFirmatario(proposto) + '.' + dove);
  }
  if (proposto && firmatarioInScadenza(proposto)) {
    avvisi.push('L\'abilitazione di ' + nomeFirmatario(proposto) + ' scade il ' + fd(proposto.scadenza) + '.' + dove);
  }
  return {
    attivo: true,
    nome: proposto ? nomeFirmatario(proposto) : '',
    abilitazione: proposto ? proposto.abilitazione : '',
    avvisi: avvisi
  };
}

// ── Impostazioni > Team: riquadro (chiamato da loadTeam di js/10) ─────
async function mostraFirmatariAbilitati(utenti) {
  const card = ge('si-firmatari-card');
  if (!card) return;
  if (ROLE !== 'titolare' || !(await verificaFirmatariAbilitatiDisponibili())) { card.style.display = 'none'; return; }
  if (utenti) firmatariAbilitatiUtenti = utenti;
  card.style.display = '';
  const box = ge('si-firmatari-elenco');
  const { righe, errore } = await leggiFirmatariAbilitati();
  if (errore) { box.innerHTML = '<div class="al2 e">Errore: ' + esc(errore) + '</div>'; return; }
  firmatariAbilitatiElenco = righe;

  const avvisi = [];
  Object.keys(TIPI_FIRMATARIO).forEach(function(tipo) {
    const delTipo = righe.filter(function(f) { return f.tipo_documento === tipo; });
    if (!delTipo.length) return;
    if (!delTipo.some(firmatarioValido)) {
      avvisi.push(TIPI_FIRMATARIO[tipo] + ': nessun firmatario valido, il nome non viene proposto (' + delTipo.map(motivoFirmatarioNonValido).join('; ') + ').');
    } else {
      delTipo.filter(function(f) { return !firmatarioValido(f); }).forEach(function(f) {
        avvisi.push(TIPI_FIRMATARIO[tipo] + ': ' + motivoFirmatarioNonValido(f) + '.');
      });
    }
    delTipo.filter(firmatarioInScadenza).forEach(function(f) {
      avvisi.push(TIPI_FIRMATARIO[tipo] + ': l\'abilitazione di ' + nomeFirmatario(f) + ' scade il ' + fd(f.scadenza) + '.');
    });
  });

  const gruppi = Object.keys(TIPI_FIRMATARIO).map(function(tipo) {
    const delTipo = righe.filter(function(f) { return f.tipo_documento === tipo; });
    const html = delTipo.length ? delTipo.map(function(f) {
      const scadenza = !f.scadenza ? '<span style="color:var(--m)">senza scadenza</span>'
        : firmatarioScaduto(f) ? '<span class="bx berr">⚠️ scaduta il ' + esc(fd(f.scadenza)) + '</span>'
        : firmatarioInScadenza(f) ? '<span class="bx bwarn">scade il ' + esc(fd(f.scadenza)) + '</span>'
        : 'scade il ' + esc(fd(f.scadenza));
      return '<div class="firmatario-riga" data-firmatario="' + esc(f.id) + '" style="padding:8px 0;border-top:0.5px solid var(--bo);display:flex;gap:8px;align-items:flex-start;flex-wrap:wrap">' +
        '<div style="flex:1;min-width:180px"><b>' + esc(nomeFirmatario(f) || '—') + '</b> ' +
          (f.principale ? '<span class="bx bblue">Principale</span>' : '<span class="bx bgray">Alternativo</span>') +
          (f.utenti && f.utenti.attivo === false ? ' <span class="bx berr">disattivato</span>' : '') +
          '<div style="font-size:12px">' + esc(f.abilitazione) + ' · ' + scadenza + '</div>' +
          (f.nota ? '<div style="font-size:11px;color:var(--m)">' + esc(f.nota) + '</div>' : '') +
        '</div>' +
        '<div style="display:flex;gap:6px">' +
          '<button class="btn sm" onclick="apriFirmatarioAbilitato(\'' + esc(f.id) + '\')">✏️ Modifica</button>' +
          '<button class="btn sm" style="color:var(--r)" onclick="togliFirmatarioAbilitato(\'' + esc(f.id) + '\')">🗑️ Togli</button>' +
        '</div></div>';
    }).join('') : '<div style="font-size:12px;color:var(--m);padding:4px 0">Nessuno registrato: il nome si scrive a mano.</div>';
    return '<div style="margin-top:10px"><div style="font-size:12px;font-weight:600">' + esc(TIPI_FIRMATARIO[tipo]) + '</div>' + html + '</div>';
  }).join('');

  box.innerHTML = avvisi.map(function(a) { return '<div class="al2 w" style="margin:0 0 8px">⚠️ ' + esc(a) + '</div>'; }).join('') + gruppi;
}

function apriFirmatarioAbilitato(id) {
  if (ROLE !== 'titolare') { toast('I firmatari abilitati li registra solo il titolare', 'err'); return; }
  const f = id ? firmatariAbilitatiElenco.find(function(x) { return x.id === id; }) : null;
  const persone = (firmatariAbilitatiUtenti || []).filter(function(u) { return u.attivo !== false || (f && u.id === f.utente_id); })
    .sort(function(a, b) { return ((a.nome || '') + (a.cognome || '')).localeCompare((b.nome || '') + (b.cognome || '')); });
  ge('mfa-titolo').textContent = f ? '✏️ Modifica firmatario abilitato' : '✍️ Nuovo firmatario abilitato';
  ge('mfa-id').value = f ? f.id : '';
  ge('mfa-utente').innerHTML = '<option value="">— scegli —</option>' + persone.map(function(u) {
    return '<option value="' + esc(u.id) + '">' + esc(((u.nome || '') + ' ' + (u.cognome || '')).trim()) + ' (' + esc(etichettaRuolo(u.ruolo)) + ')</option>';
  }).join('');
  ge('mfa-utente').value = f ? f.utente_id : '';
  ge('mfa-tipo').value = f ? f.tipo_documento : 'dichiarazione_posa';
  ge('mfa-abilitazione').value = f ? f.abilitazione : '';
  ge('mfa-scadenza').value = f && f.scadenza ? f.scadenza : '';
  ge('mfa-principale').value = f && !f.principale ? 'no' : 'si';
  ge('mfa-nota').value = f && f.nota ? f.nota : '';
  openM('m-firmatario-abilitato');
}

async function salvaFirmatarioAbilitato() {
  const utente = v('mfa-utente');
  const abilitazione = (v('mfa-abilitazione') || '').trim();
  if (!utente) { toast('Scegli la persona', 'err'); return; }
  if (abilitazione.length < 3) { toast('Scrivi l\'abilitazione (es. Responsabile tecnico DM 37/08, lettere a, b, g)', 'err'); return; }
  const btn = ge('mfa-salva');
  btn.disabled = true;
  const { error } = await db.rpc('salva_firmatario_abilitato', {
    p_id: v('mfa-id') || null,
    p_utente_id: utente,
    p_tipo_documento: v('mfa-tipo'),
    p_abilitazione: abilitazione,
    p_scadenza: v('mfa-scadenza') || null,
    p_principale: v('mfa-principale') !== 'no',
    p_nota: (v('mfa-nota') || '').trim() || null
  });
  btn.disabled = false;
  if (error) { toast('Firmatario non salvato: ' + error.message, 'err'); return; }
  closeM('m-firmatario-abilitato');
  toast('Firmatario abilitato salvato', 'ok');
  await mostraFirmatariAbilitati();
}

async function togliFirmatarioAbilitato(id) {
  const f = firmatariAbilitatiElenco.find(function(x) { return x.id === id; });
  if (!f) return;
  if (!confirm('Togliere ' + nomeFirmatario(f) + ' dai firmatari della ' + (TIPI_FIRMATARIO[f.tipo_documento] || '').toLowerCase() + '?')) return;
  const { error } = await db.rpc('togli_firmatario_abilitato', { p_id: id });
  if (error) { toast('Firmatario non tolto: ' + error.message, 'err'); return; }
  toast('Firmatario tolto', 'ok');
  await mostraFirmatariAbilitati();
}
